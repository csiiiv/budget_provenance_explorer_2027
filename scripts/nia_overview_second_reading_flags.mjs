#!/usr/bin/env node
/**
 * Emit NIA Overview flag totals for the funded Senate second-reading Annex A-4
 * population. Reuses the same join + POW/picture classifier as
 * nia-second-reading-documents.html so Overview stays aligned with that page.
 *
 * Also surfaces package / Drive detail for the Overview modal, and promotes
 * red rows whose POW inventory still has a unique weak-but-plausible package
 * (amount-agreed best match) that the strong-match gate left unattributed.
 *
 * Usage (repository root):
 *   node scripts/nia_overview_second_reading_flags.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { selectDrop } from '../web/src/niaCoverageModel.mjs'
import {
  coverageIndex,
  flagRules,
  secondReadingCoverageRows,
  summarizeFlags,
} from '../web/src/niaSecondReadingCoverageModel.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const ledger = JSON.parse(readFileSync(join(root, 'web/public/data/nia.json'), 'utf8'))
const annex = JSON.parse(readFileSync(join(root, 'web/public/data/nia/senate-second-reading.json'), 'utf8'))
const raw = JSON.parse(readFileSync(
  join(root, 'analysis-nia/data/program_of_works/pow_review_availability.json'), 'utf8'))

const REASON_LABELS = {
  yellow: 'Location + POW + pictures attributed',
  orange: 'Location present; supporting documents incomplete',
  red: 'No location and no attributed package',
  a4_only: 'Unlinked A-4 row (no SCR chain / hearing workbook)',
  no_workbook: 'SCR-linked chain with an empty workbook attachment',
  ambiguous_workbook: 'Multiple hearing-workbook IDs on the chain',
  workbook_unmapped: 'Workbook ID absent from the POW inventory',
  package_support: 'Weak-but-plausible POW package (not strong-attributed in inventory)',
}

/** Rows that still lack attributed docs — candidates for weak-package promotion. */
function needsDocSupport(row) {
  return row.flag === 'red' || (row.flag === 'orange' && !row.has_pow && !row.has_photos)
}

const joinKeys = ['a4_only', 'no_workbook', 'ambiguous_workbook', 'workbook_unmapped']
const empty = () => ({ count: 0, amount: 0 })

function basename(path = '') {
  return String(path).split('/').filter(Boolean).at(-1) || ''
}

function tokens(value) {
  return new Set(String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')
    .split(' ').filter(word => word.length > 2))
}

function jaccard(a, b) {
  const A = tokens(a)
  const B = tokens(b)
  if (!A.size || !B.size) return 0
  let shared = 0
  for (const word of A) if (B.has(word)) shared += 1
  return shared / (A.size + B.size - shared)
}

function amountClose(a, b) {
  if (!(a > 0) || !(b > 0)) return false
  const ratio = Math.max(a, b) / Math.min(a, b)
  return ratio <= 1.5
}

function packageFlag(pkg) {
  const pow = pkg.pow_pdf_count > 0
  const photos = pkg.photo_count > 0
  if (pow && photos) return 'yellow'
  if (pow || photos) return 'orange'
  return null
}

function packageSummary(pkg) {
  return {
    name: pkg.name || basename(pkg.path) || null,
    path: pkg.path || pkg.package_path || null,
    driveUrl: pkg.drive_url || null,
    matchStrength: pkg.match_strength || null,
    score: pkg.best_match?.score ?? null,
    amount: pkg.amount_php ?? pkg.best_match?.amount ?? null,
    powCount: pkg.pow_pdf_count || 0,
    photoCount: pkg.photo_count || 0,
    docCount: pkg.doc_count || 0,
    fileNames: [...new Set((pkg.files || []).map(file => file.name || basename(file.path)).filter(Boolean))],
  }
}

/** Unique weak/review packages whose best_match points at a red workbook. */
function nearMissByWorkbook(inventory, redRows) {
  const redById = new Map(redRows.map(row => [row.workbook_id, row]))
  const candidates = new Map()
  for (const pkg of inventory.packages || []) {
    const strength = pkg.match_strength
    if (strength !== 'weak' && strength !== 'review') continue
    const senateId = pkg.best_match?.senate_id
    const row = senateId && redById.get(senateId)
    if (!row) continue
    const pkgAmount = pkg.amount_php ?? pkg.best_match?.amount
    if (!amountClose(pkgAmount, row.amount)) continue
    const score = pkg.best_match?.score ?? 0
    const sim = Math.max(jaccard(pkg.name, row.title), jaccard(pkg.path, row.title))
    // Keep clear name hits (Compra/Langca/Kamalig) and high inventory scores
    // (MPIS/ARIS acronym packages). Skip low-score multi-system folders.
    if (score < 0.55 && sim < 0.25) continue
    if (!packageFlag(pkg)) continue
    const current = candidates.get(senateId)
    if (!current || score > (current.score || 0)) {
      candidates.set(senateId, { ...packageSummary(pkg), score, similarity: sim })
    }
  }
  return candidates
}

