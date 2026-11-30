"""Enrich OSM subdivision candidate polygons with physical gating signals.

Streams the Philippines OSM PBF in a single pass (nodes + ways with locations,
no area assembly) to collect:
  - explicit gated tags on candidate ways (residential=gated|gated_community,
    gated=yes, gated_community=yes, landuse=gated_community, access=private)
  - gate barrier nodes (barrier=gate|lift_gate|swing_gate|boom_barrier)
  - restricted roads (highway=* with access=private|destination|no)
  - perimeter barriers (barrier=wall|fence)

Each candidate polygon from analysis/data/osm_ph_subdivision_candidates.geojson
is classified into:
  - explicitly_mapped: explicit gated/private tag on the polygon
  - high_confidence_gated: mapped gate(s) or restricted road(s) AND wall/fence
  - potentially_gated: some physical access-control indicator, incomplete evidence
  - unknown: no mapped access-control indicators (omitted from signals dict)

Output: analysis/data/osm_ph_gated_signals.json

Run from the repository root:

    python3 analysis/builders/osm_gated_signals.py --pbf /tmp/osm/philippines-latest.osm.pbf
"""

from __future__ import annotations

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import osmium
import shapely
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
CANDIDATES = ROOT / 'analysis/data/osm_ph_subdivision_candidates.geojson'
OUT = ROOT / 'analysis/data/osm_ph_gated_signals.json'

COS_LAT = math.cos(math.radians(12.5))
GATE_BARRIERS = {'gate', 'lift_gate', 'swing_gate', 'boom_barrier', 'sally_port'}
PERIMETER_BARRIERS = {'wall', 'fence'}
RESTRICTED_ACCESS = {'private', 'destination', 'no'}
EXPLICIT_RESIDENTIAL = {'gated', 'gated_community'}


def to_metric_xy(lng: float, lat: float) -> tuple[float, float]:
    return (lng * 111_320 * COS_LAT, lat * 110_540)


def project(geom):
    def _coords(xy):
        return np.column_stack([xy[:, 0] * 111_320 * COS_LAT, xy[:, 1] * 110_540])
    return shapely.transform(geom, _coords)


def sample_way_points(way) -> list[Point]:
    """Return up to 3 valid metric Points (start, mid, end) for a way."""
    coords = []
    for n in way.nodes:
        if n.location.valid():
            coords.append((n.location.lon, n.location.lat))
    if not coords:
        return []
    idxs = sorted({0, len(coords) // 2, len(coords) - 1})
    return [Point(*to_metric_xy(*coords[i])) for i in idxs]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--pbf', type=Path, required=True, help='Path to philippines-latest.osm.pbf')
    parser.add_argument('--out', type=Path, default=OUT)
    args = parser.parse_args()

    doc = json.loads(CANDIDATES.read_text(encoding='utf-8'))
    osm_ids = []
    buffered_polys = []
    explicit_ids = set()
    for feat in doc['features']:
        try:
            g = shape(feat['geometry'])
        except Exception:
            continue
        if g.is_empty:
            continue
        oid = feat['properties']['osm_id']
        osm_ids.append(oid)
        # 15 m buffer catches gates and perimeter walls drawn along the boundary.
        buffered_polys.append(project(g).buffer(15.0))
        if feat['properties'].get('kind') == 'residential_gated':
            explicit_ids.add(oid)

    tree = STRtree(buffered_polys)
    candidate_set = set(osm_ids)
    counts = defaultdict(lambda: {'gates': 0, 'restricted_roads': 0, 'perimeter_barriers': 0})

    fp = (
        osmium.FileProcessor(str(args.pbf), osmium.osm.NODE | osmium.osm.WAY)
        .with_locations()
    )
    for obj in fp:
        tags = obj.tags
        if not tags:
            continue
        if isinstance(obj, osmium.osm.Node):
            if tags.get('barrier') in GATE_BARRIERS and obj.location.valid():
                pt = Point(*to_metric_xy(obj.location.lon, obj.location.lat))
                for idx in tree.query(pt, predicate='intersects'):
                    counts[osm_ids[idx]]['gates'] += 1
        elif isinstance(obj, osmium.osm.Way):
            oid = f'w{obj.id}'
            if oid in candidate_set:
                if (
                    tags.get('gated') == 'yes'
                    or tags.get('gated_community') == 'yes'
                    or tags.get('residential') in EXPLICIT_RESIDENTIAL
                    or tags.get('landuse') == 'gated_community'
                    or tags.get('access') == 'private'
                ):
                    explicit_ids.add(oid)
            is_restricted_road = bool(tags.get('highway')) and tags.get('access') in RESTRICTED_ACCESS
            is_perimeter = tags.get('barrier') in PERIMETER_BARRIERS
            if not (is_restricted_road or is_perimeter):
                continue
            pts = sample_way_points(obj)
            if not pts:
                continue
            hit_ids = set()
            for pt in pts:
                for idx in tree.query(pt, predicate='intersects'):
                    hit_ids.add(osm_ids[idx])
            for hit in hit_ids:
                if is_restricted_road:
                    counts[hit]['restricted_roads'] += 1
                if is_perimeter:
                    counts[hit]['perimeter_barriers'] += 1

    signals = {}
    tier_counts = Counter()
    for oid in osm_ids:
        c = counts.get(oid)
        gates = c['gates'] if c else 0
        roads = c['restricted_roads'] if c else 0
        walls = c['perimeter_barriers'] if c else 0
        if oid in explicit_ids:
            tier = 'explicitly_mapped'
        elif (gates > 0 or roads > 0) and walls > 0:
            tier = 'high_confidence_gated'
        elif gates > 0 or roads > 0 or walls > 0:
            tier = 'potentially_gated'
        else:
            tier = 'unknown'
        tier_counts[tier] += 1
        if tier != 'unknown':
            signals[oid] = {
                'gated_tier': tier,
                'gates': gates,
                'restricted_roads': roads,
                'perimeter_barriers': walls,
            }

    payload = {
        'osm_source': doc.get('source', {}),
        'candidate_polygons': len(osm_ids),
        'tier_counts': dict(tier_counts),
        'signals': signals,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(json.dumps(payload['tier_counts'], indent=2))
    print(f'wrote {args.out} ({args.out.stat().st_size / 1e6:.2f} MB)')


if __name__ == '__main__':
    main()
