import { attachNiaSecondReading } from './niaSecondReading.mjs'
import { bucket, buckets, groupName, groupRows, pct, summarize } from './niaCoverageModel.mjs'

// Document flags for the Senate second-reading population. Workbook POW /
// picture indicators transfer only through a single hearing-workbook ID.
// Join failures are named exactly — there is no catch-all "matching queue".
export const flagLabels = {
  yellow: 'POW + pictures',
  orange: 'POW or pictures only',
  red: 'No attributed package',
  a4_only: 'Unlinked A-4 row',
  no_workbook: 'No hearing workbook',
  ambiguous_workbook: 'Multiple hearing workbooks',
  workbook_unmapped: 'Workbook not in POW inventory',
}
export const flagRules = {
  yellow: 'Unique workbook mapping with both POW and pictures attributed',
  orange: 'Unique workbook mapping with exactly one of POW or pictures',
  red: 'Unique workbook mapping with neither POW nor pictures attributed',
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

export function documentFlag(coverageRow) {
  if (!coverageRow) return null
  if (coverageRow.has_pow && coverageRow.has_photos) return 'yellow'
  if (coverageRow.has_pow || coverageRow.has_photos) return 'orange'
  return 'red'
}

/** Classify the workbook join before any POW/picture flag is assigned. */
export function joinStatus(chain, coverageByWorkbook) {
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
  return { flag: documentFlag(coverage), workbookId, coverage }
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
export function secondReadingCoverageRows(chains, annex, coverageByWorkbook) {
  const linked = attachNiaSecondReading(chains, annex, { includeOrphans: true })
  const rows = []
  for (const chain of linked) {
    const second = chain.secondReading
    if (!second || !(second.sv_php > 0)) continue
    const { flag, workbookId, coverage } = joinStatus(chain, coverageByWorkbook)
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
  return rows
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
