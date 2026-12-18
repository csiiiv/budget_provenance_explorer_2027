"""Reverse reconciliation of funded Senate 2R and BICAM lines. Requires rapidfuzz and openpyxl."""
from collections import defaultdict
import json
from pathlib import Path
import re

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from rapidfuzz.fuzz import ratio

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / 'BICAM/FMR/data/derived'
WEB = ROOT / 'web/public/data/fmr'


def norm(text):
    return re.sub('[^a-z0-9]', '', text.lower())


def points(coords):
    result = set()
    for cell in coords:
        for x, y in re.findall(r'(\d{1,3}[.,]\d{4,})[NnEe]?\s*[,; ]\s*(\d{1,3}[.,]\d{4,})', cell):
            lat, lon = sorted(round(float(v.replace(',', '.')), 4) for v in (x, y))
            if 4 < lat < 22 and 114 < lon < 127:
                result.add((lat, lon))
    return result


def route(name):
    return re.sub(r'^(construction|concreting|opening)of', '', name.split('fmr')[0])


def evidence(s, b):
    # A FROM title alone cannot establish that a funded TO road survived.
    names = [b['to_title']]
    coords = b['to_coords']
    if not b['to_php']:
        names.append(b['from_title'])
        coords = coords + b['from_coords']
    score = max(ratio(s['name'], norm(name)) for name in names)
    common = len(s['points'] & points(coords))
    linked = s['id'] == b['second_reading_id']
    if score == 100:
        basis = 'Exact normalized title'
    elif common >= 2:
        basis = 'Shared endpoints'
    elif common and score >= 85:
        basis = 'Shared point and similar title'
    elif linked and score >= 93 and s['sv'] == b['to_php']:
        basis = 'Prior link, similar title and amount'
    else:
        basis = ''
    same_route = any(route(s['name']) == route(norm(name)) for name in names)
    return dict(row=b, same_route=same_route, score=round(score, 2), common=common, linked=linked, basis=basis)


def reconcile(senate, bicam):
    regions = defaultdict(list)
    for b in bicam:
        regions[norm(b['region'])].append(b)
    results = []
    used = set()
    for s in senate:
        s['name'] = norm(s['senate_title'] or s['hb_title'])
        s['points'] = points(s['senate_coords'])
        options = [evidence(s, b) for b in regions[norm(s['path'][-1])]]
        funded = [e for e in options if e['row']['to_php']]
        zero = [e for e in options if not e['row']['to_php']]
        strong = [e for e in funded if e['basis']]
        absent = [e for e in zero if e['basis']]
        possible = [e for e in funded if e['linked'] or e['same_route'] or e['common'] or e['score'] >= 90]
        # A common junction can belong to several different road segments.
        full = [e for e in strong if e['common'] >= 2 or e['score'] == 100]
        if full:
            strong = full
        if len(strong) == 1:
            matches = strong
            status = 'Same amount' if strong[0]['row']['to_php'] == s['sv'] else 'Repriced'
        elif strong or possible:
            status, matches = 'Review funded candidate', possible + [e for e in strong if e not in possible] + absent
        elif absent:
            status, matches = 'Unfunded in annex', absent
        else:
            weak = [e for e in zero if e['linked'] or e['same_route'] or e['common'] or e['score'] >= 85]
            status = 'Review unfunded candidate' if weak else 'No clear counterpart'
            matches = weak or [max(options, key=lambda e: e['score'])]
        results.append((s, status, matches))
    claims = defaultdict(list)
    for _, status, matches in results:
        if status in ('Same amount', 'Repriced'):
            claims[matches[0]['row']['id']].append(matches[0])
    for s, status, matches in results:
        b = matches[0]['row']
        if status in ('Same amount', 'Repriced'):
            contenders = claims[b['id']]
            full = [e for e in contenders if e['common'] >= 2 or e['score'] == 100]
            if len(contenders) > 1 and (len(full) != 1 or full[0] is not matches[0]):
                status = 'Review funded candidate'
            else:
                used.add(b['id'])
                yield record(status, s, b, matches)
                continue
        yield record(status, s, None, matches)
    for b in bicam:
        if b['to_php'] and b['id'] not in used:
            yield record('BICAM without confirmed pair', None, b, [])


def record(status, s, b, matches):
    start = s['sv'] if s else 0
    end = b['to_php'] if b else 0
    return {
        'Status': status, 'Region': b['region'] if b else s['path'][-1],
        'Senate PHP': start, 'BICAM PHP': end, 'Delta PHP': end - start,
        'Senate page': s and s['pdf_page'], 'Senate ID': s and s['id'],
        'Senate title': s and (s['senate_title'] or s['hb_title']),
        'BICAM line': b and b['line_id'], 'Database row': b and b['xlsx_row'],
        'BICAM title': b and b['to_title'],
        'Original direct link': s and s['direct'],
        'Evidence or candidates': '\n'.join(
            f"{r['line_id']} (Database {r['xlsx_row']}) {e['basis'] or 'candidate only'}"
            f" | title {e['score']} | shared points {e['common']} | TO PHP {r['to_php'] or 0:,}"
            f" | {r['to_title'] or r['from_title']}" for e in matches for r in [e['row']]),
        'Senate coordinates': s and ' | '.join(s['senate_coords']),
        'Ledger restoration references': ', '.join(e['row']['ledger_restoration_id'] for e in matches
            if e['row']['ledger_restoration_id'] and status != 'No clear counterpart'),
    }


