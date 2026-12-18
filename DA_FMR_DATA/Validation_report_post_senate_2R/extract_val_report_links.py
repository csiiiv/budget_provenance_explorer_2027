#!/usr/bin/env python3
"""Extract validation-report hyperlinks from the post-senate-2R FMR workbook.

FMR- Senate Version with val reports.xlsx attaches one Google Drive hyperlink
per project row in the VALIDATION REPORTS column (AB / col 28 of
"Copy of Sheet1", mirrored as col C of "Sheet1"). The URL lives on the cell
hyperlink, not in the cell text, so plain value reads miss it. This script
walks cell.hyperlink targets and emits one record per row carrying a link,
joined against the retained validation-report drop manifest
(DA_FMR_DATA/VALIDATION_REPORTS/drive_manifest.json) and the fmr-docs bundle
(web/public/data/fmr-docs.json) when those exist.

"Copy of Sheet1" (full 30-column layout) is the primary source; links are
cross-checked against "Sheet1": a link present only there is used and marked
link_source=Sheet1 (row 167), and differing targets on the same row keep the
Copy-of-Sheet1 URL with the alternate in url_alt_sheet1 (row 165 is the one
known conflict). Rows whose AB cell reads "Please see attached validation
report" without any hyperlink surface as link_kind=missing.

Usage (repository root):
  python3 DA_FMR_DATA/Validation_report_post_senate_2R/extract_val_report_links.py

Outputs (next to the script):
  senate_val_report_links.json  - bundle with summary + per-row records
  senate_val_report_links.csv   - flat table for quick review
"""
from __future__ import annotations

import csv
import json
import re
import sys
from pathlib import Path

import openpyxl

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
WORKBOOK = HERE / 'FMR- Senate Version with val reports.xlsx'
DRIVE_MANIFEST = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
FMR_DOCS = REPO / 'web' / 'public' / 'data' / 'fmr-docs.json'
OUT_JSON = HERE / 'senate_val_report_links.json'
OUT_CSV = HERE / 'senate_val_report_links.csv'

PRIMARY_SHEET = 'Copy of Sheet1'
MIRROR_SHEET = 'Sheet1'
VAL_COL = 28          # AB: VALIDATION REPORTS
TAG_COL = 29          # AC: TAGGING (HOR / OSEC / SENATE)
DESC_COL = 6          # F: Senate Version description (title + START/END)
SENATE_AMT_COL = 21   # U: Senate Version (amount)
THIRD_READING_COL = 26  # Z: FY 2027 SV For Third Reading (amount)

CODE_RE = re.compile(r'^[A-Z0-9]+-C?\d')
REGION_BAND_RE = re.compile(
    r'^(REGION\s+IVA\b|REGION\s+IVB\b|REGION\s+[IVX]+\b'
    r'|CORDILLERA ADMINISTRATIVE REGION|NEGROS ISLAND REGION)', re.I)
COORD_LINE_RE = re.compile(r'^\s*(START|END)\s*:', re.I)
COORD_PAIR_RE = re.compile(
    r'(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)')
CLAIM_TEXT_RE = re.compile(r'please\s+see\s+attached', re.I)
DRIVE_FILE_ID_RE = re.compile(r'/file/d/([A-Za-z0-9_-]+)')
DRIVE_FOLDER_ID_RE = re.compile(r'/folders/([A-Za-z0-9_-]+)')


ROMAN_TO_ARABIC = {
    'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5, 'VI': 6, 'VII': 7,
    'VIII': 8, 'IX': 9, 'X': 10, 'XI': 11, 'XII': 12, 'XIII': 13,
}


def region_code(band: str) -> str | None:
    """Short region code from a band header ('REGION IVA - CALABARZON' -> R4A).

    Matches the drop's folder codes (R1..R13, R4A, R4B, CAR, NIR) used by
    fmr-docs.json's REGION_TO_ROMAN.
    """
    text = (band or '').strip()
    if 'CORDILLERA' in text.upper():
        return 'CAR'
    if 'NEGROS ISLAND' in text.upper():
        return 'NIR'
    m = re.match(r'^REGION\s+(IVA|IVB|[IVX]+)\b', text, re.I)
    if m:
        token = m.group(1).upper()
        if token in ('IVA', 'IVB'):
            return 'R' + token.replace('IV', '4')
        arabic = ROMAN_TO_ARABIC.get(token)
        return f'R{arabic}' if arabic else None
    return None


def ph_point(pair) -> tuple[float, float] | None:
    if not pair or len(pair) != 2:
        return None
    for lat, lon in (pair, pair[::-1]):
        if 4 <= lat <= 22 and 116 <= lon <= 128:
            return lat, lon
    return None


