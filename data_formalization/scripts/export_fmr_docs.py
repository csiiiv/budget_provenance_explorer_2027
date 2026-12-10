#!/usr/bin/env python3
"""Cross-check the FMR budget chains against the DA validation reports.

Walks the retained validation-report drop (REVISED NEP 2027 - VALIDATION
REPORTS), inventories every PDF, extracts the first-page basic-information
fields where a text layer exists, and matches each report to the FY2027 FMR
project chains by region and normalized title similarity. The output bundle is served as
web/public/data/fmr-docs.json for the FMR_docs.html page.

Matching is filename/OCR-title based and evidence-graded: strong, weak,
review or unmatched. Work-type modifiers (Construction / Concreting /
Improvement / …) are inventoried and stripped before scoring: when only the
modifier differs and the remaining locality tokens match, the pair is an
exact/strong match. Location identity is the primary signal. A missing match
is not proof that a report or chain is missing; it only means no qualifying
title match was found in this drop.

Usage:
    python3 data_formalization/scripts/export_fmr_docs.py
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

try:
    import pdfplumber
except ImportError:  # pragma: no cover - extraction degrades gracefully
    pdfplumber = None

REPO = Path(__file__).resolve().parents[2]
DROP = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'REVISED NEP 2027 - VALIDATION REPORTS'
DRIVE_URL = 'https://drive.google.com/drive/folders/1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_?usp=sharing'
DRIVE_MANIFEST = REPO / 'DA_FMR_DATA' / 'VALIDATION_REPORTS' / 'drive_manifest.json'
PROJECTS = REPO / 'web' / 'public' / 'data' / 'fmr' / 'projects.json'
OUT = REPO / 'web' / 'public' / 'data' / 'fmr-docs.json'

MAX_PAGE_BYTES = 4000

# Leading metadata prefixes used by some regional folders in filenames
# (e.g. "20250613105952-SOR-1ST-", "3RD-", "Revalidation_").
CODE_PREFIX_RE = re.compile(r'^[A-Z]{2,4}\s?\d*\s*[-_]\s*')
LEADING_META_RE = re.compile(
    r'^(?:\d{8,14}\s*[-_]\s*|\d+(?:st|nd|rd|th)\s*[-_]\s*|revalidation\s*[-_:]\s*|\d+[.)]\s*)',
    re.I,
)
# Trailing metadata suffixes in filenames (copy numbers, double extensions,
# district/length/VR-code tags like "(1)", ".docx", "_15KM", "_001", "_FMR VR ...").
TRAILING_META_RE = re.compile(
    r'(?:\s*\(\d+\)|\.(?:docx?|xlsx?)|_+\s*\d+(?:st|nd|rd|th)\s+district(?=[\s_]|$).*|_+\s*\d+(?:km|m)?|_+\s*fmr\s+vr\b.*)$',
    re.I,
)
DISTRICT_FOLDER_RE = re.compile(r'^(?:district\s*\d+|\d+(?:st|nd|rd|th)\s+district)$', re.I)

# Work-type modifiers that describe *how* the road work is labeled, not
# *where*. Canonical forms are stripped from title tokens before scoring so
# Construction↔Concreting (and the rarer Improvement / Rehab / Upgrade /
# Paving / Widening / Repair swaps) with the same locality count as an
# exact/strong match. Aliases collapse abbreviations and gerunds.
WORK_TYPE_MODIFIERS = {
    'construction': ('construction', 'constructing', 'construct', 'con'),
    'concreting': ('concreting', 'concrete', 'conc'),
    'rehabilitation': ('rehabilitation', 'rehabilitating', 'rehab'),
    'improvement': ('improvement', 'improving', 'improve'),
    'upgrading': ('upgrading', 'upgrade'),
    'reconstruction': ('reconstruction', 'reconstructing', 'reconstruct'),
    'paving': ('paving', 'pave'),
    'widening': ('widening', 'widen'),
    'repair': ('repair', 'repairing'),
}
WORK_TYPE_ALIAS = {
    alias: canonical
    for canonical, aliases in WORK_TYPE_MODIFIERS.items()
    for alias in aliases
}
# Longest-first so "reconstruction" wins over "construction" substrings when
# scanning a leading phrase for extract_work_type.
WORK_TYPE_ALIAS_TOKENS = tuple(sorted(WORK_TYPE_ALIAS, key=len, reverse=True))

STOPWORDS = {
    'the', 'of', 'and', 'to', 'brgy', 'brgys', 'brggy', 'sitio', 'purok', 'prk', 'fmr',
    'road', 'farm', 'to', 'market', 'phase', 'i', 'ii', 'iii', 'iv', 'v',
    'project', 'new', 'street', 'st', 'sto', 'nino', 'city', 'province',
    'municipality', 'barangay',
    *WORK_TYPE_ALIAS,  # every modifier alias is ignored for locality matching
}

TITLE_JUNK_RE = re.compile(r'[^a-z0-9]+')

REGION_TO_ROMAN = {
    'CAR': 'CAR', 'NIR': 'NIR', 'R1': 'I', 'R2': 'II', 'R3': 'III',
    'R4A': 'IVA', 'R4B': 'IVB', 'R5': 'V', 'R6': 'VI', 'R7': 'VII',
    'R8': 'VIII', 'R9': 'IX', 'R10': 'X', 'R11': 'XI', 'R12': 'XII',
    'R13': 'XIII',
}


def norm_title(text: str) -> str:
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return TITLE_JUNK_RE.sub(' ', text.lower()).strip()


def tokens(text: str) -> list[str]:
    """Locality tokens only — work-type modifiers are STOPWORDS and drop out.

    So "Concreting of Brgy. X FMR, Y" and "Construction of Brgy. X FMR, Y"
    produce the same token list. That is intentional: location identity is
    the match signal; the modifier is recorded separately via extract_work_type.
    """
    normalized = re.sub(r'\bleading to\b', 'to', norm_title(text))
    normalized = re.sub(r'\bsanta\b', 'sta', normalized)
    return [t for t in normalized.split() if t and t not in STOPWORDS]


def title_forms(text: str) -> tuple[tuple[str, ...], set[str]]:
    words = tuple(dict.fromkeys(tokens(text)))
    return words, set(words)


def extract_work_type(text: str) -> str | None:
    """Leading work-type modifier(s) from a title, as a canonical label.

    Returns a single canonical form (`construction`, `concreting`, …), a
    `+`-joined compound when the title opens with two modifiers
    (`concreting+rehabilitation`), or None when no recognized modifier leads.
    """
    words = norm_title(text).split()
    found: list[str] = []
    i = 0
    while i < len(words) and len(found) < 2:
        word = words[i]
        if word in WORK_TYPE_ALIAS:
            found.append(WORK_TYPE_ALIAS[word])
            i += 1
            # skip glue tokens between compound modifiers
            while i < len(words) and words[i] in {'and', 'or', 'of', 'the', 'with'}:
                i += 1
            continue
        if found:
            break  # already captured a leading modifier; stop at first locality word
        break
    if not found:
        return None
    # Preserve order, drop duplicate canonicals (Construction&Construction)
    seen: list[str] = []
    for item in found:
        if item not in seen:
            seen.append(item)
    return '+'.join(seen)


def clean_title_source(text: str) -> str:
    s = (text or '').strip()
    while True:
        nxt = CODE_PREFIX_RE.sub('', s).strip()
        nxt = LEADING_META_RE.sub('', nxt).strip()
        nxt = TRAILING_META_RE.sub('', nxt).strip()
        if nxt == s:
            return s
        s = nxt


def filename_title(path: Path) -> str:
    return clean_title_source(path.stem)


def extract_page1(path: Path) -> str:
    if pdfplumber is None:
        return ''
    try:
        with pdfplumber.open(path) as pdf:
            return (pdf.pages[0].extract_text() or '')[:MAX_PAGE_BYTES]
    except Exception:
        return ''


def drive_dates() -> dict[str, dict]:
    """Join the Drive manifest on drop-relative path for per-file dates.

    Returns {drop_rel_path: {'drive_last_modified': …, 'drive_bytes': …,
    'drive_id': …}}. Local-only files (no manifest row) simply miss.
    """
    if not DRIVE_MANIFEST.is_file():
        return {}
    manifest = json.loads(DRIVE_MANIFEST.read_text())
    return {
        row['path']: {
            'drive_last_modified': row.get('last_modified'),
            'drive_bytes': row.get('bytes'),
            'drive_id': row.get('drive_id'),
        }
        for row in manifest.get('files', [])
    }


COST_RE = re.compile(
    r'(?:ESTIMATED PROJECT COST|Estimated Cost of the Project|ESTIMATED COST(?: OF THE PROJECT)?)[^\d]*'
    r'([\d,]+\.\d{2})', re.I)
LENGTH_RE = re.compile(
    r'(?:PROJECT LENGTH|Estimated Road Length|ESTIMATED LENGTH)[^\d]*([\d.]+)\s*(?:kms?|km|kilometers?)', re.I)
NAME_RE = re.compile(r'(?:NAME OF PROJECT|Name of Project)\s*:?\s*(.+)')
COORD_RE = re.compile(r'(?:START|Start)\s*[\s:]*([\d.]+)\s+([\d.]+)\s*(?:END|End)?\s*[\s:]*([\d.]+)?\s+([\d.]+)?', re.I)


def parse_fields(text: str) -> dict:
    fields = {}
    if not text:
        return fields
    m = NAME_RE.search(text)
    if m and len(m.group(1).strip()) > 4:
        fields['title'] = m.group(1).strip()[:300]
    m = COST_RE.search(text)
    if m:
        try:
            fields['amount'] = float(m.group(1).replace(',', ''))
        except ValueError:
            pass
    m = LENGTH_RE.search(text)
    if m:
        try:
            fields['length_km'] = float(m.group(1))
        except ValueError:
            pass
    m = COORD_RE.search(text)
    if m and m.group(1) and m.group(2):
        try:
            fields['start'] = [float(m.group(1)), float(m.group(2))]
            if m.group(3) and m.group(4):
                fields['end'] = [float(m.group(3)), float(m.group(4))]
        except ValueError:
            pass
    return fields


def match_grade(score: float) -> str:
    if score >= 0.75:
        return 'strong'
    if score >= 0.55:
        return 'weak'
    return 'review'


def title_score(report: set[str], project: set[str]) -> float:
    exact = report & project
    if not exact:
        return 0.0
    # Require an exact anchor before allowing spelling variants. Match each
    # remaining token at most once so repeated locality clues cannot inflate scores.
    variants = []
    for left in report - exact:
        for right in project - exact:
            if min(len(left), len(right)) >= 5 and left.isalpha() and right.isalpha():
                similarity = SequenceMatcher(None, left, right).ratio()
                if similarity >= 0.80:
                    variants.append((similarity, left, right))
    matched_report = set(exact)
    matched_project = set(exact)
    total = len(exact)
    for similarity, left, right in sorted(variants, reverse=True):
        if left in matched_report or right in matched_project:
            continue
        matched_report.add(left)
        matched_project.add(right)
        total += similarity
    return total / len(report)


def amount_matches(amount: float, project_m: float) -> bool:
    if not amount or project_m is None:
        return False
    return abs(amount / 1e6 - project_m) <= 0.05


def stage_titles(project: dict) -> list[str]:
    revision = project.get('da_revision') or {}
    seen = set()
    titles = []
    for candidate in (
        (project.get('restated_by') or {}).get('title'),
        (project.get('senate') or {}).get('senate_title'),
        (revision.get('da12') or {}).get('title'),
        (project.get('da12') or {}).get('title'),
        (revision.get('da5') or {}).get('title'),
        (project.get('da5') or {}).get('title'),
        project.get('title'),
        (project.get('nep') or {}).get('title'),
    ):
        if candidate and str(candidate).strip():
            cleaned = str(candidate).strip()
            if cleaned not in seen:
                seen.add(cleaned)
                titles.append(cleaned)
    return titles


def project_amounts(project: dict) -> dict:
    revision = project.get('da_revision') or {}
    values = {
        'NEP': (project.get('nep') or {}).get('amount_m'),
        'HGAB': project.get('house_m'),
        'DA Nov 5': (revision.get('da5') or project.get('da5') or {}).get('proposed_m'),
        'DA Nov 12': (revision.get('da12') or project.get('da12') or {}).get('proposed_m'),
        'Senate': (project.get('restated_by') or project.get('senate') or {}).get('sv_m'),
    }
    return {stage: value for stage, value in values.items() if value and value > 0}


def report_locality(titles: list[str], folder: str, provinces: set[str], known_places: set) -> tuple[set, set]:
    places = set()
    folder_name = norm_title(folder).removesuffix(' province')
    if re.fullmatch(r'zdn(?: .+)?', folder_name):
        folder_name = 'zamboanga del norte'
    elif folder_name == 'zds':
        folder_name = 'zamboanga del sur'
    if folder_name in provinces:
        places.add(folder_name)
    municipalities = set()
    for title in titles:
        parts = [norm_title(part) for part in title.split(',')]
        if len(parts) >= 2 and parts[-1] in provinces:
            places.add(parts[-1])
            if len(parts) >= 3 and (parts[-1], parts[-2]) in known_places:
                municipalities.add((parts[-1], parts[-2]))
    return places, municipalities


def ph_point(pair):
    if not pair or len(pair) != 2:
        return None
    for lat, lon in (pair, pair[::-1]):
        if 4 <= lat <= 22 and 116 <= lon <= 128:
            return lat, lon
    return None


def project_endpoints(lines):
    points = {}
    for line in lines or []:
        match = re.fullmatch(r'\s*(start|end)\s*:\s*(\d+\.\d+)\s*,\s*(\d+\.\d+)\s*', line, re.I)
        if not match or match[1].lower() in points:
            return None
        points[match[1].lower()] = ph_point([float(match[2]), float(match[3])])
    if points.get('start') and points.get('end'):
        return points['start'], points['end']
    return None


def distance_m(a, b):
    scale = math.cos(math.radians((a[0] + b[0]) / 2))
    return 111_195 * math.hypot(a[0] - b[0], (a[1] - b[1]) * scale)


def contextual_evidence(project, amount, locality, endpoints):
    provinces, municipalities = locality
    province, municipal = project['_place']
    amounts = project['_amounts']
    matches = [stage for stage, value in amounts.items() if amount_matches(amount, value)]
    evidence = {'region': project['region']}
    boost = penalty = 0.0
    if amount and amounts:
        evidence['amount'] = 'agrees' if matches else 'differs'
        evidence['amount_stages'] = matches
        boost += 0.08 if matches else 0
        penalty += 0 if matches else 0.04
    if len(provinces) == 1 and province:
        if province in provinces:
            municipal_clues = {name for prov, name in municipalities if prov == province}
            if municipal in municipal_clues:
                evidence['locality'] = 'municipality matches'
                boost += 0.08
            elif municipal and len(municipal_clues) == 1:
                evidence['locality'] = 'municipality differs'
                penalty += 0.08
            else:
                evidence['locality'] = 'province matches'
                boost += 0.04
        else:
            evidence['locality'] = 'province differs'
            penalty += 0.12
    if endpoints and project['_endpoints']:
        distance = min(
            max(distance_m(endpoints[0], start), distance_m(endpoints[1], end))
            for pair in project['_endpoints'] for start, end in (pair, pair[::-1])
        )
        evidence['endpoint_distance_m'] = round(distance)
        if distance <= 100:
            boost += 0.15
        elif distance > 1000:
            penalty += 0.15
    return evidence, boost, penalty


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--min-score', type=float, default=0.40,
                        help='Minimum match score for a candidate (default: 0.40)')
    args = parser.parse_args()
    if not 0 < args.min_score <= 1:
        parser.error('--min-score must be greater than 0 and at most 1')
    if not PROJECTS.exists():
        print(f'FMR projects bundle missing: {PROJECTS}', file=sys.stderr)
        print('Run export_web.py --program fmr first.', file=sys.stderr)
        return 2
    if not DROP.exists():
        print(f'Validation-report drop missing: {DROP}', file=sys.stderr)
        return 2

    projects = json.loads(PROJECTS.read_text())
    paired_insertions = {(p.get('restated_by') or {}).get('id') for p in projects}
    projects = [p for p in projects if p['id'] not in paired_insertions]
    for p in projects:
        all_titles = stage_titles(p)
        p['_latest_title'] = all_titles[0] if all_titles else ''
        p['_titles'] = [title_forms(t) for t in all_titles]
        p['_region'] = p.get('region')
        p['_place'] = norm_title(p.get('province')), norm_title(p.get('municipality'))
        p['_amounts'] = project_amounts(p)
        drafts = [p.get(stage) or {} for stage in ('da5', 'da12')]
        drafts.extend(((p.get('da_revision') or {}).get(stage) or {}) for stage in ('da5', 'da12'))
        p['_endpoints'] = [pair for lines in (
            (p.get('nep') or {}).get('coords'), p.get('house_coords'),
            (p.get('restated_by') or {}).get('to_coords'), (p.get('senate') or {}).get('senate_coords'),
            *(draft.get('to_coords') for draft in drafts),
        ) if (pair := project_endpoints(lines))]
    provinces = {p['_place'][0] for p in projects if p['_place'][0]}
    known_places = {p['_place'] for p in projects if all(p['_place'])}
    by_region = {}
    for p in projects:
        by_region.setdefault(p['_region'], []).append(p)

    reports = []
    # Case-insensitive PDF glob: the drop contains .pdf and .PDF extensions
    # (53 files used to be skipped by the case-sensitive pattern).
    pdfs = sorted(p for p in DROP.rglob('*')
                  if p.is_file() and p.suffix.casefold() == '.pdf')
    drive_meta = drive_dates()
    for pdf in pdfs:
        rel = pdf.relative_to(REPO).as_posix()
        rel_parts = pdf.relative_to(DROP).parts
        region_folder = rel_parts[0].strip().upper()
        province = rel_parts[1] if len(rel_parts) > 2 else None
        parent_folder = rel_parts[-2] if len(rel_parts) > 3 else None
        title = filename_title(pdf)
        text = extract_page1(pdf)
        fields = parse_fields(text)
        drop_rel = pdf.relative_to(DROP).as_posix()
        report = {
            'id': 'vr:' + hashlib.sha1(rel.encode()).hexdigest()[:10],
            'title': title,
            'region_folder': region_folder,
            'province_folder': province,
            'pages': None,
            'has_text': bool(text),
            'sha256': None,
            'path': rel,
        }
        if (meta := drive_meta.get(drop_rel)) is not None:
            report['drive_last_modified'] = meta['drive_last_modified']
            report['drive_id'] = meta['drive_id']
        if pdfplumber is not None:
            try:
                with pdfplumber.open(pdf) as doc:
                    report['pages'] = len(doc.pages)
            except Exception:
                pass
        if 'title' in fields:
            report['ocr_title'] = fields['title']
        if 'amount' in fields:
            report['amount'] = fields['amount']
        if 'length_km' in fields:
            report['length_km'] = fields['length_km']
        if 'start' in fields:
            report['coords'] = {'start': fields['start'], 'end': fields.get('end')}
        title_candidates = [
            title,
            fields.get('title', ''),
        ]
        if parent_folder and not DISTRICT_FOLDER_RE.match(parent_folder.strip()) and len(tokens(parent_folder)) >= 3:
            title_candidates.append(clean_title_source(parent_folder))
        title_sources = [text for text in title_candidates if text]
        report_titles = [title_forms(text) for text in title_sources]
        # Prefer OCR project name for work-type when present; else filename.
        report_work = next(
            (wt for src in title_sources if (wt := extract_work_type(src))),
            None,
        )
        if report_work:
            report['work_type'] = report_work
        locality = report_locality(title_sources, province, provinces, known_places)
        start, end = ph_point(fields.get('start')), ph_point(fields.get('end'))
        endpoints = (start, end) if start and end else None
        report['token_count'] = len(report_titles[0][0]) if report_titles else 0

        candidates = []
        pool = by_region.get(REGION_TO_ROMAN.get(region_folder), [])
        for p in pool:
            # Token equality after stripping modifiers = location match.
            # Construction↔Concreting (etc.) with the same barangay/municipality
            # tokens therefore counts as exact/strong.
            exact = any(query and query == alias for query, _ in report_titles
                        for alias, _ in p['_titles'])
            name_score = 1.0 if exact else max((
                title_score(query, alias) for _, query in report_titles
                for _, alias in p['_titles']
            ), default=0)
            if not name_score:
                continue
            evidence, boost, penalty = contextual_evidence(p, fields.get('amount'), locality, endpoints)
            project_work = extract_work_type(p['_latest_title'])
            if exact and report_work and project_work and report_work != project_work:
                # Same locality tokens; only the work-type verb differs.
                evidence = {**evidence, 'modifier_only': True,
                            'report_work_type': report_work,
                            'project_work_type': project_work}
            score = name_score * (1 - penalty) + (1 - name_score) * boost
            if score < args.min_score:
                continue
            candidate = {
                'project_id': p['id'],
                'title': p['_latest_title'],
                'region': p.get('region'),
                'type': p.get('type'),
                'house_m': p.get('house_m'),
                'nep_m': (p.get('nep') or {}).get('amount_m') if isinstance(p.get('nep'), dict) else None,
                'score': round(score, 3),
                'grade': 'strong' if exact else match_grade(score),
                'exact_title': exact,
                'title_score': round(name_score, 3),
                'evidence': evidence,
                '_context': boost - penalty,
            }
            if 'amount' in evidence:
                candidate['amount_agrees'] = evidence['amount'] == 'agrees'
            candidates.append(candidate)
        candidates.sort(key=lambda c: (-c['score'], not c['exact_title'], -c['_context']))
        for candidate in candidates:
            del candidate['_context']
        if len(candidates) > 1 and candidates[0]['score'] - candidates[1]['score'] < 0.05:
            for candidate in candidates:
                if candidates[0]['score'] - candidate['score'] >= 0.05:
                    break
                if not candidate['exact_title']:
                    candidate['grade'] = 'review'
        report['candidates'] = [candidate for rank, candidate in enumerate(candidates)
                                if rank < 6 or candidate['exact_title']]
        report['match'] = candidates[0] if candidates else None
        report['match_grade'] = report['match']['grade'] if report['match'] else 'unmatched'
        reports.append(report)

    # Credit all exact titles and the first Strong or Weak candidate.
    by_project = {}
    for r in reports:
        for c in r['candidates']:
            if c['exact_title'] or (c is r['match'] and c['grade'] in ('strong', 'weak')):
                by_project.setdefault(c['project_id'], []).append(
                    {'report_id': r['id'], 'title': r['title'], 'path': r['path'],
                     'score': c['score'], 'grade': c['grade'], 'region_folder': r['region_folder'],
                     'amount_agrees': c.get('amount_agrees')})
    coverage = []
    for p in projects:
        reports_list = by_project.get(p['id'], [])
        if reports_list:
            best = max(reports_list, key=lambda x: x['score'])
            coverage.append({
                'project_id': p['id'], 'title': p['_latest_title'], 'region': p.get('region'),
                'type': p.get('type'), 'house_m': p.get('house_m'),
                'nep_m': (p.get('nep') or {}).get('amount_m') if isinstance(p.get('nep'), dict) else None,
                'supported': True, 'best': best, 'reports': sorted(
                    reports_list, key=lambda x: -x['score'])[:6],
            })
        else:
            coverage.append({
                'project_id': p['id'], 'title': p['_latest_title'], 'region': p.get('region'),
                'type': p.get('type'), 'house_m': p.get('house_m'),
                'nep_m': (p.get('nep') or {}).get('amount_m') if isinstance(p.get('nep'), dict) else None,
                'supported': False, 'best': None, 'reports': [],
            })

    strong = sum(1 for r in reports if r['match_grade'] == 'strong')
    weak = sum(1 for r in reports if r['match_grade'] == 'weak')
    review = sum(1 for r in reports if r['match_grade'] == 'review')
    unmatched = sum(1 for r in reports if r['match_grade'] == 'unmatched')
    supported_projects = sum(1 for c in coverage if c['supported'])
    by_region_summary = {}
    for folder, roman in REGION_TO_ROMAN.items():
        region_reports = [r for r in reports if r['region_folder'] == folder]
        if not region_reports:
            continue
        region_projects = [c for c in coverage if c['region'] == roman]
        region_supported = sum(1 for c in region_projects if c['supported'])
        by_region_summary[folder] = {
            'region': roman,
            'reports': len(region_reports),
            'strong': sum(1 for r in region_reports if r['match_grade'] == 'strong'),
            'weak': sum(1 for r in region_reports if r['match_grade'] == 'weak'),
            'review': sum(1 for r in region_reports if r['match_grade'] == 'review'),
            'unmatched': sum(1 for r in region_reports if r['match_grade'] == 'unmatched'),
            'chains': len(region_projects),
            'supported_chains': region_supported,
        }

    modifier_only = sum(
        1 for r in reports
        if (r.get('match') or {}).get('evidence', {}).get('modifier_only')
    )
    bundle = {
        'schema_version': 1,
        'min_score': args.min_score,
        'source': 'DA_FMR_DATA/VALIDATION_REPORTS/REVISED NEP 2027 - VALIDATION REPORTS',
        'source_drive_url': DRIVE_URL,
        'note': 'Validation-report inventory and filename/OCR-title matching against the FMR '
                'budget chains. Work-type modifiers (Construction, Concreting, Improvement, '
                'Rehabilitation, Upgrading, Reconstruction, Paving, Widening, Repair, and '
                'aliases) are stripped before scoring: when only the modifier differs and '
                'locality tokens match, the pair is exact/strong (evidence.modifier_only). '
                'Location identity is the primary signal. Grades are evidence levels, not '
                'certified identity. A missing match is not proof that a report or chain '
                'does not exist.',
        'generated_note': 'Regenerate with data_formalization/scripts/export_fmr_docs.py; '
                          'refresh the local mirror with scripts/fmr_validation_reports_drive.py',
        'work_type_modifiers': {
            canonical: list(aliases)
            for canonical, aliases in WORK_TYPE_MODIFIERS.items()
        },
        'summary': {
            'reports': len(reports),
            'with_text': sum(1 for r in reports if r['has_text']),
            'image_only': sum(1 for r in reports if not r['has_text']),
            'strong': strong, 'weak': weak, 'review': review, 'unmatched': unmatched,
            'modifier_only_matches': modifier_only,
            'chains': len(projects),
            'supported_chains': supported_projects,
        },
        'by_region': by_region_summary,
        'reports': reports,
        'coverage': coverage,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(bundle, ensure_ascii=False))
    s = bundle['summary']
    print(f'fmr-docs bundle written: {OUT}')
    print(f"  {s['reports']} reports ({s['with_text']} with text, {s['image_only']} image-only)")
    print(f"  matches: strong={s['strong']} weak={s['weak']} review={s['review']} unmatched={s['unmatched']}")
    print(f"  modifier-only (same location, different work-type verb): {s['modifier_only_matches']}")
    print(f"  chains: {s['chains']} total, {s['supported_chains']} with report evidence")
    return 0


if __name__ == '__main__':
    sys.exit(main())