def summarize(rows, key):
    totals = defaultdict(lambda: [0, 0, 0, 0])
    for r in rows:
        group = norm(r[key]) if key == 'Region' else r[key]
        values = totals[group]
        for i, v in enumerate([1, r['Senate PHP'], r['BICAM PHP'], r['Delta PHP']]):
            values[i] += v
    return [{key: k, 'Rows': v[0], 'Senate PHP': v[1], 'BICAM PHP': v[2], 'Delta PHP': v[3]}
            for k, v in totals.items()]


def main():
    senate = [s for s in json.loads((WEB / 'senate-second-reading.json').read_text())['rows']
              if s['kind'] == 'project' and s['sv']]
    source = json.loads((DATA / 'bicam_fmr.json').read_text())
    mapped = {b['id']: b for b in json.loads((DATA / 'bicam_fmr_mapped.json').read_text())['rows']}
    bicam = [{**mapped[b['id']], **b} for b in source['rows'] if b['kind'] == 'project']
    links = {b['second_reading_id'] for b in bicam}
    for s in senate:
        s['direct'] = 'Yes' if s['id'] in links else 'No'
    rows = list(reconcile(senate, bicam))
    for field, expected in [('Senate ID', [s['id'] for s in senate]),
                            ('BICAM line', [b['line_id'] for b in bicam if b['to_php']])]:
        actual = [r[field] for r in rows if r[field]]
        if sorted(actual) != sorted(expected) or len(actual) != len(set(actual)):
            raise ValueError(f'Coverage failure for {field}')
    for key, target in [('Senate PHP', 16160000000), ('BICAM PHP', 17443557000), ('Delta PHP', 1283557000)]:
        if sum(r[key] for r in rows) != target:
            raise ValueError(key)
    summary = summarize(rows, 'Status')
    missing = [r for r in rows if r['Original direct link'] == 'No']
    print(summary, summarize(missing, 'Status'), sep='\n')
    book = Workbook()
    book.remove(book.active)
    for label, data in [('Summary', summary), ('Regions', summarize(rows, 'Region')),
                        ('Original gap', missing), ('Review', [r for r in rows if r['Status'].startswith(('Review','No clear'))]),
                        ('Full bridge', rows)]:
        sheet = book.create_sheet(label)
        sheet.append(list(data[0]))
        for r in data:
            sheet.append(list(r.values()))
        sheet.auto_filter.ref = sheet.dimensions
        sheet.freeze_panes = 'C2'
        for j, k in enumerate(data[0], 1):
            sheet.column_dimensions[get_column_letter(j)].width = 70 if k.startswith('Evidence') else (
                45 if k.endswith(('title','coordinates','references')) else 34 if k in ('Status','Senate ID','Region') else 19)
        for i, cells in enumerate(sheet.rows, 1):
            sheet.row_dimensions[i].height = 34 if i == 1 else (24 if len(cells) == 5 else 100)
            for cell in cells:
                cell.alignment = Alignment(wrap_text=True, vertical='center')
                if i == 1:
                    cell.font = Font(color='FFFFFF', bold=True)
                    cell.fill = PatternFill('solid', fgColor='164C60')
                elif cell.column in (3, 4, 5):
                    cell.number_format = '#,##0;[Red](#,##0);0'
    guide = book.create_sheet('Reading notes')
    guide.column_dimensions['A'].width = 110
    for note in [
        'Full bridge counts each funded line once per stage. The other sheets are subsets or summaries.',
        'Original gap covers the 128 funded Senate IDs missing direct links in the initial map.',
        'Review rows carry zero paired BICAM pesos pending verification. Any unpaired funded candidate is counted separately.',
        'Unfunded in annex means a matching workbook description or coordinates with no TO appropriation.',
        'No clear counterpart shows the closest title for inspection only. Absence does not establish intent.',
        'BICAM without confirmed pair includes House restorations and unresolved cases. It does not imply a new project.',
        'Matching uses same-region titles and endpoints rounded to four decimals. The title score is similarity out of 100.',
        'A match can reflect a shared route despite scope changes. Inspect the source descriptions before asserting identity.',
        'Database row references point to the XLSX. The first three digits of each BICAM line give its PDF page.',
    ]:
        guide.append([note])
        guide.row_dimensions[guide.max_row].height = 40
        guide.cell(guide.max_row, 1).alignment = Alignment(wrap_text=True)
    book.save(DATA / 'senate_bicam_reconciliation.xlsx')


if __name__ == '__main__':
    main()
