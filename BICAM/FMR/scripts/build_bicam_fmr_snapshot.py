#!/usr/bin/env python3
"""Build the BICAM FMR FY2027 annex snapshot from the validated Budget
Database workbook.

The companion xlsx (2027 Farm-to-Market Roads _ Budget Database.xlsx) is a
human-validated transcription of the scanned BICAM annex PDF: its Checks
sheet reconciles every printed regional rollup and the national control
with zero gaps, and its Guide sheet documents 6 amounts hand-corrected
against the scan (pages 25, 28, 32, 62, 93, 129). It is therefore the
PRIMARY source for this snapshot.

Local PDF OCR is supporting evidence: this script re-derives the ordered amount columns
from the OCR text layer and reports any disagreement as a review note —
never silently merged. Odd rows are listed for manual checking.

Output schema mirrors the senate annex snapshots (senate_annex_a1_fmr.json):
  rows: id, pdf_page, row_index, kind (heading|project), region, path,
        from_title, from_coords, to_title, to_coords,
        from_php, inc_php, dec_php, to_php, net_php
Headings carry the printed control amounts; the national row repeats on
p.1 (program title) and p.133 (GRAND TOTAL).

Validation gates (raise):
  - regional project sums tie to the Checks-sheet printed controls
  - national sums tie to 19,628,100,000 / 7,632,512,500 / -9,817,055,500 / 17,443,557,000
  - per-row from + inc + dec = to including one-sided rows

Run: python3 BICAM/FMR/scripts/build_bicam_fmr_snapshot.py [--check]
Output: BICAM/FMR/data/derived/bicam_fmr.json
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
import time
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / 'BICAM' / 'FMR' / 'data'
PDF = DATA / 'FMR FY 2027.pdf'
XLSX = DATA / '2027 Farm-to-Market Roads _ Budget Database.xlsx'
LOCAL_OCR = DATA / 'ocr_pages'
OUT = DATA / 'derived' / 'bicam_fmr.json'

COORD = re.compile(r'^(START|END)\s*[:.]?', re.I)
NATIONAL = {
    'from_php': 19628100000, 'inc_php': 7632512500,
    'dec_php': -9817055500, 'to_php': 17443557000,
}
REGION_ORDER = [
    'I • Ilocos', 'CAR • Cordillera', 'II • Cagayan Valley', 'III • Central Luzon',
    'IV-A • CALABARZON', 'IV-B • MIMAROPA', 'V • Bicol', 'VI • Western Visayas',
    'NIR • Negros Island', 'VII • Central Visayas', 'VIII • Eastern Visayas',
    'IX • Zamboanga Peninsula', 'X • Northern Mindanao', 'XI • Davao',
    'XII • SOCCSKSARGEN', 'XIII • Caraga',
]
# xlsx region label -> printed heading text on the scan
REGION_PRINT = {
    'I • Ilocos': 'REGION I - ILOCOS',
    'CAR • Cordillera': 'CORDILLERA ADMINISTRATIVE REGION (CAR)',
    'II • Cagayan Valley': 'REGION II - CAGAYAN VALLEY',
    'III • Central Luzon': 'REGION III - CENTRAL LUZON',
    'IV-A • CALABARZON': 'REGION IV-A - CALABARZON',
    'IV-B • MIMAROPA': 'REGION IV-B - MIMAROPA',
    'V • Bicol': 'REGION V - BICOL',
    'VI • Western Visayas': 'REGION VI - WESTERN VISAYAS',
    'NIR • Negros Island': 'NEGROS ISLAND REGION (NIR)',
    'VII • Central Visayas': 'REGION VII - CENTRAL VISAYAS',
    'VIII • Eastern Visayas': 'REGION VIII - EASTERN VISAYAS',
    'IX • Zamboanga Peninsula': 'REGION IX - ZAMBOANGA PENINSULA',
    'X • Northern Mindanao': 'REGION X - NORTHERN MINDANAO',
    'XI • Davao': 'REGION XI - DAVAO',
    'XII • SOCCSKSARGEN': 'REGION XII - SOCCSKSARGEN',
    'XIII • Caraga': 'REGION XIII - CARAGA',
}
NATIONAL_LABEL = ('REPAIR/REHABILITATION AND CONSTRUCTION OF FARM-TO-MARKET '
                  'ROADS IN DESIGNATED KEY PRODUCTION AREAS')

PDF_SHA = hashlib.sha256(PDF.read_bytes()).hexdigest()


def split_desc(cell) -> tuple[list[str], list[str]]:
    """Cell text -> (title, coords). Coordinates are START:/END: fragments
    and their numeric wrap lines."""
    if pd.isna(cell):
        return [], []
    raw = re.split(r'(?i)(?=START\b|END\b)', str(cell or ''))
    title, coords = [], []
    for part in raw:
        part = part.strip()
        if not part:
            continue
        if COORD.match(part):
            # re-split fused "Start: x End: y" fragments
            for frag in re.split(r'(?i)(?=START\b|END\b)', part):
                frag = frag.strip()
                if frag:
                    coords.append(re.sub(r'\s+', ' ', frag))
        else:
            title.append(re.sub(r'\s+', ' ', part))
    return title, coords


def build_rows() -> list[dict]:
    db = pd.read_excel(XLSX, engine='openpyxl', sheet_name='Database')
    db = db.sort_values('Line ID')
    rows = []
    region = None
    idx = 0

    def heading_row(page, label, level, region_label, src):
        return {
            'id': f'bicam_fmr:p{page}:h{label[:12].replace(" ", "_")}',
            'pdf_page': int(page), 'row_index': None, 'kind': 'heading',
            'level': level, 'region': label, 'path': [label] if level == 1 else [],
            'from_title': label if level == 1 else NATIONAL_LABEL,
            'to_title': label if level == 1 else NATIONAL_LABEL,
            'from_coords': [], 'to_coords': [],
            'from_php': int(src['PDF From']) if pd.notna(src['PDF From']) else None,
            'inc_php': int(src['PDF increase']) if pd.notna(src['PDF increase']) else None,
            'dec_php': int(src['PDF decrease']) if pd.notna(src['PDF decrease']) else None,
            'to_php': int(src['PDF To']) if pd.notna(src['PDF To']) else None,
            'line_id': None,
        }

    checks = pd.read_excel(XLSX, engine='openpyxl', sheet_name='Checks', header=0)
    by_region = {str(r['Region']): r for _, r in checks.iterrows()}

    for index, r in db.iterrows():
        page = int(r['PDF page'])
        if page != int(r['Line ID'].split('-')[0]):
            raise ValueError(f'Page mismatch on Database row {index + 2}')
        label = str(r['Region'])
        if label != region:
            region = label
            printed = REGION_PRINT[label]
            src = by_region[label]
            # Region XII starts at the foot of p122 before its first project on p123.
            h = heading_row(122 if label == 'XII • SOCCSKSARGEN' else page, printed, 1, label, src)
            h['row_index'] = idx
            rows.append(h)
            idx += 1
        from_title, from_coords = split_desc(r['From description and coordinates • OCR'])
        to_title, to_coords = split_desc(r['To description and coordinates • OCR'])

        def amt(v):
            if pd.isna(v):
                return None
            if int(v) != v:
                raise ValueError(f'Fractional PHP on Database row {index + 2}')
            return int(v)

        net = amt(r['Net PHP'])
        proj = {
            'id': f'bicam_fmr:{r["Line ID"]}',
            'pdf_page': page, 'row_index': idx, 'kind': 'project',
            'region': REGION_PRINT[label], 'path': [REGION_PRINT[label]],
            'from_title': ' '.join(from_title),
            'to_title': ' '.join(to_title),
            'from_coords': from_coords, 'to_coords': to_coords,
            'from_php': amt(r['From PHP']), 'inc_php': amt(r['Increase PHP']),
            'dec_php': amt(r['Decrease PHP']), 'to_php': amt(r['To PHP']),
            'net_php': net,
            'budget_change': str(r['Budget change']),
            'locality_note': str(r['Locality note']) if pd.notna(r['Locality note']) else None,
            'province': str(r['Province or city']) if pd.notna(r['Province or city']) else None,
            'municipality': str(r['City or municipality']) if pd.notna(r['City or municipality']) else None,
            'line_id': str(r['Line ID']), 'xlsx_row': index + 2,
        }
        rows.append(proj)
        idx += 1

    # national heading: program control on p.1 and GRAND TOTAL on p.133
    nat_src = by_region['National']
    h1 = heading_row(1, NATIONAL_LABEL, 0, None, nat_src)
    h1['id'] = 'bicam_fmr:p1:h_national'
    rows.insert(0, h1)
    h2 = heading_row(133, 'GRAND TOTAL', 0, None, nat_src)
    h2['id'] = 'bicam_fmr:p133:h_grand_total'
    h2['from_title'] = h2['to_title'] = 'GRAND TOTAL'
    rows.append(h2)
    for i, r in enumerate(rows):
        r['row_index'] = i
    return rows


def validate(rows) -> list[str]:
    problems = []
    projects = [r for r in rows if r['kind'] == 'project']
    for col, want in NATIONAL.items():
        got = sum(r[col] or 0 for r in projects)
        if got != want:
            problems.append(f'national {col}: {got:,} != {want:,}')
    regions = [r for r in rows if r['kind'] == 'heading' and r['level'] == 1]
    for h in regions:
        group = [r for r in projects if r['region'] == h['region']]
        for col in ('from_php', 'inc_php', 'dec_php', 'to_php'):
            want = h[col]
            if want is None:
                continue
            got = sum(r[col] or 0 for r in group)
            if got != want:
                problems.append(f'{h["region"]} {col}: {got:,} != printed {want:,}')
    if len(projects) != 1417 or len({r['id'] for r in projects}) != 1417:
        problems.append('Expected 1,417 unique Database lines')
    if [h['region'] for h in regions] != list(REGION_PRINT.values()):
        problems.append('Unexpected regional coverage')
    for r in projects:
        start, inc, dec, end = (r[k] or 0 for k in NATIONAL)
        if start + inc + dec != end or inc + dec != (r['net_php'] or 0):
            problems.append(f'{r["id"]}: inconsistent amendment or net')
        if inc < 0 or dec > 0 or min(start, end) < 0:
            problems.append(f'{r["id"]}: unexpected sign')
    return problems


def ocr_page_amounts(texts) -> list[int]:
    """All amounts visible on an OCR page (any column) — for crosscheck.

    Handles the two OCR artifacts seen on pp. 39/40/42/86:
      - small amounts without comma groups (e.g. the ₱500 residual on p39)
      - decrease amounts fused to the following TO description token
        (e.g. '(23,375,000) Construction of Brgy. ...' on p40)
    """
    AMOUNT = re.compile(r'^\(?-?\d{1,3}(?:,\d{3})+\)?$')
    EMBEDDED = re.compile(r'^\(?(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\)\s*|\s+)\S')
    out = []
    for raw in texts:
        t = raw.strip()
        if AMOUNT.match(t):
            neg = t.startswith('(') and t.endswith(')')
            v = int(t.strip('()').replace(',', ''))
            out.append(-v if neg else v)
            continue
        m = EMBEDDED.match(t)
        if m:
            neg = t.startswith('(') and ')' in t[:m.end(1) + 1]
            out.append(-int(m.group(1).replace(',', '')) if neg
                       else int(m.group(1).replace(',', '')))
        elif re.fullmatch(r'\d{1,6}', t):
            out.append(int(t))
    return out


def crosscheck_ocr(rows) -> tuple[int, list[str]]:
    """Compare our OCR sweep + online export against the snapshot amounts.
    Disagreements become manual-review notes (never merged)."""
    notes = []
    # Compare ordered column values including controls and repeated amounts.
    # OCR boxes use a 1950px landscape page at 150 dpi.
    checked = 0
    for page in range(1, 134):
        path = LOCAL_OCR / f'page_{page:03}.json'
        if not path.exists():
            notes.append(f'p{page}: missing OCR, check scan')
            continue
        doc = json.loads(path.read_text())
        columns = [[] for _ in NATIONAL]
        for text, box in zip(doc['texts'], doc['boxes'], strict=True):
            x = box[0] * 1950 / doc['width']
            if x < 580:
                continue
            col = sum(x > boundary for boundary in (810, 980, 1580))
            for value in ocr_page_amounts([text]):
                if abs(value) >= 500:
                    columns[col].append((box[1], value))
        for key, values in zip(NATIONAL, columns):
            expected = [r[key] for r in rows if r['pdf_page'] == page and r[key]]
            observed = [v for _, v in sorted(values)]
            if observed != expected:
                notes.append(f'p{page} {key}: check scan, XLSX {expected}, OCR {observed}')
        checked += 1
    return checked, notes


def review_items(rows) -> list[dict]:
    out = []
    for r in rows:
        if r['kind'] != 'project':
            continue
        reasons = []
        if r['locality_note'] in ('Check locality', 'Multiple localities'):
            reasons.append(r['locality_note'])
        for side in ('from', 'to'):
            if not r[side + '_php']:
                continue
            coords = r[side + '_coords']
            labels = [COORD.match(c)[1].upper() for c in coords]
            if labels != ['START', 'END']:
                reasons.append(f'{side.upper()} verify endpoints (count {len(coords)})')
            else:
                for c in coords:
                    pair = re.fullmatch(r'(?:START|END)\s*[:;.]?\s*(\d+\.\d+)\s*,\s*(\d+\.\d+)', c, re.I)
                    if not pair:
                        reasons.append(f'{side.upper()} check coordinate format or sections')
                        break
                    lat, lon = map(float, pair.groups())
                    if 114 <= lat <= 127 and 4 <= lon <= 22:
                        reasons.append(f'{side.upper()} longitude first')
                        break
                    if not (4 <= lat <= 22 and 114 <= lon <= 127):
                        reasons.append(f'{side.upper()} check coordinate range')
                        break
            if not r[side + '_title']:
                reasons.append(f'{side.upper()} missing title')
        if reasons:
            item = {k: r[k] for k in ('line_id', 'xlsx_row', 'pdf_page', 'province',
                                     'municipality', 'from_title', 'to_title')}
            item.update(note=' / '.join(reasons), title=r['to_title'] or r['from_title'],
                        from_coords=' | '.join(r['from_coords']), to_coords=' | '.join(r['to_coords']))
            out.append(item)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    args = ap.parse_args()
    rows = build_rows()
    problems = validate(rows)
    checked, ocr_notes = crosscheck_ocr(rows)
    reviews = review_items(rows)
    projects = [r for r in rows if r['kind'] == 'project']

    doc = {
        'schema_version': 1,
        'program': 'fmr',
        'role': 'bicam_conference_annex',
        'label': 'BICAM FY2027 FMR annex — DA locally-funded projects '
                 '(FROM House → TO bicam)',
        'note': 'Built from the validated companion Budget Database xlsx '
                '(primary; its Checks sheet reconciles every printed control '
                'with zero gaps). Local PDF OCR results '
                'crosscheck amounts — disagreements are flagged for manual '
                'review, never merged.',
        'metadata': {
            'source_pdf': 'BICAM/FMR/data/FMR FY 2027.pdf',
            'source_pdf_sha256': PDF_SHA,
            'primary_source': 'BICAM/FMR/data/2027 Farm-to-Market Roads _ Budget Database.xlsx',
            'primary_source_sha256': hashlib.sha256(XLSX.read_bytes()).hexdigest(),
            'primary_sheet': 'Database',
            'pdf_role': 'Supporting reference for manual review and OCR checks',
            'ocr_crosschecks': ['BICAM/FMR/data/ocr_pages/'],
            'known_ocr_corrections': 'xlsx Guide: 6 misread amounts checked against '
                                     'the scan on pages 25, 28, 32, 62, 93, 129',
            'builder': 'BICAM/FMR/scripts/build_bicam_fmr_snapshot.py',
            'generated_at': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
        },
        'summary': {
            'rows': len(rows),
            'projects': len(projects),
            'headings': len(rows) - len(projects),
            'from_total_php': sum(r['from_php'] or 0 for r in projects),
            'inc_total_php': sum(r['inc_php'] or 0 for r in projects),
            'dec_total_php': sum(r['dec_php'] or 0 for r in projects),
            'to_total_php': sum(r['to_php'] or 0 for r in projects),
            'no_amount_rows': sum(1 for r in projects if r['to_php'] is None
                                  and r['from_php'] is None),
            'validation_problems': problems,
            'ocr_pages_checked': checked,
            'ocr_crosscheck_notes': ocr_notes,
            'manual_review_items': len(reviews),
        },
        'ocr_disagreement_resolution': [
            {
                'pages': [39, 40, 42, 71, 86],
                'status': 'resolved-manual',
                'note': 'User checked the scan 2026-12-18: xlsx amounts are '
                        'correct on p39/40/42/86 (p71 found later, same class). '
                        'The apparent OCR misses were artifacts — comma-less '
                        'small amounts (₱500 on p39/42) and parenthesized '
                        'decreases fused to the following TO description token '
                        '((23,375,000) Construction…, (500) Concreting…, '
                        '(28,000,000) Construction…, (13,375,000) Construction…). '
                        'Crosscheck parser now handles both patterns and the '
                        'paren sign on fused tokens.',
            },
        ],
        'review_items': reviews,
        'rows': rows,
    }
    print(json.dumps(doc['summary'], indent=1))
    if problems:
        return 1
    if not args.check:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
        with OUT.with_name('bicam_fmr_review.csv').open('w', newline='', encoding='utf-8-sig') as f:
            writer = csv.DictWriter(f, fieldnames=['line_id', 'xlsx_row', 'pdf_page', 'note',
                'province', 'municipality', 'title', 'from_title', 'to_title', 'from_coords', 'to_coords'])
            writer.writeheader()
            writer.writerows(reviews)
    return 0


if __name__ == '__main__':
    sys.exit(main())
