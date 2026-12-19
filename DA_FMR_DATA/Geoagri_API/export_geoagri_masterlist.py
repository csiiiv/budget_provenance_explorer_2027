#!/usr/bin/env python3
"""Freeze the GEOAGRI API dataset into a static, committed snapshot.

Input preference:
  1. geoagri_full_snapshot.jsonl  — the COMPLETE dataset, harvested page-by-page
     from the unfiltered list endpoint by harvest_geoagri_full.py (32,855
     records as of 2026-12-19).
  2. geoagri_cache/               — per-(municipality, province) budget-locality
     harvest from build_geoagri_enrichment.py (fallback subset).

Outputs (committed):
  DA_FMR_DATA/Geoagri_API/geoagri_masterlist.json
      id-indexed records with slimmed geometry (centroid / first / last +
      api_detail_url for refetching the full MultiLineString).

  web/public/data/fmr/geoagri/masterlist.json
      FeatureCollection for the map layer "API masterlist": one point or
      first->last chord per record, layer properties included.
  web/public/data/fmr/geoagri_masterlist_count.json
      Summary (records, status counts) for page headers.

Run after either harvest:
  python3 export_geoagri_masterlist.py
"""
import json
import time
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent
REPO = Path(__file__).resolve().parents[2]
SNAPSHOT = BASE / 'geoagri_full_snapshot.jsonl'
CACHE = BASE / 'geoagri_cache'
OUT = BASE / 'geoagri_masterlist.json'
WEB_DIR = REPO / 'web' / 'public' / 'data' / 'fmr' / 'geoagri'
WEB_OUT = WEB_DIR / 'masterlist.json'
WEB_COUNT = REPO / 'web' / 'public' / 'data' / 'fmr' / 'geoagri_masterlist_count.json'

PH_LAT = (4.5, 21.5)
PH_LNG = (116.5, 127.0)


def in_ph(lat, lng):
    return (lat is not None and lng is not None
            and PH_LAT[0] <= float(lat) <= PH_LAT[1]
            and PH_LNG[0] <= float(lng) <= PH_LNG[1])


def slim_from_full(rec):
    """Normalize a raw list-endpoint record into the slim shape used by the
    enrichment pipeline (geometry: centroid/first/last/vertex_count)."""
    coords = rec.get('coordinates') or {}
    first, last = coords.get('first_coordinate') or {}, coords.get('last_coordinate') or {}
    cen = coords.get('centroid') or {}
    gj = coords.get('geojson') or {}
    lines = gj.get('coordinates') or []
    nverts = sum(len(line) for line in lines)
    lat, lng = cen.get('lat'), cen.get('lng')
    ok = in_ph(lat, lng)
    loc = rec.get('location') or {}
    return {
        'id': rec['id'],
        'fmrcode': rec.get('fmrcode'),
        'road_name': rec.get('road_name'),
        'status': rec.get('status'),
        'location': {k: loc.get(k) for k in
                     ('region', 'province', 'district', 'municipality', 'barangay')
                     if loc.get(k)},
        'estimate_road_length': rec.get('estimate_road_length'),
        'road_width': rec.get('road_width'),
        'estimate_project_cost': rec.get('estimate_project_cost'),
        'counterpart_amount': rec.get('counterpart_amount'),
        'geometry': {
            'centroid': {'lat': lat, 'lng': lng} if ok else None,
            'first': {'lat': first.get('lat'), 'lng': first.get('lng')} if ok else None,
            'last': {'lat': last.get('lat'), 'lng': last.get('lng')} if ok else None,
            'vertex_count': nverts,
            'flag': 'valid' if ok else 'invalid',
            'api_detail_url': f'https://geoagri.bafe.gov.ph/api/fmr-proposals/{rec["id"]}/',
        },
    }


def load_full_snapshot():
    if not SNAPSHOT.exists():
        return []
    records, seen = [], set()
    with SNAPSHOT.open() as fh:
        for line in fh:
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue  # partial line from an interrupted append
            if rec.get('id') in seen:
                continue
            seen.add(rec['id'])
            records.append(slim_from_full(rec))
    return records


