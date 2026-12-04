import React, { useEffect, useRef } from 'react'
import { PageHeader } from './SiteHeader.jsx'
import DpwhSourcePage from './DpwhSourcePage.jsx'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import { classifyDocumentTypes, documentTypes, dpwhKeyDocuments } from './dpwhDocumentTypes.mjs'
import { amendmentProjectId, useAmendmentRoute } from './dpwhAmendmentRoute.js'
import './styles.css'
import './dpwhOo2Documents.css'

const complete = new Set(['downloaded', 'empty_folder'])
const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 })
const statusLabel = {
  downloaded: 'Available',
  empty_folder: 'Empty folder',
  failed: 'Drive unavailable',
  partial: 'Partial inventory',
  pending: 'Awaiting download',
  unsupported_reference: 'Unsupported reference',
  no_reference: 'No Drive reference',
}

function groupFiles(files) {
  const groups = new Map()
  for (const file of files) {
    const path = file.path.split('/').slice(2).join('/')
    const types = file.document_type_evidence?.types ?? file.document_type_ids ?? classifyDocumentTypes(path)
    for (const type of types) {
      const files = groups.get(type) ?? []
      files.push({ ...file, name: path })
      groups.set(type, files)
    }
  }
  return groups
}

function inventoryProjects(inventory) {
  const { references, supplemental_references: supplemental = [] } = inventory
  const sharedRows = new Map()
  for (const row of references) {
    if (!row.drive_id) continue
    const related = sharedRows.get(row.drive_id) ?? new Set()
    related.add(row.row)
    sharedRows.set(row.drive_id, related)
  }
  const extraByProject = new Map()
  for (const source of supplemental) {
    if (!source.primary_match) continue
    const { sheet, row } = source.primary_match
    const key = `${sheet}:${row}`
    const sources = extraByProject.get(key) ?? []
    sources.push({ ...source, groups: groupFiles(source.files) })
    extraByProject.set(key, sources)
  }

  return [...references, ...supplemental.filter(row => !row.primary_match)].map(project => {
    const isPrimary = !project.workbook || project.workbook === inventory.workbook
    const relatedRows = isPrimary && project.drive_id ? sharedRows.get(project.drive_id) : null
    const groups = groupFiles(project.files)
    const extra = isPrimary ? extraByProject.get(`${project.sheet}:${project.row}`) ?? [] : []
    const keyCount = dpwhKeyDocuments.filter(([type]) => groups.has(type)).length
    const provenance = project.dpwh_provenance
    const chainRecords = [...(provenance?.amended_project.candidates ?? []), provenance?.csv_match?.reference]
    const search = [
      project.project_title, project.cell, project.from, project.justification,
      ...extra.flatMap(source => [source.project_title, source.justification, source.remarks,
        ...source.files.map(file => file.path.split('/').at(-1))]),
      ...project.files.map(file => file.path.split('/').slice(2).join('/')),
      ...chainRecords.flatMap(record => [record?.chain_id, record?.hgab?.hgab_id, record?.nep?.id]),
      ...(provenance?.workbook_from_nep?.matches ?? []).map(record => record.id),
      ...(provenance?.nep_bridge_code_candidates ?? []).map(record => record.id),
    ]
      .filter(Boolean).join(' ').toLowerCase()
    return { ...project, workbook: project.workbook ?? inventory.workbook, groups, keyCount, search, isPrimary, extra, relatedRows }
  })
}

const shortDocumentLabels = {
  has_pow: 'POW',
  has_bp202: 'BP 202',
  has_development_council: 'Council',
  has_geotagged_photos: 'Photos',
  has_certificate_of_implementability: 'Cert.',
}

function DocumentFlags({ project, compact = false }) {
  const checked = complete.has(project.status)
  return <div className={`flagrow oo2-document-flags${compact ? ' oo2-document-flags-compact' : ''}`}
    role="group" aria-label="Key document coverage">
    {dpwhKeyDocuments.map(([type, label]) => {
      const found = project.groups.has(type)
      const status = found ? 'Found' : checked ? 'No matching file identified' : 'Unknown'
      const state = found ? 'found' : checked ? 'missing' : 'unknown'
      return <span className={`badge oo2-document-flag oo2-document-flag-${state}`} key={type} title={`${label} · ${status}`}>
        <span aria-hidden="true">{found ? '✓' : checked ? '×' : '?'} {compact ? shortDocumentLabels[type] : label}</span>
        <span className="oo2-sr-only">{label}. {status}.</span>
      </span>
    })}
  </div>
}

