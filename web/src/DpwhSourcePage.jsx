import React from 'react'
import { PdfPageLink } from './PdfPreviewModal.jsx'

export default function DpwhSourcePage({ children, ...props }) {
  return import.meta.env.DEV
    ? <PdfPageLink {...props}>{children}</PdfPageLink>
    : <span>{children}</span>
}
