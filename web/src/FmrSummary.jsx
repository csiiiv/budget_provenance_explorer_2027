import RecordsLink, { AllocationCell } from './SummaryRecords.jsx'
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import {
  attachSecondReading, fmrSecondReadingCategories,
  fmrSecondReadingFacet, summarizeFmrAnnexRows, summarizeFmrSecondReading,
} from './fmrSecondReading.mjs'
import {
  attachBicam, bicamOutcomeCategories, bicamOutcomeFacet, bicamDeltaLabels,
  summarizeBicam, bicamOutcomeComparisons, bicamComparisonRows,
  summarizeBicamComparisonSplit,
} from './fmrBicam.mjs'
import betterGovReference from './fmrSecondReadingReference.json'
import sourcePdf from '../../senate_2nd_reading/Annex A-1. DA- Details of Farm-to-Market Roads.pdf?url'
import bicamPdf from '../../BICAM/FMR/data/FMR FY 2027.pdf?url'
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
const bicamRecordsLink = label => './FMR-titles.html?' + new URLSearchParams({
  [bicamOutcomeFacet.key]: label,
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

function BicamOutcomeTable({ bicam }) {
  const rows = useMemo(() => bicamComparisonRows(bicam?.rows), [bicam])
  const splitTotals = useMemo(() => summarizeBicamComparisonSplit(rows), [rows])
  const cats = bicamOutcomeComparisons
    .map(base => ({
      ...base,
      retained: splitTotals[base.key + '_senate_retained'] || { count: 0, house: 0, bicam: 0 },
      senateCut: splitTotals[base.key + '_senate_cut'] || { count: 0, house: 0, bicam: 0 },
    }))
    .map(base => ({
      ...base,
      total: {
        count: base.retained.count + base.senateCut.count,
        house: base.retained.house + base.senateCut.house,
        bicam: base.retained.bicam + base.senateCut.bicam,
      },
    }))
    .filter(base => base.total.count > 0)
  const grand = useMemo(() => cats.reduce((sum, base) => ({
    count: sum.count + base.total.count,
    house: sum.house + base.total.house,
    bicam: sum.bicam + base.total.bicam,
  }), { count: 0, house: 0, bicam: 0 }), [cats])

  const grandRetained = useMemo(() => cats.reduce((sum, base) => ({
    count: sum.count + base.retained.count,
    house: sum.house + base.retained.house,
    bicam: sum.bicam + base.retained.bicam,
  }), { count: 0, house: 0, bicam: 0 }), [cats])
  const grandCut = useMemo(() => cats.reduce((sum, base) => ({
    count: sum.count + base.senateCut.count,
    house: sum.house + base.senateCut.house,
    bicam: sum.bicam + base.senateCut.bicam,
  }), { count: 0, house: 0, bicam: 0 }), [cats])

  // Always emit exactly 4 cells (Records · House · BICAM · Δ) so every row
  // keeps the 10-column grid; .split-group marks group starts for borders.
  const splitCell = (total) => {
    if (!total.count) return <>
      <td className="num split-group"><span className="allocation-empty">0</span></td>
      <td className="num" /><td className="num" /><td className="num" />
    </>
    const d = total.bicam - total.house
    return <>
      <td className="num split-group">{count(total.count)}</td>
      <td className="num" title={total.house ? pesos.format(total.house) : undefined}>
        {total.house ? compact(total.house) : '—'}
      </td>
      <td className="num" title={total.bicam ? pesos.format(total.bicam) : undefined}>
        {total.bicam ? compact(total.bicam) : '—'}
      </td>
      <td className={`num summary-delta ${deltaClass(d)}`}
        title={pesos.format(d)}>{signedCompact(d)}</td>
    </>
  }

  return <section className="panel">
    <h2>House to BICAM comparison</h2>
    <p className="summary-lead">
      Same method as the House→Senate table: every printed line gets one (House ₱, BICAM ₱)
      pair — realignment replacements borrow the paired cut&rsquo;s House amount.
      Each outcome is split by whether the <strong>Senate retained</strong> the line
      (second reading funded it, <code>sv&nbsp;&gt;&nbsp;0</code>) or had cut it.
      {' '}<a href="./FMR-bicam.html">Open BICAM annex explorer</a>
    </p>
    <div className="tablewrap summary-table" tabIndex={0} role="region"
      aria-label="House to BICAM comparison summary">
      <table>
        <thead><tr>
          <th scope="col" rowSpan={2} className="row-label">Status</th>
          <th scope="colgroup" colSpan={4} className="split-group group-label group-retained">Senate retained</th>
          <th scope="colgroup" colSpan={4} className="split-group group-label group-cut">Senate cut</th>
          <th scope="col" rowSpan={2} className="num">vs House</th>
        </tr>
        <tr>
          <th scope="col" className="num split-group">Records</th>
          <th scope="col" className="num">House</th>
          <th scope="col" className="num">BICAM</th>
          <th scope="col" className="num">Δ</th>
          <th scope="col" className="num split-group">Records</th>
          <th scope="col" className="num">House</th>
          <th scope="col" className="num">BICAM</th>
          <th scope="col" className="num">Δ</th>
        </tr></thead>
        <tbody>{cats.map(base => {
          const total = base.total
          const d = total.bicam - total.house
          return <tr key={base.key}>
            <td className="status">
              <div className="summary-status">
                <span className={`st st-${base.tone}`}>{base.label}</span>
                <span className="summary-rule">{base.rule}</span>
              </div>
            </td>
            {splitCell(base.retained)}
            {splitCell(base.senateCut)}
            <td className={`num summary-delta ${deltaClass(d)}`}
              title={pesos.format(d)}>{signedCompact(d)}</td>
          </tr>
        })}</tbody>
        <tfoot>
          <tr className="summary-total">
            <th scope="row">Total</th>
            {splitCell(grandRetained)}
            {splitCell(grandCut)}
            <td className={`num summary-delta ${deltaClass(grand.bicam - grand.house)}`}
              title={pesos.format(grand.bicam - grand.house)}>
              {signedCompact(grand.bicam - grand.house)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
    <p className="summary-footnote">
      Senate retained = the Senate second reading funded the same identity (presence code
      SGAB&nbsp;=&nbsp;<code>Y</code>); Senate cut = the Senate zeroed or dropped it, so the
      BICAM outcome was decided in conference. Removed counts zeroed/dropped FROM lines;
      Realigned borrows the paired cut&rsquo;s House amount; No amount shown are dash rows.
      Absorbed cut halves are counted once with their replacement.
    </p>
  </section>
}

function BicamPresence({ bicam, chains }) {
  const primary = useMemo(
    () => (bicam?.rows || []).filter(row => row.role !== 'absorbed_cut'),
    [bicam],
  )
  // Prefer summing the annex primary rows (complete) over chain attachment
  // (which may omit absorbed-only or unmatched edges).
  const totals = useMemo(() => {
    const fromChains = summarizeBicam(chains)
    const fromRows = Object.fromEntries(bicamOutcomeCategories.map(({ key }) =>
      [key, { count: 0, house: 0, bicam: 0 }]))
    for (const row of primary) {
      const key = row.presence || row.outcome
      if (!fromRows[key]) continue
      fromRows[key].count += 1
      fromRows[key].house += row.from_php || 0
      fromRows[key].bicam += row.to_php || 0
    }
    // Prefer row sums when they cover the pattern; else chain attachment
    return Object.fromEntries(bicamOutcomeCategories.map(({ key }) => {
      const row = fromRows[key]
      const chain = fromChains[key] || { count: 0, house: 0, bicam: 0 }
      return [key, row.count ? row : chain]
    }))
  }, [chains, primary])
  const national = bicam?.national
  const deltas = bicam?.summary?.deltas || {}
  const cats = bicamOutcomeCategories.filter(({ key }) => (totals[key]?.count || 0) > 0)
  const fromPhp = national?.from_php
    ?? primary.reduce((sum, row) => sum + (row.from_php || 0), 0)
  const toPhp = national?.to_php
    ?? primary.reduce((sum, row) => sum + (row.to_php || 0), 0)
  const regions = bicam?.regions || []

  return <>
    <section className="panel">
      <h2>NEP → HGAB → SGAB → BICAM</h2>
      <p className="summary-lead">
        Conference annex presence path for each project
        {' '}(<code>Y</code>=funded, <code>n</code>=absent/zeroed).
        Printed national total{' '}
        <strong>{pesos.format(fromPhp)} → {pesos.format(toPhp)}</strong>
        {' '}({signedCompact(toPhp - fromPhp)}).
        {' '}<a href="./FMR-bicam.html">Open BICAM annex explorer</a>
        {' · '}<a href={`${bicamPdf}#page=${national?.pdf_page || 1}`} target="_blank" rel="noreferrer">
          Open BICAM PDF
        </a>
      </p>
      <div className="kpirow summary-kpis">
        <div className="kpi">
          <div className="lab">House (FROM)</div>
          <div className="val" style={{ color: 'var(--house)' }}>{pesos.format(fromPhp)}</div>
          <div className="note">{compact(fromPhp)} HGAB baseline</div>
        </div>
        <div className="kpi">
          <div className="lab">BICAM (TO)</div>
          <div className="val" style={{ color: 'var(--senate)' }}>{pesos.format(toPhp)}</div>
          <div className="note">{compact(toPhp)} conference approved</div>
        </div>
        <div className="kpi">
          <div className="lab">vs House</div>
          <div className={`val ${deltaClass(toPhp - fromPhp)}`}>
            {(toPhp - fromPhp > 0 ? '+' : '') + pesos.format(toPhp - fromPhp)}
          </div>
          <div className="note">{signedCompact(toPhp - fromPhp)}</div>
        </div>
        <div className="kpi">
          <div className="lab">Primary lines</div>
          <div className="val">{count(primary.length)}</div>
          <div className="note">{count(bicam?.summary?.absorbed_cuts || 0)} absorbed realign cuts</div>
        </div>
        <div className="kpi">
          <div className="lab">House→BICAM deltas</div>
          <div className="val">{count((deltas.kept || 0) + (deltas.renamed || 0) + (deltas.repriced || 0))}</div>
          <div className="note">
            kept {count(deltas.kept || 0)} · renamed {count(deltas.renamed || 0)} · repriced {count(deltas.repriced || 0)}
          </div>
        </div>
      </div>

      <div className="tablewrap summary-table" tabIndex={0} role="region"
        aria-label="NEP House Senate BICAM presence summary">
        <table>
          <thead><tr>
            <th scope="col" className="row-label">Path</th>
            <th scope="col" className="num">Records</th>
            <th scope="col" className="num">House ₱</th>
            <th scope="col" className="num">BICAM ₱</th>
            <th scope="col" className="num">vs House</th>
            <th scope="col" className="row-label">Rule</th>
          </tr></thead>
          <tbody>{cats.map(({ key, label, rule, tone }) => {
            const total = totals[key] || { count: 0, house: 0, bicam: 0 }
            const d = total.bicam - total.house
            return <tr key={key}>
              <td className="status">
                <div className="summary-status">
                  <span className={`st st-${tone}`}><code>{key}</code> {label}</span>
                  <span className="summary-rule">{rule}</span>
                </div>
              </td>
              <td className="num">
                <a href={bicamRecordsLink(label)} aria-label={`View records for ${label}`}>
                  {count(total.count)}
                </a>
              </td>
              <td className="num" title={total.house ? pesos.format(total.house) : undefined}>
                {total.house ? compact(total.house) : '—'}
              </td>
              <td className="num" title={total.bicam ? pesos.format(total.bicam) : undefined}>
                {total.bicam ? compact(total.bicam) : '—'}
              </td>
              <td className={`num summary-delta ${deltaClass(d)}`}
                title={pesos.format(d)}>{signedCompact(d)}</td>
              <td className="muted">{rule}</td>
            </tr>
          })}</tbody>
          <tfoot>
            <tr className="summary-total">
              <th scope="row">Total (primary)</th>
              <td className="num"><strong>{count(primary.length)}</strong></td>
              <td className="num" title={pesos.format(fromPhp)}>{compact(fromPhp)}</td>
              <td className="num" title={pesos.format(toPhp)}>{compact(toPhp)}</td>
              <td className={`num summary-delta ${deltaClass(toPhp - fromPhp)}`}
                title={pesos.format(toPhp - fromPhp)}>
                {signedCompact(toPhp - fromPhp)}
              </td>
              <td className="muted">Absorbed cut halves excluded</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="summary-footnote">
        Path letters are NEP · HGAB · SGAB · BICAM. House→BICAM title/amount changes are recorded as
        deltas ({Object.entries(deltas).map(([k, v]) => `${bicamDeltaLabels[k] || k} ${count(v)}`).join(' · ') || '—'})
        when both stages fund the same identity (same-row or via realign).
      </p>
    </section>

    <BicamOutcomeTable bicam={bicam} />

    {regions.length > 0 && <section className="panel">
      <h2>BICAM regional totals as printed</h2>
      <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="BICAM regional totals">
        <table>
          <thead><tr>
            <th scope="col" className="row-label">Region</th>
            <th scope="col" className="num">FROM (House)</th>
            <th scope="col" className="num">TO (BICAM)</th>
            <th scope="col" className="num">vs House</th>
            <th scope="col" className="row-label">PDF page</th>
          </tr></thead>
          <tbody>{regions.map(row => {
            const d = (row.to_php || 0) - (row.from_php || 0)
            return <tr key={row.name}>
              <td>{row.name}</td>
              <td className="num" title={pesos.format(row.from_php)}>{compact(row.from_php)}</td>
              <td className="num" title={pesos.format(row.to_php)}>{compact(row.to_php)}</td>
              <td className={`num summary-delta ${deltaClass(d)}`} title={pesos.format(d)}>
                {signedCompact(d)}
              </td>
              <td><a href={`${bicamPdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
                aria-label={`Open BICAM annex page ${row.pdf_page}`}>{row.pdf_page}</a></td>
            </tr>
          })}</tbody>
          <tfoot>
            <tr className="summary-total">
              <th scope="row">National</th>
              <td className="num" title={pesos.format(fromPhp)}>{compact(fromPhp)}</td>
              <td className="num" title={pesos.format(toPhp)}>{compact(toPhp)}</td>
              <td className={`num summary-delta ${deltaClass(toPhp - fromPhp)}`}
                title={pesos.format(toPhp - fromPhp)}>
                {signedCompact(toPhp - fromPhp)}
              </td>
              <td><a href={`${bicamPdf}#page=133`} target="_blank" rel="noreferrer">133</a></td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>}
  </>
}

function Summary({ data }) {
  const annex = data.secondReading
  const chains = useMemo(() => {
    const with2r = attachSecondReading(data, { includeOrphans: true })
    return data.bicam?.rows
      ? attachBicam(with2r, data.bicam.rows, { includeOrphans: true })
      : with2r
  }, [data])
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
    houseCount: sum.houseCount + total.houseCount,
    senateCount: sum.senateCount + total.senateCount,
    count: sum.count + total.count,
    house: sum.house + total.house,
    scr: sum.scr + total.scr,
    withScr: sum.withScr + total.withScr,
    senate: sum.senate + total.senate,
    nep: sum.nep + total.nep,
    withNep: sum.withNep + total.withNep,
    nepDelta: sum.nepDelta + total.nepDelta,
  }), { houseCount: 0, senateCount: 0, count: 0, house: 0, scr: 0, withScr: 0, senate: 0, nep: 0, withNep: 0, nepDelta: 0 }), [totals])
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
            <div className="note">{count(totals.cut.count)} removals · {count(cutRows.length)} raw zeroed rows</div>
          </div>
        </div>

        <div className="tablewrap summary-table" tabIndex={0} role="region"
          aria-label="House to Senate second-reading summary">
          <table>
            <thead><tr>
              <th scope="col" className="row-label">Status</th>
              <th scope="col" className="num">Records</th>
              <th scope="col" className="num">HGAB baseline</th>
              <th scope="col" className="num">SCR</th>
              <th scope="col" className="num">SGAB outcome</th>
              <th scope="col" className="num">vs House</th>
              <th scope="col" className="num">vs SCR</th>
              <th scope="col" className="num">Linked NEP</th>
              <th scope="col" className="num">vs NEP</th>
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
                    <RecordsLink program="fmr" status={key} label={label} bundle={{ chains }} href={recordsLink(label)} aria-label={`View records for ${label.toLowerCase()}`}>
                      {count(total.count)}
                    </RecordsLink>
                    {reference && <small>{external
                      ? <a href={`${reference.page}?view=projects&sv=${key}`}
                          target="_blank" rel="noreferrer"
                          aria-label={`BetterGov records for ${label.toLowerCase()}`}>
                          BetterGov {count(external.count)}
                        </a>
                      : 'BetterGov —'}</small>}
                  </div>
                </td>
                <AllocationCell program="fmr" stage="house" status={key} label={label}
                  entry={total} bundle={{ chains }} format={compact} />
                <td className="num" title={total.withScr ? pesos.format(total.scr) : undefined}>
                  {total.withScr ? compact(total.scr) : '—'}
                  {total.withScr > 0 && total.withScr < total.count && <>
                    <br /><small>{count(total.withScr)} linked</small>
                  </>}
                </td>
                <AllocationCell program="fmr" stage="senate" status={key} label={label}
                  entry={total} bundle={{ chains }} format={compact} />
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
                <AllocationCell program="fmr" stage="house" label="Total"
                  entry={statusGrand} bundle={{ chains }} format={compact} />
                <td className="num" title={statusGrand.withScr ? pesos.format(statusGrand.scr) : undefined}>
                  {statusGrand.withScr ? compact(statusGrand.scr) : '—'}
                  {statusGrand.withScr > 0 && statusGrand.withScr < statusGrand.count && <>
                    <br /><small>{count(statusGrand.withScr)} linked</small>
                  </>}
                </td>
                <AllocationCell program="fmr" stage="senate" label="Total"
                  entry={statusGrand} bundle={{ chains }} format={compact} />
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
              <th scope="col" className="row-label">Region</th>
              <th scope="col" className="num">House bill</th>
              <th scope="col" className="num">SCR</th>
              <th scope="col" className="num">Senate</th>
              <th scope="col" className="num">vs House</th>
              <th scope="col" className="num">vs SCR</th>
              <th scope="col" className="row-label">PDF page</th>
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
        <aside className="summary-note" aria-label="Regional and status reconciliation">
          <p>The printed regional totals are <strong>{compact(regionGrand.house)} → {compact(regionGrand.senate)}</strong>.
            {regionGrand.house === statusGrand.house && regionGrand.senate === statusGrand.senate
              ? ' Both amounts match the classified records.'
              : ' Compare these amounts with the linked totals in the status table.'}</p>
          <p>For {count(totals.realigned.count)} realignments and {count(totals.possible_edit.count)} possible edits, the annex prints a House cut and a separate
            funded replacement. The status table counts each pair once, using the original House amount
            and the funded Senate amount.</p>
        </aside>
      </section>

      {data.bicam && <BicamPresence bicam={data.bicam} chains={chains} />}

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
        <p>The local summary groups {count(totals.realigned.count)} documented House cut and replacement
          pairs under Realigned. BetterGov distributes such pairs across categories including renamed,
          raised and reduced. The raw annex counts above still reflect the separately printed rows.</p>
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
      load('data/fmr/bicam.json').catch(() => null),
    ]).then(([manifest, projects, secondReading, bicam]) =>
      setData({ manifest, projects, secondReading, bicam }))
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
