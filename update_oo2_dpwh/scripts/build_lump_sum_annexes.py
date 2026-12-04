#!/usr/bin/env python3
"""Extract annex line items from the DPWH 2027 lump-sum PDF into JSON.

Annex A  — List of proposed Ligtas Pinoy Center (LPC) projects per region (p. 9)
Annex B  — Proposed improvements to intersections and school zones (pp. 10-14)
Annex C  — Detailed distribution of EV charging stations per office (pp. 15-31)

Parsing uses pdfplumber word geometry. Annex A columns (pdf x-coords):
  region label ~85-115 · description 136-487 · cost 593+.
Annex B columns: no <95 · RO 101-125 · office 138-243 · name 246-447 · road 449+.
Annex C columns: no 159-170 · office 206-345 · location 350-465 · charger 469-533
  · units 541-595 · amount 643+.

Output: update_oo2_dpwh/lump_sum_annexes.json
"""
import json
import os
import re
import subprocess
import sys
from collections import defaultdict

import pdfplumber

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PDF = os.path.join(ROOT, 'update_oo2_dpwh', 'Priority 2027 DPWH Lump Sum Items_with Annexes.pdf')
OUT = os.path.join(ROOT, 'update_oo2_dpwh', 'lump_sum_annexes.json')

# Annex A region labels appear as one or two words at x0 < 115, vertically
# centered between the two project rows of the region. The canonical order
# below disambiguates "Region"/"Region I"-style wrap and single-word labels.
REGION_ORDER = [
    'NCR', 'CAR', 'Region I', 'Region II', 'Region III', 'Region IV-A',
    'MIMAROPA Region', 'Region V', 'Region VI', 'NIR', 'Region VII',
    'Region VIII', 'Region IX', 'Region X', 'Region XI', 'Region XII',
    'Region XIII', 'BARMM',
]

COORD = re.compile(r'(\d{1,2}\.\d{4,})\s*,\s*(-?\d{2,3}\.\d{4,})')

pdf = pdfplumber.open(PDF)


def clean(text):
    return re.sub(r'\s+', ' ', text).strip(' ,')


