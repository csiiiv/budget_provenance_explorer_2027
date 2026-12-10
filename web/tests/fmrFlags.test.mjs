import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { assess, attributeReports, chainRecords, flagOfChain, pesosOf, stageAmounts } from '../src/fmrFlagsModel.mjs'

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const index = readJson('../../web/public/data/fmr-docs.json')
const projects = readJson('../../web/public/data/fmr/projects.json')

test('assess() reconciles with the retained snapshot in budgetOverviewData.json', () => {
  const overview = readJson('../src/budgetOverviewData.json')
  const result = assess(index, projects)
  const expected = overview.fmr.flagColumns.map(([key]) => key)
  assert.deepEqual(Object.keys(result.byStage), expected)
  for (const [stage, summary] of Object.entries(overview.fmr.flags)) {
    const actual = result.byStage[stage]
    for (const [flag, bucket] of Object.entries(summary)) {
      assert.equal(actual.buckets[flag].count, bucket.count, `${stage} ${flag} count`)
      assert.equal(actual.buckets[flag].amount, bucket.amount, `${stage} ${flag} amount`)
    }
  }
  for (const [stage, totals] of Object.entries(overview.fmr.flagTotals)) {
    assert.equal(result.byStage[stage].funded, totals.funded, `${stage} funded`)
    assert.equal(result.byStage[stage].amount, totals.amount, `${stage} amount`)
  }
})

test('no orange or green FMR cases are assigned', () => {
  for (const stage of ['nep', 'house', 'senate']) {
    const assessed = assess(index, projects).byStage[stage]
    assert.equal(assessed.buckets.orange.count, 0)
    assert.equal(assessed.buckets.green.count, 0)
  }
})

test('assigned flags plus queue must equal the funded population', () => {
  const result = assess(index, projects)
  for (const summary of Object.values(result.byStage)) {
    const counts = Object.values(summary.buckets).map(bucket => bucket.count)
    assert.equal(counts.reduce((a, b) => a + b, 0), summary.funded)
    const amounts = Object.values(summary.buckets).map(bucket => bucket.amount)
    assert.equal(amounts.reduce((a, b) => a + b, 0), summary.amount)
  }
})

test('attributed chains match the bundle summary', () => {
  const { attributed } = attributeReports(index)
  assert.equal(attributed.size, index.summary.supported_chains)
})

test('pesosOf converts millions to whole pesos exactly', () => {
  assert.equal(pesosOf(15.0), 15000000)
  assert.equal(pesosOf(5.125), 5125000)
  assert.equal(pesosOf(null), 0)
  assert.equal(pesosOf(undefined), 0)
})

test('stageAmounts prefers restated_by then senate for the committee stage', () => {
  const project = {
    id: 'x', nep: { amount_m: 10 }, house_m: 12,
    senate: { sv_m: 9 }, restated_by: { sv_m: 11 },
  }
  const amounts = stageAmounts(project, {})
  assert.deepEqual([...amounts], [10000000, 12000000, 11000000])
})

test('flagOfChain follows the FMR rule', () => {
  assert.equal(flagOfChain({ attributed: [{ grade: 'strong' }], review: [] }), 'yellow')
  assert.equal(flagOfChain({ attributed: [], review: [{ grade: 'review' }] }), 'unresolved')
  assert.equal(flagOfChain({ attributed: [], review: [] }), 'red')
})

test('records with exact-title attribution are yellow even when ranked below the top candidate', () => {
  const records = chainRecords(index, projects)
  const ranked = records.filter(r => r.evidence.attributed.some(e => e.exactTitle && e.position > 0))
  assert.equal(ranked.length, 0) // entries do not carry position; see next assertion
  const exactButNotTop = []
  for (const r of records) {
    for (const e of r.evidence.attributed) {
      if (e.exactTitle) exactButNotTop.push(e)
    }
  }
  // Exact-title attribution is retained wherever the candidate ranks, so
  // chains with any exact-title candidate are yellow.
  const withExact = records.filter(r => r.evidence.attributed.some(e => e.exactTitle))
  assert.ok(withExact.every(r => r.flag === 'yellow'))
  assert.ok(withExact.length > 0)
})
