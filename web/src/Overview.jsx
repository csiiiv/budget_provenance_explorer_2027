import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SiteNav } from './SiteHeader.jsx'
import { hostedPdfSourceUrl } from './pdfSources.mjs'
import data from './budgetOverviewData.json'
import './styles.css'
import './niaSection.css'
import './overview.css'

const programs = {
  dpwh: { name: 'DPWH Operations', agency: 'DPWH', annex: 'A-5', nepSource: 'dpwh-nep',
    secondReadingPdf: 'senate-a5', housePdf: 'hb3-ic', explorer: './dpwh.html',
    review: 'Compare Senate committee (SCR) with Annex A-5 second reading. Both columns use the same document thresholds (yellow ≥ 4 of 5, orange 1–3, red 0; unchecked = no checked inventory). SCR uses funded committee comparison lines and HGAB either-source counts. Second reading uses funded Operations rows (Senate version > 0), merges HGAB with downloaded OO1/OO2 folders, and excludes cut/zeroed rows. FAP/control lines without HGAB review are treated as orange (Infra Redflags). Other unchecked rows break out as Senate insertions, restorations, and other.',
    evidenceLink: ['./dpwh-senate-documents.html', 'Open DPWH second-reading document coverage'],
    requirements: 'Program of works, BP 202 project profile, development council endorsement, geotagged photos, and certificate of implementability.',
    flagDefinitions: [
      ['red', '🔴', 'Red flags', 'Checked source found none of the five key document types'],
      ['orange', '🟠', 'Orange flags', 'One to three key document types found, or FAP/control lines without HGAB review'],
      ['yellow', '🟡', 'Yellow flags', 'Four or five key document types found; for further review'],
      ['green', '🟢', 'Green flags', 'Complete documents; reviewed by the relevant scientific expert'],
      ['unresolved', '⚪', 'Unchecked flags', 'No checked HGAB review and no downloaded OO1/OO2 folder (excluding FAP/control)'],
    ],
  },
  fmr: { name: 'Farm-to-market roads', agency: 'DA Farm-to-Market Roads', annex: 'A-1', nepSource: 'fmr-nep',
    secondReadingPdf: 'senate-a1', explorer: './FMR.html',
    review: 'Compare Senate committee (SCR) with Annex A-1 second reading. Both columns use the same fmr-docs rule: yellow = at least one attributed verification report; red = no candidate above the score floor; matching queue = review candidates (and second-reading join failures). SCR scores funded committee chains by committee amount. Second reading scores funded Annex A-1 rows (Senate version > 0), joins through the SCR→second-reading linker, and can promote red/unresolved rows when the post-Senate workbook support probe verifies a report.',
    evidenceLink: ['./FMR-second-reading-validation.html?funded=1', 'Open Senate-funded FMR second-reading coverage'],
    requirements: 'At least one field verification or validation report.' },
  nia: { name: 'NIA irrigation', agency: 'NIA Irrigation', annex: 'A-3', nepSource: 'nia-nep',
    secondReadingPdf: 'senate-a4', explorer: './nia.html',
    review: 'Flags cover funded Annex A-4 second-reading rows. NIA, PBC, and the Senate held a verification meeting with the agency. Required documents are a program of works and geotagged photos. Location comes from the Annex A-4 path (region / province) or printed coordinates — every funded project row currently has location, so mapped workbooks with missing POW/pictures count as orange rather than red. Yellow needs location plus both document types. Join failures land in the matching queue. A few rows are promoted when a unique weak-but-plausible package remains in the inventory.',
    evidenceLink: ['./nia-second-reading-documents.html', 'Open NIA second-reading document coverage'],
    requirements: 'Program of works and geotagged photos.',
    flagDefinitions: [
      ['red', '🔴', 'Red flags', 'No location information and supporting documents'],
      ['orange', '🟠', 'Orange flags', 'With location information but incomplete supporting documents uploaded'],
      ['yellow', '🟡', 'Yellow flags', 'With location verification and complete supporting documents, pending review by the relevant scientific expert for costing and alignment to masterplan'],
      ['green', '🟢', 'Green flags', 'Reviewed by relevant scientific expert; with location verification and complete supporting documents'],
    ],
  },
  hfep: { name: 'DOH health facilities', agency: 'DOH Health Facilities', annex: 'A-2', nepSource: 'hfep-nep',
    review: 'NEP and Senate each show their own source list. NEP + Senate List combines them by facility ID. Downloaded document packages count as orange. Restricted, missing, or broken links count as provisional red within the checked sources. Public resources awaiting download remain in the access-check queue.',
    requirements: 'Land title, certificate of implementability, and certificate of available manpower.' },
}
const stages = [
  ['nep', 'NEP comparison'],
  ['house', 'House bill'],
  ['senate', 'Senate committee'],
]
const transitions = ['NEP to House bill', 'House bill to Senate committee']
const flagDefinitions = [
  ['red', '🔴', 'Red flags', 'Without any published supporting documents'],
  ['orange', '🟠', 'Orange flags', 'With incomplete supporting documents'],
  ['yellow', '🟡', 'Yellow flags', 'With complete supporting documents; for further review'],
  ['green', '🟢', 'Green flags', 'With complete documents; reviewed by the relevant scientific expert'],
]
const flagLookup = Object.fromEntries(flagDefinitions.map(([key, icon, label]) => [key, { icon, label }]))
flagLookup.unresolved = { icon: '⚪', label: 'Matching queue' }
flagLookup.unlisted_controls = { icon: '📋', label: 'Unlisted House controls' }
flagLookup.combined_red = {
  icon: '🟥',
  label: 'Combined red (red + unchecked + unlisted)',
}
flagLookup.combined_red_excluding_fap = {
  icon: '🟥',
  label: 'Combined red excluding FAP (red + unchecked + other unlisted)',
}
flagLookup.document_scored = {
  icon: '📄',
  label: 'Document-scored (yellow + orange + red + green)',
}
const count = new Intl.NumberFormat('en-PH')
const billions = new Intl.NumberFormat('en-PH', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
})
const exact = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })

function Amount({ value, signed = false }) {
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : ''
  return <span className="overview-amount" title={exact.format(value)}>{sign}₱{billions.format(Math.abs(value) / 1e9)}B</span>
}

function pdfPageUrl(docKey, page) {
  const base = hostedPdfSourceUrl(docKey)
  if (!base || page == null || page === '') return null
  return `${base}#page=${page}`
}

function PdfPageRef({ docKey, page, label }) {
  const href = pdfPageUrl(docKey, page)
  if (!href) return null
  return <a href={href} target="_blank" rel="noopener noreferrer">{label || `p. ${page}`}</a>
}

/** Annex / House / project PDF references for a second-reading flag record. */
function FlagRecordPdfLinks({ program, row }) {
  const agency = programs[program]
  if (program === 'dpwh') {
    const a5 = row.a5Page
    const house = row.housePage ?? row.page
    const parts = []
    if (a5 != null) {
      parts.push(['a5', <PdfPageRef docKey={agency.secondReadingPdf} page={a5} label={`A-5 p. ${a5}`} />])
    }
    if (house != null) {
      parts.push(['house', <PdfPageRef docKey={agency.housePdf} page={house} label={`House p. ${house}`} />])
    }
    if (row.projectPage) {
      parts.push(['project', <a href={row.projectPage} target="_blank" rel="noopener noreferrer">Project page ↗</a>])
    }
    if (parts.length === 0) return null
    return <div className="overview-flag-sub overview-flag-pdfs">
      {parts.map(([key, node], index) => <React.Fragment key={key}>
        {index > 0 && ' · '}{node}
      </React.Fragment>)}
    </div>
  }
  if ((program === 'fmr' || program === 'nia') && row.page != null && agency?.secondReadingPdf) {
    const label = program === 'fmr' ? `A-1 p. ${row.page}` : `A-4 p. ${row.page}`
    return <div className="overview-flag-sub overview-flag-pdfs">
      <PdfPageRef docKey={agency.secondReadingPdf} page={row.page} label={label} />
    </div>
  }
  return null
}

