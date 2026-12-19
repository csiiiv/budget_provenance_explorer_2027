#!/usr/bin/env python3
"""Build zoom-leveled GeoJSON tiles from raw LGU FMR proposal shapefiles.

Input:  DA_FMR_DATA/lgu_fmr_proposal_shapes/LGU FMR PROPOSALS_11062026/
        (per-region fmr_profile_flipLine.shp)
Output: web/public/data/fmr/lgu_proposals/tiles/{10|11}/{x}/{y}.geojson
        + tiles.json index

Full national layer (not budget-matched). Heavy GPS traces are decimated per
zoom level. Unclipped copies into every intersecting tile (same pattern as
build_fmr_web_tiles.py / DPWN build_geoagri_tiles.py).

Pyramid is finer than the matched GEOAGRI layer (z8/z9): z10 overview,
z11 detail (~4× smaller tiles on each axis).

Usage:
  python3 other-analysis/scripts/build_lgu_proposal_tiles.py
  python3 other-analysis/scripts/build_lgu_proposal_tiles.py --region '5-REGION IV-A'
"""
from __future__ import annotations

import argparse
import json
import math
import shutil
import time
from collections import Counter
from pathlib import Path

import shapefile

BASE = Path(__file__).resolve().parents[2]
SHP_ROOT = (
    BASE / 'DA_FMR_DATA' / 'lgu_fmr_proposal_shapes' / 'LGU FMR PROPOSALS_11062026'
)
OUT = BASE / 'web' / 'public' / 'data' / 'fmr' / 'lgu_proposals'
PARTS = OUT / '.tileparts'

LEVELS = {10: 48, 11: 96}  # zoom -> vertex budget per feature
ROUND = 5

FIELD_MAP = {
    'id': 'id',
    'road_name': 'road',
    'estimate_r': 'length_km',
    'estimate_p': 'cost',
    'status': 'status',
    'reg_short_': 'region',
    'province': 'prov',
    'municipali': 'muni',
    'barangay': 'brgy',
}


def lng2tile(lng, z):
    return math.floor((lng + 180) / 360 * 2 ** z)


def lat2tile(lat, z):
    # WebMercator is undefined at the poles; clamp + skip non-finite coords.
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
    if not (116.0 <= lng <= 127.5 and 4.0 <= lat <= 21.5):
        # Drop obvious non-PH / corrupt vertices (keeps tiles clean).
        return None
    y = lat2tile(lat, z)
    if y is None:
        return None
    return (lng2tile(lng, z), y)


def decimate(coords, cap):
    if len(coords) <= cap:
        return coords
    step = (len(coords) - 1) / (cap - 1)
    return (
        [coords[0]]
        + [coords[int(step * k)] for k in range(1, cap - 1)]
        + [coords[-1]]
    )


def shape_parts(shp):
    """Return list of [[lng,lat], ...] parts with >= 2 vertices."""
    parts = []
    for j in range(len(shp.parts)):
        s = shp.parts[j]
        e = shp.parts[j + 1] if j + 1 < len(shp.parts) else len(shp.points)
        seg = shp.points[s:e]
        if len(seg) >= 2:
            parts.append([(float(p[0]), float(p[1])) for p in seg])
    return parts


def find_shapefiles(region_filter: str | None):
    shps = sorted(SHP_ROOT.glob('*/*/fmr_profile_flipLine.shp'))
    # CAR may live at region root after Drive extract
    for extra in SHP_ROOT.glob('*/fmr_profile_flipLine.shp'):
        nested = list(extra.parent.glob('*/fmr_profile_flipLine.shp'))
        if not nested and extra not in shps:
            shps.append(extra)
    # de-dupe by resolved path (symlink vs real)
    seen = set()
    out = []
    for shp in shps:
        key = shp.resolve()
        if key in seen:
            continue
        seen.add(key)
        region = shp.parent.parent.name if shp.parent.name.startswith('fmr_') or '(' in shp.parent.name else shp.parent.name
        if region_filter and region_filter not in region:
            continue
        out.append((region, shp))
    return out


