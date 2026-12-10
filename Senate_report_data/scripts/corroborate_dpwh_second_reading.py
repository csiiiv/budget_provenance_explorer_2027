#!/usr/bin/env python3
"""Pin BetterGov's DPWH second-reading summary and identify source-backed NEP restorations.

Pass downloaded r2/dpwh/summary.json and compare/dpwh/projects.parquet.
"""
import argparse
import hashlib
import json
import re
import unicodedata
from pathlib import Path

import pyarrow.parquet as parquet

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'web/public/data'
# These source rows were reviewed because the House and A-5 titles differ
# in coordinate detail, nearby headings, or extraction at a row boundary.
REVIEWED_HOUSE_LINKS = {
    'house-reading:96': 'hb:ic:c0191',
    'house-reading:10245': 'hb:ic:c12199',
    'house-reading:12440': 'hb:ic:c12405',
    'house-reading:12441': 'hb:ic:c12406',
    'house-reading:2535': 'hb:ic:c3485',
    'house-reading:8453': 'hb:ic:c7709',
}
REVIEWED_SCR_ROWS = {
    'house-reading:96': 'senate_a4:p1:r348',
    'house-reading:10245': 'senate_a4:p116:r313',
    'house-reading:8453': 'senate_a4:p52:r353',
}
GUAGUA_HOUSE = ['hb:ic:c9946', 'hb:ic:c9947']
GUAGUA_ANNEX = ['senate_second_reading_a5:p129:r290', 'senate_second_reading_a5:p129:r302']
OUT = ROOT / 'web/src/dpwhSecondReadingReference.json'
BETTERGOV = 'https://budget-assets.bettergov.ph/senate/2027'


def title_key(title):
    return re.sub(r'[^\w]|_', '', unicodedata.normalize('NFKC', title or '').lower())


