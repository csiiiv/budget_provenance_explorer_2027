#!/usr/bin/env python3
"""Build zoom-leveled GeoJSON tiles for the web FMR map's LGU proposal layer.

Inputs: local LGU shapefiles plus geoagri_fmr_geometry.json for chain links
        and cached alignments for proposals absent from the export.
Output: web/public/data/fmr/geoagri/tiles/{z}/{x}/{y}.geojson  +  tiles.json

Two levels, mirroring the national pyramid convention (build_geoagri_tiles.py):
  z8 overview  — whole MultiLineString decimated to ~24 vertices
  z9 detail    — ~48 vertices
Every feature is copied (unclipped — duplication accepted) into each tile its
lines intersect, so the browser only fetches tiles covering the viewport.

Also emits an index (tiles.json) with per-level vertex budgets for debugging.
"""
import json
import shutil
from pathlib import Path

import shapefile

from build_lgu_proposal_tiles import (
    SHP_ROOT, decimate, find_shapefiles, lat2tile, lng2tile, proposal_properties, shape_parts,
)

BASE = Path(__file__).resolve().parents[2]
SRC = BASE / 'other-analysis' / 'data' / 'geoagri_fmr_geometry.json'
RESCORED = SRC.with_name('geoagri_chain_matches.json')
CHAIN_IDS = BASE / 'web' / 'public' / 'data' / 'fmr' / 'projects.json'
OUT = BASE / 'web' / 'public' / 'data' / 'fmr' / 'geoagri'

LEVELS = {8: 24, 9: 48}   # zoom -> vertex budget per feature
ROUND = 5                 # 5 dp ≈ 1.1 m


def local_proposals(pids):
    # Read the DBF first so unmatched GPS traces never need to be unpacked.
    regions = find_shapefiles(None)
    if not regions:
        raise SystemExit(f'No LGU shapefiles under {SHP_ROOT}')
    local = {}
    for region, path in regions:
        with shapefile.Reader(str(path), encoding='latin-1') as reader:
            for row in reader.iterRecords(fields=['id']):
                if not row[0] or int(float(row[0])) not in pids:
                    continue
                props = proposal_properties(reader.record(row.oid).as_dict(), region)
                lines = shape_parts(reader.shape(row.oid))
                if lines:
                    local[props['id']] = (props, lines)
    return local


