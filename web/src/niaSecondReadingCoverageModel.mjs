import {
  amountFirstMatch, placeAmountMatch, acronymLocalityMatch, filenameIndex,
} from './niaFilenameMatch.mjs'
import { attachNiaSecondReading } from './niaSecondReading.mjs'
import { bucket, buckets, groupName, groupRows, pct, summarize } from './niaCoverageModel.mjs'

// Document flags for the Senate second-reading population. Workbook POW /
// picture indicators transfer only through a single hearing-workbook ID.
// Location uses the Annex A-4 path (region / province) or printed coords.
// Join failures are named exactly — there is no catch-all "matching queue".
export const flagLabels = {
  yellow: 'Location + POW + pictures',
  orange: 'Location, incomplete docs',
  red: 'No location and no docs',
  a4_only: 'Unlinked A-4 row',
  no_workbook: 'No hearing workbook',
  ambiguous_workbook: 'Multiple hearing workbooks',
  workbook_unmapped: 'Workbook not in POW inventory',
}
export const flagRules = {
  yellow: 'Has location and a unique workbook mapping with both POW and pictures attributed',
  orange: 'Has location, but supporting documents are incomplete (missing POW and/or pictures, or unattributed)',
  red: 'No location information and no attributed POW / pictures',
  a4_only: 'Funded Annex A-4 row with no SCR chain, so no hearing-workbook ID to join',
  no_workbook: 'SCR-linked chain whose workbook attachment is empty',
  ambiguous_workbook: 'SCR-linked chain with two or more hearing-workbook rows',
  workbook_unmapped: 'Exactly one workbook ID, but it is absent from the POW inventory',
}
export const flagTone = {
  yellow: 'both', orange: 'pow', red: 'none',
  a4_only: 'other', no_workbook: 'other',
  ambiguous_workbook: 'other', workbook_unmapped: 'other',
}
export const assignedFlags = ['yellow', 'orange', 'red']
export const unassignedFlags = ['a4_only', 'no_workbook', 'ambiguous_workbook', 'workbook_unmapped']

export function hasLocationInfo(second) {
  if (!second) return false
  if (regionOf(second) || provinceOf(second)) return true
  return (second.hb_coords?.length || 0) + (second.senate_coords?.length || 0) > 0
}

/** POW/pictures plus location: complete docs stay yellow; incomplete docs with
 *  location are orange; red is reserved for missing location and missing docs. */
export function documentFlag(coverageRow, { hasLocation = false } = {}) {
  if (!coverageRow) return null
  if (coverageRow.has_pow && coverageRow.has_photos) return 'yellow'
  if (coverageRow.has_pow || coverageRow.has_photos) return 'orange'
  return hasLocation ? 'orange' : 'red'
}

/** Classify the workbook join before any POW/picture flag is assigned. */
export function joinStatus(chain, coverageByWorkbook, { hasLocation = false } = {}) {
  const workbook = chain.workbook || []
  if (!chain.senate && workbook.length === 0) {
    return { flag: 'a4_only', workbookId: null, coverage: null }
  }
  if (workbook.length === 0) {
    return { flag: 'no_workbook', workbookId: null, coverage: null }
  }
  if (workbook.length > 1) {
    return { flag: 'ambiguous_workbook', workbookId: null, coverage: null }
  }
  const workbookId = workbook[0].id
  const coverage = coverageByWorkbook.get(workbookId) ?? null
  if (!coverage) {
    return { flag: 'workbook_unmapped', workbookId, coverage: null }
  }
  return { flag: documentFlag(coverage, { hasLocation }), workbookId, coverage }
}

function regionOf(row) {
  return row?.path?.at(-2) || row?.path?.at(-1) || null
}

function categoryOf(row) {
  return row?.path?.[3] || row?.path?.[2] || null
}

function provinceOf(row) {
  const province = row?.path?.at(-1)
  const region = regionOf(row)
  return province && province !== region ? province : null
}

/**
 * Build one assessment row per funded Senate second-reading Annex A-4 project.
 * Amounts use the printed second-reading Senate version (sv). Coverage comes
 * from the POW inventory keyed by hearing-workbook ID.
 */
