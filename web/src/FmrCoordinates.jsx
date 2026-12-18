import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { classes, funding, classify, summarize } from './fmrCoordinateCoverage.mjs'
import { fmrChains } from './fmrBicam.mjs'
import { csv } from './niaCoverageModel.mjs'
import { useLedger, useDebouncedSearchParam } from './lib.jsx'
import './styles.css'
import './niaCoverage.css'
import './niaCoordinateCoverage.css'

const count = n => n.toLocaleString('en-PH')
const peso = n => n == null ? '—' : '₱' + n.toLocaleString('en-PH', { maximumFractionDigits: 0 })
const pct = (n, d) => d ? (100 * n / d).toFixed(1) + '%' : '—'
const keys = Object.keys(classes)
const fundKeys = Object.keys(funding)
const rowTotal = r => Object.values(r).reduce((a, b) => a + b, 0)
const colors = { complete: 'var(--senate)', single: '#c084fc', partial: '#22d3ee', unparsed: 'var(--house)', title: 'var(--nep)', none: 'var(--cut)' }
const url = r => './FMR-titles.html?q=' + encodeURIComponent(r.id)
function KPI({ label, value, note }) {
  return <div className="kpi"><div className="lab">{label}</div><div className="val">{value}</div><div className="note">{note}</div></div>
}
function Filter({ label, value, onChange, options }) {
  return <label className="coverage-filter">{label}<select value={value} onChange={e => onChange(e.target.value)}>
    <option value="">All</option>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
}
function Bar({ summary, amount = false }) {
  const denominator = amount ? summary.total : summary.positive
  return <div className="coverage-bar coordinate-bar" aria-label={keys.map(k => classes[k] + ': ' + pct(amount ? summary.amounts[k] : summary.matrix[k].positive, denominator)).join(', ')}>
    {keys.map(k => <span key={k} style={{ background: colors[k], width: denominator ? (100 * (amount ? summary.amounts[k] : summary.matrix[k].positive) / denominator) + '%' : '0%' }} title={classes[k]} />)}
  </div>
}
function Dashboard({ projects }) {
  const [stage, setStage] = useState('')
  const all = useMemo(() => projects.filter(p => !stage || p.bicam)
    .map(p => classify(p, { bicamOnly: stage === 'bicam' })), [projects, stage])
  const [region, setRegion] = useState('')
  const [fund, setFund] = useState('')
  const [status, setStatus] = useState('')
  const [q, debouncedQ, setQ] = useDebouncedSearchParam('q', 220)
  const [page, setPage] = useState(1)
  const change = setter => v => { setter(v); setPage(1) }
  const scope = all.filter(r => (!region || r.region === region))
  const s = summarize(scope)
  const overall = summarize(all)
  const gaps = scope.filter(r => r.fund === 'positive' && r.status === 'none').sort((a, b) => b.amount - a.amount)
  const filtered = scope.filter(r => (!fund || r.fund === fund) && (!status || r.status === status) &&
    [r.title, r.id, r.senateId, r.bicamId, r.region].join(' ').toLowerCase().includes(debouncedQ.trim().toLowerCase()))
    .sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || a.id.localeCompare(b.id))
  const maxPage = Math.max(1, Math.ceil(filtered.length / 50)), current = Math.min(page, maxPage)
  const pick = (f, k) => { setFund(f); setStatus(k); setPage(1); document.getElementById('coordinate-records')?.scrollIntoView({ behavior: 'smooth' }) }
  const options = field => [...new Set(all.map(r => r[field]))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(v => [v, v])
  const regions = [...new Set(scope.map(r => r.region))].map(name => ({ name, s: summarize(scope.filter(r => r.region === name)) }))
    .sort((a, b) => b.s.missingAmount - a.s.missingAmount || b.s.positive - a.s.positive)
  const exportRows = () => {
    const fields = [['chain_id', r => r.id], ['scope', () => stage || 'all'], ['bicam_id', r => r.bicamId], ['senate_id', r => r.senateId], ['senate_page', r => r.page],
      ['title', r => r.title], ['region', r => r.region], ['chain_type', r => r.category],
      ['house_amount_php', r => r.amount], ['funding_status', r => funding[r.fund]],
      ['coordinate_evidence', r => classes[r.status]], ['usable_point_count', r => r.points.length], ['outside_screening_bounds', r => r.points.some(p => p.outsideBounds)],
      ['raw_coordinate_text', r => r.raw.map(x => x.text).join(' | ')],
      ['description_evidence', r => r.titleEvidence.map(x => x.source + ': ' + x.text).join(' | ')]]
    const blob = new Blob(['\ufeff', csv(filtered, fields)], { type: 'text/csv;charset=utf-8' })
    const href = URL.createObjectURL(blob), a = document.createElement('a')
    a.href = href; a.download = 'fmr-coordinate-coverage.csv'; a.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
  return <main className="coverage-main">
    <section className="panel"><h2>Analysis scope</h2>
      <p className="coverage-note">A complete pair needs one valid START and one distinct END in the same source. With all sources selected, any complete pair qualifies the chain. Choose BICAM to check the TO side of linked conference rows, including standalone funded entries. Funding figures always use House allocations.</p>
      <div className="filters">{projects.some(p => p.bicam) && <Filter label="Coordinate source" value={stage}
        onChange={change(value => { setStage(value); setRegion('') })} options={[['bicam', 'BICAM (TO)']]} />}
        <Filter label="Region" value={region} onChange={change(setRegion)} options={options('region')} />
        <button className="chip" onClick={() => { setRegion(''); setStage(''); setPage(1) }}>Clear scope</button>
        <a href="./data/fmr/projects.json" target="_blank" rel="noopener noreferrer">View source data ↗</a></div>
    </section>
    <div className="kpirow">
      <KPI label="Project chains" value={count(s.records)} note={count(overall.records) + ' before region filter'} />
      <KPI label="Positive House allocation" value={count(s.positive)} note={peso(s.total)} />
      <KPI label="Funded with coordinate evidence" value={pct(s.evidence, s.positive)} note={count(s.evidence) + ' of ' + count(s.positive) + ' funded records'} />
      <KPI label="Funded with complete pairs" value={pct(s.matrix.complete.positive, s.positive)} note={count(s.matrix.complete.positive) + ' complete · ' + count(s.matrix.single.positive + s.matrix.partial.positive) + ' partial'} />
      <KPI label="Funded with no evidence detected" value={count(gaps.length)} note={peso(s.missingAmount)} />
    </div>
    <section className="panel"><h2>Coordinate evidence vs. House funding</h2>
      <div className="tablewrap"><table className="coordinate-matrix"><thead><tr>
        <th scope="col">Coordinate evidence</th>{fundKeys.map(f => <th key={f} scope="col">{funding[f]}</th>)}<th scope="col">Total</th>
      </tr></thead><tbody>
        {keys.map(k => <tr key={k}><th scope="row"><span className="coverage-dot" style={{ background: colors[k] }} />{classes[k]}</th>
          {fundKeys.map(f => <td key={f}><button className="linkish" onClick={() => pick(f, k)}>{count(s.matrix[k][f])}</button></td>)}
          <td>{count(rowTotal(s.matrix[k]))}</td></tr>)}
        <tr className="coordinate-total"><th scope="row">Total</th>
          {fundKeys.map(f => <td key={f}>{count(keys.reduce((a, k) => a + s.matrix[k][f], 0))}</td>)}
          <td>{count(s.records)}</td></tr>
      </tbody></table></div>
      <p className="coverage-note">Click any count to inspect those records. The six evidence categories are mutually exclusive. Zero and missing House records are distinct.</p>
      <h3>Funded records by evidence type</h3><Bar summary={s} />
      <div className="coverage-legend">{keys.map(k => <span key={k}><i style={{ background: colors[k] }} />{classes[k]}: {count(s.matrix[k].positive)} ({pct(s.matrix[k].positive, s.positive)})</span>)}</div>
    </section>
    <section className="panel"><h2>House budget by coordinate evidence</h2>
      <Bar summary={s} amount />
      <div className="tablewrap coordinate-amount"><table><thead><tr>
        <th scope="col">Evidence</th><th scope="col">Funded records</th><th scope="col">House amount</th><th scope="col">Share of funded amount</th>
      </tr></thead><tbody>
        {keys.map(k => <tr key={k}><td>{classes[k]}</td><td>{count(s.matrix[k].positive)}</td><td>{peso(s.amounts[k])}</td><td>{pct(s.amounts[k], s.total)}</td></tr>)}
        <tr className="coordinate-total"><th scope="row">Total</th><td>{count(s.positive)}</td><td>{peso(s.total)}</td><td>{pct(s.total, s.total)}</td></tr>
      </tbody></table></div>
    </section>
    <section className="panel"><h2>Funded records with no coordinate evidence detected</h2>
      <p className="coverage-note">These are exceptions in the current table, not proof that coordinates do not exist elsewhere.</p>
      <div className="tablewrap"><table><thead><tr>
        <th scope="col">Project</th><th scope="col">House allocation</th><th scope="col">Region</th>
      </tr></thead><tbody>
        {gaps.map(r => <tr key={r.id}><td><a href={url(r)}>{r.title}</a></td><td>{peso(r.amount)}</td><td>{r.region}</td></tr>)}
      </tbody></table></div>
      {!gaps.length && <p>No exceptions in this scope.</p>}
    </section>
    <section className="panel"><h2>Regional breakdown</h2>
      <div className="tablewrap"><table><thead><tr>
        <th scope="col">Region</th><th scope="col">Funded</th><th scope="col">Complete</th><th scope="col">Single</th><th scope="col">Multiple, unpaired</th><th scope="col">Text only</th><th scope="col">Description only</th><th scope="col">No evidence</th><th scope="col">Evidence coverage</th><th scope="col">Amount without evidence</th>
      </tr></thead><tbody>
        {regions.map(({ name, s }) => <tr key={name}><td><button className="linkish" onClick={() => change(setRegion)(name)}>{name}</button></td>
          <td>{count(s.positive)}</td>{keys.map(k => <td key={k}>{count(s.matrix[k].positive)}</td>)}
          <td>{pct(s.evidence, s.positive)}</td><td>{peso(s.missingAmount)}</td></tr>)}
      </tbody></table></div>
    </section>
    <section className="panel" id="coordinate-records"><h2>Project records</h2>
      <div className="filters">
        <input type="search" aria-label="Search projects" placeholder="Title or record ID…" value={q} onChange={e => change(setQ)(e.target.value)} />
        <Filter label="House funding" value={fund} onChange={change(setFund)} options={Object.entries(funding)} />
        <Filter label="Coordinate evidence" value={status} onChange={change(setStatus)} options={Object.entries(classes)} />
        <button className="chip" onClick={() => { setFund(''); setStatus(''); setQ(''); setPage(1) }}>Reset record filters</button>
      </div>
      <div className="coverage-toolbar">
        <span role="status">{count(filtered.length)} records · page {current} of {maxPage}</span>
        <button className="chip" onClick={exportRows}>Export filtered CSV</button>
      </div>
      <div className="tablewrap coverage-record-table"><table><thead><tr>
        <th scope="col">Project / source</th><th scope="col">Region</th><th scope="col">House amount</th><th scope="col">Coordinate evidence</th><th scope="col">Raw evidence</th>
      </tr></thead><tbody>
        {filtered.slice((current - 1) * 50, current * 50).map(r => <tr key={r.id}>
          <td><strong>{r.title}</strong><div><a href={url(r)}>{r.senateId || r.id} · View provenance ↗</a></div>
            <small>Chain type {r.category}</small></td>
          <td>{r.region}</td>
          <td>{peso(r.amount)}<div className="coverage-note">{funding[r.fund]}</div></td>
          <td><span className="coverage-dot" style={{ background: colors[r.status] }} />{classes[r.status]}
            <div className="coverage-note">{count(r.points.length)} usable point(s)</div>
            {r.points.some(p => p.outsideBounds) && <strong>Outside Philippine screening bounds</strong>}</td>
          <td>{r.raw.length || r.titleEvidence.length ? <details><summary>Inspect evidence</summary>
            {r.raw.map((x, i) => <p key={i}><strong>{x.id}</strong><br /><span className="coordinate-raw">{x.text}</span></p>)}
            {r.titleEvidence.map((x, i) => <p key={'t' + i}><strong>{x.source}</strong><br />{x.text}</p>)}
            {r.points.length > 0 && <p>{r.points.map(p => p.latitude.toFixed(6) + ', ' + p.longitude.toFixed(6)).join(' · ')}</p>}
          </details> : '—'}</td>
        </tr>)}
      </tbody></table></div>
      {!filtered.length && <p>No matching records.</p>}
      <div className="coverage-toolbar">
        <button className="chip" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
        <button className="chip" disabled={current === maxPage} onClick={() => setPage(current + 1)}>Next</button>
      </div>
    </section>
    <section className="panel"><h2>Interpretation and limitations</h2>
      <p className="coverage-note">Coverage counts printed pairs even outside Philippine screening bounds. Those locations are flagged for review. Repeated locations count once. A single point can be a START, an END or another printed location. Multiple points without a pair may come from different stages or have ambiguous labels. If no point parses, printed coordinate text takes precedence over patterns detected in descriptions. The text-pattern test is not a complete coordinate parser and may miss unusual formats. Printed endpoints are not independently verified against actual road locations.</p>
      <p className="coverage-note">Coverage does not establish accuracy, completeness, formal funding criteria or causation. The relationship between coordinate evidence and funding is descriptive. The map uses only parsed endpoint points; other evidence remains available for review.</p>
    </section>
  </main>
}
function App() {
  const data = useLedger()
  const projects = useMemo(() => fmrChains(data, true), [data])
  return <><PageHeader program="fmr" section="coordinates"
      title="FMR Coordinate Coverage Analysis — FY2027"
      sub="Printed endpoint coordinates vs. House allocations · START/END evidence" />
    {!data ? <main role="status">Loading FMR records…</main> : <Dashboard projects={projects} />}
  </>
}
createRoot(document.getElementById('app')).render(<App />)
