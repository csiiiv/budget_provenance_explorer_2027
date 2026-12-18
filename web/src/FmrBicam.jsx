import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { fmtBudget, fmtM } from './lib.jsx'
import { bicamOutcomeCategories, bicamOutcomeLabels, bicamDeltaLabels } from './fmrBicam.mjs'
import sourcePdf from '../../BICAM/FMR/data/FMR FY 2027.pdf?url'
import './styles.css'

const dataUrl = './data/fmr/bicam.json'
const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0,
})
const signedPesos = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0, signDisplay: 'exceptZero',
})

function Description({ title, coordinates }) {
  const text = title && title !== 'nan' ? title : null
  return <>{text || '—'}{(coordinates || []).map((line, i) => <div key={i}><small>{line}</small></div>)}</>
}

const TONE = {
  restated: 'var(--text)', reinstated: 'var(--reinstated)', cut: 'var(--cut)',
  inserted: 'var(--house)', renamed: 'var(--renamed)', raised: 'var(--raised)',
  none: 'var(--dim)',
}
const toneOf = (key) => TONE[bicamOutcomeCategories.find(c => c.key === key)?.tone] || 'var(--dim)'

function OutcomePill({ outcome }) {
  return <span className="st act-pill" style={{ color: toneOf(outcome) }}>
    <code style={{ marginRight: 6 }}>{outcome}</code>
    {bicamOutcomeLabels[outcome] || outcome}
  </span>
}

function Kpis({ data }) {
  const s = data.summary
  const p = s.presence || s.outcomes || {}
  const national = data.national
  const house = national?.from_php ?? s.from_total_php
  const bicam = national?.to_php ?? s.to_total_php
  const delta = bicam - house
  const restored = (p.YYnY || 0) + (p.nYnY || 0) + (p.YnYY || 0) + (p.YnnY || 0)
  const cutByBicam = (p.YYYn || 0) + (p.nYYn || 0) + (p.nnYn || 0)
  const cutBoth = (p.YYnn || 0) + (p.nYnn || 0)
  const inserts = (p.nnYY || 0) + (p.nnnY || 0)
  return <div className="kpirow">
    <div className="kpi"><div className="lab">House bill (FROM)</div>
      <div className="val" style={{ color: 'var(--house)' }}>{fmtM(house / 1e6)}</div>
      <div className="note">964 House roads · baseline of the annex</div></div>
    <div className="kpi"><div className="lab">BICAM (TO)</div>
      <div className="val" style={{ color: 'var(--senate)' }}>{fmtM(bicam / 1e6)}</div>
      <div className="note">892 funded lines · signed 17 Dec 2026</div></div>
    <div className="kpi"><div className="lab">BICAM vs House</div>
      <div className="val" style={{ color: delta < 0 ? 'var(--cut)' : 'var(--raised)' }}>
        {(delta < 0 ? '−' : '+') + fmtM(Math.abs(delta) / 1e6).replace('₱', '')}
      </div>
      <div className="note">conference compromise lands between the chambers</div></div>
    <div className="kpi"><div className="lab">Restored after cuts</div>
      <div className="val">{restored}</div>
      <div className="note">YYnY · nYnY · YnYY · YnnY</div></div>
    <div className="kpi"><div className="lab">Cuts</div>
      <div className="val" style={{ color: 'var(--cut)' }}>{cutByBicam}</div>
      <div className="note">by BICAM alone · another {cutBoth.toLocaleString()} Senate+BICAM</div></div>
    <div className="kpi"><div className="lab">Insertions</div>
      <div className="val" style={{ color: 'var(--house)' }}>{inserts}</div>
      <div className="note">Senate kept (nnYY) + new at BICAM (nnnY)</div></div>
  </div>
}

