import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { attachNiaSecondReading, classifyNiaSecondReading, summarizeNiaSecondReading } from '../src/niaSecondReading.mjs'
import { niaAnnexRegion } from '../src/fmrSecondReading.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ledger = JSON.parse(readFileSync(join(root, 'public/data/nia.json'), 'utf8'))
const annex = JSON.parse(readFileSync(join(root, 'public/data/nia/senate-second-reading.json'), 'utf8'))

test('niaAnnexRegion prefers the region/system parent over province', () => {
  assert.equal(
    niaAnnexRegion([
      'GRAND TOTAL — PROJECT ANNEX',
      'IRRIGATION SYSTEMS RESTORATION PROGRAM',
      'National Irrigation System Sub-Program',
      'Improvement of Service Roads in National Irrigation Systems',
      'CORDILLERA ADMINISTRATIVE REGION',
      'ABRA',
    ]),
    'CORDILLERA ADMINISTRATIVE REGION',
  )
})

test('attachNiaSecondReading links most SCR chains to Annex A-4', () => {
  const linked = attachNiaSecondReading(ledger.chains, annex, { includeOrphans: false })
  const withSecond = linked.filter((chain) => chain.secondReading)
  const withSenate = ledger.chains.filter((chain) => chain.senate).length
  assert.equal(linked.length, ledger.chains.length)
  assert.ok(withSecond.length >= 900, `expected ≥900 links, got ${withSecond.length}`)
  assert.ok(withSecond.length <= withSenate)
  assert.ok(withSecond.every((chain) => chain.secondReading.basis || chain.secondReading.sv_php != null))
})

test('title mode keeps unmatched funded Annex A-4 rows as orphans', () => {
  const rows = attachNiaSecondReading(ledger.chains, annex, { includeOrphans: true })
  const orphans = rows.filter((row) => !row.senate && row.secondReading)
  assert.ok(orphans.length > 0)
  assert.ok(rows.length > ledger.chains.length)
  assert.ok(orphans.every((row) => row.secondReading.sv_php > 0))
})

test('documented Luttuad transfer keeps the donor reduction separate', () => {
  const rows = attachNiaSecondReading(ledger.chains, annex, { includeOrphans: true })
  const recipient = rows.find(row => row.senate?.id === 'senate_a3:p34:r493')
  const donor = rows.find(row => row.senate?.id === recipient.senate_reverse_review.donor_senate_id)
  assert.equal(classifyNiaSecondReading(recipient), 'reallocated')
  assert.equal(classifyNiaSecondReading(donor), 'reduced')
  assert.equal(donor.secondReading.gab_php - donor.secondReading.sv_php, recipient.secondReading.sv_php)
  const totals = summarizeNiaSecondReading(rows)
  assert.equal(totals.reallocated.senate, 2_000_000)
  assert.equal(totals.added.count, 13)
  assert.equal(totals.added.senate, 425_000_000)
})

test('repeated House lines reconcile to the printed A-4 totals without reusing rows', () => {
  const rows = attachNiaSecondReading(ledger.chains, annex, { includeOrphans: true })
  const ids = rows.flatMap(row => row.secondReading ? [row.secondReading.id] : [])
  assert.deepEqual(ids.sort(), annex.rows.filter(row => row.kind === 'project').map(row => row.id).sort())
  for (const id of ['ib:p903:r10', 'ib:p903:r11']) {
    const row = rows.find(row => row.id === 'house_only:' + id)
    assert.equal(classifyNiaSecondReading(row), 'cut')
    assert.equal(row.secondReading.ambiguous, true)
  }
  const totals = Object.values(summarizeNiaSecondReading(rows))
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  assert.equal(totals.reduce((s, row) => s + row.house, 0), grand.gab)
  assert.equal(totals.reduce((s, row) => s + row.senate, 0), grand.sv)
})
