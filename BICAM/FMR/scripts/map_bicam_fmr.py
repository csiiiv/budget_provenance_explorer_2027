#!/usr/bin/env python3
"""Structurally map the BICAM FMR annex snapshot to our House bill, Senate
second-reading and NEP records, and classify each line on the stage ladder
NEP → HGAB → SGAB → BICAM.

Joins (our snapshots only; xlsx/OCR are crosschecks):
  From-side  -> House (exact / fuzzy≥90 / prefix / to_fallback)
  To-side    -> Senate 2R (house link or title+sv) and NEP reinstatements
  replace    -> within-region cut+insert (sim≥85 same-amt, ≥93 title)

Classification is factorial on funded presence, then a title/amount delta:

  presence = NEP|HGAB|SGAB|BICAM as a 4-char Y/n code (Y = funded)
  delta    = kept | renamed | repriced when the House→BICAM hop is funded
             on both ends (same-row or via realign); else null
  outcome  = presence code (facet key); cut half of a realign pair is
             absorbed (role=absorbed_cut) and does not get a primary chip

Run: python3 BICAM/FMR/scripts/map_bicam_fmr.py [--check]
Output: BICAM/FMR/data/derived/bicam_fmr_mapped.json
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SNAP = ROOT / 'BICAM' / 'FMR' / 'data' / 'derived' / 'bicam_fmr.json'
VAL_LINKS = ROOT / 'BICAM' / 'FMR' / 'data' / 'derived' / 'bicam_val_links.json'
WORKBENCH = ROOT / 'other-analysis' / 'data' / 'fmr_workbench.json'
SECOND = ROOT / 'web' / 'public' / 'data' / 'fmr' / 'senate-second-reading.json'
PROJECTS = ROOT / 'web' / 'public' / 'data' / 'fmr' / 'projects.json'
OUT = ROOT / 'BICAM' / 'FMR' / 'data' / 'derived' / 'bicam_fmr_mapped.json'

# printed region label (bicam/2R) -> house region_key
REGION_TO_KEY = {
    'REGION I - ILOCOS': 'I',
    'CORDILLERA ADMINISTRATIVE REGION (CAR)': 'CAR',
    'REGION II - CAGAYAN VALLEY': 'II',
    'REGION III - CENTRAL LUZON': 'III',
    'REGION IVA - CALABARZON': 'IVA',
    'REGION IV-A - CALABARZON': 'IVA',
    'REGION IVB - MIMAROPA': 'IVB',
    'REGION IV-B - MIMAROPA': 'IVB',
    'REGION V - BICOL': 'V',
    'REGION VI - WESTERN VISAYAS': 'VI',
    'NEGROS ISLAND REGION (NIR)': 'NIR',
    'REGION VII - CENTRAL VISAYAS': 'VII',
    'REGION VIII - EASTERN VISAYAS': 'VIII',
    'REGION IX - ZAMBOANGA PENINSULA': 'IX',
    'REGION X - NORTHERN MINDANAO': 'X',
    'REGION XI - DAVAO': 'XI',
    'REGION XII - SOCCSKSARGEN': 'XII',
    'REGION XIII - CARAGA': 'XIII',
}

GENERIC = re.compile(
    r"\b(construction|concreting|rehabilitation|improvement|repair|of|the|and|to|from|in|at|along|"
    r"fmr|farm|market|road|roads|brgy|barangay|barangays|sitio|purok|phase|leading|extension)\b\.?", re.I)

# NEP|HGAB|SGAB|BICAM funded-presence codes → facet labels
PRESENCE_LABELS = {
    'YYYY': 'Carried all stages',
    'YYnY': 'Restored after Senate cut (NEP+House)',
    'YYYn': 'Cut by BICAM (was in Senate)',
    'YYnn': 'Cut by Senate and BICAM',
    'YnYY': 'Restored from NEP (House dropped)',
    'YnnY': 'Restored from NEP at BICAM only',
    'YnYn': 'Senate restored NEP; BICAM cut',
    'Ynnn': 'Dropped after NEP',
    'nYYY': 'House insertion carried',
    'nYnY': 'Restored House insertion after Senate cut',
    'nYYn': 'House insertion cut by BICAM',
    'nYnn': 'House insertion cut by Senate and BICAM',
    'nnYY': 'Senate insertion kept',
    'nnnY': 'New at BICAM',
    'nnYn': 'Senate insertion cut by BICAM',
    'nnnn': 'No amount shown',
}

PRESENCE_RULES = {
    'YYYY': 'Funded in NEP, House, Senate 2R and BICAM',
    'YYnY': 'NEP+House funded; Senate zeroed; BICAM funds again',
    'YYYn': 'NEP+House+Senate funded; BICAM zeros',
    'YYnn': 'NEP+House funded; Senate and BICAM both zero',
    'YnYY': 'NEP funded; House never carried; Senate+BICAM fund',
    'YnnY': 'NEP funded; House and Senate absent; BICAM restores',
    'YnYn': 'NEP funded; House dropped; Senate funded; BICAM zeros',
    'Ynnn': 'Only NEP funded among the four stages',
    'nYYY': 'House insertion carried through Senate and BICAM',
    'nYnY': 'House insertion; Senate zeroed; BICAM restores',
    'nYYn': 'House insertion; Senate funded; BICAM zeros',
    'nYnn': 'House insertion; Senate and BICAM both zero',
    'nnYY': 'Senate insertion kept at BICAM (no NEP/House)',
    'nnnY': 'First appears funded at BICAM',
    'nnYn': 'Senate insertion; BICAM zeros',
    'nnnn': 'Dashes on both annex sides / no funded stage',
}


def norm(s):
    return re.sub(r'[^a-z0-9]', '', (s or '').lower())


def distinct(s):
    return re.sub(r'\s+', ' ', GENERIC.sub(' ', re.sub(r'[^\w\s]', ' ', s or ''))).strip().lower()


def site(s):
    parts = [p for p in (s or '').split(',') if p.strip()]
    return distinct(','.join(parts[:-2]) if len(parts) >= 3 else s)


def same_place(a, b):
    for x, y in ((a, b), (b, a)):
        parts = [p.strip() for p in (x or '').split(',') if p.strip()]
        if len(parts) >= 3 and norm(parts[-2]) and norm(parts[-2]) in norm(y):
            return True
    return False


def sim(a, b):
    return SequenceMatcher(None, a or '', b or '').ratio() * 100


def token_set_ratio(a, b):
    wa, wb = sorted(set((a or '').split())), sorted(set((b or '').split()))
    return sim(' '.join(wa), ' '.join(wb))


def place_parts(s):
    parts = [p.strip() for p in (s or '').split(',') if p.strip()]
    if len(parts) < 2:
        return None
    muni = parts[-2]
    if re.match(r'^(brgy|barangay|sitio|purok)\b', muni, re.I):
        return None
    return norm(muni), ' '.join(parts[:-2])


def brgy_overlap(a, b):
    STOP = {'brgy', 'barangay', 'sitio', 'purok', 'and', 'the', 'to', 'of',
            'fmr', 'farm', 'market', 'road', 'roads', 'phase', 'construction',
            'concreting', 'rehabilitation', 'improvement', 'repair', 'leading',
            'from', 'extension', 'opening', 'graveling', 'upgrading'}
    ta = set(re.findall(r'[a-z]+', a)) - STOP
    tb = set(re.findall(r'[a-z]+', b)) - STOP
    if not ta or not tb:
        return 0
    return len(ta & tb) / min(len(ta), len(tb))


def clean_title(s):
    s = (s or '').strip()
    if s.lower() in ('nan', 'none', 'null', '-', '–', '—', ''):
        return ''
    return s


def title_score(a, b):
    """Best of raw / distinct-token / normalized similarity (0–100)."""
    a, b = clean_title(a), clean_title(b)
    if not a or not b:
        return 0.0
    return max(
        sim(a, b),
        token_set_ratio(distinct(a), distinct(b)),
        sim(norm(a), norm(b)),
    )


def pesos_m(value):
    if value is None:
        return None
    return int(round(float(value) * 1_000_000))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    args = ap.parse_args()

    annex = json.load(open(SNAP))
    sen = [r for r in annex['rows'] if r['kind'] == 'project']
    for r in sen:
        r['region_key'] = REGION_TO_KEY.get(r['region'], r['region'])

    # ---- official DA reference title overlay ------------------------------
    # FROM TO FMR 2027.xlsx (DA-signed BICAM reference) prints the same 1,417
    # lines with cleaner titles than the OCR transcription: fixed spelling
    # (Bray.->Brgy., Nifio->Nino, Samariñana), proper ñ, and inline
    # START/END coordinate lines. Overlay its FROM/TO titles onto the
    # snapshot lines (region+position join, amounts verified identical by
    # extract_bicam_val_links.py) so every fuzzy join downstream runs on the
    # cleanest available text. Originals remain in the snapshot file.
    title_overlaid = 0
    if VAL_LINKS.is_file():
        val = json.load(open(VAL_LINKS))
        val_by_reg = defaultdict(list)
        for rec in val['records']:
            val_by_reg[rec['region']].append(rec)
        for reg, recs in val_by_reg.items():
            snap_rows = [r for r in sen if r['region'] == reg]
            if len(recs) != len(snap_rows):
                continue  # positional join unavailable; keep OCR titles
            for r, rec in zip(snap_rows, recs):
                if (r.get('from_php') or 0) == (rec.get('from_php') or 0) \
                        and (r.get('to_php') or 0) == (rec.get('to_php') or 0):
                    if rec['from_title'] and norm(rec['from_title']) != norm(r['from_title']):
                        r['from_title'] = rec['from_title']
                        title_overlaid += 1
                    if rec['to_title'] and norm(rec['to_title']) != norm(r['to_title']):
                        r['to_title'] = rec['to_title']
                        title_overlaid += 1

    wb = json.load(open(WORKBENCH))
    house = [dict(p, _n=norm(p['title'])) for p in wb['stages']['house']['projects']]
    nep = [dict(p, _n=norm(p['title'])) for p in wb['stages']['nep']['projects']]
    second = json.load(open(SECOND))
    rows2 = [r for r in second['rows'] if r['kind'] == 'project']
    for r in rows2:
        r['region_key'] = REGION_TO_KEY.get(r['path'][-1] if r['path'] else '', '')

    # ---- pass 1: From-side -> House (exact / fuzzy / prefix) ----------------
    by_key, by_amt = defaultdict(list), defaultdict(list)
    for h in house:
        by_key[(h['_n'], h['amount_php'])].append(h)
        by_amt[h['amount_php']].append(h)
    used_house, match_house = set(), {}

    def take(i, cands, how):
        cands = [h for h in cands if h['id'] not in used_house]
        if not cands:
            return
        reg = norm(sen[i]['region_key'])
        cands.sort(key=lambda h: norm(h.get('region_key') or '') != reg)
        used_house.add(cands[0]['id'])
        match_house[i] = (cands[0], how)

    for i, r in enumerate(sen):
        if r['from_php']:
            take(i, by_key.get((norm(r['from_title']), r['from_php']), []), 'exact')
    for i, r in enumerate(sen):
        if r['from_php'] and i not in match_house:
            scored = sorted(((sim(r['from_title'], h['title']), h)
                             for h in by_amt.get(r['from_php'], [])
                             if h['id'] not in used_house), key=lambda t: -t[0])
            if scored and scored[0][0] >= 90:
                take(i, [scored[0][1]], 'fuzzy')
    for i, r in enumerate(sen):
        if r['from_php'] and i not in match_house and len(norm(r['from_title'])) >= 25:
            a = norm(r['from_title'])
            take(i, [h for h in by_amt.get(r['from_php'], [])
                     if h['_n'].startswith(a) or a.startswith(h['_n'])], 'prefix')

    # From+To rows whose From-side text is a glued fragment (the xlsx
    # transcription can truncate "Improvement of…" to "ep of…"): the TO
    # side prints the clean title — fall back to it.
    for i, r in enumerate(sen):
        if r['from_php'] and r['to_php'] and i not in match_house:
            take(i, by_key.get((norm(r['to_title']), r['from_php']), []), 'to_fallback')

    # From-side rows unmatched to House -> NEP (House dropped, bicam relists)
    nep_by_key = {}
    for p in nep:
        nep_by_key.setdefault((norm(p['title']), p['amount_php']), p)
    from_nep = {}
    for i, r in enumerate(sen):
        if r['from_php'] and i not in match_house:
            p = nep_by_key.get((norm(r['from_title']), r['from_php']))
            if p:
                from_nep[i] = p

    # ---- pass 2: To-side -> Senate 2R (title+amount, 1-1) -------------------
    r2_by_sv = defaultdict(list)
    for r in rows2:
        if r['sv']:
            r2_by_sv.setdefault((norm(r['senate_title'] or r['hb_title']), r['sv']), []).append(r)
    r2_by_house = defaultdict(list)  # House-side key: 2R rows that cut a House line
    for r in rows2:
        if r['gab']:
            r2_by_house.setdefault((norm(r['hb_title']), r['gab']), []).append(r)
    used_2r, match_2r = set(), {}

    def take2(i, cands, how):
        cands = [r for r in cands if r['id'] not in used_2r]
        if not cands:
            return
        reg = norm(sen[i]['region_key'])
        cands.sort(key=lambda r: norm(r.get('region_key') or '') != reg)
        used_2r.add(cands[0]['id'])
        match_2r[i] = (cands[0], how)

    # To-side rows with a From side: link the 2R row keyed by the SAME house
    # line we matched on the From side (kept/restored/repriced/renamed)
    for i, r in enumerate(sen):
        h, how = match_house.get(i, (None, None))
        if not h:
            continue
        take2(i, r2_by_house.get((h['_n'], r['from_php']), []), 'house_link')

    for i, r in enumerate(sen):
        if i in match_2r or not r['to_php']:
            continue
        take2(i, r2_by_sv.get((norm(r['to_title']), r['to_php']), []), 'to_exact')

    # Fuzzy TO→2R: same Senate amount, title ≥90 (OCR / Bray-vs-Brgy drift)
    for i, r in enumerate(sen):
        if i in match_2r or not r['to_php']:
            continue
        scored = sorted(
            ((title_score(r['to_title'], x.get('senate_title') or x.get('hb_title')), x)
             for x in rows2
             if x.get('sv') == r['to_php'] and x['id'] not in used_2r),
            key=lambda t: -t[0],
        )
        if scored and scored[0][0] >= 90:
            take2(i, [scored[0][1]], 'to_fuzzy')

    # Strong title (≥95) with repriced Senate amount — still the same 2R insert
    for i, r in enumerate(sen):
        if i in match_2r or not r['to_php']:
            continue
        reg = norm(r['region_key'])
        scored = []
        for x in rows2:
            if not x.get('sv') or x['id'] in used_2r:
                continue
            if norm(x.get('region_key') or '') != reg:
                continue
            score = title_score(r['to_title'], x.get('senate_title') or x.get('hb_title'))
            if score >= 95:
                scored.append((score, x))
        scored.sort(key=lambda t: -t[0])
        if scored:
            take2(i, [scored[0][1]], 'to_fuzzy_reprice')

    # ---- pass 3: NEP reinstatements + Senate nep_only ledger restorations ----
    reinstated = {}
    for i, r in enumerate(sen):
        if r['from_php'] or not r['to_php']:
            continue
        p = nep_by_key.get((norm(r['to_title']), r['to_php']))
        if p:
            reinstated[i] = {
                'nep_id': p['id'],
                'house_id': next((h['id'] for h in house
                                  if h['_n'] == p['_n']
                                  and h['amount_php'] == p['amount_php']), None),
                'how': 'exact',
            }

    # Fuzzy NEP reinstate on pure inserts (title ≥95, same amount)
    for i, r in enumerate(sen):
        if i in reinstated or r['from_php'] or not r['to_php']:
            continue
        scored = sorted(
            ((title_score(r['to_title'], p['title']), p)
             for p in nep if p['amount_php'] == r['to_php']),
            key=lambda t: -t[0],
        )
        if scored and scored[0][0] >= 95:
            p = scored[0][1]
            reinstated[i] = {
                'nep_id': p['id'],
                'house_id': next((h['id'] for h in house
                                  if h['_n'] == p['_n']
                                  and h['amount_php'] == p['amount_php']), None),
                'how': 'fuzzy',
            }

    # Reuse Senate-stage nep_only restorations (YnY) from the projects ledger.
    # These must carry to YnYY (still funded at BICAM) or YnYn (blanked/cut).
    projects = json.load(open(PROJECTS))
    restorations = [
        p for p in projects
        if p.get('type') == 'nep_only'
        and p.get('senate')
        and (p['senate'].get('sv_m') or 0) > 0
    ]
    ledger_rest = {}  # annex index -> projects.json restoration chain
    used_ledger_rows: set[int] = set()

    def restoration_titles(p):
        return [t for t in (
            p.get('title'),
            (p.get('nep') or {}).get('title'),
            (p.get('senate') or {}).get('senate_title'),
            (p.get('senate') or {}).get('hb_title'),
        ) if clean_title(t)]

    for p in restorations:
        titles = restoration_titles(p)
        if not titles:
            continue
        region = p.get('region') or ''
        sv = pesos_m((p.get('senate') or {}).get('sv_m'))
        cands = []
        for i, r in enumerate(sen):
            if i in used_ledger_rows:
                continue
            if region and r.get('region_key') and r['region_key'] != region:
                continue
            best = 0.0
            for field in ('to_title', 'from_title'):
                t = clean_title(r.get(field))
                if not t:
                    continue
                best = max(best, max(title_score(t, tt) for tt in titles))
            if best < 92:
                continue
            # Prefer no House FROM (true YnY), funded TO at Senate amount, then dashes
            rank = (
                best,
                20 if not r.get('from_php') and i not in match_house else 0,
                12 if r.get('to_php') and sv and r['to_php'] == sv else 0,
                6 if r.get('to_php') else 0,
                2 if not r.get('from_php') else 0,
            )
            cands.append((rank, best, i))
        if not cands:
            continue
        cands.sort(key=lambda t: t[0], reverse=True)
        _rank, best, i = cands[0]
        used_ledger_rows.add(i)
        ledger_rest[i] = p
        nep_id = (p.get('nep') or {}).get('id') or p.get('id')
        if i not in reinstated and nep_id:
            reinstated[i] = {'nep_id': nep_id, 'house_id': None, 'how': 'ledger'}

    # ---- pass 4: replacement linking (delete+insert within region) ----------
    SIM_AMT, SIM_TITLE = 85, 93

    def pair_score(ins, cut):
        name = ins['to_title'] or ins['from_title'] or ''
        old = cut['from_title'] or cut['to_title'] or ''
        if not same_place(name, old):
            return None
        pi, pc = place_parts(name), place_parts(old)
        if pi is None or pc is None:
            muni_match = True
        else:
            a, b = pi[0], pc[0]
            muni_match = a == b or a.startswith(b) or b.startswith(a)
        score = max(token_set_ratio(site(name), site(old)),
                    token_set_ratio(distinct(name), distinct(old)),
                    token_set_ratio(name.lower(), old.lower()))
        boosted = False
        if pi and pc and (pi[0] == pc[0] or pi[0].startswith(pc[0]) or pc[0].startswith(pi[0])):
            ov = brgy_overlap(pi[1], pc[1])
            if ov > 0:
                score = max(score, score * 0.6 + 40 * ov)
                boosted = True
            else:
                return None
        same_amt = bool(ins.get('to_php') and cut.get('from_php')
                        and ins['to_php'] == cut['from_php'])
        floor = (SIM_AMT - 5 if boosted else SIM_AMT) if same_amt else \
                (SIM_TITLE - 8 if boosted else SIM_TITLE)
        if score < floor:
            return None
        before = cut['row_index'] < ins['row_index']
        if not before and not (score >= 95 and same_amt):
            return None
        method = 'full_amt' if same_amt else 'full_title'
        if not muni_match:
            method += '_xmuni'
        rank = (score + (8 if same_amt else 0) + (2 if before else 0)
                + (3 if muni_match else 0), score, 1 if before else 0)
        return {'sim': score, 'same_amt': same_amt, 'before': before,
                'method': method, 'rank': rank}

    cands = []
    for i, ins in enumerate(sen):
        if ins['from_php'] or not (ins.get('to_php')):
            continue  # pure insertions only
        for j, cut in enumerate(sen):
            if not cut.get('from_php') or cut.get('to_php'):
                continue  # pure cuts only
            if ins['region_key'] != cut['region_key']:
                continue
            sc = pair_score(ins, cut)
            if sc:
                cands.append((sc['rank'], sc, i, j))
    cands.sort(key=lambda t: t[0], reverse=True)
    replaces, used_ins, used_cut = {}, set(), set()
    for _rank, sc, i, j in cands:
        if i in used_ins or j in used_cut:
            continue
        # a replacement pair must NOT both be independently matched to the
        # same House line via different titles (that's a rename, handled above)
        replaces[i] = (j, sc['sim'], sc['method'])
        used_ins.add(i)
        used_cut.add(j)

    # ---- NEP lookup helpers --------------------------------------------------
    nep_by_key = {(p['_n'], p['amount_php']): p for p in nep}
    nep_by_title = defaultdict(list)
    for p in nep:
        nep_by_title[p['_n']].append(p)

    def nep_for_house(h):
        if not h:
            return None
        return (nep_by_key.get((h['_n'], h['amount_php']))
                or (nep_by_title.get(h['_n']) or [None])[0])

    def nep_for_title_amt(title, amt):
        if not title or not amt:
            return None
        return nep_by_key.get((norm(title), amt))

    # cut index -> insert index for absorbed cuts
    cut_to_ins = {j: i for i, (j, _sim, _meth) in replaces.items()}

    # ---- presence + delta outcomes ------------------------------------------
    out_rows, stats, presence_stats, delta_stats = [], defaultdict(int), defaultdict(int), defaultdict(int)
    absorbed = 0

    for i, r in enumerate(sen):
        h, how = match_house.get(i, (None, None))
        r2, how2 = match_2r.get(i, (None, None))
        rep = replaces.get(i)          # this row is an insert that replaces cut j
        cut_of = cut_to_ins.get(i)     # this row is a cut absorbed by insert cut_of
        rein = reinstated.get(i)
        fn = from_nep.get(i)
        ledger = ledger_rest.get(i)

        # Partner context for realign inserts: inherit House / 2R from the cut
        cut_i = rep[0] if rep else None
        cut_r = sen[cut_i] if cut_i is not None else None
        cut_h, _ = match_house.get(cut_i, (None, None)) if cut_i is not None else (None, None)
        cut_r2, _ = match_2r.get(cut_i, (None, None)) if cut_i is not None else (None, None)

        # Senate YnY / nep_only restoration: do not inherit House from a realign
        # cut (that wrongly turns YnYY into YYYY). NEP≡House reinstate still uses cut_h.
        nep_only_identity = bool(ledger) or (
            bool(rein) and not rein.get('house_id') and h is None
        )
        house_rec = h if nep_only_identity else (h or cut_h)
        house_id = house_rec['id'] if house_rec else None

        # NEP presence: ledger restoration, reinstate match, House counterpart, title+amt
        nep_rec = None
        if rein:
            nep_rec = next((p for p in nep if p['id'] == rein['nep_id']), None)
        if nep_rec is None and ledger:
            nep_id = (ledger.get('nep') or {}).get('id') or ledger.get('id')
            nep_rec = next((p for p in nep if p['id'] == nep_id), None)
        if nep_rec is None and fn:
            nep_rec = fn
        if nep_rec is None and house_rec:
            nep_rec = nep_for_house(house_rec)
        if nep_rec is None:
            nep_rec = nep_for_title_amt(r.get('to_title'), r.get('to_php'))
        if nep_rec is None:
            nep_rec = nep_for_title_amt(r.get('from_title'), r.get('from_php'))

        # Funded presence flags
        N = bool(nep_rec) or bool(ledger)
        H = bool(house_id) or (bool(r.get('from_php')) and not nep_only_identity)
        # SGAB funded = Senate 2R sv > 0 on this identity (insert's 2R, else cut's)
        sv = r2['sv'] if r2 is not None else None
        if sv is None and cut_r2 is not None and not nep_only_identity:
            sv = cut_r2['sv']
        if sv is None and house_rec and r.get('from_php'):
            # fall back to any 2R house-keyed row
            sv = next((c['sv'] for c in
                       r2_by_house.get((house_rec['_n'], r['from_php']), [])), None)
        ledger_sv = pesos_m((ledger.get('senate') or {}).get('sv_m')) if ledger else None
        if ledger and ledger_sv and not sv:
            # Annex may link a zeroed House-form 2R row; Senate still funded the restoration.
            sv = ledger_sv
        # For realign inserts: SGAB funded if the *insert* form was in 2R with sv>0
        # (Senate already had the renamed line). Cut's sv=0 means Senate cut House form.
        if ledger:
            S = bool(sv or ledger_sv)
        elif rep and r2 is not None:
            S = bool(r2['sv'])
        elif rep and cut_r2 is not None:
            S = bool(cut_r2['sv'])  # rare: only cut linked
        else:
            S = bool(sv) if sv is not None else False
        B = bool(r.get('to_php'))

        presence = ('Y' if N else 'n') + ('Y' if H else 'n') + ('Y' if S else 'n') + ('Y' if B else 'n')

        # Delta on the House→BICAM hop when both sides fund the project
        delta, delta_mechanism, nep_corroborated = None, None, False
        if cut_of is not None:
            # Absorbed cut: evidence only — presence still recorded for audit
            role = 'absorbed_cut'
            outcome = presence  # keep code for traceability; facet skips these
            absorbed += 1
        else:
            role = 'primary'
            if H and B:
                if rep and cut_r:
                    from_amt, to_amt = cut_r.get('from_php'), r.get('to_php')
                    from_title, to_title = cut_r.get('from_title'), r.get('to_title')
                    delta_mechanism = 'via_realign'
                    nep_corroborated = bool(rein)
                else:
                    from_amt, to_amt = r.get('from_php'), r.get('to_php')
                    from_title, to_title = r.get('from_title'), r.get('to_title')
                    delta_mechanism = 'same_row'
                if from_amt != to_amt:
                    delta = 'repriced'
                elif norm(from_title) != norm(to_title):
                    delta = 'renamed'
                else:
                    delta = 'kept'
            outcome = presence
            presence_stats[presence] += 1
            if delta:
                delta_stats[delta] += 1
            stats[outcome] += 1

        replaces_house_id = None
        if rep:
            ch, _ = match_house.get(rep[0], (None, None))
            replaces_house_id = ch['id'] if ch else None
        elif cut_of is not None:
            # point at the insert that absorbs this cut
            replaces_house_id = house_id

        linked_2r = r2 or (None if nep_only_identity else cut_r2)
        second_reading_id = linked_2r['id'] if linked_2r else None

        out_rows.append({
            'id': r['id'], 'line_id': r.get('line_id'), 'pdf_page': r['pdf_page'],
            'row_index': r['row_index'], 'region': r['region'], 'region_key': r['region_key'],
            'from_title': r['from_title'], 'to_title': r['to_title'],
            'from_coords': r['from_coords'], 'to_coords': r['to_coords'],
            'from_php': r['from_php'], 'inc_php': r['inc_php'],
            'dec_php': r['dec_php'], 'to_php': r['to_php'], 'net_php': r.get('net_php'),
            'budget_change': r.get('budget_change'),
            'match_house': how, 'house_id': house_id,
            'house_title': house_rec['title'] if house_rec else None,
            'match_2r': how2,
            'second_reading_id': second_reading_id,
            'second_reading_sv': sv,
            'replaces_id': sen[rep[0]]['id'] if rep else None,
            'replaced_by_id': sen[cut_of]['id'] if cut_of is not None else None,
            'replaces_house_id': replaces_house_id,
            'replaces_similarity': round(rep[1]) if rep else None,
            'replaces_method': rep[2] if rep else None,
            'reinstated_nep_id': rein['nep_id'] if rein else (
                ((ledger.get('nep') or {}).get('id') or ledger.get('id')) if ledger else None),
            'reinstated_house_id': rein['house_id'] if rein else None,
            'ledger_restoration_id': ledger.get('id') if ledger else None,
            'from_nep_id': fn['id'] if fn else (nep_rec['id'] if nep_rec else None),
            'nep_id': nep_rec['id'] if nep_rec else (
                ((ledger.get('nep') or {}).get('id') or ledger.get('id')) if ledger else None),
            'presence': presence,
            'presence_label': PRESENCE_LABELS.get(presence, presence),
            'presence_rule': PRESENCE_RULES.get(presence),
            'funded': {'nep': N, 'house': H, 'senate': S, 'bicam': B},
            'delta': delta,
            'delta_mechanism': delta_mechanism,
            'nep_corroborated': nep_corroborated or None,
            'role': role,
            'outcome': outcome,
            'outcome_label': PRESENCE_LABELS.get(outcome, outcome),
        })

    doc = {
        'schema_version': 2,
        'program': 'fmr',
        'role': 'bicam_annex_structural_map',
        'label': 'BICAM FMR annex mapped to House / Senate 2R / NEP — presence factorial',
        'note': 'Stage ladder NEP → HGAB → SGAB → BICAM. Each primary line gets a '
                '4-char presence code (Y=funded, n=absent/zeroed) plus an optional '
                'House→BICAM delta (kept/renamed/repriced; same_row or via_realign). '
                'Cut halves of linked replace pairs are role=absorbed_cut. Joins: '
                'From→House exact/fuzzy≥90/prefix/to_fallback; To→2R by house link, '
                '(title,sv), fuzzy≥90 same-amt, or title≥95 reprice; cut+insert within '
                'region; NEP by (title,amount)/fuzzy/House counterpart; Senate nep_only '
                'restorations from projects.json carry to YnYY or YnYn.',
        'presence_labels': PRESENCE_LABELS,
        'presence_rules': PRESENCE_RULES,
        'inputs': {
            'annex': 'BICAM/FMR/data/derived/bicam_fmr.json',
            'title_overlay': 'BICAM/FMR/data/derived/bicam_val_links.json '
                             '(FROM TO FMR 2027.xlsx, DA-signed official reference)',
            'house': 'other-analysis/data/fmr_workbench.json stages.house.projects',
            'second_reading': 'web/public/data/fmr/senate-second-reading.json',
            'nep': 'other-analysis/data/fmr_workbench.json stages.nep.projects',
            'projects': 'web/public/data/fmr/projects.json (nep_only restorations)',
        },
        'summary': {
            'annex_lines': len(sen),
            'primary_lines': len(sen) - absorbed,
            'absorbed_cuts': absorbed,
            'title_overlaid_from_da_reference': title_overlaid,
            'outcomes': dict(stats),
            'presence': dict(presence_stats),
            'deltas': dict(delta_stats),
            'house_matched': len(used_house),
            'house_rows': len(house),
            'second_reading_matched': len(used_2r),
            'second_reading_rows': len(rows2),
            'replacements_linked': len(replaces),
            'reinstated_from_nep': len(reinstated),
            'ledger_restorations': len(restorations),
            'ledger_restorations_linked': len(ledger_rest),
            'from_side_nep_backfill': len(from_nep),
        },
        'rows': out_rows,
    }
    OUT.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + '\n')
    print(json.dumps(doc['summary'], indent=1))
    print('written', OUT)
    return 0


if __name__ == '__main__':
    sys.exit(main())
