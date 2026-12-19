#!/usr/bin/env python3
"""Harvest the COMPLETE GEOAGRI FMR proposals dataset from the public API.

Unlike build_geoagri_enrichment.py (which queries only budget-locality pairs),
this pulls every record via the unfiltered, ID-ordered list endpoint:

  GET https://geoagri.bafe.gov.ph/api/fmr-proposals/?page=N&page_size=50

The 60/60s rate limit and geometry-heavy records (some carry multi-MB
MultiLineStrings) are handled by:
  - 1.05s sleep between HTTP requests
  - page-size fallback 50 -> 25 -> 10 -> 5 -> 2 -> 1 on timeout, so a
    monster record is eventually fetched alone with a long timeout

Artifacts (all under DA_FMR_DATA/Geoagri_API/):
  geoagri_full_snapshot.jsonl  raw records, one JSON per line (gitignored —
                               full geometry can exceed the repo's 20M policy;
                               regenerate with this script)
  geoagri_full_state.json      resume cursor: completed pages + skipped ids

After the harvest, run export_geoagri_masterlist.py to rebuild the committed
static snapshot (it prefers the full snapshot over the pair cache).
"""
import json
import subprocess
import sys
import time
from pathlib import Path

BASE = Path(__file__).resolve().parent
API = 'https://geoagri.bafe.gov.ph/api/fmr-proposals/'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
SNAPSHOT = BASE / 'geoagri_full_snapshot.jsonl'
STATE = BASE / 'geoagri_full_state.json'
PAGE_SIZE = 50
SLEEP = 1.05  # list endpoint: 60 requests / 60 s


def curl_json(url, timeout):
    try:
        out = subprocess.check_output(
            ['curl', '-sS', '-H', 'Accept: application/json',
             '-H', f'User-Agent: {UA}', '--max-time', str(timeout), url],
            text=True)
        return json.loads(out)
    except (subprocess.CalledProcessError, json.JSONDecodeError, subprocess.TimeoutExpired):
        return None


def load_state():
    if STATE.exists():
        return json.loads(STATE.read_text())
    return {'done_pages': [], 'skipped_ids': [], 'count': None}


def save_state(state):
    STATE.write_text(json.dumps(state))


def fetch_page(page, size):
    """Fetch one page; None means the request failed at this size."""
    return curl_json(f'{API}?page={page}&page_size={size}', timeout=90 if size > 1 else 300)


def harvest():
    state = load_state()
    done = set(state['done_pages'])
    # First (or resumed) call discovers the total.
    probe = fetch_page(1, PAGE_SIZE)
    if probe is None:
        sys.exit('FATAL: API unreachable on page 1 — try again later')
    count = probe['count']
    total_pages = probe['total_pages']
    state['count'] = count
    print(f'API reports {count} records across {total_pages} pages '
          f'(page_size={PAGE_SIZE}); {len(done)} pages already done')

    ids_seen = set()
    if SNAPSHOT.exists():
        with SNAPSHOT.open() as fh:
            for line in fh:
                try:
                    ids_seen.add(json.loads(line)['id'])
                except json.JSONDecodeError:
                    pass  # partial line from an interrupted append
    print(f'resuming with {len(ids_seen)} records already in snapshot')

    fout = SNAPSHOT.open('a')
    page = 1
    n_req = 0
    t_start = time.time()
    try:
        while page <= total_pages:
            if page in done:
                page += 1
                continue
            size = PAGE_SIZE
            res = None
            while size >= 1:
                res = fetch_page(page, size)
                n_req += 1
                time.sleep(SLEEP)
                if res is not None and 'data' in res:
                    break
                print(f'  page {page} failed at size {size}; shrinking', flush=True)
                size = size // 2 if size > 1 else 0
            if res is None or 'data' not in res:
                print(f'  !! page {page} failed even at size 1 — skipping '
                      f'(retry by rerunning; resume keeps other pages)', flush=True)
                state['skipped_ids'].append(page)
                page += 1
                continue
            for rec in res['data']:
                if rec['id'] in ids_seen:
                    continue  # overlap from shrunken page fetches / restarts
                fout.write(json.dumps(rec, ensure_ascii=False,
                                      separators=(',', ':')) + '\n')
                ids_seen.add(rec['id'])
            fout.flush()
            done.add(page)
            state['done_pages'] = sorted(done)
            save_state(state)
            if page % 10 == 0 or page == total_pages:
                rate = n_req / (time.time() - t_start)
                eta_min = (total_pages - page) / max(rate, 0.01) / 60
                print(f'[{page}/{total_pages}] {len(ids_seen)} records '
                      f'({rate:.1f} req/s, eta {eta_min:.0f} min)', flush=True)
            page += 1
    finally:
        fout.close()
        save_state(state)

    print(f'done: {len(ids_seen)} unique records of {count} '
          f'({count - len(ids_seen)} missing, {len(state["skipped_ids"])} skipped pages)')
    if len(ids_seen) < count:
        print('rerun this script to retry missing pages')


if __name__ == '__main__':
    harvest()
