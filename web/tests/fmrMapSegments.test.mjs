import test from 'node:test'
import assert from 'node:assert/strict'
import { projectSegments } from '../src/fmrCoordinateCoverage.mjs'

const start = { stage: 'house', role: 'start', longitude: 121, latitude: 14 }
const end = { ...start, role: 'end', latitude: 14.01 }

test('segments use start-to-end GeoJSON order within a stage', () => {
  const segments = projectSegments([end, { ...start, stage: 'nep' }, start])
  assert.equal(segments.length, 1)
  assert.equal(segments[0].properties.stage, 'house')
  assert.deepEqual(segments[0].geometry, {
    type: 'LineString', coordinates: [[121, 14], [121, 14.01]],
  })
})

test('unpaired, coincident and ambiguous endpoints stay as dots', () => {
  assert.deepEqual(projectSegments([start, { ...end, stage: 'senate' }]), [])
  assert.deepEqual(projectSegments([start, { ...start, role: 'end' }]), [])
  assert.deepEqual(projectSegments([start, end, { ...end, latitude: 14.02 }]), [])
})
