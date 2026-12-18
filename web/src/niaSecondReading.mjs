import { allocationStages, hasStageRecord } from './allocationStages.mjs'
import { matchSenateAnnexes, niaAnnexRegion } from './fmrSecondReading.mjs'

function stageRow(row, extras = {}) {
  return {
    ...row,
    title: row.senate_title || row.hb_title,
    gab_php: row.gab,
    sv_php: row.sv,
    ...extras,
  }
}

// House → Senate second-reading categories, mirroring the DPWH summary
// (houseSecondReadingCategories in dpwhSecondReading.mjs) so the two program
// tabs read the same way. The local NIA ledger knows restorations directly
// (senate_restoration chains), so 'restored' classifies without needing a
// reviewed-link reference file.
export const niaSecondReadingCategories = [
  { key: 'cut', label: 'Removed', tone: 'cut', rule: 'House allocation cut to zero' },
  { key: 'reduced', label: 'Reduced', tone: 'reduced', rule: 'Funded in both stages with a smaller Senate allocation' },
  { key: 'raised', label: 'Raised', tone: 'raised', rule: 'Funded in both stages with a larger Senate allocation' },
  { key: 'added', label: 'New Senate project', tone: 'inserted', rule: 'Funded in Annex A-4 with a blank or zero House amount and no linked NEP restoration or documented transfer' },
  { key: 'reallocated', label: 'Reallocated', tone: 'realigned', rule: 'A new recipient funded by a documented transfer from another project. The donor appears separately.' },
  { key: 'restored', label: 'Restored from the NEP', tone: 'reinstated', rule: 'A funded Senate insertion linked to an NEP row without a House record' },
  { key: 'renamed', label: 'Renamed', tone: 'renamed', rule: 'Same allocation with a revised title' },
  { key: 'unchanged', label: 'Listed, unchanged', tone: 'restated', rule: 'Listed in Annex A-4 with the same title and allocation' },
  { key: 'untouched', label: 'Untouched', tone: 'restated', rule: 'House record without a linked A-4 row, shown at its House amount for comparison' },
  { key: 'nep_only', label: 'NEP only', tone: 'none', rule: 'NEP record with no linked House or second-reading row' },
]
export const niaSecondReadingFacet = {
  key: 'house_second_reading',
  label: 'House → Senate second reading',
  options: niaSecondReadingCategories.map(({ label }) => label),
}

const comparisonTitle = title => (title ?? '').normalize('NFKC').trim().toLowerCase()
  .replace(/^[-–—]\s*/, '').replace(/\s+/g, ' ')

// Mirrors classifyHouseSecondReading for the NIA ledger shape: chains carry
// house/nep records and secondReading rows with gab_php/sv_php. NIA-only
// second-reading orphans (no SCR chain at all) still classify as added.
export function classifyNiaSecondReading(chain) {
  const row = chain.secondReading
  if (!row) {
    if (chain.house) return 'untouched'
    if (chain.nep) return 'nep_only'
    return null
  }
  const house = row.gab_php ?? 0
  const senate = row.sv_php
  if (house === 0 && senate > 0) {
    if (chain.senate_restoration || row.restored) return 'restored'
    const review = chain.senate_reverse_review
    if (review?.decision === 'reallocation' && review.donor_senate_id && !row.replacement) return 'reallocated'
    return 'added'
  }
  if (house > 0 && senate === 0) return 'cut'
  if (!(house > 0 && senate > 0)) return null
  if (senate !== house) return senate > house ? 'raised' : 'reduced'
  return row.senate_title && comparisonTitle(row.senate_title) !== comparisonTitle(row.hb_title)
    ? 'renamed' : 'unchanged'
}

function scrPesos(chain) {
  // NIA ledger senate rows are the committee-report (SCR) annex amounts.
  if (chain.senate?.sv_php != null) return chain.senate.sv_php
  return null
}

