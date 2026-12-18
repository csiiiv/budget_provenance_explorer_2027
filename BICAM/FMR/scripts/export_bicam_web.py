#!/usr/bin/env python3
"""Export the BICAM FMR stage bundle for the web app.

Writes web/public/data/fmr/bicam.json from the mapped snapshot
(bicam_fmr_mapped.json): per-line rows with NEP×HGAB×SGAB×BICAM presence
codes, House→BICAM deltas, House / 2R / NEP links, replacement pairs, plus
regional before/after rollups and the national control.

Run: python3 BICAM/FMR/scripts/export_bicam_web.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MAPPED = ROOT / 'BICAM' / 'FMR' / 'data' / 'derived' / 'bicam_fmr_mapped.json'
SNAP = ROOT / 'BICAM' / 'FMR' / 'data' / 'derived' / 'bicam_fmr.json'
OUT = ROOT / 'web' / 'public' / 'data' / 'fmr' / 'bicam.json'


def main() -> int:
    mapped = json.load(open(MAPPED))
    snap = json.load(open(SNAP))
    rows = mapped['rows']

    regions = []
    for h in snap['rows']:
        if h['kind'] == 'heading' and h.get('level') == 1:
            regions.append({
                'name': h['region'], 'from_php': h['from_php'],
                'inc_php': h['inc_php'], 'dec_php': h['dec_php'],
                'to_php': h['to_php'], 'pdf_page': h['pdf_page'],
            })
    national = next((h for h in snap['rows'] if h['kind'] == 'heading'
                     and h.get('level') == 0), None)

    workbook_rows = {r['id']: r['xlsx_row'] for r in snap['rows'] if r['kind'] == 'project'}
    web_rows = []
    for r in rows:
        web_rows.append({
            'id': r['id'], 'line_id': r.get('line_id'), 'pdf_page': r['pdf_page'],
            'xlsx_row': workbook_rows[r['id']],
            'region': r['region'], 'region_key': r['region_key'],
            'from_title': r['from_title'] or None,
            'to_title': r['to_title'] or None,
            'from_coords': r['from_coords'] or [],
            'to_coords': r['to_coords'] or [],
            'from_php': r['from_php'], 'inc_php': r['inc_php'],
            'dec_php': r['dec_php'], 'to_php': r['to_php'],
            'role': r.get('role', 'primary'),
            'presence': r['presence'],
            'presence_label': r.get('presence_label'),
            'presence_rule': r.get('presence_rule'),
            'funded': r.get('funded'),
            'delta': r.get('delta'),
            'delta_mechanism': r.get('delta_mechanism'),
            'nep_corroborated': r.get('nep_corroborated'),
            'outcome': r['outcome'],
            'outcome_label': r.get('outcome_label') or r.get('presence_label'),
            'match_house': r.get('match_house'), 'house_id': r.get('house_id'),
            'match_2r': r.get('match_2r'), 'second_reading_id': r.get('second_reading_id'),
            'second_reading_sv': r.get('second_reading_sv'),
            'replaces_id': r.get('replaces_id'),
            'replaced_by_id': r.get('replaced_by_id'),
            'replaces_house_id': r.get('replaces_house_id'),
            'replaces_similarity': r.get('replaces_similarity'),
            'replaces_method': r.get('replaces_method'),
            'reinstated_nep_id': r.get('reinstated_nep_id'),
            'ledger_restoration_id': r.get('ledger_restoration_id'),
            'nep_id': r.get('nep_id'),
            'from_nep_id': r.get('from_nep_id'),
        })

    doc = {
        'schema_version': 2,
        'program': 'fmr',
        'role': 'bicam_conference_annex_web',
        'label': 'BICAM FY2027 FMR annex — web bundle',
        'note': 'FROM House → TO bicam. Outcomes are NEP|HGAB|SGAB|BICAM '
                'presence codes (Y=funded); House→BICAM delta is kept/renamed/'
                'repriced. Absorbed cut halves of realign pairs have role='
                'absorbed_cut. Primary source: validated Budget Database workbook.',
        'metadata': snap.get('metadata'),
        'presence_labels': mapped.get('presence_labels', {}),
        'presence_rules': mapped.get('presence_rules', {}),
        'summary': {
            **mapped['summary'],
            'outcome_labels': mapped.get('presence_labels', {}),
        },
        'national': {
            'from_php': national['from_php'] if national else None,
            'inc_php': national['inc_php'] if national else None,
            'dec_php': national['dec_php'] if national else None,
            'to_php': national['to_php'] if national else None,
            'pdf_page': national['pdf_page'] if national else None,
        },
        'regions': regions,
        'rows': web_rows,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')
    primary = sum(1 for r in web_rows if r['role'] == 'primary')
    print(f'written {OUT} ({len(web_rows)} rows, {primary} primary, {len(regions)} regions)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
