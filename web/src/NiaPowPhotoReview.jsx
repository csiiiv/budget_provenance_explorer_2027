import React, { useEffect, useMemo, useState } from 'react'
import { PdfPageLink } from './PdfPreviewModal.jsx'
import {
  REVIEW_FILE_NAME, fetchSharedReviewStore, geotagAnswers, loadReviewStore,
  mergeReviewStores, parseReviewStore, powPreviewFiles, reviewStatus, reviewStatuses,
  saveReviewStore, serializeReviewStore, summarizeReviews, upsertReview,
} from './niaPowPhotoReview.mjs'

function downloadJson(name, payload) {
  const text = JSON.stringify(payload, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function formatSavedAt(iso) {
  if (!iso) return null
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return null
  return new Date(time).toLocaleString()
}

/** Persist manual POW-geotag reviews in localStorage and expose helpers. */
export function usePowPhotoReviews() {
  const [reviews, setReviews] = useState(() => loadReviewStore())
  const [hydrated, setHydrated] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState(() => {
    const payload = serializeReviewStore(loadReviewStore())
    return payload.exported_at
  })

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const shared = await fetchSharedReviewStore()
      if (cancelled) return
      setReviews(prev => {
        const merged = mergeReviewStores(shared, prev)
        const payload = saveReviewStore(merged)
        setLastSavedAt(payload.exported_at)
        return merged
      })
      setHydrated(true)
    })()
    return () => { cancelled = true }
  }, [])

  const persist = (next) => {
    const payload = saveReviewStore(next)
    setLastSavedAt(payload.exported_at)
    return next
  }

  const setReview = (workbookId, patch) => {
    setReviews(prev => persist(upsertReview(prev, workbookId, patch)))
  }

  const importReviews = (payload, { merge = true } = {}) => {
    const incoming = parseReviewStore(payload)
    setReviews(prev => {
      const next = merge ? mergeReviewStores(prev, incoming) : new Map(incoming)
      return persist(next)
    })
    return incoming.size
  }

  const clearReviews = () => {
    setReviews(() => persist(new Map()))
  }

  return {
    reviews,
    hydrated,
    lastSavedAt,
    savedCount: reviews.size,
    setReview,
    importReviews,
    clearReviews,
    exportPayload: () => serializeReviewStore(reviews),
  }
}

export function PowPhotoReviewControls({ workbookId, review, onChange, files = [] }) {
  const status = reviewStatus(review)
  const [notes, setNotes] = useState(review?.notes || '')

  useEffect(() => { setNotes(review?.notes || '') }, [workbookId, review?.notes])

  const commitNotes = () => {
    const trimmed = notes.trim()
    if (trimmed === (review?.notes || '').trim()) return
    onChange({ notes: trimmed })
  }

  return <div className="pow-review" onClick={e => e.stopPropagation()}>
    <label className="coverage-filter">POW has geotagged photos?
      <select value={status === 'unreviewed' ? '' : status}
        onChange={e => onChange({ pow_has_geotagged_photos: e.target.value || null })}>
        <option value="">Unreviewed</option>
        {Object.entries(geotagAnswers).map(([key, label]) =>
          <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <label className="coverage-filter">Review note
      <textarea rows={2} value={notes}
        placeholder="Page, photo count, GPS evidence…"
        onChange={e => setNotes(e.target.value)}
        onBlur={commitNotes} />
    </label>
    {files.length > 0 && <div className="pow-review-files">
      {files.slice(0, 4).map(file =>
        <PdfPageLink key={file.path} docKey={file.doc_key} page={1} title={file.name}>
          Open {file.name}
        </PdfPageLink>)}
      {files.length > 4 && <span className="coverage-note">+{files.length - 4} more POW PDF(s)</span>}
    </div>}
  </div>
}

export function ReviewImportExport({
  exportPayload, importReviews, clearReviews, savedCount, lastSavedAt, showStatus = true,
}) {
  const n = v => (v ?? 0).toLocaleString('en-PH')
  const savedLabel = formatSavedAt(lastSavedAt)
  const importRef = React.useRef(null)
  const replaceRef = React.useRef(null)

  const onImport = async (event, { merge }) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!merge && !window.confirm('Replace all local reviews with this JSON file?')) return
    try {
      const payload = JSON.parse(await file.text())
      const count = importReviews(payload, { merge })
      window.alert(merge
        ? `Merged ${count} review record(s) from ${file.name} into this browser.`
        : `Replaced local reviews with ${count} record(s) from ${file.name}.`)
    } catch (err) {
      window.alert(`Could not import reviews: ${err.message}`)
    }
  }

  return <div className="pow-review-io">
    {showStatus && <p className="coverage-note" role="status">
      {n(savedCount)} review{savedCount === 1 ? '' : 's'} saved in this browser
      {savedLabel ? ` · last saved ${savedLabel}` : ''}.
      {' '}Persists after the page closes (local storage). Export downloads
      {' '}<code>{REVIEW_FILE_NAME}</code>; you can commit that file under
      {' '}<code>web/public/data/</code> to share a seed.
    </p>}
    <div className="chips pow-review-io-actions" role="group" aria-label="POW geotag review import and export">
      <button type="button" className="chip"
        onClick={() => downloadJson(REVIEW_FILE_NAME, exportPayload())}>
        Export reviews JSON
      </button>
      <button type="button" className="chip" onClick={() => importRef.current?.click()}>
        Import / merge JSON
      </button>
      <button type="button" className="chip" onClick={() => replaceRef.current?.click()}>
        Replace from JSON
      </button>
      <button type="button" className="chip" onClick={() => {
        if (window.confirm('Clear all local POW geotag reviews in this browser?')) clearReviews()
      }}>Clear local reviews</button>
      <input ref={importRef} type="file" accept="application/json,.json" hidden
        onChange={e => onImport(e, { merge: true })} />
      <input ref={replaceRef} type="file" accept="application/json,.json" hidden
        onChange={e => onImport(e, { merge: false })} />
    </div>
  </div>
}

