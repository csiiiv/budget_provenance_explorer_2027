"""Extract candidate residential-subdivision polygons from an OSM PBF extract.

Input: a Philippines OpenStreetMap extract (Geofabrik `philippines-latest.osm.pbf`).
Output: GeoJSON FeatureCollection of named residential areas, one feature per
OSM area (closed way or multipolygon relation), with a `kind` property that
records which OSM tag matched. Nothing here is a legal or licensing record:
OSM tagging of private subdivisions is partial and inconsistent, so every
downstream claim must carry the tag evidence.

Requires `osmium` (pyosmium) and `shapely` (not part of the stdlib-only
exporters). Run with:

    python3 analysis/builders/osm_subdivision_candidates.py \
        --pbf /path/to/philippines-latest.osm.pbf \
        --out analysis/data/osm_ph_subdivision_candidates.geojson

    python3 analysis/builders/osm_subdivision_candidates.py --pbf ... --census

`--census` prints tag-value counts for the candidate keys and exits, so the
matching rules below can be checked against the real extract before a bundle
is written.
"""

from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path

import osmium
import shapely
from shapely import wkb as shapely_wkb
from shapely.geometry import mapping

# Keywords that mark a named residential development in Philippine OSM names.
# Deliberately narrow: "Village" and "Park" also name barangays, plazas, and
# parks, so every keyword match is recorded with its tag evidence.
SUBDIVISION_NAME_RE = re.compile(
    r"\b(subd|subdivision|village|homes?|heights|estates?|executive|garden|gardens|"
    r"residences?|townhomes?|hills|parkwood|park homes|park village)\b",
    re.IGNORECASE,
)

CENSUS_KEYS = ('place:PH', 'place', 'landuse', 'residential')
# place=village is left out: in the PH extract it mostly tags barangay-level
# places (27,863 objects), not private subdivisions.
NEIGHBOURHOOD_PLACES = {'neighbourhood', 'suburb', 'quarter'}
GATED_RESIDENTIAL = {'gated', 'subdivision', 'estate'}

# Geometry tolerance: simplify to ~5 m, then round to ~0.1 m, to keep the
# candidate file small enough to regenerate and keep out of git.
SIMPLIFY_DEG = 0.00005
PRECISION_DEG = 1e-6


def classify(tags):
    """Return (kind, reason) for an area's tags, or None if it is not a candidate.

    Checked in order; the first match wins. Counts are from the Philippines
    extract census (see --census).

      - place_ph_subdivision: place:PH=subdivision (204 objects)
      - place_subdivision: place=subdivision (48 objects)
      - residential_gated: landuse=residential with residential=gated|subdivision|estate (~540)
      - place_neighbourhood: named place=neighbourhood|suburb|quarter (broad; includes non-residential)
      - residential_named_keyword: named landuse=residential with a subdivision-style name
      - residential_named: named landuse=residential, other name (broadest residential tier)
    """
    name = tags.get('name') or tags.get('name:en')
    if tags.get('place:PH') == 'subdivision':
        return 'place_ph_subdivision', 'place:PH=subdivision'
    if tags.get('place') == 'subdivision':
        return 'place_subdivision', 'place=subdivision'
    if tags.get('landuse') == 'residential' and tags.get('residential') in GATED_RESIDENTIAL:
        return 'residential_gated', f"landuse=residential + residential={tags.get('residential')}"
    if name and tags.get('place') in NEIGHBOURHOOD_PLACES:
        return 'place_neighbourhood', f"place={tags.get('place')}"
    if name and tags.get('landuse') == 'residential':
        if SUBDIVISION_NAME_RE.search(name):
            return 'residential_named_keyword', 'landuse=residential + subdivision-style name'
        return 'residential_named', 'landuse=residential'
    return None


