/** Manual review of geotagged photos embedded inside POW PDFs.
 * Inventory `has_photos` only counts separate picture packages; reviewers can
 * record when a POW PDF itself contains geotagged photos.
 *
 * Persistence layers:
 * 1. Browser localStorage (survives tab/page close; not cookies — too small)
 * 2. Optional shared JSON at REVIEW_FILE_URL (repo/public seed)
 * 3. Explicit import/export of the same JSON schema
 */

export const STORAGE_KEY = 'nia-pow-geotag-review-v1'
export const SCHEMA_VERSION = 1
export const REVIEW_FILE_NAME = 'nia-pow-geotag-reviews.json'
export const REVIEW_FILE_URL = 'data/nia-pow-geotag-reviews.json'

export const geotagAnswers = {
  yes: 'Yes · geotagged photos in POW',
  no: 'No geotagged photos found',
  unclear: 'Unclear / needs another look',
}

export const reviewStatuses = {
  unreviewed: 'Unreviewed',
  ...geotagAnswers,
}

export function emptyReview(workbookId = null) {
  return {
    workbook_id: workbookId,
    pow_has_geotagged_photos: null,
    notes: '',
    updated_at: null,
  }
}

export function normalizeReview(raw, workbookId = null) {
  const id = raw?.workbook_id || workbookId || null
  const answer = raw?.pow_has_geotagged_photos
  const valid = answer === 'yes' || answer === 'no' || answer === 'unclear'
  return {
    workbook_id: id,
    pow_has_geotagged_photos: valid ? answer : null,
    notes: typeof raw?.notes === 'string' ? raw.notes : '',
    updated_at: typeof raw?.updated_at === 'string' ? raw.updated_at : null,
  }
}

export function reviewStatus(review) {
  return review?.pow_has_geotagged_photos || 'unreviewed'
}

export function isReviewed(review) {
  return reviewStatus(review) !== 'unreviewed'
}

export function parseReviewStore(raw) {
  if (!raw || typeof raw !== 'object') return new Map()
  const entries = raw.reviews && typeof raw.reviews === 'object' ? raw.reviews : raw
  const map = new Map()
  for (const [id, value] of Object.entries(entries || {})) {
    if (!id) continue
    map.set(id, normalizeReview(value, id))
  }
  return map
}

export function serializeReviewStore(map) {
  const reviews = {}
  for (const [id, review] of map) {
    const normalized = normalizeReview(review, id)
    if (!normalized.pow_has_geotagged_photos && !normalized.notes) continue
    reviews[id] = normalized
  }
  return {
    schema_version: SCHEMA_VERSION,
    kind: 'nia_pow_geotag_review',
    exported_at: new Date().toISOString(),
    reviews,
  }
}

/** Prefer the review with the later updated_at; ties keep `preferred`. */
export function preferReview(preferred, other) {
  const a = normalizeReview(preferred)
  const b = normalizeReview(other)
  if (!b.pow_has_geotagged_photos && !b.notes) return a
  if (!a.pow_has_geotagged_photos && !a.notes) return b
  const aTime = Date.parse(a.updated_at || '') || 0
  const bTime = Date.parse(b.updated_at || '') || 0
  return bTime > aTime ? b : a
}

/** Merge review maps. Later updated_at wins; when equal, `overlay` wins. */
export function mergeReviewStores(base, overlay) {
  const next = new Map()
  for (const [id, review] of base || []) next.set(id, normalizeReview(review, id))
  for (const [id, review] of overlay || []) {
    next.set(id, preferReview(normalizeReview(review, id), next.get(id)))
  }
  return next
}

export function loadReviewStore(storage = globalThis.localStorage) {
  try {
    const text = storage?.getItem?.(STORAGE_KEY)
    if (!text) return new Map()
    return parseReviewStore(JSON.parse(text))
  } catch {
    return new Map()
  }
}

export function saveReviewStore(map, storage = globalThis.localStorage) {
  const payload = serializeReviewStore(map)
  try {
    storage?.setItem?.(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Quota or private-mode failures should not break the UI.
  }
  return payload
}

export function upsertReview(map, workbookId, patch) {
  const next = new Map(map)
  const current = normalizeReview(next.get(workbookId), workbookId)
  const merged = normalizeReview({
    ...current,
    ...patch,
    workbook_id: workbookId,
    updated_at: new Date().toISOString(),
  }, workbookId)
  if (!merged.pow_has_geotagged_photos && !merged.notes) next.delete(workbookId)
  else next.set(workbookId, merged)
  return next
}

export async function fetchSharedReviewStore(url = REVIEW_FILE_URL, fetchImpl = globalThis.fetch) {
  if (!fetchImpl) return new Map()
  try {
    const response = await fetchImpl(new URL(url, globalThis.location?.href || 'http://localhost/'))
    if (!response.ok) return new Map()
    return parseReviewStore(await response.json())
  } catch {
    return new Map()
  }
}

export function summarizeReviews(rows, map) {
  const totals = {
    scoped: rows.length,
    unreviewed: 0,
    yes: 0,
    no: 0,
    unclear: 0,
    with_notes: 0,
  }
  for (const row of rows) {
    const review = map.get(row.senate_id) || emptyReview(row.senate_id)
    const status = reviewStatus(review)
    totals[status] += 1
    if (review.notes.trim()) totals.with_notes += 1
  }
  return totals
}

/** Prefer POW PDFs for the geotag check; fall back to any previewable PDF. */
export function powPreviewFiles(row) {
  const files = row?.files || row?.packages?.flatMap(pkg => pkg.files || []) || []
  const pow = files.filter(file => file.kind === 'pow_pdf' && file.previewable && file.doc_key)
  if (pow.length) return pow
  return files.filter(file => (file.kind === 'pow_pdf' || file.kind === 'picture_pdf')
    && file.previewable && file.doc_key)
}
