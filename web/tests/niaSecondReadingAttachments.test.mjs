import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { selectDrop } from '../src/niaCoverageModel.mjs'
import {
  enrichPackagesWithFiles, NIA_POW_DOC_PREFIX,
} from '../src/niaPackageFiles.mjs'
import { coverageIndex } from '../src/niaSecondReadingCoverageModel.mjs'
import {
  fileProjectRows, attachmentFields, secondReadingAttachmentRows, summarizeAttachments,
} from '../src/niaSecondReadingAttachmentsModel.mjs'
import {
  amountFirstMatch, amountFirstIndex, placeAmountMatch, titleAcronyms,
} from '../src/niaFilenameMatch.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const reviewRoot = join(root, '../NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES/')
const ledger = JSON.parse(readFileSync(join(root, 'public/data/nia.json'), 'utf8'))
const annex = JSON.parse(readFileSync(join(root, 'public/data/nia/senate-second-reading.json'), 'utf8'))
const inventory = selectDrop((() => {
  const raw = JSON.parse(readFileSync(
    join(root, '../analysis-nia/data/program_of_works/pow_review_availability.json'), 'utf8'))
  if (existsSync(reviewRoot)) {
    raw.packages = enrichPackagesWithFiles(raw.packages, reviewRoot, NIA_POW_DOC_PREFIX)
  }
  return raw
})(), {
  folderIdByPath: new Map(JSON.parse(readFileSync(
    join(root, '../NIA_DATA/pow_review_drive_folders.json'), 'utf8'))
    .folders.map(folder => [folder.path, folder.drive_id])),
})

test('Sta. Maria RIS inherits the generic ServiceRoads-NIS folder from its POW filename', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage))
  const row = rows.find(row => row.workbook_id === 'sen:r77')
  assert.equal(row.file_attachment_name, 'SERVICEROADSNIS-STA. MARIA RIS-4.7M.pdf')
  assert.equal(row.drive_url, 'https://drive.google.com/drive/u/0/folders/1A6akKCSLLmKjnyJXLkvhUfV0U0ZHSUSq')
})

test('ARIS service road POW resolves the Abra River annex row by amount and initials', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage), inventory.packages)
  const row = rows.find(row => row.workbook_id === 'sen:r14')
  assert.equal(row.sv, 3000000)
  assert.equal(row.has_attachment, true)
  assert.equal(row.file_attachment_name, 'ARIS-SERVICE ROAD_3M.pdf | SERVICE ROAD NIS-ARIS PICTURE.pdf')
  assert.equal(row.directory_name, 'CAR [FOR REVIEW]/ABRA SATELLITE OFFICE/IMPROVEMENT SERVICE ROAD NIS')
  assert.ok(row.drive_url.endsWith('/1zw3E7o3RXy2ci5qFXCupkZhHjG1-4BFI'))
  assert.ok(row.annex_match_bases.includes('amount-first'))
})

test('amount-first initials matcher recovers acronym filenames', () => {
  const coverage = [
    { senate_id: 'sen:a', region: 'CAR', amount: 3000000, title: 'Abra River Irrigation System: Repair of road' },
    { senate_id: 'sen:b', region: 'CAR', amount: 3000000, title: 'Upper Chico River Irrigation System: Canal' },
  ]
  const match = amountFirstMatch(coverage, {
    amount_php: 3000000,
    best_match: { senate_id: 'sen:a' },
    pdfs: ['CAR [FOR REVIEW]/ABRA SATELLITE OFFICE/IMPROVEMENT SERVICE ROAD NIS/ARIS-SERVICE ROAD_3M.pdf'],
  })
  assert.equal(match.senate_id, 'sen:a')
  assert.equal(match.basis, 'amount-region-initials')

  // Ties resolve to nothing: no acronym in the filename matches title initials.
  const tie = amountFirstIndex(coverage)('CAR [FOR REVIEW]/X/BARIS-3M.pdf')
  assert.deepEqual(tie.candidates, [])
  assert.equal(tie.basis, 'amount-region-unresolved')
})

