import React, { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import crosscheck from '../../update_oo2_dpwh/lump_sum/lump_sum_crosscheck.json'
import annexes from '../../update_oo2_dpwh/lump_sum/lump_sum_annexes.json'
import { PageHeader } from './SiteHeader.jsx'
import DpwhSourcePage from './DpwhSourcePage.jsx'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import './styles.css'
import './dpwhLumpSum.css'

// DPWH 2027 lump-sum priority requests: the 11 main-section items (A–F) from
// "Priority 2027 DPWH Lump Sum Items_with Annexes.pdf", cross-checked against
// the provenance tracker (HB 10858 third reading / NEP Vol. II-B / Senate
// Annex A-4 / HGAB document coverage), plus the annex line items:
//   Annex A — Ligtas Pinoy Center projects (32, ₱90M each)
//   Annex B — intersection & school-zone safety improvements (57)
//   Annex C — EV charging station distribution (200 stations)

const pesoFmt = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0,
})
const peso = (v) => v == null ? '—' : pesoFmt.format(v)
const compact = (v) => v >= 1e9
  ? `₱${(v / 1e9).toFixed(2)}B`
  : v >= 1e6 ? `₱${(v / 1e6).toFixed(1)}M` : pesoFmt.format(v)
const num = new Intl.NumberFormat('en-PH')

const STATUS_LABEL = {
  cut: 'Cut to zero in Senate',
  survived: 'Survived (revised)',
  carried_forward: 'Carried forward',
  unmatched: 'No House match',
}

const items = crosscheck.items
const totals = crosscheck.totals
const annexA = annexes.annex_a
const annexB = annexes.annex_b
const annexC = annexes.annex_c

function DocBadges({ chain }) {
  return <span className={`badge${(chain.key_documents_found ?? 0) > 0 ? ' ok' : ''}`}>
    {chain.key_documents_found == null ? '? docs' : `${chain.key_documents_found}/5 docs`}
  </span>
}

function SectionChips({ item }) {
  const deltas = []
  if (item.house_minus_pdf_php > 0) deltas.push(`House +${compact(item.house_minus_pdf_php)} over ask`)
  if (item.house_minus_pdf_php < 0) deltas.push(`House −${compact(-item.house_minus_pdf_php)} vs ask`)
  if (item.nep_minus_house_php > 0) deltas.push(`NEP→House −${compact(item.nep_minus_house_php)}`)
  if (item.nep_minus_house_php < 0) deltas.push(`NEP→House +${compact(-item.nep_minus_house_php)}`)
  return <>
    {deltas.map((d, i) => <span className="badge" key={i}>{d}</span>)}
    {item.senate_status === 'No Senate record (carried at House level)'
      && <span className="badge">Senate silent (A-4)</span>}
    {item.cut_count > 0 && <span className="badge review-open">{item.cut_count} cut chain{item.cut_count > 1 ? 's' : ''}</span>}
  </>
}

