#!/usr/bin/env python3
"""Stage 1 — convert the 17-region GEOAGRI shapefile export to per-region
Parquet. Pure format conversion: raw WKB geometries, no simplification
(topology-preserving GEOS simplify is pathologically slow on these dense
GPS traces; simplification belongs at emission time).

Memory-safe: reads in chunks (max_features per read), writes immediately,
peak RSS stays ~1 chunk. Resume: skips regions whose parquet exists.

Layout per part: attribute columns + `geom_wkb` (binary, EPSG:4326, raw).

Usage:
  python3 convert_geoagri_to_parquet.py [--chunk 512] [--refresh]

Output: DA_FMR_DATA/geoagri_national_pq/<region_dir>.parquet
"""
import argparse
import time
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pyogrio
from shapely import to_wkb

BASE = Path(__file__).resolve().parent
DEFAULT_ROOT = Path('/media/temp/3dbc81e7-b4e7-4209-a85b-3f0afb0a5253'
                    '/Downloads/LGU-FMR/LGU FMR PROPOSALS_11062026')

FIELD_MAP = {
    'id': 'id', 'road_name': 'road_name', 'road_width': 'road_width',
    'estimate_r': 'estimate_road_length', 'estimate_p': 'estimate_project_cost',
    'status': 'status', 'reg_proper': 'region', 'reg_short_': 'reg_short_name',
    'district': 'district', 'province': 'province',
    'municipali': 'municipality', 'barangay': 'barangay',
}

ATTR_SCHEMA = pa.schema([
    ('id', pa.int64()), ('road_name', pa.string()), ('road_width', pa.float64()),
    ('estimate_road_length', pa.float64()), ('estimate_project_cost', pa.float64()),
    ('status', pa.string()), ('region', pa.string()), ('reg_short_name', pa.string()),
    ('district', pa.string()), ('province', pa.string()),
    ('municipality', pa.string()), ('barangay', pa.string()),
    ('region_dir', pa.string()), ('geom_wkb', pa.binary()),
])


def _clean(v):
    if v is None:
        return None
    try:
        if v != v:  # NaN
            return None
    except TypeError:
        pass
    if isinstance(v, float) and v in (float('inf'), float('-inf')):
        return None
    return v


def _rss_mb():
    try:
        with open('/proc/self/status') as f:
            for line in f:
                if line.startswith('VmRSS'):
                    return int(line.split()[1]) / 1024
    except OSError:
        pass
    return -1


def convert_region(shp, out, chunk):
    """Stream one region shapefile -> parquet, chunk by chunk, raw WKB."""
    n_total = pyogrio.read_info(str(shp))['features']
    writer = None
    t0 = time.time()
    offset = 0
    n_kept = 0
    while offset < n_total:
        g = pyogrio.read_dataframe(str(shp), skip_features=offset,
                                   max_features=chunk, read_geometry=True)
        if len(g) == 0:
            break
        g = g.rename(columns={k: v for k, v in FIELD_MAP.items() if k in g.columns})
        region_dir = shp.parent.parent.name

        rows = {name: [] for name in ATTR_SCHEMA.names}
        # vectorized WKB encode of the whole chunk at once
        wkb_values = to_wkb(g.geometry.values) if len(g) else []
        for i, rec in enumerate(g.itertuples(index=False)):
            d = rec._asdict()
            d.pop('geometry', None)
            d['region_dir'] = region_dir
            d['geom_wkb'] = wkb_values[i] if wkb_values is not None and i < len(wkb_values) else None
            for name in ATTR_SCHEMA.names:
                v = d.get(name)
                if name == 'geom_wkb':
                    pass  # bytes or None — never coerce
                elif name in ('id', 'road_width', 'estimate_road_length',
                              'estimate_project_cost'):
                    try:
                        v = None if v is None else float(v)
                        if name == 'id':
                            v = int(v)
                    except (TypeError, ValueError):
                        v = None
                else:
                    v = None if v is None else (str(v) if not isinstance(v, str) else v)
                rows[name].append(_clean(v))

        arrays = [pa.array(rows[n], type=ATTR_SCHEMA.field(n).type)
                  for n in ATTR_SCHEMA.names]
        table = pa.Table.from_arrays(arrays, schema=ATTR_SCHEMA)
        if writer is None:
            writer = pq.ParquetWriter(out, ATTR_SCHEMA)
        writer.write_table(table)
        offset += len(g)
        n_kept += len(g)
        print(f'    {n_kept:,}/{n_total:,} features  '
              f'({time.time() - t0:.0f}s, rss {int(_rss_mb())} MB)', flush=True)
    if writer is not None:
        writer.close()
    return n_kept


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--chunk', type=int, default=512)
    ap.add_argument('--refresh', action='store_true')
    args = ap.parse_args()

    shps = sorted(DEFAULT_ROOT.glob('*/*/fmr_profile_flipLine.shp'))
    if not shps:
        raise SystemExit(f'no shapefiles under {DEFAULT_ROOT}')
    print(f'{len(shps)} region shapefiles', flush=True)

    out_dir = BASE / 'geoagri_national_pq'
    out_dir.mkdir(exist_ok=True)
    t0 = time.time()
    for shp in shps:
        region_dir = shp.parent.parent.name
        out = out_dir / f'{region_dir}.parquet'
        if out.exists() and not args.refresh:
            old_region = pq.ParquetFile(out)
            old_n = old_region.metadata.num_rows
            expected = pyogrio.read_info(str(shp))['features']
            if old_n == expected:
                print(f'  {region_dir}: exists ({old_n:,} rows), skip', flush=True)
                continue
            # partial part from an interrupted run — rebuild it
            print(f'  {region_dir}: partial ({old_n:,}/{expected:,}), rebuilding',
                  flush=True)
            out.unlink()
        print(f'  {region_dir}: starting ({shp.stat().st_size / 1e9:.2f} GB shp)',
              flush=True)
        try:
            n = convert_region(shp, out, args.chunk)
            print(f'  {region_dir}: {n:,} features -> {out.name} '
                  f'({out.stat().st_size / 1e6:.1f} MB, {time.time() - t0:.0f}s, '
                  f'rss {int(_rss_mb())} MB)', flush=True)
        except Exception as e:
            out.unlink(missing_ok=True)
            print(f'  {region_dir}: FAILED after {time.time() - t0:.0f}s: {e!r}',
                  flush=True)
            raise
    print(f'done in {time.time() - t0:.0f}s', flush=True)


if __name__ == '__main__':
    main()
