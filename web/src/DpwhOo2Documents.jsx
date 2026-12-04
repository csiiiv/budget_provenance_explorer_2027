import React from 'react'
import { createRoot } from 'react-dom/client'
import inventory from '../../update_oo2_dpwh/oo2/drive_reference_inventory.json'
import DpwhAmendmentDocuments from './DpwhAmendmentDocuments.jsx'

createRoot(document.getElementById('app')).render(
  <DpwhAmendmentDocuments inventory={inventory} section="oo2-documents" title="OO2 Amendment Documents" />
)