function FlagRecordDetail({ program, row }) {
  if (program === 'fmr') {
    const support = row.support
    return <div className="overview-flag-detail">
      <div>{row.reasonLabel || row.reason || '—'}</div>
      {support?.verdictLabel && <div className="overview-flag-sub">
        <span className={`overview-flag-chip overview-flag-chip-${support.verdict || 'unknown'}`}>
          {support.verdictLabel}
        </span>
      </div>}
      {support?.issue && <div className="overview-flag-sub overview-flag-issue">
        {support.issue.label}
        {support.issue.description && <div>{support.issue.description}</div>}
      </div>}
      {!support?.issue && support?.verdictDetail && support.verdictDetail !== support.verdictLabel && (
        <div className="overview-flag-sub">{support.verdictDetail}</div>
      )}
      {support?.workbookUrl && <div className="overview-flag-sub">
        <a href={support.workbookUrl} target="_blank" rel="noopener noreferrer">Workbook link ↗</a>
        {support.code ? ` · ${support.code}` : ''}
        {support.excelRow != null ? ` · Excel row ${support.excelRow}` : ''}
      </div>}
      {!support?.workbookUrl && support?.excelRow != null && (
        <div className="overview-flag-sub">
          {support.code ? `${support.code} · ` : ''}Excel row {support.excelRow}
          {support.evidenceSource === 'workbook_claim' ? ' · claim text only (no hyperlink)' : ''}
        </div>
      )}
      {support?.issue?.rightReportPath && (
        <div className="overview-flag-sub">Correct drop report · {support.issue.rightReportPath}</div>
      )}
      {!support?.issue?.rightReportPath && support?.mirrorPath && (
        <div className="overview-flag-sub">Drop report · {support.mirrorPath}</div>
      )}
      {row.reportPath && row.reportPath !== support?.mirrorPath
        && row.reportPath !== support?.issue?.rightReportPath && (
        <div className="overview-flag-sub">fmr-docs match · {row.reportPath}</div>
      )}
      {!support && <div className="overview-flag-sub">No post-2R workbook support probe joined to this row.</div>}
    </div>
  }
  if (program === 'nia') {
    return <div className="overview-flag-detail">
      <div>{row.reasonLabel || row.reason || '—'}</div>
      {row.flagRule && row.flagRule !== row.reasonLabel && (
        <div className="overview-flag-sub">{row.flagRule}</div>
      )}
      <div className="overview-flag-sub">
        <span className={`overview-flag-chip overview-flag-chip-${row.hasPow && row.hasPhotos ? 'in_drop' : row.hasPow || row.hasPhotos ? 'new_file_name_variant' : 'no_supporting_file'}`}>
          {row.hasPow && row.hasPhotos ? 'POW + pictures'
            : row.hasPow ? 'POW only'
              : row.hasPhotos ? 'Pictures only'
                : 'No attributed POW/pictures'}
        </span>
        {row.matchStrength ? ` · ${row.matchStrength} match` : ''}
        {row.docCount ? ` · ${row.docCount} docs` : ''}
      </div>
      {row.supportNote && <div className="overview-flag-sub overview-flag-issue">{row.supportNote}</div>}
      {row.candidatePackage && row.reason !== 'package_support' && (
        <div className="overview-flag-sub overview-flag-issue">
          Near-miss package · {row.candidatePackage.name}
          {row.candidatePackage.score != null ? ` · score ${row.candidatePackage.score.toFixed(2)}` : ''}
          {row.candidatePackage.path ? <div>{row.candidatePackage.path}</div> : null}
        </div>
      )}
      {row.workbookId && <div className="overview-flag-sub">
        Workbook {row.workbookId}
        {row.driveUrl && <>
          {' · '}<a href={row.driveUrl} target="_blank" rel="noopener noreferrer">Drive folder ↗</a>
        </>}
      </div>}
      {(row.packagePaths || []).slice(0, 2).map(path => (
        <div className="overview-flag-sub" key={path}>Package · {path}</div>
      ))}
      {(row.fileNames || []).length > 0 && (
        <div className="overview-flag-sub">
          Files · {(row.fileNames || []).slice(0, 4).join(' · ')}
          {(row.fileNames || []).length > 4 ? ` · +${(row.fileNames || []).length - 4} more` : ''}
        </div>
      )}
      {row.reason === 'package_support' && row.packages?.[0] && (
        <div className="overview-flag-sub">
          Promoted package · {row.packages[0].name}
          {row.packages[0].score != null ? ` · score ${Number(row.packages[0].score).toFixed(2)}` : ''}
          {row.packages[0].path ? <div>{row.packages[0].path}</div> : null}
        </div>
      )}
    </div>
  }
  if (program === 'dpwh') {
    if (row.flag === 'unlisted_controls') {
      return <div className="overview-flag-detail">
        <div>{row.reasonLabel || 'House control outside A-5 OPERATIONS'}</div>
        <div className="overview-flag-sub">
          <span className="overview-flag-chip overview-flag-chip-unknown">Unlisted House control</span>
          {' · amount counts toward printed OPERATIONS SV only'}
        </div>
        {(row.program || row.pap) && (
          <div className="overview-flag-sub">{[row.program, row.pap].filter(Boolean).join(' · ')}</div>
        )}
        {row.office && <div className="overview-flag-sub">{row.office}</div>}
      </div>
    }
    const chip = row.keyCount >= 4 ? 'in_drop'
      : row.keyCount > 0 ? 'new_file_name_variant'
        : row.reason === 'unchecked' ? 'unknown' : 'no_supporting_file'
    return <div className="overview-flag-detail">
      <div>{row.reasonLabel || row.reason || '—'}</div>
      <div className="overview-flag-sub">
        <span className={`overview-flag-chip overview-flag-chip-${chip}`}>
          {row.keyCount == null ? 'Unchecked' : `${row.keyCount} of 5 key documents`}
        </span>
        {row.reviewCount != null ? ` · HGAB ${row.reviewCount}/5` : ''}
        {row.folderChecked ? ' · OO folder checked' : ''}
        {row.dispositionLabel ? ` · ${row.dispositionLabel}` : ''}
      </div>
      {(row.foundTypes || []).length > 0 && (
        <div className="overview-flag-sub">Found · {row.foundTypes.join(' · ')}</div>
      )}
      {row.ooLabel && (
        <div className="overview-flag-sub">
          OO · {row.ooLabel}
          {row.ooPage && <>
            {' · '}<a href={row.ooPage} target="_blank" rel="noopener noreferrer">Open OO viewer ↗</a>
          </>}
          {row.ooSourceCount > 1 ? ` · +${row.ooSourceCount - 1} more` : ''}
        </div>
      )}
      {row.hgabId && <div className="overview-flag-sub">HGAB {row.hgabId}</div>}
      {row.office && <div className="overview-flag-sub">{row.office}</div>}
    </div>
  }
  return <div className="overview-flag-detail">
    <div>{row.reason || '—'}</div>
    {row.hasPow != null && <div className="overview-flag-sub">
      {row.hasPow ? 'POW' : 'No POW'}
      {' · '}
      {row.hasPhotos ? 'pictures' : 'no pictures'}
    </div>}
    {row.reportPath && <div className="overview-flag-sub">{row.reportPath}</div>}
  </div>
}

