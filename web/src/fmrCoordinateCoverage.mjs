// FMR coordinate evidence classification, mirroring the NIA model.
// Evidence classes are mutually exclusive and ranked: usable endpoint pairs
// from any stage beat raw (unparsed) coordinate text, which beats nothing.

const ENDPOINT_RE = /\b(?:START|END|Section)\b/i
const NUM_RE = /(\d{1,2}(?:\.\s?\d+)?)\s*[°]?\s*[Nn]?\s*,?\s+(\d{2,3}(?:\.\s?\d+)?)\s*[°]?\s*[Ee]?/

// Parse printed coordinate lines like "START: 18.284622, 120.625421",
// "END: 16.583428N, 120.675292E" or "Section 1: 120.605466, 18.187746"
// (lat/long can be reversed; both are normalized to lat,lng ordering).
export function parseEndpoint(text) {
  const m = NUM_RE.exec(text || '')
  if (!m) return null
  const a = parseFloat(m[1].replace(/\s/g, ''))
  const b = parseFloat(m[2].replace(/\s/g, ''))
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  // Philippines bounds: lat 4–21, lng 116–127
  const asLat = a >= 4 && a <= 21 && b >= 116 && b <= 127
  const asLngFirst = b >= 4 && b <= 21 && a >= 116 && a <= 127
  if (asLat) return { latitude: a, longitude: b }
  if (asLngFirst) return { latitude: b, longitude: a }
  return null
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
export function chainCoordinatePoints(project) {
  const sources = [
    ['NEP', project.nep?.coords],
    ['House', project.house_coords],
    ['DA Nov 5', project.da5?.to_coords],
    ['DA Nov 12', project.da12?.to_coords],
    ['Senate HB', project.senate?.hb_coords],
    ['Senate', project.senate?.senate_coords],
    ['Senate insertion', project.restated_by?.to_coords],
  ]
  const byKey = new Map()
  for (const [source, lines] of sources) {
    for (const point of coordsPoints(lines)) {
      const key = point.latitude.toFixed(6) + ',' + point.longitude.toFixed(6)
      if (!byKey.has(key)) byKey.set(key, { ...point, source })
    }
  }
  return [...byKey.values()]
}

// Per-stage endpoint map for the project map: each point keeps the stop id
// of the stage that printed it. Later stages take precedence when the same
// coordinates are re-printed.
export function stageCoordinatePoints(project) {
  const rev = project.da_revision ?? {}
  const sources = [
    ['nep', project.nep?.coords],
    ['house', project.house_coords],
    ['da5', (rev.da5 ?? project.da5)?.to_coords],
    ['da12', (rev.da12 ?? project.da12)?.to_coords],
    // A realigned chain's effective Senate location is the paired insertion's
    // (funded) coordinates — the zero-funded cut row only re-prints the
    // pre-correction endpoints, so it must not shadow the insertion's.
    ['senate', project.restated_by?.to_coords ?? project.senate?.senate_coords],
  ]
  const byKey = new Map()
  const stagePoints = []
  for (const [stage, lines] of sources) {
    for (const point of coordsPoints(lines)) {
      const key = point.role + ':' + point.latitude.toFixed(6) + ',' + point.longitude.toFixed(6)
      const entry = { ...point, stage, projectId: project.id }
      stagePoints.push(entry)
      if (!byKey.has(key)) byKey.set(key, entry)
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
    const distinct = new Set(entries.map((e) => e.latitude.toFixed(6) + ',' + e.longitude.toFixed(6)))
    if (distinct.size < 2) continue
    for (const entry of entries) entry.moved = 1
    entries.at(-1).moved = 2
  }
  return stagePoints
}

// Effective end-of-chain funding: the Senate restatement/insertion amount
// where the annex realigned a cut, otherwise the Senate amount for chains
// the annex touched, otherwise the House amount. Zero/absent funding means
// the road was cut or never funded — the project map hides these records
// since nothing was ultimately built.
export function effectiveFundingM(project) {
  if (project.restated_by) return project.restated_by.sv_m ?? 0
  if (project.senate) return project.senate.sv_m ?? 0
  return project.house_m ?? 0
}

export function isZeroFunded(project) {
  const amount = effectiveFundingM(project)
  return amount == null || amount <= 0 || Number.isNaN(amount)
}

export const classes = {
  usable: 'Usable endpoint coordinates',
  unparsed: 'Coordinate text, no usable point',
  title: 'Coordinates in descriptions only',
  none: 'No coordinate evidence detected',
}
export const funding = { positive: 'Positive House allocation', zero: 'Zero House allocation', absent: 'No House record', other: 'Other / unknown House amount' }

// Detection only: coordinate-like patterns in any stage title.
const dms = /\d{1,2}\s*[°º˚][\s\S]{0,40}?[Nn][\s\S]{0,20}?(?:[Ee]\s*)?\d{2,3}\s*[°º˚][\s\S]{0,40}?[Ee]/
const decimal = /\b(?:[4-9]|1\d|2[0-2])\.\d{3,}\s*,?\s+1(?:1[6-9]|2[0-7])\.\d{3,}/
export const hasTitleCoordinates = (text) => typeof text === 'string' && (dms.test(text) || decimal.test(text))

export function classify(project) {
  const rawLines = [
    ...(project.nep?.coords ?? []), ...(project.house_coords ?? []),
    ...(project.da5?.to_coords ?? []), ...(project.da12?.to_coords ?? []),
    ...(project.senate?.hb_coords ?? []), ...(project.senate?.senate_coords ?? []),
  ]
  const points = chainCoordinatePoints(project)
  const titleEvidence = [
    ['NEP', project.nep?.title], ['House', project.title],
    ['DA', project.da12?.title ?? project.da5?.title],
    ['Senate', project.senate?.senate_title || project.senate?.hb_title],
  ].filter(([, text]) => hasTitleCoordinates(text)).map(([source, text]) => ({ source, text }))
  const status = points.length ? 'usable' : rawLines.length ? 'unparsed' : titleEvidence.length ? 'title' : 'none'
  const amount = project.house_m
  const fund = project.house_m == null ? 'absent' : !Number.isFinite(project.house_m) ? 'other'
    : project.house_m > 0 ? 'positive' : 'zero'
  return {
    id: project.id,
    senateId: project.senate?.id,
    page: project.senate?.page,
    title: project.title || project.senate?.senate_title || project.nep?.title || project.id,
    region: project.region_label || project.region || 'Unspecified',
    category: project.type,
    amount: project.house_m != null ? project.house_m * 1e6 : null,
    fund, status, points, titleEvidence,
    raw: rawLines.map((text) => ({ id: 'printed coordinates', text })),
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
      if (r.status === 'usable') mapped++
    }
  }
  return { matrix, amounts, total, positive, evidence, mapped, missingAmount, pointCount, records: rows.length }
}
