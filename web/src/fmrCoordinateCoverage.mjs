// FMR coordinate evidence classification, mirroring the NIA model.
// Evidence classes are mutually exclusive and ranked: usable endpoint pairs
// from any stage beat raw (unparsed) coordinate text, which beats nothing.

// Match complete numbers so a longitude like 120.58 cannot become 20.58.
// The source uses degrees, spaces and occasionally dots before DMS minutes.
const ANGLE = String.raw`(\d{1,3})(?:(?:\s*[°. ]\s*)(\d{1,2})\s*['’′]\s*(\d{1,2}(?:\.\d+)?)|(?:\.(\d+))?)`
const PAIR = new RegExp(
  String.raw`(?<![\d.+-]|\d,)${ANGLE}\s*[°"”″\x60]?\s*N?(?:\s*[,;]\s*|\s+)(?:(?:Y|LON[G]?)\s*:\s*)?E?\s*${ANGLE}(?![\d.]|\s*,\s*[.,]?\s*\d)`, 'i')

function decimalDegrees(degrees, minutes, seconds, fraction) {
  if (minutes == null) return Number(fraction == null ? degrees : degrees + '.' + fraction)
  if (Number(minutes) >= 60 || Number(seconds) >= 60) return NaN
  return Number(degrees) + Number(minutes) / 60 + Number(seconds) / 3600
}