function enrichRecord(row, nearMiss) {
  const overviewFlag = joinKeys.includes(row.flag) ? 'unresolved' : row.flag
  const packages = (row.packages || []).map(pkg => packageSummary({
    ...pkg,
    name: pkg.package_name || pkg.name,
    path: pkg.package_path || pkg.path,
    pow_pdf_count: pkg.pow_pdf_count ?? row.pow_pdf_count,
    photo_count: pkg.photo_count ?? row.photo_count,
    doc_count: pkg.doc_count ?? row.doc_count,
    files: pkg.files || [],
  }))
  const files = row.files?.length
    ? row.files
    : packages.flatMap(pkg => (pkg.fileNames || []).map(name => ({ name })))
  const fileNames = [...new Set(files.map(file => file.name || basename(file.path)).filter(Boolean))]
  const candidate = row.workbook_id ? nearMiss.get(row.workbook_id) : null
  return {
    id: row.id,
    title: row.title,
    region: row.region,
    province: row.province,
    category: row.category,
    amount: row.amount,
    page: row.page,
    flag: overviewFlag,
    reason: row.flag,
    reasonLabel: REASON_LABELS[row.flag] || row.flag_rule || row.flag,
    flagRule: flagRules[row.flag] || null,
    workbookId: row.workbook_id,
    hasLocation: row.has_location,
    hasPow: row.has_pow,
    hasPhotos: row.has_photos,
    supported: row.supported,
    docCount: row.doc_count || 0,
    powCount: row.pow_pdf_count || 0,
    photoCount: row.photo_count || 0,
    matchStrength: row.match_strength || null,
    driveUrl: row.drive_url || packages.find(pkg => pkg.driveUrl)?.driveUrl || null,
    packages,
    fileNames,
    packagePaths: packages.map(pkg => pkg.path).filter(Boolean),
    candidatePackage: needsDocSupport({
      flag: overviewFlag, has_pow: row.has_pow, has_photos: row.has_photos,
    }) ? candidate || null : null,
  }
}

function applyPackageSupportOverrides(records, flags) {
  const nextFlags = Object.fromEntries(
    Object.entries(flags).map(([key, value]) => [key, { ...value }]),
  )
  let promoted = 0
  const nextRecords = records.map((row) => {
    if (!row.candidatePackage || !needsDocSupport({
      flag: row.flag, has_pow: row.hasPow, has_photos: row.hasPhotos,
    })) return row
    const nextFlag = packageFlag({
      pow_pdf_count: row.candidatePackage.powCount,
      photo_count: row.candidatePackage.photoCount,
    })
    if (!nextFlag) return row
    if (nextFlag !== row.flag) {
      nextFlags[row.flag].count -= 1
      nextFlags[row.flag].amount -= row.amount
      nextFlags[nextFlag].count += 1
      nextFlags[nextFlag].amount += row.amount
    }
    promoted += 1
    return {
      ...row,
      flag: nextFlag,
      reason: 'package_support',
      reasonLabel: REASON_LABELS.package_support,
      hasPow: row.candidatePackage.powCount > 0,
      hasPhotos: row.candidatePackage.photoCount > 0,
      supported: true,
      docCount: row.candidatePackage.docCount,
      powCount: row.candidatePackage.powCount,
      photoCount: row.candidatePackage.photoCount,
      matchStrength: row.candidatePackage.matchStrength,
      driveUrl: row.driveUrl || row.candidatePackage.driveUrl,
      packages: [row.candidatePackage],
      fileNames: row.candidatePackage.fileNames || [],
      packagePaths: row.candidatePackage.path ? [row.candidatePackage.path] : [],
      supportNote: `Inventory left this as ${row.candidatePackage.matchStrength} `
        + `(score ${(row.candidatePackage.score ?? 0).toFixed(2)}); Overview treats the `
        + 'unique amount-agreed package as supporting evidence.',
    }
  })
  return { records: nextRecords, flags: nextFlags, promoted }
}

const inventory = selectDrop(raw, {})
const byWorkbook = coverageIndex(inventory.coverage)
const rows = secondReadingCoverageRows(ledger.chains, annex, byWorkbook, inventory.packages)
const summary = summarizeFlags(rows)

const flags = {
  yellow: { ...summary.yellow },
  orange: { ...summary.orange },
  red: { ...summary.red },
  green: empty(),
  unresolved: empty(),
}
for (const key of joinKeys) {
  flags.unresolved.count += summary[key].count
  flags.unresolved.amount += summary[key].amount
}

const nearMiss = nearMissByWorkbook(inventory, rows.filter(needsDocSupport))
const enriched = rows.map(row => enrichRecord(row, nearMiss))
const { records, flags: finalFlags, promoted } = applyPackageSupportOverrides(enriched, flags)

const payload = {
  schema_version: 1,
  population: 'nia_senate_second_reading',
  source: 'web/public/data/nia/senate-second-reading.json',
  inventory: 'analysis-nia/data/program_of_works/pow_review_availability.json',
  funded: summary.funded,
  amount: summary.amount,
  assigned: summary.assigned,
  unassigned: summary.unassigned,
  package_support_promotions: promoted,
  join_failures: {
    a4_only: summary.a4_only,
    no_workbook: summary.no_workbook,
    ambiguous_workbook: summary.ambiguous_workbook,
    workbook_unmapped: summary.workbook_unmapped,
  },
  flags: finalFlags,
  coverage: {
    funded: summary.funded,
    assigned: summary.assigned,
    with_pow: summary.pow + records.filter(r => r.reason === 'package_support' && r.hasPow).length,
    with_photos: summary.photos + records.filter(r => r.reason === 'package_support' && r.hasPhotos).length,
    supported: summary.supported + promoted,
    package_support: promoted,
  },
  records,
}

process.stdout.write(JSON.stringify(payload) + '\n')
