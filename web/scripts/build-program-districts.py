"""Run python3 scripts/build-program-districts.py /path/to/DPWH-NEP-HB-2027-ANALYSIS
from web/ with Shapely 2 and Node. The checked-in lookup needs no runtime GIS.
Reference checkout 39fa911, PSGC2LEG May 2025 map and DEO2LEG v2.1.
"""
from collections import defaultdict
import json
from pathlib import Path
import re
import subprocess
import sys

from shapely import Point, STRtree
from shapely.geometry import shape

root = Path(sys.argv[1])
features = json.loads((root / 'PSGC2LEG/viz/leg_districts.geojson').read_text())['features']
crosswalk = json.loads((root / 'DEO2LEG/outputs/deo_leg_crosswalk.json').read_text())
links = defaultdict(set)
for rel in crosswalk['relationships']:
    name = crosswalk['offices'][rel['officeId']]['name']
    links[re.sub(r'(\d)(st|nd|rd|th)$', r'\1', rel['legislativeDistrictId'])].add(name)

offices = {}
labels = []
for feature in features:
    p = feature['properties']
    label = p['jurisdiction'] + ', ' + p['district_label']
    labels.append(label)
    _, _, place, seat, year = p['leg_id'].split(':')
    # Do not collapse distinct city and provincial seats with the same name.
    key = f'leg:{place}:{seat}'
    if place == 'taguig-pateros':
        key = {'1': 'leg:taguig-city-pateros:lone', '2': 'leg:taguig-city:2'}[seat]
    elif key not in links:
        key = f'leg:{place}-city:{seat}'
    if not links.get(key):
        raise ValueError(p['leg_id'])
    offices[label] = sorted(links[key])

keys = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', """
import {readFileSync} from 'node:fs'
import {districtProjects, pointKey} from './src/programDistricts.js'
const keys = new Set()
for (const [program, file] of [['fmr', 'fmr/projects'], ['nia', 'nia']]) {
  const data = JSON.parse(readFileSync('public/data/' + file + '.json'))
  for (const row of districtProjects(program, data)) for (const p of row.points) keys.add(pointKey(p))
}
console.log(JSON.stringify([...keys]))
"""]))
tree = STRtree([shape(f['geometry']) for f in features])
points = {}
for key in keys:
    point = Point(*map(float, key.split(',')))
    points[key] = sorted(labels[i] for i in tree.query(point, predicate='intersects'))
Path('public/data/program-districts.json').write_text(json.dumps(
    dict(offices=offices, points=points), ensure_ascii=False, sort_keys=True, indent=1) + '\n')
