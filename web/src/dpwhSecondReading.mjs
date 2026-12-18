import { allocationStages, hasStageRecord } from './allocationStages.mjs'
const titleKey = value => (value ?? '').normalize('NFKC').toLowerCase()
  .replace(/^[a-z]\.\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '')
const officeKey = value => titleKey(value).replace(/districtengineeringoffice/g, 'deo')
const evidence = (...parts) => parts.every(part => part != null && part !== '') ? JSON.stringify(parts) : null

function uniqueBy(items, keyOf) {
  const index = new Map()
  for (const item of items) {
    const key = keyOf(item)
    if (key) index.set(key, index.has(key) ? null : item)
  }
  return index
}

export function attachDpwhSecondReading(chains, projects, restorations = [], audit = null) {
  const attached = new Map()
  const used = new Set()
  const houseRows = projects.filter(row => row.gab_php > 0 && row.hb_title)
  const insertionRows = projects.filter(row => !row.gab_php && row.sv_php > 0)
  const houseChains = chains.filter(chain => chain.house)
  const scrHouse = chains.filter(chain => chain.senate?.gab_php > 0 && chain.senate.hb_title)
  const scrInsertions = chains.filter(chain => chain.senate && !chain.senate.gab_php && chain.senate.sv_php > 0)

  function link(left, right, beforeKey, afterKey, basis) {
    const candidates = uniqueBy(right, afterKey)
    for (const [key, chain] of uniqueBy(left, beforeKey)) {
      const row = candidates.get(key)
      if (!row || !chain || used.has(row.id) || attached.has(chain.id)) continue
      attached.set(chain.id, { ...row, basis })
      used.add(row.id)
    }
  }

  // Annex citations point to printed HB pages. The House tree stores PDF
  // pages, which are eight pages ahead in the retained third-reading volume.
  link(houseChains, houseRows,
    ({ house }) => evidence(titleKey(house.title), house.amount_php, house.pdf_page),
    row => evidence(titleKey(row.hb_title), row.gab_php, row.hb_page_cited == null ? null : row.hb_page_cited + 8),
    'House title, amount and cited page')
  link(houseChains, houseRows,
    ({ house }) => evidence(titleKey(house.title), house.amount_php, officeKey(house.office)),
    row => evidence(titleKey(row.hb_title), row.gab_php, officeKey(row.office)),
    'House title, amount and office')
  link(houseChains, houseRows,
    ({ house }) => evidence(titleKey(house.title), house.amount_php),
    row => evidence(titleKey(row.hb_title), row.gab_php), 'Unique House title and amount')
  const grouped = new Map()
  const reassignedScr = new Map()
  const consumedScr = new Set()
  if (audit) {
    const byChain = new Map(chains.map(chain => [chain.id, chain]))
    const byAnnex = new Map(houseRows.map(row => [row.id, row]))
    for (const evidence of audit.reviewedHouseLinks ?? []) {
      const chain = byChain.get(evidence.chainId)
      const row = byAnnex.get(evidence.annexId)
      if (!chain || !row || attached.has(chain.id) || used.has(row.id)) continue
      if (chain.house.pdf_page !== evidence.housePage || chain.house.amount_php !== evidence.houseAmount ||
          row.pdf_page !== evidence.annexPage || row.gab_php !== evidence.houseAmount ||
          row.sv_php !== evidence.senateAmount) continue
      attached.set(chain.id, { ...row, basis: 'Reviewed House and Annex A-5 source rows, corroborated by BetterGov',
        referenceId: evidence.referenceId })
      used.add(row.id)
      const source = byChain.get(evidence.scrChainId)
      if (!chain.senate && !source?.house && !source?.nep && source?.senate &&
          source.senate.pdf_page === evidence.scrPage && (source.senate.sv_php ?? 0) === evidence.scrAmount &&
          source.senate.gab_php === evidence.houseAmount) {
        reassignedScr.set(chain.id, source.senate)
        consumedScr.add(source.id)
      }
    }
    for (const group of audit.houseGroups ?? []) {
      const before = group.houseIds.map(id => byChain.get(id))
      const after = group.annexIds.map(id => byAnnex.get(id))
      if (before.length !== after.length || !before.length ||
          before.some(chain => !chain || attached.has(chain.id)) ||
          after.some(row => !row || used.has(row.id))) continue
      const { title, amount_php: amount } = before[0].house
      if (before.some(chain => titleKey(chain.house.title) !== titleKey(title) || chain.house.amount_php !== amount) ||
          after.some(row => titleKey(row.hb_title) !== titleKey(title) || row.gab_php !== amount)) continue
      for (const chain of before) grouped.set(chain.id, after)
    }
  }

  link(scrHouse.filter(chain => !consumedScr.has(chain.id)), houseRows,
    ({ senate }) => evidence(titleKey(senate.hb_title), senate.gab_php, senate.hb_page_cited),
    row => evidence(titleKey(row.hb_title), row.gab_php, row.hb_page_cited),
    'House entry printed in both Senate annexes')
  link(scrHouse.filter(chain => !consumedScr.has(chain.id)), houseRows,
    ({ senate }) => evidence(titleKey(senate.hb_title), senate.gab_php, officeKey(senate.office)),
    row => evidence(titleKey(row.hb_title), row.gab_php, officeKey(row.office)),
    'House title, amount and office in both Senate annexes')
  link(scrInsertions, insertionRows,
    ({ senate }) => evidence(titleKey(senate.senate_title || senate.hb_title), officeKey(senate.office)),
    row => evidence(titleKey(row.senate_title || row.hb_title), officeKey(row.office)),
    'Senate title and office')
  link(scrInsertions, insertionRows,
    ({ senate }) => evidence(titleKey(senate.senate_title || senate.hb_title), senate.sv_php),
    row => evidence(titleKey(row.senate_title || row.hb_title), row.sv_php),
    'Unique Senate title and amount')

  const nepCandidates = uniqueBy(chains.filter(chain => chain.nep && !chain.house), chain => chain.nep.id)
  const senateCandidates = uniqueBy(insertionRows, row => row.id)
  for (const evidence of restorations) {
    const chain = nepCandidates.get(evidence.nepId)
    const row = senateCandidates.get(evidence.annexId)
    if (!chain || !row || attached.has(chain.id) || used.has(row.id)) continue
    if (chain.nep.pdf_page !== evidence.nepPage || chain.nep.amount_php !== evidence.nepAmount ||
        row.pdf_page !== evidence.annexPage || row.sv_php !== evidence.annexAmount) continue
    attached.set(chain.id, { ...row, basis: 'BetterGov match corroborated against local NEP and Annex A-5 rows',
      restoredFromNep: true, referenceId: evidence.referenceId })
    used.add(row.id)
  }

  const rows = [
    ...chains.filter(chain => !consumedScr.has(chain.id)).map(chain => {
      const row = attached.get(chain.id)
      if (row) return { ...chain, senate: reassignedScr.get(chain.id) ?? chain.senate, secondReading: row }
      const group = grouped.get(chain.id)
      return group ? { ...chain, secondReadingGroup: group } : chain
    }),
    ...projects.filter(row => !used.has(row.id)).map(row => ({ id: row.id, secondReading: row })),
  ]
  return audit ? markReviewedGroups(rows, audit) : rows
}

