#!/usr/bin/env python3
"""Match NEP/HGAB FMR line items to GEOAGRI masterplan alignments (v2).

Memory-safe rewrite: streams the explorer's per-province geojson slices
(one province at a time) instead of loading all 37,741 full-resolution
alignments from parquet. Peak RSS ≈ budget rows + a single slice (~10 MB).

Levers fused (v1 = title text + locality + cost only):
  1 spatial   — projected (UTM) distance from budget-title START/END endpoints
                to candidate alignments. Both <=1 km => confirmation bonus;
                nearest >5 km => veto regardless of text score.
  2 titles    — DA Nov 12 corrected titles (da_fmr_draft_nov12.json) overlaid
                onto NEP rows via the Nov 5 vintage title key; Senate 2R
                (senate_title/hb_title) and BICAM annex (to_title/from_title)
                rows matched on their own titles.
  3 locality  — province/municipality/barangay agreement (v1 semantics).
  4 finance   — amount vs geoagri estimate ratio + P/m coherence band.
  5 status    — geoagri EVALUATED reconciliation bonus.

  Verdicts: confirmed | spatial | possible | demoted | none

Outputs (DA_FMR_DATA/):
  geoagri_match_v2.json          — every budget row -> best candidate + evidence
                                    (NEP, HGAB, Senate 2R, BICAM line items)
  geoagri_match_v2_summary.json  — rollups

Run:  python3 DA_FMR_DATA/match_budget_to_geoagri_v2.py
"""
from __future__ import annotations

import argparse
import json
import re
import time
from collections import Counter, defaultdict
from pathlib import Path

from shapely.geometry import LineString, MultiLineString, Point, shape
from shapely.ops import transform as shapely_transform
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(__file__).resolve().parent
SLICES = DATA / 'explorer/slices'
WEB_FMR = ROOT / 'web' / 'public' / 'data' / 'fmr'

NEP_FINAL = ROOT / 'other-analysis/data/nep_fmr_final_dataset.json'
HGAB_FINAL = ROOT / 'other-analysis/data/hgab_fmr_final_dataset.json'
DA_NOV12 = ROOT / 'other-analysis/data/da_fmr_draft_nov12.json'
DA_NOV5 = ROOT / 'other-analysis/data/da_fmr_draft.json'
SENATE_2R = WEB_FMR / 'senate-second-reading.json'
BICAM = WEB_FMR / 'bicam.json'
OUT = DATA / 'geoagri_match_v2.json'
OUT_SUMMARY = DATA / 'geoagri_match_v2_summary.json'

# ---- spatial thresholds (meters, projected UTM) ----
CONFIRM_M = 1000       # both endpoints within => spatially confirmed
NEAR_M = 2000          # both endpoints within => spatial candidate
FAR_M = 5000           # nearest endpoint beyond => veto
QUERY_DEG = 0.025      # degree buffer for STRtree lookup (~2.5 km)
DECIMATE = 20          # query-tree geometry keeps every Nth vertex
# ---- composite score tiers (v1 continuity) ----
STRONG, POSSIBLE = 1.4, 1.15
# ---- P/m coherence band (from geoagri hygiene checks) ----
PHPM_LO, PHPM_HI = 100, 500_000


# --------------------------------------------------------------------------
# text / locality levers (v1 semantics preserved)
# --------------------------------------------------------------------------
def norm(s):
    s = (s or '').casefold().replace('brgy.', 'barangay').replace('brgy', 'barangay')
    return re.sub(r'[^a-z0-9]+', '', s)


STOP = {'of', 'the', 'and', 'fmr', 'brgy', 'barangay', 'construction',
        'concreting', 'road', 'to', 'phase', 'ii', 'iii'}


def title_tokens(t):
    return set(re.findall(r'[a-z0-9]+', (t or '').casefold())) - STOP