function FileGroups({ project, typeFilter }) {
  const groups = documentTypes.filter(([type]) => project.groups.has(type) && (!typeFilter || type === typeFilter))
  if (!groups.length) return <p className="oo2-meta">
    {project.files.length ? 'No files match the selected document type.' : 'No files inventoried for this folder.'}
  </p>

  return <div className="oo2-file-groups">
    {groups.map(([type, label]) => <section key={type}>
      <h4>{label} <span>({project.groups.get(type).length})</span></h4>
      <ul>{project.groups.get(type).map(file => <li key={file.path}>
        {file.name}{file.bytes === 0 && <small> · Empty file</small>}
        {file.document_type_evidence && <small className="oo2-file-evidence">{file.document_type_evidence.note}</small>}
      </li>)}</ul>
    </section>)}
  </div>
}

function documentSources(project) {
  const sources = [project]
  const folders = new Set([project.drive_id])
  for (const source of project.extra) {
    if (!source.drive_id || folders.has(source.drive_id)) continue
    folders.add(source.drive_id)
    sources.push(source)
  }
  return sources
}

function SupportingFiles({ project, typeFilter }) {
  return documentSources(project).map(source => (
    <section className="oo2-modal-section" key={source.drive_id ?? source.cell}>
      <h3>{source === project ? 'Workbook Drive reference' : 'Additional workbook Drive reference'}</h3>
      <p className="oo2-meta">{source.workbook} · {source.sheet} · Cell {source.cell} · {statusLabel[source.status]}</p>
      {source === project && project.relatedRows?.size > 1 &&
        <p className="oo2-meta">Folder shared by rows {[...project.relatedRows].join(', ')}</p>}
      {source.url && <p><a href={source.url} target="_blank" rel="noreferrer">Open Drive folder ↗</a></p>}
      <DocumentFlags project={source} />
      <FileGroups project={source} typeFilter={typeFilter} />
    </section>
  ))
}


const amendedMatchLabel = {
  exact_title_and_amount: 'Exact House title and amount match',
  workbook_column_a_title_and_amount: 'Exact House match using the workbook’s column A title and amount',
  ambiguous_title_and_amount: 'Multiple House rows match the title and amount',
  exact_title_only: 'Exact House title with a different amount',
  csv_title_candidate: 'House candidate from the title crosswalk',
  reviewed_title_variant: 'House candidate with a reviewed title variant',
  no_amended_house_match: 'No House match identified for the amended project',
}

function NepReference({ record }) {
  return <p>
    <strong>{record.id}</strong> · {record.title} · {pesos.format(record.amount_php)}
    {' · '}<DpwhSourcePage docKey="dpwh-nep" page={record.pdf_page} title="FY2027 NEP Volume II-B">
      NEP p. {record.pdf_page}
    </DpwhSourcePage>
  </p>
}

function HouseReference({ record }) {
  const { house, nep, hgab } = record
  return <div className="oo2-crosscheck-record">
    <p><strong>House</strong> · {house.title} · {pesos.format(house.amount_php)}
      {' · '}<DpwhSourcePage docKey="hb3-ic" page={house.pdf_page} title="HB 10858 third reading, Volume I-C">
        House p. {house.pdf_page}
      </DpwhSourcePage>
    </p>
    <p>{house.office} · <DpwhChainReference chainId={record.chain_id} />
      {record.amount_matches === false && ' · Workbook amount differs'}
    </p>
    {record.match_note && <p>{record.match_note}</p>}
    {record.senate_action && <p><strong>Senate</strong> · {record.senate_action === 'No Senate record' ? 'No record linked in Annex A-4' : record.senate_action}
      {record.senate?.pdf_page && <> · <DpwhSourcePage docKey="senate-a4" page={record.senate.pdf_page} title="Senate Annex A-4">
        Annex A-4 p. {record.senate.pdf_page}
      </DpwhSourcePage></>}
    </p>}
    {nep ? <NepReference record={nep} /> : <p>No NEP record linked on this chain.</p>}
    {hgab ? <>
      <p><strong>HGAB review</strong> · {hgab.hgab_id}
        {hgab.key_documents_found != null && ` · ${hgab.key_documents_found}/5 key document types`}
        {hgab.reviewer_page && <> · <a href={hgab.reviewer_page} target="_blank" rel="noreferrer">Open HGAB review ↗</a></>}
      </p>
      <div className="flagrow" aria-label="HGAB key document coverage">
        {dpwhKeyDocuments.map(([type, label]) => {
          const found = hgab[type]
          const status = found == null ? 'Unknown' : found ? 'Found in HGAB' : 'Not found in HGAB'
          return <span className={`badge${found ? ' ok' : ''}`} key={type} title={status}>
            <span aria-hidden="true">{found == null ? '?' : found ? '✓' : '–'}</span>
            <span className="oo2-sr-only">{status}. </span> {label}
          </span>
        })}
      </div>
    </> : <p>No HGAB review linked on this chain.</p>}
  </div>
}

