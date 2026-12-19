#!/usr/bin/env python3
"""Gap-fill geoagri_full_snapshot.jsonl after a harvest with shrunk pages.

When harvest_geoagri_full.py shrinks a failed 50-record page N to a smaller
page_size, the retry fetches a DIFFERENT offset window (page N at size 25
covers records (N-1)*25+1..N*25, not the original (N-1)*50+1..N*50), so the
original 50-record window goes missing. This script re-fetches exactly those
windows: for every failed page N logged during the harvest, it pulls the
covering size-10 pages ((N-1)*5+1 .. N*5), deduping against the snapshot.

Usage: python3 fill_geoagri_gaps.py [harvest_log]
       (default log: /tmp/geoagri_full_run.log)
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

BASE = Path(__file__).resolve().parent
SNAPSHOT = BASE / 'geoagri_full_snapshot.jsonl'
API = 'https://geoagri.bafe.gov.ph/api/fmr-proposals/'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
SLEEP = 1.05


def curl_json(url, timeout):
    try:
        out = subprocess.check_output(
            ['curl', '-sS', '-H', 'Accept: application/json',
             '-H', f'User-Agent: {UA}', '--max-time', str(timeout), url],
            text=True)
        return json.loads(out)
    except (subprocess.CalledProcessError, json.JSONDecodeError, subprocess.TimeoutExpired):
        return None


def main():
    log = Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/geoagri_full_run.log')
    text = log.read_text()
    failed = sorted({int(m) for m in re.findall(r'page (\d+) failed at size', text)})
    if not failed:
        print('no failed pages found in log — nothing to fill')
        return
    print(f'{len(failed)} failed 50-pages: {failed}')

    ids = set()
    with SNAPSHOT.open() as fh:
        for line in fh:
            try:
                ids.add(json.loads(line)['id'])
            except json.JSONDecodeError:
                pass
    print(f'snapshot has {len(ids)} unique records')

    # Current API count (live probe).
    probe = curl_json(f'{API}?page=1&page_size=1', 60)
    total = probe['count'] if probe else None
    print('API count now:', total)

    fout = SNAPSHOT.open('a')
    added, failed_windows = 0, []
    for N in failed:
        # size-10 pages covering records (N-1)*50+1 .. N*50
        for p in range((N - 1) * 5 + 1, N * 5 + 1):
            res = None
            for size, pages in ((10, [p]), (5, [2 * p - 1, 2 * p]),
                                (1, [(p - 1) * 10 + k for k in range(1, 11)])):
                ok = True
                for q in pages:
                    res = curl_json(f'{API}?page={q}&page_size={size}', 300)
                    time.sleep(SLEEP)
                    if res is None or 'data' not in res:
                        print(f'  !! 50-page {N}: size {size} page {q} failed', flush=True)
                        ok = False
                        break
                if ok:
                    for rec in res['data']:
                        if rec['id'] not in ids:
                            ids.add(rec['id'])
                            fout.write(json.dumps(rec, ensure_ascii=False,
                                                  separators=(',', ':')) + '\n')
                            added += 1
                    break
            else:
                failed_windows.append(N)
        print(f'  50-page {N}: cumulative +{added}', flush=True)
    fout.close()

    print(f'gap-fill added {added} records; snapshot now {len(ids)} unique')
    if total and len(ids) < total:
        print(f'still {total - len(ids)} short of API count {total} '
              '(new records may have appeared during harvest)')
    if failed_windows:
        print('unrecovered windows:', failed_windows)


if __name__ == '__main__':
    main()