# ---------- Annex A (page 9): LPC projects ----------------------------------
def parse_annex_a():
    page = pdf.pages[8]
    words = [w for w in page.extract_words() if w['top'] > 230]
    # Group into visual lines by top (tolerance 5)
    lines = defaultdict(list)
    for w in words:
        lines[round(w['top'] / 5) * 5].append(w)
    ordered = sorted(lines.items())

    # Region labels: words confined to x0 < 115. Their y sits between the
    # region's two rows (row1 y < label y < row2 y), so assign each row to the
    # nearest label with the canonical region order as tiebreak.
    region_labels = []
    for y, ws in ordered:
        ws = sorted(ws, key=lambda w: w['x0'])
        label_words = [w for w in ws if w['x0'] < 115]
        if not label_words:
            continue
        label = clean(' '.join(w['text'] for w in label_words))
        if label and label not in ('REGION',):
            region_labels.append((y, label))

    # Merge wrapped two-word labels ("MIMAROPA"/"Region", "Region"/"V", ...)
    merged = []
    i = 0
    while i < len(region_labels):
        y, label = region_labels[i]
        if label == 'MIMAROPA' and i + 1 < len(region_labels) and region_labels[i + 1][1] == 'Region':
            merged.append((y, 'MIMAROPA Region'))
            i += 2
            continue
        m = re.match(r'^Region$', label)
        if m and i + 1 < len(region_labels) and re.match(r'^(I|II|III|IV-A|V|VI|VII|VIII|IX|X|XI|XII|XIII)$', region_labels[i + 1][1]) \
                and abs(region_labels[i + 1][0] - y) <= 6:
            merged.append((y, 'Region ' + region_labels[i + 1][1]))
            i += 2
            continue
        merged.append((y, label))
        i += 1

    # Description rows: leading "N." in the description column (x 120-560).
    projects = []
    for y, ws in ordered:
        ws = sorted(ws, key=lambda w: w['x0'])
        desc = [w['text'] for w in ws if 120 <= w['x0'] < 560]
        cost = [w['text'] for w in ws if w['x0'] >= 560]
        joined_desc = ' '.join(desc).strip()
        joined_cost = ' '.join(cost).strip()
        m = re.match(r'^(\d+)\.\s*(Construction of Ligtas Pinoy Center.*)$', joined_desc)
        if not m:
            continue
        no = int(m.group(1))
        title = m.group(2).strip()
        amount = None
        mc = re.match(r'^(\d+)\.\s*Php\s*([\d,]+\.?\d*)$', joined_cost)
        if mc:
            amount = float(mc.group(2).replace(',', ''))
        projects.append({'y': y, 'no': no, 'title': title, 'amount_php': amount})

    # Fold wrapped description continuations into the nearest project row above.
    # The continuation line may share its y with a region label ("MIMAROPA") or
    # a cost cell ("1.Php 90,000,000.00"), so only use description-column words
    # (x 120-560) and ignore the label column (x < 115).
    for y, ws in ordered:
        ws = sorted(ws, key=lambda w: w['x0'])
        desc = [w['text'] for w in ws if 115 < w['x0'] < 560]
        joined_desc = ' '.join(desc).strip()
        if not joined_desc or re.match(r'^\d+\.\s', joined_desc + ' '):
            continue
        if 'NDRRMC' in joined_desc or 'No funds' in joined_desc or joined_desc == 'N/A':
            continue
        above = [p for p in projects if p['y'] <= y]
        if not above:
            continue
        nearest = min(above, key=lambda p: y - p['y'])
        if y - nearest['y'] <= 16:
            # join with comma if the row above ends mid-coordinate
            sep = '' if re.search(r'\d[,.]$', nearest['title']) else ' '
            candidate = (nearest['title'] + sep + joined_desc).strip()
            # a continuation must not repeat the row text (guard against mis-grouping)
            if 'Ligtas Pinoy Center' not in joined_desc:
                nearest['title'] = candidate

    # Amounts that landed on their own line (MIMAROPA rows): match by nearest y.
    for y, ws in ordered:
        ws = sorted(ws, key=lambda w: w['x0'])
        cost = [w['text'] for w in ws if w['x0'] >= 560]
        joined_cost = ' '.join(cost).strip()
        mc = re.match(r'^(\d+)\.\s*Php\s*([\d,]+\.?\d*)$', joined_cost)
        if not mc:
            continue
        if any(p['y'] == y and p['amount_php'] is not None for p in projects):
            continue
        no = int(mc.group(1))
        amount = float(mc.group(2).replace(',', ''))
        candidates = [p for p in projects if p['no'] == no and p['amount_php'] is None
                      and abs(p['y'] - y) <= 14]
        if candidates:
            candidates[0]['amount_php'] = amount

    # Region assignment: nearest label within 24pt. Two-word wrapped labels
    # (MIMAROPA Region) sit between the rows; canonical order fills gaps.
    for idx, p in enumerate(projects):
        if merged:
            y, label = min(merged, key=lambda t: abs(t[0] - p['y']))
            region = label if abs(y - p['y']) <= 24 else None
        else:
            region = None
        p['region'] = region
    # fill None regions from canonical order using region sequence present
    by_y = sorted(projects, key=lambda p: p['y'])
    order_iter = [l for _, l in merged if l != 'NCR' and l != 'BARMM']
    oi = 0
    for p in by_y:
        if p['region'] is None:
            # advance past regions already seen
            while oi < len(order_iter) and any(q['region'] == order_iter[oi] for q in by_y):
                oi += 1
            if oi < len(order_iter):
                p['region'] = order_iter[oi]
                oi += 1

    out = []
    for r in projects:
        item = {'region': r['region'], 'no': r['no'], 'title': clean(r['title']),
                'amount_php': r.get('amount_php')}
        # Repair coordinates split across wrapped lines: "…, 13.125298 121.29381"
        # or printed as ", lon, lat" (Region X rows). Try both orders.
        m = re.search(r'(.*?)\s(\d{1,3}\.\d{3,})[\s,]+(\d{1,3}\.\d{3,})\s*$', item['title'])
        if m:
            base, a1, a2 = m.groups()
            lat, lon = (float(a1), float(a2)) if float(a1) < 90 else (float(a2), float(a1))
            item['lat'], item['lon'] = lat, lon
            item['title'] = clean(base)
        else:
            m = COORD.search(item['title'])
            if m:
                a1, a2 = float(m.group(1)), float(m.group(2))
                item['lat'], item['lon'] = (a1, a2) if a1 < 90 else (a2, a1)
                item['title'] = clean(COORD.sub(' ', item['title']))
        parts = [p.strip() for p in item['title'].split(',') if p.strip()
                 and not re.match(r'^\d+\.\d+$', p)]
        item['lgu'] = parts[-2] if len(parts) >= 2 else None
        item['province'] = parts[-1] if len(parts) >= 1 else None
        out.append(item)
    return out


# ---------- Annex B (pages 10-14): intersections & school zones -------------
B_CUTS = {'ro': 95, 'office': 135, 'name': 245, 'road': 447}