function ProvenanceReferences({ provenance }) {
  if (!provenance) return <p>No provenance references in the inventory.</p>
  const { amended_project: amended, csv_match: csv, workbook_from_nep: original, nep_bridge_code_candidates: bridgeCandidates } = provenance
  return <div className="oo2-provenance">
    <section>
      <h3>Amended project</h3>
      <p>{amendedMatchLabel[amended.status]}</p>
      {amended.candidates.map(record => <HouseReference key={record.chain_id} record={record} />)}
    </section>
    {original && <section>
      <h3>NEP title match for workbook FROM</h3>
      <p>{original.title}{original.amount_php != null && ` · ${pesos.format(original.amount_php)}`}</p>
      {original.matches.length ? original.matches.map(record => <div key={record.id}>
        <NepReference record={record} />
        {record.amount_matches === false && <p>Workbook amount differs from the NEP record.</p>}
      </div>) : <p>No exact NEP title match.</p>}
    </section>}
    {bridgeCandidates?.length > 0 && <section>
      <h3>NEP candidates with the same bridge code</h3>
      {bridgeCandidates.map(record => <div key={record.id}>
        <NepReference record={record} />
        {record.amount_matches === false && <p>Workbook amount differs from the NEP record.</p>}
      </div>)}
    </section>}
    {csv?.reference && <section>
      <h3>Additional crosswalk candidate</h3>
      <p>Matched via {csv.match_via.replace('+', ' and ')} · Crosswalk score {csv.match_score}</p>
      <HouseReference record={csv.reference} />
    </section>}
  </div>
}

function WorkbookSources({ project }) {
  return [project, ...project.extra].map(source => (
    <section className="oo2-modal-section" key={`${source.workbook}:${source.sheet}:${source.row}:${source.url}`}>
      <h3>{source.workbook}</h3>
      <p className="oo2-meta">{source.sheet} · Row {source.row}{source.justification_cell && ` · Cell ${source.justification_cell}`}</p>
      {source.project_title !== project.project_title && <p>{source.project_title}</p>}
      {source.to_amount !== project.to_amount && <p>Workbook amount {pesos.format(source.to_amount)}</p>}
      <p className="oo2-justification">{source.justification?.trim() || 'No justification entered in this source row.'}</p>
      {source.supporting_docs_note && <p><strong>Workbook document note</strong> · {source.supporting_docs_note}</p>}
      {source.remarks && <p className="oo2-justification"><strong>Workbook remarks</strong> · {source.remarks}</p>}
    </section>
  ))
}

function ProjectProvenance({ project }) {
  const main = project.dpwh_provenance?.amended_project.candidates ?? []
  const additional = project.extra.filter(source => source.dpwh_provenance?.amended_project.candidates.some(
    candidate => !main.some(record => record.chain_id === candidate.chain_id),
  ))
  return <>
    <ProvenanceReferences provenance={project.dpwh_provenance} />
    {additional.map(source => <section className="oo2-modal-section" key={`${source.workbook}:${source.sheet}:${source.row}`}>
      <h3>Additional workbook provenance</h3>
      <p className="oo2-meta">{source.workbook} · {source.sheet} · Row {source.row}</p>
      <ProvenanceReferences provenance={source.dpwh_provenance} />
    </section>)}
  </>
}

const detailTitles = {
  justification: 'Workbook justification',
  documents: 'Supporting files',
  provenance: 'NEP and HGAB cross-check',
}

