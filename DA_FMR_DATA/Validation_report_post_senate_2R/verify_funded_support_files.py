#!/usr/bin/env python3
"""Verify that every funded Senate FMR entry has a supporting validation file.

Filename-only verification, designed for constrained connectivity: the Drive
download endpoint is probed with `Range: bytes=0-0` (headers only, 1-byte
body), so each check costs one small request and returns the real filename
via Content-Disposition plus size and last-modified. No file content is ever
downloaded.

Inputs (already on disk, no network):
  funded_val_report_matches.json - the 786 funded entries with their
  workbook hyperlinks, drive ids, and drop/coverage status.

Probing policy (data-frugal):
  * drop_status == manifest_id  -> NOT probed; the file is already in the
    retained drop and local mirror. Counts as supported.
  * file link not in drop       -> probed once per distinct drive id
    (headers only): filename, bytes, last-modified, and a title-match
    verdict against the workbook entry's project title.
  * folder link                 -> the folder is listed (one embedded-folders
    view request); child filenames are recorded, no child probing.
  * claim / no link             -> fallback title match against the drop
    manifest, the local mirror, and every probed filename.

Usage (repository root):
  python3 DA_FMR_DATA/Validation_report_post_senate_2R/verify_funded_support_files.py

Outputs (next to the script):
  new_support_files.json/.csv   - manifest of files added since the drop
  funded_support_coverage.json/.csv - per-entry verification verdict
"""
from __future__ import annotations

import csv
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO / 'scripts'))
sys.path.insert(0, str(REPO / 'data_formalization' / 'scripts'))
from drive_drop_tools import DriveDropClient  # noqa: E402
from export_fmr_docs import clean_title_source, norm_title, tokens  # noqa: E402

FUNDED = HERE / 'funded_val_report_matches.json'
MANIFEST = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
MIRROR = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'REVISED NEP 2027 - VALIDATION REPORTS'
OUT_NEW_JSON = HERE / 'new_support_files.json'
OUT_NEW_CSV = HERE / 'new_support_files.csv'
OUT_COV_JSON = HERE / 'funded_support_coverage.json'
OUT_COV_CSV = HERE / 'funded_support_coverage.csv'

WORKERS = 6
FOLDER_ID_RE = re.compile(r'/folders/([A-Za-z0-9_-]+)')
CD_FILENAME_RE = re.compile(r'filename\*?=(?:UTF-8\'\')?"?([^";]+)"?', re.I)


def title_key(text: str) -> str:
    stem = re.sub(r'\.pdf$', '', (text or ''), flags=re.I)
    # some drop filenames lack the dot: 'Isabelapdf', 'FMRpdf'
    stem = re.sub(r'pdf$', '', stem, flags=re.I)
    return re.sub(r'[^a-z0-9]+', '', norm_title(clean_title_source(stem)))


def title_tokens(text: str) -> set[str]:
    """Locality tokens (work-type modifiers dropped) for Jaccard scoring."""
    return set(tokens(text or ''))


MOJIBAKE_PAIRS = {
    'Ã±': 'ñ', 'Ã‘': 'Ñ', 'Ã¡': 'á', 'Ã©': 'é', 'Ã­': 'í', 'Ã³': 'ó', 'Ãº': 'ú',
}


def repair_mojibake(text: str) -> str:
    """Fix UTF-8-read-as-Latin1 names that Drive serves in Content-Disposition."""
    for bad, good in MOJIBAKE_PAIRS.items():
        text = text.replace(bad, good)
    return text.replace('Ã', '')


EXT_RE = re.compile(r'\.(?:pdf|jpe?g|png)$', re.I)


def name_tokens(name: str) -> set[str]:
    """Filename tokens: extension and drop metadata stripped, mojibake repaired."""
    stem = EXT_RE.sub('', (name or '').strip())
    stem = re.sub(r'pdf$', '', stem, flags=re.I)  # 'Isabelapdf' (missing dot)
    return set(tokens(clean_title_source(repair_mojibake(stem))))


def similarity(title: str, name: str) -> float:
    a, b = title_tokens(title), name_tokens(name)
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def contained_in(title: str, name: str) -> bool:
    """True when every filename token appears in the entry title (abbreviated name)."""
    a, b = title_tokens(title), name_tokens(name)
    return bool(a) and bool(b) and b <= a


