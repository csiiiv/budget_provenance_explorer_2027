import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import { csv } from './niaCoverageModel.mjs'
import {
  assignedFlags, coverageIndex, flagLabels, flagRules, flagTone, groupFlagRows,
  pct, secondReadingCoverageRows, summarizeFlags, unassignedFlags,
} from './niaSecondReadingCoverageModel.mjs'
import NiaPackageFiles from './NiaPackageFiles.jsx'
import secondReadingPdf from '../../senate_2nd_reading/Annex A-4 Details of NIA Irrigation Projects.pdf?url'
import './styles.css'
import './niaCoverage.css'

const n = v => (v ?? 0).toLocaleString('en-PH')
const money = v => v == null ? '—' : '₱' + v.toLocaleString('en-PH', { maximumFractionDigits: 0 })
const shortMoney = v => '₱' + (v / 1e9).toLocaleString('en-PH', { maximumFractionDigits: 2 }) + 'B'
const explorerUrl = id => './nia-titles.html?q=' + encodeURIComponent(id)
const workbookUrl = id => id ? './nia-documents.html?q=' + encodeURIComponent(id) : null
const flagKeys = Object.keys(flagLabels)

function download(name, text) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function KPI({ label, value, note }) {
  return <div className="kpi"><div className="lab">{label}</div><div className="val">{value}</div><div className="note">{note}</div></div>
}

function Select({ label, value, set, values }) {
  return <label className="coverage-filter">{label}<select value={value} onChange={e => set(e.target.value)}>
    <option value="">All</option>{values.map(x => <option key={x} value={x}>{x}</option>)}
  </select></label>
}

function FlagBar({ data }) {
  return <div className="coverage-bar" aria-label={flagKeys.map(k => flagLabels[k] + ': ' + data[k].count).join(', ')}>
    {flagKeys.map(k => {
      const share = pct(data[k].count, data.funded)
      return <span key={k} className={'coverage-' + flagTone[k]}
        style={{ width: share === '—' ? 0 : share }}
        title={flagLabels[k] + ': ' + n(data[k].count)} />
    })}
  </div>
}

