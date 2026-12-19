#!/usr/bin/env python3
"""Build the v2 match overlay for the national explorer.

Inverts geoagri_match_v2.json (budget-row -> geoagri alignment) into a
geoagri-id-keyed map the explorer can join client-side:

  explorer/v2_matches.json — { "<geoagri_id>": {
        "v": "<best verdict>",            # confirmed > spatial > possible
        "rows": [ { b, s, t, amt, ds, de, ts }, … ]   # budget links, amt desc
  } }

Run after match_budget_to_geoagri_v2.py:
  python3 DA_FMR_DATA/build_v2_explorer_overlay.py
"""
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent
ORDER = {'confirmed': 3, 'spatial': 2, 'possible': 1, 'demoted': 0}

results = json.loads((DATA / 'geoagri_match_v2.json').read_text())['results']
out = {}
for r in results:
    m = r.get('match')
    if not m or r['verdict'] == 'none' or m.get('geoagri_id') is None:
        continue
    gid = str(m['geoagri_id'])
    ev = m.get('evidence') or {}
    entry = out.setdefault(gid, {'v': r['verdict'], 'rows': []})
    if ORDER.get(r['verdict'], -1) > ORDER.get(entry['v'], -1):
        entry['v'] = r['verdict']
    # source label: keep NEP/HGAB short codes; Senate 2R / BICAM annex rows
    # get their own labels so the overlay distinguishes the new stages.
    src = r['source']
    entry['rows'].append({
        'b': r['budget_id'],
        's': src,
        't': r.get('title_da_corrected') or r['title'],
        'amt': r.get('amount_php'),
        'ds': ev.get('d_start_m'),
        'de': ev.get('d_end_m'),
        'ts': ev.get('title_sim'),
    })
for e in out.values():
    e['rows'].sort(key=lambda x: -(x.get('amt') or 0))

dest = DATA / 'explorer/v2_matches.json'
dest.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
counts = {}
src_counts = {}
for e in out.values():
    counts[e['v']] = counts.get(e['v'], 0) + 1
    for row in e['rows']:
        src_counts[row['s']] = src_counts.get(row['s'], 0) + 1
print(f'wrote {dest} ({dest.stat().st_size/1e6:.2f} MB): '
      f'{len(out)} alignments | verdicts {counts} | budget links {src_counts}')
