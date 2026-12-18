import { attachSecondReading } from './fmrSecondReading.mjs'

export function fmrChains(data, includeOrphans = false) {
  if (!data) return []
  const chains = attachSecondReading(data, { includeOrphans })
  return attachBicam(chains, data.bicam?.rows, { includeOrphans })
}

// BICAM stage attachment for FMR chains — mirrors fmrSecondReading.mjs.
//
// Classification is factorial on funded presence across
// NEP → HGAB → SGAB → BICAM (4-char Y/n code), plus an optional
// House→BICAM delta (kept / renamed / repriced). Cut halves of linked
// replace pairs are role=absorbed_cut and are not primary facet chips.

const regionKeyOf = (row) => row.region_key || row.region

export function bicamOutcomeOf(chain) {
  return chain?.bicam?.outcome ?? null
}

/** NEP|HGAB|SGAB|BICAM presence codes → labels (facet values). */
export const bicamOutcomeLabels = {
  YYYY: 'Carried all stages',
  YYnY: 'Restored after Senate cut (NEP+House)',
  YYYn: 'Cut by BICAM (was in Senate)',
  YYnn: 'Cut by Senate and BICAM',
  YnYY: 'Restored from NEP (House dropped)',
  YnnY: 'Restored from NEP at BICAM only',
  YnYn: 'Senate restored NEP; BICAM cut',
  Ynnn: 'Dropped after NEP',
  nYYY: 'House insertion carried',
  nYnY: 'Restored House insertion after Senate cut',
  nYYn: 'House insertion cut by BICAM',
  nYnn: 'House insertion cut by Senate and BICAM',
  nnYY: 'Senate insertion kept',
  nnnY: 'New at BICAM',
  nnYn: 'Senate insertion cut by BICAM',
  nnnn: 'No amount shown',
}

export const bicamDeltaLabels = {
  kept: 'Kept',
  renamed: 'Renamed',
  repriced: 'Repriced',
}

/** Facet / legend order — presence codes with short rules. */
export const bicamOutcomeCategories = [
  { key: 'YYYY', label: bicamOutcomeLabels.YYYY, tone: 'restated',
    rule: 'Funded in NEP, House, Senate 2R and BICAM' },
  { key: 'nYYY', label: bicamOutcomeLabels.nYYY, tone: 'restated',
    rule: 'House insertion carried through Senate and BICAM' },
  { key: 'YYnY', label: bicamOutcomeLabels.YYnY, tone: 'reinstated',
    rule: 'NEP+House funded; Senate zeroed; BICAM funds again' },
  { key: 'nYnY', label: bicamOutcomeLabels.nYnY, tone: 'reinstated',
    rule: 'House insertion; Senate zeroed; BICAM restores' },
  { key: 'YnYY', label: bicamOutcomeLabels.YnYY, tone: 'reinstated',
    rule: 'NEP funded; House never carried; Senate+BICAM fund' },
  { key: 'YnnY', label: bicamOutcomeLabels.YnnY, tone: 'reinstated',
    rule: 'NEP funded; House and Senate absent; BICAM restores' },
  { key: 'YYYn', label: bicamOutcomeLabels.YYYn, tone: 'cut',
    rule: 'NEP+House+Senate funded; BICAM zeros' },
  { key: 'nYYn', label: bicamOutcomeLabels.nYYn, tone: 'cut',
    rule: 'House insertion; Senate funded; BICAM zeros' },
  { key: 'YYnn', label: bicamOutcomeLabels.YYnn, tone: 'cut',
    rule: 'NEP+House funded; Senate and BICAM both zero' },
  { key: 'nYnn', label: bicamOutcomeLabels.nYnn, tone: 'cut',
    rule: 'House insertion; Senate and BICAM both zero' },
  { key: 'nnYY', label: bicamOutcomeLabels.nnYY, tone: 'inserted',
    rule: 'Senate insertion kept at BICAM (no NEP/House)' },
  { key: 'nnnY', label: bicamOutcomeLabels.nnnY, tone: 'inserted',
    rule: 'First appears funded at BICAM' },
  { key: 'nnYn', label: bicamOutcomeLabels.nnYn, tone: 'cut',
    rule: 'Senate insertion; BICAM zeros' },
  { key: 'YnYn', label: bicamOutcomeLabels.YnYn, tone: 'cut',
    rule: 'NEP funded; House dropped; Senate funded; BICAM zeros' },
  { key: 'Ynnn', label: bicamOutcomeLabels.Ynnn, tone: 'none',
    rule: 'Only NEP funded among the four stages' },
  { key: 'nnnn', label: bicamOutcomeLabels.nnnn, tone: 'none',
    rule: 'Dashes on both annex sides / no funded stage' },
]

