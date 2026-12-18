import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REVIEW_FILE_NAME, emptyReview, loadReviewStore, mergeReviewStores, normalizeReview,
  parseReviewStore, powPreviewFiles, preferReview, reviewStatus, saveReviewStore,
  serializeReviewStore, summarizeReviews, upsertReview,
} from '../src/niaPowPhotoReview.mjs'

function memoryStorage() {
  const bag = new Map()
  return {
    getItem: key => bag.has(key) ? bag.get(key) : null,
    setItem: (key, value) => { bag.set(key, value) },
    _bag: bag,
  }
}

test('normalizeReview accepts only yes/no/unclear', () => {
  assert.equal(normalizeReview({ pow_has_geotagged_photos: 'yes' }).pow_has_geotagged_photos, 'yes')
  assert.equal(normalizeReview({ pow_has_geotagged_photos: 'maybe' }).pow_has_geotagged_photos, null)
  assert.equal(reviewStatus(emptyReview('sen:r1')), 'unreviewed')
})

test('upsert and serialize drop empty reviews', () => {
  let map = new Map()
  map = upsertReview(map, 'sen:r1', { pow_has_geotagged_photos: 'yes', notes: 'p.4 GPS' })
  assert.equal(map.get('sen:r1').pow_has_geotagged_photos, 'yes')
  map = upsertReview(map, 'sen:r1', { pow_has_geotagged_photos: null, notes: '' })
  assert.equal(map.has('sen:r1'), false)
  const payload = serializeReviewStore(new Map([
    ['sen:r2', normalizeReview({ workbook_id: 'sen:r2', pow_has_geotagged_photos: 'no', notes: '' })],
  ]))
  assert.equal(payload.kind, 'nia_pow_geotag_review')
  assert.equal(payload.reviews['sen:r2'].pow_has_geotagged_photos, 'no')
  assert.equal(REVIEW_FILE_NAME, 'nia-pow-geotag-reviews.json')
})

test('load/save round-trip through storage', () => {
  const storage = memoryStorage()
  const map = upsertReview(new Map(), 'sen:r9', {
    pow_has_geotagged_photos: 'unclear',
    notes: 'blurry EXIF',
  })
  saveReviewStore(map, storage)
  const loaded = loadReviewStore(storage)
  assert.equal(loaded.get('sen:r9').notes, 'blurry EXIF')
  assert.equal(loaded.get('sen:r9').pow_has_geotagged_photos, 'unclear')
})

test('parseReviewStore accepts bare reviews object', () => {
  const map = parseReviewStore({
    'sen:r3': { pow_has_geotagged_photos: 'yes', notes: 'embedded photos' },
  })
  assert.equal(map.get('sen:r3').pow_has_geotagged_photos, 'yes')
})

test('mergeReviewStores keeps the newer updated_at', () => {
  const older = new Map([['sen:r1', normalizeReview({
    workbook_id: 'sen:r1',
    pow_has_geotagged_photos: 'no',
    notes: 'old',
    updated_at: '2026-01-01T00:00:00.000Z',
  }, 'sen:r1')]])
  const newer = new Map([['sen:r1', normalizeReview({
    workbook_id: 'sen:r1',
    pow_has_geotagged_photos: 'yes',
    notes: 'new',
    updated_at: '2026-06-01T00:00:00.000Z',
  }, 'sen:r1')]])
  assert.equal(mergeReviewStores(older, newer).get('sen:r1').notes, 'new')
  assert.equal(mergeReviewStores(newer, older).get('sen:r1').notes, 'new')
  assert.equal(preferReview(
    normalizeReview({ pow_has_geotagged_photos: 'yes', updated_at: '2026-02-01T00:00:00.000Z' }),
    normalizeReview({ pow_has_geotagged_photos: 'no', updated_at: '2026-01-01T00:00:00.000Z' }),
  ).pow_has_geotagged_photos, 'yes')
})

test('summarizeReviews counts POW-only review progress', () => {
  const rows = [{ senate_id: 'a' }, { senate_id: 'b' }, { senate_id: 'c' }]
  const map = new Map([
    ['a', normalizeReview({ pow_has_geotagged_photos: 'yes', notes: 'ok' }, 'a')],
    ['b', normalizeReview({ pow_has_geotagged_photos: 'no' }, 'b')],
  ])
  const summary = summarizeReviews(rows, map)
  assert.equal(summary.scoped, 3)
  assert.equal(summary.yes, 1)
  assert.equal(summary.no, 1)
  assert.equal(summary.unreviewed, 1)
  assert.equal(summary.with_notes, 1)
})

test('powPreviewFiles prefers POW PDFs', () => {
  const row = {
    files: [
      { kind: 'picture_pdf', previewable: true, doc_key: 'pic', path: 'a', name: 'pic.pdf' },
      { kind: 'pow_pdf', previewable: true, doc_key: 'pow', path: 'b', name: 'pow.pdf' },
      { kind: 'image', previewable: true, doc_key: 'img', path: 'c', name: 'x.jpg' },
    ],
  }
  assert.deepEqual(powPreviewFiles(row).map(f => f.doc_key), ['pow'])
})