function MainItemCard({ item, onAnnexTab }) {
  const [open, setOpen] = useState(false)
  const annexKey = item.id === 'C' ? 'a' : item.id === 'D.1' ? 'b' : item.id === 'F.1' ? 'c' : null
  return <article className="panel lump-item">
    <div className="lump-item-top">
      <div>
        <p className="lump-meta">{item.section}</p>
        <h2>{item.title}</h2>
      </div>
      <div className="lump-amount">
        <strong title="PDF request">{peso(item.pdf_request_php)}</strong>
        <span>requested</span>
      </div>
    </div>
    <div className="lump-pages">
      <DpwhSourcePage docKey="dpwh-lump-sum" page={item.pdf_pages[0]}
        title="Priority 2027 DPWH Lump Sum Items">
        PDF p. {item.pdf_pages.join('–')}
      </DpwhSourcePage>
      {annexKey && <button type="button" className="linkish" onClick={() => onAnnexTab(annexKey)}>
        View Annex {annexKey.toUpperCase()} line items ↘
      </button>}
    </div>
    <table className="lump-table">
      <thead>
        <tr><th>Stage</th><th>Amount</th><th>Notes</th></tr>
      </thead>
      <tbody>
        <tr>
          <td>DPWH ask (PDF)</td>
          <td className="num">{peso(item.pdf_request_php)}</td>
          <td>{item.breakdown
            ? Object.entries(item.breakdown).map(([k, v]) => `${k.replace(/_php$/, '')}: ${typeof v === 'number' ? compact(v) : v}`).join(' · ')
            : '—'}</td>
        </tr>
        <tr>
          <td>NEP Vol. II-B</td>
          <td className="num">{peso(item.nep_amount_php)}</td>
          <td>{item.nep_minus_house_php
            ? `${item.nep_minus_house_php > 0 ? 'House reduced by ' : 'House raised by '}${compact(Math.abs(item.nep_minus_house_php))}`
            : 'Same as House'}</td>
        </tr>
        <tr>
          <td>House HB 10858</td>
          <td className="num">{peso(item.house_amount_php)}</td>
          <td>{item.house_chains} line item{item.house_chains > 1 ? 's' : ''}
            {item.house_minus_pdf_php
              ? ` · ${item.house_minus_pdf_php > 0 ? '+' : '−'}${compact(Math.abs(item.house_minus_pdf_php))} vs ask`
              : ' · matches ask'}</td>
        </tr>
        <tr>
          <td>Senate A-4</td>
          <td className="num">{
            item.chains.every(c => c.senate_amount_php == null) ? 'No record'
              : peso(item.chains.reduce((s, c) => s + (c.senate_amount_php ?? 0), 0))
          }</td>
          <td>{item.senate_status === 'No Senate record (carried at House level)'
            ? 'No record — carried at House level'
            : item.chains.filter(c => c.senate_action).map(c => c.senate_action).join(', ')}</td>
        </tr>
      </tbody>
    </table>
    <div className="flagrow">
      <SectionChips item={item} />
    </div>
    <details className="lump-just" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>Justification (PDF)</summary>
      <p className="lump-just-text">{item.justification}</p>
    </details>
    {item.chains.length > 0 && <details className="lump-just">
      <summary>Matched House chains ({item.chains.length})</summary>
      <ul className="lump-chains">
        {item.chains.map(c => <li key={c.chain_id}>
          <div className="lump-chain-head">
            <strong>{peso(c.house_amount_php)}</strong>
            <DocBadges chain={c} />
            <span className="lump-meta">{c.region} · {c.office}</span>
          </div>
          <p className="lump-chain-title">{c.house_title}</p>
          <p className="lump-meta">
            NEP {peso(c.nep_amount_php)} · {c.senate_action ?? 'No Senate record'}
            {c.match_status && ` · ${c.match_status}`}
            {' · '}
            <DpwhChainReference chainId={c.chain_id} />
          </p>
          <div className="lump-pages">
            {c.nep_pdf_page != null && <DpwhSourcePage docKey="dpwh-nep" page={c.nep_pdf_page} title="NEP FY 2027 Volume II-B">
              NEP p. {c.nep_pdf_page}
            </DpwhSourcePage>}
            {c.house_pdf_page != null && <DpwhSourcePage docKey="hb3-ic" page={c.house_pdf_page} title="HB 10858 Vol. I-C (third reading)">
              House p. {c.house_pdf_page}
            </DpwhSourcePage>}
            {c.senate_pdf_page != null && <DpwhSourcePage docKey="senate-a4" page={c.senate_pdf_page} title="Senate Annex A-4">
              Annex A-4 p. {c.senate_pdf_page}
            </DpwhSourcePage>}
            {c.hgab_reviewer_page && <a href={c.hgab_reviewer_page} target="_blank" rel="noreferrer">HGAB review ↗</a>}
          </div>
          {c.flags?.length > 0 && <p className="lump-flags">{c.flags.join(' · ')}</p>}
        </li>)}
      </ul>
    </details>}
  </article>
}