export function parseEndpoint(text) {
  const normalized = (text || '')
    .replace(/\bS\d+\s*-\s*/gi, '; ')
    // Fractional DMS seconds can have a comma before the closing quote.
    .replace(/(['’′]\s*\d{1,2}),\.?\s*(\d+)(?=\s*["”″])/g, '$1.$2')
    // OCR sometimes prints a decimal comma, or both punctuation marks.
    // Four fraction digits distinguish a comma from the separator before
    // a three-digit longitude. Never change the original evidence line.
    .replace(/(?<![\d.])(\d{1,3})(?:,\.|\.,|,)\s*(?=\d{4,}(?![\d.]))/g, '$1.')
    .replace(/(\d\.)\s+(?=\d)/g, '$1')
  const match = PAIR.exec(normalized)
  if (!match) return null
  // A bare longitude followed by more digits may be broken DMS.
  if (!match[6] && !match[8] && /^\s*°?\s*\d/.test(normalized.slice(match.index + match[0].length))) return null
  const latitude = decimalDegrees(...match.slice(1, 5))
  const longitude = decimalDegrees(...match.slice(5, 9))
  // Keep the printed order and flag geographic anomalies separately.
  if (!(latitude <= 90 && longitude <= 180)) return null
  const point = { latitude, longitude }
  if (latitude < 4 || latitude > 21 || longitude < 116 || longitude > 127) point.outsideBounds = true
  return point
}

export function coordsPoints(lines) {
  return (lines ?? [])
    .map((line) => {
      const point = parseEndpoint(line)
      if (!point) return null
      const role = /^START/i.test(line) ? 'start' : /^END/i.test(line) ? 'end'
        : /Section/i.test(line) ? 'section' : 'unspecified'
      return { ...point, role, text: line }
    })
    .filter(Boolean)
}

// Collect coordinate evidence across the chain's stages. Each source array
// is kept so the record table can show provenance; dedupe identical points.
function coordinateSources(project, bicamOnly) {
  const bicam = ['BICAM TO', project.bicam?.toCoords]
  if (bicamOnly) return [bicam]
  return [
    ['NEP', project.nep?.coords],
    ['House', project.house_coords],
    ['DA Nov 5', (project.da_revision?.da5 ?? project.da5)?.to_coords],
    ['DA Nov 12', (project.da_revision?.da12 ?? project.da12)?.to_coords],
    ['Senate HB', project.senate?.hb_coords],
    ['Senate', project.senate?.senate_coords],
    ['Senate insertion', project.restated_by?.to_coords],
    bicam,
  ]
}

export function chainCoordinatePoints(project, sources = coordinateSources(project)) {
  const byKey = new Map()
  for (const [source, lines] of sources) {
    for (const point of coordsPoints(lines)) {
      const key = point.latitude.toFixed(6) + ',' + point.longitude.toFixed(6)
      if (!byKey.has(key)) byKey.set(key, { ...point, source })
    }
  }
  return [...byKey.values()]
}

// Keep each funded stage's own coordinates even when a later stage cuts the road.
export function stageCoordinatePoints(project) {
  const da5 = project.da_revision?.da5 ?? project.da5
  const da12 = project.da_revision?.da12 ?? project.da12
  const sources = [
    ['nep', project.nep?.coords, project.nep?.amount_m],
    ['house', project.house_coords, project.house_m],
    ['da5', da5?.to_coords, da5?.proposed_m],
    ['da12', da12?.to_coords, da12?.proposed_m],
    ['senate', project.restated_by?.to_coords ?? project.senate?.senate_coords,
      project.restated_by?.sv_m ?? project.senate?.sv_m],
    ['bicam', project.bicam?.toCoords, project.bicam?.amount],
  ]
  const stagePoints = []
  for (const [stage, lines, amount] of sources) {
    if (!(amount > 0)) continue
    for (const point of coordsPoints(lines)) {
      stagePoints.push({ ...point, stage, projectId: project.id })
    }
  }
  // Mark the points that are part of a location revision: a role printed
  // different coordinates across stages (identical re-prints are not moves).
  // moved: 1 = superseded location, 2 = latest revised location, 0 = stable.
  const roles = new Map()
  for (const entry of stagePoints) {
    if (!roles.has(entry.role)) roles.set(entry.role, [])
    roles.get(entry.role).push(entry)
  }
  for (const entries of roles.values()) {
    // Multiple endpoints of one role in a stage cannot be paired across stages reliably.
    if (new Set(entries.map(e => e.stage)).size !== entries.length) continue
    const distinct = new Set(entries.map((e) => e.latitude.toFixed(6) + ',' + e.longitude.toFixed(6)))
    if (distinct.size < 2) continue
    for (const entry of entries) entry.moved = 1
    entries.at(-1).moved = 2
  }
  return stagePoints
}

export const classes = {
  complete: 'Complete START + END',
  single: 'One usable point',
  partial: 'Multiple points without a complete pair',
  unparsed: 'Coordinate text, no usable point',
  title: 'Coordinates in descriptions only',
  none: 'No coordinate evidence detected',
}
export const funding = { positive: 'Positive House allocation', zero: 'Zero House allocation', absent: 'No House record', other: 'Other / unknown House amount' }

// Detection only: coordinate-like patterns in any stage title.
const dms = /\d{1,2}\s*[°º˚][\s\S]{0,40}?[Nn][\s\S]{0,20}?(?:[Ee]\s*)?\d{2,3}\s*[°º˚][\s\S]{0,40}?[Ee]/
const decimal = /\b(?:[4-9]|1\d|2[0-2])\.\d{3,}\s*,?\s+1(?:1[6-9]|2[0-7])\.\d{3,}/
export const hasTitleCoordinates = (text) => typeof text === 'string' && (dms.test(text) || decimal.test(text))

export function classify(project, { bicamOnly = false } = {}) {
  const sources = coordinateSources(project, bicamOnly)
  const raw = sources.flatMap(([id, lines]) => (lines ?? []).map(text => ({ id, text })))
  const points = chainCoordinatePoints(project, sources)
  // Check before deduplication so two different sources cannot supply half a pair each.
  const complete = sources.some(([, lines]) => projectSegments(coordsPoints(lines)).length > 0)
  const bicamTitle = ['BICAM TO', project.bicam?.toTitle]
  const titleEvidence = (bicamOnly ? [bicamTitle] : [
    bicamTitle,
    ['NEP', project.nep?.title], ['House', project.title],
    ['DA', project.da12?.title ?? project.da5?.title],
    ['Senate', project.senate?.senate_title || project.senate?.hb_title],
  ]).filter(([, text]) => hasTitleCoordinates(text)).map(([source, text]) => ({ source, text }))
  const status = complete ? 'complete' : points.length === 1 ? 'single' : points.length ? 'partial' : raw.length ? 'unparsed' : titleEvidence.length ? 'title' : 'none'
  const fund = project.house_m == null ? 'absent' : !Number.isFinite(project.house_m) ? 'other'
    : project.house_m > 0 ? 'positive' : 'zero'
  return {
    id: project.id,
    senateId: project.senate?.id,
    page: project.senate?.page,
    bicamId: project.bicam?.id,
    title: (bicamOnly && project.bicam?.toTitle) || project.title || project.senate?.senate_title || project.nep?.title || project.id,
    region: project.region_label || project.region || 'Unspecified',
    category: project.type,
    amount: project.house_m != null ? project.house_m * 1e6 : null,
    fund, status, points, titleEvidence,
    raw,
  }
}

export function summarize(rows) {
  const matrix = Object.fromEntries(Object.keys(classes).map((k) => [k, Object.fromEntries(Object.keys(funding).map((f) => [f, 0]))]))
  const amounts = Object.fromEntries(Object.keys(classes).map((k) => [k, 0]))
  let total = 0, positive = 0, evidence = 0, mapped = 0, missingAmount = 0, pointCount = 0
  for (const r of rows) {
    matrix[r.status][r.fund]++
    pointCount += r.points.length
    if (r.fund === 'positive') {
      positive++; total += r.amount; amounts[r.status] += r.amount
      if (r.status !== 'none') evidence++
      else missingAmount += r.amount
      if (r.points.length) mapped++
    }
  }
  return { matrix, amounts, total, positive, evidence, mapped, missingAmount, pointCount, records: rows.length }
}

// Input is one project's stageCoordinatePoints. Avoid guessing ambiguous pairs.
export function projectSegments(points) {
  const stages = new Map()
  for (const { stage, role, longitude, latitude } of points) {
    if (role !== 'start' && role !== 'end') continue
    if (!stages.has(stage)) stages.set(stage, { start: [], end: [] })
    stages.get(stage)[role].push([longitude, latitude])
  }
  const segments = []
  for (const [stage, { start, end }] of stages) {
    if (start.length !== 1 || end.length !== 1) continue
    if (start[0][0] === end[0][0] && start[0][1] === end[0][1]) continue
    segments.push({
      type: 'Feature',
      properties: { stage },
      geometry: { type: 'LineString', coordinates: [start[0], end[0]] },
    })
  }
  return segments
}
