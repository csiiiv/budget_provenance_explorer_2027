#!/usr/bin/env python3
"""Extract validation-report hyperlinks from the official DA BICAM FMR
reference workbook (FROM TO FMR 2027.xlsx).

The workbook prints the conference-committee reconcile format (FROM side,
INCREASE, DECREASE, TO side) for 1,417 detail lines and adds a VALIDATION
REPORT column (G) whose cell text ("Please see attached file.") carries a
live Google Drive hyperlink per line. The URL lives on the cell hyperlink,
not in the cell text, so plain value reads miss it. The sheet is approved
and signed by DA Secretary Francisco P. Tiu Laurel, Jr. (rows 1525–1534:
GRAND TOTAL + signature block), making this the official DA-validated
reference for the bicam-approved FMR list.

Extraction joins each hyperlink to our snapshot lines (by region + position,
verified: 1,417 lines, zero amount mismatches) and records the Drive file
id, the workbook's clean title (with inline START/END coordinates), and
joins to the validation-report drop manifest and fmr-docs bundle when the
id is known.

Known quirks recorded as flags, never silently dropped:
  - r1326 links to http://tignapoloan/ — Excel auto-detected the road name
    as a domain (flag: autocorrect_domain)
  - r393 claims "Please see attached file" but has no hyperlink (missing)
  - r885 carries a substantive status note "Already Concreted by LGU"
  - 4 rows link Google Docs documents instead of Drive files
  - 6 rows link per-project Drive folders, not files
  - 7 Drive file ids are shared by two rows each (shared ids listed in
    summary.duplicated_file_ids)

Run: python3 BICAM/FMR/scripts/extract_bicam_val_links.py [--check]
Outputs:
  BICAM/FMR/data/derived/bicam_val_links.json   (bundle with summary)
  BICAM/FMR/data/derived/bicam_val_links.csv    (flat review table)
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[3]
DATA = ROOT / 'BICAM' / 'FMR' / 'data'
WORKBOOK = DATA / 'FROM TO FMR 2027.xlsx'
SNAP = DATA / 'derived' / 'bicam_fmr.json'
DRIVE_MANIFEST = ROOT / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
SENATE_LINKS = ROOT / 'DA_FMR_DATA' / 'Validation_report_post_senate_2R' / 'senate_val_report_links.json'
FMR_DOCS = ROOT / 'web' / 'public' / 'data' / 'fmr-docs.json'
OUT_JSON = DATA / 'derived' / 'bicam_val_links.json'
OUT_CSV = DATA / 'derived' / 'bicam_val_links.csv'

FIRST_DETAIL_ROW = 8
LAST_DETAIL_ROW = 1524   # GRAND TOTAL at 1525; signature block below

DRIVE_FILE_ID_RE = re.compile(r'/file/d/([A-Za-z0-9_-]+)')
DRIVE_OPEN_ID_RE = re.compile(r'[?&]id=([A-Za-z0-9_-]+)')
DRIVE_FOLDER_ID_RE = re.compile(r'/folders/([A-Za-z0-9_-]+)')
DOCS_ID_RE = re.compile(r'docs\.google\.com/document/d/([A-Za-z0-9_-]+)')

# workbook region labels -> snapshot region labels
REGION_NORMALIZE = {
    'REGION IVA - CALABARZON': 'REGION IV-A - CALABARZON',
    'REGION IVB - MIMAROPA': 'REGION IV-B - MIMAROPA',
}
REGION_RE = re.compile(
    r'^(REGION\s+[IVX]+[AB]?\b|CORDILLERA ADMINISTRATIVE REGION|'
    r'NEGROS ISLAND REGION)', re.I)
COORD_LINE_RE = re.compile(r'^(START|END)\s*[:.]?', re.I)
CLAIM_TEXT_RE = re.compile(r'please\s+see\s+at?ta?ched', re.I)


def split_description(value) -> tuple[str, list[str]]:
    """Cell text -> (title, coords).

    Mirrors the snapshot builder's split_desc: coordinates are START:/END:
    fragments and their numeric wrap lines, split on START/END boundaries so
    fused fragments separate cleanly. The title keeps text before the first
    START/END marker only.
    """
    if not isinstance(value, str) or not value.strip():
        return '', []
    raw = re.split(r'(?i)(?=START\b|END\b)', value)
    title, coords = [], []
    for part in raw:
        part = part.strip()
        if not part:
            continue
        if COORD_LINE_RE.match(part):
            for frag in re.split(r'(?i)(?=START\b|END\b)', part):
                frag = frag.strip()
                if frag:
                    coords.append(re.sub(r'\s+', ' ', frag))
        else:
            title.append(re.sub(r'\s+', ' ', part))
    return ' '.join(title), coords


def workbook_links() -> dict[int, str]:
    """{row: hyperlink target} from the raw sheet XML.

    openpyxl (3.1) does not surface these hyperlinks: the sheet stores
    <hyperlink r:id="..."/> elements whose relationship targets live in
    sheet1.xml.rels (900 relationships, 899 cell-linked). Parsing the XML
    directly is the only reliable route.
    """
    with zipfile.ZipFile(WORKBOOK) as z:
        rels = z.read('xl/worksheets/_rels/sheet1.xml.rels').decode('utf-8')
        sheet = z.read('xl/worksheets/sheet1.xml').decode('utf-8')
    rid2target = {
        m.group(1): m.group(2)
        for m in re.finditer(r'<Relationship Id="(rId\d+)"[^>]*Target="([^"]+)"', rels)
    }
    out = {}
    for m in re.finditer(
            r'<hyperlink r:id="(rId\d+)" ref="([A-Z]+)(\d+)"[^>]*/>', sheet):
        rid, col_letters, row = m.group(1), m.group(2), int(m.group(3))
        target = rid2target.get(rid, '')
        target = target.replace('&amp;', '&')
        if col_letters == 'G':
            out[row] = target
    return out


def classify_url(url: str) -> tuple[str, str | None]:
    """(link_kind, drive_id) for a hyperlink target."""
    if not url:
        return 'missing', None
    m = DRIVE_FILE_ID_RE.search(url) or DRIVE_OPEN_ID_RE.search(url)
    if m:
        return 'file', m.group(1)
    m = DRIVE_FOLDER_ID_RE.search(url)
    if m:
        return 'folder', m.group(1)
    m = DOCS_ID_RE.search(url)
    if m:
        return 'gdoc', m.group(1)
    if re.match(r'^https?://[^.]*tignapoloan', url, re.I):
        return 'autocorrect_domain', None
    return 'other', None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true',
                    help='validate only; do not write outputs')
    args = ap.parse_args()

    if not WORKBOOK.is_file():
        print(f'Workbook missing: {WORKBOOK}', file=sys.stderr)
        return 2

    wb = openpyxl.load_workbook(WORKBOOK, data_only=True)
    ws = wb['Sheet1']

    def g(row: int, col: int):
        v = ws.cell(row=row, column=col).value
        return v.strip() if isinstance(v, str) else v

    # region bands: col A label repeated in col E with rollup amounts
    regions = []
    for r in range(6, LAST_DETAIL_ROW + 1):
        a, e = g(r, 1), g(r, 5)
        if (isinstance(a, str) and isinstance(e, str) and a == e
                and REGION_RE.match(a)):
            regions.append((r, REGION_NORMALIZE.get(a, a)))

    # detail lines between region headers, up to the GRAND TOTAL row
    lines = []
    for ri, (r, region) in enumerate(regions):
        r_end = regions[ri + 1][0] if ri + 1 < len(regions) else LAST_DETAIL_ROW + 1
        for rr in range(r + 1, r_end):
            a, b, c, d, e, f, gv = (g(rr, i) for i in range(1, 8))
            if all(x in (None, '') for x in (a, b, e, f, gv)):
                continue
            from_title, from_coords = split_description(a)
            to_title, to_coords = split_description(e)
            lines.append({
                'row': rr, 'region': region,
                'from_title': from_title, 'from_coords': from_coords,
                'from_amt': b, 'inc': c, 'dec': d,
                'to_title': to_title, 'to_coords': to_coords,
                'to_amt': f, 'g_text': gv,
            })

    # --- validation: mirror the snapshot build gates -----------------------
    problems = []
    if len(lines) != 1417:
        problems.append(f'Expected 1,417 detail lines, got {len(lines)}')
    if len(regions) != 16:
        problems.append(f'Expected 16 regions, got {len(regions)}')

    for ri, (r, region) in enumerate(regions):
        r_end = regions[ri + 1][0] if ri + 1 < len(regions) else LAST_DETAIL_ROW + 1
        group = [L for L in lines if r < L['row'] < r_end]
        for idx, col in ((2, 'from_amt'), (6, 'to_amt')):
            want = g(r, idx)
            got = sum(L[col] for L in group
                      if isinstance(L[col], (int, float)))
            if isinstance(want, (int, float)) and got != want:
                problems.append(f'{region} col{col}: {got:,} != {want:,}')

    for L in lines:
        vals = [L[k] for k in ('from_amt', 'inc', 'dec', 'to_amt')]
        if all(isinstance(v, (int, float)) for v in vals) and L['from_amt'] is not None and L['to_amt'] is not None:
            if L['from_amt'] + L['inc'] + L['dec'] != L['to_amt']:
                problems.append(f"row {L['row']}: from+inc+dec != to")

    # links
    links = workbook_links()
    # cross-check positional identity with the snapshot
    snap = json.loads(SNAP.read_text(encoding='utf-8'))
    proj = [r for r in snap['rows'] if r['kind'] == 'project']
    if len(proj) == len(lines):
        snap_by_reg = defaultdict(list)
        for r in proj:
            snap_by_reg[r['region']].append(r)
        new_by_reg = defaultdict(list)
        for L in lines:
            new_by_reg[L['region']].append(L)
        for reg, srows in snap_by_reg.items():
            for s, n in zip(srows, new_by_reg.get(reg, [])):
                sf = s.get('from_php') or 0
                st = s.get('to_php') or 0
                nf = int(n['from_amt'] or 0)
                nt = int(n['to_amt'] or 0)
                if sf != nf or st != nt:
                    problems.append(
                        f"snapshot divergence {s.get('line_id')}: "
                        f"from {sf} vs {nf}, to {st} vs {nt}")
    else:
        problems.append('line count differs from snapshot; positional join skipped')

    if problems:
        print('VALIDATION FAILED:', file=sys.stderr)
        for p in problems:
            print('  -', p, file=sys.stderr)
        return 1

    # --- join to prior inventories ----------------------------------------
    manifest = {}
    if DRIVE_MANIFEST.is_file():
        manifest = {
            row['drive_id']: row['path']
            for row in json.loads(DRIVE_MANIFEST.read_text(encoding='utf-8')).get('files', [])
        }
    fmr_report_ids = {}
    if FMR_DOCS.is_file():
        fmr_report_ids = {
            rep['drive_id']: rep['id']
            for rep in json.loads(FMR_DOCS.read_text(encoding='utf-8')).get('reports', [])
            if rep.get('drive_id')
        }
    senate_ids = {}
    if SENATE_LINKS.is_file():
        senate_ids = {
            rec['drive_id']: rec['row']
            for rec in json.loads(SENATE_LINKS.read_text(encoding='utf-8')).get('records', [])
            if rec.get('drive_id') and rec.get('link_kind') == 'file'
        }

    records = []
    stats = Counter()
    file_id_rows = defaultdict(list)
    funded = linked = 0
    notes = []
    for L in lines:
        url = links.get(L['row'])
        kind, drive_id = classify_url(url)
        g_text = L['g_text']
        has_to = isinstance(L['to_amt'], (int, float)) and L['to_amt'] > 0
        if has_to:
            funded += 1
        rec = {
            'row': L['row'],
            'line_id': None,  # filled from snapshot join below
            'region': L['region'],
            'from_title': L['from_title'],
            'to_title': L['to_title'],
            'from_coords': L['from_coords'],
            'to_coords': L['to_coords'],
            'from_php': int(L['from_amt']) if isinstance(L['from_amt'], (int, float)) else None,
            'inc_php': int(L['inc']) if isinstance(L['inc'], (int, float)) else None,
            'dec_php': int(L['dec']) if isinstance(L['dec'], (int, float)) else None,
            'to_php': int(L['to_amt']) if isinstance(L['to_amt'], (int, float)) else None,
            'g_text': g_text,
            'link_kind': kind,
            'url': url,
        }
        if drive_id:
            rec['drive_id'] = drive_id
            if kind == 'file':
                file_id_rows[drive_id].append(L['row'])
                stats['file_links'] += 1
            else:
                stats['folder_links'] += 1
            if drive_id in manifest:
                rec['mirror_path'] = manifest[drive_id]
                stats['manifest_joined'] += 1
            if drive_id in fmr_report_ids:
                rec['fmr_report_id'] = fmr_report_ids[drive_id]
                stats['fmr_docs_joined'] += 1
            if drive_id in senate_ids:
                rec['senate2r_row'] = senate_ids[drive_id]
                stats['senate2r_joined'] += 1
        elif kind == 'missing':
            if isinstance(g_text, str) and CLAIM_TEXT_RE.search(g_text):
                stats['claims_without_link'] += 1
                notes.append(f"row {L['row']}: claims attachment, no link")
        if url:
            linked += 1
        if has_to and url:
            stats['funded_linked'] += 1
        records.append(rec)

    # fill line_id from snapshot positional join
    snap_lines = defaultdict(list)
    for r in proj:
        snap_lines[r['region']].append(r)
    new_lines = defaultdict(list)
    for rec in records:
        new_lines[rec['region']].append(rec)
    for reg, srows in snap_lines.items():
        for s, rec in zip(srows, new_lines.get(reg, [])):
            rec['line_id'] = s.get('line_id')

    duplicated = {k: v for k, v in file_id_rows.items() if len(v) > 1}
    stats['lines'] = len(lines)
    stats['funded_lines'] = funded
    stats['linked_lines'] = linked

    # gdoc / domain / status-note rows are review notes
    for rec in records:
        if rec['link_kind'] == 'gdoc':
            notes.append(f"row {rec['row']}: Google Docs link {rec['url']}")
        elif rec['link_kind'] == 'autocorrect_domain':
            notes.append(f"row {rec['row']}: auto-detected domain link {rec['url']}")
        if rec['g_text'] and not CLAIM_TEXT_RE.search(rec['g_text']):
            notes.append(f"row {rec['row']}: status note {rec['g_text']!r}")

    bundle = {
        'schema_version': 1,
        'program': 'fmr',
        'role': 'bicam_val_links',
        'source': 'BICAM/FMR/data/FROM TO FMR 2027.xlsx',
        'source_sha256': hashlib.sha256(WORKBOOK.read_bytes()).hexdigest(),
        'signed_by': 'Francisco P. Tiu Laurel, Jr., Secretary, Department of '
                      'Agriculture (rows 1525-1534)',
        'note': 'Validation-report hyperlinks from the official DA BICAM FMR '
                'reference. The URL is stored as a cell hyperlink, not cell '
                'text. Lines join our snapshot by region+position (verified '
                'zero amount divergence). File links join the retained '
                'validation-report drop (drive_manifest.json), the fmr-docs '
                'bundle, and the post-senate-2R senate workbook by drive_id. '
                'Links are evidence, not certified identity.',
        'generated_note': 'Regenerate with BICAM/FMR/scripts/extract_bicam_val_links.py',
        'summary': {
            'lines': stats['lines'],
            'funded_lines': stats['funded_lines'],
            'linked_lines': stats['linked_lines'],
            'file_links': stats['file_links'],
            'folder_links': stats['folder_links'],
            'gdoc_links': sum(1 for r in records if r['link_kind'] == 'gdoc'),
            'autocorrect_domain_links': sum(1 for r in records if r['link_kind'] == 'autocorrect_domain'),
            'claims_without_link': stats['claims_without_link'],
            'funded_linked': stats['funded_linked'],
            'funded_coverage_pct': round(stats['funded_linked'] / funded * 100, 1) if funded else None,
            'manifest_joined': stats['manifest_joined'],
            'fmr_docs_joined': stats['fmr_docs_joined'],
            'senate2r_joined': stats['senate2r_joined'],
            'distinct_file_ids': len(file_id_rows),
            'duplicated_file_ids': duplicated,
            'novel_file_ids': len({r.get('drive_id') for r in records
                                   if r.get('link_kind') == 'file'
                                   and r.get('drive_id') not in manifest
                                   and r.get('drive_id') not in fmr_report_ids
                                   and r.get('drive_id') not in senate_ids}),
            'review_notes': notes,
        },
        'records': records,
    }

    if args.check:
        print(json.dumps(bundle['summary'], indent=1))
        print('check-only: outputs not written')
        return 0

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(bundle, ensure_ascii=False, indent=1) + '\n')

    with OUT_CSV.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['row', 'line_id', 'region', 'link_kind', 'drive_id',
                         'fmr_report_id', 'mirror_path', 'senate2r_row',
                         'from_php', 'to_php', 'g_text', 'title', 'url'])
        for rec in records:
            writer.writerow([
                rec['row'], rec['line_id'] or '', rec['region'],
                rec['link_kind'], rec.get('drive_id', ''),
                rec.get('fmr_report_id', ''), rec.get('mirror_path', ''),
                rec.get('senate2r_row', ''),
                rec['from_php'] if rec['from_php'] is not None else '',
                rec['to_php'] if rec['to_php'] is not None else '',
                rec['g_text'] or '',
                (rec['to_title'] or rec['from_title'] or '').replace('\n', ' '),
                rec['url'] or '',
            ])

    s = bundle['summary']
    print(f'Extracted {s["lines"]} lines -> {OUT_JSON.name}, {OUT_CSV.name}')
    print(f"  links: {s['linked_lines']} (files {s['file_links']}, folders "
          f"{s['folder_links']}, gdocs {s['gdoc_links']}, bad-domain {s['autocorrect_domain_links']})")
    print(f"  funded lines: {s['funded_lines']}; linked: {s['funded_linked']} "
          f"({s['funded_coverage_pct']}%)")
    print(f"  joins: manifest {s['manifest_joined']}, fmr-docs {s['fmr_docs_joined']}, "
          f"senate2R {s['senate2r_joined']}")
    print(f"  novel file ids: {s['novel_file_ids']}")
    for n in s['review_notes']:
        print(f'  note: {n}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
