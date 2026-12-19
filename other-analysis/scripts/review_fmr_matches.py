"""Check both tile levels against the stage results and export review tables."""
import csv
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'other-analysis/data'
TILES = ROOT / 'web/public/data/fmr/geoagri/tiles'


def read_tiles(z):
    pairs = {}
    for path in (TILES / str(z)).rglob('*.geojson'):
        for f in json.loads(path.read_text())['features']:
            p = f['properties']
            assert all(len(line) >= 2 and all(116 <= x <= 127.5 and 4 <= y <= 21.5 for x, y in line)
                       for line in f['geometry']['coordinates']), p['pid']
            lines = f['geometry']['coordinates']
            assert len(lines) == p['parts']
            assert lines[0][0] == [p['start_lng'], p['start_lat']]
            assert lines[-1][-1] == [p['end_lng'], p['end_lat']]
            pairs[p['chain'], p['pid']] = p
    return pairs


def main():
    tiles = read_tiles(9)
    assert tiles and tiles == read_tiles(8)
    links = json.loads((TILES.parent / 'links.json').read_text())
    assert len(links) == len(tiles)
    assert {(p['chain'], p['pid']) for p in links} == tiles.keys()
    for link in links:
        feature = tiles[link['chain'], link['pid']]
        (west, south), (east, north) = link.pop('bounds')
        for end in ('start', 'end'):
            assert west <= link[end + '_lng'] <= east
            assert south <= link[end + '_lat'] <= north
        assert all(feature[k] == v for k, v in link.items())
    chains = json.loads((OUT / 'geoagri_chain_matches.json').read_text())
    pairs = defaultdict(list)
    evidence = ['title_sim', 'muni_match', 'prov_match', 'brgy_match', 'cost_ratio',
                'php_per_m', 'spatial', 'd_start_m', 'd_end_m']
    rows = []
    for c in chains:
        assert c['rows'], c['chain']
        for r in c['rows']:
            m = r['match'] or {}
            if m:
                pairs[c['chain'], m['pid']].append(r)
            rows.append([c['chain'], r['stage'], r['id'], r['title'], r['amount'],
                         m.get('pid'), m.get('road'), m.get('tier', 'none'), m.get('score'),
                         *[m.get('evidence', {}).get(k) for k in evidence], r['endpoints']])
    assert pairs.keys() == {k for k, p in tiles.items() if not p['historical']}
    for key, group in pairs.items():
        assert tiles[key]['stages'] == ', '.join(r['stage'] for r in group)
        assert tiles[key]['score'] == max(r['match']['score'] for r in group)
    with (OUT / 'geoagri_stage_review.csv').open('w', newline='', encoding='utf-8-sig') as f:
        writer = csv.writer(f, lineterminator='\n')
        writer.writerow(['chain', 'stage', 'budget_row_id', 'title', 'amount_php', 'pid',
                         'proposal_road', 'tier', 'score', *evidence, 'endpoints_lon_lat'])
        writer.writerows(rows)
    with (OUT / 'geoagri_historical_only.csv').open('w', newline='', encoding='utf-8-sig') as f:
        writer = csv.writer(f, lineterminator='\n')
        fields = ['chain', 'pid', 'road', 'tier', 'score', 'via']
        writer.writerow(fields + ['other_pids_in_rerun'])
        for key in sorted(tiles.keys() - pairs.keys()):
            other = ', '.join(str(pid) for c, pid in pairs if c == key[0])
            writer.writerow([tiles[key][a] for a in fields] + [other])
    print(len(chains), 'chains,', len(rows), 'stage rows,', len(pairs), 'rescored links,',
          len(tiles) - len(pairs), 'historical only')


if __name__ == '__main__':
    main()
