import { fundingLabels } from './SenateFunding.jsx'
import RecordsLink, { AllocationCell } from './SummaryRecords.jsx'
import { Fragment, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import data from 'virtual:change-summary'
import references from './removalReferences.json'
import { compactPesos } from './dpwhSummaryFormat.mjs'
import './styles.css'
import './budgetSummary.css'
import './changeSummary.css'

const { programs, categories } = data
const currency = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const count = value => value.toLocaleString('en-PH')

function sum(rows) {
  return Object.fromEntries(['house', 'scr', 'senate', 'count', 'houseCount', 'senateCount', 'houseChange', 'senateChange', 'fundedChange', 'increases', 'decreases'].map(key =>
    [key, rows.reduce((total, row) => total + (row[key] ?? 0), 0)]))
}

const combined = sum(programs)

const stagesByKey = { house: 'HGAB', senate: 'SGAB' }
const statusLabels = { ...fundingLabels, added: 'New projects', unchanged: 'Listed, unchanged' }

// Each column is a separate comparison. A removed chain shows the amount
// withdrawn from the previous stage. Only current funding enters the totals.
function transitionEntry(program, key) {
  const before = program.houseStatuses[key]
  const after = program.statuses[key]
  if (!before && !after) return null
  return {
    house: key === 'cut' ? before?.nep : before?.house,
    senate: key === 'cut' ? after?.house : after?.senate,
    houseCount: before?.count, senateCount: after?.count,
    houseChange: before ? before.house - before.nep : 0,
    senateChange: after ? after.senate - after.house : 0,
    fundedChange: !after ? 0 : key === 'cut' ? -after.count : after.senateCount - after.houseCount,
  }
}

const statusRows = categories.filter(({ key }) => key !== 'nep_only').map(({ key, label }) => {
  const entries = programs.map(p => transitionEntry(p, key))
  return { key, label: statusLabels[key] ?? label, filterLabel: label, entries, ...sum(entries.filter(Boolean)) }
}).filter(row => row.houseCount || row.senateCount)
const stageTotals = {
  label: 'Total',
  entries: programs.map(p => ({
    house: p.house, senate: p.senate,
    houseCount: sum(Object.values(p.houseStatuses)).count,
    senateCount: sum(Object.values(p.statuses)).senateCount,
  })),
  senateChange: combined.senate - combined.house,
}

function transitionProps(program, stage, row) {
  const isHouse = stage === 'house'
  const query = row.key ? '?' + new URLSearchParams({ house_second_reading: row.filterLabel }) : ''
  return {
    program: program.name.toLowerCase(), stage, status: row.key, label: row.label,
    houseBaseline: isHouse ? program.precise ?? {} : undefined,
    href: isHouse ? './' + program.prefix + '-provenance.html' : './' + program.prefix + '-titles.html' + query,
  }
}

function AllocationChart() {
  const [metric, setMetric] = useState('amount')
  const [focus, setFocus] = useState(null)
  const [changesOnly, setChangesOnly] = useState(true)
  const [tip, setTip] = useState(null)
  const records = metric === 'records'
  const format = records ? count : compactPesos
  const rows = statusRows.flatMap(row => {
    const entries = row.entries.map((entry, i) => focus === null || focus === i ? entry : null)
    const totals = sum(entries.filter(Boolean))
    if (!totals.houseCount && !totals.senateCount) return []
    const house = records ? totals.houseCount : totals.house
    const senate = records ? totals.senateCount : totals.senate
    if (changesOnly && !totals.houseChange && !totals.senateChange) return []
    return [{ ...row, entries, house, senate, delta: records ? totals.fundedChange : totals.senateChange }]
  })
  const max = Math.max(1, ...rows.flatMap(row => [row.house, row.senate]))
  const unit = 10 ** Math.floor(Math.log10(max))
  const step = Math.ceil(max / unit * 2) * unit / 2
  const ceiling = records ? Math.ceil(step / 4) * 4 : step

  return <figure className="allocation-chart" aria-label="HGAB and SGAB by allocation status">
    <div className="chart-controls">
      <div className="chart-programs" role="group" aria-label="Filter chart by program">
        <button aria-pressed={focus === null} onClick={() => setFocus(null)}>All programs</button>
        {programs.map((p, i) => <button key={p.name} aria-pressed={focus === i}
          onClick={() => setFocus(focus === i ? null : i)}>
          <i className={'series-' + p.prefix} />{p.name}
        </button>)}
      </div>
      <label><input type="checkbox" checked={changesOnly} onChange={e => setChangesOnly(e.target.checked)} /> Only allocation changes</label>
      <div role="group" aria-label="Chart measure">
        <button aria-pressed={!records} onClick={() => setMetric('amount')}>Allocation</button>
        <button aria-pressed={records} onClick={() => setMetric('records')}>Record count</button>
      </div>
    </div>
    <figcaption>HGAB compares the House bill with the NEP. SGAB compares Senate second reading with the House bill.
      Select a segment to see the two source stages. {records
        ? 'The last column shows the net change in funded projects at the Senate.'
        : 'Removed shows the amount withdrawn at each stage. Other bars show the resulting allocations.'}</figcaption>
    <div className="chart-grid chart-axis" aria-hidden="true">
      <span>Status</span><span />
      <div>{[0, 1, 2, 3, 4].map(n => <span key={n}>{format(ceiling * n / 4)}</span>)}</div>
      <span>Total</span><span>{records ? 'SGAB net funded' : 'SGAB vs House'}</span>
    </div>
    {rows.map(row => {
      const delta = row.delta
      return <div className="chart-grid chart-pair" key={row.key}>
        <strong>{row.label}</strong>
        <span className={'chart-delta summary-delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '')}>
          {delta > 0 ? '+' : ''}{format(delta)}
        </span>
        {Object.entries(stagesByKey).map(([stage, name]) => <Fragment key={stage}>
          <span className="chart-stage">{name}</span>
          <div className="chart-track">
            {row.entries.map((entry, index) => {
              if (!entry?.[stage + 'Count']) return null
              const p = programs[index]
              const n = entry[stage + 'Count']
              const value = records ? n : entry[stage]
              if (value === 0) return null
              const id = [row.key, stage, p.name].join('-')
              const detail = [p.name, name, currency.format(entry[stage]) + (row.key === 'cut' ? ' removed' : ''),
                count(n) + (n === 1 ? ' chain' : ' chains')].join(' · ')
              return <RecordsLink key={id} {...transitionProps(p, stage, row)}
                className={'chart-segment series-' + p.prefix}
                style={{ width: value / ceiling * 100 + '%' }} aria-label={row.label + ' · ' + detail}
                onMouseEnter={() => setTip(id)} onMouseLeave={() => setTip(null)}
                onFocus={() => setTip(id)} onBlur={() => setTip(null)}>
                {tip === id && <span className="chart-tip" aria-hidden="true">{detail}</span>}
              </RecordsLink>
            })}
          </div>
          <span className="chart-value" title={records ? undefined : currency.format(row[stage])}>{format(row[stage])}</span>
        </Fragment>)}
      </div>
    })}
  </figure>
}

function App() {
  const [exact, setExact] = useState(false)
  const amount = value => exact ? currency.format(value) : compactPesos(value)
  function cell(value, signed = false) {
    const tone = value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
    return <td className={'num' + (signed ? ' summary-delta ' + tone : '')} title={currency.format(value)}>
      {signed && value > 0 && '+'}{amount(value)}
    </td>
  }
  function stages(row) {
    return <>
      {cell(row.house)}{cell(row.scr)}{cell(row.senate)}
      {cell(row.senate - row.house, true)}{cell(row.senate - row.scr, true)}
    </>
  }

  function allocationRow(row) {
    return <tr key={row.key} className={row.key ? undefined : 'summary-total'}>
      <th scope="row">{row.label}</th>
      {programs.map((program, index) => Object.keys(stagesByKey).map(stage =>
        <AllocationCell key={program.name + stage} {...transitionProps(program, stage, row)}
          entry={row.entries[index]} format={amount} />
      ))}
      {cell(row.senateChange, true)}
    </tr>
  }

  return <div className="budget-summary change-summary">
    <PageHeader current="change-summary" title="Budget Change Summary"
      sub="FY 2027 · DPWH Operations, farm-to-market roads and NIA irrigation projects" />
    <main>
      <section className="panel">
        <div className="change-toolbar">
          <h2>House to Senate second reading</h2>
          <label><input type="checkbox" checked={exact} onChange={e => setExact(e.target.checked)} /> Exact peso amounts</label>
        </div>
        <div className="kpirow summary-kpis">
          {[
            ['House bill', combined.house, 'house'],
            ['Senate committee report', combined.scr, 'scr'],
            ['Senate second reading', combined.senate, 'senate'],
            ['Net change from House', combined.senate - combined.house, combined.senate < combined.house ? 'cut' : 'raised'],
          ].map(([label, value, tone]) => <div className="kpi" key={label}>
            <div className="lab">{label}</div>
            <div className="val" style={{ color: 'var(--' + tone + ', var(--text))' }} title={currency.format(value)}>{amount(value)}</div>
          </div>)}
        </div>
        <div className="tablewrap summary-table" role="region" aria-label="Printed budget totals" tabIndex={0}>
          <table>
            <thead><tr><th>Program</th><th className="num">House bill</th><th className="num">Senate committee</th>
              <th className="num">Senate second reading</th><th className="num">Change from House</th><th className="num">Change from committee</th></tr></thead>
            <tbody>{programs.map(p => <tr key={p.name}>
              <th scope="row"><a href={'./' + p.prefix + '-summary.html'}>{p.name}</a>
                <div className="summary-rule">{p.scope}</div></th>{stages(p)}
            </tr>)}</tbody>
            <tfoot><tr className="summary-total"><th scope="row">Combined</th>{stages(combined)}</tr></tfoot>
          </table>
        </div>
        <p className="summary-footnote">Totals use the printed annex amounts and Senate committee totals. Select a program name to open its full budget summary.</p>
      </section>
      <section className="panel">
        <h2>New Senate insertions and NEP restorations</h2>
        <p className="summary-footnote">Both groups received Senate funding after a blank or zero House allocation.
          Restorations have a linked National Expenditure Program (NEP) proposal. New insertions have no identified
          NEP link. Possible matches, possible edits, House realignments and documented transfers are counted separately.</p>
        <div className="tablewrap summary-table" role="region" aria-label="Senate funding history" tabIndex={0}>
          <table>
            <thead><tr><th>Program</th>{Object.entries(fundingLabels).map(([key, label]) =>
              <th key={key} className="num">{label}</th>)}</tr></thead>
            <tbody>{programs.map(p => <tr key={p.name}>
              <th scope="row">{p.name}</th>
              {Object.entries(fundingLabels).map(([key, label]) => {
                const group = p.statuses[key]
                return <td key={key} className="num">{group ? <>
                  <a href={'./' + p.prefix + '-senate-insertions.html?funding=' + key}
                    aria-label={p.name + ' · ' + label}>{count(group.count)} projects</a>
                  <br /><span title={currency.format(group.senate)}>{amount(group.senate)}</span>
                </> : '—'}</td>
              })}
            </tr>)}</tbody>
            <tfoot><tr className="summary-total"><th scope="row">Combined</th>
              {Object.keys(fundingLabels).map(key => {
                const group = sum(programs.map(p => p.statuses[key]).filter(Boolean))
                return <td key={key} className="num" title={currency.format(group.senate)}>
                  {count(group.count)} projects<br />{amount(group.senate)}
                </td>
              })}
            </tr></tfoot>
          </table>
        </div>
      </section>
      <section className="panel">
        <h2>Changes by allocation status</h2>
        <p className="summary-footnote">Each stage starts from the preceding budget. A project dropped by the House and restored by the Senate appears under HGAB Removed and SGAB NEP restorations.</p>
        <p className="summary-lead">From HGAB to SGAB, {amount(combined.decreases)} in removals and reductions
          were offset by {amount(combined.increases)} in increases and new or restored funding.
          The net change was <strong>{amount(combined.senate - combined.house)}</strong>
          {' '}({((combined.senate / combined.house - 1) * 100).toFixed(2)}%).</p>
        <AllocationChart />
        <div className="tablewrap summary-table allocation-table" role="region" aria-label="Changes by allocation status" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>Status</th>
                {programs.map(p => <th key={p.name} scope="colgroup" colSpan={2}>{p.name}</th>)}
                <th scope="col" rowSpan={2} className="num">Change from House</th>
              </tr>
              <tr>{programs.map(p => <Fragment key={p.name}>
                <th scope="col" className="num allocation-house">HGAB<br /><small>vs NEP</small></th>
                <th scope="col" className="num allocation-senate">SGAB<br /><small>vs HGAB</small></th>
              </Fragment>)}</tr>
            </thead>
            <tbody>{statusRows.map(allocationRow)}</tbody>
            <tfoot>{allocationRow(stageTotals)}</tfoot>
          </table>
        </div>
        <p className="summary-footnote">Removed shows the allocation withdrawn. Other rows show the allocation after the change.
          Change from House sums the Senate changes on SGAB chains in each row. The two stage columns can contain different projects. Totals count removals but exclude withdrawn amounts. Untouched records carry their House allocation forward. A dash means the status does not apply to that program. NEP-only proposals are excluded because neither stage funded them.</p>
        <details className="removal-review">
          <summary>How removals compare with BetterGov</summary>
          <p>We count a removal when the previous stage funded a chain and the next stage leaves it at zero.
            A later restoration still counts as a House removal. The Senate comparison sets aside possible edits and counts reviewed groups once.</p>
          <div className="tablewrap summary-table">
            <table>
              <thead><tr><th>Program</th><th className="num">HGAB · local</th><th className="num">HGAB · BetterGov</th>
                <th className="num">SGAB · local</th><th className="num">SGAB · BetterGov</th></tr></thead>
              <tbody>{programs.map(p => {
                const ref = references[p.name.toLowerCase()]
                return <tr key={p.name}>
                  <th scope="row"><a href={ref.page} target="_blank" rel="noreferrer">{p.name}</a> · <a href={ref.source}>Project data</a></th>
                  {[[p.houseStatuses.cut.count, p.houseStatuses.cut.nep], [ref.houseRemoved, ref.houseRemovedPhp],
                    [p.statuses.cut.count, p.statuses.cut.house], [ref.senateRemoved, ref.senateRemovedPhp]].map(([n, value], i) =>
                    <td key={i} className="num">{count(n)}<br />{amount(value)}</td>)}
                </tr>
              })}</tbody>
            </table>
          </div>
          <p>Reference checked 14 December 2026. BetterGov’s pages default to third reading. Across all {count(Object.values(references).reduce((total, ref) => total + ref.unchangedAtThirdReading, 0))} BetterGov records, amounts, statuses and titles agree between second and third reading. We use second reading here.
            House removals use positive NEP amounts with no House allocation. Senate removals use BetterGov’s second-reading cut classification.</p>
          <p>Project links differ across sources. The local NIA ledger uses agency workbook matches.
            FMR separates possible edits from unpaired cuts. The three program totals agree at both budget stages.</p>
        </details>
      </section>
    </main>
  </div>
}

createRoot(document.getElementById('app')).render(<App />)