export const bicamOutcomeFacet = {
  key: 'house_bicam',
  label: 'NEP → House → Senate → BICAM',
  options: Object.values(bicamOutcomeLabels),
}

function stageOf(row) {
  const clean = title => title && title !== 'nan' ? title : null
  const presence = row.presence || row.outcome
  return {
    id: row.id,
    title: clean(row.to_title) || clean(row.from_title),
    fromTitle: clean(row.from_title),
    toTitle: clean(row.to_title),
    fromCoords: row.from_coords,
    toCoords: row.to_coords,
    amount: row.to_php != null ? row.to_php / 1e6 : null,
    fromAmount: row.from_php != null ? row.from_php / 1e6 : null,
    page: row.pdf_page,
    houseId: row.house_id,
    outcome: presence,
    outcomeLabel: row.outcome_label || row.presence_label || bicamOutcomeLabels[presence] || presence,
    presence,
    presenceLabel: row.presence_label || bicamOutcomeLabels[presence],
    delta: row.delta || null,
    deltaMechanism: row.delta_mechanism || null,
    nepCorroborated: Boolean(row.nep_corroborated),
    funded: row.funded || null,
    role: row.role || 'primary',
    lineId: row.line_id,
  }
}

/** Attach bicam rows onto FMR chains (and add orphan records). */
export function attachBicam(projects, bicamRows, { includeOrphans = true } = {}) {
  if (!bicamRows?.length) return projects ?? []

  const primary = bicamRows.filter(row => row.role !== 'absorbed_cut')
  const byHouse = new Map()
  const bySecond = new Map()
  const byNep = new Map()
  for (const row of primary) {
    if (row.house_id) {
      if (!byHouse.has(row.house_id)) byHouse.set(row.house_id, [])
      byHouse.get(row.house_id).push(row)
    }
    if (row.second_reading_id) {
      if (!bySecond.has(row.second_reading_id)) bySecond.set(row.second_reading_id, [])
      bySecond.get(row.second_reading_id).push(row)
    }
    const nepId = row.reinstated_nep_id || row.nep_id
    if (nepId) byNep.set(nepId, row)
  }

  const claims = new Map()
  const assign = (index, row) => {
    const incumbent = claims.get(row.id)
    const incumbentIsHouse = incumbent != null && projects[incumbent].type === 'house'
    const claimantIsHouse = projects[index].type === 'house'
    if (incumbent == null || (claimantIsHouse && !incumbentIsHouse)) {
      claims.set(row.id, index)
    }
  }
  projects.forEach((project, index) => {
    const houseId = project.type === 'house' ? project.id : null
    if (houseId) for (const row of byHouse.get(houseId) ?? []) assign(index, row)
  })
  projects.forEach((project, index) => {
    const secondId = project.secondReading?.id ?? project.senate?.id ?? null
    const nepId = project.nep?.id ?? null
    const rows = []
    if (secondId) rows.push(...(bySecond.get(secondId) ?? []))
    if (nepId) { const r = byNep.get(nepId); if (r) rows.push(r) }
    for (const row of rows) assign(index, row)
  })

  const byIndex = new Map()
  for (const [rowId, index] of claims) {
    const row = primary.find(r => r.id === rowId)
    if (!row) continue
    const list = byIndex.get(index) ?? []
    list.push(row)
    byIndex.set(index, list)
  }
  const attachedRows = new Set()
  const enriched = projects.map((project, index) => {
    const rows = byIndex.get(index)
    if (!rows?.length) return project
    const row = rows.find(r => r.to_php != null)
      ?? rows.find(r => r.presence !== 'nnnn' && r.outcome !== 'nnnn')
      ?? rows[0]
    attachedRows.add(row.id)
    return { ...project, bicam: stageOf(row), bicamRow: row }
  })

  if (!includeOrphans) return enriched

  const orphans = []
  for (const row of primary) {
    if (attachedRows.has(row.id) || row.to_php == null) continue
    if (row.funded && !row.funded.bicam) continue
    orphans.push({
      id: row.id,
      type: 'bicam_insertion',
      region: regionKeyOf(row),
      title: (row.to_title && row.to_title !== 'nan' ? row.to_title : null)
        || (row.from_title && row.from_title !== 'nan' ? row.from_title : null),
      bicam: stageOf(row),
      bicamRow: row,
    })
  }
  return [...enriched, ...orphans]
}

