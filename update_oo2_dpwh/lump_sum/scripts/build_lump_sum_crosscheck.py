#!/usr/bin/env python3
"""Build lump-sum priority-items JSON from the DPWH 2027 lump-sum PDF and
cross-check each item against the provenance tracker (dpwh.json + finding records).

Input : update_oo2_dpwh/lump_sum/Priority 2027 DPWH Lump Sum Items_with Annexes.pdf (main pages 1-8)
Data  : web/public/data/dpwh.json, web/public/data/dpwh-finding-records.json
Output: update_oo2_dpwh/lump_sum/lump_sum_crosscheck.json
"""
import json
import os
import re
import subprocess
import sys

DATA_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(DATA_DIR))
PDF = os.path.join(DATA_DIR, 'Priority 2027 DPWH Lump Sum Items_with Annexes.pdf')
DPWH_JSON = os.path.join(ROOT, 'web', 'public', 'data', 'dpwh.json')
FINDING_JSON = os.path.join(ROOT, 'web', 'public', 'data', 'dpwh-finding-records.json')
OUT = os.path.join(DATA_DIR, 'lump_sum_crosscheck.json')

# The 11 main-section lump-sum requests. `patterns` match House line-item titles
# in dpwh.json (lowercased substring). `pdf_pages` = main-text pages where the item
# is tabled and justified (annexes excluded per user request).
ITEMS = [
    {
        'id': 'A.1',
        'section': 'A. Contingent Funds',
        'title': 'Rehabilitation / Reconstruction / Construction of Road Slips / Collapses including slope protection along National Roads – Primary and Secondary Roads',
        'pdf_request_php': 404000000,
        'breakdown': {'primary_php': 200000000, 'secondary_php': 204000000},
        'pdf_pages': [1, 2],
        'justification': (
            'Requested as a standby contingency fund for quick response after road slips/collapses. '
            'The current QRF line item (Rehabilitation of Disaster-Related Infrastructure) is too '
            'restrictive: new-construction slope stabilization works cannot be charged to it, and only '
            'clearing works were charged for slips in Bukidnon and Mt. Province where no pre-existing '
            'slope protection existed. Itemizing the fund would let DPWH immediately restore connectivity '
            'and construct stabilizing structures without requesting new appropriations.'
        ),
        'patterns': ['rehabilitation/ reconstruction/ construction of road slips/ collapses'],
    },
    {
        'id': 'A.2',
        'section': 'A. Contingent Funds',
        'title': 'Access Roads and/or Bridges to Public Buildings / Facilities',
        'pdf_request_php': 203000000,
        'breakdown': {'primary_php': 203000000},
        'pdf_pages': [2],
        'justification': (
            'Requested as a contingency fund source to restore reliable access of communities to public '
            'buildings/facilities such as schools, hospitals, and health centers. Examples include '
            'community-built footbridges washed out by sudden river rises (e.g., Hanging Bridge at '
            'Sitio Panluan, Mindoro Oriental, where 12 teachers were stranded), which are often '
            'classified as local infrastructure outside the implementing agency mandate and thus '
            'ineligible for QRF.'
        ),
        'patterns': ['access roads and/or bridges'],
    },
    {
        'id': 'A.3',
        'section': 'A. Contingent Funds',
        'title': 'Improvement / Rehabilitation of Pumping Stations and Flood Gates',
        'pdf_request_php': 150000000,
        'pdf_pages': [2],
        'justification': (
            'Requested to restore and maintain operational capacity of pumping stations and flood gates: '
            'condition assessment, clearing/desilting, temporary pumping, and urgent repair of damaged '
            'components. Cited problem: Metro Manila pumping stations left non-operational after '
            'construction due to delayed repairs (e.g., Diokno Pumping Station, built 2019, operational '
            'only after repairs this year).'
        ),
        'patterns': ['improvement / rehabilitation of pumping stations'],
    },
    {
        'id': 'B.1',
        'section': 'B. Bridge Program',
        'title': 'Replacement of Bridges along National Roads',
        'pdf_request_php': 200000000,
        'pdf_pages': [3, 4],
        'justification': (
            'Part of a Php 600M bridge lump sum for replacement, retrofitting, strengthening, and major '
            'repair of permanent bridges along national roads vulnerable to unforeseen damage. Based on '
            'the 2025 DPWH Bridge Management System, ~2,000 permanent bridges have load capacities of '
            '10 tons and below, highly vulnerable to deterioration from overloaded trucks in violation '
            'of RA 8794. This item covers permanent weak bridges where retrofitting is no longer '
            'feasible (e.g., Piggatan Bridge, Alcala, Cagayan, collapsed Oct 6, 2025 under two '
            'overloaded trucks, 7 injuries).'
        ),
        'patterns': ['replacement of bridges along national road'],
    },
    {
        'id': 'B.2',
        'section': 'B. Bridge Program',
        'title': 'Structural Retrofitting/ Strengthening along National Bridges',
        'pdf_request_php': 200000000,
        'pdf_pages': [3, 4],
        'justification': (
            'Retrofitting/strengthening works — column jacketing, seismic isolators, seat extensions — '
            'to improve structural capacity and seismic resilience of existing permanent bridges along '
            'national roads, particularly older bridges with identified structural deficiencies '
            '(e.g., Lilo-an Bridge, Southern Leyte, built 1977, under a 5-ton load limit after '
            'structural damage).'
        ),
        'patterns': ['structural retrofitting/ strengthening along national bridges'],
    },
    {
        'id': 'B.3',
        'section': 'B. Bridge Program',
        'title': 'Rehabilitation/ Major Repair of Bridges along National Roads',
        'pdf_request_php': 200000000,
        'pdf_pages': [3, 4],
        'justification': (
            'Restoration of structural integrity and design capacity of existing permanent bridges '
            'along national roads — deck deterioration, girder damage, scouring — to prevent load '
            'restrictions, closure, or failure (e.g., Mauca Bridge, Andaya Highway, Lupi, Camarines '
            'Sur, built 1992, showed abnormal vibrations under a loaded truck during a February 2026 '
            'field inspection).'
        ),
        'patterns': ['rehabilitation/ major repair of bridges along national roads'],
    },
    {
        'id': 'C',
        'section': 'C. Construction of Evacuation Centers (Ligtas Pinoy Centers)',
        'title': 'Construction of Evacuation Centers (Ligtas Pinoy Centers)',
        'pdf_request_php': 2880000000,
        'breakdown': {
            'per_lpc_estimated_php': 75000000,
            'geographically_challenged_up_to_php': 90000000,
            'ndrrmc_endorsed_lgus': 210,
        },
        'pdf_pages': [5],
        'justification': (
            'Allocated to specific Ligtas Pinoy Center (LPC) projects, estimated at Php 75M per LPC '
            '(up to Php 90M in geographically challenged locations). Based on the NDRRMC-endorsed '
            'indicative list of 210 LGUs for FY2027; locations validated by DPWH Regional Offices per '
            'prescribed priority order and site suitability. Itemized per-LGU list in Annex A (excluded '
            'from this cross-check per user request). Note: NCR has no NDRRMC-indicative list in '
            'Annex A, yet the House bill carries an NCR line — 16 regions x Php 180M = Php 2.88B.'
        ),
        'patterns': ['construction of evacuation centers -'],
    },
    {
        'id': 'D.1',
        'section': 'D. Road Safety',
        'title': 'Off-Carriageway Road Safety Facilities/Devices along National Roads – Primary and Secondary Roads',
        'pdf_request_php': 703000000,
        'breakdown': {'primary_php': 500000000, 'secondary_php': 203000000},
        'pdf_pages': [5],
        'justification': (
            'Intersection improvements, signalization, safer sidewalks and other active transport '
            'measures responding to reported road accidents and safety incidents, particularly in '
            'school zones (e.g., M.T. Villanueva Avenue, Naga City, where a teacher from Camarines Sur '
            'National High School was fatally struck while crossing a pedestrian lane). Identified '
            'critical intersections and school zones listed in Annex B (excluded here).'
        ),
        'patterns': ['off-carriageway road safety facilities/devices along national roads'],
    },
    {
        'id': 'E.1',
        'section': 'E. Flood Management',
        'title': 'Repair/Rehabilitation/Improvement/Maintenance of Flood Mitigation Structures and Drainage Systems (Oplan Kontra Baha) and within Major River Basins and Principal Rivers',
        'pdf_request_php': 700000000,
        'breakdown': {
            'drainage_systems_and_flood_mitigation_structures_php': 500000000,
            'major_river_basins_and_principal_rivers_php': 200000000,
        },
        'pdf_pages': [6],
        'justification': (
            'Drainage component (Php 500M): sustain declogging/maintenance, expand Oplan Kontra Baha to '
            'urbanized and flood-prone areas including uncovered regions, keep pumping stations, flood '
            'gates, and outfalls operational; cover equipment deployment, waste disposal, and waterway '
            'obstruction clearing. River-basin component (Php 200M): sustain dredging, desilting, and '
            'clearing of rivers and tributaries to restore water-carrying capacity; equipment rental, '
            'hauling, and disposal of dredged materials; repair and maintenance of flood gates and '
            'outfalls.'
        ),
        'patterns': [
            'repair/ rehabilitation/ improvement/ maintenance of flood mitigation structures and drainage systems (oplan kontra baha)',
            'repair/ rehabilitation/ improvement/ maintenance of flood mitigation facilities within major river basins',
        ],
    },
    {
        'id': 'E.2',
        'section': 'E. Flood Management',
        'title': 'Construction of Coastal Engineering Structures for Disaster Resiliency (JICA pilots: Legazpi City, Albay and Batan, Aklan)',
        'pdf_request_php': 220000000,
        'breakdown': {'legazpi_city_albay_pilot_php': 110000000, 'batan_aklan_pilot_php': 110000000},
        'pdf_pages': [6, 7],
        'justification': (
            'The Php 220M lump sum under the HGAB is proposed to be itemized into two pilot line items '
            'under the JICA Technical Cooperation Project for Capacity Development in Coastal '
            'Engineering for Disaster Resiliency. Legazpi pilot: raise the inadequate coastal-road '
            'seawall (damaged by Typhoon Goni 2020), install wave-dissipating blocks, and beach '
            'nourishment. Batan pilot: beach nourishment (sand mound) to counter significant shoreline '
            'retreat in Barangay Songcolan that has damaged existing coastal protection. Implementation '
            'results feed the Department\u2019s coastal engineering guidelines.'
        ),
        'patterns': ['construction of coastal engineering structures for disaster resiliency'],
    },
    {
        'id': 'F.1',
        'section': 'F. Installation of Electric Vehicle Charging Stations',
        'title': 'Installation of Electric Vehicle Charging Stations',
        'pdf_request_php': 203000000,
        'pdf_pages': [8],
        'justification': (
            'Install EV charging stations in Central and Regional Offices to support government EV '
            'operations and compliance with RA 11697 (Electric Vehicle Industry Development Act) and '
            'EV charging standards; support the Department\u2019s transition to cleaner transportation. '
            'Distribution list in Annex C (excluded here).'
        ),
        'patterns': ['installation of electric vehicle charging stations'],
    },
]