// These are the two reviewed comparisons in docs/dpwh_provenance_explorer.md.
// Keep the printed records in place for the annex and document views. Only
// the status comparison counts each group once, on its funded record.
function markReviewedGroups(rows, audit) {
  const byId = new Map(rows.map(chain => [chain.id, chain]))
  const byAnnex = new Map(rows.filter(c => c.secondReading).map(c => [c.secondReading.id, c]))
  const groups = [
    ...(audit.houseGroups ?? []),
    {
      houseIds: ['hb:ic:c14868', 'hb:ic:c14899'],
      annexIds: ['senate_second_reading_a5:p230:r232', 'senate_second_reading_a5:p231:r144'],
    },
  ]
  const changes = new Map()
  for (const { houseIds, annexIds } of groups) {
    const sources = houseIds.map(id => byId.get(id))
    const lines = annexIds.map(id => byAnnex.get(id))
    if (sources.length !== 2 || lines.length !== 2 ||
        sources.some(c => !c?.house) || lines.some(c => !c?.secondReading)) continue
    const funded = lines.find(c => c.secondReading.sv_php > 0)
    const cut = lines.find(c => classifyPrintedAmount(c.secondReading) === 'cut')
    if (!funded || !cut) continue
    const sameGroup = sources.every(c => c.secondReadingGroup || lines.includes(c))
    const names = sources.map(c => titleKey(c.house.title).replace('barangay', ''))
    if (!sameGroup || names[0] !== names[1] || funded.secondReading.office !== cut.secondReading.office) continue
    const house = sources.reduce((sum, c) => sum + c.house.amount_php, 0)
    const senate = funded.secondReading.sv_php
    if (lines.reduce((sum, c) => sum + c.secondReading.gab_php, 0) !== house) continue
    const allocationGroup = {
      house, senate, houseRows: sources.map(c => c.house), annexRows: lines.map(c => c.secondReading),
      status: senate === house ? 'unchanged' : senate < house ? 'reduced' : 'raised',
      scr: lines.reduce((sum, c) => sum + scrBaselineForChain(c).amount, 0),
    }
    changes.set(funded.id, { ...funded, allocationGroup })
    changes.set(cut.id, { ...cut, allocationGroup, groupedWith: funded.id })
  }
  return rows.map(row => changes.get(row.id) ?? row)
}

