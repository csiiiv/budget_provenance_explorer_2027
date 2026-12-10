import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import {
  attachSecondReading, fmrSecondReadingCategories,
  fmrSecondReadingFacet, summarizeFmrAnnexRows, summarizeFmrSecondReading,
} from './fmrSecondReading.mjs'
import betterGovReference from './fmrSecondReadingReference.json'
import sourcePdf from '../../senate_2nd_reading/Annex A-1. DA- Details of Farm-to-Market Roads.pdf?url'
import './styles.css'
import './budgetSummary.css'

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const count = value => value.toLocaleString('en-PH')
const compact = value => {
  if (value == null) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1e9) return sign + '₱' + (abs / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'B'
  if (abs >= 1e6) return sign + '₱' + (abs / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'M'
  return pesos.format(value)
}
const signedCompact = value => {
  if (value == null) return '—'
  if (value === 0) return '₱0'
  return (value > 0 ? '+' : '') + compact(value)
}
const deltaClass = value => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat')
const recordsLink = label => './FMR-titles.html?' + new URLSearchParams({
  [fmrSecondReadingFacet.key]: label,
})

function AgencyStatement({ annex, raw }) {
  const statement = betterGovReference.agencyStatement
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const houseProjects = annex.rows.filter(row => row.kind === 'project' && (row.gab || 0) > 0).length
  const senateProjects = annex.rows.filter(row => row.kind === 'project' && (row.sv || 0) > 0).length
  const claim = id => statement.claims.find(entry => entry.id === id)

  return <section className="panel">
    <h2>Agency statement verification</h2>
    <p>{statement.summary}</p>
    <div className="tablewrap" tabIndex={0} role="region" aria-label="DA statement claims">
      <table>
        <thead><tr>
          <th scope="col">Claim</th>
          <th scope="col">Stated</th>
          <th scope="col">In Annex A-1 / reconciliation</th>
        </tr></thead>
        <tbody>
          <tr>
            <td>Printed totals</td>
            <td>{claim('totals').claim}</td>
            <td>
              {pesos.format(grand.gab)} → {pesos.format(grand.sv)}
              {' '}({signedCompact(grand.sv - grand.gab)});
              {' '}{count(houseProjects)} House-baseline rows, {count(senateProjects)} funded
            </td>
          </tr>
          <tr>
            <td>Raised</td>
            <td>{claim('raised').claim}</td>
            <td>{count(raw.raised.count)} rows, {signedCompact(raw.raised.senate - raw.raised.house)}</td>
          </tr>
          <tr>
            <td>Reduced</td>
            <td>{claim('reduced').claim}</td>
            <td>{count(raw.reduced.count)} rows, {signedCompact(raw.reduced.senate - raw.reduced.house)}</td>
          </tr>
          <tr>
            <td>Cut to zero (raw)</td>
            <td>{claim('cutRaw').claim}</td>
            <td>{count(raw.cut.count)} rows, House {compact(raw.cut.house)}</td>
          </tr>
          <tr>
            <td>Insertions pool</td>
            <td>{claim('insertions').claim}</td>
            <td>{count(raw.insertion.count)} funded insertions, {compact(raw.insertion.senate)}</td>
          </tr>
          <tr>
            <td>Same-amount rows</td>
            <td>{claim('sameBudget').claim}</td>
            <td>{count(raw.same.count)} rows, {compact(raw.same.house)}</td>
          </tr>
          <tr>
            <td>Rename counting rule</td>
            <td>{claim('renameRule').claim}</td>
            <td>{claim('renameRule').evidence}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <aside className="summary-note" aria-label="How agency claims were checked">
      <p>How the claims were checked</p>
      <ul>
        <li>
          <span className="note-label">Raw annex</span>
          <span>Raised, reduced, cut, insertion, and same-amount buckets come straight from printed Annex A-1 rows.</span>
        </li>
        <li>
          <span className="note-label">Linked ledger</span>
          <span>The BetterGov-style categories above additionally resolve NEP restorations and title revisions through the local chain ledger.</span>
        </li>
      </ul>
    </aside>
  </section>
}

function Summary({ data }) {
  const annex = data.secondReading
  const chains = useMemo(
    () => attachSecondReading(data, { includeOrphans: true }),
    [data],
  )
  const totals = useMemo(() => summarizeFmrSecondReading(chains), [chains])
  const raw = useMemo(() => summarizeFmrAnnexRows(annex.rows), [annex])
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const net = grand.sv - grand.gab
  const reference = annex.metadata.source_pdf_sha256 === betterGovReference.annexSha256
    ? betterGovReference : null
  const projectRows = annex.rows.filter(row => row.kind === 'project')
  const funded = projectRows.filter(row => (row.sv || 0) > 0)
  const cutRows = projectRows.filter(row => (row.gab || 0) > 0 && row.sv === 0)
  const classified = Object.values(totals).reduce((sum, total) => sum + total.count, 0)
  const regions = useMemo(
    () => annex.rows.filter(row => row.kind === 'heading' && row.level === 1),
    [annex],
  )
  const statusGrand = useMemo(() => Object.values(totals).reduce((sum, total) => ({
    count: sum.count + total.count,
    house: sum.house + total.house,
    scr: sum.scr + total.scr,
    withScr: sum.withScr + total.withScr,
    senate: sum.senate + total.senate,
    nep: sum.nep + total.nep,
    withNep: sum.withNep + total.withNep,
    nepDelta: sum.nepDelta + total.nepDelta,
  }), { count: 0, house: 0, scr: 0, withScr: 0, senate: 0, nep: 0, withNep: 0, nepDelta: 0 }), [totals])
  const regionGrand = useMemo(() => ({
    house: regions.reduce((sum, row) => sum + (row.gab || 0), 0),
    senate: regions.reduce((sum, row) => sum + (row.sv || 0), 0),
    scr: annex.committee_report?.national?.amount_php ?? null,
  }), [annex, regions])
  const bgGrand = reference
    ? Object.values(reference.status).reduce((sum, total) => sum + total.count, 0)
    : null

  return <div className="budget-summary">
    <PageHeader program="fmr" section="summary" title="FMR Budget Change Summary"
      sub="House HB 10858 → Senate second reading · FY 2027 Annex A-1 Farm-to-Market Roads" />
    <main>
      <section className="panel">
        <h2>House to Senate second reading</h2>
        <p className="summary-lead">
          Printed Annex A-1 project total{' '}
          <strong>{pesos.format(grand.gab)} → {pesos.format(grand.sv)}</strong>
          {' '}({signedCompact(net)}).
          {' '}<a href={`${sourcePdf}#page=${grand.pdf_page}`} target="_blank" rel="noreferrer">
            Open Annex A-1, page {grand.pdf_page}
          </a>
        </p>
        <div className="kpirow summary-kpis">
          <div className="kpi">
            <div className="lab">House bill</div>
            <div className="val" style={{ color: 'var(--house)' }}>{pesos.format(grand.gab)}</div>
            <div className="note">{compact(grand.gab)} printed in Annex A-1</div>
          </div>
          <div className="kpi">
            <div className="lab">Senate Committee Report</div>
            <div className="val" style={{ color: 'var(--senate)' }}>
              {pesos.format(annex.committee_report.national.amount_php)}
            </div>
            <div className="note">{compact(annex.committee_report.national.amount_php)} SCR Annex A-1</div>
          </div>
          <div className="kpi">
            <div className="lab">Senate second reading</div>
            <div className="val" style={{ color: 'var(--senate)' }}>{pesos.format(grand.sv)}</div>
            <div className="note">{compact(grand.sv)} after second reading</div>
          </div>
          <div className="kpi">
            <div className="lab">Change from SCR</div>
            <div className={`val ${deltaClass(grand.sv - annex.committee_report.national.amount_php)}`}>
              {(grand.sv - annex.committee_report.national.amount_php > 0 ? '+' : '')
                + pesos.format(grand.sv - annex.committee_report.national.amount_php)}
            </div>
            <div className="note">{signedCompact(grand.sv - annex.committee_report.national.amount_php)} vs committee report</div>
          </div>
          <div className="kpi">
            <div className="lab">Funded projects</div>
            <div className="val">{count(funded.length)}</div>
            <div className="note">{count(cutRows.length)} cut to zero</div>
          </div>
        </div>

        <div className="tablewrap summary-table" tabIndex={0} role="region"
          aria-label="House to Senate second-reading summary">
          <table>
            <thead><tr>
              <th scope="col">Status</th>
              <th scope="col">Records</th>
              <th scope="col">House bill</th>
              <th scope="col">SCR</th>
              <th scope="col">Senate</th>
              <th scope="col">vs House</th>
              <th scope="col">vs SCR</th>
              <th scope="col">Linked NEP</th>
              <th scope="col">vs NEP</th>
            </tr></thead>
            <tbody>{fmrSecondReadingCategories.map(({ key, label, rule, tone }) => {
              const total = totals[key]
              const external = reference?.status[key]
              const houseDelta = total.senate - total.house
              return <tr key={key}>
                <td className="status">
                  <div className="summary-status">
                    <span className={`st st-${tone}`}>{label}</span>
                    <span className="summary-rule">{rule}</span>
                  </div>
                </td>
                <td className="num">
                  <div className="summary-count-pair">
                    <a href={recordsLink(label)} aria-label={`View records for ${label.toLowerCase()}`}>
                      {count(total.count)}
                    </a>
                    {reference && <small>{external
                      ? <a href={`${reference.page}?view=projects&sv=${key}`}
                          target="_blank" rel="noreferrer"
                          aria-label={`BetterGov records for ${label.toLowerCase()}`}>
                          BetterGov {count(external.count)}
                        </a>
                      : 'BetterGov —'}</small>}
                  </div>
                </td>
                <td className="num" title={pesos.format(total.house)}>{compact(total.house)}</td>
                <td className="num" title={total.withScr ? pesos.format(total.scr) : undefined}>
                  {total.withScr ? compact(total.scr) : '—'}
                  {total.withScr > 0 && total.withScr < total.count && <>
                    <br /><small>{count(total.withScr)} linked</small>
                  </>}
                </td>
                <td className="num" title={pesos.format(total.senate)}>{compact(total.senate)}</td>
                <td className={`num summary-delta ${deltaClass(houseDelta)}`}
                  title={pesos.format(houseDelta)}>{signedCompact(houseDelta)}</td>
                <td className={`num summary-delta ${total.withScr ? deltaClass(total.senate - total.scr) : 'flat'}`}
                  title={total.withScr ? pesos.format(total.senate - total.scr) : undefined}>
                  {total.withScr ? signedCompact(total.senate - total.scr) : '—'}
                </td>
                <td className="num" title={total.withNep ? pesos.format(total.nep) : undefined}>
                  {total.withNep ? compact(total.nep) : '—'}
                  {total.withNep > 0 && total.withNep < total.count && <>
                    <br /><small>{count(total.withNep)} linked</small>
                  </>}
                </td>
                <td className={`num summary-delta ${total.withNep ? deltaClass(total.nepDelta) : 'flat'}`}
                  title={total.withNep ? pesos.format(total.nepDelta) : undefined}>
                  {total.withNep ? signedCompact(total.nepDelta) : '—'}
                </td>
              </tr>
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Total</th>
                <td className="num">
                  <div className="summary-count-pair">
                    <strong>{count(statusGrand.count)}</strong>
                    {bgGrand != null && <small>BetterGov {count(bgGrand)}</small>}
                  </div>
                </td>
                <td className="num" title={pesos.format(statusGrand.house)}>{compact(statusGrand.house)}</td>
                <td className="num" title={statusGrand.withScr ? pesos.format(statusGrand.scr) : undefined}>
                  {statusGrand.withScr ? compact(statusGrand.scr) : '—'}
                  {statusGrand.withScr > 0 && statusGrand.withScr < statusGrand.count && <>
                    <br /><small>{count(statusGrand.withScr)} linked</small>
                  </>}
                </td>
                <td className="num" title={pesos.format(statusGrand.senate)}>{compact(statusGrand.senate)}</td>
                <td className={`num summary-delta ${deltaClass(statusGrand.senate - statusGrand.house)}`}
                  title={pesos.format(statusGrand.senate - statusGrand.house)}>
                  {signedCompact(statusGrand.senate - statusGrand.house)}
                </td>
                <td className={`num summary-delta ${statusGrand.withScr ? deltaClass(statusGrand.senate - statusGrand.scr) : 'flat'}`}
                  title={statusGrand.withScr ? pesos.format(statusGrand.senate - statusGrand.scr) : undefined}>
                  {statusGrand.withScr ? signedCompact(statusGrand.senate - statusGrand.scr) : '—'}
                </td>
                <td className="num" title={statusGrand.withNep ? pesos.format(statusGrand.nep) : undefined}>
                  {statusGrand.withNep ? compact(statusGrand.nep) : '—'}
                  {statusGrand.withNep > 0 && statusGrand.withNep < statusGrand.count && <>
                    <br /><small>{count(statusGrand.withNep)} linked</small>
                  </>}
                </td>
                <td className={`num summary-delta ${statusGrand.withNep ? deltaClass(statusGrand.nepDelta) : 'flat'}`}
                  title={statusGrand.withNep ? pesos.format(statusGrand.nepDelta) : undefined}>
                  {statusGrand.withNep ? signedCompact(statusGrand.nepDelta) : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">Hover any amount for the exact peso figure. SCR and NEP pesos cover rows with a linked committee-report or NEP amount.</p>
      </section>

      <section className="panel">
        <h2>Regional totals as printed</h2>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Regional totals as printed">
          <table>
            <thead><tr>
              <th scope="col">Region</th>
              <th scope="col">House bill</th>
              <th scope="col">SCR</th>
              <th scope="col">Senate</th>
              <th scope="col">vs House</th>
              <th scope="col">vs SCR</th>
              <th scope="col">PDF page</th>
            </tr></thead>
            <tbody>{regions.map(row => {
              const scr = annex.committee_report?.regions?.[row.hb_title]?.amount_php
              const houseDelta = row.sv - row.gab
              const scrDelta = scr == null ? null : row.sv - scr
              return <tr key={row.id}>
                <td>{row.hb_title}</td>
                <td className="num" title={pesos.format(row.gab)}>{compact(row.gab)}</td>
                <td className="num" title={scr == null ? undefined : pesos.format(scr)}>
                  {scr == null ? '—' : compact(scr)}
                </td>
                <td className="num" title={pesos.format(row.sv)}>{compact(row.sv)}</td>
                <td className={`num summary-delta ${deltaClass(houseDelta)}`}
                  title={pesos.format(houseDelta)}>{signedCompact(houseDelta)}</td>
                <td className={`num summary-delta ${scrDelta == null ? 'flat' : deltaClass(scrDelta)}`}
                  title={scrDelta == null ? undefined : pesos.format(scrDelta)}>
                  {scrDelta == null ? '—' : signedCompact(scrDelta)}
                </td>
                <td><a href={`${sourcePdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-1 page ${row.pdf_page}`}>{row.pdf_page}</a></td>
              </tr>
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">National total</th>
                <td className="num" title={pesos.format(regionGrand.house)}>{compact(regionGrand.house)}</td>
                <td className="num" title={regionGrand.scr == null ? undefined : pesos.format(regionGrand.scr)}>
                  {regionGrand.scr == null ? '—' : compact(regionGrand.scr)}
                </td>
                <td className="num" title={pesos.format(regionGrand.senate)}>{compact(regionGrand.senate)}</td>
                <td className={`num summary-delta ${deltaClass(regionGrand.senate - regionGrand.house)}`}
                  title={pesos.format(regionGrand.senate - regionGrand.house)}>
                  {signedCompact(regionGrand.senate - regionGrand.house)}
                </td>
                <td className={`num summary-delta ${regionGrand.scr == null ? 'flat' : deltaClass(regionGrand.senate - regionGrand.scr)}`}
                  title={regionGrand.scr == null ? undefined : pesos.format(regionGrand.senate - regionGrand.scr)}>
                  {regionGrand.scr == null ? '—' : signedCompact(regionGrand.senate - regionGrand.scr)}
                </td>
                <td><a href={`${sourcePdf}#page=${grand.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-1 page ${grand.pdf_page}`}>{grand.pdf_page}</a></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <aside className="summary-note" aria-label="Why regional and status totals differ">
          <p>
            Printed control total{' '}
            <strong>{compact(regionGrand.house)} → {compact(regionGrand.senate)}</strong>.
            The status table above only sums linked ledger chains, so the two House columns
            differ.
          </p>
          <ul>
            <li>
              <span className="note-label">House gap</span>
              <span>
                About <strong>{compact(regionGrand.house - statusGrand.house)}</strong> lower
                in the status table — mostly{' '}
                <strong>{count(raw.cut.count - totals.cut.count)}</strong> cut-to-zero annex rows
                that never attach to a local chain.
              </span>
            </li>
            <li>
              <span className="note-label">Dropped House</span>
              <span>
                Those cuts are House roads removed before or at the Senate stages and left unpaired
                here, so they appear in the printed regional total but not in the classified rows.
              </span>
            </li>
            <li>
              <span className="note-label">NEP only</span>
              <span>
                Same pattern for unmatched NEP proposals:{' '}
                <strong>{count(totals.nep_only.count)}</strong> local
                {reference && <> vs <strong>{count(reference.status.nep_only.count)}</strong> BetterGov</>}
                {' '}never gained a House or Senate line.
              </span>
            </li>
          </ul>
        </aside>
      </section>

      <section className="panel">
        <h2>Coverage and corroboration</h2>
        <div className="coverage-grid">
          <div className="kpi">
            <div className="lab">Annex rows</div>
            <div className="val">{count(projectRows.length)}</div>
            <div className="note">{count(funded.length)} funded</div>
          </div>
          <div className="kpi">
            <div className="lab">Local chains</div>
            <div className="val">{count(chains.length)}</div>
            <div className="note">{count(classified)} classified</div>
          </div>
          <div className="kpi">
            <div className="lab">Raw cuts</div>
            <div className="val">{count(raw.cut.count)}</div>
            <div className="note">annex cut-to-zero</div>
          </div>
          <div className="kpi">
            <div className="lab">Raw insertions</div>
            <div className="val">{count(raw.insertion.count)}</div>
            <div className="note">{compact(raw.insertion.senate)}</div>
          </div>
        </div>
        {reference && <p>The published reference reads the same Annex A-1 totals
          ({pesos.format(reference.house_php)} → {pesos.format(reference.senate_php)}, built {reference.builtAt.slice(0, 10)})
          and agrees with the printed project-annex total to the peso. Category counts differ by linking rules
          {' '}(see below).{' '}
          <a href={reference.page} target="_blank" rel="noreferrer">BetterGov FMR second-reading comparison</a>
        </p>}
      </section>

      {reference && <section className="panel">
        <h2>Why the counts differ</h2>
        <p>BetterGov pairs House and NEP rows into Senate annex lines before classifying, so more same-amount
          rows land as renamed ({count(reference.status.renamed.count)}) rather than as raw cut + insertion pairs,
          and restorations resolve closer to the NEP workbook ({count(reference.status.restored.count)} vs
          {' '}{count(totals.restored.count)} here). Raised / reduced also diverge because BetterGov keeps some
          realigned replacements inside amount-change buckets ({count(reference.status.raised.count)} raised /
          {' '}{count(reference.status.reduced.count)} reduced) while the local annex-row read keeps the printed
          {' '}{count(raw.raised.count)} / {count(raw.reduced.count)}.</p>
        <p>The DA worksheet uses a still stricter same-project rule (name + barangay + coordinates, with a short
          list of spelling precedents). Under that rule, about 197 title/coordinate revisions count as deleted + new,
          which inflates both removed and new relative to BetterGov while preserving the same −₱3.468B net.</p>
      </section>}

      {reference?.agencyStatement && <AgencyStatement annex={annex} raw={raw} />}
    </main>
  </div>
}

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    const load = async (path) => {
      const response = await fetch(path)
      if (!response.ok) throw new Error(`Could not load ${path}`)
      return response.json()
    }
    Promise.all([
      load('data/fmr/manifest.json'),
      load('data/fmr/projects.json'),
      load('data/fmr/senate-second-reading.json'),
    ]).then(([manifest, projects, secondReading]) =>
      setData({ manifest, projects, secondReading }))
      .catch(() => setError(true))
  }, [])

  if (error) {
    return <>
      <PageHeader program="fmr" section="summary" title="FMR Budget Change Summary"
        sub="House HB 10858 → Senate second reading · FY 2027 Annex A-1" />
      <main><p role="alert">The FMR ledger bundles could not be loaded.</p></main>
    </>
  }
  if (!data) {
    return <>
      <PageHeader program="fmr" section="summary" title="FMR Budget Change Summary"
        sub="House HB 10858 → Senate second reading · FY 2027 Annex A-1" />
      <main><p role="status">Loading ledger bundles…</p></main>
    </>
  }
  return <Summary data={data} />
}

createRoot(document.getElementById('app')).render(<App />)