def split_description(value) -> tuple[str, dict]:
    """Split col-F text into (title, {'start': [lat, lon], 'end': [lat, lon]}).

    Handles both the simple `START: lat, lon` format and the numbered
    `START: (1) lat, lon, (2) lat, lon` multi-point format (first pair kept
    in 'start'/'end', all pairs in 'start_points'/'end_points').
    """
    if not isinstance(value, str) or not value.strip():
        return '', {}
    lines = [ln.strip() for ln in value.splitlines() if ln.strip()]
    title_lines, coords = [], {}
    for ln in lines:
        if COORD_LINE_RE.match(ln):
            pairs = [ph_point([float(a), float(b)])
                     for a, b in COORD_PAIR_RE.findall(ln)]
            pairs = [p for p in pairs if p is not None]
            label = ln.split(':', 1)[0].strip().lower()
            if pairs:
                coords[label] = list(pairs[0])
                if len(pairs) > 1:
                    coords[f'{label}_points'] = [list(p) for p in pairs]
            continue
        title_lines.append(ln)
    return ' '.join(title_lines), coords


def cell_links(ws) -> dict[int, str]:
    """{row: hyperlink target} for every hyperlinked cell in the sheet."""
    out = {}
    for row in ws.iter_rows():
        for cell in row:
            if cell.hyperlink and cell.hyperlink.target:
                out.setdefault(cell.row, cell.hyperlink.target)
    return out