export function secondReadingCoverageRows(chains, annex, coverageByWorkbook, packages = []) {
  // A repeated House allocation alone cannot establish workbook ownership.
  const linked = attachNiaSecondReading(chains, annex, { includeOrphans: true, linkRepeated: false })
  const rows = []
  for (const chain of linked) {
    const second = chain.secondReading
    if (!second || !(second.sv_php > 0)) continue
    const hasLocation = hasLocationInfo(second)
    const { flag, workbookId, coverage } = joinStatus(chain, coverageByWorkbook, { hasLocation })
    rows.push({
      id: second.id,
      title: second.senate_title || second.hb_title || second.title,
      region: regionOf(second),
      category: categoryOf(second),
      province: provinceOf(second),
      amount: second.sv_php,
      house_amount: second.gab_php ?? null,
      page: second.pdf_page ?? second.page ?? null,
      basis: second.basis ?? null,
      orphan: !chain.senate,
      workbook_count: chain.workbook?.length ?? 0,
      workbook_id: workbookId,
      flag,
      flag_rule: flagRules[flag],
      has_location: hasLocation,
      supported: coverage?.supported ?? false,
      has_pow: coverage?.has_pow ?? false,
      has_photos: coverage?.has_photos ?? false,
      pdf_confirmed: coverage?.pdf_confirmed ?? false,
      doc_count: coverage?.doc_count ?? 0,
      pow_pdf_count: coverage?.pow_pdf_count ?? 0,
      photo_count: coverage?.photo_count ?? 0,
      packages: coverage?.packages ?? [],
      files: coverage?.files ?? coverage?.packages?.flatMap(pkg => pkg.files || []) ?? [],
      last_sync_drive: coverage?.last_sync_drive ?? null,
      drive_url: coverage?.drive_url ?? null,
      match_strength: coverage?.match_strength ?? null,
      senate_id: workbookId,
    })
  }
  attachAnnexFiles(rows, packages, [...coverageByWorkbook.values()])
  return rows
}

// The Senate can change the system name while retaining the House allocation.
// Resolve unassigned packages at the Annex stage only, leaving workbook history intact.
// Pass 1 (title): the printed title prefix appears in the filename.
// Pass 2 (amount-first): the filename abbreviates the system to its initials
// (ARIS = Abra River Irrigation System, VIS = Visitacion IS) and appends the
// allocation (…-3M). Lookup uses workbook titles (not Annex reprints) so two
// same-system Annex rows at one amount do not create a false initials tie when
// only one workbook title still carries the system name. Agreement is any
// top-N workbook candidate, not only best_match.
function attachAnnexFiles(rows, packages, workbookCoverage = []) {
  if (!packages.length) return
  const lookup = filenameIndex(rows.map(row => ({ ...row, senate_id: row.id })))
  const byWorkbook = new Map(rows.filter(row => row.senate_id).map(row => [row.senate_id, row]))
  const byId = new Map(rows.map(row => [row.id, row]))
  const amountCoverage = workbookCoverage.length ? workbookCoverage : rows
  // Annex titles as a fallback index (orphans have no workbook id).
  const annexCoverage = rows.map(row => ({
    senate_id: row.senate_id || row.id,
    title: row.title,
    region: row.region,
    amount: row.amount,
  }))
  const attributed = new Set()
  for (const pkg of packages) {
    if (attributed.has(pkg.id)) continue
    const hits = new Set()
    if (pkg.match_strength !== 'strong') {
      for (const path of pkg.pdfs || []) {
        const { amount, candidates } = lookup(path)
        if (amount && amount === pkg.amount_php) {
          for (const id of candidates) hits.add(id)
        }
      }
    }
    if (hits.size === 1) {
      const row = byId.get([...hits][0])
      if (row?.workbook_id && row.workbook_id === pkg.best_match?.senate_id) {
        attributePackage(row, pkg)
        attributed.add(pkg.id)
        continue
      }
    } else if (hits.size > 1) {
      continue
    }
    // Amount-first / acronym-locality: also reconsider strong packages whose
    // best_match workbook has no funded Annex row (e.g. both TASMORIS 15M
    // folders ranked onto an unlinked Sta. Rita workbook).
    const attempts = [
      amountFirstMatch(amountCoverage, pkg),
      amountFirstMatch(annexCoverage, pkg),
      (() => {
        // Workbook-free matches are only for Annex orphans (no workbook id).
        const open = amountFirstMatch(annexCoverage, pkg, { requireWorkbook: false })
        if (!open?.basis?.includes('locality')) return null
        if (byId.has(open.senate_id) && !byWorkbook.has(open.senate_id)) return open
        return null
      })(),
      placeAmountMatch(amountCoverage, pkg),
      placeAmountMatch(annexCoverage, pkg),
      acronymLocalityMatch(amountCoverage, pkg),
      acronymLocalityMatch(annexCoverage, pkg),
    ]
    for (const match of attempts) {
      if (!match) continue
      const row = byWorkbook.get(match.senate_id) || byId.get(match.senate_id)
      if (!row || packageAlreadyOn(row, pkg)) continue
      const basis = match.basis?.startsWith('acronym') ? 'acronym-locality'
        : match.basis?.includes('place') ? 'place-amount'
          : 'amount-first'
      attributePackage(row, pkg, basis)
      attributed.add(pkg.id)
      break
    }
  }
}