/** Summarize primary chains by presence code. */
export function summarizeBicam(chains) {
  const totals = Object.fromEntries(bicamOutcomeCategories.map(({ key }) =>
    [key, { count: 0, house: 0, bicam: 0 }]))
  for (const chain of chains) {
    const row = chain.bicamRow
    if (!row || row.role === 'absorbed_cut') continue
    const key = chain.bicam?.outcome || row.presence
    if (!key || !totals[key]) continue
    const total = totals[key]
    total.count += 1
    total.house += row.from_php || 0
    total.bicam += row.to_php || 0
  }
  return totals
}

// ---- House → BICAM outcome comparison (same method as the Senate table) ----
//
// Mirrors classifyFmrSecondReading / allocationStages: every House line gets
// exactly one (House ₱, BICAM ₱) pair. A realign insert borrows the paired
// cut's FROM; lines with no House and no BICAM funding are skipped, except
// pure dash rows which surface as 'No amount shown'.

const titleKeyOf = (title) => (title ?? '')
  .normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '')
  .replace(/^nan$/, '')

export const bicamOutcomeComparisons = [
  { key: 'cut', label: 'Removed', tone: 'cut', rule: 'House amount cut to zero or dropped at BICAM' },
  { key: 'reduced', label: 'Reduced', tone: 'reduced', rule: 'Funded in both stages with a smaller BICAM amount' },
  { key: 'raised', label: 'Raised', tone: 'raised', rule: 'Funded in both stages with a larger BICAM amount' },
  { key: 'added', label: 'New BICAM project', tone: 'inserted', rule: 'Funded TO with no House FROM and no linked House realignment' },
  { key: 'realigned', label: 'Realigned', tone: 'realigned', rule: 'A funded replacement linked to a House FROM cut (borrowed original House amount)' },
  { key: 'restored', label: 'Restored', tone: 'reinstated', rule: 'Funded again at BICAM after an earlier stage dropped it' },
  { key: 'renamed', label: 'Renamed', tone: 'renamed', rule: 'Same amount with a revised title' },
  { key: 'unchanged', label: 'Listed, unchanged', tone: 'restated', rule: 'Same title and amount in both stages' },
  { key: 'no_amount', label: 'No amount shown', tone: 'none', rule: 'Dashes on both annex sides — title listed without funding' },
]

// Senate-retention splits: BICAM largely signed off on the Senate's edits —
// whether a line survived the Senate (sv > 0 on its identity) is the crucial
// distinction inside each outcome bucket. Derived from the presence code:
//   SGAB=Y (3rd char) → 'senate_retained', else 'senate_cut'.
export const senateRetentionOf = (row) =>
  row.presence?.[2] === 'Y' ? 'senate_retained' : 'senate_cut'

export const bicamSenateRetentionLabels = {
  senate_retained: 'Senate retained',
  senate_cut: 'Senate cut',
}

export const bicamComparisonSplitRows = bicamOutcomeComparisons.flatMap(({ key, label, tone, rule }) => [
  { key: key + '_senate_retained', base: key, split: 'senate_retained',
    label: label + ' · Senate retained', tone,
    rule: rule + '. Senate second reading funded this identity (sv > 0).' },
  { key: key + '_senate_cut', base: key, split: 'senate_cut',
    label: label + ' · Senate cut', tone,
    rule: rule + '. Senate zeroed or dropped it; BICAM acted on its own.' },
])