def main():
    geo = json.loads(SRC.read_text())
    proposals = {p['id']: p for p in geo['proposals']}
    chains = json.loads(CHAIN_IDS.read_text())

    # chain -> (proposal_id, tier) with priority ctrl > house > nep
    def links():
        for chain in chains:
            for stage in ('da5', 'da12', 'da_revision'):
                ctrl = (chain.get(stage) or {}).get('ctrl')
                if ctrl and ctrl in geo['by_control_no']:
                    yield chain['id'], geo['by_control_no'][ctrl], 'ctrl'
        for chain in chains:
            if chain['id'] in geo['by_house_id']:
                yield chain['id'], geo['by_house_id'][chain['id']], 'house'
        for chain in chains:
            nep = (chain.get('nep') or {}).get('id')
            if nep and nep in geo['by_nep_id']:
                yield chain['id'], geo['by_nep_id'][nep], 'nep'

    matches = {}
    for chain_id, entry, via in links():
        matches.setdefault((chain_id, entry['pid']), (entry, via))

    # Keep the historical joins, but use the new evidence where available.
    baseline = set(matches)
    rescored = {}
    stages = {}
    if RESCORED.exists():
        for chain in json.loads(RESCORED.read_text()):
            for row in chain['rows']:
                hit = row['match']
                if not hit:
                    continue
                key = (chain['chain'], hit['pid'])
                stages.setdefault(key, []).append(row['stage'])
                previous = rescored.get(key)
                if not previous or hit['score'] >= previous[0]['score']:
                    rescored[key] = (hit, row['stage'])
        matches.update(rescored)
    print(f'{len(baseline)} historical pairs, {len(rescored)} rescored pairs, '
          f'{len(baseline - rescored.keys())} historical only')

    pids = {pid for _, pid in matches}
    local = local_proposals(pids)
    missing = pids - local.keys()
    if len(missing) > geo['metadata']['api_fallback_entries']:
        raise SystemExit(f'{len(missing)} linked IDs missing. Check the regional shapefiles.')

    feats = []
    for (chain_id, pid), (entry, via) in matches.items():
        if pid in local:
            props, lines = local[pid]
            source = 'shapefile'
        else:
            p = proposals[pid]
            loc = p['location']
            lines = p['coordinates']['lines']
            props = dict(road=p['road_name'], length_km=p['estimate_road_length'],
                         cost=p['estimate_project_cost'], status=p['status'],
                         muni=loc.get('municipality'), prov=loc.get('province'),
                         brgy=loc.get('barangay'))
            source = 'api_fallback'
        feats.append((dict(props, chain=chain_id, pid=pid, tier=entry['tier'],
                           score=entry['score'], via=via, source=source,
                           start_lng=round(lines[0][0][0], ROUND),
                           start_lat=round(lines[0][0][1], ROUND),
                           end_lng=round(lines[-1][-1][0], ROUND),
                           end_lat=round(lines[-1][-1][1], ROUND),
                           parts=len(lines),
                           stages=', '.join(stages.get((chain_id, pid), [])),
                           historical=(chain_id, pid) not in rescored), lines))

    # Later lines paint on top. Prefer current, stronger links over old
    # matches or duplicate committee records at the same location.
    feats.sort(key=lambda f: (not f[0]['historical'], f[0]['tier'] == 'strong',
                              f[0]['via'] != 'SCR copy', f[0]['score']))
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    # Drawer lookup is independent of the current viewport and zoom level.
    fields = ('chain', 'pid', 'road', 'length_km', 'tier', 'stages', 'via', 'historical',
              'start_lat', 'start_lng', 'end_lat', 'end_lng', 'parts')
    links = []
    for props, lines in reversed(feats):
        link = {k: props[k] for k in fields}
        # Include bends and disconnected parts when framing a road from the drawer.
        link['bounds'] = [
            [round(fn(point[axis] for line in lines for point in line), ROUND) for axis in (0, 1)]
            for fn in (min, max)
        ]
        links.append(link)
    (OUT / 'links.json').write_text(json.dumps(links, ensure_ascii=False, separators=(',', ':')))
    handles = {}
    counts = {}
    for props, lines in feats:
        total = sum(len(line) for line in lines)
        for z, cap in LEVELS.items():
            parts = [decimate(line, max(2, cap * len(line) // max(total, 1)))
                     for line in lines]
            parts = [[[round(x, ROUND), round(y, ROUND)] for x, y in line]
                     for line in parts]
            tile_set = set()
            for line in parts:
                xs = [c[0] for c in line]
                ys = [c[1] for c in line]
                for x in range(lng2tile(min(xs), z), lng2tile(max(xs), z) + 1):
                    for y in range(lat2tile(max(ys), z), lat2tile(min(ys), z) + 1):
                        tile_set.add((z, x, y))
            slim = json.dumps({
                'type': 'Feature', 'properties': props,
                'geometry': {'type': 'MultiLineString', 'coordinates': parts},
            }, separators=(',', ':'), allow_nan=False)
            for key in tile_set:
                h = handles.get(key)
                if h is None:
                    tile_dir = OUT / 'tiles' / str(key[0]) / str(key[1])
                    tile_dir.mkdir(parents=True, exist_ok=True)
                    h = handles[key] = (tile_dir / (str(key[2]) + '.part')).open('w')
                h.write(slim + '\n')
                counts[key] = counts.get(key, 0) + 1

    for h in handles.values():
        h.close()

    n_tiles = 0
    total_bytes = 0
    for (z, x, y), n in counts.items():
        part = OUT / 'tiles' / str(z) / str(x) / (str(y) + '.part')
        lines = [ln for ln in part.read_text().splitlines() if ln.strip()]
        assert len(lines) == n
        out = OUT / 'tiles' / str(z) / str(x) / (str(y) + '.geojson')
        out.write_text('{"type":"FeatureCollection","features":[' + ','.join(lines) + ']}')
        part.unlink()
        n_tiles += 1
        total_bytes += out.stat().st_size

    index = {
        'levels': {str(z): cap for z, cap in LEVELS.items()},
        'features': len(feats),
        'chains': len({chain for chain, _ in matches}),
        'tiles': n_tiles,
        'total_mb': round(total_bytes / 1e6, 1),
        'source': str(SHP_ROOT.relative_to(BASE)),
        'shapefile_proposals': len(local),
        'fallback_pids': sorted(missing),
        'match_source': str(SRC.relative_to(BASE)),
        'historical_matches_generated': geo['metadata']['generated'],
        'rescored_source': str(RESCORED.relative_to(BASE)) if rescored else None,
        'rescored_pairs': len(rescored),
        'historical_only_pairs': len(baseline - rescored.keys()),
    }
    (OUT / 'tiles.json').write_text(json.dumps(index, indent=1))
    for z in LEVELS:
        zs = [c for k, c in counts.items() if k[0] == z]
        zb = sum(f.stat().st_size for f in (OUT / 'tiles' / str(z)).rglob('*.geojson'))
        print(f'z{z}: {len(zs)} tiles, {zb / 1e6:.1f} MB, '
              f'{sum(zs):,} feature-instances (avg {sum(zs) / max(len(zs), 1):.0f}/tile)')
    print(f'features: {len(feats)} covering {len({chain for chain, _ in matches})} chains | '
          f'{n_tiles} tiles, {total_bytes / 1e6:.1f} MB total')


if __name__ == '__main__':
    main()
