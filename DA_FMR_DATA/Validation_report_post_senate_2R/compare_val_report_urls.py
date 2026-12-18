#!/usr/bin/env python3
"""Compare the post-senate-2R workbook URLs against the retained drop URLs.

Baseline for "last validation report URLs": no earlier workbook in
DA_FMR_DATA carries hyperlinks, so the reference set is the Drive drop
inventory behind the public FMR_docs page —
DA_FMR_DATA/VALIDATION_REPORTS/drive_manifest.json (REVISED NEP 2027 -
VALIDATION REPORTS, 842 files, mirrored locally). This script diffs the
senate workbook's file links (senate_val_report_links.json) against that
set, with cleaned-title joins (borrowed from export_fmr_docs.py) to
distinguish "same report re-uploaded under a new Drive ID" from genuinely
new reports, and to find drop files the workbook no longer references.

Usage (repository root):
  python3 DA_FMR_DATA/Validation_report_post_senate_2R/compare_val_report_urls.py

Outputs (next to the script):
  senate_vs_drop_url_diff.json  - summary + row/file lists
  senate_vs_drop_url_diff.csv   - flat workbook-only + manifest-only table
"""
from __future__ import annotations

import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path, PurePosixPath

REPO = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
LINKS = HERE / 'senate_val_report_links.json'
MANIFEST = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
MIRROR = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'REVISED NEP 2027 - VALIDATION REPORTS'
FMR_DOCS = REPO / 'web' / 'public' / 'data' / 'fmr-docs.json'
OUT_JSON = HERE / 'senate_vs_drop_url_diff.json'
OUT_CSV = HERE / 'senate_vs_drop_url_diff.csv'

sys.path.insert(0, str(REPO / 'data_formalization' / 'scripts'))
from export_fmr_docs import (  # noqa: E402  (title normalization)
    clean_title_source, norm_title,
)


def title_key(text: str) -> str:
    """Cleaned, normalized title key (workbook titles and drop filenames)."""
    stem = re.sub(r'\.pdf$', '', (text or ''), flags=re.I)
    cleaned = clean_title_source(stem)
    return re.sub(r'[^a-z0-9]+', '', norm_title(cleaned))


def path_title_key(path: str) -> str:
    """title_key for a drop-relative path: basename only, folders stripped."""
    return title_key(PurePosixPath(path).name)