function FlagRecordsModal({
  program, agency, flag, stageLabel, records, definitions, uncheckedSlice, unlistedSlice,
  excludeUncheckedSlice, excludeUnlistedFap, titleLabel, papGroup, onClose,
}) {
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  const fromDefs = (definitions || []).find(([key]) => key === flag)
  const meta = {
    icon: fromDefs?.[1] ?? flagLookup[flag]?.icon ?? '⚪',
    label: titleLabel || fromDefs?.[2] || flagLookup[flag]?.label || flag,
  }
  const scoped = useMemo(() => records.filter(row => {
    const flagKeyGroups = {
      combined_red: PAP_COMBINED_RED_KEYS,
      combined_red_excluding_fap: COMBINED_RED_EXCLUDING_FAP_KEYS,
      document_scored: DOCUMENT_SCORED_KEYS,
    }
    const flagKeys = flagKeyGroups[flag] ?? [flag]
    if (!flagKeys.includes(row.flag)) return false
    if (uncheckedSlice) return row.uncheckedSlice === uncheckedSlice
    if (unlistedSlice) return row.unlistedSlice === unlistedSlice
    if (excludeUncheckedSlice && row.uncheckedSlice === excludeUncheckedSlice) return false
    if (excludeUnlistedFap && row.unlistedSlice === 'unlisted_fap') return false
    if ((flag === 'combined_red_excluding_fap' || flag === 'document_scored') && row.unlistedSlice === 'unlisted_fap') return false
    if (papGroup) {
      const programLabel = row.program || '(unspecified program)'
      if (papGroup.mode === 'major') {
        if (programLabel !== papGroup.key) return false
      } else {
        const papLabel = granularPapLabel(row)
        if (`${programLabel}\0${papLabel}` !== papGroup.key) return false
      }
    }
    return true
  }), [records, flag, uncheckedSlice, unlistedSlice, excludeUncheckedSlice, excludeUnlistedFap, papGroup])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return scoped
    return scoped.filter(row => {
      const support = row.support
      return [
        row.title, row.senateTitle, row.region, row.province, row.category, row.office,
        row.program, row.pap, row.reason, row.reasonLabel, row.id, row.hgabId,
        row.workbookId, row.matchStrength, row.supportNote, row.dispositionLabel,
        row.uncheckedSlice, row.kind, row.disposition,
        ...(row.fileNames || []), ...(row.packagePaths || []), ...(row.foundTypes || []),
        row.candidatePackage?.name, row.candidatePackage?.path,
        row.packages?.[0]?.name, row.packages?.[0]?.path,
        support?.verdict, support?.verdictLabel, support?.verdictDetail,
        support?.issue?.label, support?.issue?.description, support?.mirrorPath,
        support?.code, row.reportPath,
      ].filter(Boolean).some(value => String(value).toLowerCase().includes(needle))
    })
  }, [scoped, query])
  const totalAmount = filtered.reduce((sum, row) => sum + (row.amount || 0), 0)

  useEffect(() => {
    const el = dialog.current
    if (!el) return undefined
    if (!el.open) el.showModal()
    const onCancel = (event) => {
      event.preventDefault()
      onClose()
    }
    el.addEventListener('cancel', onCancel)
    return () => {
      el.removeEventListener('cancel', onCancel)
      if (el.open) el.close()
    }
  }, [onClose])

  return <dialog
    ref={dialog}
    className="overview-flag-dialog"
    aria-labelledby="overview-flag-dialog-title"
    onClick={(event) => { if (event.target === dialog.current) onClose() }}
  >
    <div className="overview-flag-dialog-inner">
      <div className="overview-flag-dialog-head">
        <div>
          <h3 id="overview-flag-dialog-title">
            <span aria-hidden="true">{meta.icon} </span>
            {agency} · {meta.label}
          </h3>
          <p className="overview-note">
            {stageLabel} · {count.format(filtered.length)} of {count.format(scoped.length)} shown
            {' · '}<Amount value={totalAmount} />
          </p>
        </div>
        <form method="dialog"><button type="submit" className="overview-flag-close" autoFocus onClick={onClose}>Close</button></form>
      </div>
      <label className="overview-flag-search">Search records
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Title, region, reason…" aria-label={`Search ${meta.label} records`} />
      </label>
      <div className="overview-table overview-flag-records" role="region" aria-label={`${meta.label} records`} tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">Region</th>
            <th scope="col">Project</th>
            <th scope="col">Amount</th>
            <th scope="col">Detail</th>
          </tr></thead>
          <tbody>
            {filtered.length === 0
              ? <tr><td colSpan={4}>No matching records.</td></tr>
              : filtered.map(row => <tr key={row.id}>
                <td>{row.region || '—'}{row.province && row.province !== row.region ? <div className="overview-flag-sub">{row.province}</div> : null}</td>
                <td>
                  <div>{row.title || '—'}</div>
                  <div className="overview-flag-sub">
                    {row.id}
                    {program === 'fmr' && row.projectId ? ` · chain ${row.projectId}` : ''}
                  </div>
                  <FlagRecordPdfLinks program={program} row={row} />
                </td>
                <td><Amount value={row.amount || 0} /></td>
                <td><FlagRecordDetail program={program} row={row} /></td>
              </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  </dialog>
}

function FlagAmountCount({ amount, n, showAmount }) {
  if (!showAmount) {
    return <span aria-label={`${count.format(n)} records`}>{count.format(n)}</span>
  }
  return <span className="overview-flag-amount-count">
    <Amount value={amount} />
    <span className="overview-flag-count"> ({count.format(n)})</span>
  </span>
}

const PAP_FLAG_COLUMNS = [
  ['unresolved', '⚪', 'Unchecked'],
  ['unlisted_controls', '📋', 'Unlisted'],
  ['red', '🔴', 'Red'],
  ['orange', '🟠', 'Orange'],
  ['yellow', '🟡', 'Yellow'],
  ['green', '🟢', 'Green'],
]

/** Printed SGAB / control-sheet order for Major PAP rows. */
const MAJOR_PAP_ORDER = [
  'Asset Preservation Program',
  'Network Development Program',
  'Bridge Program',
  'Flood Management Program',
  'CONVERGENCE AND SPECIAL SUPPORT PROGRAM',
  'Local Program',
]

const MAJOR_PAP_LABELS = {
  'Asset Preservation Program': 'DPWH Asset Preservation Program',
  'Network Development Program': 'DPWH Network Development Program',
  'Bridge Program': 'DPWH Bridge Program',
  'Flood Management Program': 'DPWH Flood Management Program',
  'CONVERGENCE AND SPECIAL SUPPORT PROGRAM':
    'DPWH Convergence and Special Support Program (BIP, SIPAG, other convergence roads)',
  'Local Program': 'DPWH Local Program',
}

function majorPapRank(program) {
  const idx = MAJOR_PAP_ORDER.indexOf(program)
  return idx === -1 ? MAJOR_PAP_ORDER.length : idx
}

function majorPapLabel(program) {
  return MAJOR_PAP_LABELS[program] || program
}

/** Shareable Overview PAP modal route: ?pap=major|granular&papProgram=… */
function readPapRoute() {
  const params = new URLSearchParams(window.location.search)
  const mode = params.get('pap')
  if (mode !== 'major' && mode !== 'granular') return null
  const programFilter = params.get('papProgram')
  if (programFilter && !MAJOR_PAP_ORDER.includes(programFilter)) {
    return { mode, programFilter: null }
  }
  return { mode, programFilter: programFilter || null }
}

function writePapRoute(papViewer) {
  const url = new URL(window.location.href)
  if (!papViewer) {
    url.searchParams.delete('pap')
    url.searchParams.delete('papProgram')
  } else {
    url.searchParams.set('pap', papViewer.mode)
    if (papViewer.programFilter) url.searchParams.set('papProgram', papViewer.programFilter)
    else url.searchParams.delete('papProgram')
  }
  const next = `${url.pathname}${url.search}${url.hash}`
  const curr = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (next !== curr) window.history.replaceState(window.history.state, '', next)
}

/** Red + unchecked matching queue + unlisted House controls. */
const PAP_COMBINED_RED_KEYS = ['red', 'unresolved', 'unlisted_controls']
/** Combined red without any FAP slices (unlisted FAPs count as orange). */
const COMBINED_RED_EXCLUDING_FAP_KEYS = ['red', 'unresolved', 'unlisted_controls']
/** Yellow + orange (incl. FAP orange) + red + green, for rollup totals. */
const DOCUMENT_SCORED_KEYS = ['yellow', 'orange', 'red', 'green']
const PAP_TABLE_COLUMNS = [
  ['unresolved', '⚪', 'Unchecked'],
  ['unlisted_controls', '📋', 'Unlisted'],
  ['red', '🔴', 'Red'],
  ['combined_red', '🟥', 'Combined red'],
  ['orange', '🟠', 'Orange'],
  ['yellow', '🟡', 'Yellow'],
  ['green', '🟢', 'Green'],
]
/** Chart subtab: review-priority amounts only (combined red is a view column). */
const PAP_CHART_COLUMNS = [
  ['combined_red', 'Combined red', 'pap-flag-combined-red'],
  ['orange', 'Orange', 'pap-flag-orange'],
  ['yellow', 'Yellow', 'pap-flag-yellow'],
]

function emptyPapFlagBucket() {
  return Object.fromEntries([
    ...PAP_FLAG_COLUMNS.map(([key]) => [key, { count: 0, amount: 0 }]),
    ['combined_red', { count: 0, amount: 0 }],
    // Hidden bucket: unlisted FAP loan lines (orange-treated) inside Unlisted.
    ['unlisted_fap', { count: 0, amount: 0 }],
  ])
}

function sumPapFlagBuckets(flags, keys) {
  return keys.reduce((sum, key) => ({
    count: sum.count + (flags[key]?.count || 0),
    amount: sum.amount + (flags[key]?.amount || 0),
  }), { count: 0, amount: 0 })
}

function papColumnBucket(flags, key) {
  if (key === 'combined_red') {
    // Combined red = red + unchecked + unlisted, minus unlisted FAP loan
    // lines (they are orange-treated, never combined red).
    const combined = sumPapFlagBuckets(flags, PAP_COMBINED_RED_KEYS)
    return {
      count: combined.count - (flags.unlisted_fap?.count || 0),
      amount: combined.amount - (flags.unlisted_fap?.amount || 0),
    }
  }
  return flags[key] || { count: 0, amount: 0 }
}

/** FAP/control lines remapped to orange (Infra Redflags). */
function isFapOrangeRow(row) {
  return row.uncheckedSlice === 'fap_or_control'
    || (row.flag === 'orange' && row.unlistedSlice === 'unlisted_fap')
}

/** ODA / loan wording, or the lettered FAP style the House control sheet prints. */
const FAP_TITLE_HINT = /loan|ibrd|adb|jica|kedcf|aiib|world bank|gcl|assisted|oda|edcf|kexim|isdb|ofid/i
const LETTERED_FAP_TITLE = /^[a-z0-9]\.\s/i

/**
 * Keep FAP loan titles from collapsing into one PAP bar. Ordinary unlisted
 * lines (district engineering offices, region lumps) stay grouped by PAP.
 */
function shouldDisaggregatePap(row) {
  if (isFapOrangeRow(row)) return true
  if (row.flag !== 'unlisted_controls') return false
  const title = (row.title || '').trim()
  if (!title) return false
  return FAP_TITLE_HINT.test(title) || LETTERED_FAP_TITLE.test(title)
}

function granularPapLabel(row) {
  const pap = row.pap || '(unspecified PAP)'
  if (!shouldDisaggregatePap(row)) return pap
  const title = (row.title || '').trim()
  return title || pap
}

/**
 * Aggregate funded flag rows plus unlisted House controls.
 * mode=granular → program + PAP (FAP/control lines use project title);
 * mode=major → program only (e.g. Convergence).
 * Foot tallies to printed OPERATIONS SV once unlisted controls are included.
 * Unlisted FAP loan lines sit in the Unlisted column (matching the main
 * rollup's Unlisted House controls 3.068B / 275) but are excluded from
 * Combined Red: they are orange-treated FAPs (Infra Redflags).
 */
function papFlagRows(records, mode = 'granular') {
  const byKey = new Map()
  for (const row of records) {
    if (!PAP_FLAG_COLUMNS.some(([key]) => key === row.flag)) continue
    if (isFapOrangeRow(row) && row.flag === 'orange' && row.unlistedSlice !== 'unlisted_fap') {
      // Funded FAP/control rows already count under orange in flags.orange.
      // Keep them in orange — they are funded OPERATIONS rows.
    }
    const program = row.program || '(unspecified program)'
    const pap = mode === 'granular' ? granularPapLabel(row) : (row.pap || '(unspecified PAP)')
    const key = mode === 'major' ? program : `${program}\0${pap}`
    let entry = byKey.get(key)
    if (!entry) {
      entry = {
        key,
        mode,
        program,
        pap: mode === 'major' ? null : pap,
        label: mode === 'major' ? majorPapLabel(program) : pap,
        fap: mode === 'granular' && isFapOrangeRow(row),
        flags: emptyPapFlagBucket(),
        total: { count: 0, amount: 0 },
      }
      byKey.set(key, entry)
    }
    // Unlisted FAP loan lines: orange-treated, so show under Unlisted with
    // the combined-red bucket subtracting them later.
    const bucketKey = row.flag === 'orange' && row.unlistedSlice === 'unlisted_fap'
      ? 'unlisted_controls'
      : row.flag
    const bucket = entry.flags[bucketKey]
    bucket.count += 1
    bucket.amount += row.amount || 0
    if (row.flag === 'orange' && row.unlistedSlice === 'unlisted_fap') {
      const fapBucket = entry.flags.unlisted_fap
      fapBucket.count += 1
      fapBucket.amount += row.amount || 0
    }
    entry.total.count += 1
    entry.total.amount += row.amount || 0
  }
  for (const entry of byKey.values()) {
    entry.flags.combined_red = papColumnBucket(entry.flags, 'combined_red')
  }
  return [...byKey.values()].sort((a, b) => {
    if (mode === 'major') {
      return majorPapRank(a.program) - majorPapRank(b.program)
        || a.program.localeCompare(b.program)
    }
    return b.total.amount - a.total.amount
      || a.program.localeCompare(b.program)
      || (a.pap || '').localeCompare(b.pap || '')
  })
}

function PapFlagsChart({ rows, isMajor, groupNoun }) {
  const [display, setDisplay] = useState('absolute')
  const [showAll, setShowAll] = useState(isMajor)
  const [sort, setSort] = useState({ key: 'chart_total', dir: 'desc' })
  const chartAmounts = (row) => PAP_CHART_COLUMNS.map(([key]) => ({
    key,
    amount: papColumnBucket(row.flags, key).amount || 0,
  }))
  const rowChartTotal = (row) => chartAmounts(row).reduce((sum, part) => sum + part.amount, 0)
  const sorted = useMemo(() => {
    const chartTotal = (row) => PAP_CHART_COLUMNS.reduce(
      (sum, [key]) => sum + (papColumnBucket(row.flags, key).amount || 0), 0,
    )
    const valueOf = (row) => {
      const total = chartTotal(row)
      if (sort.key === 'chart_total') {
        // Percentage mode: every row is 100% charted, so keep allocation order.
        return total
      }
      const amount = papColumnBucket(row.flags, sort.key).amount || 0
      if (display === 'percentage') return total > 0 ? amount / total : 0
      return amount
    }
    const list = [...rows]
    const dir = sort.dir === 'asc' ? 1 : -1
    list.sort((a, b) => dir * (valueOf(a) - valueOf(b))
      || (isMajor ? majorPapRank(a.program) - majorPapRank(b.program) : 0)
      || a.label.localeCompare(b.label)
      || a.program.localeCompare(b.program))
    return list
  }, [rows, sort, display, isMajor])
  const plotted = showAll ? sorted : sorted.slice(0, 12)
  const max = Math.max(0, ...rows.map(rowChartTotal))
  const ticks = display === 'percentage'
    ? [0, 25, 50, 75, 100]
    : [0, 0.25, 0.5, 0.75, 1].map(f => f * max)
  const percent = (value, total) => (total > 0 ? (100 * value) / total : 0)
  const formatTick = (value) => (display === 'percentage'
    ? `${value}%`
    : `₱${billions.format(value / 1e9)}B`)
  const chooseSort = (key) => setSort(prev => ({
    key,
    dir: prev.key === key ? (prev.dir === 'asc' ? 'desc' : 'asc') : 'desc',
  }))
  const sortMark = (key) => (sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : '')
  const sortOptions = [
    ['chart_total', display === 'percentage' ? 'Charted total (₱)' : 'Charted total'],
    ...PAP_CHART_COLUMNS.map(([key, label]) => [
      key,
      display === 'percentage' ? `${label} %` : label,
    ]),
  ]
  const activeSortLabel = sortOptions.find(([key]) => key === sort.key)?.[1] || sort.key
  const sortMetricNote = display === 'percentage' && sort.key !== 'chart_total'
    ? 'share of combined red + orange + yellow'
    : 'allocation'

  return <section className="overview-pap-chart" aria-label={`Bar chart of combined red, orange, and yellow by ${groupNoun}`}>
    <div className="overview-pap-chart-heading">
      <p className="overview-note">
        Stacked allocation for combined red, orange, and yellow only
        (combined red = scored red + unchecked + unlisted).
      </p>
      <div className="overview-pap-chart-controls">
        <div className="overview-pap-chart-switch" role="group" aria-label="Bar scale">
          <button type="button" aria-pressed={display === 'absolute'} onClick={() => setDisplay('absolute')}>
            Absolute
          </button>
          <button type="button" aria-pressed={display === 'percentage'} onClick={() => setDisplay('percentage')}>
            Percentage
          </button>
        </div>
        <div className="overview-pap-chart-switch" role="group" aria-label="Sort bars by flag">
          {sortOptions.map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={sort.key === key}
              onClick={() => chooseSort(key)}
            >
              {label}{sortMark(key)}
            </button>
          ))}
        </div>
      </div>
    </div>
    <div className="overview-pap-chart-legend">
      {PAP_CHART_COLUMNS.map(([key, label, swatch]) => (
        <span key={key}><i className={`overview-pap-swatch ${swatch}`} aria-hidden="true" />{label}</span>
      ))}
    </div>
    {plotted.length === 0 ? <p className="overview-note">No matching {groupNoun}.</p> : <>
      <div className="overview-pap-chart-axis" aria-hidden="true">
        {ticks.map((tick, index) => <span key={index}>{formatTick(tick)}</span>)}
      </div>
      <div className="overview-pap-chart-rows">
        {plotted.map(row => {
          const parts = chartAmounts(row)
          const total = parts.reduce((sum, part) => sum + part.amount, 0)
          const description = parts.map(part => {
            const meta = PAP_CHART_COLUMNS.find(([key]) => key === part.key)
            return `${meta?.[1] || part.key}: ₱${billions.format(part.amount / 1e9)}B (${percent(part.amount, total).toFixed(1)}%)`
          }).join('; ')
          return <div className="overview-pap-chart-row" key={row.key}>
            <div className="overview-pap-chart-label">
              <span>
                {!isMajor && <small>{row.program}</small>}
                <strong>{row.label}</strong>
              </span>
              <strong className="overview-pap-chart-total" title={exact.format(total)}>
                ₱{billions.format(total / 1e9)}B
              </strong>
            </div>
            <div
              className="overview-pap-chart-track"
              role="img"
              aria-label={`${row.label}; chart total ₱${billions.format(total / 1e9)}B; ${description}`}
            >
              {parts.map(part => {
                const meta = PAP_CHART_COLUMNS.find(([key]) => key === part.key)
                const share = percent(part.amount, total)
                const width = percent(part.amount, display === 'percentage' ? total : max)
                if (part.amount <= 0 || width <= 0) return null
                return <div
                  key={part.key}
                  className={`overview-pap-chart-segment ${meta?.[2] || ''}`}
                  style={{ width: `${width}%` }}
                  title={`${meta?.[1] || part.key} · ${exact.format(part.amount)} · ${share.toFixed(1)}% of charted flags`}
                >
                  {width >= 12
                    ? <span>{display === 'percentage' ? `${share.toFixed(1)}%` : `₱${billions.format(part.amount / 1e9)}B`}</span>
                    : null}
                </div>
              })}
            </div>
          </div>
        })}
      </div>
      <p className="overview-note">
        Showing {count.format(plotted.length)} of {count.format(sorted.length)} matching {groupNoun}
        sorted by {activeSortLabel} {sortMetricNote} ({sort.dir === 'asc' ? 'ascending' : 'descending'}).
        {display === 'percentage'
          ? ' Shares are relative to each row’s combined red + orange + yellow.'
          : ' All bars use the same peso scale.'}
        {' '}Chart totals exclude green and do not restate the OPERATIONS SV control.
      </p>
      {sorted.length > 12 && <button
        type="button"
        className="overview-pap-chart-more"
        aria-expanded={showAll}
        onClick={() => setShowAll(value => !value)}
      >
        {showAll ? 'Show first 12 groups' : `Show all ${count.format(sorted.length)} groups`}
      </button>}
    </>}
  </section>
}

