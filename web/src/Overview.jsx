import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SiteNav } from './SiteHeader.jsx'
import { hostedPdfSourceUrl } from './pdfSources.mjs'
import data from './budgetOverviewData.json'
import './styles.css'
import './niaSection.css'
import './overview.css'

const programs = {
  dpwh: { name: 'DPWH Operations', agency: 'DPWH', annex: 'A-4', nepSource: 'dpwh-nep', explorer: './dpwh.html',
    review: 'Yellow means five of five key document types found. Orange means one to four found. Red means zero found in the checked inventory. The House and Senate results use the review dataset’s existing key-document count linked through the recorded project ID. Lines with no checked review record appear in the matching queue, not in Red.',
    requirements: 'Program of works, BP 202 project profile, development council endorsement, geotagged photos, and certificate of implementability.' },
  fmr: { name: 'Farm-to-market roads', agency: 'DA Farm-to-Market Roads', annex: 'A-1', nepSource: 'fmr-nep', explorer: './FMR.html',
    review: 'A project with at least one attributed verification report counts as yellow. The document explorer’s existing strong and weak top matches qualify. Red means no candidate in the checked inventory. Candidates needing attribution appear in the matching queue.',
    evidenceLink: ['./FMR_docs.html?view=coverage&alloc=all_senate', 'Open FMR project coverage'],
    requirements: 'At least one field verification or validation report.' },
  nia: { name: 'NIA irrigation', agency: 'NIA Irrigation', annex: 'A-3', nepSource: 'nia-nep', explorer: './nia.html',
    review: 'The POW for review inventory supplies the document indicators. Records with both a POW and photos count as yellow. Records with only one count as orange, and those with neither count as red. Photo availability uses the inventory’s existing indicator. Workbook amounts use House funding when nonzero, otherwise NEP funding. The committee column maps those classifications to funded Senate lines and uses Senate amounts.',
    evidenceLink: ['./nia-documents.html', 'Open NIA document coverage'],
    requirements: 'Program of works and geotagged photos.' },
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

function FlagTable({ byValue, program }) {
  const title = byValue ? 'By value (in billion pesos)' : 'By count of projects'
  const assessment = byValue ? program.valueAssessment ?? program : program
  const columns = assessment.flagColumns ?? stages
  const sumFlags = (stage, field) => flagDefinitions.reduce((sum, [key]) =>
    sum + (assessment.flags?.[stage]?.[key]?.[field] ?? 0), 0)
  const hasAmount = (stage) => (assessment.flagTotals ?? assessment.totals)[stage].amount !== null
  return <div className="overview-table overview-flags panel" role="region" aria-label={title} tabIndex={0}>
    <table>
      <caption>{title}</caption>
      <thead><tr>
        <th scope="col">Flag</th><th scope="col">Definition</th>
        {columns.map(([stage, label]) => <th scope="col" key={stage}>{label}</th>)}
      </tr></thead>
      <tbody>
        {flagDefinitions.map(([key, icon, label, definition]) => <tr key={key}>
          <th scope="row"><span aria-hidden="true">{icon} </span>{label}</th>
          <td>{key === 'yellow' && !byValue
            ? 'With complete supporting documents; for review by the relevant scientific expert'
            : definition}</td>
          {columns.map(([stage]) => {
            const result = assessment.flags?.[stage]?.[key] ?? { amount: 0, count: 0 }
            return <td key={stage}>
              {byValue && !hasAmount(stage) ? <span aria-label="No combined amount">—</span>
                : byValue ? <Amount value={result.amount} /> : count.format(result.count)}
            </td>
          })}
        </tr>)}
      </tbody>
      <tfoot><tr>
        <th scope="row">Total</th><td>Assigned flags</td>
        {columns.map(([stage]) => <td key={stage}>{byValue
          ? hasAmount(stage) ? <Amount value={sumFlags(stage, 'amount')} /> : '—'
          : count.format(sumFlags(stage, 'count'))}</td>)}
      </tr></tfoot>
    </table>
  </div>
}

function InventoryCoverage({ program, coverage }) {
  if (program === 'fmr') {
    const senate = coverage.stages.senate
    return <div className="overview-note">
      <h3>FMR project coverage · Senate committee</h3>
      <p>{count.format(senate.total)} project chains out of {count.format(coverage.chains)} total · {count.format(senate.memberships.nep)} NEP · {count.format(senate.memberships.house)} HGAB · {count.format(senate.memberships.senate)} Senate.</p>
      <p>{count.format(senate.supported)} covered ({(100 * senate.supported / senate.total).toFixed(1)}%) · {count.format(senate.strong)} strong · {count.format(senate.weak)} weak.</p>
      <p>{count.format(senate.review)} candidates for review · {count.format(senate.unmatched)} with no candidate · <Amount value={senate.unmatched_amount} /> with no candidate.</p>
      <p>Each project chain is counted once in its funded stage. The flag counts and amounts use this project view.</p>
    </div>
  }
  if (program === 'nia') return <div className="overview-note">
    <h3>Coverage in the Senate hearing workbook</h3>
    <ul>{coverage.map(drop => <li key={drop.label}>
      {drop.label} · {count.format(drop.matched)} of {count.format(drop.total)} rows with an attributed package · {count.format(drop.pow)} with a program of works · {count.format(drop.pictures)} with pictures
    </li>)}</ul>
    <p>The uploads can overlap. Picture counts include files without confirmed geotags.</p>
  </div>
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
  return <details className="panel overview-agency-flags" open={expanded}>
    <summary>{agency.agency}</summary>
    <p><strong>Required documents</strong> · {agency.requirements}</p>
    <p className="overview-note">{agency.review}</p>
    {agency.evidenceLink && <p><a href={agency.evidenceLink[0]}>{agency.evidenceLink[1]}</a></p>}
    {assessment.coverage && <InventoryCoverage program={program} coverage={assessment.coverage} />}
    {assessment.documentCoverage && <>
      <DpwhDocumentCoverage coverage={assessment.documentCoverage} />
      <h3>Funded-stage flags</h3>
    </>}
    <FlagTable byValue program={assessment} />
    <FlagTable program={assessment} />
    {program === 'hfep' && <div className="overview-note">
      <p>NEP covers 464 facility records and Senate covers 174. NEP + Senate List counts their 605 distinct facilities once. Its value adds both lists’ allocations, including both amounts for the 33 shared facilities.</p>
      <p>Values awaiting access checks · {columns.map(([stage, label], index) => <React.Fragment key={stage}>
        {index > 0 && ' · '}{label} <Amount value={assessment.flags[stage].unresolved?.amount ?? 0} />
      </React.Fragment>)}</p>
    </div>}
    {queue.length > 0 && <div className="overview-note">
      <h3>Matching and access checks</h3>
      <ul>{queue.map(([stage, label]) => {
        const pending = assessment.flags[stage].unresolved
        const total = (assessment.flagTotals ?? assessment.totals)[stage]
        return <li key={stage}>{label} · {count.format(pending.count)} awaiting assignment out of {count.format(total.funded)} records in scope</li>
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
        <p className="overview-note">Orange counts records with at least one attributed supporting document while completeness awaits confirmation. Totals sum the four assigned flags. Each agency states its counting population. Matching and access checks appear below its tables. Zero yellow or green means no confirmed cases in this assessment.</p>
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