export const houseSecondReadingCategories = [
  { key: 'cut', label: 'Removed', rule: 'House allocation cut to zero' },
  { key: 'reduced', label: 'Reduced', rule: 'Funded in both stages with a smaller Senate allocation' },
  { key: 'raised', label: 'Raised', rule: 'Funded in both stages with a larger Senate allocation' },
  { key: 'added', label: 'New Senate project', rule: 'Funded in Annex A-5 with a blank or zero House amount and no verified NEP restoration' },
  { key: 'restored', label: 'Restored from the NEP', rule: 'A funded Senate insertion linked to an NEP row without a House record' },
  { key: 'renamed', label: 'Renamed', rule: 'Same allocation with a revised title' },
  { key: 'unchanged', label: 'Listed, unchanged', rule: 'Listed in Annex A-5 with the same title and allocation' },
  { key: 'untouched', label: 'Untouched', rule: 'House record without a linked A-5 row, shown at its House amount for comparison' },
  { key: 'nep_only', label: 'NEP only', rule: 'NEP record with no linked House or second-reading row' },
]
export const houseSecondReadingFacet = {
  key: 'house_second_reading',
  label: 'House → Senate second reading',
  options: houseSecondReadingCategories.map(({ label }) => label),
}

const comparisonTitle = title => (title ?? '').normalize('NFKC').trim().toLowerCase()
  .replace(/^[-–—]\s*/, '').replace(/\s+/g, ' ')

export function dpwhOperations(annex) {
  const control = annex.headings.find(row => row.name === 'OPERATIONS')
  const headings = new Map(annex.headings.map(row => [row.hid, row]))
  // Operations begins partway through its first PDF page and continues to the
  // end of A-5. On the boundary page, require a heading under Operations.
  const ids = new Set(annex.projects.filter(row => row.pdf_page > control.pdf_page ||
    row.pdf_page === control.pdf_page && [row.office_heading, row.region_heading]
      .some(id => headings.get(id)?.path.includes(control.name))).map(row => row.id))
  return { control, ids }
}

