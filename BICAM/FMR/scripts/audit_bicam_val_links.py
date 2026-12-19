"""Check public viewer access for BICAM FMR workbook links without signing in.

Run extract_bicam_val_links.py first. Check column G and retain additional
links separately so an adjacent attachment cannot mask a missing report.
"""
import hashlib
import html
import json
import re
import time
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from urllib.parse import urlsplit
from xml.etree import ElementTree
from zoneinfo import ZoneInfo

import requests
from extract_bicam_val_links import ROOT, WORKBOOK, OUT_JSON

DEST = ROOT / 'web/public/data/fmr/bicam-validation-audit.json'


def hyperlinks():
    with zipfile.ZipFile(WORKBOOK) as book:
        rels = ElementTree.fromstring(book.read('xl/worksheets/_rels/sheet1.xml.rels'))
        sheet = ElementTree.fromstring(book.read('xl/worksheets/sheet1.xml'))
    urls = {rel.get('Id'): rel.get('Target') for rel in rels}
    return {h.get('ref'): urls[h.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')]
            for h in sheet.findall('.//{*}hyperlink')}


def check(url):
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or parsed.netloc not in ('drive.google.com', 'docs.google.com'):
        return {'status': 'invalid'}
    for attempt in range(3):
        try:
            with requests.get(url, timeout=(6, 16), stream=True) as res:
                code = res.status_code
                if code == 429 or code >= 500:
                    raise requests.RequestException()
                if urlsplit(res.url).hostname == 'accounts.google.com' or code in (401, 403):
                    return {'status': 'restricted', 'http': code}
                if code in (404, 410):
                    return {'status': 'not_found', 'http': code}
                page = b''
                for chunk in res.iter_content(16384):
                    page += chunk
                    if b'</title>' in page or len(page) >= 524288:
                        break
                tag = re.search(r'<title[^>]*>(.*?)</title>', page.decode('utf-8', 'replace'), re.S | re.I)
                title = html.unescape(tag[1]).strip() if tag else ''
                if code == 200 and re.search(r' - Google (Drive|Docs|Sheets|Slides)$', title):
                    if not re.match(r'(Access denied|Request access|Sign in|Page Not Found)', title, re.I):
                        return {'status': 'opens', 'http': code, 'viewer': title}
                if re.search(r'access denied|request access|sign in', title, re.I):
                    return {'status': 'restricted', 'http': code}
                return {'status': 'unverified', 'http': code}
        except requests.RequestException:
            if attempt < 2:
                time.sleep(2 ** (attempt + 1))
    return {'status': 'unverified'}


def main():
    source = json.loads(OUT_JSON.read_text())
    if source['source_sha256'] != hashlib.sha256(WORKBOOK.read_bytes()).hexdigest():
        raise SystemExit('Re-run extract_bicam_val_links.py for this workbook')
    cells = hyperlinks()
    records = {r['row']: r for r in source['records']}
    for n, r in records.items():
        assert cells.get(f'G{n}') == r['url'], n
    urls = sorted(set(cells.values()))
    results = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        for url, result in zip(urls, pool.map(check, urls)):
            results[url] = result
            if len(results) % 100 == 0:
                print(len(results), Counter(v['status'] for v in results.values()), flush=True)
    rows = []
    for cell, url in cells.items():
        row = int(re.search(r'\d+', cell)[0])
        assert row in records
        rows.append(dict(row=row, cell=cell, url=url, **results[url]))
    for n, r in records.items():
        if not r['url'] and (r['to_php'] or r['g_text']):
            rows.append(dict(row=n, cell=f'G{n}', status='missing'))
    for entry in rows:
        r = records[entry['row']]
        entry.update(line_id=r['line_id'], region=r['region'], title=r['to_title'] or r['from_title'],
                     amount=r['to_php'] or 0, note=r['g_text'] if entry['cell'].startswith('G') else None)
    rows.sort(key=lambda r: (r['row'], r['cell']))
    bundle = dict(workbook=WORKBOOK.name, sha256=source['source_sha256'],
                  checked=datetime.now(ZoneInfo('Asia/Manila')).isoformat(timespec='seconds'),
                  funded=source['summary']['funded_lines'], rows=rows)
    DEST.write_text(json.dumps(bundle, ensure_ascii=False, separators=(',', ':'))+'\n')
    print(len(urls), 'distinct URLs', Counter(r['status'] for r in rows))


if __name__ == '__main__':
    main()
