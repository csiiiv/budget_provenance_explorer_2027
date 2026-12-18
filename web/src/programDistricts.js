import { coordsPoints } from './fmrCoordinateCoverage.mjs'
import { workbookMapPoints, submissionMapPoints } from './niaCoordinateCoverage.mjs'

// A realignment can appear on both the cut chain and a separate funded row.
export function districtProjects(program, data) {
  if (program === 'fmr') {
    const ids = new Set(data.map(p => p.senate?.id).filter(Boolean))
    return data.filter(p => p.type === 'house' || p.senate).map(p => {
      const replaced = !!p.restated_by && ids.has(p.restated_by.id)
      const house = coordsPoints(p.house_coords)
      return {
        id: p.id, title: p.title || p.senate?.senate_title,
        house: Math.round((p.house_m ?? 0) * 1e6),
        replaced, senate: replaced ? 0 : Math.round((p.senate?.sv_m ?? 0) * 1e6),
        source: house.length ? 'House endpoints' : 'Senate endpoints',
        points: house.length ? house : coordsPoints(p.senate?.senate_coords),
        href: './FMR-provenance.html?q=' + encodeURIComponent(p.id),
      }
    })
  }
  return data.chains.filter(c => c.house || c.senate).map(c => {
    const workbook = [...workbookMapPoints(c.workbook), ...submissionMapPoints(c.nia_submission_only)]
    const senate = (c.senate?.senate_gps?.points ?? []).filter(p =>
      Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && !p.issues?.includes('outside_philippines_screening_bounds'))
    return {
      id: c.id, title: c.house?.title || c.senate?.senate_title || c.senate?.hb_title,
      house: c.house?.amount_php ?? 0, senate: c.senate?.sv_php ?? 0,
      source: workbook.length ? 'NIA workbook' : 'Senate GPS',
      points: workbook.length ? workbook : senate,
      href: './nia-titles.html?q=' + encodeURIComponent(c.senate?.id || c.house.id),
    }
  })
}

export const pointKey = p => p.longitude + ',' + p.latitude
const unique = values => [...new Set(values)].sort()

export function locateProjects(projects, index) {
  return projects.map(p => {
    const hits = p.points.map(point => index.points[pointKey(point)] ?? [])
    const districts = unique(hits.flat())
    const offices = unique(districts.flatMap(d => index.offices[d] ?? []))
    const partial = hits.some(ids => !ids.length) || districts.some(d => !index.offices[d]?.length)
    const scope = !districts.length ? 'none' : partial ? 'partial'
      : districts.length > 1 || offices.length > 1 ? 'shared' : 'single'
    return { ...p, offices, districts, scope }
  })
}

export function groupProjects(rows, reverse, scope, search, sort = 'name', ascending = true) {
  const query = search.trim().toLowerCase()
  const groups = new Map()
  let house = 0, senate = 0, count = 0, houseCount = 0, senateCount = 0
  for (const row of rows) {
    if (scope !== 'all' && scope !== row.scope) continue
    const office = row.offices.join(' + ') || 'No linked office'
    const district = row.districts.join(' + ') || 'No district match'
    if (![office, district, row.title, row.id].some(v => v?.toLowerCase().includes(query))) continue
    const [key, label] = reverse ? [district, office] : [office, district]
    if (!groups.has(key)) groups.set(key, { key, labels: new Set(), rows: [], house: 0, senate: 0, houseCount: 0, senateCount: 0 })
    const group = groups.get(key)
    group.labels.add(label)
    group.rows.push(row)
    group.house += row.house
    group.senate += row.senate
    if (row.house > 0) { group.houseCount++; houseCount++ }
    if (row.senate > 0) { group.senateCount++; senateCount++ }
    count++
    house += row.house
    senate += row.senate
  }
  const ordered = [...groups.values()].sort((a, b) => {
    const byName = a.key.localeCompare(b.key, 'en', { numeric: true })
    const diff = sort === 'name' ? byName : a[sort] - b[sort]
    return (ascending ? diff : -diff) || byName
  })
  return { groups: ordered, count, house, senate, houseCount, senateCount }
}