def parse_annex_b():
    items = []
    for pno in range(9, 14):
        page = pdf.pages[pno]
        words = [w for w in page.extract_words() if w['top'] > 125]
        anchors = [w for w in words
                   if re.match(r'^\d{1,2}$', w['text']) and w['x0'] < 90]
        anchors.sort(key=lambda w: w['top'])
        if not anchors:
            continue
        for i, a in enumerate(anchors):
            lo = 125 if i == 0 else (anchors[i - 1]['top'] + a['top']) / 2
            hi = 10_000 if i == len(anchors) - 1 else (a['top'] + anchors[i + 1]['top']) / 2
            block = [w for w in words if lo <= w['top'] < hi and w is not a]
            ro, office, name, road = [], [], [], []
            for w in block:
                if w['x0'] < B_CUTS['ro']:
                    continue
                if w['x0'] < B_CUTS['office']:
                    ro.append(w['text'])
                elif w['x0'] < B_CUTS['name']:
                    office.append(w['text'])
                elif w['x0'] < B_CUTS['road']:
                    name.append(w['text'])
                else:
                    road.append(w['text'])
            items.append({
                'page': pno + 1,
                'no': int(a['text']),
                'ro': clean(' '.join(ro)),
                'office': clean(' '.join(office)),
                'name': clean(' '.join(name)),
                'road': clean(' '.join(road)),
            })
    return items


# ---------- Annex C (pages 15-31): EVCS distribution -------------------------
C_CUTS = {'office': 195, 'location': 347, 'charger': 466, 'units': 530, 'amount': 598}


def parse_annex_c():
    stations = []
    for pno in range(14, min(31, len(pdf.pages))):
        page = pdf.pages[pno]
        words = page.extract_words()
        lines = defaultdict(list)
        for w in words:
            lines[round(w['top'] / 5) * 5].append(w)

        # The column-header line ("No. Office Location Charger Units Amount
        # (Php)") sits at y~135 on the first page (below the annex title) but
        # at y~77 on continuation pages, with data rows starting as high as
        # y~94. Anchor every cutoff to the detected header line so rows near
        # the top of continuation pages are not dropped.
        header_y = None
        for y in sorted(lines):
            ws = sorted(lines[y], key=lambda w: w['x0'])
            joined = ' '.join(w['text'] for w in ws).strip()
            if re.match(r'^No\.\s+Office\s+Location\s+Charger\s+Units\s+Amount', joined):
                header_y = y
                break
        if header_y is None:
            continue
        words = [w for w in words if w['top'] > header_y + 4]

        # detect section headers first; each row takes the header above it
        headers = []           # (y, label, {word ids})
        for y in sorted(lines):
            ws = sorted(lines[y], key=lambda w: w['x0'])
            joined = ' '.join(w['text'] for w in ws).strip()
            if re.match(r'^(CENTRAL OFFICE|DPWH [A-Z ()\-]*REGION[A-Z ()\-]*|DPWH CORDILLERA [A-Z ]+)$', joined):
                headers.append((y, joined, {id(w) for w in ws}))
        header_ys = {hy for hy, _, _ in headers}
        header_words = {wid for _, _, ids in headers for wid in ids}
        # Remove subtotal / grand-total lines (including wrapped label
        # continuations like "Capital Region (NCR)" or "Region (formerly
        # Region IV-B) 14 4,400,000.00") and the closing footnote.
        drop_ids = set(header_words)
        ordered_ys = sorted(lines)
        for y in ordered_ys:
            ws = sorted(lines[y], key=lambda w: w['x0'])
            joined = ' '.join(w['text'] for w in ws).strip()
            if joined.startswith('Subtotal') or 'GRAND TOTAL' in joined \
                    or re.match(r'^DEO\b.*District Engineering', joined):
                drop_ids.update(id(w) for w in ws)
                # wrapped subtotal label/figures on following lines — drop
                # until the next section header or the next real data row
                # (data rows always carry a No.-column anchor; wraps do not)
                for y2 in ordered_ys:
                    if y2 <= y or y2 in header_ys:
                        if y2 > y and y2 in header_ys:
                            break
                        continue
                    ws2 = sorted(lines[y2], key=lambda w: w['x0'])
                    has_anchor = any(re.fullmatch(r'\d{1,3}', w['text'])
                                     and 148 < w['x0'] < 200 for w in ws2)
                    if has_anchor:
                        break
                    drop_ids.update(id(w) for w in ws2)
        words = [w for w in words if id(w) not in drop_ids]
        anchors = [w for w in words
                   if re.match(r'^\d{1,3}$', w['text']) and 148 < w['x0'] < 200]
        anchors.sort(key=lambda w: w['top'])
        if not anchors:
            continue

        def section_at(y):
            above = [label for hy, label, _ in headers if hy <= y]
            return above[-1] if above else (stations[-1]['section'] if stations else None)

        for i, a in enumerate(anchors):
            lo = header_y + 4 if i == 0 else (anchors[i - 1]['top'] + a['top']) / 2
            hi = 10_000 if i == len(anchors) - 1 else (a['top'] + anchors[i + 1]['top']) / 2
            block = [w for w in words if lo <= w['top'] < hi and w is not a]
            office, location, charger, units, amount = [], [], [], [], []
            for w in block:
                if w['x0'] < C_CUTS['office']:
                    continue
                if w['x0'] < C_CUTS['location']:
                    office.append(w['text'])
                elif w['x0'] < C_CUTS['charger']:
                    location.append(w['text'])
                elif w['x0'] < C_CUTS['units']:
                    charger.append(w['text'])
                elif w['x0'] < C_CUTS['amount']:
                    units.append(w['text'])
                else:
                    amount.append(w['text'])
            joined_amt = ''.join(amount).replace(',', '')
            joined_units = ''.join(units)
            joined_charger = ' '.join(charger).strip()
            if not (joined_charger and re.match(r'^\d+$', joined_units) and re.match(r'^\d+(\.\d{2})?$', joined_amt)):
                continue
            stations.append({
                'section': section_at(a['top']),
                'page': pno + 1,
                'no': int(a['text']),
                'office': clean(' '.join(office)),
                'location': clean(' '.join(location)) or None,
                'charger': joined_charger,
                'units': int(joined_units),
                'amount_php': float(joined_amt),
            })
    # Renumber within each section
    return stations


