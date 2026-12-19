"""Rescore the explorer's stage rows using the GEOAGRI v2 matcher."""
import json
import subprocess
import sys
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

from shapely import transform, from_geojson
from shapely.geometry import Point
from shapely.strtree import STRtree

BASE = Path(__file__).resolve().parents[2]
DATA = BASE / 'other-analysis/data'
WEB = BASE / 'web/public/data/fmr'
sys.path.extend([str(DATA.parent), str(BASE / 'DA_FMR_DATA/Geoagri_API')])
from build_fmr_final_dataset import parse_title_locality
import match_budget_to_geoagri_v2 as v2


def proposals():
    # Detail tiles contain whole multipart roads. Deduplicate boundary copies.
    seen = set()
    for path in sorted((WEB / 'lgu_proposals/tiles/11').rglob('*.geojson')):
        for feature in json.loads(path.read_text())['features']:
            p = feature['properties']
            if p['id'] in seen:
                continue
            seen.add(p['id'])
            yield dict(id=p['id'], road_name=p['road'], municipality=p['muni'],
                       province=p['prov'], barangay=p['brgy'], status=p['status'],
                       estimate_project_cost=p['cost'], estimate_road_length=p['length_km']), feature['geometry']
    if not seen:
        raise ValueError('Build LGU z11 tiles first')
    for p in json.loads((DATA / 'geoagri_fmr_geometry.json').read_text())['proposals']:
        if p['id'] not in seen:
            yield {**p, **p['location']}, dict(type='MultiLineString', coordinates=p['coordinates']['lines'])


def main():
    chains = json.loads(subprocess.check_output(['node', Path(__file__).with_name('fmr_match_rows.mjs')]))
    metas, lines = [], []
    provinces = defaultdict(list)
    for meta, geometry in proposals():
        line = from_geojson(json.dumps(geometry))
        if line.is_empty or not line.is_valid or not line.length:
            continue
        provinces[v2.norm(meta['province'])].append(len(lines))
        metas.append(meta)
        lines.append(line)
    tree = STRtree(lines)
    print(len(lines), 'alignments', flush=True)

    # Same UTM projection and point-to-line distances as v2. Reuse projected
    # multipart traces across stages and nearby chains.
    @lru_cache(maxsize=4096)
    def projected(i, zone):
        transformer = v2.utm_transformer(zone * 6 - 177, 10)
        return transform(lines[i], transformer.transform, interleaved=False)

    @lru_cache(None)
    def match(title, amount, endpoints):
        row = dict(title=title, amount=amount, **parse_title_locality(title))
        candidates = set()
        if endpoints:
            a, b = endpoints
            candidates = set(tree.query(Point(a).buffer(v2.QUERY_DEG))) & set(tree.query(Point(b).buffer(v2.QUERY_DEG)))
        if not candidates:
            candidates = provinces.get(v2.norm(row['province'])) or range(len(lines))
        best = None
        for i in candidates:
            meta = metas[i]
            if endpoints:
                # A bounding-box miss at both ends beyond 5 km cannot pass
                # the v2 distance veto. Avoid projecting distant geometries.
                x0, y0, x1, y1 = lines[i].bounds
                if all(x < x0-.06 or x > x1+.06 or y < y0-.06 or y > y1+.06 for x,y in endpoints):
                    continue
                transformer = v2.utm_transformer(*a)
                line = projected(i, int((a[0] + 180) // 6))
                distances = tuple(line.distance(Point(*transformer.transform(*pt))) for pt in endpoints)
            else:
                distances = None
            score, evidence = v2.score_candidate(row, meta, distances)
            if evidence.get('spatial') == 'far_veto':
                continue
            if best is None or (score, -meta['id']) > (best['score'], -best['pid']):
                best = dict(pid=meta['id'], road=meta['road_name'], score=score, evidence=evidence)
        if not best or best['score'] < v2.POSSIBLE:
            return None
        return dict(best, score=round(best['score'], 5),
                    tier='strong' if best['score'] >= v2.STRONG else 'possible')

    counts = Counter()
    for n, c in enumerate(chains):
        if n % 250 == 0:
            print(n, 'chains processed', flush=True)
        for row in c['rows']:
            endpoints = tuple(map(tuple, row['endpoints'])) if row['endpoints'] else None
            row['match'] = match(row['title'], row['amount'], endpoints)
            if row['match']:
                counts[row['stage']] += 1
    print(counts)
    (DATA / 'geoagri_chain_matches.json').write_text(json.dumps(chains, ensure_ascii=False, indent=1)+'\n')


if __name__ == '__main__':
    main()
