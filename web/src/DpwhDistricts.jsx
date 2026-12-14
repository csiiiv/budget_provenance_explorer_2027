import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import { basisLabels, districtOffices, districtGroups, reconcileOperations, totals } from './dpwhDistricts.js'
import { useDistrictRoute } from './dpwhDistrictsRoute.js'
import './styles.css'
import './dpwhDistricts.css'

const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const count = n => n.toLocaleString('en-PH')

const flagLabels = {
  changed_office: 'Office changed between readings',
  office_location_mismatch: 'Project location differs from office coverage',
  deo_office_conflict: 'Conflicting offices',
}

function Office({ office, showCoverage, expanded, toggle }) {
  const [limit, setLimit] = useState(25)
  const { projects, name, districts } = office
  const sum = office.summary
  return <details open={expanded}>
    <summary onClick={event => {
      event.preventDefault()
      setLimit(25)
      toggle()
    }}>
      <span><strong>{name}</strong>
        <small>{showCoverage && <>Office coverage · {districts.length > 1 && 'Shared · '}{districts.join(' · ') || 'No district mapping'}</>}</small>
      </span>
      <span><small>House</small>{money.format(sum.house)}<small>{count(sum.houseCount)} funded projects</small></span>
      <span><small>Senate</small>{money.format(sum.senate)}<small>{count(sum.senateCount)} funded projects</small></span>
    </summary>
    {expanded && projects.slice(0, limit).map(c => {
      const amounts = totals([c])
      return <div className="district-project" key={c.id}>
        <div><DpwhChainReference chainId={c.id} chain={c} /> · House region · {c.house.region}</div>
        {c.house.title}
        <small>{basisLabels[c.assignment.basis]} · {c.district?.name ?? (c.assignment.basis === 'region' ? c.assignment.target : name)}
          {c.assignment.psgc && ` · ${c.assignment.locality} (PSGC ${c.assignment.psgc})`}
        </small>
        {c.assignment.place && <small>All districts served by this office are in {c.assignment.place}.</small>}
        {c.inferredCut && <small className="district-flag">Inferred full cut · {c.senate.id}</small>}
        {c.assignment.flags?.map(flag => <small className="district-flag" key={flag}>{flagLabels[flag] ?? flag}</small>)}
        <small>House {money.format(amounts.house)} · Senate {money.format(amounts.senate)}</small>
      </div>
    })}
    {expanded && limit < projects.length && <button onClick={() => setLimit(limit + 25)}>Show more projects</button>}
  </details>
}

const controlLabels = {
  office: 'Office allocations', region: 'Regional allocations',
  fap_project: 'Foreign-assisted projects', allocation: 'Other allocations',
}

function AllocationList({ label, rows }) {
  const amounts = totals(rows)
  return <details>
    <summary>
      <strong>{label} ({count(rows.length)})</strong>
      <span><small>House</small>{money.format(amounts.house)}</span>
      <span><small>Senate</small>{money.format(amounts.senate)}</span>
    </summary>
    {rows.map(c => {
      const line = totals([c])
      return <div className="district-project" key={c.id}>
        <DpwhChainReference chainId={c.id} chain={c} /> · {c.house.title}
        <small>{c.house.pap} · {c.house.region} · House PDF p. {c.house.pdf_page}</small>
        <small>House {money.format(line.house)} · Senate {money.format(line.senate)} {c.senate && '· ' + c.senate.id}</small>
      </div>
    })}
  </details>
}

