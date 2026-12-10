#!/usr/bin/env python3
"""Build a zoom-leveled GeoJSON tile pyramid from the national alignments.

For each zoom level, every alignment is decimated to a per-level vertex budget
and copied (unclipped — duplication is accepted) into every tile its parts
intersect. The explorer fetches only the tiles covering the viewport:

  explorer/tiles/8/{x}/{y}.geojson   overview level (~64 verts/feature)
  explorer/tiles/9/{x}/{y}.geojson   detail level   (~150 verts/feature)

Memory-flat: single streaming pass over geoagri_national_proposals.jsonl with
per-tile part files, assembled by string join.
"""
import json
import math
import re
import shutil
import time
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent
JSONL = BASE / 'geoagri_national_proposals.jsonl'
TILES = BASE / 'explorer' / 'tiles'
PARTS = BASE / 'explorer' / '.tileparts'

# per-level vertex budget per feature (whole MultiLineString)
LEVELS = {8: 64, 9: 150}
# keep geometry precision per level (5 dp ~ 1.1 m)
ROUND = 5


def lng2tile(lng, z):
    return math.floor((lng + 180) / 360 * 2 ** z)


def lat2tile(lat, z):
    r = math.radians(lat)
    return math.floor((1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi)
                      / 2 * 2 ** z)


def decimate(coords, cap):
    if len(coords) <= cap:
        return coords
    step = (len(coords) - 1) / (cap - 1)
    return [coords[0]] + [coords[int(step * k)] for k in range(1, cap - 1)] + [coords[-1]]


def main():
    t0 = time.time()
    if PARTS.exists():
        shutil.rmtree(PARTS)
    PARTS.mkdir(parents=True)
    for z in LEVELS:
        (TILES / str(z)).mkdir(parents=True, exist_ok=True)
        for old in (TILES / str(z)).rglob('*.geojson'):
            old.unlink()

    handles = {}          # (z,x,y) -> file handle
    counts = Counter()
    n_feat = 0
    prop_re = re.compile(r'"properties":(\{.*?\}),"geometry"')

    with JSONL.open() as f:
        for line in f:
            if '"feature_role":"alignment"' not in line:
                continue
            n_feat += 1
            feat = json.loads(line)
            props = feat['properties']
            coords = feat['geometry']['coordinates']

            for z, cap in LEVELS.items():
                # decimate whole feature once per level
                total = sum(len(p) for p in coords)
                parts = [decimate(p, max(2, cap * len(p) // max(total, 1)))
                         for p in coords]
                parts = [[[round(x, ROUND), round(y, ROUND)] for x, y in p]
                         for p in parts]
                # tiles intersected per part (bbox test, per part avoids
                # province-spanning bboxes duplicating into dozens of tiles)
                tile_set = set()
                for p in parts:
                    xs = [c[0] for c in p]
                    ys = [c[1] for c in p]
                    for x in range(lng2tile(min(xs), z), lng2tile(max(xs), z) + 1):
                        for y in range(lat2tile(max(ys), z), lat2tile(min(ys), z) + 1):
                            tile_set.add((z, x, y))
                if not tile_set:
                    continue
                slim = ('{"type":"Feature","geometry":{"type":"MultiLineString",'
                        '"coordinates":%s},"properties":{"id":%d,"mtb":%s,"cf":%s}}'
                        % (json.dumps(parts, separators=(',', ':')), props['id'],
                           'true' if props.get('matched_to_budget') else 'false',
                           json.dumps(props.get('cost_flag'))))
                for key in tile_set:
                    h = handles.get(key)
                    if h is None:
                        h = handles[key] = (PARTS / ('%d_%d_%d.txt' % key)).open('w')
                    h.write(slim + '\n')
                    counts[key] += 1
            if n_feat % 5000 == 0:
                print(f'  {n_feat:,} features routed ({time.time() - t0:.0f}s)',
                      flush=True)
    for h in handles.values():
        h.close()

    # assemble tiles
    n_tiles = 0
    total_bytes = 0
    for key, n in counts.items():
        z, x, y = key
        parts = [ln for ln in (PARTS / ('%d_%d_%d.txt' % key)).read_text().splitlines()
                 if ln.strip()]
        assert len(parts) == n
        out_dir = TILES / str(z) / str(x)
        out_dir.mkdir(parents=True, exist_ok=True)
        out = out_dir / f'{y}.geojson'
        out.write_text('{"type":"FeatureCollection","features":['
                       + ','.join(parts) + ']}')
        n_tiles += 1
        total_bytes += out.stat().st_size
    shutil.rmtree(PARTS)

    for z in LEVELS:
        zs = [c for k, c in counts.items() if k[0] == z]
        zb = sum(f.stat().st_size for f in (TILES / str(z)).rglob('*.geojson'))
        print(f'z{z}: {len(zs)} tiles, {zb / 1e6:.0f} MB, '
              f'{sum(zs):,} feature-instances (avg {sum(zs) / max(len(zs), 1):.0f}/tile)')
    print(f'total: {n_tiles} tiles, {total_bytes / 1e6:.0f} MB | '
          f'{n_feat:,} source features | {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
