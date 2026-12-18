import test from 'node:test'
import assert from 'node:assert/strict'
import {
  niaDocumentsDefaults, niaDocumentsRouteUrl, readNiaDocumentsRoute,
} from '../src/niaDocumentsRoute.mjs'

test('readNiaDocumentsRoute applies defaults and rejects unknown choices', () => {
  assert.deepEqual(readNiaDocumentsRoute(''), niaDocumentsDefaults)
  assert.equal(readNiaDocumentsRoute('?drop=initial&coverage=pow').drop, 'initial')
  assert.equal(readNiaDocumentsRoute('?coverage=pow').coverage, 'pow')
  assert.equal(readNiaDocumentsRoute('?coverage=yellow').coverage, '')
  assert.equal(readNiaDocumentsRoute('?page=0').page, '1')
  assert.equal(readNiaDocumentsRoute('?page=3').page, '3')
})

test('review=1 implies POW project review defaults', () => {
  const route = readNiaDocumentsRoute('?review=1')
  assert.equal(route.review, '1')
  assert.equal(route.view, 'projects')
  assert.equal(route.coverage, 'pow')
  assert.equal(route.reviewStatus, 'unreviewed')
  assert.equal(route.sort, 'review')
})

test('niaDocumentsRouteUrl omits defaults and preserves q/pkgQ', () => {
  const href = niaDocumentsRouteUrl(
    'http://localhost:5180/nia-documents.html?q=lasang&pkgQ=keep',
    { ...niaDocumentsDefaults, coverage: 'pow', region: 'Region 2', page: '2' },
  )
  assert.equal(href, '/nia-documents.html?q=lasang&pkgQ=keep&region=Region+2&coverage=pow&page=2')
  const clear = niaDocumentsRouteUrl(
    'http://localhost:5180/nia-documents.html?coverage=pow',
    niaDocumentsDefaults,
  )
  assert.equal(clear, '/nia-documents.html')
})

test('package view drops strength/folder when switching away', () => {
  const route = readNiaDocumentsRoute('?view=projects&strength=strong&folder=Region+2')
  assert.equal(route.strength, '')
  assert.equal(route.folder, '')
})
