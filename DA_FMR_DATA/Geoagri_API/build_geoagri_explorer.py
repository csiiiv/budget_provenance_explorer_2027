#!/usr/bin/env python3
"""Build the local explorer dataset: index + per-province alignment slices.

Streams geoagri_national_proposals.jsonl (already validated + decimated) into:

  explorer/index.json              all proposals: attributes + centroid (~9 MB)
  explorer/slices/<slug>.geojson   alignment features per province (~82 files)

Memory-flat: two streaming passes (centroids first for the id->province route,
then alignments copied verbatim into per-province part files, assembled by
string join). Serves geoagri_national_explorer.html via any static server.
"""
import json
import math
import re
import shutil
import time
from collections import Counter
from pathlib import Path

BASE = Path(__file__).resolve().parent
REPO = BASE.parent
JSONL = BASE / 'geoagri_national_proposals.jsonl'
MATCHES = BASE / 'geoagri_national_matches.json'
NEP = REPO / 'other-analysis' / 'data' / 'nep_fmr_final_dataset.json'
HGAB = REPO / 'other-analysis' / 'data' / 'hgab_fmr_final_dataset.json'
OUT = BASE / 'explorer'
SLICES = OUT / 'slices'
PARTS = OUT / '.parts'


def slugify(name):
    s = re.sub(r'[^a-z0-9]+', '_', (name or 'unknown').casefold()).strip('_')
    return s or 'unknown'


def finite(v):
    try:
        v = float(v)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def start_end(project):
    """Return ([lng,lat], [lng,lat]) from title-parsed points, or None."""
    pts = project.get('points') or []
    start = next((x.get('coordinates') for x in pts if x.get('role') == 'start'), None)
    end = next((x.get('coordinates') for x in pts if x.get('role') == 'end'), None)
    if not (start and end) and len(pts) >= 2:
        start, end = pts[0].get('coordinates'), pts[1].get('coordinates')
    if not (isinstance(start, (list, tuple)) and isinstance(end, (list, tuple))
            and len(start) >= 2 and len(end) >= 2):
        return None
    try:
        s = [round(float(start[0]), 6), round(float(start[1]), 6)]
        e = [round(float(end[0]), 6), round(float(end[1]), 6)]
    except (TypeError, ValueError):
        return None
    # PH bbox sanity (lng, lat)
    if not (116 <= s[0] <= 128 and 4 <= s[1] <= 21
            and 116 <= e[0] <= 128 and 4 <= e[1] <= 21):
        return None
    return s, e


def load_title_endpoints():
    """Map geoagri_id -> {ss, ee, src, bid} from NEP (preferred) / HGAB-only matches."""
    matches = json.loads(MATCHES.read_text())
    nep = {p['project_id']: p for p in json.loads(NEP.read_text())['projects']}
    hgab = {p['project_id']: p for p in json.loads(HGAB.read_text())['projects']}
    out = {}
    for r in matches.get('nep_matches', []):
        if not r.get('match_tier') or not r.get('geoagri_id'):
            continue
        p = nep.get(r['nep_id'])
        se = start_end(p) if p else None
        if se:
            out[r['geoagri_id']] = {
                'ss': se[0], 'ee': se[1], 'src': 'nep', 'bid': r['nep_id'],
            }
    for r in matches.get('hgab_only_matches', []):
        if not r.get('match_tier') or not r.get('geoagri_id'):
            continue
        if r['geoagri_id'] in out:
            continue
        p = hgab.get(r['hgab_id'])
        se = start_end(p) if p else None
        if se:
            out[r['geoagri_id']] = {
                'ss': se[0], 'ee': se[1], 'src': 'hgab', 'bid': r['hgab_id'],
            }
    return out