def flag_ids(chain):
    out = []
    fl = chain.get('flags')
    if isinstance(fl, list):
        for f in fl:
            if isinstance(f, (list, tuple)):
                out.append(f[0])
            else:
                out.append(f)
    return out


def peso(v):
    if v is None:
        return None
    return v


def main():
    d = json.load(open(DPWH_JSON))
    fr = json.load(open(FINDING_JSON))
    docs = {r['id']: r for r in fr['records']}

    items = []
    for it in ITEMS:
        hits = []
        for c in d['chains']:
            h = c.get('house')
            if not h:
                continue
            t = (h.get('title') or '').lower()
            if any(p in t for p in it['patterns']):
                hits.append(c)
        house_sum = sum((c['house'].get('amount_php') or 0) for c in hits)
        nep_sum = sum((c.get('nep') or {}).get('amount_php') or 0 for c in hits)
        doc_tot = sum(1 for c in hits if docs.get(c['id']))
        doc_hit = sum(1 for c in hits if (docs.get(c['id']) or {}).get('key_documents_found'))
        cut = sum(1 for c in hits if c['actions'].get('house_senate') == 'Cut to zero')

        chains = []
        for c in hits:
            h = c['house']
            doc = docs.get(c['id']) or {}
            chains.append({
                'chain_id': c['id'],
                'nep_source_id': (c.get('nep') or {}).get('id'),
                'hgab_id': (c.get('review') or {}).get('hgab_id'),
                'hgab_reviewer_page': (c.get('review') or {}).get('reviewer_page'),
                'nep_pdf_page': (c.get('nep') or {}).get('pdf_page'),
                'house_pdf_page': h.get('pdf_page'),
                'senate_pdf_page': (c.get('senate') or {}).get('pdf_page'),
                'house_title': h.get('title'),
                'house_amount_php': h.get('amount_php'),
                'nep_amount_php': (c.get('nep') or {}).get('amount_php'),
                'senate_amount_php': (c['senate'] or {}).get('sv_php') if c.get('senate') else None,
                'senate_action': c['actions'].get('house_senate'),
                'region': h.get('region_key') or h.get('region'),
                'office': h.get('office'),
                'match_status': (c.get('comparison') or {}).get('match_status'),
                'key_documents_found': doc.get('key_documents_found'),
                'document_bucket': doc.get('bucket'),
                'flags': sorted(set(flag_ids(c))),
            })

        items.append({
            'id': it['id'],
            'section': it['section'],
            'title': it['title'],
            'pdf_pages': it['pdf_pages'],
            'justification': it['justification'],
            'pdf_request_php': it['pdf_request_php'],
            **({'breakdown': it['breakdown']} if it.get('breakdown') else {}),
            'house_chains': len(hits),
            'house_amount_php': house_sum,
            'nep_amount_php': nep_sum,
            'house_minus_pdf_php': house_sum - it['pdf_request_php'],
            'nep_minus_house_php': nep_sum - house_sum,
            'senate_status': 'No Senate record (carried at House level)' if hits and all(
                c['actions'].get('house_senate') == 'No Senate record' for c in hits) else 'mixed',
            'cut_count': cut,
            'chains_with_doc_records': doc_tot,
            'chains_with_ge_1_key_doc': doc_hit,
            'chains': chains,
        })

    total = {
        'pdf_request_php': sum(i['pdf_request_php'] for i in items),
        'house_amount_php': sum(i['house_amount_php'] for i in items),
        'nep_amount_php': sum(i['nep_amount_php'] for i in items),
    }
    total['house_minus_pdf_php'] = total['house_amount_php'] - total['pdf_request_php']
    total['nep_minus_house_php'] = total['nep_amount_php'] - total['house_amount_php']

    out = {
        'source': {
            'pdf': 'update_oo2_dpwh/lump_sum/Priority 2027 DPWH Lump Sum Items_with Annexes.pdf',
            'pdf_pages_main': '1-8 (annexes excluded)',
            'pdf_sha256': subprocess.run(
                ['sha256sum', PDF], capture_output=True, text=True
            ).stdout.split()[0],
            'tracker_house': 'web/public/data/dpwh.json',
            'tracker_docs': 'web/public/data/dpwh-finding-records.json',
            'notes': [
                'PDF amounts are DPWH priority requests itemizing 2027 lump-sum appropriations.',
                'House/NEP/SENATE amounts come from the provenance tracker chain matching.',
                'House = HB (NEP after House Appropriations); SENATE No-record = carried at House level.',
                'Annexes A (LPC per-LGU list), B (intersections/school zones), and C (EVCS) are '
                'parsed separately into lump_sum_annexes.json (see build_lump_sum_annexes.py).',
            ],
        },
        'items': items,
        'totals': total,
    }

    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=2, ensure_ascii=False)
    print('wrote', OUT, 'with', len(items), 'items and',
          sum(i['house_chains'] for i in items), 'matched chains')

    for i in items:
        print('{} PDF {:>12,.0f}  House {:>12,.0f} ({} chains)  NEP {:>12,.0f}  docs {}/{}  pages {}'.format(
            i['id'], i['pdf_request_php'], i['house_amount_php'], i['house_chains'],
            i['nep_amount_php'], i['chains_with_ge_1_key_doc'], i['chains_with_doc_records'],
            i['pdf_pages']))
    t = out['totals']
    print('TOTAL PDF {:,.0f}  House {:,.0f}  NEP {:,.0f}'.format(
        t['pdf_request_php'], t['house_amount_php'], t['nep_amount_php']))


if __name__ == '__main__':
    sys.exit(main())
