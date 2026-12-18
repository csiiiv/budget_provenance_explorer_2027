import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  amendmentChainEvidence, buildSenateDocumentsModel, COVERAGE_BUCKETS, DISPOSITION_KEYS,
  officeTypeOf, recordGroup, secondReadingRegionKey,
} from '../src/dpwhSenateDocumentsModel.mjs'
import { classifyDocumentTypes } from '../src/dpwhDocumentTypes.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const bundle = JSON.parse(readFileSync(join(root, 'public/data/dpwh.json'), 'utf8'))
const annex = JSON.parse(readFileSync(join(root, 'public/data/dpwh-senate-second-reading.json'), 'utf8'))
const reference = JSON.parse(readFileSync(join(root, 'src/dpwhSecondReadingReference.json'), 'utf8'))
const oo1 = JSON.parse(readFileSync(join(root, '../update_oo2_dpwh/oo1/drive_reference_inventory.json'), 'utf8'))
const oo2 = JSON.parse(readFileSync(join(root, '../update_oo2_dpwh/oo2/drive_reference_inventory.json'), 'utf8'))

const inventories = [
  { id: 'oo1', page: './dpwh-oo1-documents.html', inventory: oo1 },
  { id: 'oo2', page: './dpwh-oo2-documents.html', inventory: oo2 },
]
const model = buildSenateDocumentsModel({
  chains: bundle.chains, annex, reference, amendmentEvidence: amendmentChainEvidence(inventories),
})

test('officeTypeOf and secondReadingRegionKey normalize labels', () => {
  assert.equal(officeTypeOf('Cebu 7th District Engineering Office'), 'District engineering office')
  assert.equal(officeTypeOf('Regional Office 3'), 'Regional office')
  assert.equal(officeTypeOf('Central Office'), 'Central / bureau office')
  assert.equal(officeTypeOf(null), 'Unspecified office')
  assert.equal(secondReadingRegionKey('2. Cordillera Administrative Region'), 'CAR')
  assert.equal(secondReadingRegionKey('National Capital Region'), 'NCR')
})

test('amendmentChainEvidence indexes OO folder evidence by chain', () => {
  const evidence = amendmentChainEvidence(inventories)
  assert.ok(evidence.size >= 90, `expected ≥90 attributed chains, got ${evidence.size}`)
  for (const entry of evidence.values()) {
    assert.ok(entry.sources.length >= 1)
    for (const source of entry.sources) {
      assert.ok(['oo1', 'oo2'].includes(source.inventory))
      assert.ok(source.sheet && source.row > 0)
    }
  }
})

test('buildSenateDocumentsModel reconciles the printed Annex A-5 Operations control exactly', () => {
  const control = model.operations.control
  assert.equal(control.name, 'OPERATIONS')
  assert.equal(model.totals.house_php + model.excluded.house_controls_php, control.gab_php)
  assert.equal(model.totals.second_php + model.excluded.house_controls_php, control.sv_php)
  assert.equal(model.totals.count, 17089)
  // Unlisted House controls are disclosed, not silently dropped.
  assert.equal(model.excluded.house_controls, 275)
  assert.equal(model.excluded.house_controls_php, 3068094000)
  assert.equal(model.excludedHouseControls.length, 275)
  assert.equal(
    model.excludedHouseControls.reduce((sum, row) => sum + row.amount, 0),
    3068094000,
  )
})

test('document buckets partition the population and count OO upgrades', () => {
  const sum = COVERAGE_BUCKETS.reduce((total, key) => total + model.buckets[key].count, 0)
  assert.equal(sum, model.totals.count)
  for (const key of COVERAGE_BUCKETS) {
    assert.ok(model.buckets[key].count > 0)
    assert.ok(model.buckets[key].second_php >= 0)
  }
  assert.equal(model.summary.ooRecords, 93)
  assert.equal(model.summary.ooUpgraded, 37)
  // Records with folder evidence always cite their workbook source.
  for (const record of model.records) {
    if (record.ooSources.length) {
      assert.ok(record.ooSources.every(source => source.inventory && source.sheet && source.row > 0))
    }
    assert.ok(COVERAGE_BUCKETS.includes(record.bucket))
    assert.equal(record.keyCount, Object.values(record.keyDocuments).filter(Boolean).length)
  }
})

test('dispositions partition all records and carry labels', () => {
  const summed = DISPOSITION_KEYS.reduce((total, key) => total + model.dispositions[key].count, 0)
  assert.equal(summed, model.totals.count)
  for (const record of model.records) {
    assert.ok(DISPOSITION_KEYS.includes(record.disposition))
    assert.ok(record.dispositionLabel)
  }
  // A record with no House leaf and a positive A-5 amount is an addition.
  for (const record of model.records) {
    if (record.kind === 'annex' && record.second_php > 0) {
      assert.ok(['added', 'restored', 'raised', 'reduced', 'renamed', 'unchanged', 'cut'].includes(record.disposition))
    }
    if (record.kind === 'annex' && record.house_php === 0 && record.second_php > 0) {
      assert.ok(['added', 'restored'].includes(record.disposition))
    }
    if (record.kind === 'restored') assert.equal(record.disposition, 'restored')
  }
})

test('recordGroup keys and PAP labels resolve to House names where possible', () => {
  for (const record of model.records) {
    const group = recordGroup(record, 'pap')
    assert.equal(group.key, record.program + '|' + record.pap)
    const office = recordGroup(record, 'office')
    assert.equal(office.key, record.region + '|' + record.office)
    assert.ok(record.pap && record.program && record.region && record.office)
    assert.ok(record.officeType)
  }
  const paps = new Set(model.records.map(record => record.pap))
  assert.ok(paps.size >= 45, `expected ≥45 PAPs, got ${paps.size}`)
  // Restated control chains keep the official numbered PAP label.
  const controls = model.records.filter(record => record.kind === 'control')
  assert.ok(controls.length > 0)
  assert.ok(controls.some(record => /^\d\./.test(record.pap) || /^[a-z]\./i.test(record.pap)))
})

test('key-document evidence marks provenance sources exactly', () => {
  const statuses = new Set(['both', 'hgab', 'folder', 'none', 'unknown'])
  for (const record of model.records) {
    for (const type of Object.keys(record.keyDocuments)) {
      assert.ok(statuses.has(record.documentSources[type]))
      if (record.documentSources[type] === 'folder') {
        assert.equal(record.keyDocuments[type], true)
        assert.ok(record.ooSources.length > 0)
      }
      if (record.documentSources[type] === 'both') {
        assert.equal(record.keyDocuments[type], true)
      }
    }
  }
  // At least one record upgrades coverage purely from an amendment folder.
  const upgraded = model.records.filter(record =>
    record.ooSources.length && record.reviewCount != null && record.keyCount > record.reviewCount)
  assert.ok(upgraded.length >= 30, `expected ≥30 upgraded records, got ${upgraded.length}`)
})

test('search corpus covers identity, office, and OO workbook references', () => {
  const withOo = model.records.find(record => record.ooSources.length)
  assert.ok(withOo.search.includes(withOo.ooSources[0].sheet.toLowerCase()))
  const sample = model.records.find(record => record.office !== 'Unspecified implementing office')
  assert.ok(sample.search.includes(sample.office.toLowerCase()))
})

test('classifyDocumentTypes recognizes the five key document types', () => {
  const types = classifyDocumentTypes('2027DPWH-Proposal-New 2026-0609-BP202.pdf')
  assert.ok(types.includes('has_bp202'))
  const geo = classifyDocumentTypes('Geotag-Location Map_Construction.pdf')
  assert.ok(geo.includes('has_geotagged_photos'))
})