def main() -> int:
    for path in (LINKS, MANIFEST):
        if not path.is_file():
            print(f'Missing input: {path}', file=sys.stderr)
            return 2

    bundle = json.loads(LINKS.read_text())
    manifest = json.loads(MANIFEST.read_text())
    records = bundle['records']
    man_files = manifest['files']
    man_by_id = {f['drive_id']: f for f in man_files}
    man_ids = set(man_by_id)

    wb_rows = [r for r in records if r['link_kind'] == 'file']
    wb_ids = {r['drive_id'] for r in wb_rows}
    shared = wb_ids & man_ids
    wb_only_ids = wb_ids - man_ids
    man_only_files = [f for f in man_files if f['drive_id'] not in wb_ids]

    # Local mirror inventory (superset of the manifest: 92 untracked extras)
    local_paths = [p.relative_to(MIRROR).as_posix()
                   for p in MIRROR.rglob('*') if p.is_file()] if MIRROR.is_dir() else []
    man_paths = {f['path'] for f in man_files}
    local_extra = sorted(set(local_paths) - man_paths)

    # title indexes
    man_by_title: dict[str, list[dict]] = {}
    for f in man_files:
        man_by_title.setdefault(path_title_key(f['path']), []).append(f)
    local_extra_by_title: dict[str, str] = {}
    for p in local_extra:
        local_extra_by_title.setdefault(path_title_key(p), p)
    wb_by_title: dict[str, list[dict]] = {}
    for r in records:
        wb_by_title.setdefault(title_key(r.get('title', '')), []).append(r)

    # --- workbook-only links: classify each row ---
    wb_only_rows = [r for r in wb_rows if r['drive_id'] in wb_only_ids]
    reuploaded, mirror_extra_match, new_report = [], [], []
    for r in wb_only_rows:
        key = title_key(r.get('title', ''))
        twins = man_by_title.get(key)
        if twins:
            r['_twin_path'] = twins[0]['path']
            r['_twin_id'] = twins[0]['drive_id']
            reuploaded.append(r)
        elif key and key in local_extra_by_title:
            r['_twin_path'] = local_extra_by_title[key]
            mirror_extra_match.append(r)
        else:
            new_report.append(r)

    # --- manifest-only files: classify each file ---
    gap_fillers, duplicates, unreferenced = [], [], []
    for f in man_only_files:
        rows = wb_by_title.get(path_title_key(f['path']), [])
        if not rows:
            unreferenced.append(f)
        elif any(x['link_kind'] == 'file' for x in rows):
            duplicates.append(f)
        else:
            gap_fillers.append(f)

    # fmr-docs join for context
    fd_ids = set()
    if FMR_DOCS.is_file():
        fd_ids = {rep['drive_id'] for rep in json.loads(FMR_DOCS.read_text())['reports']
                  if rep.get('drive_id')}

    def region_of(r):
        return r.get('region_code') or '(none)'

    summary = {
        'baseline': 'drive_manifest.json (REVISED NEP 2027 - VALIDATION REPORTS drop, Nov 27 2026); '
                    'no earlier DA_FMR_DATA workbook carries hyperlinks',
        'workbook_file_links': len(wb_rows),
        'workbook_distinct_ids': len(wb_ids),
        'drop_files': len(man_files),
        'shared_ids': len(shared),
        'workbook_only': {
            'ids': len(wb_only_ids),
            'rows': len(wb_only_rows),
            'same_report_new_drive_id': len(reuploaded),
            'matches_untracked_local_mirror_file': len(mirror_extra_match),
            'genuinely_new': len(new_report),
            'by_tag': dict(Counter(r.get('tag') or '(none)' for r in wb_only_rows)),
            'by_region': dict(Counter(region_of(r) for r in wb_only_rows)),
        },
        'drop_only': {
            'files': len(man_only_files),
            'workbook_row_needs_link_gap_fill': len(gap_fillers),
            'workbook_row_links_other_id_same_title': len(duplicates),
            'no_workbook_row_at_all': len(unreferenced),
            'by_region': dict(Counter(f['path'].split('/')[0] for f in man_only_files)),
        },
        'workbook_ids_in_fmr_docs': len(wb_ids & fd_ids),
        'local_mirror': {
            'files': len(local_paths),
            'not_in_manifest': len(local_extra),
        },
        'workbook_folder_links': sum(1 for r in records if r['link_kind'] == 'folder'),
        'workbook_claims_without_link': sum(1 for r in records if r['link_kind'] == 'missing'),
        'workbook_ids_reused_across_rows': bundle['summary']['file_ids_used_by_multiple_rows'],
    }

    def enrich(r):
        out = {k: v for k, v in r.items() if not k.startswith('_')}
        out['classification'] = ('same_report_new_drive_id' if '_twin_id' in r
                                 else 'matches_untracked_local_mirror_file' if '_twin_path' in r
                                 else 'genuinely_new')
        out['matched_drop_path'] = r.get('_twin_path')
        out['matched_drive_id'] = r.get('_twin_id')
        return out

    diff = {
        'schema_version': 1,
        'summary': summary,
        'workbook_only_rows': [enrich(r) for r in wb_only_rows],
        'drop_only_files': [
            {
                'drive_id': f['drive_id'],
                'path': f['path'],
                'bytes': f.get('bytes'),
                'last_modified': f.get('last_modified'),
                'classification': ('workbook_row_needs_link' if f in gap_fillers
                                   else 'same_title_other_link' if f in duplicates
                                   else 'no_workbook_row'),
            }
            for f in man_only_files
        ],
        'local_mirror_not_in_manifest': local_extra,
        'note': 'Drive IDs are the join key; cleaned-title joins (export_frm_docs '
                'normalization) catch re-uploads under new IDs. Classification is '
                'evidence-graded, not certified identity.',
    }
    OUT_JSON.write_text(json.dumps(diff, ensure_ascii=False, indent=1))

    with OUT_CSV.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['side', 'classification', 'row', 'code', 'region_code', 'tag',
                         'drive_id', 'matched_drop_path', 'matched_drive_id',
                         'title_or_path', 'url'])
        for r, c in zip(wb_only_rows, diff['workbook_only_rows']):
            writer.writerow(['workbook_only', c['classification'],
                             r['row'], r.get('code') or '', r.get('region_code') or '',
                             r.get('tag') or '', r['drive_id'],
                             c['matched_drop_path'] or '', c['matched_drive_id'] or '',
                             r.get('title', ''), r['url']])
        for f, c in zip(man_only_files, diff['drop_only_files']):
            writer.writerow(['drop_only', c['classification'], '', '', f['path'].split('/')[0],
                             '', f['drive_id'], '', '', f['path'], ''])

    s = summary
    print(f"Comparison -> {OUT_JSON.name}, {OUT_CSV.name}")
    print(f"  workbook file links: {s['workbook_file_links']} rows / {s['workbook_distinct_ids']} ids")
    print(f"  drop manifest files: {s['drop_files']}")
    print(f"  shared drive ids:    {s['shared_ids']} ({s['shared_ids'] / s['workbook_distinct_ids']:.0%} of workbook ids)")
    w = s['workbook_only']
    print(f"  workbook-only: {w['ids']} ids ({w['rows']} rows): "
          f"{w['same_report_new_drive_id']} same-report-new-id, "
          f"{w['matches_untracked_local_mirror_file']} match untracked local files, "
          f"{w['genuinely_new']} genuinely new")
    print(f"    by region: {w['by_region']}")
    d = s['drop_only']
    print(f"  drop-only: {d['files']} files: {d['workbook_row_needs_link_gap_fill']} could fill missing links, "
          f"{d['workbook_row_links_other_id_same_title']} same-title-as-linked, "
          f"{d['no_workbook_row_at_all']} projects not in sheet")
    print(f"    by region: {d['by_region']}")
    print(f"  local mirror: {s['local_mirror']['files']} files, "
          f"{s['local_mirror']['not_in_manifest']} not in manifest")
    return 0


if __name__ == '__main__':
    sys.exit(main())