test('amount-first refuses to grant a match without initials evidence', () => {
  // Region 3, ₱300M pool has one row (Gatiawin) but CABANGAN is not its initials.
  const coverage = [
    { senate_id: 'sen:r1430', region: 'Region 3', amount: 300000000, title: 'GATIAWIN PUMP IRRIGATION SYSTEM: Conversion' },
  ]
  const match = amountFirstMatch(coverage, {
    amount_php: 300000000,
    best_match: { senate_id: 'sen:r1430' },
    pdfs: ['REGION 3 [FOR REVIEW]/ZAMBALES/CABANGAN SRIP/POW CABANGAN SRIP 300M.pdf'],
  })
  assert.equal(match, null)
})

test('amount-first accepts a top-N workbook candidate, not only best_match', () => {
  // VIS 50M: best_match is the ₱30M dam; the embankment (₱50M) is candidate #3.
  const coverage = [
    { senate_id: 'sen:r247', region: 'Region 2', amount: 50000000,
      title: 'Visitacion IS: Construction of Embankment Protection (Revetment) w/ Steel Sheet Pile' },
    { senate_id: 'sen:r668', region: 'Region 2', amount: 30000000,
      title: 'Visitacion Irrigation System: Construction of VIS Dam Phase 2' },
  ]
  const pkg = {
    amount_php: 50000000,
    best_match: { senate_id: 'sen:r668' },
    candidates: [
      { senate_id: 'sen:r668' },
      { senate_id: 'sen:r514' },
      { senate_id: 'sen:r247' },
    ],
    pdfs: ['REGION 2 [FOR REVIEW]/CAGAYAN-BATANES IMO/REPAIR NIS/VIS/REPAIR NIS VIS 50M.pdf'],
  }
  assert.equal(amountFirstMatch(coverage, pkg)?.senate_id, 'sen:r247')
  // Without any candidate agreement, refuse.
  assert.equal(amountFirstMatch(coverage, { ...pkg, best_match: null, candidates: [] }), null)
})

test('UCRIS repair POW resolves when the correct row is a non-top candidate', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage), inventory.packages)
  const row = rows.find(row => row.workbook_id === 'sen:r211')
  assert.equal(row.sv, 8500000)
  assert.equal(row.has_attachment, true)
  assert.match(row.file_attachment_name, /REPAIRNIS_UCRIS 8\.50M/)
  assert.ok(row.annex_match_bases.includes('amount-first'))
})

test('Visitacion embankment POW resolves from REPAIR NIS VIS 50M', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage), inventory.packages)
  const row = rows.find(row => row.workbook_id === 'sen:r247')
  assert.equal(row.sv, 50000000)
  assert.equal(row.has_attachment, true)
  assert.match(row.file_attachment_name, /REPAIR NIS VIS 50M/)
  assert.ok(row.annex_match_bases.includes('amount-first'))
})

test('parenthetical ADRIS and SERVICE ROAD locality attach the Saguday file', () => {
  assert.deepEqual(titleAcronyms('Addalam River Irrigation System (ADRIS): x').sort(),
    ['ADRIS', 'ARIS'])
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage), inventory.packages)
  const row = rows.find(row => row.workbook_id === 'sen:r45')
  assert.match(row.file_attachment_name, /ADRIS SAGUDAY/)
  assert.ok(row.annex_match_bases.includes('acronym-locality'))
})

test('place-amount recovers IAAPIS / Libmanan / Batutu barangay packages', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage), inventory.packages)
  const iaapis = rows.find(row => row.workbook_id === 'sen:r1420')
  assert.equal(iaapis.sv, 200000000)
  assert.equal(iaapis.has_attachment, true)
  assert.ok(iaapis.annex_match_bases.includes('place-amount'))
  assert.match(iaapis.directory_name, /IAAPIS/)

  const libmanan = rows.find(row => row.workbook_id === 'sen:r2045')
  assert.equal(libmanan.sv, 245000000)
  assert.equal(libmanan.has_attachment, true)
  assert.match(libmanan.directory_name, /LIBMANAN-CABUSAO/i)
  assert.ok(libmanan.annex_match_bases.includes('place-amount'))

  const katipunan = rows.find(row => row.workbook_id === 'sen:r2239')
  const maparat = rows.find(row => row.workbook_id === 'sen:r2241')
  assert.equal(katipunan.has_attachment, true)
  assert.match(katipunan.directory_name, /Katipunan/)
  assert.equal(maparat.has_attachment, true)
  assert.match(maparat.directory_name, /Maparat/)
})