def main():
    t0 = time.time()
    OUT.mkdir(exist_ok=True)
    SLICES.mkdir(exist_ok=True)
    if PARTS.exists():
        shutil.rmtree(PARTS)
    PARTS.mkdir(exist_ok=True)
    for old in SLICES.glob('*.geojson'):
        old.unlink()

    print('loading title start/end for matched proposals…', flush=True)
    endpoints = load_title_endpoints()
    print(f'  {len(endpoints):,} matched proposals with title start/end', flush=True)

    # ---- pass A: centroid features -> index entries + id->province route ----
    print('pass A: centroids -> index', flush=True)
    proposals = []
    province_of = {}
    n_nan = 0
    with JSONL.open() as f:
        for line in f:
            if '"feature_role":"centroid"' not in line:
                continue
            feat = json.loads(line)
            p = feat['properties']
            c = feat['geometry']['coordinates']
            prov = p.get('province') or 'UNKNOWN'
            province_of[p['id']] = slugify(prov)
            entry = {'id': p['id'], 'n': p.get('road_name'), 'st': p.get('status'),
                     'p': prov, 'm': p.get('municipality'), 'b': p.get('barangay'),
                     'r': p.get('reg_short_name')}
            for key, src in (('w', 'road_width'), ('len', 'estimate_road_length'),
                             ('cost', 'estimate_project_cost')):
                v = finite(p.get(src))
                if v is not None:
                    entry[key] = v
            if p.get('cost_flag'):
                entry['cf'] = p['cost_flag']
            if p.get('matched_to_budget'):
                entry['mtb'] = True
            ep = endpoints.get(p['id'])
            if ep:
                entry['ss'] = ep['ss']   # title start [lng, lat]
                entry['ee'] = ep['ee']   # title end
                entry['esrc'] = ep['src']
                entry['bid'] = ep['bid']
            entry['c'] = [round(c[0], 6), round(c[1], 6)]
            proposals.append(entry)

    n_with_se = sum(1 for e in proposals if 'ss' in e)
    print(f'  {len(proposals):,} proposals indexed ({n_with_se:,} with title start/end)',
          flush=True)

    # ---- pass B: alignment features routed verbatim per province ----
    print('pass B: alignments -> province parts', flush=True)
    handles = {}
    counts = Counter()
    align_by_prov = Counter()
    with JSONL.open() as f:
        for line in f:
            if '"feature_role":"alignment"' not in line:
                continue
            if 'NaN' in line or 'Infinity' in line:
                n_nan += 1
                continue
            # id sits right after "id": in props — parse cheaply
            m = re.search(r'"id":(\d+)', line)
            gid = int(m.group(1))
            prov = province_of.get(gid, 'unknown')
            h = handles.get(prov)
            if h is None:
                h = handles[prov] = (PARTS / f'{prov}.txt').open('w')
            h.write(line + '\n')
            counts[prov] += 1
    for h in handles.values():
        h.close()
    print(f'  {sum(counts.values()):,} alignments routed to {len(counts)} provinces '
          f'({n_nan} non-finite skipped)', flush=True)

    # ---- assemble slices ----
    print('pass C: assembling slices', flush=True)
    for prov, n in sorted(counts.items()):
        parts = [ln for ln in (PARTS / f'{prov}.txt').read_text().splitlines()
                 if ln.strip()]
        assert len(parts) == n, f'{prov}: {len(parts)} parts vs {n} counted'
        head = '{"type":"FeatureCollection","metadata":{"province":%s,"features":%d},"features":[' \
               % (json.dumps(prov), len(parts))
        body = ','.join(parts)
        (SLICES / f'{prov}.geojson').write_text(head + body + ']}')
    shutil.rmtree(PARTS)

    # ---- index.json ----
    clean_cost = sum(e.get('cost', 0) for e in proposals if 'cf' not in e)
    clean_len = sum(e.get('len', 0) for e in proposals if 'cf' not in e)
    index = {
        'metadata': {
            'built_at': time.strftime('%Y-%m-%d %H:%M'),
            'source': 'LGU FMR PROPOSALS_11062026 via geoagri_national_proposals.jsonl',
            'proposals': len(proposals),
            'slices': len(counts),
            'cost_total_clean': clean_cost,
            'length_km_clean': clean_len,
            'matched': sum(1 for e in proposals if e.get('mtb')),
            'matched_with_title_endpoints': sum(1 for e in proposals if 'ss' in e),
            'cost_flagged': sum(1 for e in proposals if 'cf' in e),
        },
        'proposals': proposals,
    }
    (OUT / 'index.json').write_text(json.dumps(index, separators=(',', ':')))
    total_slices = sum(f.stat().st_size for f in SLICES.glob('*.geojson'))
    print(f'index: {(OUT / "index.json").stat().st_size / 1e6:.1f} MB | '
          f'slices: {len(counts)} files, {total_slices / 1e6:.0f} MB total')
    biggest = sorted(((f.stat().st_size, f.name) for f in SLICES.glob('*.geojson')),
                     reverse=True)[:3]
    for size, name in biggest:
        print(f'  biggest: {name} {size / 1e6:.1f} MB')
    print(f'done in {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
