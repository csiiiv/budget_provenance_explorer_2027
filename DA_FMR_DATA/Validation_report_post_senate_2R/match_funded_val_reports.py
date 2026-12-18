#!/usr/bin/env python3
"""Match funded FMR entries in the post-senate-2R workbook to validation reports.

The sheet mixes funded entries with unfunded placeholders: 361 R*-N###
new-insertion rows carry no amounts and no links, and many base rows (R1-001)
show zero with the money sitting on the paired committee row (R1-C105).
Funding lives in the FY 2027 SV For Third Reading column (Z / col 26, always
equal to the Senate Version column U). This script keeps only rows with
funding > 0 (program/region total bands excluded) and, for each funded entry,
records:

  * its workbook validation-report link (URL is a cell hyperlink in AB),
  * membership in the retained Drive drop (drive_id join, else cleaned-title
    twin against drive_manifest.json and the local mirror),
  * the fmr-docs.json coverage chain it maps to (title+region join), so a
    funded entry with no workbook link can still be traced to a report.

Usage (repository root):
  python3 DA_FMR_DATA/Validation_report_post_senate_2R/match_funded_val_reports.py

Outputs (next to the script):
  funded_val_report_matches.json - summary + one record per funded entry
  funded_val_report_matches.csv  - flat table for review
"""
from __future__ import annotations

import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path, PurePosixPath

import openpyxl

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
WORKBOOK = HERE / 'FMR- Senate Version with val reports.xlsx'
MANIFEST = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
MIRROR = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'REVISED NEP 2027 - VALIDATION REPORTS'
FMR_DOCS = REPO / 'web' / 'public' / 'data' / 'fmr-docs.json'
OUT_JSON = HERE / 'funded_val_report_matches.json'
OUT_CSV = HERE / 'funded_val_report_matches.csv'

sys.path.insert(0, str(HERE))
sys.path.insert(0, str(REPO / 'data_formalization' / 'scripts'))
from extract_val_report_links import (  # noqa: E402
    CODE_RE, DRIVE_FILE_ID_RE, DRIVE_FOLDER_ID_RE, REGION_BAND_RE,
    cell_links, region_code, split_description,
)
from export_fmr_docs import (  # noqa: E402
    REGION_TO_ROMAN, clean_title_source, norm_title, tokens,
)

THIRD_READING_COL = 26  # Z: FY 2027 SV For Third Reading (amount)
VAL_COL = 28            # AB: VALIDATION REPORTS
TAG_COL = 29            # AC: TAGGING
DESC_COL = 6            # F: Senate Version description
PRIMARY_SHEET = 'Copy of Sheet1'
MIRROR_SHEET = 'Sheet1'
ROMAN_TO_CODE = {roman: code for code, roman in REGION_TO_ROMAN.items()}