test('place-amount matches Bogwac folder to BOGWAG title (one-letter spelling)', () => {
  const coverage = [
    { senate_id: 'sen:r2180', region: 'Region 9', amount: 20000000,
      title: 'BOGWAG CIS: Establishment of 2 units Solar Pump Irrigation Project' },
    { senate_id: 'sen:other', region: 'Region 9', amount: 20000000,
      title: 'Other CIS: Establishment of 2 units Solar Pump Irrigation Project' },
  ]
  const match = placeAmountMatch(coverage, {
    amount_php: 20000000,
    path: 'REGION 9 [FOR REVIEW]/EGPIP-SOLAR/Bogwac CIS',
    name: 'Bogwac CIS',
    best_match: { senate_id: 'sen:r2180' },
    candidates: [{ senate_id: 'sen:r2180' }],
    pdfs: ['REGION 9 [FOR REVIEW]/EGPIP-SOLAR/Bogwac CIS/POW.pdf'],
  })
  assert.equal(match?.senate_id, 'sen:r2180')
  assert.equal(match?.basis, 'amount-region-place-fuzzy')
})

test('place-amount refuses Bulilan→Bulihan fuzzy and weak maria/munti singles', () => {
  assert.equal(placeAmountMatch([
    { senate_id: 'sen:r1938', region: 'Region 4A', amount: 15000000,
      title: 'Sitio Panagsagan SPIP: … at Barangay Bulihan' },
  ], {
    amount_php: 15000000,
    path: 'REGION 4A [FOR REVIEW]/LRIMO/EPIP-SOLAR/Sta. Cruz RIS - Pila Area Brgy. Bulilan Norte',
    name: 'Sta. Cruz RIS - Pila Area Brgy. Bulilan Norte',
    best_match: { senate_id: 'sen:r1962' },
    candidates: [{ senate_id: 'sen:r1962' }],
  }), null)

  assert.equal(placeAmountMatch([
    { senate_id: 'sen:r27', region: 'Region 1', amount: 5000000,
      title: 'Sta. Maria Burgos NIS: Concreting of Access Road' },
  ], {
    amount_php: 5000000,
    path: 'REGION 1 [FOR REVIEW]/PANGASINAN IMO/EGPIPSOLAR-SANTA MARIA SPIP-5M',
    name: 'EGPIPSOLAR-SANTA MARIA SPIP-5M',
    best_match: { senate_id: 'sen:r1599' },
    candidates: [{ senate_id: 'sen:r1599' }, { senate_id: 'sen:r27' }],
  }), null)
})

test('place-amount refuses Naujan when multiple same-place rows share the amount', () => {
  const coverage = [
    { senate_id: 'sen:r2009', region: 'Region 4B', amount: 10000000,
      title: 'Naujan SPIP: Establishment of 1 unit Solar-Powered Pump' },
    { senate_id: 'sen:r2013', region: 'Region 4B', amount: 10000000,
      title: 'Naujan SPIP 3: Establishment of 1 unit Solar-Powered Pump' },
  ]
  assert.equal(placeAmountMatch(coverage, {
    amount_php: 10000000,
    path: 'REGION 4B [FOR REVIEW]/MOMARO IMO/EPIP/POW - NAUJAN SPIP - 10M',
    name: 'POW - NAUJAN SPIP - 10M',
    best_match: { senate_id: 'sen:r2009' },
    candidates: [{ senate_id: 'sen:r2009' }, { senate_id: 'sen:r2013' }],
    pdfs: ['REGION 4B [FOR REVIEW]/MOMARO IMO/EPIP/POW - NAUJAN SPIP - 10M.pdf'],
  }), null)
})

test('TASMORIS LAT B2 and STA RITA folders split by locality', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage), inventory.packages)
  const lateral = rows.find(row => row.workbook_id === 'sen:r279')
  const starita = rows.find(row => /Sta\. Rita Creek/i.test(row.senate_title || ''))
  assert.equal(lateral.has_attachment, true)
  assert.match(lateral.directory_name, /LAT B2/)
  assert.ok(!/STA\. RITA/.test(lateral.directory_name))
  assert.equal(starita.has_attachment, true)
  assert.match(starita.directory_name, /STA\. RITA/)
  assert.ok(starita.annex_match_bases.includes('amount-first'))
})

