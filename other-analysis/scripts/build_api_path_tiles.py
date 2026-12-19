#!/usr/bin/env python3
"""Build zoom-leveled GeoJSON tiles for the GEOAGRI API masterlist layer —
WITH full road alignments, not just points.

Input:  DA_FMR_DATA/Geoagri_API/geoagri_full_snapshot.jsonl
        (complete-dataset harvest with raw MultiLineString geometry, from
        harvest_geoagri_full.py + fill_geoagri_gaps.py)
Output: web/public/data/fmr/api_paths/tiles/{10|11}/{x}/{y}.geojson
        + tiles.json + masterlist.json (dot layer) + masterlist_count.json

Layering convention (mirrors build_lgu_proposal_tiles.py):
  - z10 overview (vertex cap ~48/feature), z11 detail (~96)
  - decimate per zoom, round to 5 decimals
  - unclipped copies into every intersecting tile
  - dot layer (masterlist.json) stays: amber center point per record

Usage:
  python3 build_api_path_tiles.py
  python3 build_api_path_tiles.py --max-records 2000   # smoke test
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import time
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parents[2]
SNAPSHOT = BASE / 'DA_FMR_DATA' / 'Geoagri_API' / 'geoagri_full_snapshot.jsonl'
OUT = BASE / 'web' / 'public' / 'data' / 'fmr' / 'api_paths'
PARTS = OUT / '.tileparts'

LEVELS = {10: 48, 11: 96}
ROUND = 5
PH_LNG = (116.0, 127.5)
PH_LAT = (4.0, 21.5)


def lng2tile(lng, z):
    return math.floor((lng + 180) / 360 * 2 ** z)


def lat2tile(lat, z):
    if not math.isfinite(lat):
        return None
    lat = max(-85.05112878, min(85.05112878, lat))
    r = math.radians(lat)
    return math.floor(
        (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z
    )


def tile_xy(lng, lat, z):
    if not math.isfinite(lng) or not math.isfinite(lat):
        return None
    if not (PH_LNG[0] <= lng <= PH_LNG[1] and PH_LAT[0] <= lat <= PH_LAT[1]):
        return None
    y = lat2tile(lat, z)
    return None if y is None else (lng2tile(lng, z), y)


def decimate(coords, cap):
    if len(coords) <= cap:
        return coords
    step = (len(coords) - 1) / (cap - 1)
    return (
        [coords[0]]
        + [coords[int(step * k)] for k in range(1, cap - 1)]
        + [coords[-1]]
    )


def record_parts(rec):
    """Valid [[lng,lat],...] parts (>= 2 vertices) from the raw record."""
    gj = (rec.get('coordinates') or {}).get('geojson') or {}
    parts = []
    for line in gj.get('coordinates') or []:
        seg = []
        for pt in line:
            try:
                lng, lat = float(pt[0]), float(pt[1])
            except (TypeError, ValueError, IndexError):
                continue
            if not (PH_LNG[0] <= lng <= PH_LNG[1] and PH_LAT[0] <= lat <= PH_LAT[1]):
                continue
            if seg and seg[-1] == (lng, lat):
                continue  # dedupe consecutive identical vertices
            seg.append((lng, lat))
        if len(seg) >= 2:
            parts.append(seg)
    return parts


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--max-records', type=int, default=None)
    args = ap.parse_args()

    if not SNAPSHOT.exists():
        raise SystemExit(f'no snapshot at {SNAPSHOT} — run harvest_geoagri_full.py first')

    staging = OUT.with_name(OUT.name + '.building')
    if staging.exists():
        shutil.rmtree(staging)
    if PARTS.exists():
        shutil.rmtree(PARTS)
    PARTS.mkdir(parents=True)
    for z in LEVELS:
        (staging / 'tiles' / str(z)).mkdir(parents=True, exist_ok=True)

    handles: dict[tuple[int, int, int], object] = {}
    counts = Counter()
    n_feat = n_skip = n_geoms = 0
    t0 = time.time()

    def part_path(z, x, y):
        d = PARTS / str(z) / str(x)
        d.mkdir(parents=True, exist_ok=True)
        return d / f'{y}.jsonl'

    def get_handle(z, x, y):
        key = (z, x, y)
        if key not in handles:
            handles[key] = part_path(z, x, y).open('a', encoding='utf-8')
        return handles[key]

    with SNAPSHOT.open() as fh:
        for lineno, line in enumerate(fh, 1):
            if args.max_records and n_feat >= args.max_records:
                break
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            parts = record_parts(rec)
            if not parts:
                n_skip += 1
                continue
            loc = rec.get('location') or {}
            props = {
                'id': rec.get('id'),
                'road': rec.get('road_name'),
                'muni': loc.get('municipality'),
                'prov': loc.get('province'),
                'brgy': loc.get('barangay'),
                'status': rec.get('status'),
                'evaluated': rec.get('status') == 'EVALUATED',
                'length_km': rec.get('estimate_road_length'),
                'cost': rec.get('estimate_project_cost'),
            }
            n_feat += 1
            n_geoms += sum(len(p) for p in parts)
            for z, cap in LEVELS.items():
                total = sum(len(p) for p in parts)
                slim = [
                    [[round(x, ROUND), round(y, ROUND)] for x, y in
                     decimate(p, max(2, cap * len(p) // max(total, 1)))]
                    for p in parts
                ]
                tiles = set()
                for p in slim:
                    for lng, lat in (p[0], p[-1], p[len(p) // 2]):
                        xy = tile_xy(lng, lat, z)
                        if xy:
                            tiles.add(xy)
                    for lng, lat in p[:: max(1, len(p) // 8)]:
                        xy = tile_xy(lng, lat, z)
                        if xy:
                            tiles.add(xy)
                if not tiles:
                    continue
                geom = {'type': 'MultiLineString', 'coordinates': slim}
                feat = json.dumps(
                    {'type': 'Feature', 'properties': props, 'geometry': geom},
                    separators=(',', ':'),
                )
                for x, y in tiles:
                    get_handle(z, x, y).write(feat + '\n')
                    counts[(z, x, y)] += 1

            if n_feat % 5000 == 0:
                print(f'  {n_feat:,} features ({time.time() - t0:.0f}s)', flush=True)

    for h in handles.values():
        h.close()

    n_tiles = 0
    for z in LEVELS:
        for part in (PARTS / str(z)).rglob('*.jsonl'):
            x = int(part.parent.name)
            y = int(part.stem)
            lines = part.read_text(encoding='utf-8').splitlines()
            out = staging / 'tiles' / str(z) / str(x) / f'{y}.geojson'
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(
                '{"type":"FeatureCollection","features":['
                + ','.join(lines)
                + ']}',
                encoding='utf-8',
            )
            n_tiles += 1

    shutil.rmtree(PARTS)
    index = {
        'source': 'DA_FMR_DATA/Geoagri_API/geoagri_full_snapshot.jsonl '
                  '(GEOAGRI API complete-dataset harvest)',
        'features': n_feat,
        'vertices': n_geoms,
        'skipped': n_skip,
        'tiles': n_tiles,
        'levels': LEVELS,
        'built_s': round(time.time() - t0, 1),
    }
    (staging / 'tiles.json').write_text(json.dumps(index, indent=2) + '\n')

    old = OUT.with_name(OUT.name + '.old')
    if old.exists():
        shutil.rmtree(old)
    if OUT.exists():
        OUT.rename(old)
    staging.rename(OUT)
    if old.exists():
        shutil.rmtree(old)

    print(f'done: {n_feat:,} features ({n_geoms:,} vertices) → '
          f'{n_tiles:,} tiles in {time.time() - t0:.0f}s → {OUT}', flush=True)


if __name__ == '__main__':
    main()
