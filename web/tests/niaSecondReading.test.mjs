import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { attachNiaSecondReading } from '../src/niaSecondReading.mjs'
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
