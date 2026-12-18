import { SenateFunding, fundingLabels } from './SenateFunding.jsx'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { loadProgram, classifiers } from './summaryRecords.mjs'
import { RecordDrawer } from './SummaryRecords.jsx'
import fmrPdf from '../../senate_2nd_reading/Annex A-1. DA- Details of Farm-to-Market Roads.pdf?url'
import niaPdf from '../../senate_2nd_reading/Annex A-4 Details of NIA Irrigation Projects.pdf?url'
import './styles.css'
import './budgetSummary.css'
import './dpwhSummary.css'

const nia = document.documentElement.dataset.page === 'nia-senate-insertions'
const program = nia ? 'nia' : 'fmr'
const pdf = nia ? niaPdf : fmrPdf
const annexLabel = nia ? 'Annex A-4' : 'Annex A-1'
const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const pageSize = 50

async function loadInsertions() {
  const bundle = await loadProgram(program)
  const groups = { added: [], restored: [], ...(!nia && { possible_nep: [] }) }
  const annex = new Map(bundle.annex.rows.map(row => [row.id, row]))
  for (const chain of bundle.chains) {
    const status = classifiers[program](chain)
    if (!groups[status]) continue
    const row = annex.get(chain.secondReading.id)
    groups[status].push({
      chain, ...row,
      title: row.senate_title || row.hb_title,
      region: row.path.at(nia ? -2 : -1) || 'Unspecified',
    })
  }
  for (const rows of Object.values(groups)) rows.sort((a, b) => b.sv - a.sv)
  return { groups, bundle }
}

const total = rows => pesos.format(rows.reduce((sum, row) => sum + row.sv, 0))

function Breakdown({ rows, bundle, status }) {
  const [selected, setSelected] = useState(null)
  const [region, setRegion] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.region)) groups.set(row.region, [])
    groups.get(row.region).push(row)
  }
  const needle = query.trim().toLowerCase()
  const matches = rows.filter(row => (!region || region === row.region) &&
    [row.title, row.id, ...row.path].join(' ').toLowerCase().includes(needle))
  const start = page * pageSize
  const heading = nia ? 'Region or irrigation system' : 'Region'

  return <>
    <section className="panel">
      <div className="dpwh-table-toolbar">
        <h2>{fundingLabels[status]} · {total(rows)}</h2>
        <a href={pdf} target="_blank" rel="noreferrer">Open {annexLabel}</a>
      </div>
      <div className="tablewrap summary-table">
        <table>
          <thead><tr><th>{heading} as printed</th><th className="num">Projects</th><th className="num">Senate amount</th><th>Records</th></tr></thead>
          <tbody>{Array.from(groups, ([name, items]) => <tr key={name}>
            <th scope="row">{name}</th><td className="num">{items.length}</td><td className="num">{total(items)}</td>
            <td><a href="#records" onClick={() => { setRegion(name); setQuery(''); setPage(0) }}>View</a></td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    <section className="panel" id="records">
      <h2>{fundingLabels[status]} · {matches.length.toLocaleString()} projects · {total(matches)}</h2>
      <div className="dpwh-insertion-filters">
        <label>{heading} <select value={region} onChange={event => { setRegion(event.target.value); setPage(0) }}>
          <option value="">All</option>
          {[...groups.keys()].map(name => <option key={name}>{name}</option>)}
        </select></label>
        <label>Search <input type="search" placeholder="Project, location or ID" value={query}
          onChange={event => { setQuery(event.target.value); setPage(0) }} /></label>
      </div>
      {matches.length === 0 ? <p>No matching projects.</p> : <>
        <div className="tablewrap summary-table">
          <table>
            <thead><tr><th>Project</th><th>{heading}</th>{nia && <th>Province</th>}<th className="num">Senate amount</th><th>Source</th></tr></thead>
            <tbody>{matches.slice(start, start + pageSize).map(row => <tr key={row.id}>
              <td><button className="linkish" style={{ textAlign: 'left' }} onClick={() => setSelected(row.chain)}>{row.title}</button></td><td>{row.region}</td>{nia && <td>{row.path.at(-1)}</td>}
              <td className="num">{pesos.format(row.sv)}</td>
              <td><a href={pdf + '#page=' + row.pdf_page} target="_blank" rel="noreferrer">{annexLabel} p. {row.pdf_page}</a></td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="dpwh-summary-record-pager">
          <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page + 1} of {Math.ceil(matches.length / pageSize)}
          <button disabled={start + pageSize >= matches.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </>}
    </section>
    {selected && <RecordDrawer key={selected.id} program={program} bundle={bundle} chain={selected} onClose={() => setSelected(null)} />}
  </>
}

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { loadInsertions().then(setData).catch(setError) }, [])
  return <div className="budget-summary dpwh-summary">
    <PageHeader program={program} section="senate-insertions" title={program.toUpperCase() + ' Senate Insertions and NEP Restorations'}
      sub={annexLabel + ' · Senate second reading · ' + (nia ? 'Documented transfers appear under Reallocated in the change summary.' : 'House realignments appear separately in the change summary.')} />
    {error ? <p role="alert">{error.message}</p> : data ? <main>
      <SenateFunding groups={data.groups}>
        {(status, rows) => <Breakdown key={status} rows={rows} status={status} bundle={data.bundle} />}
      </SenateFunding>
    </main> : <p role="status">Loading projects…</p>}
  </div>
}

createRoot(document.getElementById('app')).render(<App />)