def main() -> int:
    if not WORKBOOK.is_file():
        print(f'Workbook missing: {WORKBOOK}', file=sys.stderr)
        return 2
    wb = openpyxl.load_workbook(WORKBOOK, data_only=True)
    ws = wb[PRIMARY_SHEET]
    mirror_ws = wb[MIRROR_SHEET] if MIRROR_SHEET in wb.sheetnames else None
    mirror_links = cell_links(mirror_ws) if mirror_ws else {}

    manifest = {}
    if DRIVE_MANIFEST.is_file():
        manifest = {
            row['drive_id']: row['path']
            for row in json.loads(DRIVE_MANIFEST.read_text()).get('files', [])
        }
    fmr_report_ids = {}
    if FMR_DOCS.is_file():
        fmr_report_ids = {
            rep['drive_id']: rep['id']
            for rep in json.loads(FMR_DOCS.read_text()).get('reports', [])
            if rep.get('drive_id')
        }

    records = []
    band, band_code = None, None
    stats = {
        'file_links': 0, 'folder_links': 0, 'missing_links': 0,
        'sheet1_only_links': 0, 'cross_sheet_conflicts': 0,
        'rows_without_code': 0, 'manifest_joined': 0, 'fmr_docs_joined': 0,
    }
    by_tag, by_region = {}, {}
    file_id_rows, folder_id_rows = {}, {}

    for r in range(6, ws.max_row + 1):
        f6 = ws.cell(row=r, column=DESC_COL).value
        if f6 is None and ws.cell(row=r, column=VAL_COL).hyperlink is None:
            a = ws.cell(row=r, column=1).value
            if isinstance(a, str) and REGION_BAND_RE.match(a.strip()):
                band, band_code = a.strip(), region_code(a)
            continue
        # Region band rows: col A empty, col F carries the band label
        if f6 is not None and isinstance(f6, str) and REGION_BAND_RE.match(f6.strip()) \
                and ws.cell(row=r, column=1).value is None:
            band, band_code = f6.strip(), region_code(f6)
            continue

        code = ws.cell(row=r, column=1).value
        code = str(code).strip() if code is not None else None
        if code is None or not CODE_RE.match(code):
            code = None

        url = ws.cell(row=r, column=VAL_COL).hyperlink
        url = url.target if url else None
        link_source = PRIMARY_SHEET
        alt_url = None
        mirror_url = mirror_links.get(r)
        if url is None and mirror_url is not None:
            url, link_source = mirror_url, MIRROR_SHEET
            stats['sheet1_only_links'] += 1
        elif url is not None and mirror_url is not None and mirror_url != url:
            alt_url = mirror_url
            stats['cross_sheet_conflicts'] += 1

        ab_text = ws.cell(row=r, column=VAL_COL).value
        if url is None:
            if not (isinstance(ab_text, str) and CLAIM_TEXT_RE.search(ab_text)):
                continue  # blank spacer row, no claim and no link
            kind = 'missing'
            stats['missing_links'] += 1
        else:
            m = DRIVE_FILE_ID_RE.search(url) or DRIVE_FOLDER_ID_RE.search(url)
            kind = 'folder' if '/folders/' in url else 'file'
            stats[f'{kind}_links'] += 1

        title, coords = split_description(f6)
        tag = ws.cell(row=r, column=TAG_COL).value
        tag = str(tag).strip().upper() if tag else None
        record = {
            'row': r,
            'code': code,
            'region': band,
            'region_code': band_code,
            'title': title,
            'tag': tag,
            'link_kind': kind,
            'link_source': link_source,
            'url': url,
        }
        drive_id = m.group(1) if (url and (m := DRIVE_FILE_ID_RE.search(url) or DRIVE_FOLDER_ID_RE.search(url))) else None
        if drive_id:
            record['drive_id'] = drive_id
            if kind == 'file':
                file_id_rows.setdefault(drive_id, []).append(r)
            else:
                folder_id_rows.setdefault(drive_id, []).append(r)
            if drive_id in manifest:
                record['mirror_path'] = manifest[drive_id]
                stats['manifest_joined'] += 1
            if drive_id in fmr_report_ids:
                record['fmr_report_id'] = fmr_report_ids[drive_id]
                stats['fmr_docs_joined'] += 1
        if alt_url:
            record['url_alt_sheet1'] = alt_url
        if coords:
            record['coords'] = coords
        for col, key in ((SENATE_AMT_COL, 'senate_amount_m'),
                         (THIRD_READING_COL, 'sv_third_reading_amount_m')):
            v = ws.cell(row=r, column=col).value
            if isinstance(v, (int, float)):
                record[key] = round(float(v) / 1e6, 3)
        if code is None:
            stats['rows_without_code'] += 1
        by_tag[tag or '(none)'] = by_tag.get(tag or '(none)', 0) + 1
        by_region[band_code or '(unknown)'] = by_region.get(band_code or '(unknown)', 0) + 1
        records.append(record)

    dup_file_ids = {k: v for k, v in file_id_rows.items() if len(v) > 1}
    dup_folder_ids = {k: v for k, v in folder_id_rows.items() if len(v) > 1}

    bundle = {
        'schema_version': 1,
        'source': 'DA_FMR_DATA/Validation_report_post_senate_2R/FMR- Senate Version with val reports.xlsx',
        'primary_sheet': PRIMARY_SHEET,
        'link_column': 'AB (28) VALIDATION REPORTS; cross-checked against Sheet1 col C',
        'note': 'One record per workbook row carrying a validation-report hyperlink. '
                'The URL is stored as a cell hyperlink, not cell text. File links join '
                'the retained validation-report drop (drive_manifest.json) and the '
                'fmr-docs bundle by drive_id; folder links and link_kind=missing rows '
                'are recorded as-is. Copy of Sheet1 is authoritative when the two '
                'sheets disagree; url_alt_sheet1 preserves the Sheet1 variant. Grades '
                'and joins are evidence, not certified identity.',
        'generated_note': 'Regenerate with '
                          'DA_FMR_DATA/Validation_report_post_senate_2R/extract_val_report_links.py',
        'summary': {
            'records': len(records),
            **stats,
            'distinct_file_ids': len(file_id_rows),
            'distinct_folder_ids': len(folder_id_rows),
            'file_ids_used_by_multiple_rows': len(dup_file_ids),
            'folder_ids_used_by_multiple_rows': len(dup_folder_ids),
            'duplicated_file_id_rows': dup_file_ids,
            'duplicated_folder_id_rows': dup_folder_ids,
            'by_tag': dict(sorted(by_tag.items(), key=lambda kv: -kv[1])),
            'by_region_code': dict(sorted(by_region.items())),
        },
        'records': records,
    }
    OUT_JSON.write_text(json.dumps(bundle, ensure_ascii=False))

    with OUT_CSV.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['row', 'code', 'region_code', 'tag', 'link_kind',
                         'drive_id', 'fmr_report_id', 'mirror_path', 'title', 'url'])
        for rec in records:
            writer.writerow([
                rec['row'], rec['code'] or '', rec['region_code'] or '',
                rec['tag'] or '', rec['link_kind'], rec.get('drive_id', ''),
                rec.get('fmr_report_id', ''), rec.get('mirror_path', ''),
                rec['title'], rec['url'] or '',
            ])

    s = bundle['summary']
    print(f'Extracted {s["records"]} link records -> {OUT_JSON.name}, {OUT_CSV.name}')
    print(f'  file links: {s["file_links"]} ({s["distinct_file_ids"]} distinct ids, '
          f'{s["file_ids_used_by_multiple_rows"]} reused by >1 row)')
    print(f'  folder links: {s["folder_links"]} ({s["distinct_folder_ids"]} distinct)')
    print(f'  claims without any link: {s["missing_links"]}')
    print(f'  Sheet1-only links: {s["sheet1_only_links"]}; cross-sheet conflicts: {s["cross_sheet_conflicts"]}')
    print(f'  joined to drive manifest: {s["manifest_joined"]}; joined to fmr-docs: {s["fmr_docs_joined"]}')
    print(f'  rows missing a code: {s["rows_without_code"]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