def title_key(text: str) -> str:
    stem = re.sub(r'\.pdf$', '', (text or ''), flags=re.I)
    return re.sub(r'[^a-z0-9]+', '', norm_title(clean_title_source(stem)))


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def main() -> int:
    if not WORKBOOK.is_file():
        print(f'Workbook missing: {WORKBOOK}', file=sys.stderr)
        return 2
    wb = openpyxl.load_workbook(WORKBOOK, data_only=True)
    ws = wb[PRIMARY_SHEET]
    mirror_links = cell_links(wb[MIRROR_SHEET]) if MIRROR_SHEET in wb.sheetnames else {}

    manifest = {}
    if MANIFEST.is_file():
        manifest = {f['drive_id']: f['path']
                    for f in json.loads(MANIFEST.read_text())['files']}
    local_paths = [p.relative_to(MIRROR).as_posix() for p in MIRROR.rglob('*')
                   if p.is_file()] if MIRROR.is_dir() else []
    local_by_key: dict[str, str] = {}
    for p in local_paths:
        local_by_key.setdefault(title_key(p), p)
    fmr_docs = json.loads(FMR_DOCS.read_text()) if FMR_DOCS.is_file() else {}
    report_by_id = {r['drive_id']: r['id'] for r in fmr_docs.get('reports', [])
                    if r.get('drive_id')}

    # coverage chain index: exact title key + (region -> token sets)
    cov_by_key: dict[str, list[dict]] = {}
    cov_by_region: dict[str, list[tuple[set[str], dict]]] = {}
    for cov in fmr_docs.get('coverage', []):
        cov_by_key.setdefault(title_key(cov.get('title', '')), []).append(cov)
        cov_by_region.setdefault(cov.get('region'), []).append(
            (set(tokens(cov.get('title', ''))), cov))

    records, skipped_unfunded = [], 0
    band, band_code = None, None
    for r in range(6, ws.max_row + 1):
        f6 = ws.cell(row=r, column=DESC_COL).value
        ab_link = ws.cell(row=r, column=VAL_COL).hyperlink
        ab_text = ws.cell(row=r, column=VAL_COL).value
        claims = isinstance(ab_text, str) and 'please see attached' in ab_text.lower()

        # region band tracking
        band_label = f6 if (f6 is not None and ws.cell(row=r, column=1).value is None
                            and isinstance(f6, str) and REGION_BAND_RE.match(f6.strip())) else None
        a_val = ws.cell(row=r, column=1).value
        if band_label is not None:
            band, band_code = band_label.strip(), region_code(band_label)
            continue
        if a_val is not None and isinstance(a_val, str) and REGION_BAND_RE.match(a_val.strip()):
            band, band_code = a_val.strip(), region_code(a_val)
            continue

        code = str(a_val).strip() if a_val is not None else None
        is_project_row = (code and CODE_RE.match(code)) or ab_link is not None or claims
        if not is_project_row:
            continue

        amount = ws.cell(row=r, column=THIRD_READING_COL).value
        funded = isinstance(amount, (int, float)) and amount > 0
        if not funded:
            skipped_unfunded += 1
            continue

        title, coords = split_description(f6)
        tag = ws.cell(row=r, column=TAG_COL).value
        tag = str(tag).strip().upper() if tag else None

        url = ab_link.target if ab_link else None
        link_source = PRIMARY_SHEET
        alt_url = None
        if url is None and mirror_links.get(r):
            url, link_source = mirror_links[r], MIRROR_SHEET
        elif url and mirror_links.get(r) and mirror_links[r] != url:
            alt_url = mirror_links[r]

        record = {
            'row': r,
            'code': code,
            'region_code': band_code,
            'region_band': band,
            'title': title,
            'tag': tag,
            'amount_m': round(float(amount) / 1e6, 3),
            'evidence_source': ('workbook_link' if url else
                                'workbook_claim' if claims else 'none'),
            'link_source': link_source,
            'url': url,
        }
        if alt_url:
            record['url_alt_sheet1'] = alt_url
        if coords:
            record['coords'] = coords

        # --- workbook link -> drop ---
        m = (DRIVE_FILE_ID_RE.search(url) or DRIVE_FOLDER_ID_RE.search(url)) if url else None
        drop_status = 'no_link'
        if url and m:
            drive_id = m.group(1)
            record['drive_id'] = drive_id
            record['link_kind'] = 'folder' if '/folders/' in url else 'file'
            if drive_id in manifest:
                record['mirror_path'] = manifest[drive_id]
                drop_status = 'manifest_id'
            elif title and title_key(title) in local_by_key:
                record['mirror_path'] = local_by_key[title_key(title)]
                drop_status = 'title_twin'
            else:
                drop_status = 'not_in_drop'
            if drive_id in report_by_id:
                record['fmr_report_id'] = report_by_id[drive_id]
        elif claims:
            drop_status = 'no_link'
        record['drop_status'] = drop_status

        # --- fmr-docs coverage chain (title + region) ---
        key = title_key(title) if title else ''
        chains = cov_by_key.get(key, [])
        cov_match = None
        if chains:
            roman = REGION_TO_ROMAN.get(band_code or '')
            same_region = [c for c in chains if c.get('region') == roman] or chains
            cov_match = same_region[0]
            cov_grade = 'exact'
        else:
            roman = REGION_TO_ROMAN.get(band_code or '')
            query = set(tokens(title)) if title else set()
            best, best_score = None, 0.0
            for tok_set, cov in cov_by_region.get(roman, []):
                score = jaccard(query, tok_set)
                if score > best_score:
                    best, best_score = cov, score
            if best and best_score >= 0.7:
                cov_match, cov_grade = best, 'fuzzy'
        if cov_match is not None:
            record['coverage'] = {
                'chain_id': cov_match['project_id'],
                'chain_title': cov_match['title'],
                'supported': cov_match['supported'],
                'match': cov_grade,
            }
            best_rep = cov_match.get('best') or {}
            if best_rep:
                record['coverage']['best_report_id'] = best_rep.get('report_id')
                record['coverage']['best_report_grade'] = best_rep.get('grade')
        records.append(record)

    def region_of(rec):
        return rec.get('region_code') or '(none)'

    evidence = Counter(r['evidence_source'] for r in records)
    drop = Counter(r['drop_status'] for r in records)
    covered = sum(1 for r in records if r.get('coverage', {}).get('supported'))
    summary = {
        'funded_entries': len(records),
        'total_amount_m': round(sum(r['amount_m'] for r in records), 1),
        'unfunded_rows_skipped': skipped_unfunded,
        'evidence_source': dict(evidence),
        'drop_status': dict(drop),
        'fmr_docs_chain_matched': sum(1 for r in records if r.get('coverage')),
        'fmr_docs_chain_supported': covered,
        'workbook_link_plus_chain_supported': sum(
            1 for r in records
            if r['evidence_source'] == 'workbook_link' and r.get('coverage', {}).get('supported')),
        'claim_only_no_link': sum(1 for r in records if r['evidence_source'] == 'workbook_claim'),
        'no_evidence_at_all': sum(
            1 for r in records
            if r['evidence_source'] == 'none' and not r.get('coverage', {}).get('supported')),
        'by_region': {
            rc: {
                'entries': n,
                'linked': l,
                'chain_supported': s,
            }
            for rc, n, l, s in (
                (
                    rc,
                    sum(1 for r in records if region_of(r) == rc),
                    sum(1 for r in records if region_of(r) == rc
                        and r['evidence_source'] == 'workbook_link'),
                    sum(1 for r in records if region_of(r) == rc
                        and r.get('coverage', {}).get('supported')),
                )
                for rc in sorted({region_of(r) for r in records})
            )
        },
        'by_tag': dict(Counter(r.get('tag') or '(none)' for r in records)),
    }

    bundle = {
        'schema_version': 1,
        'source': 'DA_FMR_DATA/Validation_report_post_senate_2R/FMR- Senate Version with val reports.xlsx',
        'sheet': PRIMARY_SHEET,
        'note': 'One record per FUNDED entry (FY 2027 SV For Third Reading > 0; region/total '
                'band rows excluded). evidence_source is the workbook hyperlink; drop_status '
                'joins the retained validation-report drop (drive_id first, cleaned-title '
                'twin second); coverage maps the entry to the fmr-docs budget chain by '
                'title+region (exact or fuzzy Jaccard>=0.7). Grades are evidence levels, '
                'not certified identity.',
        'generated_note': 'Regenerate with '
                          'DA_FMR_DATA/Validation_report_post_senate_2R/match_funded_val_reports.py',
        'summary': summary,
        'records': records,
    }
    OUT_JSON.write_text(json.dumps(bundle, ensure_ascii=False, indent=1))

    with OUT_CSV.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['row', 'code', 'region_code', 'tag', 'amount_m',
                         'evidence_source', 'link_kind', 'drop_status', 'drive_id',
                         'fmr_report_id', 'mirror_path', 'chain_id', 'chain_supported',
                         'chain_match', 'best_report_id', 'best_report_grade', 'title', 'url'])
        for r in records:
            cov = r.get('coverage', {})
            writer.writerow([
                r['row'], r['code'] or '', r['region_code'] or '', r['tag'] or '',
                r['amount_m'], r['evidence_source'], r.get('link_kind', ''),
                r['drop_status'], r.get('drive_id', ''), r.get('fmr_report_id', ''),
                r.get('mirror_path', ''), cov.get('chain_id', ''),
                cov.get('supported', ''), cov.get('match', ''),
                cov.get('best_report_id', ''), cov.get('best_report_grade', ''),
                r['title'], r['url'] or '',
            ])

    s = summary
    print(f'Funded entries: {s["funded_entries"]} (₱{s["total_amount_m"]/1000:.2f}B); '
          f'unfunded rows skipped: {s["unfunded_rows_skipped"]}')
    print(f'  workbook link: {s["evidence_source"].get("workbook_link", 0)} | '
          f'claim only: {s["claim_only_no_link"]} | none: '
          f'{s["evidence_source"].get("none", 0)}')
    print(f'  drop status: {s["drop_status"]}')
    print(f'  fmr-docs chain matched: {s["fmr_docs_chain_matched"]} '
          f'(supported: {s["fmr_docs_chain_supported"]})')
    print(f'  funded with neither workbook link nor chain support: {s["no_evidence_at_all"]}')
    print(f'Outputs -> {OUT_JSON.name}, {OUT_CSV.name}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
