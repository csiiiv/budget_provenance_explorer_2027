import React, { useEffect, useRef, useState } from 'react'
import './PdfPreviewModal.css'
import { hostedPdfSourceUrl } from './pdfSources.mjs'

// Documents with an asset URL can be loaded from a static deployment.
export function pdfSourceUrl(docKey) {
  return hostedPdfSourceUrl(docKey) ?? `/pdf-source/${encodeURIComponent(docKey)}`
}

let pdfjsPromise = null
async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]).then(([pdfjs, { default: workerSrc }]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
      return pdfjs
    })
  }
  return pdfjsPromise
}

export default function PdfPreviewModal({ src, title = 'PDF Preview', initialPage = 1, onClose }) {
  const dialogRef = useRef(null)
  const canvasRef = useRef(null)
  const viewportRef = useRef(null)
  const docRef = useRef(null)
  const renderTaskRef = useRef(null)

  const [numPages, setNumPages] = useState(0)
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const [pageInput, setPageInput] = useState(String(Math.max(1, Number(initialPage) || 1)))
  const [zoom, setZoom] = useState(1.0)
  const [fitWidth, setFitWidth] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const el = dialogRef.current
    if (el && !el.open) el.showModal()
    return () => {
      if (el?.open) el.close()
    }
  }, [])

  // Load PDF document using HTTP Range requests only (disableAutoFetch + disableStream)
  // so the browser only downloads the xref and the byte ranges for the active page.
  useEffect(() => {
    let cancelled = false
    let loadingTask = null
    setLoading(true)
    setError('')
    setNumPages(0)

    loadPdfJs()
      .then((pdfjs) => {
        if (cancelled) return null
        loadingTask = pdfjs.getDocument({
          url: src,
          disableAutoFetch: true,
          disableStream: true,
          rangeChunkSize: 65536,
        })
        return loadingTask.promise
      })
      .then((pdf) => {
        if (!pdf || cancelled) return
        docRef.current = pdf
        setNumPages(pdf.numPages)
        const clamped = Math.min(Math.max(1, Number(initialPage) || 1), pdf.numPages)
        setPage(clamped)
        setPageInput(String(clamped))
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err?.message || 'Unable to load PDF')
        setLoading(false)
      })

    return () => {
      cancelled = true
      renderTaskRef.current?.cancel()
      loadingTask?.destroy?.()
      docRef.current?.destroy?.()
      docRef.current = null
    }
  }, [src, initialPage])

  // Render only the currently selected page onto the canvas.
  useEffect(() => {
    const pdf = docRef.current
    const canvas = canvasRef.current
    if (!pdf || !canvas || !numPages) return

    let cancelled = false
    setLoading(true)

    pdf.getPage(page).then((pdfPage) => {
      if (cancelled) return
      const baseViewport = pdfPage.getViewport({ scale: 1 })
      let scale = zoom
      if (fitWidth && viewportRef.current) {
        const available = Math.max(320, viewportRef.current.clientWidth - 40)
        scale = available / baseViewport.width
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const viewport = pdfPage.getViewport({ scale })
      canvas.width = Math.floor(viewport.width * dpr)
      canvas.height = Math.floor(viewport.height * dpr)
      canvas.style.width = `${Math.floor(viewport.width)}px`
      canvas.style.height = `${Math.floor(viewport.height)}px`

      const ctx = canvas.getContext('2d')
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      renderTaskRef.current?.cancel()
      const task = pdfPage.render({ canvasContext: ctx, viewport })
      renderTaskRef.current = task
      return task.promise
    }).then(() => {
      if (!cancelled) setLoading(false)
    }).catch((err) => {
      if (cancelled || err?.name === 'RenderingCancelledException') return
      setError(err?.message || 'Unable to render page')
      setLoading(false)
    })

    return () => {
      cancelled = true
      renderTaskRef.current?.cancel()
    }
  }, [page, zoom, fitWidth, numPages])

  const goToPage = (next) => {
    if (!numPages) return
    const clamped = Math.min(Math.max(1, next), numPages)
    setPage(clamped)
    setPageInput(String(clamped))
  }

  const onPageSubmit = (e) => {
    e.preventDefault()
    const parsed = parseInt(pageInput, 10)
    if (Number.isFinite(parsed)) goToPage(parsed)
    else setPageInput(String(page))
  }

  const onKeyDown = (e) => {
    if (e.target.tagName === 'INPUT') return
    if (e.key === 'ArrowLeft') { e.preventDefault(); goToPage(page - 1) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goToPage(page + 1) }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); setFitWidth(false); setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2))) }
    else if (e.key === '-') { e.preventDefault(); setFitWidth(false); setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2))) }
  }

  return (
    <dialog
      ref={dialogRef}
      className="pdf-preview-dialog"
      aria-label={title}
      onClose={onClose}
      onKeyDown={onKeyDown}
    >
      <div className="pdf-preview-header">
        <h2 className="pdf-preview-title" title={title}>{title}</h2>
        <div className="pdf-preview-toolbar">
          <div className="pdf-preview-group" role="group" aria-label="Page navigation">
            <button type="button" className="pdf-preview-btn" disabled={page <= 1 || !numPages}
              onClick={() => goToPage(page - 1)} aria-label="Previous page">‹ Prev</button>
            <form onSubmit={onPageSubmit} className="pdf-preview-group">
              <input
                type="text"
                inputMode="numeric"
                className="pdf-preview-page-input"
                aria-label="Page number"
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => setPageInput(String(page))}
              />
              <span className="pdf-preview-meta">/ {numPages || '—'}</span>
            </form>
            <button type="button" className="pdf-preview-btn" disabled={!numPages || page >= numPages}
              onClick={() => goToPage(page + 1)} aria-label="Next page">Next ›</button>
          </div>

          <div className="pdf-preview-group" role="group" aria-label="Zoom">
            <button type="button" className="pdf-preview-btn" aria-label="Zoom out"
              onClick={() => { setFitWidth(false); setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2))) }}>−</button>
            <button type="button" className="pdf-preview-btn" aria-pressed={fitWidth}
              onClick={() => setFitWidth((v) => !v)}>
              {fitWidth ? 'Fit' : `${Math.round(zoom * 100)}%`}
            </button>
            <button type="button" className="pdf-preview-btn" aria-label="Zoom in"
              onClick={() => { setFitWidth(false); setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2))) }}>+</button>
          </div>

          <a className="pdf-preview-btn" href={`${src}#page=${page}`} target="_blank" rel="noopener noreferrer">
            Open PDF ↗
          </a>
          <button type="button" className="pdf-preview-btn" onClick={onClose} aria-label="Close preview">✕</button>
        </div>
      </div>

      <div className="pdf-preview-viewport" ref={viewportRef}>
        {error ? (
          <div className="pdf-preview-status" role="alert">
            <strong>PDF preview unavailable</strong>
            <p>{error}</p>
          </div>
        ) : (
          <>
            <canvas ref={canvasRef} className="pdf-preview-canvas" style={{ opacity: loading ? 0.45 : 1 }} />
            {loading && <div className="pdf-preview-status" role="status" style={{ position: 'absolute' }}>Loading page {page}…</div>}
          </>
        )}
      </div>
    </dialog>
  )
}

// Drop-in clickable PDF reference that opens the reusable modal at the given page.
export function PdfPageLink({ docKey, src, page = 1, title, children, className = 'pdf-page-link' }) {
  const [open, setOpen] = useState(false)
  const url = src || (docKey ? pdfSourceUrl(docKey) : null)
  if (!url) return <>{children}</>

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        {children}
      </button>
      {open && (
        <PdfPreviewModal
          src={url}
          title={title || docKey || 'PDF Preview'}
          initialPage={page}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
