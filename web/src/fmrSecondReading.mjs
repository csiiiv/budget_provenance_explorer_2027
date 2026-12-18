import { allocationStages, hasStageRecord } from './allocationStages.mjs'
// Compare the effective Senate Committee Report entry with the Senate title
// and endpoints in the new annex. The House columns are a shared source anchor.
// The legacy extraction can append wrapped coordinate text to a title.
function printedTitle(title = '') {
  return title
    .replace(/\s+(?:START|END|Section \d+)\s*(?:\([^)]*\)\s*)?:.*$/i, '')
    .replace(/\s+(?:\(\d+\)\s*)?-?\d+\.\d{3,}(?:[\d.,'"\s-]|\(\d+\))*$/, '')
    .replace(/(?:\s+\d{1,2}'\d+(?:\.\d+)?")+$/, '')
    .trim()
}

const titleKey = title => printedTitle(title || '').toLowerCase()
  .replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-')

export function senateTitlesDiffer(before, after) {
  return Boolean(before && after && titleKey(before) !== titleKey(after))
}

function regionKey(label) {
  if (label.startsWith('CORDILLERA')) return 'CAR'
  if (label.startsWith('NEGROS ISLAND')) return 'NIR'
  return label.match(/^REGION (\w+) /)?.[1] ?? label
}

/** FMR annex paths end with the printed region heading. */
export function fmrAnnexRegion(path = []) {
  return regionKey(path.at(-1) ?? '')
}

/**
 * NIA annex paths nest province under a region/system rollup. Use the parent
 * so the same province name in different systems does not collide.
 */
export function niaAnnexRegion(path = []) {
  return path.at(-2) || path.at(-1) || ''
}

function endpointKey(coords) {
  const points = new Map()
  for (const line of coords ?? []) {
    const match = line.match(/^\s*(START|END)\s*:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/i)
    if (!match) continue
    const [, endpoint, lat, lng] = match
    points.set(endpoint.toUpperCase(), [Number(lat), Number(lng)])
  }
  return points.has('START') && points.has('END') ? [points.get('START'), points.get('END')].join(',') : ''
}

export function committeeEntry(project) {
  if ('committeeAnnex' in project) return project.committeeAnnex ?? {}
  const senate = project.senate
  const restated = senate?.status === 'realigned' ? project.restated_by : null
  return {
    title: restated?.title || senate?.senate_title || senate?.hb_title,
    coords: restated?.to_coords || (senate?.senate_title ? senate.senate_coords : senate?.hb_coords),
    amount: restated?.sv_m ?? senate?.sv_m,
    page: restated?.page ?? senate?.page,
  }
}

function uniqueBy(items, keyOf) {
  const index = new Map()
  for (const item of items) {
    const key = keyOf(item)
    if (key) index.set(key, index.has(key) ? null : item)
  }
  return index
}

function evidenceKey(region, ...parts) {
  return region && parts.every(Boolean) ? JSON.stringify([region, ...parts]) : null
}

function annexEntries(rows, regionOf = fmrAnnexRegion) {
  return rows.filter(row => row.kind === 'project').map(row => ({
    row,
    region: regionOf(row.path),
    title: titleKey(row.senate_title || row.hb_title),
    coords: endpointKey(row.senate_coords) || (!row.senate_title ? endpointKey(row.hb_coords) : ''),
    houseTitle: titleKey(row.hb_title),
    houseCoords: endpointKey(row.hb_coords),
  }))
}

export function matchSenateAnnexes(committeeRows, secondReadingRows, {
  regionOf = fmrAnnexRegion,
} = {}) {
  const committee = annexEntries(committeeRows, regionOf)
  const secondReading = annexEntries(secondReadingRows, regionOf)
  const pairs = new Map()
  const used = new Set()

  function linkUnique(left, right, keyOf, basis, compatible = () => true) {
    const targets = uniqueBy(right, keyOf)
    for (const [key, source] of uniqueBy(left, keyOf)) {
      const target = targets.get(key)
      if (!source || !target || pairs.has(source.row.id) || used.has(target.row.id)) continue
      if (!compatible(source, target)) continue
      pairs.set(source.row.id, { row: target.row, basis })
      used.add(target.row.id)
    }
  }

  const house = ({ region, houseTitle, row }) => evidenceKey(region, houseTitle, row.gab)
  linkUnique(committee, secondReading,
    ({ region, houseTitle, houseCoords, row }) => evidenceKey(region, houseTitle, row.gab ?? 'blank', houseCoords),
    'Shared House title and endpoints, same House amount status')
  linkUnique(committee, secondReading, house, 'Unique shared House title and amount',
    (before, after) => !before.houseCoords || !after.houseCoords || before.houseCoords === after.houseCoords)

  // Duplicate rows: the House bill can print the same project twice (and the
  // committee report follows suit), while the second-reading annex prints it
  // once. Unique-only matching then refuses to pick a side and the 2R row
  // lands among the orphans as a phantom "new project". Link the first
  // identical SCR row instead and flag the ambiguity; the dropped sibling
  // stays visible as "Funded SCR without a second-reading link".
  const duplicates = new Map()
  for (const entry of committee) {
    const key = evidenceKey(entry.region, entry.title, entry.row.gab, entry.row.sv)
    if (!key) continue
    if (duplicates.has(key)) duplicates.get(key).count += 1
    else duplicates.set(key, { entry, count: 1 })
  }
  for (const { entry, count } of duplicates.values()) {
    if (!entry || count < 2 || pairs.has(entry.row.id)) continue
    const key = evidenceKey(entry.region, entry.title, entry.row.gab, entry.row.sv)
    const candidates = secondReading.filter(({ row }) =>
      !used.has(row.id) && evidenceKey(regionOf(row.path), titleKey(row.senate_title || row.hb_title), row.gab, row.sv) === key)
    const target = candidates[0]
    if (!target) continue
    pairs.set(entry.row.id, {
      row: target.row,
      basis: 'Identical duplicated SCR row (same region, title and amounts)',
      ambiguous: true,
    })
    used.add(target.row.id)
  }

  const fundedCommittee = committee.filter(({ row }) => row.sv > 0)
  const fundedSecondReading = secondReading.filter(({ row }) => row.sv > 0)
  const noConflictingHouse = (before, after) => !before.row.gab || !after.row.gab || house(before) === house(after)
  linkUnique(fundedCommittee, fundedSecondReading,
    ({ region, title, coords }) => evidenceKey(region, title, coords),
    'SCR title and endpoints', noConflictingHouse)
  linkUnique(fundedCommittee, fundedSecondReading,
    ({ region, title }) => evidenceKey(region, title),
    'Unique SCR title in region', noConflictingHouse)
  linkUnique(fundedCommittee, fundedSecondReading,
    ({ region, coords, row }) => evidenceKey(region, coords, row.sv),
    'Unique SCR endpoints and amount in region', noConflictingHouse)

  const routeAndLocality = ({ region, title, row }) => {
    const parts = title.split(',').map(part => part.trim())
    const route = parts.slice(0, 3).join(', ')
    return parts.length >= 5 && /\bto\b/.test(route)
      ? evidenceKey(region, route, ...parts.slice(-2), row.sv) : null
  }
  linkUnique(fundedCommittee, fundedSecondReading, routeAndLocality,
    'Unique SCR route, locality and amount', noConflictingHouse)

  // A separate funded insertion can restore a road whose shared House row
  // still prints zero in both annexes. Keep the cut pair for the row audit.
  const restorationKey = ({ region, title, coords }) => {
    const [description, locality] = title.split(/\bfmr\b/)
    const places = locality?.split(',').map(part => part.trim()).filter(Boolean) ?? []
    const route = description.replace(/-|\bto\b/g, ' ').replace(/\s+/g, ' ').trim()
    return places.length >= 2 ? evidenceKey(region, route, ...places.slice(-2), coords) : null
  }
  const restorations = new Map()
  const priorByRoute = uniqueBy(committee, restorationKey)
  for (const [key, target] of uniqueBy(fundedSecondReading, restorationKey)) {
    const source = priorByRoute.get(key)
    if (!source || !target || used.has(target.row.id) || target.row.gab ||
        !source.row.gab || source.row.sv !== 0 || pairs.get(source.row.id)?.row.sv !== 0) continue
    restorations.set(source.row.id, {
      row: target.row, basis: 'Same route, locality and endpoints as the SCR cut', restored: true,
    })
    used.add(target.row.id)
  }

  // A replacement can change all of its project evidence. Only associate
  // remaining insertions by placement when both neighboring rows already
  // match, the first is a shared House cut, and the Senate amounts agree.
  const secondIndex = new Map(secondReading.map(({ row }, index) => [row.id, index]))
  for (let i = 1; i < committee.length - 1; i += 1) {
    const { row, region } = committee[i]
    const { row: cut, region: cutRegion } = committee[i - 1]
    const cutMatch = pairs.get(cut.id)?.row
    if (cutRegion !== region || pairs.has(row.id) || row.gab || !(row.sv > 0) || !cut.gab || cut.sv !== 0 || cutMatch?.sv !== 0) continue
    const j = secondIndex.get(cutMatch.id)
    const target = secondReading[j + 1]
    const following = secondReading[j + 2]
    const nextMatch = pairs.get(committee[i + 1].row.id)?.row
    if (!target || used.has(target.row.id) || target.row.gab || target.row.sv !== row.sv ||
        target.region !== region || !following || nextMatch?.id !== following.row.id) continue
    pairs.set(row.id, { row: target.row, basis: 'Same House cut and surrounding rows; Senate replacement may differ', replacement: true })
    used.add(target.row.id)
  }

  // Same replacement signature, but for a Senate insertion replaced by a
  // different Senate insertion: the rows directly before and after match in
  // both annexes, the amounts agree, and neither row prints House funding.
  // Swapping one insertion for another inside an otherwise identical block
  // is a deliberate Senate edit, not a coincidence.
  for (let i = 1; i < committee.length - 1; i += 1) {
    const { row, region } = committee[i]
    const beforeMatch = pairs.get(committee[i - 1].row.id)?.row
    const afterMatch = pairs.get(committee[i + 1].row.id)?.row
    if (pairs.has(row.id) || row.gab || !(row.sv > 0)) continue
    const j = beforeMatch && secondIndex.get(beforeMatch.id)
    if (j == null) continue
    const target = secondReading[j + 1]
    const following = secondReading[j + 2]
    if (!target || !following || used.has(target.row.id) || afterMatch?.id !== following.row.id) continue
    if (used.has(target.row.id) || target.row.gab || target.row.sv !== row.sv || target.region !== region) continue
    // Both surrounding rows share the row's region, or the block is a
    // region boundary where projects from adjacent provinces interleave;
    // either way the matched neighbors anchor the placement.
    pairs.set(row.id, {
      row: target.row,
      basis: 'Same surrounding rows and Senate amount; insertion replaced between readings',
      replacement: true,
    })
    used.add(target.row.id)
  }

  // Revised descriptions: the same funded row can print with edited title
  // text between readings (doubled prefixes dropped, "&" → "and", reordered
  // segments). When region and both amounts agree exactly and exactly one
  // unmatched pair is each other's best token-similarity match above 0.8,
  // link it and flag the revision.
  const tokensOf = (text) => new Set(titleKey(text).split(/[^a-z0-9°″']+|(?<=[a-z])(?=[A-Z])/).filter((w) => w.length > 2))
  const similarity = (a, b) => {
    const A = tokensOf(a), B = tokensOf(b)
    if (!A.size || !B.size) return 0
    let shared = 0
    for (const word of A) if (B.has(word)) shared += 1
    return shared / (A.size + B.size - shared)
  }
  const openScr = fundedCommittee.filter(({ row }) => !pairs.has(row.id))
  const openSecond = fundedSecondReading.filter(({ row }) => !used.has(row.id))
  const bestFor = (source, targets) => targets
    .filter(({ row, region }) => !used.has(row.id) && region === source.region
      && row.gab === source.row.gab && row.sv === source.row.sv)
    .map((target) => ({ target, score: similarity(source.row.senate_title || source.row.hb_title, target.row.senate_title || target.row.hb_title) }))
    .sort((a, b) => b.score - a.score)[0]
  for (const source of openScr) {
    const mine = bestFor(source, openSecond)
    if (!mine || mine.score < 0.8) continue
    const theirs = bestFor(mine.target, openScr)
    if (!theirs || theirs.target !== source || theirs.score < 0.8) continue
    pairs.set(source.row.id, {
      row: mine.target.row,
      basis: 'Same region and amounts with a revised description between readings',
      revised: true,
    })
    used.add(mine.target.row.id)
  }

  return { pairs, used, restorations }
}

function stage(row) {
  return {
    id: row.id,
    title: printedTitle(row.senate_title || row.hb_title),
    amount: row.sv,
    page: row.pdf_page,
    // House/Senate pesos and printed titles — used by the budget-change
    // summary classifier without a second annex lookup.
    gab_php: row.gab ?? 0,
    sv_php: row.sv,
    hb_title: row.hb_title,
    senate_title: row.senate_title,
  }
}

export function withSecondReading(projects, committeeRows, secondReadingRows, {
  // Title comparison keeps unmatched SCR / second-reading annex rows as their
  // own explorer records. Provenance and map drawers only need the attachment
  // on existing chains so the stage rail and evidence panel can show it.
  includeOrphans = true,
  regionOf = fmrAnnexRegion,
} = {}) {
  const { pairs, used, restorations } = matchSenateAnnexes(
    committeeRows, secondReadingRows, { regionOf })
  const committeeById = new Map(committeeRows.filter(row => row.kind === 'project').map(row => [row.id, row]))
  // A House chain with a documented SCR restatement and its standalone
  // insertion can display the same SCR row. Attribute it to the chain once.
  const ownerById = new Map()
  for (const project of projects) {
    const restatement = project.senate?.status === 'realigned' ? project.restated_by?.id : null
    const id = restatement || project.senate?.id
    if (id && (!ownerById.has(id) || restatement)) ownerById.set(id, project.id)
  }
  const byProject = new Map([...ownerById].map(([id, projectId]) => [projectId, id]))

  const enriched = projects.map(project => {
    const id = byProject.get(project.id)
    const before = committeeById.get(id)
    if (!before) return project.senate ? { ...project, committeeAnnex: null } : project
    const match = restorations.get(id) ?? pairs.get(id)
    const cut = match?.restored ? pairs.get(id)?.row
      : project.restated_by?.id === id ? pairs.get(project.senate.id)?.row : null
    return {
      ...(cut?.sv === 0 && { secondReadingCut: stage(cut) }),
      ...project,
      committeeAnnex: { ...stage(before), amount: before.sv / 1e6 },
      ...(match && { secondReading: { ...stage(match.row), basis: match.basis, replacement: match.replacement, restored: match.restored, ambiguous: match.ambiguous, revised: match.revised } }),
    }
  })
  if (!includeOrphans) return enriched

  return [
    ...enriched,
    ...committeeRows.filter(row => row.kind === 'project' && !ownerById.has(row.id) &&
        (row.sv > 0 || restorations.has(row.id) || pairs.get(row.id)?.row.sv > 0))
      .map(row => {
        const match = restorations.get(row.id) ?? pairs.get(row.id)
        return {
          id: row.id, type: 'scr_annex', region: regionKey(row.path.at(-1) ?? ''),
          title: row.senate_title || row.hb_title,
          committeeAnnex: { ...stage(row), amount: row.sv / 1e6 },
          ...(match && { secondReading: { ...stage(match.row), basis: match.basis, replacement: match.replacement, restored: match.restored, ambiguous: match.ambiguous, revised: match.revised } }),
        }
      }),
    ...secondReadingRows.filter(row => row.kind === 'project' && row.sv > 0 && !used.has(row.id))
      .map(row => ({
        id: row.id, type: 'senate_second_reading', region: regionKey(row.path.at(-1) ?? ''),
        title: row.senate_title || row.hb_title, secondReading: { ...stage(row), basis: null },
      })),
  ]
}

// Keep possible scope edits separate from both confirmed realignments and
// removals. Match only unique funded counterparts, never amounts alone.
function pairPossibleEdits(chains, annex) {
  const cuts = chains.filter(c => c.type === 'house' && classifyFmrSecondReading(c) === 'cut')
  const additions = chains.filter(c => classifyFmrSecondReading(c) === 'added' && !c.secondReading.replacement)
  const byId = uniqueBy(additions, c => c.id)
  const route = c => {
    const row = annex.get(c.secondReading.id)
    return evidenceKey(c.region, c.secondReading.sv_php || c.secondReading.gab_php,
      endpointKey(row?.sv ? row.senate_coords : row?.hb_coords))
  }
  const byRoute = uniqueBy(additions, route)
  const byName = uniqueBy(additions, c => evidenceKey(c.region, c.secondReading.sv_php,
    titleKey(c.secondReading.title).replace(/[^a-z0-9]/g, '')))
  const candidates = []
  for (const cut of cuts) {
    const link = cut.da_replacement || cut.possible_senate_restatement
    let funded = byId.get(link?.id)
    let basis
    if (funded && (funded.da_replacement_of?.id === cut.id || funded.possible_senate_restatement?.id === cut.id)) {
      basis = cut.da_replacement ? 'Paired replacement in the DA review' : 'Possible Senate restatement in the ledger'
    } else {
      funded = byRoute.get(route(cut))
      basis = 'Same region, both road endpoints and allocation'
      if (!funded) {
        const name = titleKey(cut.secondReading.title).replace(/[^a-z0-9]/g, '')
        funded = byName.get(evidenceKey(cut.region, cut.secondReading.gab_php, name))
        if (!funded?.da_evidence?.exact || !/correction.*coordinates/i.test(funded.da_evidence.remark)) continue
        basis = 'Same normalized title and amount with a DA coordinate correction'
      }
    }
    if (!funded || funded.secondReading.sv_php !== cut.secondReading.gab_php) continue
    candidates.push({ cut, funded, basis })
  }
  const unique = uniqueBy(candidates, pair => pair.funded.id)
  const changes = new Map()
  for (const pair of candidates) {
    const { cut, funded, basis } = pair
    if (!unique.get(funded.id)) continue
    changes.set(cut.id, {
      ...cut, secondReadingCut: cut.secondReading,
      secondReading: funded.secondReading, committeeAnnex: funded.committeeAnnex,
      possibleEdit: { id: funded.id, basis },
    })
    // Retain the original ledger entry for drawer navigation. The House
    // chain now owns the funded allocation, including its committee amount.
    changes.set(funded.id, { ...funded, secondReading: null, committeeAnnex: null, pairedHouseId: cut.id })
  }
  return chains.map(chain => changes.get(chain.id) ?? chain)
}

/** Attach second-reading rows when the annex bundle is present. */
export function attachSecondReading(data, {
  includeOrphans = false,
  regionOf = fmrAnnexRegion,
} = {}) {
  const committee = data?.secondReading?.committee_report?.rows
  const rows = data?.secondReading?.rows
  if (!data?.projects || !committee || !rows) return data?.projects ?? []
  const chains = withSecondReading(data.projects, committee, rows, { includeOrphans, regionOf })
  // Flag a possible scope change without joining the NEP record or assigning
  // its amount. Require a unique road title and a start within 0.0001° per axis.
  const roadKey = title => titleKey(title).replace(/\bsto\.?\s+/g, 'santo ')
    .replace(/\broad\b/g, '').replace(/[^a-z0-9]/g, '')
  const proposals = uniqueBy(chains.filter(chain => classifyFmrSecondReading(chain) === 'nep_only'),
    chain => roadKey(chain.nep.title))
  const annex = new Map(rows.map(row => [row.id, row]))
  const start = coords => coords?.find(line => /^START:/i.test(line))
    ?.slice(6).split(',').map(Number)
  return pairPossibleEdits(chains, annex).map(chain => {
    if (classifyFmrSecondReading(chain) !== 'added') return chain
    const candidate = proposals.get(roadKey(chain.secondReading.title))
    if (!candidate) return chain
    const coords = annex.get(chain.secondReading.id)?.senate_coords
    const a = start(candidate.nep.coords)
    const b = start(coords)
    if (a?.length !== 2 || b?.length !== 2 || !a.every((v, i) => Math.abs(v - b[i]) <= 0.0001)) return chain
    return { ...chain, possibleNep: { id: candidate.id, proposal: candidate.nep, coords } }
  })
}

// House → Senate second-reading categories shared with the NIA / DPWH summary
// tabs so the three program pages read the same way.
export const fmrSecondReadingCategories = [
  { key: 'cut', label: 'Removed', tone: 'cut', rule: 'House allocation cut to zero' },
  { key: 'reduced', label: 'Reduced', tone: 'reduced', rule: 'Funded in both stages with a smaller Senate allocation' },
  { key: 'raised', label: 'Raised', tone: 'raised', rule: 'Funded in both stages with a larger Senate allocation' },
  { key: 'added', label: 'New Senate project', tone: 'inserted', rule: 'Funded in Annex A-1 with a blank or zero House amount and no linked House realignment or NEP restoration' },
  { key: 'possible_nep', label: 'Possible NEP match', tone: 'realigned', rule: 'A similar road title and nearby start point require review before confirming a restoration.' },
  { key: 'possible_edit', label: 'Possible edit', tone: 'realigned', rule: 'A House cut and a funded Senate row may represent one revised project. Both source rows remain available for review.' },
  { key: 'realigned', label: 'Realigned', tone: 'realigned', rule: 'A funded replacement linked to a House cut. Uses the original House allocation.' },
  { key: 'restored', label: 'Restored from the NEP', tone: 'reinstated', rule: 'A funded Senate insertion linked to an NEP row without a House record' },
  { key: 'renamed', label: 'Renamed', tone: 'renamed', rule: 'Same allocation with a revised title' },
  { key: 'unchanged', label: 'Listed, unchanged', tone: 'restated', rule: 'Listed in Annex A-1 with the same title and allocation' },
  { key: 'untouched', label: 'Untouched', tone: 'restated', rule: 'House record without a linked A-1 row, shown at its House amount for comparison' },
  { key: 'nep_only', label: 'NEP only', tone: 'none', rule: 'NEP record with no linked House or second-reading row' },
]
export const fmrSecondReadingFacet = {
  key: 'house_second_reading',
  label: 'House → Senate second reading',
  options: fmrSecondReadingCategories.map(({ label }) => label),
}

const comparisonTitle = title => (title ?? '').normalize('NFKC').trim().toLowerCase()
  .replace(/^[-–—]\s*/, '').replace(/\s+/g, ' ')

function pesosOfMillions(value) {
  return value == null ? null : Math.round(Number(value) * 1e6)
}

// Keep the printed blank House cell intact for annex audits. A documented
// cut/replacement pair belongs to one House chain for budget comparisons.
function realignedHouse(chain) {
  if (chain.senate?.status !== 'realigned' || !chain.restated_by?.id ||
      chain.committeeAnnex?.id !== chain.restated_by.id || chain.secondReading?.gab_php) return null
  return pesosOfMillions(chain.house_m) ?? chain.house?.amount_php
}

/** Classify a chain after attachSecondReading({ includeOrphans: true }). */
export function classifyFmrSecondReading(chain) {
  const row = chain.secondReading
  if (!row) {
    if (chain.house_m != null || chain.house) return 'untouched'
    if (chain.nep) return 'nep_only'
    return null
  }
  const house = chain.secondReadingCut?.gab_php && row.restored ? chain.secondReadingCut.gab_php : row.gab_php ?? 0
  const senate = row.sv_php ?? row.amount
  if (house === 0 && senate > 0) {
    if (chain.possibleEdit) return 'possible_edit'
    if (realignedHouse(chain) > 0) return 'realigned'
    // Prefer the annex linker's restored flag; otherwise a NEP-only chain
    // that second reading funds is a restoration of a House deletion.
    const restored = Boolean(row.restored || chain.type === 'nep_only')
    if (restored) return 'restored'
    return chain.possibleNep ? 'possible_nep' : 'added'
  }
  if (house > 0 && senate === 0) return 'cut'
  if (!(house > 0 && senate > 0)) return null
  if (senate !== house) return senate > house ? 'raised' : 'reduced'
  return row.senate_title && comparisonTitle(row.senate_title) !== comparisonTitle(chain.secondReadingCut?.hb_title ?? row.hb_title)
    ? 'renamed' : 'unchanged'
}

function scrPesos(chain) {
  // Prefer the attached committee-annex pesos. committeeAnnex.amount is kept in
  // millions for the stage rail, so convert when sv_php is absent.
  if (chain.committeeAnnex?.sv_php != null) return chain.committeeAnnex.sv_php
  if (chain.committeeAnnex?.amount != null) return pesosOfMillions(chain.committeeAnnex.amount)
  if (chain.senate?.sv_m != null) return pesosOfMillions(chain.senate.sv_m)
  return null
}

export function summarizeFmrSecondReading(chains) {
  const totals = Object.fromEntries(fmrSecondReadingCategories.map(({ key }) =>
    [key, { count: 0, houseCount: 0, senateCount: 0, house: 0, senate: 0, scr: 0, withScr: 0, scrDelta: 0,
      nep: 0, withNep: 0, nepDelta: 0 }]))
  for (const chain of chains) {
    const key = classifyFmrSecondReading(chain)
    if (!key) continue
    const total = totals[key]
    const { house, senate } = allocationStages(chain, key)
    if (house > 0) total.houseCount++
    if (hasStageRecord('senate', senate, key)) total.senateCount++
    const scr = scrPesos(chain)
    const nep = chain.nep?.amount_php ?? pesosOfMillions(chain.nep?.amount_m)
    total.count += 1
    total.house += house || 0
    total.senate += senate || 0
    if (scr != null) {
      total.scr += scr
      total.withScr += 1
      total.scrDelta += (senate || 0) - scr
    }
    if (nep != null) {
      total.nep += nep
      total.withNep += 1
      total.nepDelta += (senate || 0) - nep
    }
  }
  return totals
}

/** Raw Annex A-1 project-row buckets (DA worksheet style — no chain linking). */
export function summarizeFmrAnnexRows(rows) {
  const empty = () => ({ count: 0, house: 0, senate: 0 })
  const totals = {
    cut: empty(), reduced: empty(), raised: empty(),
    same: empty(), insertion: empty(), other: empty(),
  }
  for (const row of rows ?? []) {
    if (row.kind !== 'project') continue
    const house = row.gab || 0
    const senate = row.sv || 0
    let key = 'other'
    if (house > 0 && senate === 0) key = 'cut'
    else if (house > 0 && senate === house) key = 'same'
    else if (house > 0 && senate > house) key = 'raised'
    else if (house > 0 && senate > 0 && senate < house) key = 'reduced'
    else if (!row.gab && senate > 0) key = 'insertion'
    const total = totals[key]
    total.count += 1
    total.house += house
    total.senate += senate
  }
  return totals
}
