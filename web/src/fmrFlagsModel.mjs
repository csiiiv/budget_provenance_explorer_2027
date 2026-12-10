// FMR document-flag assessment for the flags analysis page.
//
// Mirrors the Overview generator's FMR rule in
// scripts/budget_overview_evidence.py (fmr_inventory_assessment) so this web
// tool and the published Overview assign the same colors from the same
// inventories:
//   - retained report candidates sit at or above the index's stored score floor
//   - a report is attributed to a chain on an exact normalized title match, or
//     when the chain is the report's first-ranked candidate with a strong or
//     weak grade; other retained candidates stay review evidence
//   - a funded chain with at least one attributed report is yellow
//   - retained candidates without an accepted attribution form the matching
//     queue (kept separate from the four flags)
//   - a funded chain with no retained candidate is red
//   - this pass assigns no orange or green FMR cases
//
// Stage amounts follow the generator: each chain's NEP amount, its House
// amount, or its committee amount (restated_by.sv_m first, then senate.sv_m),
// converted from millions to whole pesos, positive values only.

export const FLAGS = [
  { key: 'red', label: 'Red flags',
    rule: 'No report candidate above the score floor in the checked inventory' },
  { key: 'orange', label: 'Orange flags',
    rule: 'Some supporting evidence, completeness unconfirmed — not assigned for FMR in this pass' },
  { key: 'yellow', label: 'Yellow flags',
    rule: 'At least one attributed field validation or verification report' },
  { key: 'green', label: 'Green flags',
    rule: 'Complete evidence with a recorded scientific review — none recorded in this assessment' },
  { key: 'unresolved', label: 'Matching queue',
    rule: 'Retained report candidates awaiting attribution, shown separately from the four flags' },
]

export const STAGES = [
  { key: 'nep', label: 'NEP comparison', column: 'Original NEP chains', short: 'NEP',
    basis: 'the chain record’s NEP amount' },
  { key: 'house', label: 'House bill', column: 'House bill chains', short: 'HGAB',
    basis: 'the chain record’s House allocation' },
  { key: 'senate', label: 'Senate committee', column: 'Senate committee chains', short: 'Annex A-1',
    basis: 'the restated Annex A-1 amount when recorded, else the committee amount' },
]

export const flagLabels = Object.fromEntries(FLAGS.map(({ key, label }) => [key, label]))

const get = (obj, key, fallback) => (obj != null && Object.hasOwn(obj, key) ? obj[key] : fallback)

// Millions → whole pesos. Amounts carry at most three decimals in millions,
// so the product is an exact number of pesos and rounding only repairs
// binary-float representation noise (the generator uses Decimal arithmetic).
export const pesosOf = (millions) => Math.round((Number(millions) || 0) * 1e6)

export function stageAmounts(project, chain) {
  const nepRecord = get(project, 'nep', null) || {}
  const senateSource = (project && project.restated_by) || (project && project.senate) || {}
  return {
    nep: pesosOf(get(nepRecord, 'amount_m', get(chain, 'nep_m', null))),
    house: pesosOf(get(project, 'house_m', get(chain, 'house_m', null))),
    senate: pesosOf(get(senateSource, 'sv_m', null)),
  }
}

// Retained candidates per report with the attribution decision applied.
// Returns { floor, attributed, review } keyed by project chain id.
export function attributeReports(index) {
  const floor = index?.min_score ?? 0.4
  const attributed = new Map()
  const review = new Map()
  for (const report of index?.reports ?? []) {
    const candidates = (report.candidates ?? []).filter(candidate => candidate.score >= floor)
    candidates.forEach((candidate, position) => {
      const accepted = Boolean(candidate.exact_title)
        || (position === 0 && (candidate.grade === 'strong' || candidate.grade === 'weak'))
      const entry = {
        reportId: report.id,
        title: report.title,
        path: report.path,
        driveId: report.drive_id ?? null,
        score: candidate.score,
        grade: accepted ? candidate.grade : 'review',
        exactTitle: Boolean(candidate.exact_title),
      }
      const bucket = accepted ? attributed : review
      const list = bucket.get(candidate.project_id) ?? []
      list.push(entry)
      bucket.set(candidate.project_id, list)
    })
  }
  return { floor, attributed, review }
}

export function flagOfChain(evidence) {
  if (evidence.attributed.length > 0) return 'yellow'
  if (evidence.review.length > 0) return 'unresolved'
  return 'red'
}

export function chainRecords(index, projects) {
  const { floor, attributed, review } = attributeReports(index)
  const byId = new Map((projects ?? []).map(project => [project.id, project]))
  return (index?.coverage ?? []).map(chain => {
    const project = byId.get(chain.project_id) ?? {}
    const evidence = {
      attributed: [...(attributed.get(chain.project_id) ?? [])].sort((a, b) => b.score - a.score),
      review: [...(review.get(chain.project_id) ?? [])].sort((a, b) => b.score - a.score),
    }
    return {
      projectId: chain.project_id,
      title: chain.title ?? project.title ?? '',
      region: chain.region ?? project.region ?? '',
      type: chain.type ?? project.type ?? '',
      flag: flagOfChain(evidence),
      amounts: stageAmounts(project, chain),
      evidence,
      floor,
    }
  })
}

export function assessStage(records, stage) {
  const buckets = Object.fromEntries(FLAGS.map(({ key }) => [key, { count: 0, amount: 0 }]))
  const grades = { strong: 0, weak: 0, review: 0, unmatched: 0 }
  const memberships = { nep: 0, house: 0, senate: 0 }
  let funded = 0
  let amount = 0
  for (const record of records) {
    const value = record.amounts[stage]
    if (value <= 0) continue
    funded += 1
    amount += value
    const bucket = buckets[record.flag]
    bucket.count += 1
    bucket.amount += value
    for (const { key } of STAGES) {
      if (record.amounts[key] > 0) memberships[key] += 1
    }
    const best = record.evidence.attributed[0]
    if (best) grades[best.grade] += 1
    else if (record.evidence.review.length > 0) grades.review += 1
    else grades.unmatched += 1
  }
  return { stage, buckets, grades, memberships, funded, amount }
}

export function groupRegions(records, stage, regionOf = record => record.region) {
  const groups = new Map()
  for (const record of records) {
    const value = record.amounts[stage]
    if (value <= 0) continue
    const name = regionOf(record) || '—'
    const group = groups.get(name) ?? {
      region: name, funded: 0, amount: 0,
      buckets: Object.fromEntries(FLAGS.map(({ key }) => [key, { count: 0, amount: 0 }])),
    }
    group.funded += 1
    group.amount += value
    const bucket = group.buckets[record.flag]
    bucket.count += 1
    bucket.amount += value
    groups.set(name, group)
  }
  return [...groups.values()]
    .sort((a, b) => b.funded - a.funded || a.region.localeCompare(b.region, undefined, { numeric: true }))
}

export function assess(index, projects, stages = STAGES.map(({ key }) => key)) {
  const records = chainRecords(index, projects)
  return {
    records,
    floor: index?.min_score ?? 0.4,
    chains: index?.coverage?.length ?? records.length,
    byStage: Object.fromEntries(stages.map(stage => [stage, assessStage(records, stage)])),
  }
}