function GroupTable({ rows, field, onPick }) {
  const groups = groupFlagRows(rows, field)
  return <section className="panel">
    <h2>{field === 'region' ? 'Regional coverage' : 'Coverage by project category'}</h2>
    <div className="tablewrap"><table className="coverage-summary">
      <thead><tr>
        <th scope="col">{field}</th>
        <th scope="col">Funded</th>
        <th scope="col">Yellow</th>
        <th scope="col">Orange</th>
        <th scope="col">Red</th>
        <th scope="col">Unassigned</th>
        <th scope="col">Composition</th>
        <th scope="col">Amount unassigned / red</th>
      </tr></thead>
      <tbody>{groups.map(g => <tr key={g.name}>
        <td><button className="linkish" onClick={() => onPick(g.name)}>{g.name}</button></td>
        <td>{n(g.funded)}</td>
        <td>{n(g.yellow.count)}</td>
        <td>{n(g.orange.count)}</td>
        <td>{n(g.red.count)}</td>
        <td>{n(g.unassigned)}</td>
        <td><FlagBar data={g} />{pct(g.yellow.count + g.orange.count, g.funded)}</td>
        <td>{money(g.unassignedAmount + g.red.amount)}</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}

function Dashboard({ rows, inventory, annex }) {
  const [region, setRegion] = useState('')
  const [category, setCategory] = useState('')
  const [flag, setFlag] = useState('')
  const [query, debouncedQuery, setQuery] = useDebouncedSearchParam('q', 220)
  const [sort, setSort] = useState('gap')
  const [page, setPage] = useState(1)
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const options = (field) => [...new Set(rows.map(r => r[field]).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

  const scope = useMemo(() => rows.filter(r =>
    (!region || r.region === region) && (!category || r.category === category)),
  [rows, region, category])
  const summary = useMemo(() => summarizeFlags(scope), [scope])

  const projects = useMemo(() => scope.filter(r => {
    if (flag && r.flag !== flag) return false
    const hay = [r.id, r.title, r.region, r.category, r.province, r.workbook_id,
      ...r.packages.map(p => p.package_name)].join(' ').toLowerCase()
    return hay.includes(debouncedQuery.trim().toLowerCase())
  }).sort((a, b) => {
    if (sort === 'amount') return (b.amount ?? -1) - (a.amount ?? -1)
    if (sort === 'files') return b.doc_count - a.doc_count
    if (sort === 'title') return (a.title || '').localeCompare(b.title || '')
    // gap: unassigned join failures, then red, orange, yellow
    const gapRank = {
      a4_only: 0, no_workbook: 1, ambiguous_workbook: 2, workbook_unmapped: 3,
      red: 4, orange: 5, yellow: 6,
    }
    return ((gapRank[a.flag] ?? 99) - (gapRank[b.flag] ?? 99))
      || (b.amount ?? -1) - (a.amount ?? -1)
  }), [scope, flag, debouncedQuery, sort])

  const maxPage = Math.max(1, Math.ceil(projects.length / 50))
  const current = Math.min(page, maxPage)
  const visible = projects.slice((current - 1) * 50, current * 50)
  const change = setter => value => { setter(value); setPage(1) }

  const projectCsv = [
    ['second_reading_id', r => r.id],
    ['title', r => r.title],
    ['region', r => r.region],
    ['category', r => r.category],
    ['province', r => r.province],
    ['second_reading_sv_php', r => r.amount],
    ['house_gab_php', r => r.house_amount],
    ['pdf_page', r => r.page],
    ['document_flag', r => flagLabels[r.flag]],
    ['flag_rule', r => r.flag_rule],
    ['workbook_id', r => r.workbook_id],
    ['workbook_count', r => r.workbook_count],
    ['orphan_annex_row', r => r.orphan],
    ['has_pow', r => r.has_pow],
    ['has_photos', r => r.has_photos],
    ['files', r => r.doc_count],
    ['pow_pdfs', r => r.pow_pdf_count],
    ['picture_files_or_sheets', r => r.photo_count],
    ['drive_folder_url', r => r.drive_url],
    ['packages', r => r.packages.map(p => p.package_path || p.package_name).join(' | ')],
    ['package_drive_urls', r => r.packages.map(p => p.drive_url).filter(Boolean).join(' | ')],
  ]

  return <main className="coverage-main">
    <section className="panel">
      <h2>Senate second reading · document coverage</h2>
      <p className="coverage-note">
        Population is the <strong>{n(rows.length)}</strong> funded Annex A-4 project rows
        (printed Senate total {money(grand?.sv)}).
        Yellow / orange / red require exactly one hearing-workbook ID on the provenance chain
        that also exists in the POW inventory. Join failures are labeled exactly
        (unlinked A-4 row, no hearing workbook, multiple workbooks, or workbook absent from inventory).
        {' '}<a href={secondReadingPdf} target="_blank" rel="noreferrer">Open Annex A-4 PDF ↗</a>
        {' · '}<a href={inventory.drive_url} target="_blank" rel="noopener noreferrer">Open PBC source folder ↗</a>
        {inventory.subfolder_drive_url && <>
          {' · '}<a href={inventory.subfolder_drive_url} target="_blank" rel="noopener noreferrer">
            Open {inventory.label} subfolder ↗
          </a>
        </>}
      </p>
      <div className="filters">
        <Select label="Region" value={region} set={change(setRegion)} values={options('region')} />
        <Select label="Project category" value={category} set={change(setCategory)} values={options('category')} />
        <button className="chip" onClick={() => { setRegion(''); setCategory(''); setFlag(''); setPage(1) }}>
          Clear scope
        </button>
        <a href="./nia-documents.html">Workbook document coverage ↗</a>
        {' · '}<a href="./nia-second-reading-attachments.html">Annex A-4 attachments ↗</a>
      </div>
    </section>

    <div className="kpirow">
      <KPI label="Funded Annex A-4 rows" value={n(summary.funded)}
        note={shortMoney(summary.amount) + ' second-reading Senate total'} />
      <KPI label="Yellow · location + both docs" value={n(summary.yellow.count)}
        note={pct(summary.yellow.count, summary.funded) + ' · ' + shortMoney(summary.yellow.amount)} />
      <KPI label="Orange · location, incomplete docs" value={n(summary.orange.count)}
        note={pct(summary.orange.count, summary.funded) + ' · ' + shortMoney(summary.orange.amount)} />
      <KPI label="Red · no location and no docs" value={n(summary.red.count)}
        note={pct(summary.red.count, summary.funded) + ' · ' + shortMoney(summary.red.amount)} />
      <KPI label="Unlinked A-4 row" value={n(summary.a4_only.count)}
        note={pct(summary.a4_only.count, summary.funded) + ' · ' + shortMoney(summary.a4_only.amount)} />
      <KPI label="No hearing workbook" value={n(summary.no_workbook.count)}
        note={pct(summary.no_workbook.count, summary.funded) + ' · ' + shortMoney(summary.no_workbook.amount)} />
    </div>

    <section className="panel">
      <h2>Flag composition · current scope</h2>
      <FlagBar data={summary} />
      <div className="coverage-legend">{flagKeys.map(k =>
        <button key={k} className="chip" aria-pressed={flag === k}
          onClick={() => { setFlag(flag === k ? '' : k); setPage(1) }}>
          <i className={'coverage-' + flagTone[k]} />
          {flagLabels[k]}: {n(summary[k].count)} ({pct(summary[k].count, summary.funded)})
        </button>)}</div>
      <p className="coverage-note">
        Assigned document flags ({n(summary.assigned)} · {shortMoney(summary.assignedAmount)}):
        yellow = location + POW + pictures; orange = location with incomplete docs;
        red = no location and no attributed package.
        Unassigned join states ({n(summary.unassigned)} · {shortMoney(summary.unassignedAmount)}):
        {' '}{unassignedFlags.filter(k => summary[k].count).map(k =>
          `${flagLabels[k]} ${n(summary[k].count)}`).join(' · ') || 'none'}.
        Amounts are Annex A-4 Senate version pesos.
      </p>
      <div className="tablewrap"><table>
        <thead><tr><th scope="col">Flag</th><th scope="col">Rule</th><th scope="col">Rows</th><th scope="col">Amount</th></tr></thead>
        <tbody>{flagKeys.filter(k => summary[k].count > 0 || assignedFlags.includes(k)).map(k =>
          <tr key={k}>
            <td>{flagLabels[k]}</td>
            <td className="coverage-note">{flagRules[k]}</td>
            <td>{n(summary[k].count)}</td>
            <td>{money(summary[k].amount)}</td>
          </tr>)}</tbody>
      </table></div>
    </section>

    <div className="coverage-groups">
      <GroupTable rows={scope} field="region" onPick={change(setRegion)} />
      <GroupTable rows={scope} field="category" onPick={change(setCategory)} />
    </div>

    <section className="panel" id="coverage-records">
      <h2>Second-reading project records</h2>
      <div className="filters coverage-controls">
        <input type="search" aria-label="Search second-reading projects"
          placeholder="Title, annex id, workbook id, package…"
          value={query} onChange={e => change(setQuery)(e.target.value)} />
        <label className="coverage-filter">Document flag
          <select value={flag} onChange={e => change(setFlag)(e.target.value)}>
            <option value="">All</option>
            {flagKeys.map(k => <option key={k} value={k}>{flagLabels[k]}</option>)}
          </select>
        </label>
        <label className="coverage-filter">Sort
          <select value={sort} onChange={e => change(setSort)(e.target.value)}>
            <option value="gap">Unassigned and red first, amount descending</option>
            <option value="amount">Amount descending</option>
            <option value="files">Files descending</option>
            <option value="title">Title A–Z</option>
          </select>
        </label>
      </div>
      <div className="coverage-toolbar">
        <span role="status">{n(projects.length)} funded rows · page {current} of {maxPage}</span>
        <button className="chip" onClick={() => download('nia-second-reading-documents.csv', csv(projects, projectCsv))}>
          Export filtered CSV
        </button>
      </div>
      <div className="tablewrap coverage-record-table">
        <table>
          <thead><tr>
            <th scope="col">Second-reading project</th>
            <th scope="col">Region / category</th>
            <th scope="col">Senate amount</th>
            <th scope="col">Document flag</th>
            <th scope="col">Files / POW / pictures</th>
            <th scope="col">Workbook mapping</th>
            <th scope="col">Attributed packages</th>
          </tr></thead>
          <tbody>{visible.map(r => <tr key={r.id}>
            <td>
              <strong>{r.title}</strong>
              <div>
                <a href={explorerUrl(r.id)}>{r.id} · View titles ↗</a>
                {r.page != null && <>
                  {' · '}<a href={`${secondReadingPdf}#page=${r.page}`} target="_blank" rel="noreferrer">
                    A-4 p.{r.page}
                  </a>
                </>}
                {r.drive_url && <>
                  {' · '}<a href={r.drive_url} target="_blank" rel="noopener noreferrer">
                    Open Drive folder ↗
                  </a>
                </>}
              </div>
            </td>
            <td>{r.region || '—'}<br />{r.category || '—'}{r.province && <><br /><small>{r.province}</small></>}</td>
            <td>{money(r.amount)}</td>
            <td>
              <span className={'coverage-dot coverage-' + flagTone[r.flag]} />
              {flagLabels[r.flag]}
              {r.pdf_confirmed && <div className="coverage-note">PDF match signal</div>}
            </td>
            <td>{assignedFlags.includes(r.flag)
              ? `${n(r.doc_count)} / ${n(r.pow_pdf_count)} / ${n(r.photo_count)}`
              : '—'}</td>
            <td>{r.workbook_id
              ? <><a href={workbookUrl(r.workbook_id)}>{r.workbook_id}</a>
                {r.flag === 'workbook_unmapped' && <div className="coverage-note">Absent from POW inventory</div>}
              </>
              : <small title={r.flag_rule}>{flagLabels[r.flag]}
                {r.workbook_count > 1 ? ` (${r.workbook_count})` : ''}</small>}
            </td>
            <td>{r.packages.length
              ? <details><summary>{r.packages.length} package(s) · {n(r.files?.length || 0)} local file(s)</summary>
                {r.packages.map(p => <div key={p.package_id} style={{ marginBottom: 10 }}>
                  <strong>{p.package_name}</strong><br />
                  <small>{p.package_path}</small><br />
                  {n(p.doc_count)} files
                  {p.annex_match ? ' · Senate filename match' : p.pdf_confirmed ? ' · PDF-confirmed match signal' : ' · filename match'}
                  {p.drive_url && <>
                    {' · '}<a href={p.drive_url} target="_blank" rel="noopener noreferrer">
                      Open Drive folder ↗
                    </a>
                  </>}
                  <NiaPackageFiles files={p.files} />
                </div>)}
              </details>
              : '—'}
            </td>
          </tr>)}</tbody>
        </table>
      </div>
      {!projects.length && <p>No records match the selected filters.</p>}
      <div className="coverage-toolbar">
        <button className="chip" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
        <button className="chip" disabled={current === maxPage} onClick={() => setPage(current + 1)}>Next</button>
      </div>
    </section>

    <section className="panel">
      <h2>Methodology and limits</h2>
      <p>
        This page assesses document availability for the Senate second-reading roster.
        It does not verify document sufficiency, authenticity, signatures, RDC endorsement,
        or scientific review. Unassigned flags name the exact join failure
        (unlinked A-4 row, empty workbook attachment, multiple workbooks, or workbook
        absent from the POW inventory) — not proof that no documents exist.
        Senate filename matches use the system name, region and allocation to identify
        a unique funded project that agrees with the workbook candidate.
      </p>
      <p className="coverage-note">
        Inventory source: {inventory.label}. Workbook coverage UI:
        {' '}<a href="./nia-documents.html">nia-documents.html</a>.
        Flag methodology:
        {' '}<a href="https://github.com/csiiiv/budget_provenance_explorer_2027/blob/main/docs/infrastructure_document_flag_methodology.md"
          target="_blank" rel="noopener noreferrer">infrastructure document flag methodology ↗</a>.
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
      const rows = secondReadingCoverageRows(ledger.chains, annex, byWorkbook, inventory.packages)
      setPayload({ rows, inventory, annex })
    }).catch(err => setError(err.message))
  }, [])

  return <>
    <PageHeader program="nia" section="second-reading-documents"
      title="NIA Second Reading Document Coverage — FY2027"
      sub="Funded Annex A-4 irrigation projects · POW and picture inventory transferred through hearing-workbook IDs" />
    {error
      ? <main><p role="alert">Unable to load second-reading document coverage: {error}</p></main>
      : payload
        ? <Dashboard {...payload} />
        : <main role="status">Loading second-reading document coverage…</main>}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