function ProjectModal({ selection, typeFilter, onClose }) {
  const ref = useRef(null)
  const { project, kind } = selection
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])

  return <dialog ref={ref} className="oo2-dialog" aria-labelledby="amendment-dialog-title"
    onCancel={event => {
      if (event.target !== event.currentTarget) return
      event.preventDefault()
      onClose()
    }}>
    <div className="oo2-dialog-header">
      <div>
        <h2 id="amendment-dialog-title">{detailTitles[kind]}</h2>
        <p>{project.project_title}</p>
      </div>
      <button type="button" className="oo2-action" autoFocus onClick={onClose}>Close</button>
    </div>
    <div className="oo2-dialog-content">
      {kind === 'justification' && <WorkbookSources project={project} />}
      {kind === 'documents' && <SupportingFiles project={project} typeFilter={typeFilter} />}
      {kind === 'provenance' && <ProjectProvenance project={project} />}
    </div>
  </dialog>
}

function ProjectRow({ project, onOpen }) {
  const fileCount = new Set(documentSources(project).flatMap(source => source.files.map(file => file.path))).size
  const open = kind => event => onOpen(project, kind, event.currentTarget)

  return <tr>
    <th scope="row" className="oo2-project-title">
      {project.project_title}
      <p className="oo2-meta">{project.sheet} · Row {project.row}{project.section && ` · ${project.section}`}</p>
      {project.extra.length > 0 && <p className="oo2-meta">Also listed in the deleted-in-SV workbook</p>}
    </th>
    <td className="oo2-amount">{typeof project.to_amount === 'number' ? pesos.format(project.to_amount) : '—'}</td>
    <td><button type="button" className="oo2-action" aria-haspopup="dialog" onClick={open('justification')}>
      View justification
    </button></td>
    <td>
      <button type="button" className="oo2-action" aria-haspopup="dialog" onClick={open('documents')}>
        {fileCount ? `${fileCount} ${fileCount === 1 ? 'file' : 'files'}` : 'View documents'}
      </button>
      <DocumentFlags project={project} compact />
      {project.status !== 'downloaded' &&
        <p className={`oo2-meta oo2-coverage${project.status === 'failed' ? ' review-open' : ''}`}>{statusLabel[project.status]}</p>}
    </td>
    <td><button type="button" className="oo2-action" aria-haspopup="dialog" onClick={open('provenance')}>
      View cross-check
    </button></td>
  </tr>
}

function summarizeAmendments(projects) {
  const amendments = projects.filter(project => project.sheet !== 'For assessment')
  const folders = new Map()
  const files = new Set()
  let allKeyTypes = 0
  let someMissing = 0
  let hgab = 0

  for (const project of amendments) {
    for (const source of documentSources(project)) {
      if (source.drive_id) {
        folders.set(source.drive_id, Boolean(folders.get(source.drive_id) || complete.has(source.status)))
      }
      for (const file of source.files) files.add(file.path)
    }
    if (complete.has(project.status)) {
      if (project.keyCount === dpwhKeyDocuments.length) allKeyTypes++
      else someMissing++
    }
    if ([project, ...project.extra].some(source =>
      source.dpwh_provenance?.amended_project.candidates.some(candidate => candidate.hgab)
    )) hgab++
  }

  return {
    projects: amendments.length,
    assessment: projects.length - amendments.length,
    folders: folders.size,
    completedFolders: [...folders.values()].filter(Boolean).length,
    files: files.size,
    hgab,
    allKeyTypes,
    someMissing,
    unknown: amendments.length - allKeyTypes - someMissing,
  }
}

const formatCount = new Intl.NumberFormat('en-PH')

function AmendmentSummary({ totals }) {
  const metrics = [
    ['Amendment projects', totals.projects, totals.assessment > 0 && `${formatCount.format(totals.assessment)} assessment rows listed separately`],
    ['Drive folders inventoried', totals.completedFolders, `of ${formatCount.format(totals.folders)} referenced folders`],
    ['Unique supporting files', totals.files],
    ['Projects with HGAB review', totals.hgab],
  ]
  const coverage = [
    ['All five key types', totals.allKeyTypes],
    ['Missing at least one type', totals.someMissing],
    ['Coverage unknown', totals.unknown],
  ]

  return <section className="panel oo2-summary" aria-labelledby="amendment-summary-title">
    <h2 id="amendment-summary-title">Amendment summary</h2>
    <dl className="kpirow oo2-summary-metrics">
      {metrics.map(([label, value, note]) => <div key={label} className="kpi">
        <dt className="lab">{label}</dt>
        <dd className="val">{formatCount.format(value)}</dd>
        {note && <dd className="note">{note}</dd>}
      </div>)}
    </dl>
    <dl className="oo2-summary-coverage" aria-label="Primary folder document coverage by project">
      {coverage.map(([label, count]) => <div key={label}>
        <dt>{label}</dt><dd>{formatCount.format(count)}</dd>
      </div>)}
    </dl>
  </section>
}

