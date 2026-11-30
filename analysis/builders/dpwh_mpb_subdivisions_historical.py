"""Join historical DPWH multi-purpose buildings (FY 2015-2027) to OSM subdivision outlines.

Inputs
- analysis/data/bettergov-mpb-2015-2027/lines.csv: FY 2015-2027 DPWH MPB lines
  downloaded from https://budget-assets.bettergov.ph/hgab/2027/mpb-years/lines.csv.
- analysis/data/osm_ph_subdivision_candidates.geojson: named residential outlines
  extracted from the Philippines OSM PBF (osm_subdivision_candidates.py).

Method
- All 80,286 rows are tallied into per-year totals (`by_year`) so the UI shows
  the full denominator.
- Only rows with `placed_by == 'GPS in the title'` and valid PH coordinates are
  tested for point-in-polygon containment and written into `mpbs`. Rows placed
  only by barangay/municipality/city/province centroid are not tested against
  subdivision outlines.
- Amount per line (`amount_php`): `gaa_php` if present (FY 2015-2026), else
  `house_bill_php`, else `nep_php`.

Output: web/public/data/dpwh-mpb-subdivisions-historical.json

Run from the repository root:

    python3 analysis/builders/dpwh_mpb_subdivisions_historical.py
"""

from __future__ import annotations

import csv
import json
import math
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
LINES_CSV = ROOT / 'analysis/data/bettergov-mpb-2015-2027/lines.csv'
CANDIDATES = ROOT / 'analysis/data/osm_ph_subdivision_candidates.geojson'
GATED_SIGNALS = ROOT / 'analysis/data/osm_ph_gated_signals.json'
OUT = ROOT / 'web/public/data/dpwh-mpb-subdivisions-historical.json'

COS_LAT = math.cos(math.radians(12.5))
PH_LAT = (4.0, 22.0)
PH_LNG = (116.0, 128.0)


def to_metric_xy(lng: float, lat: float) -> tuple[float, float]:
    return (lng * 111_320 * COS_LAT, lat * 110_540)


def project(geom):
    def _coords(xy):
        return np.column_stack([xy[:, 0] * 111_320 * COS_LAT, xy[:, 1] * 110_540])
    return shapely.transform(geom, _coords)


def osm_url(osm_id: str) -> str:
    kind = 'way' if osm_id.startswith('w') else 'relation'
    return f'https://www.openstreetmap.org/{kind}/{osm_id[1:]}'


def parse_int(val: str | None) -> int:
    if not val:
        return 0
    try:
        return int(round(float(val)))
    except ValueError:
        return 0


def parse_float(val: str | None) -> float | None:
    if not val:
        return None
    try:
        return float(val)
    except ValueError:
        return None


def load_candidates():
    with CANDIDATES.open(encoding='utf-8') as fh:
        doc = json.load(fh)
    geoms, meta = [], []
    for feat in doc['features']:
        try:
            geom = shape(feat['geometry'])
        except Exception:
            continue
        if geom.is_empty:
            continue
        geoms.append(project(geom))
        props = feat['properties']
        meta.append({
            'osm_id': props['osm_id'],
            'name': props['name'],
            'kind': props['kind'],
            'tag_evidence': props['tag_evidence'],
        })
    return doc.get('source', {}), geoms, meta


