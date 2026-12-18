import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { districtProjects, locateProjects, groupProjects } from './programDistricts.js'
import './styles.css'
import './dpwhDistricts.css'

const program = document.documentElement.dataset.page.split('-')[0]
const fmr = program === 'fmr'
const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const count = n => n.toLocaleString('en-PH')
const scopes = { all: 'All locations', single: 'One district and office', shared: 'Multiple districts or offices', partial: 'Partial match', none: 'No district match' }

function Group({ group }) {
  const [open, setOpen] = useState(false)
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>
      <span><strong>{group.key}</strong><small>{[...group.labels].sort().join(' · ')}</small></span>
      <span><small>House</small>{peso.format(group.house)}<small>{count(group.houseCount)} funded projects</small></span>
      <span><small>Senate</small>{peso.format(group.senate)}<small>{count(group.senateCount)} funded projects</small></span>
    </summary>
    {open && group.rows.map(row => <div className="district-project" key={row.id}>
      <a href={row.href}>{row.id}</a> · {row.title}
      <small>{row.points.length ? row.source : 'No usable coordinates'} · {row.districts.join(' + ') || 'No district match'} · {row.offices.join(' + ') || 'No linked office'}{row.scope === 'partial' && ' · Partial match'}</small>
      <small>House {peso.format(row.house)} · Senate {peso.format(row.senate)}{row.replaced && ' · Funding counted on the replacement record'}</small>
    </div>)}
  </details>
}

function Dashboard({ rows }) {
  const [reverse, setReverse] = useState(false)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('all')
  const [sort, setSort] = useState('name')
  const [ascending, setAscending] = useState(true)
  const { groups, house, senate, houseCount, senateCount } = useMemo(
    () => groupProjects(rows, reverse, scope, query, sort, ascending), [rows, reverse, scope, query, sort, ascending])
  return <main className="district-dashboard">
    <section className="panel">
      <div className="filters">
        <label>Group by <select value={reverse ? 'district' : 'office'} onChange={e => setReverse(e.target.value === 'district')}>
          <option value="office">Linked DPWH offices (DEOs)</option>
          <option value="district">Provincial / city legislative district</option>
        </select></label>
        <label>Coverage <select value={scope} onChange={e => setScope(e.target.value)}>
          {Object.entries(scopes).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
        </select></label>
        <label>Sort by <select value={sort} onChange={e => {
          setSort(e.target.value)
          setAscending(e.target.value === 'name')
        }}>
          <option value="name">Name</option>
          <option value="houseCount">House project count</option>
          <option value="house">House allocation</option>
          <option value="senateCount">Senate project count</option>
          <option value="senate">Senate allocation</option>
        </select></label>
        <button className="chip" onClick={() => setAscending(!ascending)}>{ascending ? '↑ Ascending' : '↓ Descending'}</button>
        <input type="search" aria-label="Search offices, districts or projects" placeholder="Search offices, districts or projects" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      <p>DEO links show geographic context only. They do not establish which office implements a project. Multiple matches stay together so each record counts once.</p>
      <small>House and Senate Committee Report records grouped by {fmr ? 'House endpoints, falling back to Senate endpoints' : 'NIA workbook coordinates, falling back to Senate GPS'}. Both amounts use the same location. Points are approximate and may miss boundary crossings.</small>
      {fmr && <small>Realigned funding counts once. The full House ledger sums to ₱19,628,101,000, which exceeds the printed total by ₱1,000.</small>}
      <small>Sources · <a href="https://github.com/csiiiv/DPWH-NEP-HB-2027-ANALYSIS/tree/main/PSGC2LEG">2025 legislative district map</a> · <a href="https://github.com/csiiiv/DPWH-NEP-HB-2027-ANALYSIS/tree/main/DEO2LEG">DEO crosswalk</a></small>
    </section>
    <div className="kpirow" aria-live="polite">
      {[[reverse ? 'District groups' : 'Office groups', count(groups.length)], ['House funded projects', count(houseCount)], ['Senate funded projects', count(senateCount)], ['House · third reading', peso.format(house)], ['Senate · committee report', peso.format(senate)]].map(([label, value]) =>
        <div className="kpi" key={label}><div className="lab">{label}</div><div className="val">{value}</div></div>)}
    </div>
    <section className="panel">
      {!groups.length && 'No records match these filters.'}
      {groups.map(group => <Group key={group.key} group={group} />)}
    </section>
  </main>
}

async function load(file) {
  const response = await fetch('./data/' + file + '.json')
  if (!response.ok) throw Error(file + ' · HTTP ' + response.status)
  return response.json()
}

function App() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([load(fmr ? 'fmr/projects' : 'nia'), load('program-districts')])
      .then(([data, index]) => setRows(locateProjects(districtProjects(program, data), index)))
      .catch(e => setError(e.message))
  }, [])
  return <>
    <PageHeader program={program} section="districts" title={program.toUpperCase() + ' — Districts'} sub="FY2027 · Project locations and legislative districts" />
    {error ? <main role="alert">Unable to load records: {error}</main> : rows ? <Dashboard rows={rows} /> : <main role="status">Loading districts…</main>}
  </>
}
createRoot(document.getElementById('app')).render(<App />)
