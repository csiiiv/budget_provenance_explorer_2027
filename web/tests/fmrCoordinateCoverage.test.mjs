import test from 'node:test'
import assert from 'node:assert/strict'
import { classify, coordsPoints, parseEndpoint, projectSegments, stageCoordinatePoints } from '../src/fmrCoordinateCoverage.mjs'

test('FMR formatting variations preserve values and source text', () => {
  for (const text of [
    'START: 14.25,120.50', '14. 25° ; 120.50°', 'N 14.25, E 120.50',
    'X: 14.25° Y:120.50°', 'Lat: 14.25N, Long: 120.50E',
    'STA. 0+00 Lat: 14.25, Long: 120.50', 'S1-14.25 120.50',
    '14°15’00”N, 120°30’00”E', '14 15\'0", 120 30\'0"',
  ]) {
    assert.deepEqual(parseEndpoint(text), { latitude: 14.25, longitude: 120.5 }, text)
    assert.equal(coordsPoints([text])[0].text, text)
  }
})

test('DMS preserves fractional seconds', () => {
  assert.deepEqual(parseEndpoint('13°51’06.55”N, 121°08’43.75”E'), {
    latitude: 13 + 51 / 60 + 6.55 / 3600,
    longitude: 121 + 8 / 60 + 43.75 / 3600,
  })
})

test('no swapping, truncation or numerical repairs', () => {
  for (const text of [
    '120.58051, 18.20349', '120.153581, 120.53601', '14828381, 121.033211',
    '12.528813, 123.691.92', '-14.25, 120.50', '14°60′00″N, 120°30′00″E',
  ]) assert.equal(parseEndpoint(text), null, text)
})

const start = 'START: 14.25, 120.5'
const end = 'END: 14.26, 120.6'

test('coverage never joins points across sources or counts coincident endpoints', () => {
  assert.equal(classify({ house_coords: [start], bicam: { toCoords: [end] } }).status, 'partial')
  assert.equal(classify({ house_coords: [start, start.replace('START', 'END')] }).status, 'single')
  const project = { house_m: 5, house_coords: [start, end], bicam: { amount: 5, toCoords: [start] } }
  assert.equal(classify(project).status, 'complete')
  assert.equal(classify(project, { bicamOnly: true }).status, 'single')
  assert.deepEqual(projectSegments(stageCoordinatePoints(project)).map(s => s.properties.stage), ['house'])
})

test('BICAM funding overrides earlier cuts and only TO points form its segment', () => {
  const project = { senate: { sv_m: 0 }, bicam: { amount: 12, fromCoords: [end], toCoords: [start, end] } }
  const points = stageCoordinatePoints(project)
  assert.equal(points.length, 2)
  assert.equal(projectSegments(points)[0].properties.stage, 'bicam')
})

test('Cabungaan North keeps raw OCR text and maps the full BICAM longitude', () => {
  const line = 'END: 18.1857620, 120,.552072'
  const project = { bicam: { amount: 5, toCoords: ['START: 18.185707, 120.5554072', line] } }
  const points = stageCoordinatePoints(project)
  assert.equal(points[1].text, line)
  assert.deepEqual(projectSegments(points)[0].geometry.coordinates[1], [120.552072, 18.185762])
  assert.equal(classify(project).points[1].longitude, 120.552072)
})

test('decimal commas preserve fractions without consuming coordinate separators', () => {
  for (const text of [
    '18,1857620, 120,552072', '18,.1857620,120.,552072', '18.1857620, 120, 552072',
    'S1-18.185762, 120.552072, S2-14.606488, 121.583412',
  ]) assert.deepEqual(parseEndpoint(text), { latitude: 18.185762, longitude: 120.552072 }, text)
  assert.equal(parseEndpoint(`13°51'06.55”N, 121°08'43,75"E`).longitude, 121 + 8/60 + 43.75/3600)
  for (const text of ['18.185762, 120,,552072', '18.185762, 120,55', `7 24'36.86"N, 126 2024.35"E`,
    `15°2426,21"N 120°46'10.44"E`]) assert.equal(parseEndpoint(text), null, text)
})

test('Tampac I keeps the printed offshore endpoint only at funded stages', () => {
  const lines = ['START: 15.6352648, 120.7972783', 'END: 15.6377206, 129.8030109']
  const project = {
    nep: { amount_m: 23.375, coords: lines }, house_m: 23.375, house_coords: lines,
    da5: { proposed_m: 0, to_coords: lines }, da12: { proposed_m: 0, to_coords: lines },
    senate: { sv_m: 0, senate_coords: lines }, bicam: { amount: null, toCoords: lines },
  }
  const points = stageCoordinatePoints(project)
  assert.deepEqual(points.map(p => p.stage), ['nep', 'nep', 'house', 'house'])
  assert.equal(points[3].outsideBounds, true)
  assert.deepEqual(projectSegments(points)[1].geometry.coordinates[1], [129.8030109, 15.6377206])
  assert.equal(classify(project).status, 'complete')
})
