#!/usr/bin/env node
/**
 * Emit DPWH Overview flag totals for the funded Senate second-reading
 * Operations population (Annex A-5, second_php > 0). Reuses
 * dpwhSenateDocumentsModel so Overview stays aligned with
 * dpwh-senate-documents.html: HGAB key-document booleans merged with OO1/OO2
 * amendment Drive-folder inventories.
 *
 * Prior Overview thresholds on checked sources: yellow = 4 or 5 of 5,
 * orange = 1–3 of 5, red = 0 of 5. Unchecked HGAB/OO sources stay in
 * unresolved (matching queue) so every funded row is accounted for —
 * except FAP / control lines, which Infra Redflags treats as orange
 * (foreign-assisted / control lines without HGAB review).
 *
 * Usage (repository root):
 *   node scripts/dpwh_overview_second_reading_flags.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  KEY_TYPES,
  amendmentChainEvidence,
  buildSenateDocumentsModel,
} from '../web/src/dpwhSenateDocumentsModel.mjs'
import { dpwhKeyDocuments } from '../web/src/dpwhDocumentTypes.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const REASON_LABELS = {
  yellow: 'Four or five key document types found (HGAB and/or OO1/OO2 folder)',
  orange: 'One to three key document types found',
  orange_fap: 'Foreign-assisted / control line without HGAB review (treated as orange)',
  orange_fap_unlisted: 'FAP loan line not listed under Annex A-5 OPERATIONS (treated as orange)',
  red: 'Checked source found none of the five key document types',
  unresolved: 'No checked HGAB review row and no downloaded OO1/OO2 folder',
  unlisted_controls: 'House control chain not listed under Annex A-5 OPERATIONS',
}

/** Matching-queue slices that remain unresolved (FAP is remapped to orange). */
const UNCHECKED_SLICES = [
  ['senate_insertion', 'Senate insertions (Annex A-5 added rows)'],
  ['nep_restoration', 'NEP restorations without HGAB review'],
  ['other_unchecked', 'Other unchecked funded rows'],
]

const FAP_SLICE = ['fap_or_control', 'FAP / control lines without HGAB review']

/** ODA / loan wording, or the lettered FAP style the House control sheet prints. */
const FAP_TITLE_HINT = /loan|ibrd|adb|jica|kedcf|aiib|world bank|gcl|assisted|oda|edcf|kexim|isdb|ofid/i
const LETTERED_FAP_TITLE = /^[a-z0-9]\.\s/i

/** Unlisted House control lines that are actually FAP loan packages. */
function isFapLikeTitle(title) {
  const text = (title || '').trim()
  if (!text) return false
  return FAP_TITLE_HINT.test(text) || LETTERED_FAP_TITLE.test(text)
}

/** Prior fill-plan thresholds; FAP/control unchecked lines count as orange. */
function overviewFlag(row) {
  if (row.bucket === 'unchecked') {
    return uncheckedSlice(row) === 'fap_or_control' ? 'orange' : 'unresolved'
  }
  if (row.keyCount >= 4) return 'yellow'
  if (row.keyCount === 0) return 'red'
  return 'orange'
}

/** Why an unchecked funded row is not document-scored yet. */
function uncheckedSlice(row) {
  if (row.disposition === 'added' || (row.kind === 'annex' && row.disposition !== 'raised')) {
    return 'senate_insertion'
  }
  if (row.kind === 'control') return 'fap_or_control'
  if (row.kind === 'restored' || row.disposition === 'restored') return 'nep_restoration'
  return 'other_unchecked'
}

const TYPE_LABELS = Object.fromEntries(dpwhKeyDocuments.map(([id, label]) => [id, label]))

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function empty() {
  return { count: 0, amount: 0 }
}

function enrichRecord(row) {
  const flag = overviewFlag(row)
  const foundTypes = KEY_TYPES.filter(type => row.keyDocuments?.[type])
  const oo = (row.ooSources || [])[0]
  const slice = row.bucket === 'unchecked' ? uncheckedSlice(row) : null
  const isFap = slice === 'fap_or_control'
  const reason = isFap ? 'fap_or_control'
    : row.bucket === 'unchecked' ? (slice || 'unchecked')
      : row.keyCount >= 4 ? (row.keyCount === 5 ? 'complete' : 'four_of_five')
        : row.keyCount === 0 ? 'none' : 'one_to_three'
  const sliceLabel = isFap ? FAP_SLICE[1]
    : (slice && UNCHECKED_SLICES.find(([key]) => key === slice)?.[1])
  return {
    id: row.id,
    title: row.title || row.senateTitle || '',
    region: row.region,
    office: row.office,
    program: row.program || '',
    pap: row.pap || '',
    amount: row.second_php,
    disposition: row.disposition,
    dispositionLabel: row.dispositionLabel,
    kind: row.kind,
    flag,
    reason,
    reasonLabel: isFap ? REASON_LABELS.orange_fap : (sliceLabel || REASON_LABELS[flag]),
    // Kept for FAP orange rows so Overview can filter / disaggregate them.
    uncheckedSlice: slice,
    keyCount: row.keyCount,
    reviewCount: row.reviewCount,
    folderChecked: row.folderChecked,
    foundTypes: foundTypes.map(type => TYPE_LABELS[type] || type),
    ooSourceCount: row.ooSources?.length || 0,
    ooPage: oo?.page || null,
    ooLabel: oo ? `${oo.inventory} ${oo.sheet} r${oo.row}` : null,
    hgabId: row.hgabId,
    a5Page: row.a5Page ?? null,
    housePage: row.housePage ?? null,
    projectPage: row.projectPage || null,
  }
}

