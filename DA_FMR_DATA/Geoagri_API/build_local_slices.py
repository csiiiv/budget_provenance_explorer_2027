#!/usr/bin/env python3
"""Build province-keyed GeoJSON slices from the LOCAL LGU shapefile export.

match_budget_to_geoagri_v2.py streams per-province slices (its memory-safe
design) but the explorer/slices directory only existed in the old DPWN_NEP_API
checkout. This rebuilds the same slices from the local copy:

  DA_FMR_DATA/Geoagri_API/explorer/slices/<province>.geojson

Each feature keeps the attribute fields the v2 matcher scores on:
  id, road_name, status, municipality, province, barangay,
  estimate_project_cost, estimate_road_length (km)

Geometry is decimated (<= 400 verts/part) with the same PH-bbox filter as
publish_geoagri_national_bundle.py.

Usage:
  python3 build_local_slices.py [--province NAME-substring]
"""
import argparse
import json
import re
import time
from pathlib import Path

import shapefile

BASE = Path(__file__).resolve().parent
REPO = Path(__file__).resolve().parents[2]
SHP_ROOT = REPO / 'DA_FMR_DATA' / 'lgu_fmr_proposal_shapes' / 'LGU FMR PROPOSALS_11062026'
OUT = BASE / 'explorer' / 'slices'

PH_LAT = (4.5, 21.5)
PH_LNG = (116.5, 127.0)
MAX_VERTS = 400


def slug(province):
    return re.sub(r'[^a-z0-9]+', '_', (province or '').casefold()).strip('_')


def decimate(coords, max_verts=MAX_VERTS):
    if len(coords) > max_verts:
        step = (len(coords) - 1) / (max_verts - 1)
        coords = [coords[0]] \
            + [coords[int(step * k)] for k in range(1, max_verts - 1)] \
            + [coords[-1]]
    return [(round(x, 6), round(y, 6)) for x, y in coords]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--province', help='substring filter on province name')
    args = ap.parse_args()
    t0 = time.time()

    OUT.mkdir(parents=True, exist_ok=True)
    handles = {}   # province slug -> file handle
    counts = {}
    n_feat = 0
    n_skip = 0

    for region_dir in sorted(SHP_ROOT.iterdir()):
        shp_files = list(region_dir.rglob('fmr_profile_flipLine.shp'))
        if not shp_files:
            continue
        stem = shp_files[0].with_suffix('')
        print(f'{region_dir.name}: reading {stem.parent.name} …', flush=True)
        reader = shapefile.Reader(str(stem), encoding='latin-1')
        for i in range(len(reader)):
            rec = reader.record(i).as_dict()
            province = rec.get('province') or 'unknown'
            if args.province and args.province.casefold() \
                    not in province.casefold():
                continue
            try:
                gid = int(float(rec['id']))
            except (TypeError, ValueError):
                n_skip += 1
                continue
            shp = reader.shape(i)
            parts = []
            for j in range(len(shp.parts)):
                s = shp.parts[j]
                e = shp.parts[j + 1] if j + 1 < len(shp.parts) else len(shp.points)
                coords = [(float(p[0]), float(p[1])) for p in shp.points[s:e]
                          if PH_LNG[0] <= p[0] <= PH_LNG[1]
                          and PH_LAT[0] <= p[1] <= PH_LAT[1]]
                if len(coords) >= 2:
                    parts.append(decimate(coords))
            if not parts:
                n_skip += 1
                continue
            props = {
                'id': gid,
                'road_name': rec.get('road_name'),
                'status': rec.get('status'),
                'municipality': rec.get('municipali'),
                'province': province,
                'barangay': rec.get('barangay'),
                'estimate_project_cost': rec.get('estimate_p'),
                'estimate_road_length': rec.get('estimate_r'),
            }
            feat = json.dumps({
                'type': 'Feature',
                'properties': props,
                'geometry': {'type': 'MultiLineString', 'coordinates': parts},
            }, separators=(',', ':'), allow_nan=False)
            key = slug(province)
            h = handles.get(key)
            if h is None:
                h = handles[key] = (OUT / f'{key}.geojsonl').open('w')
            h.write(feat + '\n')
            counts[key] = counts.get(key, 0) + 1
            n_feat += 1

    for h in handles.values():
        h.close()

    # jsonl -> FeatureCollection geojson
    for key in counts:
        src = OUT / f'{key}.geojsonl'
        lines = src.read_text().splitlines()
        (OUT / f'{key}.geojson').write_text(
            '{"type":"FeatureCollection","features":['
            + ','.join(lines) + ']}')
        src.unlink()

    print(f'{n_feat:,} features across {len(counts)} provinces '
          f'({n_skip} skipped) in {time.time() - t0:.0f}s')
    for key, n in sorted(counts.items(), key=lambda kv: -kv[1])[:10]:
        print(f'  {key}: {n:,}')


if __name__ == '__main__':
    main()