function PapFlagsModal({
  agency, stageLabel, records, definitions, mode = 'granular', programFilter = null,
  onClose, onViewFlag, onDrillGranular,
}) {
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  const [viewTab, setViewTab] = useState('table')
  const isMajor = mode === 'major'
  const [sort, setSort] = useState(
    isMajor ? { key: 'control', dir: 'asc' } : { key: 'total', dir: 'desc' },
  )
  const groupNoun = isMajor ? 'major PAPs' : 'granular PAPs'
  const rows = useMemo(() => {
    const scoped = programFilter
      ? records.filter(row => (row.program || '(unspecified program)') === programFilter)
      : records
    return papFlagRows(scoped, mode)
  }, [records, mode, programFilter])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return rows
    return rows.filter(row => [row.program, row.pap, row.label].filter(Boolean).some(value =>
      String(value).toLowerCase().includes(needle)))
  }, [rows, query])
  const sorted = useMemo(() => {
    const list = [...filtered]
    const dir = sort.dir === 'asc' ? 1 : -1
    list.sort((a, b) => {
      if (sort.key === 'control' || (sort.key === 'name' && isMajor)) {
        return dir * (majorPapRank(a.program) - majorPapRank(b.program)
          || a.program.localeCompare(b.program))
      }
      if (sort.key === 'name') {
        return dir * (a.label.localeCompare(b.label) || a.program.localeCompare(b.program))
      }
      const left = sort.key === 'total' ? a.total : papColumnBucket(a.flags, sort.key)
      const right = sort.key === 'total' ? b.total : papColumnBucket(b.flags, sort.key)
      return dir * ((left?.amount || 0) - (right?.amount || 0))
        || (isMajor ? majorPapRank(a.program) - majorPapRank(b.program) : 0)
        || a.label.localeCompare(b.label)
        || a.program.localeCompare(b.program)
    })
    return list
  }, [filtered, sort, isMajor])
  const totals = useMemo(() => {
    const flags = emptyPapFlagBucket()
    const total = { count: 0, amount: 0 }
    for (const row of filtered) {
      for (const [key] of PAP_FLAG_COLUMNS) {
        flags[key].count += row.flags[key].count
        flags[key].amount += row.flags[key].amount
      }
      flags.unlisted_fap.count += row.flags.unlisted_fap.count
      flags.unlisted_fap.amount += row.flags.unlisted_fap.amount
      total.count += row.total.count
      total.amount += row.total.amount
    }
    flags.combined_red = papColumnBucket(flags, 'combined_red')
    return { flags, total }
  }, [filtered])
  const chooseSort = (key) => setSort(prev => ({
    key,
    dir: prev.key === key ? (prev.dir === 'asc' ? 'desc' : 'asc') : (key === 'name' ? 'asc' : 'desc'),
  }))
  const sortMark = (key) => (sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : '')
  const defLabel = (key) => {
    if (key === 'combined_red') {
      return 'Combined red · scored red + unchecked matching queue + other unlisted controls (unlisted FAP loan lines are orange-treated, not combined red)'
    }
    const fromDefs = (definitions || []).find(([flagKey]) => flagKey === key)
    return fromDefs?.[2] || flagLookup[key]?.label || key
  }

  useEffect(() => {
    const el = dialog.current
    if (!el) return undefined
    if (!el.open) el.showModal()
    const onCancel = (event) => {
      event.preventDefault()
      onClose()
    }
    el.addEventListener('cancel', onCancel)
    return () => {
      el.removeEventListener('cancel', onCancel)
      if (el.open) el.close()
    }
  }, [onClose])

  return <dialog
    ref={dialog}
    className="overview-flag-dialog overview-pap-dialog"
    aria-labelledby="overview-pap-dialog-title"
    onClick={(event) => { if (event.target === dialog.current) onClose() }}
  >
    <div className="overview-flag-dialog-inner">
      <div className="overview-flag-dialog-head">
        <div>
          <h3 id="overview-pap-dialog-title">
            {agency} · {isMajor ? 'Flags by major PAP' : 'Flags by granular PAP'}
            {programFilter ? ` · ${programFilter}` : ''}
          </h3>
          <p className="overview-note">
            {stageLabel} · {count.format(sorted.length)} of {count.format(rows.length)} {groupNoun}
            {' · '}<Amount value={totals.total.amount} />
            {' '}({count.format(totals.total.count)} rows · flags + unlisted controls)
          </p>
        </div>
        <form method="dialog"><button type="submit" className="overview-flag-close" autoFocus onClick={onClose}>Close</button></form>
      </div>
      <label className="overview-flag-search">
        {isMajor ? 'Search major PAP' : 'Search granular PAP'}
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder={isMajor ? 'e.g. Convergence…' : 'Program or PAP…'}
          aria-label={isMajor ? 'Search major PAPs' : 'Search granular PAPs'} />
      </label>
      <div className="overview-pap-subtabs" role="tablist" aria-label={`${isMajor ? 'Major' : 'Granular'} PAP views`}>
        <button
          type="button"
          role="tab"
          id="overview-pap-tab-table"
          aria-selected={viewTab === 'table'}
          aria-controls="overview-pap-panel-table"
          className={viewTab === 'table' ? 'active' : ''}
          onClick={() => setViewTab('table')}
        >Table</button>
        <button
          type="button"
          role="tab"
          id="overview-pap-tab-chart"
          aria-selected={viewTab === 'chart'}
          aria-controls="overview-pap-panel-chart"
          className={viewTab === 'chart' ? 'active' : ''}
          onClick={() => setViewTab('chart')}
        >Bar chart</button>
      </div>
      {viewTab === 'table' ? (
        <div
          id="overview-pap-panel-table"
          role="tabpanel"
          aria-labelledby="overview-pap-tab-table"
          className="overview-table overview-flag-records overview-pap-records"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2} className="overview-pap-name-col">
                  <button type="button" className="overview-pap-sort"
                    onClick={() => chooseSort(isMajor ? 'control' : 'name')}>
                    {isMajor ? 'Major PAP' : 'Program / PAP'}
                    {sortMark(isMajor ? 'control' : 'name')}
                  </button>
                </th>
                {PAP_TABLE_COLUMNS.map(([key, icon, label]) => <th
                  key={key} scope="colgroup" colSpan={2} title={defLabel(key)}
                  className="overview-pap-flag-colhead"
                >
                  <button type="button" className="overview-pap-sort" onClick={() => chooseSort(key)}>
                    <span aria-hidden="true">{icon} </span>{label}{sortMark(key)}
                  </button>
                </th>)}
                <th scope="colgroup" colSpan={2}>
                  <button type="button" className="overview-pap-sort" onClick={() => chooseSort('total')}>
                    Total{sortMark('total')}
                  </button>
                </th>
              </tr>
              <tr>
                {PAP_TABLE_COLUMNS.map(([key]) => <th key={key} scope="col" className="overview-pap-amt-col" title="Allocation in ₱ billions">₱B</th>)}
                <th scope="col" className="overview-pap-amt-col" title="Allocation in ₱ billions">₱B</th>
                {PAP_TABLE_COLUMNS.map(([key]) => <th key={`n-${key}`} scope="col" className="overview-pap-count-col" title="Row count">n</th>)}
                <th scope="col" className="overview-pap-count-col" title="Row count">n</th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0
                ? <tr><td colSpan={PAP_TABLE_COLUMNS.length * 2 + 2}>No matching {groupNoun}.</td></tr>
                : sorted.map(row => <tr key={row.key}>
                  <th scope="row">
                  {isMajor
                    ? <div>{row.label}</div>
                    : <>
                      <div className="overview-flag-sub">{row.program}</div>
                      <div>{row.pap}</div>
                      {row.fap && <div className="overview-flag-sub">FAP loan line · orange-treated, not combined red</div>}
                    </>}
                  </th>
                  {PAP_TABLE_COLUMNS.map(([key]) => {
                    const bucket = papColumnBucket(row.flags, key)
                    return <React.Fragment key={key}>
                      <td className="overview-pap-amt-col">{billions.format((bucket.amount || 0) / 1e9)}</td>
                      <td className="overview-pap-count-col">{bucket.count > 0 ? count.format(bucket.count) : ''}</td>
                    </React.Fragment>
                  })}
                  <td className="overview-pap-amt-col">{billions.format((row.total.amount || 0) / 1e9)}</td>
                  <td className="overview-pap-count-col">{count.format(row.total.count)}</td>
                </tr>)}
            </tbody>
            <tfoot><tr>
              <th scope="row">Total{query.trim() ? ' (filtered)' : ''}</th>
              {PAP_TABLE_COLUMNS.map(([key]) => {
                const bucket = papColumnBucket(totals.flags, key)
                return <React.Fragment key={key}>
                  <td className="overview-pap-amt-col">{billions.format((bucket.amount || 0) / 1e9)}</td>
                  <td className="overview-pap-count-col">{bucket.count > 0 ? count.format(bucket.count) : ''}</td>
                </React.Fragment>
              })}
              <td className="overview-pap-amt-col">{billions.format((totals.total.amount || 0) / 1e9)}</td>
              <td className="overview-pap-count-col">{count.format(totals.total.count)}</td>
            </tr></tfoot>
          </table>
        </div>
      ) : (
        <div
          id="overview-pap-panel-chart"
          role="tabpanel"
          aria-labelledby="overview-pap-tab-chart"
          className="overview-pap-chart-panel"
          tabIndex={0}
        >
          <PapFlagsChart
            key={`${mode}:${programFilter || ''}`}
            rows={sorted}
            isMajor={isMajor}
            groupNoun={groupNoun}
          />
        </div>
      )}
      <p className="overview-note">
        {isMajor
          ? 'Grouped by Annex A-5 major program (Local Program includes National Building). Use Granular PAPs to open PAP lines under a major. '
          : programFilter
            ? `Granular PAP lines under ${programFilter}. `
            : 'Grouped by printed program and PAP line. '}
        Allocation columns are in ₱ billions; n is the row count — copy-paste friendly with no currency symbols.
        Includes document-scored colors, unchecked matching-queue rows, and unlisted House controls so the foot tallies to the printed OPERATIONS SV control.
        Unlisted FAP loan lines sit in Unlisted (matching the main table) but are orange-treated and excluded from Combined red.
      </p>
    </div>
  </dialog>
}