def proposal_properties(rec, region):
    props = {}
    for src, dst in FIELD_MAP.items():
        v = rec.get(src)
        if dst == 'id':
            try:
                v = int(float(v))
            except (TypeError, ValueError):
                v = None
        elif dst in ('length_km', 'cost'):
            try:
                v = None if v is None else float(v)
            except (TypeError, ValueError):
                v = None
        else:
            v = None if v is None else str(v)
        props[dst] = v
    props['region_dir'] = region
    return props


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--region', help='Substring filter on region folder name')
    ap.add_argument('--skip', action='append', default=[],
                    help='Substring of region folder to skip (repeatable)')
    ap.add_argument('--refresh', action='store_true',
                    help='Replace live tiles atomically when build finishes '
                         '(staging dir; map stays served until swap)')
    args = ap.parse_args()

    regions = find_shapefiles(args.region)
    if args.skip:
        regions = [
            (r, p) for r, p in regions
            if not any(s.casefold() in r.casefold() for s in args.skip)
        ]
    if not regions:
        raise SystemExit(f'no shapefiles under {SHP_ROOT}')

    # Build into a staging tree, then swap — so --refresh does not blank the
    # live web/public tiles while a long national run is still reading shapefiles.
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
    n_feat = 0
    n_skip = 0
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

    for region, shp_path in regions:
        stem = shp_path.with_suffix('')
        print(f'{region}: reading {shp_path.name} '
              f'({shp_path.stat().st_size / 1e9:.2f} GB)…', flush=True)
        reader = shapefile.Reader(str(stem), encoding='latin-1')
        fields = [f[0] for f in reader.fields[1:]]
        reg_t0 = time.time()
        reg_n = 0
        for i in range(len(reader)):
            rec = dict(zip(fields, list(reader.record(i))))
            props = proposal_properties(rec, region)
            if props['id'] is None:
                n_skip += 1
                continue

            shp = reader.shape(i)
            parts = shape_parts(shp)
            if not parts:
                n_skip += 1
                continue

            n_feat += 1
            reg_n += 1
            for z, cap in LEVELS.items():
                total = sum(len(p) for p in parts)
                slim = [
                    [[round(x, ROUND), round(y, ROUND)] for x, y in
                     decimate(p, max(2, cap * len(p) // max(total, 1)))]
                    for p in parts
                ]
                # tile keys from endpoints of every part
                tiles = set()
                for p in slim:
                    for lng, lat in (p[0], p[-1], p[len(p) // 2]):
                        xy = tile_xy(lng, lat, z)
                        if xy:
                            tiles.add(xy)
                    # also sample every ~8th vertex for long roads
                    for lng, lat in p[:: max(1, len(p) // 8)]:
                        xy = tile_xy(lng, lat, z)
                        if xy:
                            tiles.add(xy)
                if not tiles:
                    n_skip += 1
                    continue
                geom = {'type': 'MultiLineString', 'coordinates': slim}
                feat = json.dumps(
                    {'type': 'Feature', 'properties': props, 'geometry': geom},
                    separators=(',', ':'),
                )
                for x, y in tiles:
                    get_handle(z, x, y).write(feat + '\n')
                    counts[(z, x, y)] += 1

            if reg_n % 500 == 0:
                print(f'  {region}: {reg_n:,} features '
                      f'({time.time() - reg_t0:.0f}s)', flush=True)

        print(f'  {region}: done {reg_n:,} in {time.time() - reg_t0:.0f}s',
              flush=True)

    for h in handles.values():
        h.close()

    # Assemble FeatureCollections into staging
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
        'source': 'DA_FMR_DATA/lgu_fmr_proposal_shapes (fmr_profile_flipLine)',
        'features': n_feat,
        'skipped': n_skip,
        'tiles': n_tiles,
        'levels': LEVELS,
        'regions': [r for r, _ in regions],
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

    print(f'done: {n_feat:,} features → {n_tiles:,} tiles in '
          f'{time.time() - t0:.0f}s → {OUT}', flush=True)


if __name__ == '__main__':
    main()
