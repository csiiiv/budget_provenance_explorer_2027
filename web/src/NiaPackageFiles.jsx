import React, { useEffect, useRef, useState } from 'react'
import { PdfPageLink, pdfSourceUrl } from './PdfPreviewModal.jsx'

const kindLabel = {
  pow_pdf: 'POW PDF',
  picture_pdf: 'Picture PDF',
  image: 'Photo',
  other: 'File',
}

function ImagePreviewModal({ src, title, onClose }) {
  const dialogRef = useRef(null)
  useEffect(() => {
    const el = dialogRef.current
    if (el && !el.open) el.showModal()
    return () => { if (el?.open) el.close() }
  }, [])
  return <dialog className="pdf-preview-dialog" ref={dialogRef} onClose={onClose}
    onCancel={onClose} aria-label={title || 'Image preview'}>
    <div className="pdf-preview-header">
      <h2 className="pdf-preview-title">{title || 'Image preview'}</h2>
      <div className="pdf-preview-toolbar">
        <a href={src} target="_blank" rel="noopener noreferrer">Open original ↗</a>
        <button type="button" onClick={onClose}>Close</button>
      </div>
    </div>
    <div className="pdf-preview-viewport" style={{ display: 'grid', placeItems: 'center', padding: 16, overflow: 'auto' }}>
      <img src={src} alt={title || ''} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
    </div>
  </dialog>
}

function ImagePreviewLink({ docKey, title, children, className = 'pdf-page-link' }) {
  const [open, setOpen] = useState(false)
  const url = pdfSourceUrl(docKey)
  if (!url) return <>{children}</>
  return <>
    <button type="button" className={className} onClick={(e) => {
      e.stopPropagation()
      setOpen(true)
    }}>{children}</button>
    {open && <ImagePreviewModal src={url} title={title || docKey} onClose={() => setOpen(false)} />}
  </>
}

function FileRow({ file }) {
  const label = <>{file.name} <small>({kindLabel[file.kind] || file.kind})</small></>
  if (!file.previewable || !file.doc_key) {
    return <li><span>{label}</span><div className="coverage-note">{file.path}</div></li>
  }
  if (file.kind === 'image') {
    return <li>
      <ImagePreviewLink docKey={file.doc_key} title={file.name}>{label} · Preview</ImagePreviewLink>
      <div className="coverage-note">{file.path}</div>
    </li>
  }
  return <li>
    <PdfPageLink docKey={file.doc_key} page={1} title={file.name}>{label} · Preview PDF</PdfPageLink>
    <div className="coverage-note">{file.path}</div>
  </li>
}

/** Expandable list of local package files with PDF/image preview. */
export default function NiaPackageFiles({ files, empty = 'No local files listed' }) {
  if (!files?.length) return <div className="coverage-note">{empty}</div>
  const pdfs = files.filter(f => f.kind === 'pow_pdf' || f.kind === 'picture_pdf')
  const images = files.filter(f => f.kind === 'image')
  const other = files.filter(f => f.kind === 'other')
  return <div className="nia-package-files">
    <p className="coverage-note">
      {files.length} local file{files.length === 1 ? '' : 's'}
      {pdfs.length ? ` · ${pdfs.length} PDF` : ''}
      {images.length ? ` · ${images.length} photo` : ''}
      {other.length ? ` · ${other.length} other` : ''}
      . Preview uses the local mirror when this server can serve it.
    </p>
    <ul className="nia-package-file-list">
      {files.map(file => <FileRow key={file.path} file={file} />)}
    </ul>
  </div>
}

export { ImagePreviewLink, ImagePreviewModal }
