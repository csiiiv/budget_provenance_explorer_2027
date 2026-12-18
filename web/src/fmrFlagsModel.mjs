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

/**
 * Flag funded Senate second-reading Annex A-1 rows. Document colors transfer
 * from the linked FMR chain via attachSecondReading; rows that cannot be joined
 * to a chain with coverage land in unresolved (join failure).
 */
export function assessSecondReading(index, projects, annex, {
  attachSecondReading,
} = {}) {
  if (typeof attachSecondReading !== 'function') {
    throw new TypeError('assessSecondReading requires attachSecondReading')
  }
  const empty = () => ({ count: 0, amount: 0 })
  const buckets = Object.fromEntries(FLAGS.map(({ key }) => [key, empty()]))
  const grades = { strong: 0, weak: 0, review: 0, unmatched: 0 }
  const joinFailures = { no_chain: empty() }

  const recordsById = new Map(chainRecords(index, projects).map(record => [record.projectId, record]))
  const enriched = attachSecondReading(
    { projects, secondReading: annex },
    { includeOrphans: true },
  )
  // Prefer a unique chain owner for each annex id. When several enriched
  // records claim the same second-reading row, keep the first coverage-backed
  // chain and treat later collisions as join failures only if nothing linked.
  const chainByAnnex = new Map()
  const ambiguous = new Set()
  for (const project of enriched) {
    const annexId = project.secondReading?.id
    if (!annexId) continue
    if (chainByAnnex.has(annexId)) {
      ambiguous.add(annexId)
      continue
    }
    chainByAnnex.set(annexId, project.id)
  }

  const fundedRows = (annex?.rows ?? []).filter(row => row.kind === 'project' && (row.sv || 0) > 0)
  const records = []
  let funded = 0
  let amount = 0
  let assigned = 0
  for (const row of fundedRows) {
    const value = Math.round(Number(row.sv) || 0)
    funded += 1
    amount += value
    const projectId = chainByAnnex.get(row.id)
    const record = projectId ? recordsById.get(projectId) : null
    const title = row.senate_title || row.hb_title || ''
    const region = Array.isArray(row.path) ? (row.path.at(-1) || '') : ''
    const page = row.pdf_page ?? null
    if (!projectId || !record || ambiguous.has(row.id)) {
      const reason = ambiguous.has(row.id) ? 'ambiguous_chain' : 'no_chain'
      joinFailures.no_chain.count += 1
      joinFailures.no_chain.amount += value
      buckets.unresolved.count += 1
      buckets.unresolved.amount += value
      records.push({
        id: row.id, title, region, amount: value, page,
        flag: 'unresolved', reason, projectId: projectId || null,
      })
      continue
    }
    assigned += 1
    const flag = record.flag
    buckets[flag].count += 1
    buckets[flag].amount += value
    const best = record.evidence.attributed[0]
    let reason = 'unmatched'
    if (best) {
      grades[best.grade] += 1
      reason = best.grade
    } else if (record.evidence.review.length > 0) {
      grades.review += 1
      reason = 'review'
    } else {
      grades.unmatched += 1
    }
    records.push({
      id: row.id, title, region, amount: value, page,
      flag, reason, projectId,
      reportPath: best?.path || record.evidence.review[0]?.path || null,
    })
  }

  return {
    stage: 'second_reading',
    buckets,
    grades,
    joinFailures,
    funded,
    amount,
    assigned,
    unassigned: funded - assigned,
    records,
    coverage: {
      funded,
      assigned,
      supported: grades.strong + grades.weak,
      strong: grades.strong,
      weak: grades.weak,
      review: grades.review,
      unmatched: grades.unmatched,
      unmatched_amount: buckets.red.amount,
      join_failures: joinFailures.no_chain.count,
      join_failure_amount: joinFailures.no_chain.amount,
    },
  }
}
