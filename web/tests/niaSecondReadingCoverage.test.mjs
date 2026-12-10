import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { selectDrop } from '../src/niaCoverageModel.mjs'
import {
  assignedFlags, coverageIndex, documentFlag, joinStatus, secondReadingCoverageRows,
  summarizeFlags, unassignedFlags,
} from '../src/niaSecondReadingCoverageModel.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ledger = JSON.parse(readFileSync(join(root, 'public/data/nia.json'), 'utf8'))
const annex = JSON.parse(readFileSync(join(root, 'public/data/nia/senate-second-reading.json'), 'utf8'))
const inventory = selectDrop(JSON.parse(readFileSync(
  join(root, '../analysis-nia/data/program_of_works/pow_review_availability.json'), 'utf8')))

test('documentFlag follows the POW/picture rule', () => {
  assert.equal(documentFlag({ has_pow: true, has_photos: true }), 'yellow')
  assert.equal(documentFlag({ has_pow: true, has_photos: false }), 'orange')
  assert.equal(documentFlag({ has_pow: false, has_photos: true }), 'orange')
  assert.equal(documentFlag({ has_pow: false, has_photos: false }), 'red')
  assert.equal(documentFlag(null), null)
})

test('joinStatus names each failure exactly', () => {
  const byWorkbook = new Map([['wb-1', { has_pow: true, has_photos: true }]])
  assert.equal(joinStatus({ senate: null, workbook: [] }, byWorkbook).flag, 'a4_only')
  assert.equal(joinStatus({ senate: { id: 's1' }, workbook: [] }, byWorkbook).flag, 'no_workbook')
  assert.equal(joinStatus({
    senate: { id: 's1' }, workbook: [{ id: 'wb-1' }, { id: 'wb-2' }],
  }, byWorkbook).flag, 'ambiguous_workbook')
  assert.equal(joinStatus({
    senate: { id: 's1' }, workbook: [{ id: 'missing' }],
  }, byWorkbook).flag, 'workbook_unmapped')
  assert.equal(joinStatus({
    senate: { id: 's1' }, workbook: [{ id: 'wb-1' }],
  }, byWorkbook).flag, 'yellow')
})

test('second-reading coverage reconciles funded Annex A-4 pesos and exact flags', () => {
  const byWorkbook = coverageIndex(inventory.coverage)
  const rows = secondReadingCoverageRows(ledger.chains, annex, byWorkbook)
  const summary = summarizeFlags(rows)
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const assignedCount = assignedFlags.reduce((sum, key) => sum + summary[key].count, 0)
  const unassignedCount = unassignedFlags.reduce((sum, key) => sum + summary[key].count, 0)
  const assignedAmount = assignedFlags.reduce((sum, key) => sum + summary[key].amount, 0)
  const unassignedAmount = unassignedFlags.reduce((sum, key) => sum + summary[key].amount, 0)

  assert.equal(summary.funded, annex.summary.projects - annex.summary.cut_to_zero)
  assert.equal(summary.funded, 797)
  assert.equal(summary.amount, grand.sv)
  assert.equal(summary.amount, annex.summary.sv_total_php)
  assert.equal(assignedCount + unassignedCount, summary.funded)
  assert.equal(summary.assigned + summary.unassigned, summary.funded)
  assert.equal(assignedAmount + unassignedAmount, summary.amount)
  assert.equal(summary.yellow.count, 351)
  assert.equal(summary.orange.count, 283)
  assert.equal(summary.red.count, 147)
  assert.equal(summary.a4_only.count, 12)
  assert.equal(summary.no_workbook.count, 4)
  assert.equal(summary.ambiguous_workbook.count, 0)
  assert.equal(summary.workbook_unmapped.count, 0)
  assert.equal(summary.unassigned, 16)
  assert.ok(rows.every(row => row.amount > 0 && row.flag_rule))
  assert.ok(rows.filter(row => assignedFlags.includes(row.flag)).every(row => row.workbook_id))
  assert.ok(rows.filter(row => row.flag === 'a4_only').every(row => row.orphan && !row.workbook_id))
  assert.ok(rows.filter(row => row.flag === 'no_workbook').every(row =>
    !row.orphan && !row.workbook_id && row.workbook_count === 0))
})

test('second-reading rows with unique packages carry Drive folder URLs', () => {
  const folders = (() => {
    try {
      const raw = JSON.parse(readFileSync(
        join(root, '../NIA_DATA/pow_review_drive_folders.json'), 'utf8'))
      return new Map(raw.folders.map(folder => [folder.path, folder.drive_id]))
    } catch {
      return null
    }
  })()
  assert.ok(folders?.size)
  const inventoryWithDrive = selectDrop(JSON.parse(readFileSync(
    join(root, '../analysis-nia/data/program_of_works/pow_review_availability.json'), 'utf8')),
  { folderIdByPath: folders })
  const byWorkbook = coverageIndex(inventoryWithDrive.coverage)
  const rows = secondReadingCoverageRows(ledger.chains, annex, byWorkbook)
  const linked = rows.filter(row => assignedFlags.includes(row.flag) && row.packages.length === 1)
  assert.ok(linked.length > 500)
  assert.ok(linked.every(row => row.drive_url?.startsWith('https://drive.google.com/drive/u/0/folders/')))
})