def unique(rows, predicate, label):
    matches = [row for row in rows if predicate(row)]
    if len(matches) != 1:
        raise ValueError(f'{label}: expected one source row, found {len(matches)}')
    return matches[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('summary', type=Path)
    parser.add_argument('projects', type=Path)
    args = parser.parse_args()
    reference = json.loads(args.summary.read_text())
    annex = json.loads((DATA / 'dpwh-senate-second-reading.json').read_text())
    chains = json.loads((DATA / 'dpwh.json').read_text())['chains']
    nep_only = [chain['nep'] for chain in chains if chain.get('nep') and not chain.get('house')]
    control = unique(annex['headings'], lambda row: row['name'] == 'OPERATIONS', 'Operations')
    if (control['gab_php'], control['sv_php']) != (reference['house_php'], reference['senate_php']):
        raise ValueError('BetterGov and Annex A-5 Operations controls differ')

    columns = ['r2_status', 'r2_id', 'r2_page', 'r2_title', 'r2_php', 'cr_title', 'nep_page',
               'nep_php', 'house_id', 'house_page', 'house_php', 'hb_title', 'r2_listed',
               'cr_listed', 'cr_page', 'cr_php', 'cr_title']
    rows = parquet.read_table(args.projects, columns=columns).to_pylist()
    restorations = []
    for row in rows:
        if row['r2_status'] != 'restored':
            continue
        senate = unique(annex['projects'], lambda project:
                        project['pdf_page'] == row['r2_page'] and not project['gab_php']
                        and project['sv_php'] == row['r2_php']
                        and title_key(project['senate_title'] or project['hb_title']) == title_key(row['r2_title']),
                        row['r2_id'])
        nep = unique(nep_only, lambda project:
                     project['pdf_page'] == row['nep_page'] and project['amount_php'] == row['nep_php']
                     and title_key(project['title']) == title_key(row['cr_title']), row['r2_id'])
        restorations.append({
            'annexId': senate['id'], 'annexAmount': senate['sv_php'], 'annexPage': senate['pdf_page'],
            'nepId': nep['id'], 'nepAmount': nep['amount_php'], 'nepPage': nep['pdf_page'],
            'referenceId': row['r2_id'],
        })
    if (len({row['annexId'] for row in restorations}) != len(restorations)
            or len({row['nepId'] for row in restorations}) != len(restorations)
            or len(restorations) != reference['status']['restored']['count']):
        raise ValueError('Restoration evidence is duplicated or incomplete')
    house_by_id = {chain['id']: chain['house'] for chain in chains if chain.get('house')}
    annex_by_id = {row['id']: row for row in annex['projects']}
    reviewed_house_links = []
    chains_by_id = {chain['id']: chain for chain in chains}
    for reference_id, chain_id in REVIEWED_HOUSE_LINKS.items():
        row = unique(rows, lambda candidate: candidate['house_id'] == reference_id, reference_id)
        house = house_by_id[chain_id]
        if (house['pdf_page'], house['amount_php'], title_key(house['title'])) != (
                row['house_page'], row['house_php'], title_key(row['hb_title'])):
            raise ValueError(f'{reference_id}: House evidence changed')
        senate = unique(annex['projects'], lambda candidate:
                        candidate['pdf_page'] == row['r2_page'] and candidate['gab_php'] == row['house_php']
                        and candidate['sv_php'] == row['r2_php']
                        and title_key(candidate['senate_title'] or candidate['hb_title']) == title_key(row['r2_title']),
                        reference_id)
        if not row['r2_listed'] or row['r2_status'] != 'cut':
            raise ValueError(f'{reference_id}: expected a listed cut')
        link = {
            'chainId': chain_id, 'annexId': senate['id'], 'referenceId': reference_id,
            'housePage': house['pdf_page'], 'annexPage': senate['pdf_page'],
            'houseAmount': house['amount_php'], 'senateAmount': senate['sv_php'],
        }
        if source_id := REVIEWED_SCR_ROWS.get(reference_id):
            source = chains_by_id[source_id]
            scr = source['senate']
            if (source.get('house') or source.get('nep') or chains_by_id[chain_id].get('senate')
                    or not row['cr_listed'] or scr['gab_php'] != row['house_php']
                    or (scr['pdf_page'], scr['sv_php'] or 0, title_key(scr['senate_title'] or scr['hb_title']))
                    != (row['cr_page'], row['cr_php'], title_key(row['cr_title']))):
                raise ValueError(f'{reference_id}: SCR evidence changed')
            link.update(scrChainId=source_id, scrPage=scr['pdf_page'], scrAmount=row['cr_php'])
        reviewed_house_links.append(link)

    guagua_house = [house_by_id[chain_id] for chain_id in GUAGUA_HOUSE]
    guagua_annex = [annex_by_id[annex_id] for annex_id in GUAGUA_ANNEX]
    guagua_title = title_key(guagua_house[0]['title'])
    if any(title_key(row['title']) != guagua_title or row['amount_php'] != 12_000_000
           for row in guagua_house) or any(
               title_key(row['hb_title']) != guagua_title or row['gab_php'] != 12_000_000
               or row['pdf_page'] != 129 for row in guagua_annex):
        raise ValueError('Guagua source grouping changed')
    guagua_reference = unique(rows, lambda row: row['house_id'] == 'house-reading:8092', 'Guagua')
    if (guagua_reference['r2_page'], guagua_reference['house_php'], guagua_reference['r2_php']) != (
            129, 24_000_000, sum(row['sv_php'] for row in guagua_annex)):
        raise ValueError('Guagua reference grouping changed')

    OUT.write_text(json.dumps({
        'page': 'https://budget.bettergov.ph/senate/2027/dpwh',
        'summarySource': f'{BETTERGOV}/r2/dpwh/summary.json',
        'projectsSource': f'{BETTERGOV}/compare/dpwh/projects.parquet',
        'projectsSha256': hashlib.sha256(args.projects.read_bytes()).hexdigest(),
        'builtAt': reference['built_at'],
        'annexSha256': annex['metadata']['source_pdf_sha256'],
        'status': reference['status'],
        'reviewedHouseLinks': reviewed_house_links,
        'houseGroups': [{
            'houseIds': GUAGUA_HOUSE, 'annexIds': GUAGUA_ANNEX,
            'referenceId': guagua_reference['house_id'],
        }],
        'restorations': sorted(restorations, key=lambda row: row['annexId']),
    }, indent=2) + '\n')
    print(f'{len(restorations)} BetterGov restorations corroborated by unique local Annex A-5 and NEP rows')


if __name__ == '__main__':
    main()
