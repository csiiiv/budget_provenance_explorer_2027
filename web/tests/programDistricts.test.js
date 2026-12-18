import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { districtProjects, groupProjects, locateProjects, pointKey } from '../src/programDistricts.js'

const read = name => JSON.parse(readFileSync(new URL('../public/data/' + name + '.json', import.meta.url)))
const index = read('program-districts')

for (const [program, file, count, house, senate] of [
  ['fmr', 'fmr/projects', 1351, 19628101000, 16000000000],
  ['nia', 'nia', 940, 17999305000, 17748181000],
]) {
  test(program + ' ledger totals reconcile in both views and every point is indexed', () => {
    const projects = districtProjects(program, read(file))
    for (const project of projects) {
      for (const point of project.points) assert.ok(Object.hasOwn(index.points, pointKey(point)), project.id)
    }
    const rows = locateProjects(projects, index)
    for (const reverse of [false, true]) {
      const result = groupProjects(rows, reverse, 'all', '')
      assert.deepEqual([result.count, result.house, result.senate], [count, house, senate])
      assert.equal(new Set(result.groups.flatMap(g => g.rows.map(r => r.id))).size, count)
    }
  })
}

test('shared, partial and unmatched rows stay distinct and searchable', () => {
  const a = { longitude: 120, latitude: 14 }
  const b = { longitude: 121, latitude: 14 }
  const rows = locateProjects([[a], [a,b], [b]].map((points, id) => ({
    id: String(id), points, house: 12, senate: 4,
  })), { points: { '120,14': ['North', 'South'] }, offices: { North: ['A'], South: ['B'] } })
  assert.deepEqual(rows.map(r => r.scope), ['shared', 'partial', 'none'])
  assert.equal(groupProjects(rows, false, 'shared', 'south').house, 12)
  assert.equal(groupProjects(rows, true, 'none', '').count, 1)
})

test('FMR realignment is retained when its recipient has no separate record', () => {
  const house = { type: 'house', senate: { id: 'cut', sv_m: 1 }, restated_by: { id: 'recipient' } }
  const recipient = { senate: { id: 'recipient', sv_m: 1 } }
  assert.equal(districtProjects('fmr', [house])[0].senate, 1e6)
  assert.deepEqual(districtProjects('fmr', [house, recipient]).map(r => r.senate), [0, 1e6])
})
