#!/usr/bin/env python3
"""Exploratory difference analysis: BICAM FMR annex (xlsx transcription)
vs our House (HB 10858 Vol I-B) and Senate second-reading snapshots.

Questions:
  1. Is the BICAM "From" side the House bill (GAB) or the Senate version?
  2. What did BICAM keep / change vs each chamber?
  3. What's the join quality of To-side lines against Senate 2R rows?

Run: python3 BICAM/FMR/scripts/explore_bicam_vs_stages.py
"""
from __future__ import annotations

import json
import re
from difflib import SequenceMatcher
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
XLSX = ROOT / 'BICAM' / 'FMR' / 'data' / '2027 Farm-to-Market Roads _ Budget Database.xlsx'
SECOND = ROOT / 'web' / 'public' / 'data' / 'fmr' / 'senate-second-reading.json'
WORKBENCH = ROOT / 'other-analysis' / 'data' / 'fmr_workbench.json'


def norm(s):
    return re.sub(r'[^a-z0-9]', '', (s or '').lower())


def title_of(desc):
    """Split an xlsx description cell into title + coords lines."""
    lines = re.split(r'\n|(?=(?:START|END)\s*:)', desc or '', flags=re.I)
    parts = [p.strip() for p in re.split(r'(?i)(?=START\s*:|END\s*:)', str(desc or ''))]
    title = parts[0].strip() if parts else ''
    return title


def sim(a, b):
    return SequenceMatcher(None, a or '', b or '').ratio() * 100


def main() -> int:
    db = pd.read_excel(XLSX, sheet_name='Database')
    db['To desc'] = db['To description and coordinates • OCR'].fillna('')
    db['From desc'] = db['From description and coordinates • OCR'].fillna('')
    db['To title'] = db['To desc'].map(title_of)
    db['From title'] = db['From desc'].map(title_of)

    second = json.load(open(SECOND))
    rows2 = [r for r in second['rows'] if r['kind'] == 'project']
    wb = json.load(open(WORKBENCH))
    house = {p['id']: p for p in wb['stages']['house']['projects']}
    house_list = list(house.values())

    # --- Q1: From-side identity -------------------------------------------
    # join From-side titles against house titles and 2R senate titles
    from_rows = db[db['From PHP'].notna() & (db['From PHP'] > 0)]
    house_by_key = {}
    for p in house_list:
        house_by_key.setdefault((norm(p['title']), p['amount_php']), []).append(p)
    second_by_key = {}
    for r in rows2:
        second_by_key.setdefault((norm(r['senate_title'] or r['hb_title']), r['sv'] or 0), []).append(r)
    second_hb_key = {}
    for r in rows2:
        second_hb_key.setdefault((norm(r['hb_title']), r['gab'] or 0), []).append(r)

    hit_house = hit_2r = 0
    for _, row in from_rows.iterrows():
        k = (norm(row['From title']), int(row['From PHP']))
        if k in house_by_key:
            hit_house += 1
        if k in second_hb_key:
            hit_2r += 1
    print(f'From-side rows: {len(from_rows)}')
    print(f'  exact (title,amount) vs HOUSE snapshot:   {hit_house}')
    print(f'  exact (title,amount) vs 2R hb-side cells: {hit_2r}')

    # --- Q2: funded To-side rows vs 2R senate positions --------------------
    to_rows = db[db['To PHP'].notna() & (db['To PHP'] > 0)].copy()
    print(f'\nTo-side funded rows: {len(to_rows)} (sum {to_rows["To PHP"].sum():,.0f})')

    by_sv_key = {}
    for r in rows2:
        if r['sv']:
            by_sv_key.setdefault((norm(r['senate_title'] or r['hb_title']), r['sv']), []).append(r)
    # also index 2R rows by house-side (hb_title, gab) for restored-house detection
    matches = {'senate_2r': 0, 'senate_2r_amount_only': 0, 'house_only': 0, 'new': 0}
    examples_new = []
    for _, row in to_rows.iterrows():
        k = (norm(row['To title']), int(row['To PHP']))
        if k in by_sv_key:
            matches['senate_2r'] += 1
            continue
        # amount-only against senate
        amt = int(row['To PHP'])
        if any(r['sv'] == amt for r in rows2):
            matches['senate_2r_amount_only'] += 1
            continue
        hk = (norm(row['From title']), int(row['From PHP'])) if row['From PHP'] else None
        if row['From PHP'] and (norm(row['From title']), int(row['From PHP'])) in house_by_key:
            matches['house_only'] += 1
            continue
        matches['new'] += 1
        if len(examples_new) < 8:
            examples_new.append((row['Line ID'], row['To title'][:60], amt))
    print('To-side outcome buckets (title+amount keyed):')
    for k, v in matches.items():
        print(f'  {k}: {v}')
    print('  example new rows:', *examples_new, sep='\n    ')

    # --- Q3: chamber deltas -------------------------------------------------
    print('\nStage totals (₱):')
    print(f'  House GAB (Vol I-B):      19,628,100,000')
    print(f'  Senate 2R:               16,160,000,000')
    print(f'  BICAM (To column):       {int(to_rows["To PHP"].sum()):,}')
    print(f'  BICAM vs House:          {int(to_rows["To PHP"].sum()) - 19628100000:+,}')
    print(f'  BICAM vs Senate 2R:      {int(to_rows["To PHP"].sum()) - 16160000000:+,}')

    # delete/insert pattern counts
    dec = db[db['Decrease PHP'].notna() & (db['Decrease PHP'] < 0)]
    inc = db[db['Increase PHP'].notna() & (db['Increase PHP'] > 0)]
    print(f'\nLine movement: {len(dec)} decrease lines, {len(inc)} increase lines, '
          f'{len(db[db["Budget change"] == "Same amount"])} same, '
          f'{len(db[db["Budget change"] == "No amount shown"])} no-amount')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