export default function DpwhAmendmentDocuments({ inventory, section, title }) {
  const projects = React.useMemo(() => inventoryProjects(inventory), [inventory])
  const { supplemental_summary: summary } = inventory
  const totals = React.useMemo(() => summarizeAmendments(projects), [projects])
  const { route, update, openModal, closeModal } = useAmendmentRoute()
  const { q: query, type, coverage } = route
  const scope = summary ? route.scope : 'amendments'
  const modalProject = route.modal
    ? projects.find(project => amendmentProjectId(project) === route.project)
    : null
  const dialogTrigger = useRef(null)

  useEffect(() => {
    if (modalProject || !dialogTrigger.current) return
    const trigger = dialogTrigger.current
    const frame = requestAnimationFrame(() => trigger.focus())
    return () => cancelAnimationFrame(frame)
  }, [modalProject])

  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const scoped = projects.filter(project => {
    if (scope === 'assessment') return project.sheet === 'For assessment'
    if (project.sheet === 'For assessment') return false
    if (scope === 'supplement') return !project.isPrimary || project.extra.length > 0
    return true
  })
  const visible = scoped.filter(project => {
    if (!terms.every(term => project.search.includes(term))) return false
    if (type && !project.groups.has(type)) return false
    if (coverage === 'all') return complete.has(project.status) && project.keyCount === dpwhKeyDocuments.length
    if (coverage === 'missing') return complete.has(project.status) && project.keyCount < dpwhKeyDocuments.length
    if (coverage === 'unknown') return !complete.has(project.status)
    return true
  })

  return <DpwhChainReferences>
    <PageHeader program="dpwh" section={section} title={title} sub="DPWH · FY2027" />
    <main className="oo2-viewer">
      <AmendmentSummary totals={totals} />
      <section className="panel oo2-controls" aria-label="Filter projects">
        <div className="filters">
          <input type="search" aria-label="Search projects, justifications, or filenames" placeholder="Search projects, justifications, or filenames"
            value={query} onChange={event => update({ q: event.target.value }, { replace: true })} />
          {summary && <select aria-label="Workbook scope" value={scope} onChange={event => update({ scope: event.target.value })}>
            <option value="amendments">All amendment projects</option>
            <option value="supplement">Listed in deleted-in-SV workbook</option>
            <option value="assessment">For assessment</option>
          </select>}
          <select aria-label="Document type found" value={type} onChange={event => update({ type: event.target.value })}>
            <option value="">Any document type</option>
            {documentTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <select aria-label="Key document coverage" value={coverage} onChange={event => update({ coverage: event.target.value })}>
            <option value="">Any coverage</option>
            <option value="all">All five key types found</option>
            <option value="missing">At least one key type not found</option>
            <option value="unknown">Folder coverage unknown</option>
          </select>
        </div>
        <p className="oo2-meta" role="status">{visible.length} of {scoped.length} projects</p>
        <p className="oo2-meta">Document types use filenames, folder labels, and PDF content where verified. A missing flag means no matching file was identified. Shared folders show the same files on each linked project.</p>
      </section>
      {visible.length ? (
        <div className="oo2-table-scroll" role="region" aria-label="Amendment projects" tabIndex={0}>
          <table className="oo2-table">
            <thead><tr>
              <th scope="col">Project</th>
              <th scope="col">Amount</th>
              <th scope="col">Justification</th>
              <th scope="col">Supporting files</th>
              <th scope="col">Provenance</th>
            </tr></thead>
            <tbody>{visible.map(project => <ProjectRow key={`${project.workbook}:${project.sheet}:${project.row}:${project.drive_id}`}
              project={project} onOpen={(project, kind, trigger) => {
                dialogTrigger.current = trigger
                openModal(project, kind)
              }} />)}</tbody>
          </table>
        </div>
      ) : <p className="panel">No projects match the current filters.</p>}
      {modalProject && <ProjectModal key={`${route.project}:${route.modal}`}
        selection={{ project: modalProject, kind: route.modal }} typeFilter={type} onClose={closeModal} />}
    </main>
  </DpwhChainReferences>
}