export function classifyHouseSecondReading(chain, operations) {
  if (chain.allocationGroup && chain.allocationGroup.annexRows.every(row => operations?.ids.has(row.id))) {
    return chain.groupedWith ? null : chain.allocationGroup.status
  }
  return classifyPrintedReading(chain, operations)
}

export function classifyPrintedReading(chain, operations) {
  if (!operations) return null
  const row = chain.secondReading
  if (!row) {
    if (chain.secondReadingGroup?.every(entry => operations.ids.has(entry.id))) return null
    return chain.house ? 'untouched' : chain.nep ? 'nep_only' : null
  }
  if (!operations.ids.has(row.id)) return null
  return classifyPrintedAmount(row)
}

function classifyPrintedAmount(row) {
  const house = row.gab_php ?? 0
  const senate = row.sv_php ?? (house > 0 && row.net_php === -house ? 0 : null)
  if (house === 0 && senate > 0) return row.restoredFromNep ? 'restored' : 'added'
  if (house > 0 && senate === 0) return 'cut'
  if (!(house > 0 && senate > 0)) return null
  if (senate !== house) return senate > house ? 'raised' : 'reduced'
  return row.senate_title && comparisonTitle(row.senate_title) !== comparisonTitle(row.hb_title)
    ? 'renamed' : 'unchanged'
}

/** SCR baseline for a chain: Annex A-4 amount when present, else carry House
 *  (A-4 is amendments-only and often omits unchanged rows). */
export function scrBaselineForChain(chain) {
  if (chain.senate?.sv_php != null) return { amount: chain.senate.sv_php, linked: true }
  const house = chain.secondReading?.gab_php ?? chain.house?.amount_php ?? 0
  return { amount: house, linked: false }
}

export function summarizeHouseSecondReading(chains, operations) {
  const totals = Object.fromEntries(houseSecondReadingCategories.map(({ key }) =>
    [key, { count: 0, houseCount: 0, senateCount: 0, house: 0, senate: 0, scr: 0, withScr: 0, nep: 0, withNep: 0, nepDelta: 0 }]))
  for (const chain of chains) {
    const key = classifyHouseSecondReading(chain, operations)
    if (!key) continue
    const total = totals[key]
    const { house, senate } = allocationStages(chain, key)
    if (house > 0) total.houseCount++
    if (hasStageRecord('senate', senate, key)) total.senateCount++
    const { amount: scr, linked } = scrBaselineForChain(chain)
    total.count += 1
    total.house += house
    total.senate += senate
    total.scr += chain.allocationGroup?.scr ?? scr
    if (linked) total.withScr += 1
    if (chain.nep?.amount_php != null) {
      total.nep += chain.nep.amount_php
      total.withNep += 1
      total.nepDelta += senate - chain.nep.amount_php
    }
  }
  return totals
}

/** Map PAP program name to its SCR pesos (linked Annex A-4 committee rows). */
export function scrTotalsByProgram(chains) {
  const totals = new Map()
  for (const chain of chains) {
    const senate = chain.senate
    if (!senate?.program) continue
    totals.set(senate.program, (totals.get(senate.program) ?? 0) + (senate.sv_php ?? 0))
  }
  return totals
}

/** SCR → second-reading increase/decrease by PAP name. Missing A-4 rows
 *  carry the House amount so unchanged items do not look like SCR raises. */
export function scrChangeByProgram(chains) {
  const totals = new Map()
  for (const chain of chains) {
    const program = chain.secondReading?.program ?? chain.senate?.program
    if (!program) continue
    const senate = chain.secondReading?.sv_php
    if (senate == null) continue
    const { amount: scr } = scrBaselineForChain(chain)
    const current = totals.get(program) ?? { inc: 0, dec: 0 }
    const change = senate - scr
    if (change > 0) current.inc += change
    else if (change < 0) current.dec += change
    totals.set(program, current)
  }
  return totals
}