def main():
    source, polys, poly_meta = load_candidates()
    tree = STRtree(polys)

    by_year = defaultdict(lambda: {'lines': 0, 'amount_php': 0, 'gps_lines': 0, 'gps_php': 0})
    placed_by_counts = Counter()
    kind_inside = Counter()
    by_sub = defaultdict(list)
    mpbs = []

    with LINES_CSV.open(encoding='utf-8-sig', newline='') as fh:
        for row in csv.DictReader(fh):
            yr = int(row['fiscal_year'])
            gaa_php = parse_int(row.get('gaa_php'))
            hb_php = parse_int(row.get('house_bill_php'))
            nep_php = parse_int(row.get('nep_php'))
            amount_php = gaa_php or hb_php or nep_php
            placed_by = (row.get('placed_by') or '').strip()
            placed_by_counts[placed_by or '(unplaced)'] += 1

            ys = by_year[yr]
            ys['lines'] += 1
            ys['amount_php'] += amount_php

            if placed_by != 'GPS in the title':
                continue
            lat = parse_float(row.get('latitude'))
            lng = parse_float(row.get('longitude'))
            if lat is None or lng is None or not (PH_LAT[0] <= lat <= PH_LAT[1] and PH_LNG[0] <= lng <= PH_LNG[1]):
                continue

            ys['gps_lines'] += 1
            ys['gps_php'] += amount_php

            pt = Point(*to_metric_xy(lng, lat))
            inside_idx = tree.query(pt, predicate='within')
            inside = sorted({poly_meta[i]['osm_id'] for i in inside_idx})
            nearest_idx, nearest_dist = tree.query_nearest(pt, return_distance=True, all_matches=False)
            nearest_i = int(nearest_idx[0]) if len(nearest_idx) else None
            nearest_m = round(float(nearest_dist[0]), 1) if nearest_i is not None else None

            line_id = row['line_id']
            for i in inside_idx:
                kind_inside[poly_meta[i]['kind']] += 1
                by_sub[poly_meta[i]['osm_id']].append(line_id)

            mpbs.append({
                'id': line_id,
                'year': yr,
                'region': row.get('region') or 'Unspecified',
                'office': row.get('dpwh_office') or '',
                'place': row.get('place') or '',
                'district': row.get('legislative_district') or '',
                'title': row.get('title') or '',
                'amount_php': amount_php,
                'gaa_php': gaa_php,
                'house_php': hb_php,
                'nep_php': nep_php,
                'lat': round(lat, 6),
                'lng': round(lng, 6),
                'inside': inside,
                'nearest_m': nearest_m,
                'nearest_osm_id': poly_meta[nearest_i]['osm_id'] if nearest_i is not None else None,
                'nearest_name': poly_meta[nearest_i]['name'] if nearest_i is not None else '',
                'nearest_kind': poly_meta[nearest_i]['kind'] if nearest_i is not None else '',
            })

    gated_map = json.loads(GATED_SIGNALS.read_text(encoding='utf-8')).get('signals', {}) if GATED_SIGNALS.exists() else {}
    meta_by_id = {m['osm_id']: m for m in poly_meta}
    subdivisions = {}
    for osm_id, ids in by_sub.items():
        m = meta_by_id[osm_id]
        g = gated_map.get(osm_id) or {}
        subdivisions[osm_id] = {
            'name': m['name'] or '(unnamed)',
            'kind': m['kind'],
            'tag_evidence': m['tag_evidence'],
            'osm_url': osm_url(osm_id),
            'gated_tier': g.get('gated_tier', 'unknown'),
            'gates': g.get('gates', 0),
            'restricted_roads': g.get('restricted_roads', 0),
            'perimeter_barriers': g.get('perimeter_barriers', 0),
            'mpb_ids': sorted(set(ids)),
        }

    inside_any = [m for m in mpbs if m['inside']]
    within_100 = [m for m in mpbs if not m['inside'] and m['nearest_m'] is not None and m['nearest_m'] <= 100]
    total_lines = sum(v['lines'] for v in by_year.values())
    total_php = sum(v['amount_php'] for v in by_year.values())

    payload = {
        'generated_utc': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'source_url': 'https://budget-assets.bettergov.ph/hgab/2027/mpb-years/lines.csv',
        'osm_source': source,
        'by_year': {str(k): by_year[k] for k in sorted(by_year)},
        'counts': {
            'total_lines': total_lines,
            'total_php': total_php,
            'gps_lines': len(mpbs),
            'gps_php': sum(m['amount_php'] for m in mpbs),
            'inside_any_subdivision': len(inside_any),
            'inside_any_subdivision_php': sum(m['amount_php'] for m in inside_any),
            'nearest_within_100m_outside': len(within_100),
            'candidate_polygons': len(polys),
            'polygons_with_mpb': len(subdivisions),
            'placed_by': dict(placed_by_counts),
            'inside_by_kind': dict(kind_inside),
        },
        'subdivisions': subdivisions,
        'mpbs': mpbs,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(json.dumps(payload['counts'], indent=2, ensure_ascii=False))
    print(f'wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB)')


if __name__ == '__main__':
    main()
