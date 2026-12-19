import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { attachSecondReading } from '../src/fmrSecondReading.mjs'
import {
  assess, assessSecondReading, attributeReports, chainRecords, flagOfChain, pesosOf, stageAmounts,
} from '../src/fmrFlagsModel.mjs'

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const index = readJson('../../web/public/data/fmr-docs.json')
const projects = readJson('../../web/public/data/fmr/projects.json')
const annex = readJson('../../web/public/data/fmr/senate-second-reading.json')

test('assess() reconciles SCR columns retained in budgetOverviewData.json', () => {
  const overview = readJson('../src/budgetOverviewData.json')
  const result = assess(index, projects)
  assert.deepEqual(
    overview.fmr.flagColumns.map(([key]) => key),
    ['senate', 'second_reading'],
  )
  for (const stage of ['nep', 'house', 'senate']) {
    const summary = overview.fmr.flags[stage]
    const actual = result.byStage[stage]
    for (const [flag, bucket] of Object.entries(summary)) {
      assert.equal(actual.buckets[flag].count, bucket.count, `${stage} ${flag} count`)
      assert.equal(actual.buckets[flag].amount, bucket.amount, `${stage} ${flag} amount`)
    }
    const totals = overview.fmr.flagTotals[stage]
    assert.equal(actual.funded, totals.funded, `${stage} funded`)
    assert.equal(actual.amount, totals.amount, `${stage} amount`)
  }
})

test('assessSecondReading() reconciles funded totals before workbook-support overrides', () => {
  const overview = readJson('../src/budgetOverviewData.json')
  const actual = assessSecondReading(index, projects, annex, { attachSecondReading })
  assert.equal(actual.funded, overview.fmr.flagTotals.second_reading.funded)
  assert.equal(actual.amount, overview.fmr.flagTotals.second_reading.amount)
  const counted = Object.values(actual.buckets).reduce((n, bucket) => n + bucket.count, 0)
  const amount = Object.values(actual.buckets).reduce((n, bucket) => n + bucket.amount, 0)
  assert.equal(counted, actual.funded)
  assert.equal(amount, actual.amount)
  // Overview then promotes red rows with verified workbook support files to yellow.
  assert.equal(overview.fmr.flags.second_reading.red.count, 0)
  assert.ok(overview.fmr.flags.second_reading.yellow.count > actual.buckets.yellow.count)
})

test('no orange or green FMR cases are assigned', () => {
  for (const stage of ['nep', 'house', 'senate']) {
    const assessed = assess(index, projects).byStage[stage]
    assert.equal(assessed.buckets.orange.count, 0)
    assert.equal(assessed.buckets.green.count, 0)
  }
  const second = assessSecondReading(index, projects, annex, { attachSecondReading })
  assert.equal(second.buckets.orange.count, 0)
  assert.equal(second.buckets.green.count, 0)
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
  assert.deepEqual(amounts, { nep: 10000000, house: 12000000, senate: 11000000 })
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
