export const basisLabels = {
  title_psgc: 'Project title and PSGC',
  deo_to_leg: 'Single-district DEO',
  deo: 'Shared DEO only',
  region: 'Region only',
  unassigned: 'Unassigned',
}

// Only apply full cuts with one unique matching House line. Annex titles
// sometimes end before coordinates or additional text in the House title.
function inferredCuts(chains) {
  const cuts = new Map()
  const normalize = title => title.replace(/\s+/g, '')
  for (const { senate: s, house } of chains) {
    if (house || !s?.hb_title || !(s.gab_php > 0) || s.net_php !== -s.gab_php || s.sv_php) continue
    const prefix = normalize(s.hb_title)
    const candidates = chains.filter(({ house: h }) =>
      h && h.allocation_kind !== 'control' && h.amount_php === s.gab_php &&
      h.office === s.office && h.region_key === s.region_key && normalize(h.title).startsWith(prefix))
    if (!prefix || candidates.length !== 1 || candidates[0].senate) continue
    const id = candidates[0].house.id
    // Multiple cuts claiming the same line also make the link ambiguous.
    cuts.set(id, cuts.has(id) ? null : s)
  }
  return cuts
}

export function districtOffices(chains, index) {
  const cuts = inferredCuts(chains)
  const offices = new Map()
  for (const chain of chains) {
    const h = chain.house
    if (!h || h.allocation_kind === 'control') continue
    const name = h.office || 'Unspecified'
    if (!offices.has(name)) offices.set(name, { name, districts: [], projects: [] })
    const office = offices.get(name)
    const coverage = chain.review?.legislative_districts
    if (coverage) office.districts = coverage.split(';').map(s => s.trim()).filter(Boolean)
    const assignment = index.assignments[h.id]
    if (!assignment) throw Error('Missing district assignment for ' + h.id)
    const cut = cuts.get(h.id)
    office.projects.push({
      ...chain, assignment, district: index.districts[assignment.target],
      ...(cut && { senate: cut, inferredCut: true }),
    })
  }
  return [...offices.values()]
}

export function totals(projects) {
  let house = 0, senate = 0, houseCount = 0, senateCount = 0
  for (const c of projects) {
    const h = c.house.amount_php ?? 0
    const s = c.senate ? c.senate.sv_php ?? 0 : h
    house += h
    senate += s
    if (h > 0) houseCount++
    if (s > 0) senateCount++
  }
  return { house, senate, houseCount, senateCount }
}

function geographicKey({ district, assignment }, grouping) {
  if (grouping === 'region') {
    if (assignment.basis === 'region') return assignment.target === 'Nationwide' ? null : assignment.target
    return district?.region ?? assignment.region
  }
  if (grouping === 'province') return district?.place ?? assignment.place
  return district?.name
}

export function districtGroups(offices, grouping, search, scope, sort = 'name', ascending = sort === 'name', basis = 'all') {
  const groups = new Map()
  const query = search.trim().toLowerCase()
  // A complete region number should not also select II, III, IV-A, etc.
  const numberedRegion = /^region [ivx]+(?:-a)?$/.test(query)
  const matches = name => name.toLowerCase().includes(query)
  const included = []
  for (const office of offices) {
    const { name, districts } = office
    const type = districts.length > 1 ? 'shared' : districts.length ? 'single' : 'none'
    if (scope !== 'all' && scope !== type) continue
    const byGroup = new Map()
    for (const project of office.projects) {
      const { assignment, district } = project
      if (basis === 'flagged' ? !assignment.flags?.length :
          basis !== 'all' && assignment.basis !== basis) continue
      let key = grouping === 'office' ? name : geographicKey(project, grouping)
      const unresolved = !key
      if (unresolved) {
        key = assignment.target === 'Nationwide' ? 'Nationwide'
          : assignment.basis === 'region' ? 'Region only · ' + assignment.target
          : assignment.basis === 'deo' ? 'Shared DEO · ' + name : 'Unassigned'
      }
      const region = geographicKey(project, 'region') ?? ''
      if (numberedRegion) {
        if (region.toLowerCase() !== query) continue
      } else if (!matches(name) && !matches(key) && !matches(district?.name ?? '') && !matches(region)) continue
      if (!groups.has(key)) groups.set(key, { key, unresolved, offices: [] })
      if (!byGroup.has(key)) byGroup.set(key, [])
      byGroup.get(key).push(project)
      included.push(project)
    }
    for (const [key, projects] of byGroup) {
      groups.get(key).offices.push({ name, districts, projects, summary: totals(projects) })
    }
  }
  const compare = (a, b) => {
    const byName = (a.key ?? a.name).localeCompare(b.key ?? b.name, 'en', { numeric: true })
    if (sort === 'name') return ascending ? byName : -byName
    const difference = a.summary[sort] - b.summary[sort]
    return (ascending ? difference : -difference) || byName
  }
  for (const group of groups.values()) {
    group.offices.sort(compare)
    group.summary = group.offices.length === 1
      ? group.offices[0].summary
      : totals(group.offices.flatMap(office => office.projects))
  }
  const ordered = [...groups.values()].sort(compare)
  return {
    summary: totals(included),
    groups: ordered.filter(group => !group.unresolved),
    unresolved: ordered.filter(group => group.unresolved),
  }
}


export function reconcileOperations(offices, chains, operations, grouping) {
  const projects = offices.flatMap(o => o.projects)
  const controls = chains.filter(c => c.house?.allocation_kind === 'control')
  const cuts = projects.filter(p => p.inferredCut)
  const target = { house: operations.house_php, senate: operations.senate_php }
  const combined = totals([...projects, ...controls])
  const difference = { house: target.house - combined.house, senate: target.senate - combined.senate }
  const categories = new Map()
  for (const row of controls) {
    const kind = row.house.node_kind
    if (!categories.has(kind)) categories.set(kind, [])
    categories.get(kind).push(row)
  }
  const attributed = []
  const unresolved = []
  for (const project of projects) {
    const resolved = grouping === 'office' || geographicKey(project, grouping)
    if (resolved) attributed.push(project)
    else unresolved.push(project)
  }
  return {
    attributed: totals(attributed), unresolved: totals(unresolved), projects: totals(projects),
    controls: totals(controls), categories, cuts, combined, target, difference,
  }
}