test('attachmentFields derives file, directory and Drive columns', () => {
  const fields = attachmentFields({
    drive_url: 'https://drive.google.com/drive/u/0/folders/abc',
    packages: [{
      package_name: 'LASANG RIS',
      package_path: 'REGION XI/LASANG RIS',
      drive_url: 'https://drive.google.com/drive/u/0/folders/abc',
      files: [{ name: 'POW.pdf' }, { name: 'site (photo).pdf' }],
    }],
    files: [{ name: 'POW.pdf' }, { name: 'site (photo).pdf' }],
  })
  assert.equal(fields.has_attachment, true)
  assert.equal(fields.file_attachment_name, 'POW.pdf | site (photo).pdf')
  assert.equal(fields.directory_name, 'REGION XI/LASANG RIS')
  assert.equal(fields.drive_url, 'https://drive.google.com/drive/u/0/folders/abc')
  assert.equal(attachmentFields(null).has_attachment, false)
})

test('secondReadingAttachmentRows cover every Annex A-4 project line', () => {
  const rows = secondReadingAttachmentRows(
    ledger.chains, annex, coverageIndex(inventory.coverage))
  const projects = annex.rows.filter(row => row.kind === 'project')
  assert.equal(rows.length, projects.length)
  assert.equal(rows.length, annex.summary.projects)
  const funded = rows.filter(row => row.funded)
  assert.equal(funded.length, annex.summary.projects - annex.summary.cut_to_zero)
  assert.equal(funded.length, 797)
  assert.ok(rows.every(row => 'has_attachment' in row
    && 'file_attachment_name' in row
    && 'directory_name' in row
    && 'drive_url' in row))
  const withFiles = funded.filter(row => row.has_attachment)
  assert.ok(withFiles.length > 500)
  assert.ok(withFiles.some(row => row.file_attachment_name.includes('.pdf')))
  assert.ok(withFiles.some(row => row.directory_name.includes('/')))
  const summary = summarizeAttachments(funded)
  assert.equal(summary.total, 797)
  assert.equal(summary.withAttachment + summary.withoutAttachment, summary.total)
})

test('Amburayan service road files map to the ₱2.8M road, separate from both repairs', () => {
  const rows = secondReadingAttachmentRows(ledger.chains, annex, coverageIndex(inventory.coverage))
  const road = rows.find(row => row.workbook_id === 'sen:r33')
  assert.equal(road.sv, 2800000)
  assert.ok(road.drive_url.endsWith('/1FKB6e1x2iFX1G6-C-3ZTiqhMUKPkyDjk'))
  for (const id of ['sen:r228', 'sen:r230']) {
    assert.ok(!rows.find(row => row.workbook_id === id).drive_urls.includes(road.drive_url))
  }
})

test('reverse export retains unassigned files and distinguishes filename evidence', () => {
  const path = 'REGION 1 [FOR REVIEW]/AMBURAYAN RIS-2.8M.pdf'
  const data = { ...inventory, manifest_paths: [path], packages: [] }
  const [file] = fileProjectRows(data, [])
  assert.equal(file.filename_candidate_ids, 'sen:r33')
  assert.equal(file.workbook_id, null)
  assert.equal(file.match_status, 'no package')
})

test('a renamed Senate road uses its own file and keeps the Colocol intake separate', () => {
  const index = coverageIndex(inventory.coverage)
  const rows = secondReadingAttachmentRows(ledger.chains, annex, index, inventory.packages)
  const road = rows.find(row => row.workbook_id === 'sen:r39')
  const intake = rows.find(row => row.workbook_id === 'sen:r690')
  assert.match(road.senate_title, /^NVBIS:/)
  assert.match(road.drive_url, /1DpaiQvxiGhlwOZh2d82FCK9QLTebifUJ$/)
  assert.match(intake.drive_url, /1TmQyTbCev2899eGwHPAqROE-5MaaGdbo$/)
  assert.equal(index.get('sen:r39').supported, false)
  const files = fileProjectRows(inventory, rows)
  const file = files.find(f => f.file_path.endsWith(road.file_attachment_name))
  assert.equal(file.funded_annex_ids, road.id)
  assert.equal(file.workbook_id, null)
  const pkg = inventory.packages.find(p => p.id === road.annex_package_ids[0])
  for (const change of [
    { amount_php: 15000000, candidates: [], best_match: null },
    { best_match: { senate_id: 'sen:r690' }, candidates: [{ senate_id: 'sen:r690' }] },
  ]) {
    const result = secondReadingAttachmentRows(ledger.chains, annex, index, [{ ...pkg, ...change }])
    assert.equal(result.find(row => row.id === road.id).has_attachment, false)
  }
})