export const bicamComparisonFacet = {
  key: 'house_bicam_comparison',
  label: 'House → BICAM comparison',
  options: bicamOutcomeComparisons.map(({ label }) => label),
}

/** Classify one House→BICAM comparison row. */
export function classifyBicamComparison(row) {
  const house = row.housePhp
  const bicam = row.bicamPhp
  if (row.noAmount) return 'no_amount'
  // Funded replacement of a printed House cut — counted once with the
  // paired cut's original House amount (like the Senate Realigned bucket).
  if (row.realigned && bicam > 0) return 'realigned'
  if (house > 0 && bicam === 0) return 'cut'
  if (house === 0 && bicam > 0) return row.restored ? 'restored' : 'added'
  if (!(house > 0 && bicam > 0)) return null
  if (bicam !== house) return bicam > house ? 'raised' : 'reduced'
  return titleKeyOf(row.toTitle) && titleKeyOf(row.toTitle) !== titleKeyOf(row.fromTitle)
    ? 'renamed' : 'unchanged'
}

/**
 * Build House→BICAM comparison rows from primary annex rows.
 * Realigned rows borrow the paired cut's FROM amount.
 */
export function bicamComparisonRows(bicamRows) {
  const all = bicamRows ?? []
  const primary = all.filter(row => row.role !== 'absorbed_cut')
  const byId = new Map(all.map(row => [row.id, row]))
  const rows = []
  for (const row of primary) {
    const borrowed = row.replaces_id ? byId.get(row.replaces_id) : null
    // Borrowed realign: the paired (absorbed) cut's FROM is the effective House amount.
    const housePhp = row.from_php ?? (borrowed?.from_php ?? 0)
    const bicamPhp = row.to_php ?? 0
    // Restoration evidence only counts for pure insert identities — the
    // reinstated/ledger flags, never a House counterpart's NEP row.
    const restored = Boolean(
      row.reinstated_nep_id || row.ledger_restoration_id)
    const noAmount = row.from_php == null && row.to_php == null
    rows.push({
      id: row.id,
      lineId: row.line_id,
      region: row.region_key || row.region,
      fromTitle: row.from_title,
      toTitle: row.to_title,
      housePhp,
      bicamPhp,
      noAmount,
      realigned: Boolean(borrowed && borrowed.from_php != null),
      restored,
      presence: row.presence,
      houseId: row.house_id,
      secondReadingId: row.second_reading_id,
    })
  }
  return rows
}

/** Summarize comparison rows into House→BICAM outcome buckets. */
export function summarizeBicamComparison(rows) {
  const totals = Object.fromEntries(bicamOutcomeComparisons.map(({ key }) =>
    [key, { count: 0, house: 0, bicam: 0, withDelta: 0, delta: 0 }]))
  for (const row of rows) {
    const key = classifyBicamComparison(row)
    if (!key || !totals[key]) continue
    const total = totals[key]
    total.count += 1
    total.house += row.housePhp || 0
    total.bicam += row.bicamPhp || 0
    if (row.housePhp > 0 && row.bicamPhp > 0) {
      total.withDelta += 1
      total.delta += row.bicamPhp - row.housePhp
    }
  }
  return totals
}

/**
 * Summarize comparison rows into outcome × Senate-retention buckets.
 * Senate retention comes from the presence code's SGAB char (Y = sv > 0).
 */
export function summarizeBicamComparisonSplit(rows) {
  const totals = Object.fromEntries(bicamComparisonSplitRows.map(({ key }) =>
    [key, { count: 0, house: 0, bicam: 0 }]))
  for (const row of rows) {
    const base = classifyBicamComparison(row)
    if (!base) continue
    const key = base + '_' + senateRetentionOf(row)
    const total = totals[key]
    if (!total) continue
    total.count += 1
    total.house += row.housePhp || 0
    total.bicam += row.bicamPhp || 0
  }
  return totals
}