def probe_filename(client: DriveDropClient, drive_id: str) -> dict:
    """One header-only request: filename, bytes, last-modified (no body)."""
    try:
        response = client._get(
            'https://drive.usercontent.google.com/download',
            params={'id': drive_id, 'export': 'download', 'confirm': 't'},
            stream=True, headers={'Range': 'bytes=0-0'},
        )
        try:
            disposition = response.headers.get('Content-Disposition') or ''
            match = CD_FILENAME_RE.search(disposition)
            filename = match.group(1).strip().strip('"') if match else None
            content_range = response.headers.get('Content-Range') or ''
            size = int(content_range.rsplit('/', 1)[-1]) if content_range else \
                int(response.headers.get('Content-Length') or 0)
            return {
                'drive_id': drive_id,
                'filename': filename,
                'bytes': size,
                'last_modified': response.headers.get('Last-Modified'),
                'status': 'ok' if filename else 'no_filename',
            }
        finally:
            response.close()
    except Exception as error:  # network failure / dead link
        return {'drive_id': drive_id, 'filename': None, 'bytes': None,
                'last_modified': None, 'status': f'error: {error}'}


def list_folder(client: DriveDropClient, folder_id: str) -> dict:
    """One embedded-folder-view request; child names, no child probes."""
    try:
        name, children = client.list_folder(folder_id)
        return {
            'folder_id': folder_id, 'folder_name': name,
            'children': [{'name': c['name'], 'kind': c['kind'],
                          'drive_id': c['drive_id']} for c in children],
            'status': 'ok',
        }
    except Exception as error:
        return {'folder_id': folder_id, 'folder_name': None, 'children': [],
                'status': f'error: {error}'}