function Reconciliation({ data, grouping }) {
  const r = useMemo(() => reconcileOperations(data.offices, data.chains, data.operations, grouping), [data, grouping])
  const geography = { office: 'office', region: 'region', province: 'province / city', district: 'legislative district' }[grouping]
  const rows = [
    ['Assigned by ' + geography, r.attributed],
     [grouping === 'region' ? 'Outside individual regions' : 'Unresolved ' + geography, r.unresolved],
    ['All projects', r.projects],
    ['Control allocations', r.controls],
    ['Projects + controls', r.combined],
    ['Published Operations budget', r.target],
    ['Remaining difference', r.difference],
  ]
  return <section className="panel district-reconciliation">
    <h2>Operations budget reconciliation</h2>
    <p>Nationwide totals include all projects regardless of search or filters. Control allocations are separate from funded project counts.</p>
    <div className="district-scroll">
      <table aria-label="Operations budget reconciliation">
        <thead><tr><th>Allocation</th><th>House</th><th>Senate</th></tr></thead>
        <tbody>{rows.map(([label, value]) => <tr key={label}>
          <th scope="row">{label}</th><td>{money.format(value.house)}</td><td>{money.format(value.senate)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <h3>Control allocations</h3>
    {[...r.categories].map(([kind, records]) =>
      <AllocationList key={kind} label={controlLabels[kind] ?? kind} rows={records} />)}
    {r.cuts.length > 0 && <>
      <h3>Senate cuts already applied to project totals</h3>
      <small>We inferred these links from a unique House title prefix, office, region and amount. Annex A-4 page citations differ from House PDF pages or are missing.</small>
      <AllocationList label="Inferred full cuts" rows={r.cuts} />
    </>}
  </section>
}

function Dashboard({ data }) {
  const { offices } = data
  const { route, update, endSearch } = useDistrictRoute()
  const { group: grouping, q: query, scope, basis, sort, ascending, open } = route
  const { groups, unresolved, summary } = useMemo(() => districtGroups(offices, grouping, query, scope, sort, ascending, basis), [offices, grouping, query, scope, sort, ascending, basis])
  return <main className="district-dashboard">
    <section className="panel">
      <div className="filters">
        <label>Group by <select value={grouping} onChange={e => update({ group: e.target.value })}>
          <option value="office">District engineering office (DEO)</option>
          <option value="region">Region</option>
          <option value="province">Province / city</option>
          <option value="district">Legislative district</option>
        </select></label>
        <label>Office coverage <select value={scope} onChange={e => update({ scope: e.target.value })}>
          <option value="all">All offices</option><option value="single">Single district</option>
          <option value="shared">Shared districts</option><option value="none">No district mapping</option>
        </select></label>
        <label>Assignment <select value={basis} onChange={e => update({ basis: e.target.value })}>
          <option value="all">All projects</option>
          {Object.entries(basisLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          <option value="flagged">With review flags</option>
        </select></label>
        <label>Sort by <select value={sort} onChange={e => {
          update({ sort: e.target.value, ascending: e.target.value === 'name' })
        }}>
          <option value="name">Name</option>
          <option value="houseCount">House project count</option>
          <option value="house">House allocation</option>
          <option value="senateCount">Senate project count</option>
          <option value="senate">Senate allocation</option>
        </select></label>
        <button className="chip" onClick={() => update({ ascending: !ascending })}>{ascending ? '↑ Ascending' : '↓ Descending'}</button>
        <input type="search" aria-label="Search regions, offices and districts" placeholder="Search regions, offices and districts" value={query} onChange={e => update({ q: e.target.value })} onBlur={endSearch} onKeyDown={e => { if (e.key === 'Enter') endSearch() }} />
      </div>
      <p>Each project counts once. We use locations matched to the Philippine Standard Geographic Code (PSGC), then single-district offices. Shared offices count toward a region, province or city only when all served districts share it. {grouping === 'region' && 'Region-only records use the ledger region. Nationwide projects appear separately. '} Unresolved projects appear separately. Senate amounts use the House project’s location. Location does not establish sponsorship.</p>
      <small>Counts include House project lines with a positive allocation in the indicated chamber. Control allocations appear separately below. Senate Committee Report amounts carry forward the House amount when Annex A-4 lists no change.</small>
    </section>
    <div className="kpirow" aria-live="polite">
      {[[{ office: 'Offices', region: 'Regions', province: 'Provinces / cities', district: 'Legislative districts' }[grouping], count(groups.length)], ['House funded projects', count(summary.houseCount)], ['Senate funded projects', count(summary.senateCount)], ['House · third reading', money.format(summary.house)], ['Senate · committee report', money.format(summary.senate)]].map(([label, value]) =>
        <div className="kpi" key={label}><div className="lab">{label}</div><div className="val">{value}</div></div>)}
    </div>
    <Reconciliation data={data} grouping={grouping} />
    <section className="panel">
      {!groups.length && !unresolved.length && 'No projects match these filters.'}
      {[groups, unresolved].map((section, i) => section.length > 0 && <React.Fragment key={i}>
        {i === 1 && <h2 className="district-unresolved">{grouping === 'region' ? 'Outside individual regions' : grouping === 'province' ? 'Unresolved provinces / cities' : 'Unresolved legislative districts'} · included in totals</h2>}
        {section.map(group => <div key={group.key}>
        {grouping !== 'office' && <h2>{group.key}
          {group.offices.length > 1 && <small>
            House {count(group.summary.houseCount)} funded projects · {money.format(group.summary.house)} / Senate {count(group.summary.senateCount)} funded projects · {money.format(group.summary.senate)}
          </small>}
        </h2>}
        {group.offices.map(office => {
          const id = grouping === 'office' ? office.name : group.key + '|' + office.name
          const expanded = open.includes(id)
          return <Office key={office.name} office={office} showCoverage={grouping === 'office'}
            expanded={expanded} toggle={() => update({
              open: expanded ? open.filter(value => value !== id) : [...open, id],
            })} />
        })}
      </div>)}
      </React.Fragment>)}
    </section>
  </main>
}

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all(['dpwh', 'dpwh-districts'].map(file => fetch(`./data/${file}.json`).then(r => {
      if (!r.ok) throw Error('HTTP ' + r.status)
      return r.json()
    }))).then(([bundle, index]) => setData({
      offices: districtOffices(bundle.chains, index), chains: bundle.chains, operations: bundle.budget_controls.operations,
    })).catch(e => setError(e.message))
  }, [])
  return <>
    <PageHeader program="dpwh" section="districts" title="DPWH — Districts" sub="FY2027 · District engineering offices, regions, provinces, cities and legislative districts" />
    {error ? <main role="alert">Unable to load DPWH data: {error}</main> : data ? <Dashboard data={data} /> : <main role="status">Loading offices…</main>}
  </>
}
createRoot(document.getElementById('app')).render(<DpwhChainReferences><App /></DpwhChainReferences>)