def title_similar(a, b):
    na, nb = norm(a), norm(b)
    if not na or not nb:
        return 0.0
    if na == nb:
        return 1.0
    if na in nb or nb in na:
        return 0.95
    ta, tb = title_tokens(a), title_tokens(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(len(ta), len(tb))


# --------------------------------------------------------------------------
# budget rows: NEP + HGAB + Senate 2R + BICAM line items, DA Nov12 overlay
# --------------------------------------------------------------------------
def endpoints_from_points(points):
    s = e = None
    for pt in points or []:
        if pt.get('role') == 'start' and pt.get('coordinates'):
            s = pt['coordinates']
        elif pt.get('role') == 'end' and pt.get('coordinates'):
            e = pt['coordinates']
    return (s, e) if s and e else None


def title_locality(title):
    """Trailing ", Brgy, Municipality, Province" parser for Senate/BICAM titles."""
    parts = [x.strip() for x in (title or '').split(',') if x.strip()]
    prov = parts[-1] if len(parts) >= 2 else None
    muni = parts[-2] if len(parts) >= 3 else None
    brgy = None
    if len(parts) >= 4 and re.match(r'(?i)brgy', parts[-3]):
        brgy = parts[-3]

    def clean(x):
        x = (x or '').strip().strip('\'"').strip()
        return x if x and not re.search(r'\d', x) else None

    return clean(muni), clean(prov), clean(brgy)


def endpoints_from_lines(lines):
    """['START: 18.2, 120.6', 'END: ...'] → ((lng,lat),(lng,lat)) or None.

    Source strings are 'lat, lng'; flipped here so senate/BICAM endpoints
    match the NEP `points.coordinates` (lng, lat) convention used by the
    spatial scoring path."""
    out = []
    for s in lines or []:
        m = re.search(r'(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?', s or '')
        if m:
            out.append((float(m.group(2)), float(m.group(1))))
    return (out[0], out[1]) if len(out) >= 2 else None


def load_budget_rows():
    nep = json.loads(NEP_FINAL.read_text())['projects']
    hgab = json.loads(HGAB_FINAL.read_text())['projects']
    da12 = json.loads(DA_NOV12.read_text())['projects']
    da5 = json.loads(DA_NOV5.read_text())['projects']
    senate = json.loads(SENATE_2R.read_text())['rows']
    bicam = json.loads(BICAM.read_text())['rows']

    # Overlay key: Nov 5 effective title (same vintage as the printed NEP).
    da5_by_title = {norm(p.get('effective_title')): p for p in da5
                    if p.get('effective_title')}
    da12_by_ctrl = {p['control_no']: p for p in da12}

    rows = []
    for p in nep:
        tl = p.get('title_locality') or {}
        row = {
            'id': p['project_id'],
            'source': 'NEP',
            'title': p['title'],
            'amount': p['amount_php'],
            'municipality': tl.get('municipality'),
            'province': tl.get('province'),
            'barangay': tl.get('barangay'),
            'endpoints': endpoints_from_points(p.get('points')),
        }
        d5 = da5_by_title.get(norm(p['title']))
        if d5:
            d12 = da12_by_ctrl.get(d5['control_no'])
            if d12:
                row['da_control_no'] = d12['control_no']
                if d12.get('effective_title') and d12['effective_title'] != row['title']:
                    row['title_da_corrected'] = d12['effective_title']
                if d12.get('effective_coordinates') and not row['endpoints']:
                    segs = d12['effective_coordinates']
                    if segs and segs[0] and segs[-1]:
                        row['endpoints'] = (segs[0][0], segs[-1][-1])
                        row['endpoints_source'] = 'da_draft_nov12'
                if d12.get('effective_amount_php') and \
                        d12['effective_amount_php'] != row['amount']:
                    row['amount_da_corrected'] = d12['effective_amount_php']
        rows.append(row)

    for p in hgab:
        tl = p.get('title_locality') or {}
        rows.append({
            'id': p['project_id'],
            'source': 'HGAB',
            'title': p['title'],
            'amount': p['amount_php'],
            'municipality': tl.get('municipality'),
            'province': tl.get('province'),
            'barangay': tl.get('barangay'),
            'endpoints': endpoints_from_points(p.get('points')),
        })

    # Senate second-reading line items: their own titles, amounts (sv),
    # and START/END coords when present.
    for r in senate:
        if r.get('kind') != 'project':
            continue
        title = r.get('senate_title') or r.get('hb_title')
        if not title:
            continue
        muni, prov, brgy = title_locality(title)
        rows.append({
            'id': r['id'],
            'source': 'SENATE',
            'title': title,
            'amount': r.get('sv') or r.get('net'),
            'municipality': muni,
            'province': prov,
            'barangay': brgy,
            'endpoints': endpoints_from_lines(
                r.get('senate_coords') or r.get('hb_coords')),
        })

    # BICAM annex line items: to-title (final) preferred, from-title fallback.
    for r in bicam:
        title = r.get('to_title') or r.get('from_title')
        if not title:
            continue
        muni, prov, brgy = title_locality(title)
        rows.append({
            'id': r['id'],
            'source': 'BICAM',
            'title': title,
            'amount': r.get('to_php') or r.get('from_php'),
            'municipality': muni,
            'province': prov,
            'barangay': brgy,
            'endpoints': endpoints_from_lines(
                r.get('to_coords') or r.get('from_coords')),
            'presence': r.get('presence'),
        })
    return rows


# --------------------------------------------------------------------------
# per-slice scoring
# --------------------------------------------------------------------------
_TRANSFORMERS = {}


def utm_transformer(lng, lat):
    from pyproj import Transformer
    zone = int((lng + 180) // 6) + 1
    epsg = (32600 if lat >= 0 else 32700) + zone
    tr = _TRANSFORMERS.get(epsg)
    if tr is None:
        tr = Transformer.from_crs(4326, epsg, always_xy=True)
        _TRANSFORMERS[epsg] = tr
    return tr


def endpoint_distances_m(geom_deg, s, e):
    """Projected distances (m) from title endpoints to the full alignment.

    Guard: a projected distance can be infinite when the transformer is
    extrapolated far outside its UTM zone (e.g. title endpoints parsed at
    (0,0)). Cap at a large finite value so evidence ints stay bounded."""
    t = utm_transformer(*s)
    gp = shapely_transform(lambda x, y, z=None: t.transform(x, y), geom_deg)
    ds = gp.distance(Point(*t.transform(*s)))
    de = gp.distance(Point(*t.transform(*e)))
    cap = 1e9
    if not (ds == ds) or ds > cap:      # NaN or huge
        ds = cap
    if not (de == de) or de > cap:
        de = cap
    return ds, de


def thin_line(geom):
    """Decimated LineString (or longest part) for STRtree bucketing."""
    lines = list(geom.geoms) if geom.geom_type == 'MultiLineString' else [geom]
    longest = max(lines, key=lambda x: x.length)
    coords = list(longest.coords)
    thin = coords[::DECIMATE]
    if len(thin) < 2:
        thin = [coords[0], coords[-1]]
    return LineString(thin)


def score_candidate(row, meta, dists_m=None):
    """Return (composite_score, evidence). Title uses DA-corrected if any."""
    title = row.get('title_da_corrected') or row['title']
    score = title_similar(title, meta.get('road_name'))
    evidence = {'title_sim': round(score, 3)}
    if row.get('municipality') and meta.get('municipality') and \
            norm(meta['municipality']) == norm(row['municipality']):
        score += 0.25
        evidence['muni_match'] = True
    if row.get('province') and meta.get('province') and \
            norm(meta['province']) == norm(row['province']):
        score += 0.15
        evidence['prov_match'] = True
    if row.get('barangay') and meta.get('barangay') and \
            norm(meta['barangay']) == norm(row['barangay']):
        score += 0.2
        evidence['brgy_match'] = True
    amount = row.get('amount_da_corrected') or row['amount']
    cost = meta.get('estimate_project_cost')
    if amount and cost:
        ratio = min(amount, cost) / max(amount, cost)
        score += 0.15 * ratio
        evidence['cost_ratio'] = round(ratio, 3)
    length_km = meta.get('estimate_road_length')
    if amount and length_km:
        php_m = amount / (length_km * 1000)
        evidence['php_per_m'] = round(php_m, 1)
        if PHPM_LO <= php_m <= PHPM_HI:
            score += 0.10
            evidence['phpm_in_band'] = True
    if meta.get('status') == 'EVALUATED':
        score += 0.05
        evidence['evaluated'] = True
    if dists_m is not None:
        ds, de = dists_m
        evidence['d_start_m'] = int(ds)
        evidence['d_end_m'] = int(de)
        if max(ds, de) <= CONFIRM_M:
            score += 0.35
            evidence['spatial'] = 'confirm'
        elif max(ds, de) <= NEAR_M:
            score += 0.20
            evidence['spatial'] = 'near'
        elif min(ds, de) > FAR_M:
            score -= 0.60
            evidence['spatial'] = 'far_veto'
    return score, evidence


def best_in_slice(row, metas, query_lines, tree):
    """Score a budget row against one province slice; return best or None.

    Spatial distances use the decimated query lines (every 20th vertex) when
    provided — km-scale thresholds are insensitive to 20x decimation on road
    lines, and it avoids projecting 60k-vertex source geometries."""
    s = e = None
    if row['endpoints']:
        s, e = row['endpoints']
    if s and e:
        ps, pe = Point(*s), Point(*e)
        cand = set(tree.query(ps.buffer(QUERY_DEG)).tolist()) \
             & set(tree.query(pe.buffer(QUERY_DEG)).tolist())
        if not cand:
            # endpoints found no spatial neighbour here: fall back to text
            cand = range(len(metas))
    else:
        cand = range(len(metas))
    best = None
    for j in cand:
        meta = metas[j]
        geom = query_lines[j]
        dists = None
        if s and e:
            try:
                dists = endpoint_distances_m(geom, s, e)
            except Exception:
                continue
        score, evidence = score_candidate(row, meta, dists)
        if best is None or score > best['score']:
            best = {
                'score': score,
                'geoagri_id': meta.get('id'),
                'road_name': meta.get('road_name'),
                'province': meta.get('province'),
                'municipality': meta.get('municipality'),
                'status': meta.get('status'),
                'length_km': meta.get('estimate_road_length'),
                'estimate_cost': meta.get('estimate_project_cost'),
                'evidence': evidence,
            }
    return best


def main():
    ap = argparse.ArgumentParser()
    args = ap.parse_args()
    t0 = time.time()

    rows = load_budget_rows()
    src_counts = Counter(r['source'] for r in rows)
    print(f'{len(rows)} budget rows ({dict(src_counts)})', flush=True)

    slice_files = sorted(SLICES.glob('*.geojson'))
    slice_by_prov = {p.stem: p for p in slice_files}          # 'ilocos_norte'
    slice_norm = {norm(p.stem.replace('_', ' ')): p for p in slice_files}

    # map each row to its slice: containment both ways on normalized names
    def slice_for(row):
        prov = row.get('province')
        if not prov:
            return None
        rp = norm(prov)
        for sn, path in slice_norm.items():
            if rp in sn or sn in rp:
                return path
        return None

    rows_by_slice = defaultdict(list)   # slice path -> row indices
    unrouted = []                       # rows to scan across all slices
    for i, row in enumerate(rows):
        path = slice_for(row)
        if path:
            rows_by_slice[path].append(i)
        else:
            unrouted.append(i)
    print(f'routed {len(rows) - len(unrouted)} rows to '
          f'{len(rows_by_slice)} province slices; '
          f'{len(unrouted)} rows scan all', flush=True)

    best_overall = [None] * len(rows)

    def score_slice(path, idxs):
        data = json.loads(path.read_text())
        metas, query_lines = [], []
        for feat in data['features']:
            props = feat.get('properties') or {}
            geo = feat.get('geometry')
            if not geo:
                continue
            try:
                geom = shape(geo)
                if geom.is_empty or geom.length == 0:
                    continue
                query_lines.append(thin_line(geom))
            except Exception:
                continue
            metas.append(props)
        tree = STRtree(query_lines)
        for i in idxs:
            cand_best = best_in_slice(rows[i], metas, query_lines, tree)
            if cand_best is not None and (
                    best_overall[i] is None or
                    cand_best['score'] > best_overall[i]['score']):
                best_overall[i] = cand_best

    for k, (path, idxs) in enumerate(sorted(rows_by_slice.items()), 1):
        score_slice(path, idxs)
        if k % 10 == 0:
            print(f'  {k}/{len(rows_by_slice)} slices … {time.time() - t0:.0f}s',
                  flush=True)

    if unrouted:
        for k, path in enumerate(slice_files, 1):
            score_slice(path, unrouted)
            if k % 20 == 0:
                print(f'  unrouted scan {k}/{len(slice_files)} … '
                      f'{time.time() - t0:.0f}s', flush=True)

    results = []
    for row, best in zip(rows, best_overall):
        verdict = 'none'
        if best:
            ev = best['evidence']
            if best['score'] >= STRONG:
                verdict = 'confirmed'
            elif best['score'] >= POSSIBLE and ev.get('spatial') == 'far_veto':
                verdict = 'demoted'
            elif best['score'] >= POSSIBLE:
                verdict = 'possible'
            elif ev.get('spatial') in ('confirm', 'near'):
                verdict = 'spatial'      # geometry rescue, weak text
        results.append({
            'budget_id': row['id'],
            'source': row['source'],
            'title': row['title'],
            **({'title_da_corrected': row['title_da_corrected']}
               if row.get('title_da_corrected') else {}),
            'amount_php': row.get('amount_da_corrected') or row['amount'],
            'verdict': verdict,
            'match': best,
        })

    counts = Counter(r['verdict'] for r in results)
    by_src = {src: dict(Counter(r['verdict'] for r in results
                                if r['source'] == src))
              for src in sorted({r['source'] for r in results})}
    summary = {
        'rows': len(results),
        'verdicts': dict(counts),
        'by_source': by_src,
        'thresholds': {'confirm_m': CONFIRM_M, 'near_m': NEAR_M,
                       'far_veto_m': FAR_M, 'strong': STRONG,
                       'possible': POSSIBLE,
                       'phpm_band': [PHPM_LO, PHPM_HI]},
        'da_overlay': {
            'nep_rows_with_da_correction': sum(
                1 for r in results if 'title_da_corrected' in r),
        },
        'generated': time.strftime('%Y-%m-%d %H:%M'),
    }
    OUT.write_text(json.dumps({'results': results}, ensure_ascii=False))
    OUT_SUMMARY.write_text(json.dumps(summary, ensure_ascii=False, indent=1))
    print(json.dumps(counts, indent=1))
    print(f'wrote {OUT.name} + summary in {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
