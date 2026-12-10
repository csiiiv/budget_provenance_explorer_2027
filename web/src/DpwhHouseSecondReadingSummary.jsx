import { useState } from 'react'
import { compactPesos } from './dpwhSummaryFormat.mjs'
import './budgetSummary.css'
import './dpwhSummary.css'
import { PageHeader } from './SiteHeader.jsx'
import {
  houseSecondReadingCategories, houseSecondReadingFacet, scrChangeByProgram,
  scrTotalsByProgram, summarizeHouseSecondReading,
} from './dpwhSecondReading.mjs'

const currency = { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }
const pesos = new Intl.NumberFormat('en-PH', currency)
const signedPesos = new Intl.NumberFormat('en-PH', { ...currency, signDisplay: 'exceptZero' })
const count = value => value.toLocaleString('en-PH')
const recordsLink = label => './dpwh-titles.html?' + new URLSearchParams({
  [houseSecondReadingFacet.key]: label,
})

/** Attribute any residual so Increase + Decrease equals the printed net. */
function withResidual(inc, dec, net) {
  if (net == null) return { inc: null, dec: null, net: null }
  const linked = (inc || 0) + (dec || 0)
  const residual = net - linked
  return {
    inc: (inc || 0) + (residual > 0 ? residual : 0),
    dec: (dec || 0) + (residual < 0 ? residual : 0),
    net,
  }
}

function ChangeCells({ change, display, delta, tone, group }) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  if (!change || change.net == null) {
    return <>
      <td className={`num ${shade}`}>—</td>
      <td className={`num ${shade}`}>—</td>
      <td className={`num ${shade}`}>—</td>
    </>
  }
  return <>
    <td className={`num summary-delta ${shade} ${tone(change.inc)}`} title={signedPesos.format(change.inc)}>{delta(change.inc)}</td>
    <td className={`num summary-delta ${shade} ${tone(change.dec)}`} title={signedPesos.format(change.dec)}>{delta(change.dec)}</td>
    <td className={`num summary-delta ${shade} ${tone(change.net)}`} title={signedPesos.format(change.net)}>{delta(change.net)}</td>
  </>
}

function printedChangeHeader(label, group) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  return <th scope="col" className={`change-group-label ${shade}`} colSpan={3}>{label}</th>
}

function printedChangeSubheaders(group) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  return <>
    <th scope="col" className={`num ${shade}`}>Increase</th>
    <th scope="col" className={`num ${shade}`}>Decrease</th>
    <th scope="col" className={`num ${shade}`}>Net</th>
  </>
}

