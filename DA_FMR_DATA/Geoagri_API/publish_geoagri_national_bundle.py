#!/usr/bin/env python3
"""Publish the app-facing GEOAGRI bundle from the NATIONAL shapefile dataset.

Replaces the rate-limited API-detail fetching in publish_geoagri_bundle.py:
geometry comes from DA_FMR_DATA/geoagri_national_pq (the 17-region shapefile
export), already validated + decimated by build_geoagri_national.py's logic.
Fields the shapefile lacks (fmrcode, counterpart_amount, connectivity_rating)
are merged from the existing API bundle when available.

Join indexes:
  by_nep_id / by_house_id — from geoagri_national_matches.json (NEP matches
    carry hgab_ids twins; HGAB-only rows matched separately)
  by_control_no           — from geoagri_fmr_enrichment.json DA matches
    (the national build does not re-match DA rows)

Output (same schema as before, geoagriGeometry.js works unchanged):
  other-analysis/data/geoagri_fmr_geometry.json
"""
import json
import time
from collections import Counter
from pathlib import Path

import pyarrow.parquet as pq
from shapely import from_wkb

BASE = Path(__file__).resolve().parent
REPO = BASE.parent
PQ_DIR = BASE / 'geoagri_national_pq'
MATCHES = BASE / 'geoagri_national_matches.json'
ENRICH = BASE / 'geoagri_fmr_enrichment.json'
OUT = REPO / 'other-analysis' / 'data' / 'geoagri_fmr_geometry.json'
OLD = OUT  # merge API-only metadata fields from the previous bundle

PH_LAT = (4.5, 21.5)
PH_LNG = (116.5, 127.0)
MAX_VERTS = 400
MAX_PARTS = 12


def decimate_coords(coords, max_verts=MAX_VERTS):
    if len(coords) > max_verts:
        step = (len(coords) - 1) / (max_verts - 1)
        coords = [coords[0]] \
            + [coords[int(step * k)] for k in range(1, max_verts - 1)] \
            + [coords[-1]]
    return [(round(x, 6), round(y, 6)) for x, y in coords]


def geom_to_lines(wkb):
    """WKB -> {lines, first, last, centroid} with PH-bbox filtering."""
    if wkb is None:
        return None
    geom = from_wkb(wkb)
    if geom is None or geom.is_empty:
        return None
    try:
        minx, miny, maxx, maxy = geom.bounds
    except Exception:
        return None
    if minx < PH_LNG[0] or maxx > PH_LNG[1] or miny < PH_LAT[0] or maxy > PH_LAT[1]:
        # allow partial; drop outside vertices per part
        pass
    parts = list(geom.geoms) if geom.geom_type.startswith('Multi') else [geom]
    lines = []
    xs, ys = [], []
    first = last = None
    for part in parts:
        coords = [(x, y) for x, y in part.coords
                  if PH_LAT[0] <= y <= PH_LAT[1] and PH_LNG[0] <= x <= PH_LNG[1]]
        if len(coords) < 2:
            continue
        pts = decimate_coords(coords)
        lines.append(pts)
        if first is None:
            first = pts[0]
        last = pts[-1]
        xs += [p[0] for p in pts]
        ys += [p[1] for p in pts]
    if not lines:
        return None
    if len(lines) > MAX_PARTS:
        lines = lines[:MAX_PARTS - 1] + [lines[-1]]
    return {
        'lines': lines,
        'first': {'lng': first[0], 'lat': first[1]},
        'last': {'lng': last[0], 'lat': last[1]},
        'centroid': {'lng': round(sum(xs) / len(xs), 7),
                     'lat': round(sum(ys) / len(ys), 7)},
    }


