#!/usr/bin/env python3
"""Extract the BICAM FMR FY2027 annex (DA, locally-funded projects) from the
scanned PDF into an annex-row model snapshot.

The annex prints a two-sided amendment schedule: a FROM side (House bill
description + amount), INCREASE and DECREASE columns, and a TO side
(conference-committee description + amount). Lines where the FROM side is
blank are BICAM insertions; lines where the TO side is blank are cuts. The
national control row (p.1, repeated as GRAND TOTAL on p.133) ties:
  from 19,628,100,000 + inc 7,632,512,500 + dec -9,817,055,500 = to 17,443,557,000

Primary source: our own PaddleOCR sweep (BICAM/FMR/data/ocr_pages/).
The online PP-OCRv6 export and the companion Budget Database xlsx are
crosschecks only -- disagreements are reported for manual review, never
silently reconciled.

Layout (render pixels; local renders are scaled to the online geometry,
page width ~1836):
  FROM desc   x0 < 620          FROM amt  620 <= x0 < 810
  INCREASE    810 <= x0 < 950   DECREASE  950 <= x0 < 1090
  TO desc     1090 <= x0 < 1636 TO amt    x0 >= 1636
Every row's first line carries its amount tokens; wrapped description
fragments and START/END coordinate lines follow. A "no amount shown" row
prints dashes instead of amounts. Region headings print all four control
amounts; page numbers sit top-right; p.1 carries the title/column labels;
p.133 ends with GRAND TOTAL + the DA Secretary's signature block.

Validation gates (raise): regional project sums tie to the printed regional
heading amounts; national sums tie to the printed program/GRAND TOTAL rows.
Crosschecks (report only): companion xlsx per-column totals, per-page row
counts, and its Checks-sheet regional controls.

Usage: extract_bicam_fmr.py [--source online|local] [--check]
Output: BICAM/FMR/data/derived/bicam_fmr.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from collections import defaultdict
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / 'BICAM' / 'FMR' / 'data'
PDF = DATA / 'FMR FY 2027.pdf'
ONLINE_JSON = DATA / 'paddleocr_online' / 'FMR FY 2027.pdf_by_PP-OCRv6.json'
LOCAL_DIR = DATA / 'ocr_pages'
XLSX = DATA / '2027 Farm-to-Market Roads _ Budget Database.xlsx'
OUT = DATA / 'derived' / 'bicam_fmr.json'

ONLINE_WIDTH = 1836  # reference geometry for the x-windows below

AMOUNT = re.compile(r'^\(?-?\d{1,3}(?:,\d{3})+\)?$')
DASHES = {'-', '–', '—', '='}
COORD = re.compile(r'^(START|END)[A-Za-z]?\s*:', re.I)
NUMERIC_TAIL = re.compile(r"^[\d.,\s°'\"]+(?:[NSEW])?$", re.I)
REGION_HEAD = re.compile(
    r'^(REGION\s|NATIONAL CAPITAL|CORDILLERA|BANGSAMORO|NEGROS ISLAND|'
    r'MIMAROPA|CALABARZON|CARAGA|GRAND TOTAL|REPAIR/REHABILITATION)')
SKIP_EXACT = {'DEPARTMENT OF AGRICULTURE', 'LOCALLY-FUNDED PROJECTS',
              'FARM-TO-MARKET ROADS 2027', 'FROM', 'AMOUNT', 'INCREASE',
              'DECREASE', 'TO'}
NOISE_TOKEN = re.compile(r'^[a-z][.,;:]?$|^\d$')

PDF_SHA = hashlib.sha256(PDF.read_bytes()).hexdigest()


def amount_value(tok: str):
    t = tok.strip()
    if not AMOUNT.match(t):
        return None
    neg = t.startswith('(') and t.endswith(')')
    t = t.strip('()').replace(',', '')
    v = int(t)
    return -v if neg else v


def is_caps(text: str) -> bool:
    letters = re.sub(r'[^A-Za-z]', '', text)
    return bool(letters) and letters.upper() == letters


def load_pages(source: str):
    """-> [(page_no, [(text, x0, y0, x1, y1), ...] sorted by y, x)]"""
    pages = []
    if source == 'online':
        doc = json.load(open(ONLINE_JSON))
        for pi, page in enumerate(doc):
            pr = page['prunedResult']
            items = [(str(t), *b) for t, b in zip(pr['rec_texts'], pr['rec_boxes'])]
            items.sort(key=lambda it: (it[2], it[1]))
            pages.append((pi + 1, items))
    else:
        for p in sorted(LOCAL_DIR.glob('page_*.json')):
            d = json.load(open(p))
            scale = ONLINE_WIDTH / d['width']
            items = [(t, round(x * scale), round(y * scale),
                      round(x1 * scale), round(y1 * scale))
                     for t, x, y, x1, y1 in zip(d['texts'], d['boxes'])]
            items.sort(key=lambda it: (it[2], it[1]))
            pages.append((d['page'], items))
    return pages


def visual_lines(items, tol=8):
    """Group tokens into text lines (y0 within tol of the line's first token)."""
    lines = []
    for it in items:
        if lines and it[2] - lines[-1][0][2] <= tol:
            lines[-1].append(it)
        else:
            lines.append([it])
    for ln in lines:
        ln.sort(key=lambda i: i[1])
    return lines


def col_of(x0: int):
    if x0 < 620:
        return 'from_desc'
    if x0 < 810:
        return 'from_amt'
    if x0 < 950:
        return 'inc'
    if x0 < 1090:
        return 'dec'
    if x0 < 1636:
        return 'to_desc'
    return 'to_amt'


class Bands:
    """Row-band accumulator: one band per printed detail line."""

    def __init__(self):
        self.rows = []
        self.region = None
        self.current = None
        self.row_index = 0

    def open(self, page):
        self.current = {
            'pdf_page': page, 'region': self.region,
            'from_desc': [], 'to_desc': [],
            'from_coords': [], 'to_coords': [],
            'from_amt': None, 'inc': None, 'dec': None, 'to_amt': None,
            'saw_end': False, 'anchored': False,
        }

    def flush(self):
        row, self.current = self.current, None
        if row is None:
            return
        from_title = re.sub(r'\s+', ' ', ' '.join(row['from_desc'])).strip()
        to_title = re.sub(r'\s+', ' ', ' '.join(row['to_desc'])).strip()
        if not (from_title or to_title) and not row['anchored']:
            return  # pure noise band
        self.row_index += 1
        self.rows.append({
            'id': f'bicam_fmr:p{row["pdf_page"]}:r{self.row_index}',
            'pdf_page': row['pdf_page'],
            'row_index': self.row_index,
            'kind': 'project',
            'region': row['region'],
            'path': [row['region']] if row['region'] else [],
            'from_title': from_title,
            'to_title': to_title,
            'from_coords': row['from_coords'],
            'to_coords': row['to_coords'],
            'from_php': row['from_amt'],
            'inc_php': row['inc'],
            'dec_php': row['dec'],
            'to_php': row['to_amt'],
            'no_amount': not row['anchored'],
        })

    def heading(self, page, label, level, amounts):
        self.flush()
        if level == 1:
            self.region = label
        self.rows.append({
            'id': f'bicam_fmr:p{page}:h{len(self.rows)}',
            'pdf_page': page, 'kind': 'heading', 'level': level,
            'region': label, 'path': [label] if level == 1 else [],
            'from_php': amounts.get('from'), 'inc_php': amounts.get('inc'),
            'dec_php': amounts.get('dec'), 'to_php': amounts.get('to'),
        })


def heading_level(label: str):
    if label.startswith('GRAND TOTAL') or label.startswith('REPAIR/REHABILITATION'):
        return 0
    return 1


def extract(source: str):
    pages = load_pages(source)
    bands = Bands()
    pending_heading = None
    grand_total_seen = False

    for page_no, items in pages:
        # drop the page-number token (digits-only, top-right)
        items = [it for it in items
                 if not (it[1] > 1700 and it[2] < 130 and it[0].strip().isdigit())]
        for ln in visual_lines(items):
            cells = defaultdict(list)
            for text, x0, y0, x1, y1 in ln:
                t = text.strip()
                if not t or t in SKIP_EXACT or NOISE_TOKEN.match(t):
                    continue
                cells[col_of(x0)].append(t)

            from_amt = amount_value(' '.join(cells['from_amt']))
            inc_amt = amount_value(' '.join(cells['inc']))
            dec_amt = amount_value(' '.join(cells['dec']))
            to_amt = amount_value(' '.join(cells['to_amt']))
            amounts = {'from': from_amt, 'inc': inc_amt, 'dec': dec_amt,
                       'to': to_amt}
            has_amt = any(v is not None for v in amounts.values())

            from_text = ' '.join(cells['from_desc'])
            to_text = ' '.join(cells['to_desc'])

            # heading row? (region / program / grand total, all-caps)
            head_label = None
            for text in (from_text, to_text):
                if text and REGION_HEAD.match(text) and is_caps(text):
                    head_label = from_text or to_text
                    break

            if head_label:
                if has_amt:
                    bands.heading(page_no, head_label, heading_level(head_label), amounts)
                    if head_label.startswith('GRAND TOTAL'):
                        grand_total_seen = True
                else:
                    pending_heading = {'page': page_no, 'label': head_label,
                                       'level': heading_level(head_label)}
                continue

            # second line of a split heading (carries its amounts, and on the
            # national row also the wrapped TO-side description)
            if pending_heading is not None:
                is_wrap = (from_text and from_text == pending_heading['label']) \
                    or (to_text and to_text == pending_heading['label']) \
                    or (to_text and pending_heading['level'] == 0
                        and is_caps(to_text))
                if has_amt and (not (from_text or to_text) or is_wrap):
                    merged = dict(amounts)
                    bands.heading(pending_heading['page'], pending_heading['label'],
                                  pending_heading['level'], merged)
                    pending_heading = None
                    if head_label and head_label.startswith('GRAND TOTAL'):
                        grand_total_seen = True
                    continue
                bands.heading(pending_heading['page'], pending_heading['label'],
                              pending_heading['level'],
                              {k: None for k in ('from', 'inc', 'dec', 'to')})
                pending_heading = None
                # fall through: this line starts real content

            def side_parts(side_text, side_col):
                title, coords = [], []
                for frag in cells[side_col]:
                    if COORD.match(frag) or (coords and NUMERIC_TAIL.match(frag)):
                        coords.append(frag)
                    else:
                        title.append(frag)
                return title, coords

            from_title, from_coords = side_parts(from_text, 'from_desc')
            to_title, to_coords = side_parts(to_text, 'to_desc')

            if grand_total_seen and not (from_title or to_title or has_amt):
                continue  # signature block after GRAND TOTAL

            if has_amt:
                bands.flush()
                bands.open(page_no)
                row = bands.current
                row['anchored'] = True
                row['from_amt'], row['inc'] = from_amt, inc_amt
                row['dec'], row['to_amt'] = dec_amt, to_amt
                row['from_desc'] = from_title
                row['to_desc'] = to_title
                row['from_coords'] = from_coords
                row['to_coords'] = to_coords
                row['saw_end'] = any(COORD.match(c) and c.upper().startswith('END')
                                     for c in from_coords + to_coords)
                continue

            if from_title or to_title or from_coords or to_coords:
                new_dash_row = bands.current is None or (
                    (from_title or to_title) and bands.current['saw_end'])
                if new_dash_row:
                    bands.flush()
                    bands.open(page_no)
                row = bands.current
                row['from_desc'] += from_title
                row['to_desc'] += to_title
                row['from_coords'] += from_coords
                row['to_coords'] += to_coords
                if any(COORD.match(c) and c.upper().startswith('END')
                       for c in from_coords + to_coords):
                    row['saw_end'] = True
                # strip the leading dash artifact on the first TO fragment
                if row['to_desc'] and row['to_desc'][0].startswith(('-', '–', '—')):
                    row['to_desc'][0] = re.sub(r'^[-–—]+\s*', '', row['to_desc'][0])
    bands.flush()
    return bands.rows


def number_lines(rows):
    """Assign printed-style line ids (ppp-rr) per page over detail lines."""
    counter = defaultdict(int)
    for row in rows:
        if row['kind'] != 'project':
            continue
        counter[row['pdf_page']] += 1
        row['line_id'] = f'{row["pdf_page"]:03d}-{counter[row["pdf_page"]]:02d}'
    return rows


def validate(rows):
    """Strict printed-control validation; returns soft xlsx crosscheck notes."""
    problems, notes = [], []
    projects = [r for r in rows if r['kind'] == 'project']
    headings = [r for r in rows if r['kind'] == 'heading']

    national = [h for h in headings if h['level'] == 0]
    if len(national) < 2:
        problems.append(f'expected 2 national controls (p1 + GRAND TOTAL), got {len(national)}')
    for h in national:
        for col, key in (('from_php', 'from'), ('inc_php', 'inc'),
                         ('dec_php', 'dec'), ('to_php', 'to')):
            got = sum(r[col] or 0 for r in projects)
            if h[col] is not None and got != h[col]:
                problems.append(f'national {key}: projects sum {got:,} != printed {h[col]:,}')

    regions = [h for h in headings if h['level'] == 1]
    for h in regions:
        group = [r for r in projects if r['region'] == h['region']]
        for col, key in (('from_php', 'from'), ('inc_php', 'inc'),
                         ('dec_php', 'dec'), ('to_php', 'to')):
            got = sum(r[col] or 0 for r in group)
            if h[col] is not None and got != h[col]:
                problems.append(f'{h["region"]} {key}: {got:,} != printed {h[col]:,}')

    # soft: companion xlsx crosscheck
    try:
        db = pd.read_excel(XLSX, engine='openpyxl', sheet_name='Database')
        db['page'] = db['Line ID'].str.split('-').str[0].astype(int)
        for col, key in (('From PHP', 'from_php'), ('Increase PHP', 'inc_php'),
                         ('Decrease PHP', 'dec_php'), ('To PHP', 'to_php')):
            got = sum(r[key] or 0 for r in projects)
            want = int(db[col].sum())
            if got != want:
                notes.append(f'xlsx {key}: ours {got:,} vs xlsx {want:,}')
        mine = defaultdict(int)
        for r in projects:
            mine[r['pdf_page']] += 1
        theirs = db.groupby('page').size().to_dict()
        for page in sorted(set(mine) | set(theirs)):
            if mine.get(page, 0) != theirs.get(page, 0):
                notes.append(f'xlsx row count p{page}: ours {mine.get(page, 0)} '
                             f'vs xlsx {theirs.get(page, 0)} (manual review)')
        checks = pd.read_excel(XLSX, engine='openpyxl', sheet_name='Checks', header=0)
        for _, c in checks.iterrows():
            label = str(c['Region'])
            h = next((x for x in regions if label.split(' • ')[0] in x['region']
                      or x['region'] in label), None)
            if h is None:
                continue
            for col, key in (('PDF From', 'from_php'), ('PDF increase', 'inc_php'),
                             ('PDF decrease', 'dec_php'), ('PDF To', 'to_php')):
                if pd.notna(c[col]) and h[key] is not None and int(c[col]) != h[key]:
                    notes.append(f'Checks sheet {label} {key}: printed {h[key]:,} '
                                 f'vs xlsx {int(c[col]):,}')
    except Exception as exc:  # noqa: BLE001
        notes.append(f'xlsx crosscheck skipped: {exc}')
    return problems, notes


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--source', default='online', choices=['online', 'local'])
    ap.add_argument('--check', action='store_true', help='report problems, do not fail')
    args = ap.parse_args()

    rows = extract(args.source)
    rows = number_lines(rows)
    problems, notes = validate(rows)

    projects = [r for r in rows if r['kind'] == 'project']
    doc = {
        'schema_version': 1,
        'program': 'fmr',
        'role': 'bicam_conference_annex',
        'label': 'BICAM FY2027 FMR annex — DA locally-funded projects '
                 '(FROM House → TO bicam)',
        'note': 'Own OCR extraction from the scanned PDF (PaddleOCR PP-OCRv6). '
                'Amounts validated against printed regional and national '
                'controls; companion xlsx and online exports are crosschecks '
                'only (disagreements flagged, never merged).',
        'metadata': {
            'source_pdf': 'BICAM/FMR/data/FMR FY 2027.pdf',
            'source_pdf_sha256': PDF_SHA,
            'ocr_source': ('paddleocr_online/FMR FY 2027.pdf_by_PP-OCRv6.json'
                           if args.source == 'online' else 'ocr_pages/ (local sweep)'),
            'extractor': 'BICAM/FMR/scripts/extract_bicam_fmr.py',
            'generated_at': time.strftime('%Y-%m-%dT%H:%M:%S%z'),
        },
        'summary': {
            'rows': len(rows),
            'projects': len(projects),
            'headings': len(rows) - len(projects),
            'no_amount_rows': sum(1 for r in projects if r['no_amount']),
            'from_total_php': sum(r['from_php'] or 0 for r in projects),
            'inc_total_php': sum(r['inc_php'] or 0 for r in projects),
            'dec_total_php': sum(r['dec_php'] or 0 for r in projects),
            'to_total_php': sum(r['to_php'] or 0 for r in projects),
            'validation_problems': problems,
            'crosscheck_notes': notes,
        },
        'rows': rows,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
    print(json.dumps(doc['summary'], indent=1))
    if problems and not args.check:
        print('VALIDATION FAILED', file=sys.stderr)
        return 1
    print('written', OUT)
    return 0


if __name__ == '__main__':
    sys.exit(main())
