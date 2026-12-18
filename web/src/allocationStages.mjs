// The summary and the record lists must use the same effective allocations.
// A realignment's funded replacement prints a blank House cell. Its original
// House allocation is on the paired cut. Untouched lines carry House forward.
export function allocationStages(chain, status) {
  if (chain.allocationGroup) return chain.allocationGroup
  const row = chain.secondReading
  const original = chain.house_m != null
    ? Math.round(chain.house_m * 1e6)
    : chain.house?.amount_php ?? 0
  const house = chain.secondReadingCut?.gab_php ?? row?.gab_php ?? original
  const senate = row?.sv_php ?? row?.amount ?? (status === 'untouched' ? house : 0)
  return { house, senate }
}

// A zeroed House allocation is an SGAB deletion record, even at zero pesos.
export function hasStageRecord(stage, amount, status) {
  return amount > 0 || (stage === 'senate' && status === 'cut')
}

// Classify the first transition independently. A later Senate restoration
// still belongs to the House removals from NEP.
export function houseTransition(chain, precise = {}) {
  const proposal = chain.nep
  const nep = proposal?.amount_php ?? precise[proposal?.id] ?? Math.round((proposal?.amount_m ?? 0) * 1e6)
  const house = chain.house?.amount_php ?? (chain.house_m == null ? 0
    : precise[chain.id] ?? Math.round(chain.house_m * 1e6))
  if (!(nep > 0 || house > 0)) return null
  const normalize = text => text?.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  const before = normalize(proposal?.title)
  const after = normalize(chain.house?.title ?? chain.title)
  const key = !nep ? 'added' : !house ? 'cut'
    : house > nep ? 'raised' : house < nep ? 'reduced'
    : before && after && before !== after ? 'renamed' : 'unchanged'
  return { key, nep, house }
}

export function houseSummary(chains, precise) {
  const totals = Object.fromEntries(['added', 'cut', 'raised', 'reduced', 'renamed', 'unchanged']
    .map(key => [key, { count: 0, nep: 0, house: 0 }]))
  for (const chain of chains) {
    const row = houseTransition(chain, precise)
    if (!row) continue
    const bucket = totals[row.key]
    bucket.count++
    bucket.nep += row.nep
    bucket.house += row.house
  }
  return totals
}