export default function HouseSecondReadingSummary({ annex, chains, operations, reference, sourcePdf, controls }) {
  const [exact, setExact] = useState(false)
  const display = value => exact ? pesos.format(value) : compactPesos(value)
  const delta = value => exact ? signedPesos.format(value) : (value > 0 ? '+' : '') + compactPesos(value)
  const tone = value => value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  const totals = summarizeHouseSecondReading(chains, operations)
  const { control, ids } = operations
  const listed = annex.projects.filter(row => ids.has(row.id))
  const houseResidual = control.gab_php - listed.reduce((sum, row) => sum + (row.gab_php ?? 0), 0)
  const senateResidual = control.sv_php - listed.reduce((sum, row) => sum + (row.sv_php ?? 0), 0)
  // Printed program totals: A-5 (second reading) components with SCR pesos
  // from the Annex A-4 committee-report components in budget_controls.
  // A-4 is amendments-only — when a control total is missing, carry House.
  const scrControls = new Map((controls?.components ?? []).map(component => [component.name, component]))
  const scrChanges = scrChangeByProgram(chains)
  const components = annex.headings
    .filter(heading => heading.kind === 'program' && heading.path?.length === 1 && heading.path[0] === 'OPERATIONS')
    .map(heading => {
      const linkedScr = scrControls.get(heading.name)?.senate_php
      const scr_php = linkedScr ?? heading.gab_php
      const vsScrNet = heading.sv_php - scr_php
      return {
        name: heading.name,
        house_php: heading.gab_php,
        senate_php: heading.sv_php,
        scr_php,
        scrLinked: linkedScr != null,
        pdf_page: heading.pdf_page,
        vsHouse: { inc: heading.inc_php || 0, dec: heading.dec_php || 0, net: heading.net_php ?? heading.sv_php - heading.gab_php },
        vsScr: { inc: null, dec: null, net: vsScrNet },
      }
    })
  // PAP-level categories: printed A-5 program headings whose names appear as
  // project rows (leaf PAPs; parent sub-program headings that roll up their
  // children are excluded). SCR from linked A-4 rows with the same PAP name;
  // when A-4 omits the PAP, carry the House amount.
  const papScr = scrTotalsByProgram(chains)
  const papNames = new Set(annex.projects.map(row => row.program).filter(Boolean))
  const papBest = new Map()
  for (const heading of annex.headings) {
    if (heading.kind !== 'program' || heading.path?.[0] !== 'OPERATIONS' || !papNames.has(heading.name)) continue
    const current = papBest.get(heading.name)
    if (!current || (heading.sv_php ?? 0) > (current.sv_php ?? 0)) papBest.set(heading.name, heading)
  }
  const paps = [...papBest.values()]
    .map(heading => {
      const scrLinked = papScr.has(heading.name)
      const scr_php = scrLinked ? papScr.get(heading.name) : (heading.gab_php ?? 0)
      const linked = scrChanges.get(heading.name)
      const vsScrNet = heading.sv_php - scr_php
      return {
        name: heading.name,
        component: heading.path[1],
        house_php: heading.gab_php,
        senate_php: heading.sv_php,
        scr_php,
        scrLinked,
        pdf_page: heading.pdf_page,
        vsHouse: { inc: heading.inc_php || 0, dec: heading.dec_php || 0, net: heading.net_php ?? heading.sv_php - heading.gab_php },
        vsScr: withResidual(linked?.inc || 0, linked?.dec || 0, vsScrNet),
      }
    })
    .filter(pap => pap.senate_php > 0)
    .sort((a, b) => b.senate_php - a.senate_php)
  // Group leaf PAPs under their Operations component; subtotals use the
  // printed component totals so they tally with the Program totals section.
  const componentControls = new Map(components.map(component => [component.name, component]))
  const papGroups = [...componentControls.keys()].map(component => ({
    component,
    rows: paps.filter(pap => pap.component === component),
  }))
  const componentTotals = new Map(papGroups.map(({ component, rows }) => {
    const printed = componentControls.get(component)
    const linked = rows.reduce((sum, pap) => {
      const raw = scrChanges.get(pap.name)
      return {
        withScr: sum.withScr + (pap.scrLinked ? 1 : 0),
        scrInc: sum.scrInc + (raw?.inc || 0),
        scrDec: sum.scrDec + (raw?.dec || 0),
      }
    }, { withScr: 0, scrInc: 0, scrDec: 0 })
    return [component, {
      house: printed.house_php,
      senate: printed.senate_php,
      scr: printed.scr_php,
      withScr: linked.withScr,
      vsHouse: printed.vsHouse,
      vsScr: withResidual(linked.scrInc, linked.scrDec, printed.vsScr?.net ?? null),
    }]
  }))
  // Fill program-level vs SCR Inc/Dec from the PAP groups under each component.
  for (const component of components) {
    const totals = componentTotals.get(component.name)
    if (totals?.vsScr) component.vsScr = totals.vsScr
  }
  const scrOperations = controls?.operations?.senate_php ?? control.gab_php
  const opsVsHouse = { inc: control.inc_php || 0, dec: control.dec_php || 0, net: control.net_php ?? control.sv_php - control.gab_php }
  const opsLinkedScr = papGroups.reduce((sum, { rows }) => {
    for (const pap of rows) {
      const raw = scrChanges.get(pap.name)
      sum.inc += raw?.inc || 0
      sum.dec += raw?.dec || 0
    }
    return sum
  }, { inc: 0, dec: 0 })
  const opsVsScr = withResidual(
    opsLinkedScr.inc,
    opsLinkedScr.dec,
    control.sv_php - scrOperations,
  )
  const statusGrand = Object.values(totals).reduce((sum, total) => ({
    count: sum.count + total.count,
    house: sum.house + total.house,
    scr: sum.scr + total.scr,
    withScr: sum.withScr + total.withScr,
    senate: sum.senate + total.senate,
    nep: sum.nep + total.nep,
    withNep: sum.withNep + total.withNep,
    nepDelta: sum.nepDelta + total.nepDelta,
  }), { count: 0, house: 0, scr: 0, withScr: 0, senate: 0, nep: 0, withNep: 0, nepDelta: 0 })

  return <div className="budget-summary dpwh-summary">
    <PageHeader program="dpwh" section="summary" title="DPWH Budget Change Summary"
      sub="House HB 10858 → Senate second reading · FY 2027 Annex A-5 Operations" />
    <main>
      <section className="panel">
        <h2>House to Senate second reading</h2>
        <div className="kpirow summary-kpis">
          {[
            ['House bill', control.gab_php, 'var(--house)'],
            ['Senate second reading', control.sv_php, 'var(--senate)'],
            ['Net change from House', control.sv_php - control.gab_php],
          ].map(([label, value, color]) => <div className="kpi" key={label}>
            <div className="lab">{label}</div>
            <div className={'val summary-delta ' + (color ? '' : tone(value))} style={{ color }} title={pesos.format(value)}>
              {color ? display(value) : delta(value)}
            </div>
            <div className="note">Operations · Annex A-5</div>
          </div>)}
        </div>
        <div className="dpwh-table-toolbar">
          <a href={`${sourcePdf}#page=${control.pdf_page}`} target="_blank" rel="noreferrer">Annex A-5 · p. {control.pdf_page}</a>
          <label><input type="checkbox" checked={exact} onChange={event => setExact(event.target.checked)} /> Exact peso amounts</label>
        </div>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="House to Senate second-reading summary">
          <table>
            <thead><tr>
              <th scope="col">Status</th><th scope="col" className="num">Records</th>
              <th scope="col" className="num">House bill</th><th scope="col" className="num">SCR</th>
              <th scope="col" className="num">Senate</th><th scope="col" className="num">vs House</th>
              <th scope="col" className="num">vs SCR</th>
              <th scope="col" className="num">Linked NEP</th>
              <th scope="col" className="num">vs linked NEP</th>
            </tr></thead>
            <tbody>{houseSecondReadingCategories.map(({ key, label, rule }) => {
              const total = totals[key]
              const scrDelta = total.senate - total.scr
              return <tr key={key}>
                <td className="status"><div className="summary-status">
                  <span className={'st st-' + ({ cut: 'cut', reduced: 'reduced', raised: 'raised', added: 'inserted', restored: 'reinstated', renamed: 'renamed' }[key] ?? 'unchanged')}>{label}</span>
                  <span className="summary-rule">{rule}</span>
                </div></td>
                <td className="num"><div className="summary-count-pair">
                  <a href={recordsLink(label)} aria-label={`View records for ${label.toLowerCase()}`}>{count(total.count)}</a>
                  {reference && <small><a href={`${reference.page}?view=projects&sv=${key}`} target="_blank" rel="noreferrer"
                    aria-label={`BetterGov records for ${label.toLowerCase()}`}>BetterGov {count(reference.status[key].count)}</a></small>}
                </div></td>
                <td className="num" title={pesos.format(total.house)}>{display(total.house)}</td>
                <td className="num" title={pesos.format(total.scr)}>
                  {display(total.scr)}
                  {total.withScr < total.count && <><br /><small>{count(total.withScr)} of {count(total.count)} in A-4</small></>}
                </td>
                <td className="num" title={pesos.format(total.senate)}>{display(total.senate)}</td>
                <td className={'num summary-delta ' + tone(total.senate - total.house)} title={signedPesos.format(total.senate - total.house)}>{delta(total.senate - total.house)}</td>
                <td className={'num summary-delta ' + tone(scrDelta)}
                  title={signedPesos.format(scrDelta)}>{delta(scrDelta)}</td>
                <td className="num" title={total.withNep ? pesos.format(total.nep) : undefined}>
                  {total.withNep ? display(total.nep) : '—'}
                  {total.withNep > 0 && total.withNep < total.count && <><br /><small>{count(total.withNep)} linked</small></>}
                </td>
                <td className={'num summary-delta ' + (total.withNep ? tone(total.nepDelta) : 'flat')}
                  title={total.withNep ? signedPesos.format(total.nepDelta) : undefined}>{total.withNep ? delta(total.nepDelta) : '—'}</td>
              </tr>
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Total</th>
                <td className="num"><strong>{count(statusGrand.count)}</strong></td>
                <td className="num" title={pesos.format(statusGrand.house)}>{display(statusGrand.house)}</td>
                <td className="num" title={pesos.format(statusGrand.scr)}>
                  {display(statusGrand.scr)}
                  {statusGrand.withScr < statusGrand.count && <><br /><small>{count(statusGrand.withScr)} of {count(statusGrand.count)} in A-4</small></>}
                </td>
                <td className="num" title={pesos.format(statusGrand.senate)}>{display(statusGrand.senate)}</td>
                <td className={'num summary-delta ' + tone(statusGrand.senate - statusGrand.house)}
                  title={signedPesos.format(statusGrand.senate - statusGrand.house)}>{delta(statusGrand.senate - statusGrand.house)}</td>
                <td className={'num summary-delta ' + tone(statusGrand.senate - statusGrand.scr)}
                  title={signedPesos.format(statusGrand.senate - statusGrand.scr)}>
                  {delta(statusGrand.senate - statusGrand.scr)}
                </td>
                <td className="num" title={statusGrand.withNep ? pesos.format(statusGrand.nep) : undefined}>
                  {statusGrand.withNep ? display(statusGrand.nep) : '—'}
                  {statusGrand.withNep > 0 && statusGrand.withNep < statusGrand.count && <><br /><small>{count(statusGrand.withNep)} linked</small></>}
                </td>
                <td className={'num summary-delta ' + (statusGrand.withNep ? tone(statusGrand.nepDelta) : 'flat')}
                  title={statusGrand.withNep ? signedPesos.format(statusGrand.nepDelta) : undefined}>{statusGrand.withNep ? delta(statusGrand.nepDelta) : '—'}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">Hover amounts or enable exact pesos for the full figure. Annex A-4 is
          amendments-only, so rows without an SCR amount carry the House figure for SCR and vs SCR.
          The small count under SCR is how many rows actually appear in A-4. NEP columns still use
          linked NEP amounts only.</p>
      </section>
      {components.length > 0 && <section className="panel">
        <h2>Program totals as printed</h2>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Program totals as printed">
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>Program</th>
                <th scope="col" className="num" rowSpan={2}>House bill</th>
                <th scope="col" className="num" rowSpan={2}>SCR</th>
                <th scope="col" className="num" rowSpan={2}>Senate</th>
                {printedChangeHeader('vs House', 'house')}
                {printedChangeHeader('vs SCR', 'scr')}
                <th scope="col" className="num" rowSpan={2}>PDF page</th>
              </tr>
              <tr>
                {printedChangeSubheaders('house')}
                {printedChangeSubheaders('scr')}
              </tr>
            </thead>
            <tbody>{components.map(component => <tr key={component.name}>
              <td><div className="summary-status">
                <span>{component.name}</span>
                <span className="summary-rule">Operations component · A-5 p. {component.pdf_page}</span>
              </div></td>
              <td className="num" title={pesos.format(component.house_php)}>{display(component.house_php)}</td>
              <td className="num" title={pesos.format(component.scr_php)}>
                {display(component.scr_php)}
                {!component.scrLinked && <><br /><small>carried House</small></>}
              </td>
              <td className="num" title={pesos.format(component.senate_php)}>{display(component.senate_php)}</td>
              <ChangeCells change={component.vsHouse} display={display} delta={delta} tone={tone} group="house" />
              <ChangeCells change={component.vsScr} display={display} delta={delta} tone={tone} group="scr" />
              <td><a href={`${sourcePdf}#page=${component.pdf_page}`} target="_blank" rel="noreferrer"
                aria-label={`Open Annex A-5 page ${component.pdf_page}`}>{component.pdf_page}</a></td>
            </tr>)}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Operations total</th>
                <td className="num" title={pesos.format(control.gab_php)}>{display(control.gab_php)}</td>
                <td className="num" title={pesos.format(scrOperations)}>{display(scrOperations)}</td>
                <td className="num" title={pesos.format(control.sv_php)}>{display(control.sv_php)}</td>
                <ChangeCells change={opsVsHouse} display={display} delta={delta} tone={tone} group="house" />
                <ChangeCells change={opsVsScr} display={display} delta={delta} tone={tone} group="scr" />
                <td><a href={`${sourcePdf}#page=${control.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-5 page ${control.pdf_page}`}>{control.pdf_page}</a></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">vs House Increase / Decrease / Net are the printed Annex A-5 columns.
          SCR uses the Annex A-4 printed component total when available; otherwise it carries House
          (A-4 is amendments-only). vs SCR Increase / Decrease come from SCR→2R project changes with
          House carry-forward where A-4 omitted the row (residual attributed so they sum to Net).</p>
      </section>}
      {paps.length > 0 && <section className="panel">
        <h2>PAP totals as printed</h2>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="PAP totals as printed">
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>PAP</th>
                <th scope="col" className="num" rowSpan={2}>House bill</th>
                <th scope="col" className="num" rowSpan={2}>SCR</th>
                <th scope="col" className="num" rowSpan={2}>Senate</th>
                {printedChangeHeader('vs House', 'house')}
                {printedChangeHeader('vs SCR', 'scr')}
                <th scope="col" className="num" rowSpan={2}>PDF page</th>
              </tr>
              <tr>
                {printedChangeSubheaders('house')}
                {printedChangeSubheaders('scr')}
              </tr>
            </thead>
            <tbody>{papGroups.flatMap(({ component, rows }) => [
              <tr className="summary-group" key={`component:${component}`}>
                <th scope="colgroup" colSpan={11}>{component}</th>
              </tr>,
              ...rows.map(pap => <tr key={pap.name}>
                <td><div className="summary-status"><span>{pap.name}</span></div></td>
                <td className="num" title={pesos.format(pap.house_php)}>{display(pap.house_php)}</td>
                <td className="num" title={pesos.format(pap.scr_php)}>
                  {display(pap.scr_php)}
                  {!pap.scrLinked && <><br /><small>carried House</small></>}
                </td>
                <td className="num" title={pesos.format(pap.senate_php)}>{display(pap.senate_php)}</td>
                <ChangeCells change={pap.vsHouse} display={display} delta={delta} tone={tone} group="house" />
                <ChangeCells change={pap.vsScr} display={display} delta={delta} tone={tone} group="scr" />
                <td><a href={`${sourcePdf}#page=${pap.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-5 page ${pap.pdf_page}`}>{pap.pdf_page}</a></td>
              </tr>),
              <tr className="summary-subtotal" key={`subtotal:${component}`}>
                <th scope="row">Subtotal — {component}</th>
                <td className="num" title={pesos.format(componentTotals.get(component).house)}>
                  {display(componentTotals.get(component).house)}
                </td>
                <td className="num" title={pesos.format(componentTotals.get(component).scr)}>
                  {display(componentTotals.get(component).scr)}
                  <br /><small>{count(componentTotals.get(component).withScr)} of {count(rows.length)} in A-4</small>
                </td>
                <td className="num" title={pesos.format(componentTotals.get(component).senate)}>
                  {display(componentTotals.get(component).senate)}
                </td>
                <ChangeCells change={componentTotals.get(component).vsHouse} display={display} delta={delta} tone={tone} group="house" />
                <ChangeCells change={componentTotals.get(component).vsScr} display={display} delta={delta} tone={tone} group="scr" />
                <td></td>
              </tr>,
            ])}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Operations total</th>
                <td className="num" title={pesos.format(control.gab_php)}>{display(control.gab_php)}</td>
                <td className="num" title={pesos.format(scrOperations)}>{display(scrOperations)}</td>
                <td className="num" title={pesos.format(control.sv_php)}>{display(control.sv_php)}</td>
                <ChangeCells change={opsVsHouse} display={display} delta={delta} tone={tone} group="house" />
                <ChangeCells change={opsVsScr} display={display} delta={delta} tone={tone} group="scr" />
                <td><a href={`${sourcePdf}#page=${control.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-5 page ${control.pdf_page}`}>{control.pdf_page}</a></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">Leaf PAP headings only — sub-program headings that roll up child PAPs are
          excluded to avoid double counting. Annex A-4 is amendments-only, so PAPs without an A-4 row
          carry the House amount for SCR (marked “carried House”). vs SCR uses that baseline.
          Subtotals and the Operations total tally with the Program totals section on House and Senate.</p>
      </section>}
      <section className="panel">
        <h2>Coverage and corroboration</h2>
        <p>The printed Operations totals leave a balance of {pesos.format(houseResidual)} in the House bill
          {' '}and {pesos.format(senateResidual)} in the Senate after subtracting the listed allocation rows.
          Local untouched rows contain {pesos.format(totals.untouched.house)} in House allocations.
        </p>
        {reference && <p>The published reference uses the same Annex A-5 PDF and agrees with the printed Operations totals.
          {' '}{count(totals.restored.count)} restorations are linked using BetterGov’s pairings after verifying both local source rows.
          Differences in the record counts remain visible.{' '}
          <a href={reference.page} target="_blank" rel="noreferrer">BetterGov DPWH second-reading comparison</a>
        </p>}
      </section>
      {reference && <details className="panel dpwh-summary-notes">
        <summary>Why the counts differ</summary>
        <p>BetterGov combines the two Guagua drainage-road entries into one unchanged allocation. Annex A-5 prints
          a raise and a cut on <a href={`${sourcePdf}#page=129`} target="_blank" rel="noreferrer">page 129</a>.
          BetterGov also combines two Poblacion West building entries into one reduction. The annex prints a cut
          and a rename on <a href={`${sourcePdf}#page=230`} target="_blank" rel="noreferrer">pages 230–231</a>.
          Both groupings preserve the same funding totals.
        </p>
        <p>Six reviewed House links and the Guagua group reconcile the previously unmatched House amounts.
          One local untouched record remains above BetterGov’s count because the House ledger lists two Banga Pantar
          allocations that BetterGov groups together. The NEP-only count differs by one because the local Nagerong
          road link pairs records with different segment limits and remains under review.
        </p>
      </details>}
    </main>
  </div>
}