const ledger = loadJson(join(root, 'web/public/data/dpwh.json'))
const annex = loadJson(join(root, 'web/public/data/dpwh-senate-second-reading.json'))
const reference = loadJson(join(root, 'web/src/dpwhSecondReadingReference.json'))
const oo1 = loadJson(join(root, 'update_oo2_dpwh/oo1/drive_reference_inventory.json'))
const oo2 = loadJson(join(root, 'update_oo2_dpwh/oo2/drive_reference_inventory.json'))

const amendmentEvidence = amendmentChainEvidence([
  { id: 'oo1', page: './dpwh-oo1-documents.html', inventory: oo1 },
  { id: 'oo2', page: './dpwh-oo2-documents.html', inventory: oo2 },
])

const model = buildSenateDocumentsModel({
  chains: ledger.chains,
  annex,
  reference,
  amendmentEvidence,
})

// Flags cover funded second-reading amounts only (Senate version > 0).
const funded = model.records.filter(row => row.second_php > 0)
const cutOrZero = model.records.filter(row => !(row.second_php > 0))
const flags = {
  yellow: empty(),
  orange: empty(),
  red: empty(),
  green: empty(),
  unresolved: empty(),
}
const bucketCounts = { complete: 0, partial: 0, none: 0, unchecked: 0 }
const thresholdCounts = { four_or_five: 0, one_to_three: 0, none: 0, unchecked: 0 }
let ooTouched = 0
let ooUpgraded = 0

for (const row of funded) {
  const flag = overviewFlag(row)
  flags[flag].count += 1
  flags[flag].amount += row.second_php
  bucketCounts[row.bucket] += 1
  if (row.bucket === 'unchecked') thresholdCounts.unchecked += 1
  else if (row.keyCount >= 4) thresholdCounts.four_or_five += 1
  else if (row.keyCount === 0) thresholdCounts.none += 1
  else thresholdCounts.one_to_three += 1
  if (row.ooSources?.length) {
    ooTouched += 1
    if (row.reviewCount != null && row.keyCount > row.reviewCount) ooUpgraded += 1
  }
}

const excludedControlRecords = (model.excludedHouseControls || []).map(row => {
  const isFap = isFapLikeTitle(row.title)
  return {
    id: row.id,
    title: row.title || '',
    region: row.region,
    office: row.office,
    program: row.program,
    pap: row.pap,
    amount: row.amount,
    disposition: null,
    dispositionLabel: null,
    kind: row.kind || 'control',
    // Infra Redflags: FAP loan lines count as orange even when the House
    // control line is not listed under Annex A-5 OPERATIONS.
    flag: isFap ? 'orange' : 'unlisted_controls',
    reason: isFap ? 'unlisted_fap_control' : 'unlisted_house_control',
    reasonLabel: isFap ? REASON_LABELS.orange_fap_unlisted : REASON_LABELS.unlisted_controls,
    unlistedSlice: isFap ? 'unlisted_fap' : 'unlisted_other',
    uncheckedSlice: null,
    keyCount: null,
    reviewCount: null,
    folderChecked: false,
    foundTypes: [],
    ooSourceCount: 0,
    ooPage: null,
    ooLabel: null,
    hgabId: null,
    page: row.housePage,
    a5Page: null,
    housePage: row.housePage ?? null,
    projectPage: null,
  }
})
const records = [...funded.map(enrichRecord), ...excludedControlRecords]
const amount = funded.reduce((sum, row) => sum + row.second_php, 0)
const flagSumCount = Object.values(flags).reduce((sum, bucket) => sum + bucket.count, 0)
const flagSumAmount = Object.values(flags).reduce((sum, bucket) => sum + bucket.amount, 0)

const fapOrange = empty()
const uncheckedBreakdown = Object.fromEntries(UNCHECKED_SLICES.map(([key]) => [key, empty()]))
const unlistedBreakdown = {
  unlisted_fap: empty(),
  unlisted_other: empty(),
}
for (const row of records) {
  if (row.uncheckedSlice === 'fap_or_control') {
    fapOrange.count += 1
    fapOrange.amount += row.amount
    continue
  }
  if (row.flag === 'unlisted_controls') {
    const bucket = row.unlistedSlice === 'unlisted_other'
      ? unlistedBreakdown.unlisted_other
      : unlistedBreakdown.unlisted_fap
    bucket.count += 1
    bucket.amount += row.amount
    continue
  }
  if (row.flag === 'orange' && row.unlistedSlice === 'unlisted_fap') {
    // Unlisted FAP loan lines: orange in flags, but still tracked as an
    // unlisted sub-slice so the House-control breakout remains visible.
    unlistedBreakdown.unlisted_fap.count += 1
    unlistedBreakdown.unlisted_fap.amount += row.amount
    continue
  }
  if (row.flag !== 'unresolved' || !row.uncheckedSlice) continue
  const bucket = uncheckedBreakdown[row.uncheckedSlice] ?? uncheckedBreakdown.other_unchecked
  bucket.count += 1
  bucket.amount += row.amount
}

