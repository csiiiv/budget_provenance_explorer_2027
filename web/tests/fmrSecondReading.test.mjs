import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  attachSecondReading, classifyFmrSecondReading, summarizeFmrSecondReading,
} from '../src/fmrSecondReading.mjs'

const read = name => JSON.parse(readFileSync(new URL('../public/data/fmr/' + name, import.meta.url)))
const secondReading = read('senate-second-reading.json')
const chains = attachSecondReading({ projects: read('projects.json'), secondReading }, { includeOrphans: true })

test('Payac Phase III retains its House amount and separate annex evidence', () => {
  const payac = chains.find(chain => chain.id === 'ib:p669:r8')
  assert.match(payac.title, /Payac FMR Phase III/)
  assert.equal(classifyFmrSecondReading(payac), 'realigned')
  assert.equal(payac.secondReadingCut.page, 7)
  assert.equal(payac.secondReading.page, 8)
  assert.equal(payac.secondReading.gab_php, 0)
  const { realigned, added } = summarizeFmrSecondReading([payac])
  assert.equal(realigned.house, 140_000_000)
  assert.equal(realigned.senate, realigned.house)
  assert.equal(added.count, 0)
  assert.equal(chains.filter(row => row.secondReading?.id === payac.secondReading.id).length, 1)
})

test('FMR chain comparisons reconcile with both printed totals', () => {
  const totals = summarizeFmrSecondReading(chains)
  const grand = secondReading.rows.find(row => row.kind === 'heading' && row.level === 0)
  assert.equal(totals.realigned.count, 158)
  assert.equal(totals.added.count, 146)
  assert.equal(totals.cut.count, 405)
  assert.equal(totals.possible_edit.count, 13)
  assert.equal(totals.possible_edit.house, 235_900_000)
  assert.equal(totals.possible_edit.senate, totals.possible_edit.house)
  assert.equal(totals.possible_nep.count, 3)
  assert.equal(totals.possible_nep.senate, 108_375_000)
  assert.equal(totals.restored.count, 78)
  assert.equal(Object.values(totals).reduce((sum, row) => sum + row.house, 0), grand.gab)
  assert.equal(Object.values(totals).reduce((sum, row) => sum + row.senate, 0), grand.sv)
})

test('possible edits keep both annex rows and count funded replacements once', () => {
  for (const chain of chains.filter(row => row.possibleEdit)) {
    assert.equal(chain.secondReadingCut.sv_php, 0)
    assert.equal(chain.secondReadingCut.gab_php, chain.secondReading.sv_php)
    assert.equal(chains.filter(row => row.secondReading?.id === chain.secondReading.id).length, 1)
    const source = chains.find(row => row.id === chain.possibleEdit.id)
    assert.equal(source.pairedHouseId, chain.id)
    assert.equal(classifyFmrSecondReading(source), null)
  }
  assert.equal(classifyFmrSecondReading(chains.find(row => row.id === 'ib:p673:r3')), 'possible_edit')
  assert.equal(classifyFmrSecondReading(chains.find(row => row.id === 'ib:p722:r12')), 'cut')
})

test('Banaba is a reduction on one House chain across two annex pages', () => {
  const road = chains.find(row => row.id === 'ib:p691:r12')
  assert.equal(road.secondReadingCut.page, 78)
  assert.equal(road.secondReading.page, 97)
  assert.equal(classifyFmrSecondReading(road), 'reduced')
  const { reduced } = summarizeFmrSecondReading([road])
  assert.equal(reduced.house, 30_000_000)
  assert.equal(reduced.senate, 15_000_000)
  assert.equal(chains.filter(row => row.secondReading?.id === road.secondReading.id).length, 1)
})