function FlagTable({ assessment, definitions = flagDefinitions, onViewFlag }) {
  const title = 'Supporting document flags'
  const valueSource = assessment.valueAssessment ?? assessment
  const columns = assessment.flagColumns ?? stages
  const totals = valueSource.flagTotals ?? valueSource.totals
  /** All flag buckets including unresolved, so the foot can cross-check funded totals. */
  const sumAllFlags = (source, stage, field) => Object.values(source.flags?.[stage] ?? {})
    .reduce((sum, bucket) => sum + (bucket?.[field] ?? 0), 0)
  const hasAmount = (stage) => totals[stage]?.amount !== null
  const canView = (stage, flagKey, n) => n > 0 && typeof onViewFlag === 'function'
    && stage === 'second_reading'
    && assessment.secondReading?.records?.some(row => row.flag === flagKey)
  const viewFlagPayload = (flagKey, stage, stageLabel) => flagKey === 'orange'
    // The stage-cell orange count is funded-only; unlisted FAP loan lines
    // (not funded OPERATIONS rows) are shown via the rollup slice instead.
    ? { flag: flagKey, stage, stageLabel, excludeUnlistedFap: true }
    : { flag: flagKey, stage, stageLabel }
  return <div className="overview-table overview-flags panel" role="region" aria-label={title} tabIndex={0}>
    <table>
      <caption>{title} · amount (count)</caption>
      <thead><tr>
        <th scope="col">Flag</th><th scope="col">Definition</th>
        {columns.map(([stage, label]) => <th scope="col" key={stage}>{label}</th>)}
      </tr></thead>
      <tbody>
        {definitions.map(([key, icon, label, definition]) => <tr key={key}>
          <th scope="row"><span aria-hidden="true">{icon} </span>{label}</th>
          <td>{definition}</td>
          {columns.map(([stage, stageLabel]) => {
            const counts = assessment.flags?.[stage]?.[key] ?? { amount: 0, count: 0 }
            const values = valueSource.flags?.[stage]?.[key] ?? counts
            const showAmount = hasAmount(stage)
            return <td key={stage}>
              <span className="overview-flag-cell">
                <FlagAmountCount amount={values.amount} n={counts.count} showAmount={showAmount} />
                {canView(stage, key, counts.count) && <button
                  type="button"
                  className="overview-flag-view"
                  onClick={() => onViewFlag(viewFlagPayload(key, stage, stageLabel))}
                >View</button>}
              </span>
            </td>
          })}
        </tr>)}
      </tbody>
      <tfoot><tr>
        <th scope="row">Total</th>
        <td>Funded rows (flags + matching queue)</td>
        {columns.map(([stage]) => {
          const funded = totals[stage]
          const summed = {
            amount: sumAllFlags(valueSource, stage, 'amount'),
            count: sumAllFlags(assessment, stage, 'count'),
          }
          // Prefer the explicit funded total when present; it must match the flag sum.
          const amount = funded?.amount ?? summed.amount
          const n = funded?.funded ?? summed.count
          return <td key={stage}>
            <FlagAmountCount amount={amount} n={n} showAmount={hasAmount(stage)} />
          </td>
        })}
      </tr></tfoot>
    </table>
  </div>
}

