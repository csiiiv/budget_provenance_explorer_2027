import { useState } from 'react'
import { compactPesos } from './dpwhSummaryFormat.mjs'
import './budgetSummary.css'
import './dpwhSummary.css'
import { PageHeader } from './SiteHeader.jsx'
import { PdfPageLink } from './PdfPreviewModal.jsx'
import { classifyHouseSecondReading, houseSecondReadingCategories } from './dpwhSecondReading.mjs'

const money = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0,
})
const signedMoney = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0, signDisplay: 'exceptZero',
})
const statusLabels = Object.fromEntries(houseSecondReadingCategories.map(({ key, label }) => [key, label]))

function allocation(chain, stage) {
  if (stage === 'house') return chain.house?.amount_php ?? 0
  if (stage === 'scr') return chain.senate ? chain.senate.sv_php ?? 0 : chain.house?.amount_php ?? null
  return chain.secondReading ? chain.secondReading.sv_php ?? 0 : chain.house?.amount_php ?? null
}

export default function DpwhForeignAssisted({ chains, operations, sourcePdf }) {
  const [exact, setExact] = useState(false)
  const display = value => exact ? money.format(value) : compactPesos(value)
  const delta = value => exact ? signedMoney.format(value) : (value > 0 ? '+' : '') + compactPesos(value)
  const tone = value => value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  const projects = chains.filter(chain => chain.house?.kind === 'fap_project' || chain.secondReading?.is_fap)
  const totals = Object.fromEntries(['house', 'scr', 'secondReading'].map(stage =>
    [stage, projects.reduce((sum, chain) => sum + (allocation(chain, stage) ?? 0), 0)]))
  const statusCounts = new Map()
  for (const chain of projects) {
    const status = classifyHouseSecondReading(chain, operations)
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1)
  }

  return <div className="budget-summary dpwh-summary dpwh-fap">
    <PageHeader program="dpwh" section="foreign-assisted" title="DPWH Foreign Assisted Projects"
      sub="FY 2027 annual allocations · House → Senate Committee Report → Senate second reading" />
    <main>
      <section className="panel">
        <h2>Funding across budget stages</h2>
        <p>{projects.length.toLocaleString('en-PH')} projects
          {houseSecondReadingCategories.filter(({ key }) => statusCounts.has(key)).map(({ key, label }) =>
            <span key={key}> · {statusCounts.get(key)} {label.toLowerCase()}</span>)}
        </p>
        <div className="kpirow summary-kpis">
          {[
            ['House bill', totals.house, 'var(--house)'],
            ['Senate Committee Report', totals.scr, 'var(--senate)'],
            ['Senate second reading', totals.secondReading, 'var(--senate)'],
            ['Change from House', totals.secondReading - totals.house],
            ['Change from SCR', totals.secondReading - totals.scr],
          ].map(([label, value, color]) => <div className="kpi" key={label}>
            <div className="lab">{label}</div>
            <div className={'val summary-delta ' + (color ? '' : tone(value))} style={{ color }} title={money.format(value)}>
              {color ? display(value) : delta(value)}
            </div>
          </div>)}
        </div>
        <p>Amounts are annual project allocations in the retained budget records. An unlisted Senate entry carries the House amount forward. Status compares House with Senate second reading.</p>
      </section>
      <section className="panel">
        <div className="dpwh-table-toolbar">
          <h2>Project allocations and sources</h2>
          <label><input type="checkbox" checked={exact} onChange={event => setExact(event.target.checked)} /> Exact peso amounts</label>
        </div>
        <p className="summary-footnote">Select a project for the full title comparison. Hover amounts or enable exact pesos for the full figure.</p>
        <div className="tablewrap summary-table fap-table" tabIndex={0} role="region" aria-label="Foreign assisted project allocations">
          <table>
            <thead><tr>
              <th scope="col">Project</th><th scope="col">Status</th>
              <th scope="col" className="num">House bill</th>
              <th scope="col" className="num">SCR</th>
              <th scope="col" className="num">Senate second reading</th>
              <th scope="col" className="num">Change from House</th>
              <th scope="col" className="num">Change from SCR</th>
              <th scope="col">Source pages</th>
            </tr></thead>
            <tbody>{projects.map(chain => {
              const house = allocation(chain, 'house')
              const scr = allocation(chain, 'scr')
              const senate = allocation(chain, 'secondReading')
              const title = chain.secondReading?.senate_title || chain.house?.title ||
                chain.secondReading?.hb_title || chain.senate?.hb_title
              const query = new URLSearchParams({ q: chain.id })
              return <tr key={chain.id}>
                <td className="fap-project">
                  <a href={'./dpwh-titles.html?' + query}>{title}</a>
                </td>
                <td><span className={'st st-' + ({ raised: 'raised', reduced: 'reduced' }[classifyHouseSecondReading(chain, operations)] ?? 'unchanged')}>
                  {statusLabels[classifyHouseSecondReading(chain, operations)] ?? 'Needs review'}
                </span></td>
                <td className="num" title={money.format(house)}>{display(house)}</td>
                <td className="num" title={scr == null ? undefined : money.format(scr)}>{scr == null ? '—' : display(scr)}</td>
                <td className="num" title={senate == null ? undefined : money.format(senate)}>{senate == null ? '—' : display(senate)}</td>
                <td className={'num summary-delta ' + tone(senate - house)} title={senate == null ? undefined : signedMoney.format(senate - house)}>{senate == null ? '—' : delta(senate - house)}</td>
                <td className={'num summary-delta ' + tone(senate - scr)} title={senate == null || scr == null ? undefined : signedMoney.format(senate - scr)}>{senate == null || scr == null ? '—' : delta(senate - scr)}</td>
                <td className="fap-sources">
                  {chain.house?.pdf_page != null && <div>
                    <PdfPageLink docKey="hb3-ic" page={chain.house.pdf_page} title="House Vol. I-C, third reading">
                      House p. {chain.house.pdf_page}
                    </PdfPageLink>
                  </div>}
                  {chain.senate?.pdf_page != null && <div>
                    <PdfPageLink docKey="senate-a4" page={chain.senate.pdf_page} title="SCR Annex A-4">
                      SCR p. {chain.senate.pdf_page}
                    </PdfPageLink>
                  </div>}
                  {chain.secondReading?.pdf_page != null && <div>
                    <a href={sourcePdf + '#page=' + chain.secondReading.pdf_page} target="_blank" rel="noreferrer">
                      Second reading p. {chain.secondReading.pdf_page}
                    </a>
                  </div>}
                </td>
              </tr>
            })}</tbody>
          </table>
        </div>
      </section>
    </main>
  </div>
}