function AnnexAPanel() {
  const [query, setQuery] = useState('')
  const projects = annexA.projects
  const visible = projects.filter(p => {
    const q = query.toLowerCase().trim()
    if (!q) return true
    return `${p.region} ${p.lgu} ${p.province} ${p.title}`.toLowerCase().includes(q)
  })
  return <div className="lump-annex">
    <div className="filters">
      <input type="search" aria-label="Search LPC projects" placeholder="Search region, LGU, or project"
        value={query} onChange={e => setQuery(e.target.value)} />
    </div>
    <p className="lump-meta" role="status">{visible.length} of {projects.length} projects · {annexA.unavailable.length} regions without projects</p>
    <table className="lump-table">
      <thead>
        <tr><th>Region</th><th>LGU</th><th>Province</th><th className="num">Amount</th><th>Coordinates</th><th>PDF</th></tr>
      </thead>
      <tbody>
        {visible.map((p, i) => <tr key={`${p.region}-${p.no}-${i}`}>
          <td>{p.region}</td>
          <td>{p.lgu}</td>
          <td>{p.province}</td>
          <td className="num">{peso(p.amount_php)}</td>
          <td className="mono">{p.lat != null ? `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}` : '—'}</td>
          <td><DpwhSourcePage docKey="dpwh-lump-sum" page={9} title="Annex A — LPC projects">p. 9</DpwhSourcePage></td>
        </tr>)}
      </tbody>
    </table>
    <ul className="lump-na">
      {annexA.unavailable.map(u => <li key={u.region}><strong>{u.region}</strong> — {u.reason}</li>)}
    </ul>
    <p className="lump-meta note">
      16 regions × ₱90M = ₱2.88B matches the PDF total. The House bill carries 17 regional lines
      (₱180M each, ₱3.06B) including an NCR line with no NDRRMC-indicative list behind it.
    </p>
  </div>
}

function AnnexBPanel() {
  const [query, setQuery] = useState('')
  const [ro, setRo] = useState('')
  const items = annexB.items
  const ros = [...new Set(items.map(i => i.ro))].sort()
  const visible = items.filter(i => {
    if (ro && i.ro !== ro) return false
    const q = query.toLowerCase().trim()
    if (!q) return true
    return `${i.no} ${i.ro} ${i.office} ${i.name} ${i.road}`.toLowerCase().includes(q)
  })
  return <div className="lump-annex">
    <div className="filters">
      <input type="search" aria-label="Search intersections and school zones"
        placeholder="Search office, intersection, or road" value={query}
        onChange={e => setQuery(e.target.value)} />
      <select aria-label="Regional office" value={ro} onChange={e => setRo(e.target.value)}>
        <option value="">All regional offices</option>
        {ros.map(r => <option key={r} value={r}>{r}</option>)}
      </select>
    </div>
    <p className="lump-meta" role="status">{visible.length} of {items.length} items</p>
    <table className="lump-table">
      <thead>
        <tr><th>No.</th><th>RO</th><th>Implementing office</th><th>Intersection / school</th><th>Road</th><th>PDF</th></tr>
      </thead>
      <tbody>
        {visible.map(i => <tr key={`${i.page}-${i.no}`}>
          <td>{i.no}</td><td>{i.ro}</td><td>{i.office}</td>
          <td className="wide">{i.name}</td>
          <td>{i.road || <em>not printed</em>}</td>
          <td><DpwhSourcePage docKey="dpwh-lump-sum" page={i.page} title="Annex B — intersections and school zones">p. {i.page}</DpwhSourcePage></td>
        </tr>)}
      </tbody>
    </table>
    <p className="lump-meta note">
      The off-carriageway road-safety lump sum is ₱703M in the DPWH ask (Primary ₱500M + Secondary
      ₱203M), but the House bill cut the Primary component to ₱200M (₱403M total).
    </p>
  </div>
}