def main():
    t0 = time.time()
    matches = json.loads(MATCHES.read_text())
    enrich = json.loads(ENRICH.read_text())
    old = json.loads(OLD.read_text()) if OLD.exists() else {}
    old_props = {p['id']: p for p in old.get('proposals', [])}

    # ---- collect join refs (tier/score/pid) ----
    by_nep, by_house, by_ctrl = {}, {}, {}
    for m in matches['nep_matches']:
        if not m.get('match_tier') or not m.get('geoagri_id'):
            continue
        ref = {'tier': m['match_tier'], 'score': m['match_score'],
               'pid': m['geoagri_id']}
        if m['nep_id'] not in by_nep:
            by_nep[m['nep_id']] = ref
        for hid in (m.get('hgab_ids') or []):
            if hid not in by_house:
                by_house[hid] = ref
    for m in matches['hgab_only_matches']:
        if not m.get('match_tier') or not m.get('geoagri_id'):
            continue
        if m['hgab_id'] not in by_house:
            by_house[m['hgab_id']] = {'tier': m['match_tier'],
                                      'score': m['match_score'],
                                      'pid': m['geoagri_id']}
    # DA joins from the API-era enrichment (national build doesn't match DA)
    for r in enrich.get('da_projects', []):
        g = r.get('geoagri')
        if not g or not r.get('control_no'):
            continue
        if r['control_no'] not in by_ctrl:
            by_ctrl[r['control_no']] = {'tier': g.get('match_tier'),
                                        'score': g.get('match_score'),
                                        'pid': g['id']}

    needed = {ref['pid'] for ref in
              list(by_nep.values()) + list(by_house.values())
              + list(by_ctrl.values())}
    print(f'joins: nep={len(by_nep)} house={len(by_house)} '
          f'ctrl={len(by_ctrl)} | unique proposals needed: {len(needed)}')

    # ---- stream parquet parts, build entries for needed ids ----
    entries = {}
    attrs_needed = {}
    for part in sorted(PQ_DIR.glob('*.parquet')):
        pf = pq.ParquetFile(part)
        for batch in pf.iter_batches(batch_size=1000):
            ids = batch.column('id').to_pylist()
            keep = [i for i, gid in enumerate(ids) if gid in needed
                    and gid not in entries]
            if not keep:
                continue
            # row-group attribute + geometry fetch for the keep set
            rows = batch.to_pylist()
            for i in keep:
                r = rows[i]
                lines = geom_to_lines(r.get('geom_wkb'))
                if not lines:
                    continue  # invalid geometry — fall back to API entry below
                op = old_props.get(r['id'], {})
                entries[r['id']] = {
                    'id': r['id'],
                    'fmrcode': op.get('fmrcode'),
                    'road_name': r.get('road_name'),
                    'status': r.get('status'),
                    'estimate_project_cost': r.get('estimate_project_cost'),
                    'estimate_road_length': r.get('estimate_road_length'),
                    'road_width': r.get('road_width'),
                    'counterpart_amount': op.get('counterpart_amount'),
                    'connectivity_rating': op.get('connectivity_rating'),
                    'location': {
                        'region': r.get('region'),
                        'province': r.get('province'),
                        'district': r.get('district'),
                        'municipality': r.get('municipality'),
                        'barangay': r.get('barangay'),
                    },
                    'coordinates': lines,
                }

    # ---- fallback: API entries whose shapefile geometry was invalid ----
    n_api_fallback = 0
    for pid in needed:
        if pid in entries or pid not in old_props:
            continue
        if old_props[pid].get('coordinates', {}).get('lines'):
            entries[pid] = old_props[pid]
            n_api_fallback += 1

    # drop join refs whose proposal ended up with no usable geometry
    def usable(pid):
        return pid in entries
    by_nep = {k: v for k, v in by_nep.items() if usable(v['pid'])}
    by_house = {k: v for k, v in by_house.items() if usable(v['pid'])}
    by_ctrl = {k: v for k, v in by_ctrl.items() if usable(v['pid'])}

    out = {
        'metadata': {
            'generated': time.strftime('%Y-%m-%d %H:%M'),
            'source': 'LGU FMR PROPOSALS_11062026 17-region GEOAGRI shapefile '
                      'export (geoagri_national_pq), geometry decimated '
                      f'<= {MAX_VERTS} verts/part',
            'match_source': 'DA_FMR_DATA/geoagri_national_matches.json '
                            '(NEP/HGAB) + geoagri_fmr_enrichment.json (DA)',
            'api_fallback_entries': n_api_fallback,
            'max_verts_per_part': MAX_VERTS,
            'counts': {
                'proposals': len(entries),
                'by_nep_id': len(by_nep),
                'by_house_id': len(by_house),
                'by_control_no': len(by_ctrl),
            },
        },
        'proposals': list(entries.values()),
        'by_nep_id': by_nep,
        'by_house_id': by_house,
        'by_control_no': by_ctrl,
    }
    OUT.write_text(json.dumps(out))
    print('wrote', OUT, f'{OUT.stat().st_size / 1e6:.1f} MB')
    print('counts:', out['metadata']['counts'])
    print(f'done in {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
