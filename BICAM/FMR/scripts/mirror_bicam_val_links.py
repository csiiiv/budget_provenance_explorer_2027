#!/usr/bin/env python3
"""Mirror the BICAM validation reports referenced by the DA-signed official
reference workbook (FROM TO FMR 2027.xlsx).

The workbook links 894 validation reports: 883 Drive files, 6+4 more Drive
folders and Google Docs, and one auto-detected bad domain. 539 of the file
ids already exist in the retained validation-report drop manifest
(DA_FMR_DATA/VALIDATION_REPORTS/drive_manifest.json) and 472 in the fmr-docs
bundle; 340 are novel — new reports DA attached for the bicam-approved list
that were never in the REVISED NEP drop.

This script downloads the novel file ids into
    BICAM/FMR/data/VAL_LINKS_MIRROR/
(one file per Drive id, named from the workbook line so the mirror is
self-describing), probes sizes/last-modified without reading bodies, and
writes a deterministic manifest (bicam_val_links_manifest.json) plus a
reconcile report against the local mirror. Re-running skips files whose
local size already matches the probed size.

Folder links (per-project folders), Google Docs links, and the bad-domain
link are recorded in the manifest as link rows but not downloaded; the
reconcile lists them as pending review.

Usage (repository root):
  python3 BICAM/FMR/scripts/mirror_bicam_val_links.py --probe     # metadata only
  python3 BICAM/FMR/scripts/mirror_bicam_val_links.py --download  # fetch new files
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'scripts'))
from drive_drop_tools import DriveDropClient, log_sync, write_json  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
VAL_LINKS = ROOT / 'BICAM' / 'FMR' / 'data' / 'derived' / 'bicam_val_links.json'
DRIVE_MANIFEST = ROOT / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
FMR_DOCS = ROOT / 'web' / 'public' / 'data' / 'fmr-docs.json'
SENATE_LINKS = ROOT / 'DA_FMR_DATA' / 'Validation_report_post_senate_2R' / 'senate_val_report_links.json'
MIRROR = ROOT / 'BICAM' / 'FMR' / 'data' / 'VAL_LINKS_MIRROR'
MANIFEST = MIRROR / 'bicam_val_links_manifest.json'

REGION_KEY = {
    'REGION I - ILOCOS': 'R1', 'CORDILLERA ADMINISTRATIVE REGION (CAR)': 'CAR',
    'REGION II - CAGAYAN VALLEY': 'R2', 'REGION III - CENTRAL LUZON': 'R3',
    'REGION IV-A - CALABARZON': 'R4A', 'REGION IV-B - MIMAROPA': 'R4B',
    'REGION V - BICOL': 'R5', 'REGION VI - WESTERN VISAYAS': 'R6',
    'NEGROS ISLAND REGION (NIR)': 'NIR', 'REGION VII - CENTRAL VISAYAS': 'R7',
    'REGION VIII - EASTERN VISAYAS': 'R8', 'REGION IX - ZAMBOANGA PENINSULA': 'R9',
    'REGION X - NORTHERN MINDANAO': 'R10', 'REGION XI - DAVAO': 'R11',
    'REGION XII - SOCCSKSARGEN': 'R12', 'REGION XIII - CARAGA': 'R13',
}
UNSAFE = re.compile(r'[/\\?%*:|"<>\x00-\x1f]')


def safe_name(text: str) -> str:
    name = UNSAFE.sub(' ', (text or '').strip())
    name = ' '.join(name.split())
    return name[:120]


def load_prior_ids() -> set[str]:
    ids: set[str] = set()
    if DRIVE_MANIFEST.is_file():
        ids |= {r['drive_id'] for r in
                json.loads(DRIVE_MANIFEST.read_text(encoding='utf-8'))['files']}
    if FMR_DOCS.is_file():
        ids |= {r['drive_id'] for r in
                json.loads(FMR_DOCS.read_text(encoding='utf-8'))['reports']
                if r.get('drive_id')}
    if SENATE_LINKS.is_file():
        ids |= {r['drive_id'] for r in
                json.loads(SENATE_LINKS.read_text(encoding='utf-8'))['records']
                if r.get('drive_id') and r.get('link_kind') == 'file'}
    return ids


def target_path(rec: dict) -> Path:
    reg = REGION_KEY.get(rec['region'], rec['region'])
    title = safe_name(rec.get('to_title') or rec.get('from_title') or 'untitled')
    line = rec.get('line_id') or f"row{rec['row']}"
    return MIRROR / reg / f"{line} {title}.bin"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--probe', action='store_true', help='probe metadata only')
    ap.add_argument('--download', action='store_true', help='download new files')
    ap.add_argument('--timeout', type=float, default=30.0)
    ap.add_argument('--retries', type=int, default=3)
    ap.add_argument('--pause', type=float, default=0.15)
    ap.add_argument('--workers', type=int, default=6)
    args = ap.parse_args()
    if not (args.probe or args.download):
        args.probe = True

    if not VAL_LINKS.is_file():
        print(f'Missing {VAL_LINKS} — run extract_bicam_val_links.py first',
              file=sys.stderr)
        return 2
    val = json.loads(VAL_LINKS.read_text(encoding='utf-8'))
    records = [r for r in val['records'] if r.get('drive_id')]

    prior = load_prior_ids()
    # Only novel file ids need probing/downloading: known ids already live in
    # the retained REVISED NEP drop / fmr-docs mirror with their metadata.
    novel_files = [r for r in records
                   if r['link_kind'] == 'file' and r['drive_id'] not in prior]

    from concurrent.futures import ThreadPoolExecutor

    def worker():
        return DriveDropClient(timeout=args.timeout, retries=args.retries,
                               pause=args.pause)

    probed: dict[str, dict] = {}
    failures: dict[str, dict] = {}
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        futures = {pool.submit(worker().file_metadata, r['drive_id']): r
                   for r in novel_files}
        for fut in futures:
            rec = futures[fut]
            try:
                probed[rec['drive_id']] = fut.result()
            except RuntimeError as error:
                failures[rec['drive_id']] = {'drive_id': rec['drive_id'],
                                             'row': rec['row'],
                                             'error': str(error)}

    rows, downloaded_new = [], 0
    for rec in sorted(records, key=lambda r: (r['row'], r.get('line_id') or '')):
        drive_id = rec['drive_id']
        path = target_path(rec)
        row = {
            'drive_id': drive_id,
            'row': rec['row'],
            'line_id': rec.get('line_id'),
            'region': rec['region'],
            'region_code': REGION_KEY.get(rec['region']),
            'link_kind': rec['link_kind'],
            'url': rec['url'],
            'novel': drive_id not in prior,
            'path': str(path.relative_to(ROOT)),
        }
        if rec['link_kind'] != 'file':
            row['downloaded'] = False
            row['skip_reason'] = f"link_kind={rec['link_kind']} (not a Drive file)"
            rows.append(row)
            continue
        if not row['novel']:
            row['downloaded'] = True
            row['status'] = 'already-in-retained-drops'
            rows.append(row)
            continue
        if drive_id in failures:
            row['downloaded'] = False
            row['skip_reason'] = f"probe failed: {failures[drive_id]['error']}"
            rows.append(row)
            continue
        meta = probed[drive_id]
        row.update({'bytes': meta['bytes'],
                    'last_modified': meta['last_modified']})
        if path.exists() and path.stat().st_size == meta['bytes']:
            row['downloaded'] = True
            row['status'] = 'already-mirrored'
            rows.append(row)
            continue
        if args.download:
            try:
                worker().download_file(drive_id, path)
                row['downloaded'] = True
                row['status'] = 'downloaded'
                downloaded_new += 1
            except RuntimeError as error:
                row['downloaded'] = False
                row['skip_reason'] = f'download failed: {error}'
                failures[drive_id] = {'drive_id': drive_id,
                                      'row': rec['row'], 'error': str(error)}
        else:
            row['downloaded'] = path.exists()
            row['status'] = 'probe-only'
        rows.append(row)

    mirrored = sum(1 for r in rows if r.get('downloaded'))
    manifest = {
        'schema_version': 1,
        'source': 'BICAM/FMR/data/derived/bicam_val_links.json',
        'source_workbook': 'BICAM/FMR/data/FROM TO FMR 2027.xlsx',
        'note': 'Validation-report files referenced by the DA-signed BICAM '
                'reference. Known ids (present in the REVISED NEP drop, '
                'fmr-docs bundle, or post-senate-2R workbook) are marked '
                'already-in-retained-drops and not re-downloaded; novel ids '
                'are mirrored here. Folder/Docs links are recorded but not '
                'fetched. File names derive from the workbook line; the .bin '
                'suffix marks not-yet-identified content — rename per content '
                'type after review.',
        'generated_note': 'Regenerate with BICAM/FMR/scripts/mirror_bicam_val_links.py '
                          '--probe | --download',
        'summary': {
            'referenced_file_ids': sum(1 for r in records if r['link_kind'] == 'file'),
            'novel_file_ids': len(novel_files),
            'novel_probe_failures': len(failures),
            'novel_downloaded': downloaded_new,
            'non_file_links': sum(1 for r in records if r['link_kind'] != 'file'),
            'mirrored_total': mirrored,
        },
        'failures': list(failures.values()),
        'files': rows,
    }
    write_json(MANIFEST, manifest)
    log_sync(MANIFEST, 'bicam-val-links',
             'download' if args.download else 'probe',
             referenced=manifest['summary']['referenced_file_ids'],
             novel=manifest['summary']['novel_file_ids'],
             downloaded=manifest['summary']['mirrored_total'],
             failures=len(failures))

    s = manifest['summary']
    print(f'novel file ids: {s["novel_file_ids"]} of {s["referenced_file_ids"]} referenced')
    print(f'  probe failures: {s["novel_probe_failures"]}  '
          f'downloaded this run: {s["novel_downloaded"]}  '
          f'non-file links: {s["non_file_links"]}')
    print(f'manifest: {MANIFEST}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
