"""Export the FY2027 location lens. Pass the DPWN_NEP_API checkout as argument 1."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'web/public/data'


def build(source):
    folder = source / 'analysis/data'
    lens = json.loads((folder / 'location_district_index_2027.json').read_bytes())
    ledger = (folder / 'comparison_projects_2027.json').read_bytes()
    if hashlib.sha256(ledger).hexdigest() != lens['input_provenance']['comparison']['sha256']:
        raise ValueError('Location index and comparison ledger versions differ')
    places = {d['id']: d['jurisdiction'] for card in lens['cards'] for d in card['districts']}
    rows = {}
    for project in json.loads(ledger)['projects']:
        third = project.get('third')
        if not third:
            continue
        # A comparison project can combine multiple printed allocations.
        for line in third.get('records') or [third]:
            key = line['native_node_id']
            if key in rows:
                raise ValueError(f'Duplicate ledger line {key}')
            rows[key] = (project['id'], line, third)

    assignments = {}
    districts = {}
    for chain in json.loads((DATA / 'dpwh.json').read_bytes())['chains']:
        house = chain.get('house')
        if not house or house.get('allocation_kind') == 'control':
            continue
        key = house['id']
        rid, line, third = rows.pop(key)
        for field in ('amount_php', 'pdf_page', 'office'):
            if house[field] != line.get(field, third.get(field)):
                raise ValueError(f'{key} differs from {rid} on {field}')
        resolution = lens['row_resolution'][rid]
        target = resolution['target_id']
        basis = resolution['basis']
        if basis in ('title_psgc', 'deo_to_leg'):
            districts[target] = dict(name=lens['districts'][target]['displayName'], place=places[target],
                                     region=lens['districts'][target]['region'])
        elif basis not in ('deo', 'region', 'unassigned'):
            raise ValueError(f'Unknown assignment {basis}')
        entry = dict(basis=basis, target=target, row=rid)
        if basis == 'deo':
            # Check every served district, including those without individual projects.
            served = target.removeprefix('office-group:').split('+')
            regions = {lens['districts'][d]['region'] for d in served}
            if len(regions) == 1:
                entry['region'] = regions.pop()
            jurisdictions = {places[d] for d in served}
            if len(jurisdictions) == 1:
                entry['place'] = jurisdictions.pop()
        if basis == 'title_psgc':
            location = resolution['title_psgc']
            entry['psgc'] = location['psgc_code']
            entry['locality'] = location['name']
        if rid in lens['row_flags']:
            entry['flags'] = lens['row_flags'][rid]
        assignments[key] = entry
    return dict(builtAt=lens['built_at'], districts=districts, assignments=assignments)


if __name__ == '__main__':
    result = build(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / 'DPWN_NEP_API')
    (DATA / 'dpwh-districts.json').write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(len(result['assignments']), 'projects across', len(result['districts']), 'resolved districts')
