import { test } from 'node:test'
import assert from 'node:assert/strict'
import { titleCoreTokens, verbOnlyTitleChange, workTypeOf, verbChangeLabel } from '../src/titleVerbs.mjs'

test('titleCoreTokens strips verbs and filler', () => {
  assert.deepEqual(
    titleCoreTokens('Construction of Brgy. Gueteb FMR, Urbiztondo, Pangasinan'),
    ['gueteb', 'urbiztondo', 'pangasinan'])
  assert.deepEqual(
    titleCoreTokens('Concreting of Brgy. Gueteb FMR, Urbiztondo, Pangasinan'),
    ['gueteb', 'urbiztondo', 'pangasinan'])
})

test('verbOnlyTitleChange detects modifier-only swaps', () => {
  assert.equal(verbOnlyTitleChange(
    'Construction of Brgy. Taal FMR, Brgy. Taal, Quiapo',
    'UPGRADING OF BRGY. TAAL FMR, BRGY. TAAL, QUIAPO'), true)
  assert.equal(verbOnlyTitleChange(
    'Concreting of Sitio Paraiso, Brgy. Culat FMR, Casiguran, Aurora',
    'Construction of Sitio Paraiso Brgy. Culat FMR, Casiguran, Aurora'), true)
  // A dropped trailing locality word is a substantive change, not a verb swap.
  assert.equal(verbOnlyTitleChange(
    'Concreting of Sitio Paraiso, Brgy. Culat FMR, Casiguran, Aurora',
    'Construction of Sitio Paraiso Brgy. Culat FMR, Casiguran'), false)
  assert.equal(verbOnlyTitleChange(
    'Concreting of Brgy. Veterans Village FMR, Ipil',
    'Construction of Brgy. Timalang FMR, Ipil'), false)
  assert.equal(verbOnlyTitleChange(null, 'Concreting of Brgy. X FMR'), false)
})

test('workTypeOf and verbChangeLabel', () => {
  assert.equal(workTypeOf('Concreting of Brgy. X FMR'), 'concreting')
  assert.equal(workTypeOf('CONSTRUCTION OF BRGY. X FMR'), 'construction')
  assert.equal(workTypeOf('Brgy. X FMR'), null)
  assert.equal(verbChangeLabel('Concreting of Brgy. X FMR', 'Construction of Brgy. X FMR'), 'concreting → construction')
})

test('different token counts are not verb-only changes', () => {
  assert.equal(verbOnlyTitleChange(
    'Construction of Brgy. A FMR, B',
    'Construction of Brgy. A to Brgy. C FMR, B'), false)
})
