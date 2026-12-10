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
  { key: 'added', label: 'New Senate project', tone: 'inserted', rule: 'Funded in Annex A-4 with a blank or zero House amount and no linked NEP restoration' },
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
  const senate = row.sv_php ?? 0
  if (house === 0 && senate > 0) {
    return (chain.senate_restoration || row.restored) ? 'restored' : 'added'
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
    [key, { count: 0, house: 0, senate: 0, scr: 0, withScr: 0,
      nep: 0, withNep: 0, nepDelta: 0 }]))
  for (const chain of chains) {
    const key = classifyNiaSecondReading(chain)
    if (!key) continue
    const total = totals[key]
    const house = chain.secondReading?.gab_php ?? chain.house?.amount_php ?? 0
    const senate = chain.secondReading?.sv_php ?? (key === 'untouched' ? house : 0)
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

/**
 * Attach Senate second-reading Annex A-4 rows onto NIA ledger chains.
 * Matching reuses the FMR annex linker with NIA region/system path keys.
 */
export function attachNiaSecondReading(chains, annex, { includeOrphans = false } = {}) {
  const committee = annex?.committee_report?.rows
  const rows = annex?.rows
  if (!chains?.length || !committee || !rows) return chains ?? []

  const { pairs, used, restorations } = matchSenateAnnexes(committee, rows, {
    regionOf: niaAnnexRegion,
  })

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
