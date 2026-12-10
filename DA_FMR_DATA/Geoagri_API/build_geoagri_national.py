#!/usr/bin/env python3
"""Stage 2 — National GEOAGRI FMR-proposals dataset builder (parquet-based).

Reads geoagri_national.parquet (built once by convert_geoagri_to_parquet.py),
validates and simplifies road alignments in streamed per-region batches,
flags cost outliers, matches proposals to FY2027 NEP / House GAB FMR rows,
and emits web-ready slices:

  geoagri_national_proposals.geojson  full alignments + centroids (simplified)
  geoagri_national_matches.json       NEP/HGAB match table + summary metadata
  geoagri_national_summary.json       national/regional rollup + defect counts

Geometry memory profile: one region at a time (largest ~4.4k rows), never all
37,741 alignments at once. Matching runs on the attributes table only.

Usage:
  python3 build_geoagri_national.py [--parquet PATH]
"""
import argparse
import json
import re
import time
from collections import Counter, defaultdict
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely import from_wkb

BASE = Path(__file__).resolve().parent
REPO = BASE.parent
NEP_PATH = REPO / 'other-analysis' / 'data' / 'nep_fmr_final_dataset.json'
HGAB_PATH = REPO / 'other-analysis' / 'data' / 'hgab_fmr_final_dataset.json'
PARQUET = BASE / 'geoagri_national_pq'   # partitioned: one part per region

PH_LAT = (4.5, 21.5)
PH_LNG = (116.5, 127.0)

COST_MIN, COST_MAX = 1e5, 5e9            # per project
UNIT_MIN, UNIT_MAX = 1e2, 5e5            # ₱ per meter (≡ ₱1e5–₱5e8 / km)
STRONG, POSSIBLE = 1.4, 1.15             # match tiers
SIMP_TOL = 5e-5                          # kept for metadata (unused by decimation)
MAX_VERTS = 400                          # per emitted part (web emission cap)
MAX_PARTS = 12                           # per emitted MultiLineString


# ---------- geometry validation / simplification ----------

def validate_and_decimate(geom, max_verts=400):
    """Validate + decimate raw geometry for web emission.

    Returns (flag, reasons, parts). Uniform vertex decimation is O(n) and
    visually equivalent to simplify at map zooms; GEOS topology-preserving
    simplify is pathologically slow on these dense GPS traces.
    """
    if geom is None or geom.is_empty:
        return 'invalid', ['no_coordinates'], None
    try:
        minx, miny, maxx, maxy = geom.bounds
    except Exception:
        return 'invalid', ['unbounded'], None
    reasons = []
    if minx < PH_LNG[0] or maxx > PH_LNG[1] or miny < PH_LAT[0] or maxy > PH_LAT[1]:
        geoms = list(geom.geoms) if geom.geom_type.startswith('Multi') else [geom]
        n_out = n_in = 0
        for part in geoms:
            px, py = part.xy
            for x, y in zip(px, py):
                if not (PH_LAT[0] <= y <= PH_LAT[1]
                        and PH_LNG[0] <= x <= PH_LNG[1]):
                    n_out += 1
                else:
                    n_in += 1
        if n_out and not n_in:
            reasons.append('outside_ph_bbox')
        elif n_out:
            reasons.append('partial_outside_ph')
    span = max(maxx - minx, maxy - miny)
    if span < 1e-5:
        reasons.append('collapsed_geometry')
    if 'outside_ph_bbox' in reasons or 'collapsed_geometry' in reasons:
        return 'invalid', reasons, None

    geoms = list(geom.geoms) if geom.geom_type.startswith('Multi') else [geom]
    drop_outside = 'partial_outside_ph' in reasons
    out_parts = []
    for part in geoms:
        coords = list(part.coords)
        if drop_outside:
            coords = [(x, y) for x, y in coords
                      if PH_LAT[0] <= y <= PH_LAT[1]
                      and PH_LNG[0] <= x <= PH_LNG[1]]
        if len(coords) < 2:
            continue
        if len(coords) > max_verts:
            step = (len(coords) - 1) / (max_verts - 1)
            coords = [coords[0]] \
                + [coords[int(step * k)] for k in range(1, max_verts - 1)] \
                + [coords[-1]]
        out_parts.append([(round(x, 6), round(y, 6)) for x, y in coords])
    if not out_parts:
        return 'invalid', ['no_valid_parts_after_filter'], None
    if len(out_parts) > MAX_PARTS:
        out_parts = out_parts[:MAX_PARTS - 1] + [out_parts[-1]]
        reasons.append('parts_capped')
    flag = 'valid' if not reasons else 'suspect'
    return flag, reasons, out_parts