function OutcomeSummary({ data }) {
  const totals = useMemo(() => {
    const map = new Map()
    for (const row of data.rows) {
      if (row.role === 'absorbed_cut') continue
      const key = row.presence || row.outcome
      const entry = map.get(key) || { count: 0, house: 0, bicam: 0, deltas: {} }
      entry.count += 1
      entry.house += row.from_php || 0
      entry.bicam += row.to_php || 0
      if (row.delta) entry.deltas[row.delta] = (entry.deltas[row.delta] || 0) + 1
      map.set(key, entry)
    }
    return map
  }, [data])
  const cats = bicamOutcomeCategories.filter(c => totals.has(c.key))
  const deltas = data.summary?.deltas || {}
  return <section className="panel">
    <h2>NEP → HGAB → SGAB → BICAM presence</h2>
    <p>Each primary line is a 4-char path (<code>Y</code>=funded, <code>n</code>=absent/zeroed).
      House→BICAM delta when both fund: kept {deltas.kept || 0} · renamed {deltas.renamed || 0} · repriced {deltas.repriced || 0}.
      {' '}{data.summary?.absorbed_cuts || 0} cut halves of realign pairs are absorbed into the insert.</p>
    <div className="tablewrap" tabIndex={0} role="region" aria-label="Presence outcome summary">
      <table>
        <thead><tr>
          <th scope="col">Path</th><th scope="col" className="num">Lines</th>
          <th scope="col" className="num">House ₱</th><th scope="col" className="num">BICAM ₱</th>
          <th scope="col">Delta split</th><th scope="col">Rule</th>
        </tr></thead>
        <tbody>{cats.map(({ key, rule }) => {
          const t = totals.get(key)
          const deltaText = Object.entries(t.deltas)
            .map(([d, n]) => `${bicamDeltaLabels[d] || d} ${n}`).join(' · ') || '—'
          return <tr key={key}>
            <th scope="row" style={{ position: 'static' }}><OutcomePill outcome={key} /></th>
            <td className="num">{t.count.toLocaleString()}</td>
            <td className="num">{t.house ? pesos.format(t.house) : '—'}</td>
            <td className="num">{t.bicam ? pesos.format(t.bicam) : '—'}</td>
            <td className="muted">{deltaText}</td>
            <td className="muted">{rule}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
  </section>
}

function RegionTable({ data }) {
  const regions = data.regions || []
  return <section className="panel">
    <h2>Regional rollups as printed</h2>
    <p>Every regional control ties to the sum of its detail lines (validated).</p>
    <div className="tablewrap" tabIndex={0} role="region" aria-label="Regional rollups">
      <table>
        <thead><tr>
          <th scope="col">Region</th><th scope="col" className="num">FROM (House)</th>
          <th scope="col" className="num">Increase</th><th scope="col" className="num">Decrease</th>
          <th scope="col" className="num">TO (BICAM)</th><th scope="col" className="num">Net</th>
          <th scope="col">PDF page</th>
        </tr></thead>
        <tbody>{regions.map(r => <tr key={r.name}>
          <th scope="row" style={{ position: 'static' }}>{r.name}</th>
          <td className="num">{pesos.format(r.from_php)}</td>
          <td className="num">{r.inc_php ? signedPesos.format(r.inc_php) : '—'}</td>
          <td className="num">{r.dec_php ? signedPesos.format(r.dec_php) : '—'}</td>
          <td className="num">{pesos.format(r.to_php)}</td>
          <td className="num">{signedPesos.format((r.to_php || 0) - (r.from_php || 0))}</td>
          <td><a href={`${sourcePdf}#page=${r.pdf_page}`} target="_blank" rel="noreferrer"
            aria-label={`Open annex page ${r.pdf_page}`}>{r.pdf_page}</a></td>
        </tr>)}</tbody>
        <tfoot><tr>
          <th scope="row">NATIONAL</th>
          <td className="num">{pesos.format(data.national.from_php)}</td>
          <td className="num">{signedPesos.format(data.national.inc_php)}</td>
          <td className="num">{signedPesos.format(data.national.dec_php)}</td>
          <td className="num">{pesos.format(data.national.to_php)}</td>
          <td className="num">{signedPesos.format(data.national.to_php - data.national.from_php)}</td>
          <td><a href={`${sourcePdf}#page=133`} target="_blank" rel="noreferrer">133</a></td>
        </tr></tfoot>
      </table>
    </div>
  </section>
}

function LineTable({ data }) {
  const [region, setRegion] = useState('')
  const [outcome, setOutcome] = useState('')
  const [query, setQuery] = useState('')
  const regions = [...new Set(data.rows.map(r => r.region))]
  const search = query.trim().toLocaleLowerCase()
  const primary = data.rows.filter(row => row.role !== 'absorbed_cut')
  const rows = primary.filter(row =>
    (!region || row.region === region) &&
    (!outcome || (row.presence || row.outcome) === outcome) &&
    (!search || [row.from_title, row.to_title, row.line_id, row.presence]
      .some(t => (t || '').toLocaleLowerCase().includes(search))))
  return <section className="panel">
    <h2>Annex detail lines</h2>
    <div className="filters">
      <label> Region <select value={region} onChange={e => setRegion(e.target.value)}>
        <option value="">All regions</option>
        {regions.map(r => <option key={r}>{r}</option>)}
      </select></label>{' '}
      <label> Presence <select value={outcome} onChange={e => setOutcome(e.target.value)}>
        <option value="">All paths</option>
        {bicamOutcomeCategories.map(({ key, label }) =>
          <option key={key} value={key}>{key} · {label}</option>)}
      </select></label>{' '}
      <label> Search <input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
    </div>
    <p role="status">{rows.length.toLocaleString()} of {primary.length.toLocaleString()} primary lines</p>
    {rows.length > 0 && <div className="tablewrap title-compare" tabIndex={0} role="region" aria-label="Bicam annex lines">
      <table>
        <thead><tr>
          <th scope="col">Line</th><th scope="col">Path</th><th scope="col">Delta</th>
          <th scope="col">FROM description (House)</th><th scope="col">TO description (BICAM)</th>
          <th scope="col">FROM ₱</th><th scope="col">TO ₱</th><th scope="col">Net ₱</th>
          <th scope="col">Page</th>
        </tr></thead>
        <tbody>{rows.slice(0, 800).map(row => <tr key={row.id}>
          <td className="muted">{row.line_id}</td>
          <td><OutcomePill outcome={row.presence || row.outcome} /></td>
          <td className="muted">{row.delta
            ? `${bicamDeltaLabels[row.delta] || row.delta}${row.delta_mechanism === 'via_realign' ? ' · realign' : ''}`
            : '—'}</td>
          <td className="title-col"><Description title={row.from_title} coordinates={row.from_coords} /></td>
          <td className="title-col"><Description title={row.to_title} coordinates={row.to_coords} /></td>
          <td className="num">{row.from_php != null ? pesos.format(row.from_php) : '—'}</td>
          <td className="num">{row.to_php != null ? pesos.format(row.to_php) : '—'}</td>
          <td className="num">{row.to_php != null && row.from_php != null
            ? signedPesos.format(row.to_php - row.from_php) : '—'}</td>
          <td><a href={`${sourcePdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
            aria-label={`Open annex page ${row.pdf_page}`}>{row.pdf_page}</a></td>
        </tr>)}</tbody>
      </table>
      {rows.length > 800 && <p className="muted">Showing first 800 of {rows.length.toLocaleString()} — use the filters to narrow.</p>}
    </div>}
  </section>
}

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    fetch(dataUrl)
      .then(response => {
        if (!response.ok) throw new Error('Bicam data unavailable')
        return response.json()
      })
      .then(setData)
      .catch(() => setError(true))
  }, [])

  return <>
    <PageHeader program="fmr" section="bicam" title="FMR BICAM Conference Annex"
      sub="FY 2027 · DA locally-funded projects · FROM House → TO bicam" />
    <main style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <section className="panel">
        <a href={sourcePdf} target="_blank" rel="noreferrer">Open the BICAM annex PDF</a>
        {' · '}<a href={dataUrl} download>Download extracted JSON</a>
        {' · '}<span className="muted">primary source: validated Budget Database workbook;
          our OCR sweep crosschecks every amount</span>
      </section>
      {error ? <p role="alert">The BICAM annex data could not be loaded.</p>
        : data ? <>
          <Kpis data={data} />
          <OutcomeSummary data={data} />
          <RegionTable data={data} />
          <LineTable data={data} />
        </>
        : <p role="status">Loading BICAM annex…</p>}
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<App />)