def load_pair_cache():
    records, seen = [], set()
    for f in sorted(CACHE.glob('*.json')):
        for g in json.loads(f.read_text()):
            if g['id'] not in seen:
                seen.add(g['id'])
                records.append(g)
    return records


def main():
    t0 = time.time()
    full = load_full_snapshot()
    if full:
        source_note = ('complete dataset, unfiltered list endpoint '
                       '(harvest_geoagri_full.py)')
        records = full
    else:
        source_note = 'budget-locality pairs (build_geoagri_enrichment.py)'
        records = load_pair_cache()
    status_counts = Counter(r.get('status') for r in records)
    print(f'{len(records)} unique records from {source_note} '
          f'in {time.time() - t0:.0f}s')
    print('status:', dict(status_counts))

    OUT.write_text(json.dumps({
        'metadata': {
            'generated': time.strftime('%Y-%m-%d %H:%M'),
            'source': 'https://geoagri.bafe.gov.ph/api/fmr-proposals/ (list endpoint)',
            'coverage': source_note,
            'api_total_at_harvest': 32855,
            'records': len(records),
            'status_counts': dict(status_counts),
            'note': 'Geometry is centroid/first/last only. Fetch '
                    'geometry.api_detail_url for the full MultiLineString.',
        },
        'records': records,
    }, ensure_ascii=False, separators=(',', ':')))
    print('wrote', OUT, f'{OUT.stat().st_size / 1e6:.1f} MB')

    # ---- web layer: FeatureCollection, one Feature per record ----
    WEB_DIR.mkdir(parents=True, exist_ok=True)
    features, skipped_geo = [], 0
    for r in records:
        geo = r.get('geometry') or {}
        cen = geo.get('centroid') or {}
        lat, lng = cen.get('lat'), cen.get('lng')
        first, last = geo.get('first'), geo.get('last')
        loc = r.get('location') or {}
        props = {
            'id': r['id'],
            'road': r.get('road_name'),
            'muni': loc.get('municipality'),
            'prov': loc.get('province'),
            'brgy': loc.get('barangay'),
            'status': r.get('status'),
            'evaluated': r.get('status') == 'EVALUATED',
            'length_km': r.get('estimate_road_length'),
            'cost': r.get('estimate_project_cost'),
        }
        if in_ph(lat, lng) and first and last and in_ph(first.get('lat'), first.get('lng')) \
                and in_ph(last.get('lat'), last.get('lng')):
            geometry = {
                'type': 'LineString',
                'coordinates': [[first['lng'], first['lat']],
                                [last['lng'], last['lat']]],
            }
            # Mirror the web tile convention so ProposalDrawer can render
            # endpoint coordinates without reading geometry.
            props.update(start_lat=first['lat'], start_lng=first['lng'],
                         end_lat=last['lat'], end_lng=last['lng'], parts=1)
        elif in_ph(lat, lng):
            geometry = {'type': 'Point', 'coordinates': [lng, lat]}
            props.update(start_lat=lat, start_lng=lng, end_lat=lat, end_lng=lng, parts=1)
        else:
            skipped_geo += 1
            continue
        features.append({'type': 'Feature', 'properties': props,
                         'geometry': geometry})

    WEB_OUT.write_text(json.dumps({
        'type': 'FeatureCollection',
        'metadata': {
            'generated': time.strftime('%Y-%m-%d %H:%M'),
            'features': len(features),
            'source': f'GEOAGRI API masterlist ({source_note})',
        },
        'features': features,
    }, ensure_ascii=False, separators=(',', ':')))
    print(f'wrote {WEB_OUT} ({WEB_OUT.stat().st_size / 1e6:.1f} MB): '
          f'{len(features)} features, {skipped_geo} skipped (bad geometry)')

    summary = {
        'generated': time.strftime('%Y-%m-%d %H:%M'),
        'records': len(records),
        'map_features': len(features),
        'status_counts': dict(status_counts),
    }
    WEB_COUNT.write_text(json.dumps(summary, indent=1))
    print('wrote', WEB_COUNT)


if __name__ == '__main__':
    main()
