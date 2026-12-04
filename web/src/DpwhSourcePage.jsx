import React from 'react'
import { PdfPageLink } from './PdfPreviewModal.jsx'
import { hostedPdfSourceUrl } from './pdfSources.mjs'

export default function DpwhSourcePage({ children, ...props }) {
  return import.meta.env.DEV || hostedPdfSourceUrl(props.docKey)
    ? <PdfPageLink {...props}>{children}</PdfPageLink>
    : <span>{children}</span>
}