// Document-scored orange excludes FAP remaps (still orange in flags.orange).
const scoredOrangeCount = flags.orange.count - fapOrange.count
const scoredOrangeAmount = flags.orange.amount - fapOrange.amount
const checkedCount = flags.yellow.count + scoredOrangeCount + flags.red.count + flags.green.count
const checkedAmount = flags.yellow.amount + scoredOrangeAmount + flags.red.amount + flags.green.amount

const opsControl = model.operations.control
const excludedControls = model.excluded.house_controls_php || 0
const excludedControlCount = model.excluded.house_controls || 0
// Funded flag pesos + unlisted House controls = printed Annex A-5 OPERATIONS SV.
const operationsSvReconciled = amount + excludedControls
const operationsControl = {
  name: opsControl?.name || 'OPERATIONS',
  pdf_page: opsControl?.pdf_page ?? null,
  gab_php: opsControl?.gab_php ?? null,
  sv_php: opsControl?.sv_php ?? null,
  funded_flag_amount: amount,
  funded_flag_count: funded.length,
  excluded_house_controls_count: excludedControlCount,
  excluded_house_controls_php: excludedControls,
  reconciled_sv_php: operationsSvReconciled,
  tallies: opsControl?.sv_php === operationsSvReconciled,
}

const payload = {
  schema_version: 1,
  population: 'dpwh_senate_second_reading_operations_funded',
  source: 'web/public/data/dpwh-senate-second-reading.json',
  inventories: [
    'update_oo2_dpwh/oo1/drive_reference_inventory.json',
    'update_oo2_dpwh/oo2/drive_reference_inventory.json',
  ],
  funded: funded.length,
  amount,
  population_records: model.records.length,
  cut_or_zero: cutOrZero.length,
  cut_or_zero_house_amount: cutOrZero.reduce((sum, row) => sum + (row.house_php || 0), 0),
  excluded: model.excluded,
  operationsControl,
  flags,
  uncheckedSlices: UNCHECKED_SLICES.map(([key, label]) => ({
    key, label, ...uncheckedBreakdown[key],
  })),
  fapOrange: {
    key: FAP_SLICE[0],
    label: FAP_SLICE[1],
    ...fapOrange,
    note: 'Counted under orange (Infra Redflags); not a matching-queue failure',
  },
  unlistedSlices: [
    {
      key: 'unlisted_fap',
      label: 'Unlisted FAP loan lines (House control, not in OPERATIONS)',
      ...unlistedBreakdown.unlisted_fap,
    },
    {
      key: 'unlisted_other',
      label: 'Other unlisted House controls (mostly lump sums)',
      ...unlistedBreakdown.unlisted_other,
    },
  ],
  coverage: {
    funded: funded.length,
    amount,
    cut_or_zero: cutOrZero.length,
    cut_or_zero_house_amount: cutOrZero.reduce((sum, row) => sum + (row.house_php || 0), 0),
    flag_sum_count: flagSumCount,
    flag_sum_amount: flagSumAmount,
    checked_count: checkedCount,
    checked_amount: checkedAmount,
    scored_orange_count: scoredOrangeCount,
    scored_orange_amount: scoredOrangeAmount,
    fap_orange_count: fapOrange.count,
    fap_orange_amount: fapOrange.amount,
    unchecked_count: flags.unresolved.count,
    unchecked_amount: flags.unresolved.amount,
    operations_sv_php: operationsControl.sv_php,
    operations_gab_php: operationsControl.gab_php,
    reconciled_sv_php: operationsControl.reconciled_sv_php,
    tallies_operations_sv: operationsControl.tallies,
    complete: bucketCounts.complete,
    partial: bucketCounts.partial,
    none: bucketCounts.none,
    unchecked: bucketCounts.unchecked,
    four_or_five: thresholdCounts.four_or_five,
    one_to_three: thresholdCounts.one_to_three,
    oo_touched: ooTouched,
    oo_upgraded: ooUpgraded,
    key_types: KEY_TYPES.length,
    yellow_rule: 'keyCount >= 4',
    orange_rule: 'keyCount 1-3, plus FAP/control unchecked remapped to orange',
    red_rule: 'keyCount === 0',
    unresolved_rule: 'unchecked source except FAP/control',
    unchecked_breakdown: uncheckedBreakdown,
    fap_orange: fapOrange,
  },
  records,
}

process.stdout.write(JSON.stringify(payload) + '\n')