function RollupRow({ label, className, amount, n, onView, rowSpanLabel }) {
  return <tr className={className}>
    <th scope="row" rowSpan={rowSpanLabel ? 1 : undefined}>{label}</th>
    <td className="overview-pap-amt-col">{billions.format((amount || 0) / 1e9)}</td>
    <td className="overview-pap-count-col">{n > 0 ? count.format(n) : ''}</td>
    <td>{onView && n > 0
      ? <button type="button" className="overview-flag-view" onClick={onView}>View</button>
      : null}</td>
  </tr>
}

/** Amount/count total across an explicit list of {amount,count} buckets. */
function rollupTotal(buckets) {
  return buckets.reduce((sum, bucket) => ({
    amount: sum.amount + (Number(bucket?.amount) || 0),
    n: sum.n + (Number(bucket?.count) || 0),
  }), { amount: 0, n: 0 })
}

function InventoryCoverage({ program, coverage, secondReading, flags, onViewSlice, onViewPapGrouping }) {
  if (program === 'dpwh') {
    if (secondReading) {
      const c = secondReading.coverage
      const cut = c.cut_or_zero ?? secondReading.cut_or_zero ?? 0
      const slices = secondReading.uncheckedSlices ?? []
      const unlistedSlices = (secondReading.unlistedSlices ?? []).filter(slice => (slice.count ?? 0) > 0)
      const fapOrange = secondReading.fapOrange ?? {}
      const ops = secondReading.operationsControl ?? {}
      const f = flags ?? {}
      const stage = 'Senate second reading'
      const controlCount = (ops.funded_flag_count ?? c.flag_sum_count ?? c.funded ?? 0)
        + (ops.excluded_house_controls_count ?? 0)
      const scoredOrangeAmount = c.scored_orange_amount ?? Math.max(0, (f.orange?.amount ?? 0) - (fapOrange.amount ?? 0))
      const scoredOrangeCount = c.scored_orange_count ?? Math.max(0, (f.orange?.count ?? 0) - (fapOrange.count ?? 0))
      const viewFlag = (flag, titleLabel, extra = {}) => onViewSlice && (() => onViewSlice({
        flag, stageLabel: stage, titleLabel, ...extra,
      }))
      const viewSlice = (slice) => onViewSlice && (() => onViewSlice({
        flag: 'unresolved',
        uncheckedSlice: slice.key,
        stageLabel: `${stage} · matching queue`,
        titleLabel: slice.label,
      }))
      const viewFapOrange = onViewSlice && (fapOrange.count ?? 0) > 0 && (() => onViewSlice({
        flag: 'orange',
        uncheckedSlice: 'fap_or_control',
        stageLabel: `${stage} · FAP / control`,
        titleLabel: fapOrange.label || 'FAP / control lines without HGAB review',
      }))
      return <div className="overview-note">
        <div className="overview-section-heading">
          <h3>Funded population · Senate second reading</h3>
          {onViewPapGrouping && <span className="overview-pap-actions">
            <button type="button" className="overview-flag-view"
              onClick={() => onViewPapGrouping('major')}>
              Major PAPs
            </button>
            <button type="button" className="overview-flag-view"
              onClick={() => onViewPapGrouping('granular')}>
              Granular PAPs
            </button>
          </span>}
        </div>
        <p>Rollup from Annex A-5 OPERATIONS SV down through flag groups. Unchecked is not a document failure.</p>
        <div className="overview-table overview-flags panel" role="region" aria-label="Operations to flag rollup" tabIndex={0}>
          <table className="overview-rollup">
            <caption>Annex A-5 OPERATIONS → flag groups{ops.pdf_page != null ? ` · A-5 p.${ops.pdf_page}` : ''}</caption>
            <thead><tr>
              <th scope="col">Line</th>
              <th scope="col" className="overview-pap-amt-col" title="Allocation in ₱ billions">₱B</th>
              <th scope="col" className="overview-pap-count-col" title="Row count">n</th>
              <th scope="col"><span aria-hidden="true" /></th>
            </tr></thead>
            <tbody>
              <RollupRow
                label="Printed OPERATIONS SV control"
                className="overview-rollup-total"
                amount={ops.sv_php ?? c.operations_sv_php ?? 0}
                n={controlCount}
              />
              <RollupRow
                label="Funded flag total (SV > 0)"
                className="overview-rollup-l1"
                amount={c.flag_sum_amount ?? c.amount}
                n={c.flag_sum_count ?? c.funded}
              />
              <RollupRow
                label="Document-scored (checked HGAB/OO)"
                className="overview-rollup-l2"
                amount={c.checked_amount ?? 0}
                n={c.checked_count ?? 0}
              />
              <RollupRow
                label="🟡 Yellow · ≥ 4 of 5"
                className="overview-rollup-l3"
                amount={f.yellow?.amount ?? 0}
                n={f.yellow?.count ?? c.four_or_five ?? 0}
                onView={viewFlag('yellow', 'Yellow flags')}
              />
              <RollupRow
                label="🟠 Orange · 1–3 of 5"
                className="overview-rollup-l3"
                amount={scoredOrangeAmount}
                n={scoredOrangeCount}
                onView={viewFlag('orange', 'Orange flags · document-scored', {
                  excludeUncheckedSlice: 'fap_or_control',
                  excludeUnlistedFap: true,
                })}
              />
              {(fapOrange.count ?? 0) > 0 && <RollupRow
                label="🟠 FAP / control (treated as orange)"
                className="overview-rollup-l3"
                amount={fapOrange.amount ?? 0}
                n={fapOrange.count ?? 0}
                onView={viewFapOrange}
              />}
              <RollupRow
                label="🔴 Red · 0 of 5"
                className="overview-rollup-l3"
                amount={f.red?.amount ?? 0}
                n={f.red?.count ?? c.none ?? 0}
                onView={viewFlag('red', 'Red flags')}
              />
              {(f.green?.count ?? 0) > 0 && <RollupRow
                label="🟢 Green · expert reviewed"
                className="overview-rollup-l3"
                amount={f.green.amount}
                n={f.green.count}
                onView={viewFlag('green', 'Green flags')}
              />}
              {(() => {
                const scoredTotal = rollupTotal([
                  f.yellow, { amount: scoredOrangeAmount, count: scoredOrangeCount },
                  fapOrange, f.red, f.green,
                ])
                if (!scoredTotal.n) return null
                return <RollupRow
                  label="Document-scored total (yellow + orange + red + green)"
                  className="overview-rollup-subtotal"
                  amount={scoredTotal.amount}
                  n={scoredTotal.n}
                  onView={onViewSlice && (() => onViewSlice({
                    flag: 'document_scored',
                    stageLabel: stage,
                    titleLabel: 'Document-scored total (yellow + orange + red + green)',
                  }))}
                />
              })()}
              <RollupRow
                label="⚪ Unchecked (matching queue)"
                className="overview-rollup-l2"
                amount={c.unchecked_amount ?? 0}
                n={c.unchecked_count ?? c.unchecked ?? 0}
                onView={onViewSlice && (() => onViewSlice({
                  flag: 'unresolved',
                  stageLabel: `${stage} · matching queue`,
                  titleLabel: 'Unchecked total',
                }))}
              />
              {slices.filter(slice => slice.count > 0).map(slice => <RollupRow
                key={slice.key}
                label={slice.label}
                className="overview-rollup-l3"
                amount={slice.amount}
                n={slice.count}
                onView={viewSlice(slice)}
              />)}
              <RollupRow
                label="Unlisted House controls (not in flag roster)"
                className="overview-rollup-l1"
                amount={ops.excluded_house_controls_php ?? 0}
                n={ops.excluded_house_controls_count ?? 0}
                onView={onViewSlice && (ops.excluded_house_controls_count ?? 0) > 0 && (() => onViewSlice({
                  flag: 'unlisted_controls',
                  stageLabel: stage,
                  titleLabel: 'Unlisted House controls',
                }))}
              />
              {unlistedSlices.map(slice => <RollupRow
                key={slice.key}
                label={slice.key === 'unlisted_fap'
                  ? 'Unlisted FAP loan lines (treated as orange, not combined red)'
                  : slice.label}
                className="overview-rollup-l3"
                amount={slice.amount}
                n={slice.count}
                onView={onViewSlice && (slice.count ?? 0) > 0 && (() => onViewSlice({
                  flag: slice.key === 'unlisted_fap' ? 'orange' : 'unlisted_controls',
                  unlistedSlice: slice.key,
                  stageLabel: `${stage} · unlisted`,
                  titleLabel: slice.label,
                }))}
              />)}
              {(() => {
                const unlistedFap = unlistedSlices.find(slice => slice.key === 'unlisted_fap')
                const unlistedOther = unlistedSlices.find(slice => slice.key === 'unlisted_other')
                const combinedRed = rollupTotal([
                  f.red,
                  { amount: c.unchecked_amount ?? 0, count: c.unchecked_count ?? c.unchecked ?? 0 },
                  { amount: (ops.excluded_house_controls_php ?? 0) - (unlistedFap?.amount ?? 0), count: (ops.excluded_house_controls_count ?? 0) - (unlistedFap?.count ?? 0) },
                ])
                if (!combinedRed.n) return null
                return <RollupRow
                  label="🟥 Combined red total (red + unchecked + other unlisted)"
                  className="overview-rollup-subtotal"
                  amount={combinedRed.amount}
                  n={combinedRed.n}
                  onView={onViewSlice && (() => onViewSlice({
                    flag: 'combined_red_excluding_fap',
                    stageLabel: stage,
                    titleLabel: 'Combined red total (red + unchecked + other unlisted)',
                  }))}
                />
              })()}
            </tbody>
            <tfoot><tr>
              <th scope="row">
                Check · funded flags + unlisted controls
                {ops.tallies ? ' · matches OPERATIONS SV' : ' · does not tally'}
              </th>
              <td className="overview-pap-amt-col">{billions.format((ops.reconciled_sv_php ?? c.reconciled_sv_php ?? 0) / 1e9)}</td>
              <td className="overview-pap-count-col">{count.format(controlCount)}</td>
              <td />
            </tr></tfoot>
          </table>
        </div>
        {cut > 0 && <p>Excluded from flags · {count.format(cut)} cut or zeroed Operations rows (Senate version = 0) · House carry <Amount value={c.cut_or_zero_house_amount ?? secondReading.cut_or_zero_house_amount ?? 0} />. Their second-reading amount is already zero, so they do not affect the OPERATIONS SV control.</p>}
        <p>{count.format(c.oo_touched)} rows touch an OO1/OO2 amendment folder · {count.format(c.oo_upgraded)} have a higher key-document count than HGAB alone.</p>
      </div>
    }
    return null
  }
  if (program === 'fmr') {
    if (secondReading) {
      const c = secondReading.coverage
      const joinPending = Object.values(secondReading.join_failures).reduce((n, item) => n + item.count, 0)
      return <div className="overview-note">
        <h3>FMR coverage · Senate-funded second reading</h3>
        <p>{count.format(c.funded)} Senate-funded Annex A-1 rows (Senate version &gt; 0) · {count.format(c.assigned)} joined to an FMR chain · {count.format(c.supported)} covered ({(100 * c.supported / c.funded).toFixed(1)}%) · {count.format(c.strong)} strong · {count.format(c.weak)} weak.</p>
        <p>{count.format(c.review)} candidates for review · {count.format(c.unmatched)} with no candidate · <Amount value={c.unmatched_amount} /> with no candidate · {count.format(joinPending)} awaiting assignment because the annex row could not be joined to a chain.</p>
        <p>The SCR column scores funded committee chains; this note and the View buttons cover the second-reading column. Flags transfer through the SCR→second-reading linker and use second-reading Senate amounts. Join failures and review candidates count as unresolved below.</p>
      </div>
    }
    const senate = coverage.stages.senate
    return <div className="overview-note">
      <h3>FMR project coverage · Senate committee</h3>
      <p>{count.format(senate.total)} project chains out of {count.format(coverage.chains)} total · {count.format(senate.memberships.nep)} NEP · {count.format(senate.memberships.house)} HGAB · {count.format(senate.memberships.senate)} Senate.</p>
      <p>{count.format(senate.supported)} covered ({(100 * senate.supported / senate.total).toFixed(1)}%) · {count.format(senate.strong)} strong · {count.format(senate.weak)} weak.</p>
      <p>{count.format(senate.review)} candidates for review · {count.format(senate.unmatched)} with no candidate · <Amount value={senate.unmatched_amount} /> with no candidate.</p>
      <p>Each project chain is counted once in its funded stage. The flag counts and amounts use this project view.</p>
    </div>
  }
  if (program === 'nia') {
    if (secondReading) {
      const c = secondReading.coverage
      const joinPending = Object.values(secondReading.join_failures).reduce((n, item) => n + item.count, 0)
      return <div className="overview-note">
        <h3>Coverage on Senate second reading</h3>
        <p>{count.format(c.assigned)} of {count.format(c.funded)} funded Annex A-4 rows joined to a unique hearing-workbook ID · {count.format(c.with_pow)} with a program of works · {count.format(c.with_photos)} with pictures · {count.format(c.supported)} with at least one supporting document.</p>
        <p>{count.format(joinPending)} awaiting assignment because the annex row could not be joined uniquely to the hearing workbook.</p>
        <p>Flags transfer only through unique hearing-workbook IDs and use second-reading Senate amounts. Join failures count as unresolved below.</p>
      </div>
    }
    return <div className="overview-note">
    <h3>Coverage in the Senate hearing workbook</h3>
    <ul>{coverage.map(drop => <li key={drop.label}>
      {drop.label} · {count.format(drop.matched)} of {count.format(drop.total)} rows with an attributed package · {count.format(drop.pow)} with a program of works · {count.format(drop.pictures)} with pictures
    </li>)}</ul>
    <p>The uploads can overlap. Picture counts include files without confirmed geotags.</p>
  </div>
  }
  return <div className="overview-note">
    <h3>HFEP combined NEP and Senate coverage</h3>
    <p>{count.format(coverage.combined.total)} facility records · {count.format(coverage.combined.downloaded)} downloaded · {count.format(coverage.combined.pending)} pending · {(100 * coverage.combined.downloaded / coverage.combined.total).toFixed(1)}% coverage.</p>
    <p>The {count.format(coverage.combined.nep)} NEP records and {count.format(coverage.combined.senate)} Senate records share {count.format(coverage.combined.overlap)} facilities, counted once in the combined list.</p>
    <p>The catalog’s Senate field covers entries totaling ₱5.6914B. The full Senate committee allocation above is ₱15.513059B. The stage table below links the full budget roster to the document catalog.</p>
    <div className="overview-table overview-flags panel" role="region" aria-label="HFEP inventory by stage" tabIndex={0}>
      <table>
        <caption>HFEP inventory by stage</caption>
        <thead><tr><th scope="col">Coverage</th>{stages.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
        <tbody>{[['matched', 'Matched to catalog'], ['public', 'Resource marked public'], ['files', 'With files attributed']].map(([key, label]) => <tr key={key}>
          <th scope="row">{label}</th>
          {stages.map(([stage]) => {
            const { count: lines, amount } = coverage.stages[stage][key]
            return <td key={stage}>{count.format(lines)} lines · <Amount value={amount} /></td>
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p>These are overlapping indicators for funded lines linked to facilities. A public folder can contain restricted files.</p>
  </div>
}

function DpwhDocumentCoverage({ coverage }) {
  const percentage = new Intl.NumberFormat('en-PH', {
    style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1,
  })
  return <section className="overview-dpwh-coverage" aria-labelledby="dpwh-documents-title">
    <h3 id="dpwh-documents-title">How many of the five each project has</h3>
    <p>{count.format(coverage.projects)} DPWH projects in the local review export, worth <Amount value={coverage.amount} /> in the House bill.</p>
    <div className="overview-table panel" role="region" aria-label="DPWH key documents by source" tabIndex={0}>
      <table>
        <caption>DPWH key documents by source</caption>
        <thead><tr>
          <th scope="col">Key documents found</th>
          {coverage.columns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
        </tr></thead>
        <tbody>{coverage.bands.map(band => <tr key={band.documents}>
          <th scope="row">{band.documents} of 5</th>
          {coverage.columns.map(([key]) => {
            const cell = band[key]
            return <td key={key}>
              <div><strong>{count.format(cell.count)}</strong> <span>{percentage.format(cell.count / coverage.projects)}</span></div>
              <div><Amount value={cell.amount} /> <span>{percentage.format(cell.amount / coverage.amount)}</span></div>
            </td>
          })}
        </tr>)}</tbody>
        <tfoot><tr>
          <th scope="row">Total checked</th>
          {coverage.columns.map(([key]) => <td key={key}>
            <div><strong>{count.format(coverage.projects)}</strong> <span>100.0%</span></div>
            <div><Amount value={coverage.amount} /> <span>100.0%</span></div>
          </td>)}
        </tr></tfoot>
      </table>
    </div>
    <p className="overview-note">Each percentage uses this checked cohort’s project count or House bill value. Source columns count distinct key document types listed per project. Either source uses the existing compiled project count.</p>
    <p className="overview-note">{count.format(coverage.fileInventoryDifferences)} project records worth <Amount value={coverage.fileInventoryDifferenceAmount} /> in House allocations show a combined document count that differs from their exported file rows. Each affected project is counted once.</p>
    <details>
      <summary>Discrepancies by document count</summary>
      <div className="overview-table panel" role="region" aria-label="DPWH discrepancy amounts" tabIndex={0}>
        <table>
          <caption>DPWH discrepancy amounts</caption>
          <thead><tr>
            <th scope="col">Compiled count</th><th scope="col">File-export count</th>
            <th scope="col">Projects</th><th scope="col">House allocation</th>
          </tr></thead>
          <tbody>{coverage.fileInventoryDifferenceBands.map(band => <tr key={`${band.compiled}-${band.files}`}>
            <th scope="row">{band.compiled} of 5</th><td>{band.files} of 5</td>
            <td>{count.format(band.count)}</td><td><Amount value={band.amount} /></td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Total affected</th><td></td>
            <td>{count.format(coverage.fileInventoryDifferences)}</td>
            <td><Amount value={coverage.fileInventoryDifferenceAmount} /></td>
          </tr></tfoot>
        </table>
      </div>
    </details>
  </section>
}

function AgencyFlags({ program, agency, assessment, expanded }) {
  const columns = assessment.flagColumns ?? stages
  const queue = columns.filter(([stage]) => assessment.flags[stage]?.unresolved?.count > 0)
  const records = assessment.secondReading?.records ?? []
  const [viewer, setViewer] = useState(null)
  // { mode: 'major'|'granular', programFilter?: string|null }
  const [papViewer, setPapViewer] = useState(() => (
    program === 'dpwh' ? readPapRoute() : null
  ))
  const detailsRef = useRef(null)
  const onViewFlag = records.length > 0
    ? ({ flag, stageLabel, uncheckedSlice, unlistedSlice, excludeUncheckedSlice, excludeUnlistedFap, titleLabel, papGroup }) => {
      setViewer({
        flag, stageLabel, uncheckedSlice, unlistedSlice, excludeUncheckedSlice, excludeUnlistedFap, titleLabel, papGroup,
        returnToPap: papViewer || (papGroup ? { mode: papGroup.mode, programFilter: null } : null),
      })
      setPapViewer(null)
    }
    : undefined
  const onViewPapGrouping = program === 'dpwh' && records.some(row =>
    PAP_FLAG_COLUMNS.some(([key]) => key === row.flag))
    ? (mode, programFilter = null) => {
      setViewer(null)
      setPapViewer({ mode, programFilter })
    }
    : undefined
  const closeViewer = () => {
    const reopen = viewer?.returnToPap
    setViewer(null)
    if (reopen) setPapViewer(reopen)
  }
  const closePapViewer = () => setPapViewer(null)

  // Keep ?pap= / ?papProgram= in sync; preserve while a PAP-scoped flag drilldown is open.
  useEffect(() => {
    if (program !== 'dpwh') return undefined
    writePapRoute(papViewer || viewer?.returnToPap || null)
    return undefined
  }, [program, papViewer, viewer?.returnToPap])

  useEffect(() => {
    if (program !== 'dpwh') return undefined
    const onPopState = () => setPapViewer(readPapRoute())
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [program])

  useEffect(() => {
    if (program !== 'dpwh' || !papViewer || !detailsRef.current) return undefined
    detailsRef.current.open = true
    detailsRef.current.scrollIntoView({ block: 'nearest' })
    return undefined
  }, [program, papViewer])

  return <details ref={detailsRef} className="panel overview-agency-flags" open={expanded}>
    <summary>{agency.agency}</summary>
    <p><strong>Required documents</strong> · {agency.requirements}</p>
    <p className="overview-note">{agency.review}</p>
    {agency.evidenceLink && <p><a href={agency.evidenceLink[0]}>{agency.evidenceLink[1]}</a></p>}
    {(assessment.coverage || assessment.secondReading) && <InventoryCoverage
      program={program}
      coverage={assessment.coverage}
      secondReading={assessment.secondReading}
      flags={assessment.flags?.second_reading}
      onViewSlice={onViewFlag}
      onViewPapGrouping={onViewPapGrouping}
    />}
    {assessment.documentCoverage && program === 'dpwh' && (
      <details className="overview-note">
        <summary>House HGAB key-document export (reference)</summary>
        <DpwhDocumentCoverage coverage={assessment.documentCoverage} />
      </details>
    )}
    {assessment.documentCoverage && program !== 'dpwh' && <>
      <DpwhDocumentCoverage coverage={assessment.documentCoverage} />
      <h3>Funded-stage flags</h3>
    </>}
    <FlagTable
      assessment={assessment}
      definitions={agency.flagDefinitions ?? flagDefinitions}
      onViewFlag={onViewFlag}
    />
    {program === 'hfep' && <div className="overview-note">
      <p>NEP covers 464 facility records and Senate covers 174. NEP + Senate List counts their 605 distinct facilities once. Its value adds both lists’ allocations, including both amounts for the 33 shared facilities.</p>
      <p>Values awaiting access checks · {columns.map(([stage, label], index) => <React.Fragment key={stage}>
        {index > 0 && ' · '}{label} <Amount value={assessment.flags[stage].unresolved?.amount ?? 0} />
      </React.Fragment>)}</p>
    </div>}
    {queue.length > 0 && program !== 'dpwh' && <div className="overview-note">
      <h3>Matching and access checks</h3>
      <ul>{queue.map(([stage, label]) => {
        const pending = assessment.flags[stage].unresolved
        const total = (assessment.flagTotals ?? assessment.totals)[stage]
        const canViewQueue = records.some(row => row.flag === 'unresolved')
        return <li key={stage}>
          {label} · <Amount value={pending.amount ?? 0} /> ({count.format(pending.count)}) awaiting assignment out of {count.format(total.funded)} records in scope
          {canViewQueue && onViewFlag && <button
            type="button"
            className="overview-flag-view"
            onClick={() => onViewFlag({ flag: 'unresolved', stage, stageLabel: label })}
          >View</button>}
        </li>
      })}</ul>
    </div>}
    {assessment.fundingTypes && <div className="overview-table overview-flags panel" role="region" aria-label="Funding by type" tabIndex={0}>
      <table>
        <caption>Funding by type</caption>
        <thead><tr><th scope="col">Type</th>{stages.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
        <tbody>{assessment.fundingTypes.map(type => <tr key={type.label}>
          <th scope="row">{type.label}</th>
          {stages.map(([key]) => <td key={key}><Amount value={type.stages[key].amount} /> · {count.format(type.stages[key].count)} lines</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
    {papViewer && <PapFlagsModal
      key={`${papViewer.mode}:${papViewer.programFilter || ''}`}
      agency={agency.agency}
      stageLabel="Senate second reading"
      records={records}
      definitions={agency.flagDefinitions ?? flagDefinitions}
      mode={papViewer.mode}
      programFilter={papViewer.programFilter || null}
      onClose={closePapViewer}
      onViewFlag={onViewFlag}
      onDrillGranular={programName => setPapViewer({
        mode: 'granular',
        programFilter: programName,
      })}
    />}
    {viewer && <FlagRecordsModal
      program={program}
      agency={agency.agency}
      flag={viewer.flag}
      stageLabel={viewer.stageLabel}
      records={records}
      definitions={agency.flagDefinitions ?? flagDefinitions}
      uncheckedSlice={viewer.uncheckedSlice}
      unlistedSlice={viewer.unlistedSlice}
      excludeUncheckedSlice={viewer.excludeUncheckedSlice}
      excludeUnlistedFap={viewer.excludeUnlistedFap}
      titleLabel={viewer.titleLabel}
      papGroup={viewer.papGroup}
      onClose={closeViewer}
    />}
  </details>
}

function Overview() {
  const [transition, setTransition] = useState(1)

  return <>
    <SiteNav current="overview" />
    <main className="nia-hub overview">
      <section className="nia-hub-intro">
        <p className="nia-hub-eyebrow">Philippine budget · FY2027</p>
        <h1>Infrastructure budget overview</h1>
        <p>Compare proposed funding across the National Expenditure Program, the House bill and the Senate committee report for four infrastructure programs.</p>
      </section>
      <section aria-labelledby="funding-title">
        <h2 id="funding-title">Funding by stage</h2>
        <div className="overview-grid">
          {Object.entries(programs).map(([key, program]) => <article className="panel overview-card" key={key}>
            <h3>{program.name}</h3>
            <dl>
              {stages.map(([stage, label]) => {
                const { amount, funded } = data[key].totals[stage]
                return <div className="overview-stage" key={stage}>
                  <dt>{label}</dt>
                  <dd><Amount value={amount} /><small>{count.format(funded)} funded lines</small></dd>
                </div>
              })}
            </dl>
            <div className="overview-links">
              <a href={hostedPdfSourceUrl(program.nepSource)}>NEP (PDF)</a>
              <a href={data[key].source}>Senate Annex {program.annex} (PDF)</a>
              {program.explorer && <a href={program.explorer}>Project explorer</a>}
            </div>
          </article>)}
        </div>
      </section>
      <section aria-labelledby="changes-title">
        <div className="overview-section-heading">
          <h2 id="changes-title">Changes between stages</h2>
          <label>Stage comparison <select value={transition} onChange={e => setTransition(Number(e.target.value))}>
            {transitions.map((label, index) => <option key={label} value={index}>{label}</option>)}
          </select></label>
        </div>
        <div className="overview-table panel" role="region" aria-label={transitions[transition]} tabIndex={0}>
          <table>
            <thead><tr>
              <th scope="col">Program</th><th scope="col">Net change</th><th scope="col">Newly funded</th>
              <th scope="col">No longer funded</th><th scope="col">Funding increased</th><th scope="col">Funding decreased</th>
            </tr></thead>
            <tbody>{Object.entries(programs).map(([key, program]) => {
              const change = data[key].changes[transition]
              return <tr key={key}>
                <th scope="row">{program.name}</th>
                <td><Amount value={change.net} signed /></td>
                <td>{count.format(change.newlyFunded)}</td>
                <td>{count.format(change.noLongerFunded)}</td>
                <td>{count.format(change.increased)}</td>
                <td>{count.format(change.decreased)}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
        <p className="overview-note">Newly funded and no longer funded count rows with a positive amount in only one of the selected stages. Increases and decreases count rows funded in both. These comparisons follow the release’s project links and can include restorations or changed scope.</p>
        {transition === 0 && <p className="overview-note">A newly funded House line can also reflect a missing NEP match. The NEP-to-House net change uses the NEP amounts available in the comparison release.</p>}
      </section>
      <section aria-labelledby="flags-title">
        <h2 id="flags-title">Supporting document flags by agency</h2>
        <p className="overview-note">Each cell shows amount (count). Orange marks incomplete or unconfirmed supporting evidence. Totals sum the four assigned flags. Each agency states its counting population. Matching and access checks appear below its table. Zero yellow or green means no confirmed cases in this assessment.</p>
        <div className="overview-agencies">
          {Object.entries(programs).map(([key, agency]) => <AgencyFlags
            key={key} program={key} agency={agency} assessment={data[key]} expanded />)}
        </div>
        <p className="overview-note"><a href="./about.html?guide=hard_pork_red_flags_fill_plan">Read the document assessment methodology</a></p>
      </section>
      <section className="panel nia-hub-note">
        <h2>Scope and sources</h2>
        <p>The Senate comparison release carries forward House items and applies the committee amendments. Its Senate amounts reconcile to the cited annexes. The NEP column uses the release’s comparison baseline, whose project coverage can differ from the original agency NEP extracts.</p>
        <p>Counts are funded budget lines. DOH lines may cover infrastructure or equipment at the same facility. Funding changes describe proposed allocations. Document completeness and expert review use separate evidence.</p>
      </section>
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<Overview />)
