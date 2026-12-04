import React, { useState } from 'react'
import { PageHeader } from './SiteHeader.jsx'
import DpwhSourcePage from './DpwhSourcePage.jsx'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import { classifyDocumentTypes, documentTypes, dpwhKeyDocuments } from './dpwhDocumentTypes.mjs'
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

function DocumentFlags({ project }) {
  return <div className="flagrow" aria-label="Key document coverage">
    {dpwhKeyDocuments.map(([type, label]) => {
      const found = project.groups.has(type)
      const checked = complete.has(project.status)
      const status = found ? 'Found' : checked ? 'No matching file identified' : 'Unknown'
      return <span className={`badge${found ? ' ok' : ''}`} key={type} title={status}>
        <span aria-hidden="true">{found ? '✓' : checked ? '–' : '?'}</span>
        <span className="oo2-sr-only">{status}. </span> {label}
      </span>
    })}
  </div>
}

function FileGroups({ project, typeFilter }) {
  const groups = documentTypes.filter(([type]) => project.groups.has(type) && (!typeFilter || type === typeFilter))
  if (!groups.length) return null
  const count = new Set(groups.flatMap(([type]) => project.groups.get(type).map(file => file.path))).size
  return <details className="oo2-files" key={typeFilter}>
    <summary>{count} {count === 1 ? 'file' : 'files'}</summary>
    {groups.map(([type, label]) => <section key={type}>
      <h3>{label} <span>({project.groups.get(type).length})</span></h3>
      <ul>{project.groups.get(type).map(file => <li key={file.path}>
        {file.name}{file.bytes === 0 && <small> · Empty file</small>}
        {file.document_type_evidence && <small className="oo2-file-evidence">{file.document_type_evidence.note}</small>}
      </li>)}</ul>
    </section>)}
  </details>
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
  if (!provenance) return null
  const { amended_project: amended, csv_match: csv, workbook_from_nep: original, nep_bridge_code_candidates: bridgeCandidates } = provenance
  return <details className="oo2-files oo2-crosscheck">
    <summary>NEP and HGAB cross-check</summary>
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
  </details>
}

function WorkbookSources({ project }) {
  const sources = [project, ...project.extra]
  return <details className="oo2-files oo2-crosscheck">
    <summary>Workbook justification{sources.length > 1 && ` · ${sources.length} source rows`}</summary>
    {sources.map(source => <section key={`${source.workbook}:${source.sheet}:${source.row}:${source.url}`}>
      <h3>{source.workbook}</h3>
      <p>{source.sheet} · Row {source.row}{source.justification_cell && ` · Cell ${source.justification_cell}`}</p>
      {source.project_title !== project.project_title && <p>{source.project_title}</p>}
      {source.to_amount !== project.to_amount && <p>Workbook amount {pesos.format(source.to_amount)}</p>}
      <p className="oo2-justification">{source.justification?.trim() || 'No justification entered in this source row.'}</p>
      {source.supporting_docs_note && <p><strong>Workbook document note</strong> · {source.supporting_docs_note}</p>}
      {source.remarks && <p className="oo2-justification"><strong>Workbook remarks</strong> · {source.remarks}</p>}
      {source !== project && source.drive_id && source.drive_id !== project.drive_id && <>
        <p><a href={source.url} target="_blank" rel="noreferrer">Open this source’s Drive folder ↗</a>
          {' · '}{statusLabel[source.status]}</p>
        <FileGroups project={source} />
      </>}
      {source !== project && source.dpwh_provenance?.amended_project.candidates.some(candidate =>
        !project.dpwh_provenance?.amended_project.candidates.some(main => main.chain_id === candidate.chain_id)
      ) && <ProvenanceReferences provenance={source.dpwh_provenance} />}
    </section>)}
  </details>
}

function ProjectCard({ project, typeFilter }) {
  const related = project.relatedRows
  const coverage = complete.has(project.status)
    ? `${project.keyCount}/${dpwhKeyDocuments.length} key types`
    : statusLabel[project.status]

  return <article className="panel oo2-project">
    <div className="oo2-project-top">
      <div>
        <p className="oo2-meta">{project.sheet} · Row {project.row}{project.section && ` · ${project.section}`}</p>
        <h2>{project.project_title}</h2>
      </div>
      <div className="oo2-amount">
        {typeof project.to_amount === 'number' && <strong>{pesos.format(project.to_amount)}</strong>}
        <span className={project.status === 'failed' ? 'review-open' : ''}>{coverage}</span>
      </div>
    </div>
    {project.extra.length > 0 && <p className="oo2-meta">Also listed in the deleted-in-SV workbook</p>}
    <DocumentFlags project={project} />
    <div className="oo2-links">
      {project.url && <a href={project.url} target="_blank" rel="noreferrer">Open Drive folder ↗</a>}
      {related?.size > 1 && <span>Folder shared by rows {[...related].join(', ')} · Cell {project.cell}</span>}
    </div>
    <WorkbookSources project={project} />
    <FileGroups project={project} typeFilter={typeFilter} />
    <ProvenanceReferences provenance={project.dpwh_provenance} />
  </article>
}

export default function DpwhAmendmentDocuments({ inventory, section, title }) {
  const projects = React.useMemo(() => inventoryProjects(inventory), [inventory])
  const { supplemental_summary: summary } = inventory
  const uniqueFolders = summary?.unique_drive_resources_across_workbooks ?? inventory.unique_drive_resources
  const uniqueFiles = React.useMemo(() => new Set([
    ...inventory.references, ...(inventory.supplemental_references ?? []),
  ].flatMap(row => row.files.map(file => file.path))).size, [inventory])
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [coverage, setCoverage] = useState('')
  const [scope, setScope] = useState('amendments')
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
    <PageHeader program="dpwh" section={section} title={title}
      sub="DPWH · FY2027"
      badges={[`${projects.filter(project => project.sheet !== "For assessment").length} amendment projects`, `${uniqueFolders} Drive folders`, `${uniqueFiles} inventoried files`]} />
    <main className="oo2-viewer">
      <section className="panel oo2-controls" aria-label="Filter projects">
        <div className="filters">
          <input type="search" aria-label="Search projects, justifications, or filenames" placeholder="Search projects, justifications, or filenames"
            value={query} onChange={event => setQuery(event.target.value)} />
          {summary && <select aria-label="Workbook scope" value={scope} onChange={event => setScope(event.target.value)}>
            <option value="amendments">All amendment projects</option>
            <option value="supplement">Listed in deleted-in-SV workbook</option>
            <option value="assessment">For assessment</option>
          </select>}
          <select aria-label="Document type found" value={type} onChange={event => setType(event.target.value)}>
            <option value="">Any document type</option>
            {documentTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <select aria-label="Key document coverage" value={coverage} onChange={event => setCoverage(event.target.value)}>
            <option value="">Any coverage</option>
            <option value="all">All five key types found</option>
            <option value="missing">At least one key type not found</option>
            <option value="unknown">Folder coverage unknown</option>
          </select>
        </div>
        <p className="oo2-meta" role="status">{visible.length} of {scoped.length} projects</p>
        <p className="oo2-meta">Document types use filenames, folder labels, and PDF content where verified. A missing flag means no matching file was identified. Shared folders show the same files on each linked project.</p>
      </section>
      {visible.map(project => <ProjectCard key={`${project.workbook}:${project.sheet}:${project.row}:${project.drive_id}`}
        project={project} typeFilter={type} />)}
      {!visible.length && <p className="panel">No projects match the current filters.</p>}
    </main>
  </DpwhChainReferences>
}