def run_census(pbf_path: Path, limit: int | None) -> None:
    """Count tag values for the candidate keys across the extract."""
    counts = {key: Counter() for key in CENSUS_KEYS}
    seen = 0
    fp = osmium.FileProcessor(str(pbf_path), osmium.osm.NODE | osmium.osm.WAY | osmium.osm.RELATION)
    for obj in fp:
        seen += 1
        if limit and seen > limit:
            break
        tags = obj.tags
        for key in CENSUS_KEYS:
            value = tags.get(key)
            if value is not None:
                counts[key][value] += 1
        if 'place:PH' in tags:
            counts['place:PH'][f'__named={bool(tags.get("name"))}'] += 1
    for key in CENSUS_KEYS:
        print(f'== {key} (top 25)')
        for value, n in counts[key].most_common(25):
            print(f'  {n:>9,}  {value}')


def extract(pbf_path: Path, out_path: Path, limit: int | None) -> dict:
    """Write candidate polygons as GeoJSON and return a summary of the run."""
    wkb_factory = osmium.geom.WKBFactory()
    interesting_keys = ['place', 'place:PH', 'landuse']
    features = []
    by_kind = Counter()
    seen = 0

    # Area assembly needs nodes, ways and relations read from the file, so the
    # reader keeps every entity type and non-area objects are skipped below.
    # The key filter goes on with_areas(): it only limits which multipolygon
    # relations are assembled. Member ways keep their geometry, which a
    # filter on the output stream would drop.
    fp = (
        osmium.FileProcessor(str(pbf_path))
        .with_areas(osmium.filter.KeyFilter(*interesting_keys))
    )
    for area in fp:
        if not isinstance(area, osmium.osm.Area):
            continue
        seen += 1
        if limit and seen > limit:
            break
        tags = {t.k: t.v for t in area.tags}
        match = classify(tags)
        if match is None:
            continue
        kind, reason = match
        try:
            geom = shapely_wkb.loads(wkb_factory.create_multipolygon(area), hex=True)
        except RuntimeError:
            # Invalid or unclosed rings are skipped rather than repaired silently.
            continue
        if geom.is_empty:
            continue
        if not geom.is_valid:
            geom = geom.buffer(0)
        geom = geom.simplify(SIMPLIFY_DEG, preserve_topology=True)
        geom = shapely.set_precision(geom, PRECISION_DEG)
        if geom.is_empty:
            continue
        by_kind[kind] += 1
        features.append({
            'type': 'Feature',
            'geometry': mapping(geom),
            'properties': {
                'osm_id': f"{'w' if area.from_way() else 'r'}{area.orig_id()}",
                'name': tags.get('name') or tags.get('name:en') or '',
                'kind': kind,
                'tag_evidence': reason,
                'place': tags.get('place', ''),
                'landuse': tags.get('landuse', ''),
                'addr_neighbourhood': tags.get('addr:neighbourhood', ''),
            },
        })

    header = osmium.io.Reader(str(pbf_path)).header()
    source = {
        'pbf_file': pbf_path.name,
        'replication_timestamp': header.get('osmosis_replication_timestamp') or '',
        'writing_program': header.get('writingprogram') or '',
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open('w', encoding='utf-8') as fh:
        json.dump({'type': 'FeatureCollection', 'source': source, 'features': features},
                  fh, ensure_ascii=False)
    return {'source': source, 'areas_scanned': seen,
            'features_written': len(features), 'by_kind': dict(by_kind)}


def main() -> None:
    root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    parser.add_argument('--pbf', type=Path, required=True, help='Path to philippines-latest.osm.pbf')
    parser.add_argument('--out', type=Path, default=root / 'analysis/data/osm_ph_subdivision_candidates.geojson')
    parser.add_argument('--census', action='store_true', help='Print tag-value counts and exit')
    parser.add_argument('--limit', type=int, default=None, help='Stop after N objects (testing only)')
    args = parser.parse_args()

    if args.census:
        run_census(args.pbf, args.limit)
        return
    summary = extract(args.pbf, args.out, args.limit)
    print(json.dumps(summary, indent=2))


if __name__ == '__main__':
    main()