def main() -> int:
    if not FUNDED.is_file():
        print(f'Missing input: {FUNDED}', file=sys.stderr)
        print('Run match_funded_val_reports.py first.', file=sys.stderr)
        return 2
    bundle = json.loads(FUNDED.read_text())
    records = bundle['records']

    manifest_names: dict[str, str] = {}
    if MANIFEST.is_file():
        manifest_names = {f['drive_id']: Path(f['path']).name
                          for f in json.loads(MANIFEST.read_text())['files']}
    local_names = [p.name for p in MIRROR.rglob('*.pdf')] if MIRROR.is_dir() else []
    local_keys = {title_key(n) for n in local_names}

    # --- decide what to probe (distinct ids only, skip manifest hits) ---
    to_probe: dict[str, list[int]] = {}   # drive_id -> rows
    folders_to_list: dict[str, list[int]] = {}
    for rec in records:
        if rec.get('link_kind') == 'folder' and rec.get('drive_id'):
            folders_to_list.setdefault(rec['drive_id'], []).append(rec['row'])
        elif rec.get('drive_id') and rec['drive_id'] not in manifest_names:
            to_probe.setdefault(rec['drive_id'], []).append(rec['row'])
    print(f'Funded entries: {len(records)} | ids to probe: {len(to_probe)} | '
          f'folders to list: {len(folders_to_list)} | already in drop: '
          f'{len(records) - sum(len(v) for v in to_probe.values()) - sum(len(v) for v in folders_to_list.values())}',
          file=sys.stderr)

    # --- probe (headers only), with a reusable cache ---
    probes: dict[str, dict] = {}
    cache: dict[str, dict] = {}
    if OUT_NEW_JSON.is_file():
        try:
            cached = json.loads(OUT_NEW_JSON.read_text())
            cache = {f['drive_id']: f for f in cached.get('files', [])}
        except (json.JSONDecodeError, KeyError):
            pass
    to_fetch = {did: rows for did, rows in to_probe.items() if did not in cache}
    for did, f in cache.items():
        if did in to_probe:
            probes[did] = {'drive_id': did, 'filename': f.get('filename'),
                           'bytes': f.get('bytes'), 'last_modified': f.get('last_modified'),
                           'status': 'ok' if f.get('filename') else 'no_filename'}
    if to_fetch:
        print(f'Probing {len(to_fetch)} new ids (cache: {len(cache)})…', file=sys.stderr)
        from threading import local
        tls = local()

        def work(drive_id):
            client = getattr(tls, 'client', None)
            if client is None:
                client = tls.client = DriveDropClient(timeout=30)
            return probe_filename(client, drive_id)

        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            for i, result in enumerate(pool.map(work, to_fetch), 1):
                probes[result['drive_id']] = result
                if i % 25 == 0:
                    print(f'  … probed {i}/{len(to_fetch)}', file=sys.stderr)

    folder_lists: dict[str, dict] = {}
    folder_cache: dict[str, dict] = {}
    if OUT_NEW_JSON.is_file():
        try:
            cached = json.loads(OUT_NEW_JSON.read_text())
            folder_cache = {f['folder_id']: f for f in cached.get('folders', [])}
        except (json.JSONDecodeError, KeyError):
            pass
    for i, (folder_id, _) in enumerate(folders_to_list.items(), 1):
        if folder_id in folder_cache:
            entry = folder_cache[folder_id]
            children = [{'name': n, 'kind': 'file'} for n in entry.get('file_children', [])]
            folder_lists[folder_id] = {'folder_id': folder_id,
                                       'folder_name': entry.get('folder_name'),
                                       'children': children, 'status': 'ok'}
            continue
        folder_lists[folder_id] = list_folder(DriveDropClient(timeout=30), folder_id)
        children = folder_lists[folder_id]['children']
        print(f'  folder {i}/{len(folders_to_list)}: {folder_lists[folder_id]["folder_name"]} '
              f'({len(children)} children)', file=sys.stderr)

    # --- per-entry verdict ---
    probe_keys = {title_key(p['filename']) for p in probes.values() if p.get('filename')}
    folder_children_keys = {
        title_key(c['name'])
        for listing in folder_lists.values()
        for c in listing['children'] if c['kind'] == 'file'
    }

    def classify(rec):
        kind = rec.get('link_kind')
        did = rec.get('drive_id')
        key = title_key(rec.get('title', '')) if rec.get('title') else ''
        if rec.get('drop_status') == 'manifest_id':
            return 'in_drop', 'workbook link joins the retained drop'
        if kind == 'file':
            probe = probes.get(did)
            if probe is None:
                return 'in_drop', 'already archived'  # manifest-matched, no probe
            if probe['status'] != 'ok':
                return 'probe_failed', probe['status']
            filename = probe['filename']
            exact = bool(key and key == title_key(filename))
            score = similarity(rec.get('title', ''), filename)
            if exact or score >= 0.55 or contained_in(rec.get('title', ''), filename):
                verdict = 'new_file_name_match' if exact else 'new_file_name_variant'
                return verdict, filename
            # Wrong/weak workbook filename, but fmr-docs already attributed the
            # correct drop report to this funded row — treat as supported.
            cov = rec.get('coverage') or {}
            if cov.get('supported') and cov.get('best_report_id'):
                twin = cov.get('best_report_id')
                return (
                    'wrong_link_drop_twin',
                    f'{filename} (similarity {score:.2f}); drop twin {twin}',
                )
            return 'new_file_name_mismatch', f'{filename} (similarity {score:.2f})'
        if kind == 'folder':
            listing = folder_lists.get(did, {})
            files = [c for c in listing.get('children', []) if c['kind'] == 'file']
            child_keys = {title_key(c['name']) for c in files}
            child_matches = [c['name'] for c in files
                             if key and (key in child_keys
                                         or similarity(rec.get('title', ''), c['name']) >= 0.55
                                         or contained_in(rec.get('title', ''), c['name']))]
            if listing.get('status') != 'ok':
                return 'probe_failed', listing['status']
            if child_matches:
                return 'folder_contains_match', child_matches[0]
            if files:
                best = max((similarity(rec.get('title', ''), c['name']) for c in files),
                           default=0.0)
                return 'folder_no_matching_file', f"{listing.get('folder_name')} ({len(files)} files, best similarity {best:.2f})"
            return 'folder_empty', f"{listing.get('folder_name')} (no files)"
        # claim or nothing: fallback title search
        if key and (key in local_keys or key in probe_keys or key in folder_children_keys):
            return 'fallback_title_match', 'matched by title, no workbook link'
        return 'no_supporting_file', 'no link, no title match anywhere'

    out_records = []
    for rec in records:
        verdict, detail = classify(rec)
        entry = {
            'row': rec['row'],
            'code': rec.get('code'),
            'region_code': rec.get('region_code'),
            'tag': rec.get('tag'),
            'amount_m': rec.get('amount_m'),
            'title': rec.get('title'),
            'drive_id': rec.get('drive_id'),
            'link_kind': rec.get('link_kind', ''),
            'url': rec.get('url'),
            'verdict': verdict,
            'detail': detail,
        }
        out_records.append(entry)

    supported = {
        'in_drop', 'new_file_name_match', 'new_file_name_variant',
        'folder_contains_match', 'fallback_title_match',
        'wrong_link_drop_twin',
    }
    verdicts: dict[str, int] = {}
    for e in out_records:
        verdicts[e['verdict']] = verdicts.get(e['verdict'], 0) + 1

    # --- manifest of NEW files (added since the drop manifest) ---
    new_files = []
    for drive_id, rows in to_probe.items():
        probe = probes.get(drive_id, {})
        if not probe.get('filename'):
            continue
        refs = [r for r in records if r.get('drive_id') == drive_id]
        new_files.append({
            'drive_id': drive_id,
            'filename': probe['filename'],
            'bytes': probe.get('bytes'),
            'last_modified': probe.get('last_modified'),
            'region_code': refs[0].get('region_code') if refs else None,
            'referencing_rows': rows,
            'referencing_codes': [r.get('code') for r in refs],
            'title_match': any(
                r.get('title') and title_key(r['title']) == title_key(probe['filename'])
                for r in refs),
            'title_similarity': round(max(
                (similarity(r.get('title', ''), probe['filename']) for r in refs),
                default=0.0), 2),
            'url': refs[0].get('url') if refs else None,
        })
    new_files.sort(key=lambda f: (f.get('region_code') or '', f['filename']))

    folder_summary = [
        {k: v for k, v in listing.items() if k != 'children'} | {
            'file_children': [c['name'] for c in listing['children'] if c['kind'] == 'file'],
            'referencing_rows': folders_to_list[fid],
        }
        for fid, listing in folder_lists.items()
    ]

    cov = {
        'schema_version': 1,
        'source': 'probe of workbook validation-report links (headers only, '
                  'Range: bytes=0-0; no file content downloaded)',
        'summary': {
            'funded_entries': len(out_records),
            'supported': sum(1 for e in out_records if e['verdict'] in supported),
            'missing': [e for e in out_records if e['verdict'] not in supported],
            'verdicts': verdicts,
            'new_files_found': len(new_files),
            'new_files_with_title_match': sum(1 for f in new_files if f['title_match']),
            'probed_ids': len(probes),
            'listed_folders': len(folder_lists),
        },
        'entries': out_records,
    }
    OUT_COV_JSON.write_text(json.dumps(cov, ensure_ascii=False, indent=1))
    with OUT_COV_CSV.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['row', 'code', 'region_code', 'tag', 'amount_m', 'link_kind',
                         'verdict', 'detail', 'drive_id', 'title', 'url'])
        for e in out_records:
            writer.writerow([e['row'], e['code'] or '', e['region_code'] or '',
                             e['tag'] or '', e['amount_m'], e['link_kind'],
                             e['verdict'], e['detail'], e['drive_id'] or '',
                             e['title'], e['url'] or ''])

    OUT_NEW_JSON.write_text(json.dumps({
        'schema_version': 1,
        'note': 'Drive files referenced by funded Senate entries that are NOT in the '
                'retained drop manifest. Filenames, sizes, and dates come from '
                'header-only probes (no content downloaded). These are candidates '
                'for archiving into the mirror later.',
        'files': new_files,
        'folders': folder_summary,
    }, ensure_ascii=False, indent=1))
    with OUT_NEW_CSV.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.writer(handle)
        writer.writerow(['drive_id', 'filename', 'region_code', 'bytes', 'last_modified',
                         'title_match', 'referencing_codes', 'url'])
        for f in new_files:
            writer.writerow([f['drive_id'], f['filename'], f['region_code'] or '',
                             f['bytes'], f['last_modified'], f['title_match'],
                             ';'.join(c or '?' for c in f['referencing_codes']), f['url']])

    s = cov['summary']
    print(f'Coverage: {s["supported"]}/{s["funded_entries"]} funded entries have a '
          f'supporting file ({s["supported"] / s["funded_entries"]:.1%})')
    print(f'  verdicts: {verdicts}')
    print(f'New files since drop manifest: {s["new_files_found"]} '
          f'({s["new_files_with_title_match"]} filename matches its entry title)')
    missing = s['missing']
    if missing:
        print(f'  MISSING ({len(missing)}):')
        for e in missing:
            print(f'    r{e["row"]} {e["code"] or "(no code)"} {e["region_code"]} '
                  f'{e["amount_m"]}M {e["verdict"]} :: {e["title"][:60]}')
    print(f'Outputs -> {OUT_NEW_JSON.name}, {OUT_NEW_CSV.name}, '
          f'{OUT_COV_JSON.name}, {OUT_COV_CSV.name}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