function packageAlreadyOn(row, pkg) {
  return (row.packages || []).some(p => p.package_id === pkg.id || p.id === pkg.id)
}

function attributePackage(row, pkg, matchBasis) {
  if (packageAlreadyOn(row, pkg)) return
  row.packages = [...row.packages, {
    ...pkg, package_id: pkg.id, package_path: pkg.path, package_name: pkg.name,
    annex_match: true, match_basis: matchBasis || 'title',
  }]
  row.files = [...row.files, ...(pkg.files || [])]
  row.drive_url ||= pkg.drive_url
  row.supported = true
  row.doc_count += pkg.doc_count
  row.pow_pdf_count += pkg.pow_pdf_count
  row.photo_count += pkg.photo_count
  row.has_pow ||= pkg.pow_pdf_count > 0
  row.has_photos ||= pkg.photo_count > 0
  row.flag = documentFlag(row, { hasLocation: row.has_location })
  row.flag_rule = flagRules[row.flag]
}

export function summarizeFlags(rows) {
  const empty = () => ({ count: 0, amount: 0 })
  const totals = {
    yellow: empty(), orange: empty(), red: empty(),
    a4_only: empty(), no_workbook: empty(),
    ambiguous_workbook: empty(), workbook_unmapped: empty(),
    funded: 0, amount: 0, supported: 0, pow: 0, photos: 0,
    assigned: 0, assignedAmount: 0, unassigned: 0, unassignedAmount: 0,
  }
  for (const row of rows) {
    totals.funded += 1
    totals.amount += row.amount || 0
    const bucket = totals[row.flag]
    bucket.count += 1
    bucket.amount += row.amount || 0
    if (assignedFlags.includes(row.flag)) {
      totals.assigned += 1
      totals.assignedAmount += row.amount || 0
      if (row.supported) totals.supported += 1
      if (row.has_pow) totals.pow += 1
      if (row.has_photos) totals.photos += 1
    } else {
      totals.unassigned += 1
      totals.unassignedAmount += row.amount || 0
    }
  }
  return totals
}

export function coverageIndex(coverageRows) {
  const byId = new Map()
  for (const row of coverageRows) {
    if (byId.has(row.senate_id)) throw new Error(`Duplicate workbook coverage id ${row.senate_id}`)
    byId.set(row.senate_id, row)
  }
  return byId
}

export function groupFlagRows(rows, field) {
  const groups = new Map()
  for (const row of rows) {
    const name = groupName(row[field])
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(row)
  }
  return [...groups].map(([name, values]) => ({
    name,
    ...summarizeFlags(values),
  })).sort((a, b) => b.funded - a.funded || a.name.localeCompare(b.name))
}

export { bucket, buckets, groupName, groupRows, pct, summarize }