def thin_part(part, cap=MAX_VERTS):
    """Uniform decimation (kept for external callers/tests)."""
    if len(part) <= cap:
        return part
    step = (len(part) - 1) / (cap - 1)
    return [part[0]] + [part[int(step * k)] for k in range(1, cap - 1)] + [part[-1]]


# ---------- normalization / scoring (ported from enrichment builder) ----------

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


def score_candidate(title, municipality, province, barangay, amount, cand):
    score = title_similar(title, cand.get('road_name'))
    if municipality and cand.get('municipality') \
            and norm(cand['municipality']) == norm(municipality):
        score += 0.25
    if province and cand.get('province') \
            and norm(cand['province']) == norm(province):
        score += 0.15
    if barangay and cand.get('barangay') \
            and norm(cand['barangay']) == norm(barangay):
        score += 0.2
    cost = cand.get('estimate_project_cost')
    if amount and cost:
        score += 0.15 * (min(amount, cost) / max(amount, cost))
    return score


def tiered(score):
    if score >= STRONG:
        return 'strong'
    if score >= POSSIBLE:
        return 'possible'
    return None


def parse_locality(p):
    tl = p.get('title_locality')
    if isinstance(tl, str):
        try:
            import ast
            tl = ast.literal_eval(tl)
        except (ValueError, SyntaxError):
            tl = {}
    return tl or {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--parquet', type=Path, default=PARQUET)
    args = ap.parse_args()

    t0 = time.time()

    # ---------- attributes-only read for matching/rollups ----------
    # Partitioned dataset: read attribute columns from every part, skip geometry.
    import pyarrow.parquet as pq
    if args.parquet.is_dir():
        part_files = sorted(args.parquet.glob('*.parquet'))
    else:
        part_files = [args.parquet]
    keep = ['id', 'road_name', 'road_width', 'estimate_road_length',
            'estimate_project_cost', 'status', 'region', 'reg_short_name',
            'district', 'province', 'municipality', 'barangay', 'region_dir']
    frames = []
    for pf_path in part_files:
        schema_names = pq.ParquetFile(pf_path).schema_arrow.names
        cols = [c for c in keep if c in schema_names]
        frames.append(pq.read_table(pf_path, columns=cols).to_pandas())
    attrs = pd.concat(frames, ignore_index=True)
    print(f'attributes: {len(attrs):,} rows from {len(part_files)} parts  '
          f'({time.time() - t0:.0f}s)')

    # ---------- cost sanity flags ----------
    cost = attrs['estimate_project_cost']
    length = attrs['estimate_road_length']
    # length is stored in km; unit cost is ₱ per meter
    unit = cost / (length.clip(lower=0.1) * 1000)
    flags = pd.Series(None, dtype='object', index=attrs.index)
    flags[cost.isna()] = 'cost_missing'
    flags[(cost.notna()) & ((cost > COST_MAX) | (unit > UNIT_MAX))] = 'cost_outlier_high'
    low = (cost.notna()) & (cost < COST_MIN)
    flags[low & flags.isna()] = 'cost_outlier_low'
    lowu = (cost.notna()) & (unit < UNIT_MIN)
    flags[lowu & flags.isna()] = 'unit_cost_outlier_low'
    attrs['cost_flag'] = flags

    # ---------- load NEP / HGAB ----------
    nep = json.loads(NEP_PATH.read_text())['projects']
    hgab = json.loads(HGAB_PATH.read_text())['projects']
    hgab_by_title = defaultdict(list)
    for h in hgab:
        hgab_by_title[norm(h['title'])].append(h)

    # ---------- index proposals by locality ----------
    idx_pair = defaultdict(list)
    idx_muni = defaultdict(list)
    for row in attrs.itertuples(index=False):
        key_m = norm(getattr(row, 'municipality', None))
        if not key_m:
            continue
        cand = {
            'id': row.id, 'road_name': row.road_name,
            'status': row.status,
            'municipality': row.municipality, 'province': row.province,
            'barangay': row.barangay,
            'estimate_project_cost': row.estimate_project_cost
            if pd.notna(row.estimate_project_cost) else None,
            'estimate_road_length': row.estimate_road_length
            if pd.notna(row.estimate_road_length) else None,
        }
        idx_pair[(key_m, norm(getattr(row, 'province', None)))].append(cand)
        idx_muni[key_m].append(cand)

    def best_match(title, muni, prov, brgy, amount):
        cands = idx_pair.get((norm(muni), norm(prov))) if (muni and prov) else None
        if not cands:
            cands = idx_muni.get(norm(muni)) if muni else None
        if not cands:
            return None, 0.0
        best, best_score = None, 0.0
        for c in cands:
            s = score_candidate(title, muni, prov, brgy, amount, c)
            if s > best_score:
                best, best_score = c, s
        return best, best_score

    # ---------- match NEP -> proposals ----------
    matches = []
    for proj in nep:
        loc = parse_locality(proj)
        muni, prov, brgy = loc.get('municipality'), loc.get('province'), loc.get('barangay')
        try:
            amount = float(proj.get('amount_php'))
        except (TypeError, ValueError):
            amount = None
        best, score = best_match(proj['title'], muni, prov, brgy, amount)
        tier = tiered(score)
        m = {
            'nep_id': proj['project_id'],
            'nep_title': proj['title'],
            'nep_amount': amount,
            'municipality': muni,
            'province': prov,
            'geoagri_id': best['id'] if best else None,
            'geoagri_road_name': best['road_name'] if best else None,
            'geoagri_status': best['status'] if best else None,
            'geoagri_estimate_cost': best['estimate_project_cost'] if best else None,
            'geoagri_length_km': best['estimate_road_length'] if best else None,
            'match_score': round(score, 3) if best else None,
            'match_tier': tier,
        }
        twins = hgab_by_title.get(norm(proj['title']), [])
        if twins:
            m['hgab_ids'] = [t['project_id'] for t in twins]
            try:
                m['hgab_amounts'] = [float(t['amount_php']) for t in twins]
            except (TypeError, ValueError):
                pass
        matches.append(m)

    tier_counts = Counter(m['match_tier'] for m in matches if m['match_tier'])

    # ---------- HGAB-only rows ----------
    nep_titles = {norm(p['title']) for p in nep}
    hgab_only = [h for h in hgab if norm(h['title']) not in nep_titles]
    hgab_matches = []
    for proj in hgab_only:
        loc = parse_locality(proj)
        try:
            amount = float(proj.get('amount_php'))
        except (TypeError, ValueError):
            amount = None
        tail = [t.strip() for t in re.split(r'[,()]', proj['title']) if t.strip()]
        brgy_hint = tail[-3] if len(tail) >= 3 else None
        muni = loc.get('municipality') or (tail[-2] if len(tail) >= 2 else None)
        prov = loc.get('province') or (tail[-1] if len(tail) >= 1 else None)
        brgy = loc.get('barangay') or brgy_hint
        best, score = best_match(proj['title'], muni, prov, brgy, amount)
        tier = tiered(score)
        hgab_matches.append({
            'hgab_id': proj['project_id'],
            'hgab_title': proj['title'],
            'hgab_amount': amount,
            'geoagri_id': best['id'] if best else None,
            'geoagri_road_name': best['road_name'] if best else None,
            'match_score': round(score, 3) if best else None,
            'match_tier': tier,
        })

    hgab_tier_counts = Counter(m['match_tier'] for m in hgab_matches if m['match_tier'])
    matched_ids = {m['geoagri_id'] for m in matches if m['geoagri_id']}
    matched_ids |= {m['geoagri_id'] for m in hgab_matches if m.get('geoagri_id')}

    print(f'matching done  ({time.time() - t0:.0f}s): '
          f'NEP strong={tier_counts["strong"]} possible={tier_counts["possible"]} | '
          f'HGAB-only strong={hgab_tier_counts["strong"]} '
          f'possible={hgab_tier_counts["possible"]}')

    # ---------- region rollup ----------
    sane_mask = attrs['cost_flag'].isna()
    def _sum(rows, field):
        return float(rows[field].dropna().sum())

    region_rows = []
    for (region,), rows in attrs.groupby(['region' if 'region' in attrs.columns
                                          else 'region_dir']):
        ok = rows[rows['cost_flag'].isna()]
        region_rows.append({
            'region': region,
            'proposals': int(len(rows)),
            'cost_outliers': int(rows['cost_flag'].notna().sum()),
            'cost_total_clean': _sum(ok, 'estimate_project_cost'),
            'length_km_clean': _sum(ok, 'estimate_road_length'),
        })

    summary = {
        'built_at': time.strftime('%Y-%m-%d %H:%M'),
        'source': 'LGU FMR PROPOSALS_11062026 (17-region GEOAGRI shapefile export)',
        'parquet': str(args.parquet),
        'proposals_total': int(len(attrs)),
        'cost_flag_counts': {k: int(v) for k, v in
                             attrs['cost_flag'].value_counts().items()},
        'cost_total_clean': _sum(attrs[sane_mask], 'estimate_project_cost'),
        'length_km_clean': _sum(attrs[sane_mask], 'estimate_road_length'),
        'nep_rows': len(nep),
        'nep_matched': int(sum(tier_counts.values())),
        'nep_matched_strong': int(tier_counts['strong']),
        'nep_matched_possible': int(tier_counts['possible']),
        'nep_matched_amount_strong': float(sum(
            m['nep_amount'] or 0 for m in matches if m['match_tier'] == 'strong')),
        'nep_matched_amount_all_tiers': float(sum(
            m['nep_amount'] or 0 for m in matches if m['match_tier'])),
        'hgab_only_rows': len(hgab_only),
        'hgab_only_matched': int(sum(hgab_tier_counts.values())),
        'geoagri_ids_matched_to_budget': len(matched_ids),
        'thresholds': {'strong': STRONG, 'possible': POSSIBLE,
                       'simplify_tolerance_deg': SIMP_TOL,
                       'cost_bounds': [COST_MIN, COST_MAX],
                       'unit_cost_bounds': [UNIT_MIN, UNIT_MAX],
                       'max_verts_per_part': MAX_VERTS},
    }

    (BASE / 'geoagri_national_matches.json').write_text(json.dumps({
        'metadata': summary, 'nep_matches': matches,
        'hgab_only_matches': hgab_matches}, indent=1))
    (BASE / 'geoagri_national_summary.json').write_text(json.dumps(
        {'metadata': summary, 'regions': region_rows}, indent=1))
    print('matches + summary written')

    # ---------- geometry pass, streamed per-region part ----------
    # part_files already collected in the attributes read above.
    # Parts store raw geometry as WKB bytes in `geom_wkb` — decode in Arrow
    # record batches (batch_size rows at a time) so peak RSS stays flat even
    # for the 1.2 GB CAR part. Features stream straight to disk as JSON lines
    # (one Feature per line), never accumulated in a Python list.
    from shapely import from_wkb
    print(f'geometry pass: {len(part_files)} part(s)')

    out_path = BASE / 'geoagri_national_proposals.jsonl'
    n_features = 0
    flags_all = Counter()
    reasons_all = Counter()
    props_by_id = attrs.set_index('id')
    BATCH = 1000
    with out_path.open('w') as fout:
        for pf_path in part_files:
            t_geo = time.time()
            n_part = 0
            pf = pq.ParquetFile(pf_path)
            for batch in pf.iter_batches(batch_size=BATCH,
                                         columns=['id', 'geom_wkb']):
                ids = batch.column('id').to_pylist()
                wkbs = batch.column('geom_wkb').to_pylist()
                for gid, wkb in zip(ids, wkbs):
                    geom = from_wkb(wkb) if wkb is not None else None
                    flag, reasons, parts = validate_and_decimate(geom)
                    flags_all[flag] += 1
                    for r in reasons:
                        reasons_all[r] += 1
                    n_part += 1
                    if not parts:
                        continue
                    try:
                        a = props_by_id.loc[gid]
                    except KeyError:
                        continue
                    props = {
                        'feature_role': 'alignment',
                        'id': int(gid),
                        'road_name': a['road_name'],
                        'status': a['status'],
                        'road_width': None if pd.isna(a['road_width']) else float(a['road_width']),
                        'estimate_road_length': None if pd.isna(a['estimate_road_length'])
                        else float(a['estimate_road_length']),
                        'estimate_project_cost': None if pd.isna(a['estimate_project_cost'])
                        else float(a['estimate_project_cost']),
                        'cost_flag': None if pd.isna(a['cost_flag']) else a['cost_flag'],
                        'region': a['region'],
                        'reg_short_name': a['reg_short_name'],
                        'district': a['district'],
                        'province': a['province'],
                        'municipality': a['municipality'],
                        'barangay': a['barangay'],
                        'geometry_flag': flag,
                        'geometry_reasons': reasons,
                        'matched_to_budget': gid in matched_ids,
                    }
                    fout.write(json.dumps({
                        'type': 'Feature',
                        'geometry': {'type': 'MultiLineString',
                                     'coordinates': parts},
                        'properties': props,
                    }, separators=(',', ':')) + '\n')
                    n_features += 1
                    xs = [p[0] for part in parts for p in part]
                    ys = [p[1] for part in parts for p in part]
                    cp = dict(props)
                    cp['feature_role'] = 'centroid'
                    fout.write(json.dumps({
                        'type': 'Feature',
                        'geometry': {'type': 'Point',
                                     'coordinates': [
                                         round(sum(xs) / len(xs), 7),
                                         round(sum(ys) / len(ys), 7)]},
                        'properties': cp,
                    }, separators=(',', ':')) + '\n')
                    n_features += 1
            print(f'  {pf_path.stem}: {n_part:,} geoms in {time.time() - t_geo:.0f}s '
                  f'({n_features:,} features written)', flush=True)

    summary['geometry_flags'] = dict(flags_all)
    summary['geometry_reasons'] = dict(reasons_all)
    summary['features_emitted'] = n_features
    # rewrite summary/matches metadata with the geometry pass results included
    (BASE / 'geoagri_national_summary.json').write_text(json.dumps(
        {'metadata': summary, 'regions': region_rows}, indent=1))
    (BASE / 'geoagri_national_matches.json').write_text(json.dumps({
        'metadata': summary, 'nep_matches': matches,
        'hgab_only_matches': hgab_matches}, indent=1))
    print(f'geometry flags: {dict(flags_all)}')
    print(f'features written: {n_features:,}; jsonl '
          f'{out_path.stat().st_size / 1e6:.1f} MB')
    print(f'TOTAL {time.time() - t0:.0f}s')


if __name__ == '__main__':
    main()