export function PowPhotoReviewToolbar({
  powOnlyRows, reviews, reviewFilter, setReviewFilter,
  exportPayload, importReviews, clearReviews, savedCount, lastSavedAt,
}) {
  const summary = useMemo(() => summarizeReviews(powOnlyRows, reviews), [powOnlyRows, reviews])
  const n = v => (v ?? 0).toLocaleString('en-PH')

  return <section className="panel pow-review-panel">
    <h2>Manual review · geotagged photos inside POW PDFs</h2>
    <p className="coverage-note">
      Automated “pictures” coverage only counts separate photo packages.
      Use this queue for POW-only rows where geotagged photos may already be
      embedded in the POW PDF.
    </p>
    <div className="kpirow pow-review-kpis">
      <div className="kpi"><div className="lab">POW-only rows</div><div className="val">{n(summary.scoped)}</div>
        <div className="note">Current region/category scope</div></div>
      <div className="kpi"><div className="lab">Unreviewed</div><div className="val">{n(summary.unreviewed)}</div>
        <div className="note">{n(summary.yes + summary.no + summary.unclear)} reviewed</div></div>
      <div className="kpi"><div className="lab">Yes · in POW PDF</div><div className="val">{n(summary.yes)}</div>
        <div className="note">Manual geotag confirmation</div></div>
      <div className="kpi"><div className="lab">No / unclear</div><div className="val">{n(summary.no + summary.unclear)}</div>
        <div className="note">{n(summary.no)} no · {n(summary.unclear)} unclear</div></div>
    </div>
    <div className="filters coverage-controls">
      <label className="coverage-filter">Review status
        <select value={reviewFilter} onChange={e => setReviewFilter(e.target.value)}>
          <option value="">All POW-only</option>
          {Object.entries(reviewStatuses).map(([key, label]) =>
            <option key={key} value={key}>{label} ({n(summary[key])})</option>)}
        </select>
      </label>
    </div>
    <p className="coverage-note">
      Import / export controls stay in the Coverage composition panel above
      ({n(savedCount)} review{savedCount === 1 ? '' : 's'} saved
      {lastSavedAt ? ` · last saved ${formatSavedAt(lastSavedAt)}` : ''}).
    </p>
  </section>
}

/** Compact always-on strip under the geotag review entry point. */
export function PowPhotoReviewPersistenceBar(props) {
  return <div className="pow-review-persist">
    <ReviewImportExport {...props} />
  </div>
}

export function PowPhotoReviewBadge({ review }) {
  const status = reviewStatus(review)
  if (status === 'unreviewed') {
    return <div className="coverage-note">POW geotag: unreviewed</div>
  }
  return <div className={'pow-review-badge pow-review-' + status}>
    POW geotag: {geotagAnswers[status]}
    {review?.notes ? <div className="coverage-note">{review.notes}</div> : null}
  </div>
}

export { powPreviewFiles, reviewStatus }