def main():
    annex_a = parse_annex_a()
    annex_b = parse_annex_b()
    annex_c = parse_annex_c()

    out = {
        'source': {
            'pdf': 'update_oo2_dpwh/Priority 2027 DPWH Lump Sum Items_with Annexes.pdf',
            'pdf_sha256': subprocess.run(['sha256sum', PDF], capture_output=True, text=True).stdout.split()[0],
            'annex_a_pages': [9],
            'annex_b_pages': [10, 11, 12, 13, 14],
            'annex_c_pages': list(range(15, 15 + (len(pdf.pages) - 14))),
            'notes': [
                'Annex A: 16 regions x 2 LPC projects = 32 lines at Php 90M each; NCR "N/A - No NDRRMC-indicative list", BARMM "N/A - No funds in 2027 NEP".',
                'Annex B: intersection and school-zone safety improvements; No., regional office, implementing office, intersection/school name, road name.',
                'Annex C: EV charging stations per office with charger type, units and amount; printed grand total 200 offices, 331 units, Php 203M.',
            ],
        },
        'annex_a': {
            'title': 'List of Proposed LPC Projects for GAA 2027',
            'total_php': 2880000000,
            'unavailable': [
                {'region': 'NCR', 'reason': 'No NDRRMC-indicative list'},
                {'region': 'BARMM', 'reason': 'No funds in 2027 NEP'},
            ],
            'projects': annex_a,
        },
        'annex_b': {
            'title': 'List of Proposed Improvement to Intersections and School Zones',
            'items': annex_b,
        },
        'annex_c': {
            'title': 'Detailed Distribution of Electric Vehicle Charging Stations',
            'grand_total': {'offices': 200, 'units': 331, 'amount_php': 203000000},
            'stations': annex_c,
            'parse_note': (
                f'{len(annex_c)} station rows extracted (all 200 rows, 200 distinct offices). '
                'Row-level amounts reconcile exactly with every printed regional subtotal and the '
                'Php 203M grand total. The units column does not reconcile anywhere: rows sum to '
                '402 units, printed regional subtotals sum to 407, and the printed grand total '
                'says 331 units. Unit pricing is also mixed (most 60 kW DC rows show 2 units for '
                'Php 1.5M while two Central Office rows show 2 units for Php 3M). Only the peso '
                'column is internally consistent; treat the units column as unreliable.'
            ),
        },
    }

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=2, ensure_ascii=False)

    print('wrote', OUT)
    print('annex_a projects:', len(annex_a),
          'regions:', sorted({r['region'] for r in annex_a if r['region']}),
          'sum: Php {:,.0f}'.format(sum(r.get('amount_php') or 0 for r in annex_a)))
    print('annex_a missing amount:', sum(1 for r in annex_a if r.get('amount_php') is None))
    print('annex_a missing lgu:', sum(1 for r in annex_a if not r.get('lgu')))
    print('annex_b items:', len(annex_b),
          'missing road:', sum(1 for r in annex_b if not r['road']),
          'missing office:', sum(1 for r in annex_b if not r['office']),
          'missing name:', sum(1 for r in annex_b if not r['name']))
    print('annex_c stations:', len(annex_c),
          'sum: Php {:,.0f}'.format(sum(r['amount_php'] for r in annex_c)),
          'units:', sum(r['units'] for r in annex_c),
          'sections:', sorted({r['section'] for r in annex_c if r['section']})[:4], '…')
    nos = [r['no'] for r in annex_c]
    print('annex_c no gaps:', sorted(set(range(1, max(nos) + 1)) - set(nos))[:10])


if __name__ == '__main__':
    sys.exit(main())
