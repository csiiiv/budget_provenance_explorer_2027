import test from 'node:test'
import assert from 'node:assert/strict'
import { changeSummary } from '../changeSummaryData.mjs'

test('new Senate projects and verified NEP restorations have distinct funding histories', () => {
  for (const { name, statuses, house, senate } of changeSummary().programs) {
    const { added, restored } = statuses
    assert.equal(added.house, 0, name)
    assert.equal(added.withNep, 0, name)
    assert.equal(restored.house, 0, name)
    assert.equal(restored.withNep, restored.count, name)
    assert.equal(Object.values(statuses).reduce((s, row) => s + row.house, 0), house, name)
    assert.equal(Object.values(statuses).reduce((s, row) => s + row.senate, 0), senate, name)
  }
})

test('SGAB includes zeroed deletions without adding pesos or counting blank HGAB rows', () => {
  const { programs } = changeSummary()
  const expected = { DPWH: [16273, 17362], FMR: [964, 1191], NIA: [828, 946] }
  for (const { name, statuses } of programs) {
    assert.equal(statuses.cut.senateCount, statuses.cut.count)
    assert.equal(statuses.cut.senate, 0)
    assert.equal(statuses.nep_only.senateCount, 0)
    assert.equal(statuses.cut.houseCount, statuses.cut.count)
    assert.equal(statuses.added.houseCount, 0)
    assert.equal(statuses.added.senateCount, statuses.added.count)
    assert.equal(statuses.restored.houseCount, 0)
    assert.equal(statuses.restored.senateCount, statuses.restored.count)
    assert.equal(statuses.untouched.senateCount, statuses.untouched.houseCount)
    const totals = ['houseCount', 'senateCount'].map(key =>
      Object.values(statuses).reduce((sum, row) => sum + row[key], 0))
    assert.deepEqual(totals, expected[name])
  }
})

test('reviewed DPWH groups keep raw cuts accessible without counting them as removed projects', async () => {
  const { readFileSync } = await import('node:fs')
  const { attachDpwhSecondReading, dpwhOperations, classifyHouseSecondReading, classifyPrintedReading } =
    await import('../src/dpwhSecondReading.mjs')
  const read = file => JSON.parse(readFileSync(new URL('../' + file, import.meta.url), 'utf8'))
  const audit = read('src/dpwhSecondReadingReference.json')
  const annex = read('public/data/dpwh-senate-second-reading.json')
  const ops = dpwhOperations(annex)
  const rows = attachDpwhSecondReading(read('public/data/dpwh.json').chains, annex.projects, audit.restorations, audit)
  const removed = rows.filter(row => classifyHouseSecondReading(row, ops) === 'cut')
  assert.equal(removed.length, 3540)
  assert.ok(removed.every(row => row.house && row.secondReading))
  const groups = rows.filter(row => row.groupedWith)
  assert.equal(groups.length, 2)
  for (const row of groups) {
    assert.equal(classifyPrintedReading(row, ops), 'cut')
    assert.equal(classifyHouseSecondReading(row, ops), null)
    const owner = rows.find(x => x.id === row.groupedWith)
    assert.equal(classifyHouseSecondReading(owner, ops), row.allocationGroup.house === 24000000 ? 'unchanged' : 'reduced')
  }
})

test('each stage measures withdrawals from its own baseline', () => {
  const expected = {
    DPWH: [1340, 75556229000, 3540, 107213886750],
    FMR: [95, 2295905000, 405, 8320042500],
    NIA: [108, 4311376000, 149, 5759000000],
  }
  for (const p of changeSummary().programs) {
    const h = p.houseStatuses.cut
    const s = p.statuses.cut
    assert.deepEqual([h.count, h.nep, s.count, s.house], expected[p.name])
    assert.equal(p.increases - p.decreases, p.senate - p.house)
  }
})
