import test from 'node:test'
import assert from 'node:assert/strict'
import { districtOffices, districtGroups, reconcileOperations } from '../src/dpwhDistricts.js'

function fixtures(chains) {
  const assignments = {}
  const districts = {}
  const projects = chains.map((chain, id) => {
    if (!chain.house) return chain
    const target = chain.target
    if (target) districts[target] = { name: target, place: target.split(',')[0] }
    assignments[id] = { basis: target ? 'title_psgc' : 'region', target: target || 'NCR' }
    return { ...chain, house: { ...chain.house, id } }
  })
  return districtOffices(projects, { assignments, districts })
}

const house = { office: 'Example DEO', amount_php: 100 }
const offices = fixtures([
  { house, target: 'Province, 1st' },
  { house, target: 'Province, 2nd', review: { legislative_districts: 'Province, 1st; Province, 2nd' }, senate: { sv_php: 0 } },
  { house: { ...house, allocation_kind: 'control' } },
  { house: { office: 'Central Office', amount_php: 50 } },
  { senate: { sv_php: 400 } },
])

test('office coverage includes unreviewed projects and excludes controls', () => {
  const result = districtGroups(offices, 'office', '', 'shared')
  assert.equal(result.groups.length, 1)
  assert.deepEqual(result.summary, { house: 200, senate: 100, houseCount: 2, senateCount: 1 })
})

test('shared offices contribute only their assigned projects to each district', () => {
  const result = districtGroups(offices, 'district', '', 'all')
  assert.equal(result.groups.length, 2)
  assert.equal(result.unresolved[0].summary.house, 50)
  assert.deepEqual(result.groups.map(g => g.summary.house), [100, 100])
  assert.deepEqual(result.summary, { house: 250, senate: 150, houseCount: 3, senateCount: 2 })
  const match = districtGroups(offices, 'district', 'province, 2nd', 'all')
  assert.deepEqual(match.groups.map(g => g.key), ['Province, 2nd'])
  assert.equal(match.summary.houseCount, 1)
  assert.equal(districtGroups(offices, 'office', '', 'none').summary.house, 50)
})

test('sorts by funded counts and allocations in either direction', () => {
  const rows = fixtures([
    { house }, { house, senate: { sv_php: 0 } },
    { house: { office: 'Other', amount_php: 300 }, senate: { sv_php: 50 } },
    { house: { office: 'Other', amount_php: 0 }, senate: { sv_php: 25 } },
  ])
  for (const [metric, first] of Object.entries({
    houseCount: 'Example DEO', senateCount: 'Other', house: 'Other', senate: 'Example DEO',
  })) {
    const sorted = ascending => districtGroups(rows, 'office', '', 'all', metric, ascending).groups
    assert.equal(sorted(false)[0].key, first)
    assert.equal(sorted(true)[1].key, first)
  }
})

test('district ranking sums all matching offices', () => {
  const rows = fixtures([60, 60, 100].map((amount_php, i) => ({
    house: { office: String(i), amount_php },
    target: i === 2 ? 'A' : 'B',
  })))
  const { groups } = districtGroups(rows, 'district', '', 'all', 'senate')
  assert.equal(groups[0].key, 'B')
  assert.equal(groups[0].summary.senate, 120)
})

test('province groups combine districts without repeating shared office money', () => {
  const result = districtGroups(offices, 'province', '', 'all')
  assert.deepEqual(result.groups.map(g => [g.key, g.summary.house]), [['Province', 200]])
  assert.equal(result.unresolved.length, 1)
})

test('the published crosswalk reconciles every view to the same printed projects', async () => {
  const { readFile } = await import('node:fs/promises')
  const load = async file => JSON.parse(await readFile(new URL('../public/data/' + file + '.json', import.meta.url)))
  const data = await load('dpwh')
  const rows = districtOffices(data.chains, await load('dpwh-districts'))
  for (const mode of ['office', 'district', 'province', 'region']) {
    const { groups, unresolved, summary } = districtGroups(rows, mode, '', 'all')
    const all = [...groups, ...unresolved]
    const ids = all.flatMap(g => g.offices.flatMap(o => o.projects.map(p => p.house.id)))
    assert.equal(ids.length, 15977)
    assert.equal(new Set(ids).size, ids.length)
    assert.deepEqual(summary, { houseCount: 15977, senateCount: 12497, house: 539789450000, senate: 440492911250 })
    for (const field of Object.keys(summary)) {
      assert.equal(all.reduce((sum, group) => sum + group.summary[field], 0), summary[field])
    }
    if (mode === 'region') {
      assert.equal(groups.length, 17)
      const match = districtGroups(rows, mode, 'Region I', 'all')
      assert.deepEqual(match.groups.map(g => g.key), ['Region I'])
      assert.deepEqual(unresolved.map(g => g.key), ['Nationwide'])
    }
    if (mode === 'district') assert.equal(groups.length, 250)
    const r = reconcileOperations(rows, data.chains, data.budget_controls.operations, mode)
    assert.deepEqual(r.difference, { house: 0, senate: 0 })
    assert.equal(r.cuts.length, 8)
    assert.equal(r.controls.houseCount, 298)
    assert.equal(r.unresolved.houseCount, { office: 0, region: 17, district: 909, province: 522 }[mode])
    for (const field of Object.keys(summary)) {
      assert.equal(groups.reduce((n, g) => n + g.summary[field], 0), r.attributed[field])
    }
  }
})

test('ambiguous title matches and competing cuts leave the House amount intact', () => {
  const line = { house: { ...house, title: 'Example Road Start: 1', region_key: 'CAR' } }
  const cut = { senate: {
    hb_title: 'ExampleRoad', region_key: 'CAR', office: house.office,
    gab_php: 100, net_php: -100, sv_php: null,
  } }
  const senate = chains => districtGroups(fixtures(chains), 'office', '', 'all').summary.senate
  assert.equal(senate([line, cut]), 0)
  assert.equal(senate([line, line, cut]), 200)
  assert.equal(senate([line, cut, cut]), 100)
  assert.equal(senate([line, { senate: { ...cut.senate, net_php: -50 } }]), 100)
})
