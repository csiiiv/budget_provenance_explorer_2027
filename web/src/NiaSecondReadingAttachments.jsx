import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import { csv } from './niaCoverageModel.mjs'
import { coverageIndex } from './niaSecondReadingCoverageModel.mjs'
import {
  fileProjectRows, secondReadingAttachmentRows, summarizeAttachments,
} from './niaSecondReadingAttachmentsModel.mjs'
import secondReadingPdf from '../../senate_2nd_reading/Annex A-4 Details of NIA Irrigation Projects.pdf?url'
import './styles.css'
import './niaCoverage.css'

const n = v => (v ?? 0).toLocaleString('en-PH')
const money = v => v == null ? '—' : '₱' + v.toLocaleString('en-PH', { maximumFractionDigits: 0 })
const shortMoney = v => '₱' + (v / 1e9).toLocaleString('en-PH', { maximumFractionDigits: 2 }) + 'B'
const amountColumns = [
  ['gab', 'House bill'], ['inc', 'Increase'], ['dec', 'Decrease'], ['sv', 'Senate version'],
]

function download(name, text) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Description({ title, coordinates }) {
  return <>
    {title || '—'}
    {(coordinates ?? []).map((line, i) => <div key={i}><small>{line}</small></div>)}
  </>
}

function Dashboard({ rows, annex, inventory }) {
  const [region, setRegion] = useState(() => new URLSearchParams(location.search).get('region') || '')
  const [attachment, setAttachment] = useState(() => new URLSearchParams(location.search).get('att') || '')
  const [fundedOnly, setFundedOnly] = useState(() => {
    const params = new URLSearchParams(location.search)
    return params.get('funded') !== '0'
  })
  const [query, debouncedQuery, setQuery] = useDebouncedSearchParam('q', 220)
  const [page, setPage] = useState(Number(new URLSearchParams(location.search).get('page')) || 1)
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)

  const regions = useMemo(() => [...new Set(rows.map(r => r.region).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), [rows])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const set = (key, value, keep) => {
      if (keep) params.set(key, value)
      else params.delete(key)
    }
    set('region', region, !!region)
    set('att', attachment, !!attachment)
    set('funded', '0', !fundedOnly)
    set('page', String(page), page > 1)
    const qs = params.toString()
    const next = `${location.pathname}${qs ? `?${qs}` : ''}${location.hash}`
    const curr = `${location.pathname}${location.search}${location.hash}`
    if (next !== curr) history.replaceState(history.state, '', next)
  }, [region, attachment, fundedOnly, page])

  const filtered = useMemo(() => {
    const hay = debouncedQuery.trim().toLowerCase()
    return rows.filter(row => {
      if (fundedOnly && !row.funded) return false
      if (region && row.region !== region) return false
      if (attachment === 'yes' && !row.has_attachment) return false
      if (attachment === 'no' && row.has_attachment) return false
      if (attachment === 'drive' && !row.drive_url) return false
      if (!hay) return true
      return [
        row.id, row.hb_title, row.senate_title, row.region, row.province, row.category,
        row.file_attachment_name, row.directory_name, row.workbook_id,
      ].join(' ').toLowerCase().includes(hay)
    })
  }, [rows, fundedOnly, region, attachment, debouncedQuery])

  const summary = useMemo(() => summarizeAttachments(filtered), [filtered])
  const maxPage = Math.max(1, Math.ceil(filtered.length / 50))
  const current = Math.min(page, maxPage)
  const visible = filtered.slice((current - 1) * 50, current * 50)
  const change = setter => value => { setter(value); setPage(1) }

  const exportFields = [
    ['annex_id', r => r.id],
    ['region', r => r.region],
    ['province', r => r.province],
    ['category', r => r.category],
    ['house_description', r => r.hb_title],
    ['senate_description', r => r.senate_title],
    ['house_bill_php', r => r.gab],
    ['increase_php', r => r.inc],
    ['decrease_php', r => r.dec],
    ['senate_version_php', r => r.sv],
    ['pdf_page', r => r.pdf_page],
    ['has_attachment', r => r.has_attachment],
    ['annex_filename_packages', r => r.annex_package_ids.join(' | ')],
    ['file_attachment_name', r => r.file_attachment_name],
    ['directory_name', r => r.directory_name],
    ['google_drive_link_url', r => r.drive_urls_joined],
    ['workbook_id', r => r.workbook_id],
    ['document_flag', r => r.flag],
  ]

  return <main className="coverage-main">
    <section className="panel">
      <h2>Senate second reading · Annex A-4 attachments</h2>
      <p className="coverage-note">
        Columns follow the printed Annex A-4 project table (House bill baseline through Senate
        version). Attachment columns come from POW FOR REVIEW packages joined through a unique
        hearing-workbook ID — the same mapping as
        {' '}<a href="./nia-second-reading-documents.html">Second reading · documents</a>.
        {' '}Printed Senate total {money(grand?.sv)}.
        {' '}<a href={secondReadingPdf} target="_blank" rel="noreferrer">Open Annex A-4 PDF ↗</a>
        {inventory?.drive_url && <>
          {' · '}<a href={inventory.drive_url} target="_blank" rel="noopener noreferrer">
            Open PBC source folder ↗
          </a>
        </>}
      </p>
      <div className="filters">
        <input type="search" aria-label="Search annex projects"
          placeholder="Title, region, file, directory…"
          value={query} onChange={e => change(setQuery)(e.target.value)} />
        <label className="coverage-filter">Region
          <select value={region} onChange={e => change(setRegion)(e.target.value)}>
            <option value="">All</option>
            {regions.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="coverage-filter">Attachment
          <select value={attachment} onChange={e => change(setAttachment)(e.target.value)}>
            <option value="">All</option>
            <option value="yes">Has attachment</option>
            <option value="no">No attachment</option>
            <option value="drive">Has Drive link</option>
          </select>
        </label>
        <label className="coverage-filter" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={fundedOnly}
            onChange={e => change(setFundedOnly)(e.target.checked)} />
          Senate-funded only
        </label>
        <button type="button" className="chip"
          onClick={() => { setRegion(''); setAttachment(''); setFundedOnly(true); setQuery(''); setPage(1) }}>
          Clear filters
        </button>
      </div>
    </section>

    <div className="kpirow">
      <div className="kpi"><div className="lab">Annex rows in view</div>
        <div className="val">{n(summary.total)}</div>
        <div className="note">{n(summary.funded)} Senate-funded · {shortMoney(summary.amount)}</div></div>
      <div className="kpi"><div className="lab">With attachment</div>
        <div className="val">{n(summary.withAttachment)}</div>
        <div className="note">{shortMoney(summary.attachedAmount)} funded with files</div></div>
      <div className="kpi"><div className="lab">Without attachment</div>
        <div className="val">{n(summary.withoutAttachment)}</div>
        <div className="note">{shortMoney(summary.unattachedAmount)} funded without files</div></div>
      <div className="kpi"><div className="lab">With Drive folder link</div>
        <div className="val">{n(summary.withDrive)}</div>
        <div className="note">{shortMoney(summary.driveAmount)} funded with Drive links</div></div>
    </div>

    <section className="panel" id="nia-a4-attachments">
      <h2>Annex A-4 project rows · file attachments</h2>
      <div className="coverage-toolbar">
        <button type="button" className="chip" onClick={() => {
          const files = fileProjectRows(inventory, rows)
          const columns = Object.keys(files[0] || {}).map(key => [key, row => row[key]])
          download('nia-files-to-projects.csv', csv(files, columns))
        }}>Export all files → projects CSV</button>
        <span role="status">{n(filtered.length)} rows · page {current} of {maxPage}</span>
        <button type="button" className="chip"
          onClick={() => download('nia-second-reading-attachments.csv', csv(filtered, exportFields))}>
          Export filtered CSV
        </button>
      </div>
      <div className="tablewrap title-compare coverage-record-table" tabIndex={0}
        role="region" aria-label="Annex A-4 project rows with attachments">
        <table>
          <thead><tr>
            <th scope="col">Region</th>
            <th scope="col">House description</th>
            <th scope="col">Senate description</th>
            {amountColumns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
            <th scope="col">PDF page</th>
            <th scope="col">Has attachment</th>
            <th scope="col">File attachment name</th>
            <th scope="col">Directory name</th>
            <th scope="col">Google Drive link URL</th>
          </tr></thead>
          <tbody>{visible.map(row => <tr key={row.id}>
            <td>{row.region || '—'}{row.province && <><br /><small>{row.province}</small></>}</td>
            <td className="title-col">
              <Description title={row.hb_title} coordinates={row.hb_coords} />
            </td>
            <td className="title-col">
              <Description title={row.senate_title} coordinates={row.senate_coords} />
            </td>
            {amountColumns.map(([key]) =>
              <td key={key}>{money(row[key])}</td>)}
            <td>{row.pdf_page != null
              ? <a href={`${secondReadingPdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer">
                {row.pdf_page}
              </a>
              : '—'}</td>
            <td>{row.has_attachment ? 'Yes' : 'No'}
              {row.annex_package_ids.length > 0 && <div className="coverage-note">
                {row.annex_match_bases.map(basis => <div key={basis}>
                  {basis === 'amount-first' ? 'Amount-first filename match' : 'Senate filename match'}
                </div>)}
              </div>}
            </td>
            <td>{row.file_attachment_name || '—'}</td>
            <td>{row.directory_name
              ? row.directories.map(dir => <div key={dir}><small>{dir}</small></div>)
              : '—'}</td>
            <td>{row.drive_urls.length
              ? row.drive_urls.map(url =>
                <div key={url}>
                  <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>
                </div>)
              : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!filtered.length && <p>No annex rows match the selected filters.</p>}
      <div className="coverage-toolbar">
        <button type="button" className="chip" disabled={current === 1}
          onClick={() => setPage(current - 1)}>Previous</button>
        <button type="button" className="chip" disabled={current === maxPage}
          onClick={() => setPage(current + 1)}>Next</button>
      </div>
    </section>

    <section className="panel">
      <h2>Methodology and limits</h2>
      <p>
        This page reprints Annex A-4 project rows and adds inventory attachment fields.
        A Senate filename match requires a unique funded project matching the PDF system name,
        region and allocation, plus agreement with the workbook candidate.
        Amount-first matches additionally require the filename amount, a unique region+amount
        candidate set, and filename system initials (e.g. ARIS = Abra River Irrigation System,
        VIS = Visitacion IS) agreeing with any top workbook candidate — not only the ranked
        best match.
        Missing attachments may still exist on Drive.
      </p>
    </section>
  </main>
}

function App() {
  const [payload, setPayload] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const load = async (path) => {
      const response = await fetch(new URL(path, window.location.href))
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`)
      return response.json()
    }
    Promise.all([
      load('data/nia.json'),
      load('data/nia/senate-second-reading.json'),
      load('data/nia-document-coverage.json'),
    ]).then(([ledger, annex, coverage]) => {
      const inventory = coverage.review
      if (!inventory?.coverage) throw new Error('POW FOR REVIEW inventory missing from coverage bundle')
      const byWorkbook = coverageIndex(inventory.coverage)
      const rows = secondReadingAttachmentRows(ledger.chains, annex, byWorkbook, inventory.packages)
      setPayload({ rows, annex, inventory })
    }).catch(err => setError(err.message))
  }, [])

  return <>
    <PageHeader program="nia" section="second-reading-attachments"
      title="NIA Second Reading Annex Attachments — FY2027"
      sub="Annex A-4 project rows · POW and picture package file names, directories and Drive links" />
    {error
      ? <main><p role="alert">Unable to load second-reading attachments: {error}</p></main>
      : payload
        ? <Dashboard {...payload} />
        : <main role="status">Loading second-reading annex attachments…</main>}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
