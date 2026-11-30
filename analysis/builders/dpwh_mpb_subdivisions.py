"""Join Senate-kept DPWH multi-purpose buildings (MPBs) to OSM subdivision candidates.

Inputs
- bettergov-2027-senate-mpb.xlsx, sheet "Senate 2027 MPB (Kept)": every MPB line
  that survives the Senate committee report (Annex A-4 change-only rows included).
- analysis/data/osm_ph_subdivision_candidates.geojson: named residential areas
  from the Philippines OSM extract (see osm_subdivision_candidates.py).
- web/public/data/dpwh.json: maps each workbook Line ID (`house-reading:N`, via
  `comparison.id`) to the explorer chain id, used to pick up PSGC locations.

Method
- An MPB is placed only where its title prints a PH coordinate pair. The Senate
  title is tried first, then the House title, as on the DPWH clustering page.
  Other MPBs are counted as "no printed coordinates" and are never geocoded.
- Containment is a point-in-polygon test on the OSM outline. The nearest
  candidate distance is reported for every placed MPB, so near-misses are visible.
- Distances are approximate: lon/lat is scaled by cos(12.5°) across the
  Philippines, which is within about 5% of a local metric projection.

Output: web/public/data/dpwh-mpb-subdivisions.json

Requires openpyxl, shapely and numpy. Run from the repository root:

    python3 analysis/builders/dpwh_mpb_subdivisions.py
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import openpyxl
import shapely
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
WORKBOOK = ROOT / 'bettergov-2027-senate-mpb.xlsx'
SHEET = 'All 2027 HB MPB (incl Cut)'
CANDIDATES = ROOT / 'analysis/data/osm_ph_subdivision_candidates.geojson'
GATED_SIGNALS = ROOT / 'analysis/data/osm_ph_gated_signals.json'
DPWH_BUNDLE = ROOT / 'web/public/data/dpwh.json'
PSGC = ROOT / 'web/public/data/dpwh-psgc-locations.json'
OUT = ROOT / 'web/public/data/dpwh-mpb-subdivisions.json'

COS_LAT = math.cos(math.radians(12.5))
# Same coordinate grammar and PH bounds as web/src/DpwhClusters.jsx.
COORD_RE = re.compile(r'(-?\d{1,2}\.\d{3,})\s*°?\s*,\s*(-?\d{2,3}\.\d{3,})\s*°?')
PH_LAT = (4, 22)
PH_LNG = (116, 128)
# Some titles split a decimal ("121 .186425"); close the gap before matching.
SPLIT_DECIMAL_RE = re.compile(r'(\d)\s+\.(\d)')


def to_metric_xy(lng, lat):
    return (lng * 111_320 * COS_LAT, lat * 110_540)


def project(geom):
    def _coords(xy):
        return np.column_stack([xy[:, 0] * 111_320 * COS_LAT, xy[:, 1] * 110_540])
    return shapely.transform(geom, _coords)


def parse_printed_coord(text):
    if not text:
        return None
    cleaned = SPLIT_DECIMAL_RE.sub(r'\1.\2', text)
    m = COORD_RE.search(cleaned)
    if not m:
        return None
    lat, lng = float(m.group(1)), float(m.group(2))
    if PH_LAT[0] <= lat <= PH_LAT[1] and PH_LNG[0] <= lng <= PH_LNG[1]:
        return lat, lng
    return None


def osm_url(osm_id: str) -> str:
    kind = 'way' if osm_id.startswith('w') else 'relation'
    return f'https://www.openstreetmap.org/{kind}/{osm_id[1:]}'


def read_senate_mpbs():
    wb = openpyxl.load_workbook(WORKBOOK, read_only=True, data_only=True)
    rows = list(wb[SHEET].iter_rows(values_only=True))
    header, data = rows[0], rows[1:]
    expected = ['Line ID', 'Region', 'DPWH Office', 'House Bill Title', 'Senate Title (if changed)']
    if list(header[:5]) != expected:
        raise SystemExit(f'Unexpected header in {SHEET!r}: {header[:5]}')
    return [r for r in data if r and r[0]]


def chain_ids_by_line(bundle):
    """Map workbook Line IDs (`house-reading:N`) to explorer chain ids."""
    out = {}
    for chain in bundle.get('chains', []):
        cmp_id = (chain.get('comparison') or {}).get('id')
        if cmp_id:
            out.setdefault(cmp_id, chain['id'])
    return out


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

    bundle = json.loads(DPWH_BUNDLE.read_text(encoding='utf-8'))
    psgc = json.loads(PSGC.read_text(encoding='utf-8')).get('locations', {})
    chain_by_line = chain_ids_by_line(bundle)

    mpbs = []
    no_coord_php = 0
    coord_source_counts = Counter()
    kind_inside = Counter()
    by_sub = defaultdict(list)

    for r in read_senate_mpbs():
        line_id, region, office, hb_title, senate_title = r[0], r[1], r[2], r[3], r[4]
        senate_php = r[8] or 0
        hb_php = r[7] or 0
        status = r[9] or ''
        a4_page = r[10]
        hb_link, senate_link = r[12] or '', r[13] or ''
        chain_id = chain_by_line.get(line_id, '')
        loc = psgc.get(chain_id) if chain_id else None
        muni = ''
        if loc and loc[2]:
            muni = f"{loc[3]}{', ' + loc[4] if loc[4] else ''}"

        coord, coord_source = None, ''
        for label, text in (('senate_title', senate_title), ('house_title', hb_title)):
            coord = parse_printed_coord(text)
            if coord:
                coord_source = label
                break
        if coord is None:
            no_coord_php += senate_php
            mpbs.append({
                'id': line_id, 'chain_id': chain_id, 'region': region, 'office': office,
                'title': senate_title or hb_title or '', 'hb_title': hb_title or '',
                'lat': None, 'lng': None, 'coord_source': '',
                'senate_php': senate_php, 'house_php': hb_php, 'status': status,
                'a4_page': a4_page, 'hb_link': hb_link, 'senate_link': senate_link,
                'municipality': muni, 'inside': [], 'nearest_m': None, 'nearest_osm_id': None,
                'nearest_name': '', 'nearest_kind': '',
            })
            continue

        lat, lng = coord
        coord_source_counts[coord_source] += 1
        pt = Point(*to_metric_xy(lng, lat))
        inside_idx = tree.query(pt, predicate='within')
        inside = sorted({poly_meta[i]['osm_id'] for i in inside_idx})
        nearest_idx, nearest_dist = tree.query_nearest(pt, return_distance=True, all_matches=False)
        nearest_i = int(nearest_idx[0]) if len(nearest_idx) else None
        nearest_m = round(float(nearest_dist[0]), 1) if nearest_i is not None else None

        for i in inside_idx:
            kind_inside[poly_meta[i]['kind']] += 1
            by_sub[poly_meta[i]['osm_id']].append(line_id)

        mpbs.append({
            'id': line_id, 'chain_id': chain_id, 'region': region, 'office': office,
            'title': senate_title or hb_title or '', 'hb_title': hb_title or '',
            'lat': lat, 'lng': lng, 'coord_source': coord_source,
            'senate_php': senate_php, 'house_php': hb_php, 'status': status,
            'a4_page': a4_page, 'hb_link': hb_link, 'senate_link': senate_link,
            'municipality': muni, 'inside': inside,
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
            'mpb_ids': sorted(ids),
        }

    placed = [m for m in mpbs if m['lat'] is not None]
    inside_any = [m for m in placed if m['inside']]
    nearest_within_100 = [m for m in placed if not m['inside'] and m['nearest_m'] is not None and m['nearest_m'] <= 100]
    senate_kept = [m for m in mpbs if m['status'] != 'cut']

    payload = {
        'generated_utc': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'workbook': WORKBOOK.name,
        'workbook_sheet': SHEET,
        'osm_source': source,
        'method': {
            'universe': 'All House MPB lines (All 2027 HB MPB (incl Cut) sheet); Senate-surviving subset is status != cut',
            'placement': 'Printed PH coordinate pair in the Senate title, else the House title',
            'containment': 'Point inside the OSM candidate outline (shapely within)',
            'distance': 'Approximate metres to nearest candidate outline (lon scaled by cos 12.5°)',
        },
        'counts': {
            'house_mpb_lines': len(mpbs),
            'house_mpb_php': sum(m['house_php'] for m in mpbs),
            'senate_mpb_lines': len(senate_kept),
            'senate_mpb_php': sum(m['senate_php'] for m in senate_kept),
            'cut_mpb_lines': len(mpbs) - len(senate_kept),
            'placed_with_printed_coords': len(placed),
            'placed_php': sum(m['house_php'] for m in placed),
            'no_printed_coords': len(mpbs) - len(placed),
            'no_printed_coords_php': no_coord_php,
            'inside_any_subdivision': len(inside_any),
            'inside_any_subdivision_php': sum(m['house_php'] for m in inside_any),
            'nearest_within_100m_outside': len(nearest_within_100),
            'candidate_polygons': len(polys),
            'polygons_with_mpb': len(subdivisions),
            'coord_source': dict(coord_source_counts),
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