function AnnexCPanel() {
  const [query, setQuery] = useState('')
  const [section, setSection] = useState('')
  const [charger, setCharger] = useState('')
  const stations = annexC.stations
  const sections = [...new Set(stations.map(s => s.section))]
  const chargers = [...new Set(stations.map(s => s.charger))].sort()
  const visible = stations.filter(s => {
    if (section && s.section !== section) return false
    if (charger && s.charger !== charger) return false
    const q = query.toLowerCase().trim()
    if (!q) return true
    return `${s.office} ${s.location ?? ''} ${s.charger}`.toLowerCase().includes(q)
  })
  const sum = visible.reduce((t, s) => t + s.amount_php, 0)
  const units = visible.reduce((t, s) => t + s.units, 0)
  return <div className="lump-annex">
    <div className="filters">
      <input type="search" aria-label="Search EV charging stations" placeholder="Search office or location"
        value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Section" value={section} onChange={e => setSection(e.target.value)}>
        <option value="">All sections</option>
        {sections.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <select aria-label="Charger type" value={charger} onChange={e => setCharger(e.target.value)}>
        <option value="">Any charger type</option>
        {chargers.map(c => <option key={c} value={c}>{c}</option>)}
      </select>
    </div>
    <p className="lump-meta" role="status">
      {visible.length} of {stations.length} stations · {units} units (rows; PDF units column is inconsistent) · {peso(sum)}
      {' '}· printed grand total: 200 offices, 331 units, ₱203M
    </p>
    <table className="lump-table">
      <thead>
        <tr><th>Section</th><th>No.</th><th>Office</th><th>Location</th><th>Charger</th><th className="num">Units</th><th className="num">Amount</th><th>PDF</th></tr>
      </thead>
      <tbody>
        {visible.map((s, i) => <tr key={`${s.page}-${s.no}-${i}`}>
          <td>{s.section}</td><td>{s.no}</td><td>{s.office}</td>
          <td className="wide">{s.location ?? '—'}</td>
          <td>{s.charger}</td>
          <td className="num">{s.units}</td>
          <td className="num">{peso(s.amount_php)}</td>
          <td><DpwhSourcePage docKey="dpwh-lump-sum" page={s.page} title="Annex C — EV charging stations">p. {s.page}</DpwhSourcePage></td>
        </tr>)}
      </tbody>
    </table>
    <p className="lump-meta note">{annexC.parse_note}</p>
  </div>
}

function Annexes({ tab, setTab }) {
  const counts = { a: annexA.projects.length, b: annexB.items.length, c: annexC.stations.length }
  return <section className="panel lump-annex-panel" id="annexes" aria-label="Annex line items">
    <h2>Annex line items</h2>
    <div className="lump-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={tab === 'a'} className={tab === 'a' ? 'active' : ''}
        onClick={() => setTab('a')}>
        Annex A — Ligtas Pinoy Centers ({counts.a})
      </button>
      <button type="button" role="tab" aria-selected={tab === 'b'} className={tab === 'b' ? 'active' : ''}
        onClick={() => setTab('b')}>
        Annex B — Intersections & school zones ({counts.b})
      </button>
      <button type="button" role="tab" aria-selected={tab === 'c'} className={tab === 'c' ? 'active' : ''}
        onClick={() => setTab('c')}>
        Annex C — EV charging stations ({counts.c})
      </button>
    </div>
    {tab === 'a' && <AnnexAPanel />}
    {tab === 'b' && <AnnexBPanel />}
    {tab === 'c' && <AnnexCPanel />}
  </section>
}

function Viewer() {
  const [query, setQuery] = useState('')
  const [annexTab, setAnnexTab] = useState('a')
  const [showAnnexes, setShowAnnexes] = useState(true)

  const visibleItems = useMemo(() => {
    const q = query.toLowerCase().trim()
    if (!q) return items
    return items.filter(i =>
      `${i.id} ${i.section} ${i.title} ${i.justification}`.toLowerCase().includes(q))
  }, [query])

  const jumpToAnnex = (key) => {
    setShowAnnexes(true)
    setAnnexTab(key)
    requestAnimationFrame(() => document.getElementById('annexes')?.scrollIntoView({ behavior: 'smooth' }))
  }

  return <>
    <PageHeader program="dpwh" section="lump-sum" title="DPWH Lump Sum Requests — FY2027"
      sub="Priority 2027 lump-sum items · NEP Vol. II-B · HB 10858 · Senate Annex A-4 · HGAB documents"
      badges={[
        `${items.length} lump-sum items`,
        `PDF ${compact(totals.pdf_request_php)} · House ${compact(totals.house_amount_php)}`,
        `${annexA.projects.length + annexB.items.length + annexC.stations.length} annex line items`,
      ]} />
    <main className="lump-viewer">
      <section className="panel lump-controls" aria-label="Filter items">
        <div className="filters">
          <input type="search" aria-label="Search lump-sum items" placeholder="Search items, sections, or justifications"
            value={query} onChange={e => setQuery(e.target.value)} />
          <label className="check">
            <input type="checkbox" checked={showAnnexes} onChange={e => setShowAnnexes(e.currentTarget.checked)} />
            Show annex line items
          </label>
        </div>
        <p className="lump-meta" role="status">{visibleItems.length} of {items.length} items</p>
        <div className="kpirow">
          <div className="kpi">
            <div className="lab">DPWH asks</div>
            <div className="val">{compact(totals.pdf_request_php)}</div>
          </div>
          <div className="kpi">
            <div className="lab">House bill</div>
            <div className="val" style={{ color: 'var(--house)' }}>{compact(totals.house_amount_php)}</div>
            <div className="note">Δ {totals.house_minus_pdf_php === 0 ? 'matches asks'
              : `${totals.house_minus_pdf_php > 0 ? '+' : '−'}${compact(Math.abs(totals.house_minus_pdf_php))}`}</div>
          </div>
          <div className="kpi">
            <div className="lab">NEP (pre-House)</div>
            <div className="val" style={{ color: 'var(--nep)' }}>{compact(totals.nep_amount_php)}</div>
            <div className="note">House squeezed lump sums by {compact(totals.nep_minus_house_php)}</div>
          </div>
          <div className="kpi">
            <div className="lab">Zero-doc chains</div>
            <div className="val" style={{ color: 'var(--cut)' }}>
              {items.reduce((t, i) => t + i.chains.filter(c => !(c.key_documents_found > 0)).length, 0)}
            </div>
            <div className="note">House chains with none of the 5 key documents</div>
          </div>
        </div>
        <p className="lump-meta">
          Amounts cross-checked against the provenance tracker (dpwh.json). Every lump-sum item
          already exists as a recorded House line item — the PDF is a priority-restore ask, not new money.
        </p>
      </section>
      {visibleItems.map(item => <MainItemCard key={item.id} item={item} onAnnexTab={jumpToAnnex} />)}
      {!visibleItems.length && <p className="panel">No items match the current filters.</p>}
      {showAnnexes && <Annexes tab={annexTab} setTab={setAnnexTab} />}
    </main>
    <footer>
      Lump-sum PDF sha256 {crosscheck.source.pdf_sha256?.slice(0, 8)} · annexes parsed from pages 9–30 ·
      tracker: HB 10858 third reading + NEP Vol. II-B + Senate Annex A-4 + HGAB review set
    </footer>
  </>
}

createRoot(document.getElementById('app')).render(<DpwhChainReferences><Viewer /></DpwhChainReferences>)