export function summarizeNiaSecondReading(chains) {
  const totals = Object.fromEntries(niaSecondReadingCategories.map(({ key }) =>
    [key, { count: 0, houseCount: 0, senateCount: 0, house: 0, senate: 0, scr: 0, withScr: 0,
      nep: 0, withNep: 0, nepDelta: 0 }]))
  for (const chain of chains) {
    const key = classifyNiaSecondReading(chain)
    if (!key) continue
    const total = totals[key]
    const { house, senate } = allocationStages(chain, key)
    if (house > 0) total.houseCount++
    if (hasStageRecord('senate', senate, key)) total.senateCount++
    const scr = scrPesos(chain)
    total.count += 1
    total.house += house
    total.senate += senate
    if (scr != null) {
      total.scr += scr
      total.withScr += 1
    }
    if (chain.nep?.amount_php != null) {
      total.nep += chain.nep.amount_php
      total.withNep += 1
      total.nepDelta += senate - chain.nep.amount_php
    }
  }
  return totals
}

/** Sum SCR annex project pesos keyed by a path segment (e.g. L3 activity). */
export function scrTotalsByPathIndex(committeeRows, index) {
  const totals = new Map()
  for (const row of committeeRows ?? []) {
    const key = row.path?.[index]
    if (!key) continue
    totals.set(key, (totals.get(key) ?? 0) + (row.sv || 0))
  }
  return totals
}

// A-3 and A-4 sometimes repeat the same House line. Resolve only balanced
// groups, after stronger title/coordinate matches have claimed their rows.
// This identifies budget lines, not the owner of supporting documents.
function linkRepeatedHouseLines(committee, rows, pairs, used, restorations) {
  function groups(entries) {
    const result = new Map()
    for (const row of entries) {
      if (row.kind !== 'project' || !row.hb_title || !(row.gab > 0)) continue
      const key = JSON.stringify([row.path, row.hb_title, row.gab, row.sv])
      if (!result.has(key)) result.set(key, [])
      result.get(key).push(row)
    }
    return result
  }
  const targets = groups(rows)
  for (const [key, sources] of groups(committee)) {
    const candidates = targets.get(key)
    if (sources.length < 2 || sources.length !== candidates?.length) continue
    if (sources.some(row => restorations.has(row.id) ||
        (pairs.has(row.id) && !candidates.includes(pairs.get(row.id).row)))) continue
    const remaining = sources.filter(row => !pairs.has(row.id))
    const available = candidates.filter(row => !used.has(row.id))
    if (!remaining.length || remaining.length !== available.length) continue
    // Multiple indistinguishable cuts can be paired in print order. Never
    // guess between multiple funded replacements with different titles.
    if (remaining.length > 1 && remaining[0].sv !== 0) continue
    remaining.forEach((source, index) => {
      const row = available[index]
      pairs.set(source.id, {
        row, ambiguous: true,
        basis: remaining.length === 1
          ? 'Remaining repeated House line with the same annex path, title and amounts'
          : 'Identical repeated House cuts matched in print order',
      })
      used.add(row.id)
    })
  }
}

/**
 * Attach Senate second-reading Annex A-4 rows onto NIA ledger chains.
 * Matching reuses the FMR annex linker with NIA region/system path keys.
 */
export function attachNiaSecondReading(chains, annex, { includeOrphans = false, linkRepeated = true } = {}) {
  const committee = annex?.committee_report?.rows
  const rows = annex?.rows
  if (!chains?.length || !committee || !rows) return chains ?? []

  const { pairs, used, restorations } = matchSenateAnnexes(committee, rows, {
    regionOf: niaAnnexRegion,
  })

  if (linkRepeated) linkRepeatedHouseLines(committee, rows, pairs, used, restorations)

  const enriched = chains.map((chain) => {
    const id = chain.senate?.id
    if (!id) return chain
    const match = restorations.get(id) ?? pairs.get(id)
    if (!match) return chain
    return {
      ...chain,
      secondReading: stageRow(match.row, {
        basis: match.basis,
        replacement: match.replacement,
        restored: match.restored,
        ambiguous: match.ambiguous,
        revised: match.revised,
      }),
    }
  })

  if (!includeOrphans) return enriched

  return [
    ...enriched,
    ...rows
      .filter((row) => row.kind === 'project' && row.sv > 0 && !used.has(row.id))
      .map((row) => ({
        id: row.id,
        secondReading: stageRow(row, { basis: null }),
      })),
  ]
}
