import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import { dpwhKeyDocuments } from './dpwhDocumentTypes.mjs'
import { houseSecondReadingCategories } from './dpwhSecondReading.mjs'
import { useSenateDocumentsRoute } from './dpwhSenateDocumentsRoute.js'
import {
  amendmentChainEvidence, buildSenateDocumentsModel, COVERAGE_BUCKETS, DISPOSITION_KEYS,
} from './dpwhSenateDocumentsModel.mjs'
import secondReadingPdf from "../../senate_2nd_reading/Annex A-5. Details of DPWH's Programs and Projects.pdf?url"
import './styles.css'
import './dpwhFindings.css'

const num = new Intl.NumberFormat('en-PH')
const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const compactMoney = value => value >= 1e9 ? '₱' + (value / 1e9).toFixed(2) + 'B'
  : value >= 1e6 ? '₱' + (value / 1e6).toFixed(2) + 'M' : money.format(value)

const buckets = [['none', '0 of 5'], ['partial', '1–4 of 5'], ['complete', '5 of 5'], ['unchecked', 'Unknown']]
const coverageLabels = {
  none: '0 of 5 — No key documents', partial: '1–4 of 5 — Incomplete',
  complete: '5 of 5 — Complete', unchecked: 'Unknown / unchecked',
}
const dispositionLabels = Object.fromEntries(houseSecondReadingCategories.map(({ key, label }) => [key, label]))
const docShort = Object.fromEntries(dpwhKeyDocuments.map(([type, label]) => [type, label.split(' ').slice(-1)[0]]))
const sourceLabels = {
  both: 'HGAB review and amendment folder', hgab: 'HGAB review set',
  folder: 'OO1/OO2 amendment folder', none: 'Checked — not found', unknown: 'Not found in a checked source',
}

function loadJson(path) {
  return fetch(new URL(path, window.location.href)).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`)
    return response.json()
  })
}

function safeUrl(value) {
  if (!value) return null
  try {
    const url = new URL(value, 'https://budget.bettergov.ph/')
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch { return null }
}

function Kpi({ lab, val, note }) {
  return <div className="kpi"><div className="lab">{lab}</div><div className="val">{val}</div>{note && <div className="note">{note}</div>}</div>
}

function CoverageBars({ rows, groupLabel, metric, display, showAll, setShowAll, setDisplay }) {
  const value = m => m.second_php ?? 0
  const format = v => metric === 'php' ? compactMoney(v) : num.format(v)
  const full = v => metric === 'php' ? money.format(v) : num.format(v) + ' records'
  const plotted = showAll ? rows : rows.slice(0, 12)
  const max = Math.max(0, ...rows.map(r => value(r.total)))
  const percent = (v, total) => total > 0 ? 100 * v / total : 0
  const ticks = display === 'percentage' ? [0, 25, 50, 75, 100] : [0, .25, .5, .75, 1].map(f => f * max)
  return <section className="pap-coverage-chart" aria-labelledby="srd-coverage-heading">
    <div className="pap-chart-heading"><div>
      <h3 id="srd-coverage-heading">Document coverage by {groupLabel}</h3>
      <p>Senate second reading · {metric === 'php' ? 'surviving allocation' : 'record count'} · OO1/OO2 folder evidence merged</p>
    </div>
      <div className="pap-chart-switch" role="group" aria-label="Bar scale">
        <button type="button" aria-pressed={display === 'absolute'} onClick={() => setDisplay('absolute')}>Absolute</button>
        <button type="button" aria-pressed={display === 'percentage'} onClick={() => setDisplay('percentage')}>Percentage</button>
      </div>
    </div>
    <div className="pap-chart-legend">{buckets.map(([key]) => <span key={key}>
      <i className={'coverage-swatch coverage-' + key} />{coverageLabels[key]}
    </span>)}</div>
    {plotted.length === 0 ? <p>No matching groups.</p> : <>
      <div className="pap-chart-axis" aria-hidden="true">{ticks.map((tick, i) => <span key={i}>
        {display === 'percentage' ? tick + '%' : format(Math.round(tick))}
      </span>)}</div>
      <div className="pap-chart-rows">{plotted.map(r => {
        const total = value(r.total)
        const description = buckets.map(([key]) => coverageLabels[key] + ': ' + full(value(r.documents[key]))
          + ' (' + percent(value(r.documents[key]), total).toFixed(1) + '%)').join('; ')
        return <div className="pap-chart-row" key={r.program + '|' + r.pap}>
          <div className="pap-chart-label"><span><small>{r.program}</small><strong>{r.pap}</strong></span>
            <strong className="pap-chart-total" title={full(total)}>{format(total)}</strong></div>
          <div className="pap-chart-track" role="img" aria-label={r.pap + '; total ' + full(total) + '; ' + description}>
            {buckets.map(([key]) => {
              const v = value(r.documents[key])
              const share = percent(v, total)
              const width = percent(v, display === 'percentage' ? total : max)
              return v > 0
                ? <div key={key} className={'pap-chart-segment coverage-' + key} style={{ width: width + '%' }}
                  title={coverageLabels[key] + ' · ' + full(v) + ' · ' + share.toFixed(1) + '% of group'}>
                  {width >= 12 ? <span>{display === 'percentage' ? share.toFixed(1) + '%' : format(v)}</span> : null}
                </div>
                : null
            })}
          </div>
        </div>
      })}</div>
      <p className="pap-chart-note">Showing {plotted.length} of {rows.length} matching {groupLabel} groups in the table's current sort order.
        {display === 'percentage' ? ' Shares are relative to each group total.' : ' All bars use the same scale.'}
        {' '}Hover a segment for its exact value and share. Complete documentation is not technical clearance.</p>
      {rows.length > 12 && <button type="button" className="pap-chart-more" aria-expanded={showAll}
        onClick={() => setShowAll(!showAll)}>
        {showAll ? 'Show first 12 groups' : 'Show all ' + rows.length + ' groups'}
      </button>}
    </>}
  </section>
}

function DocumentEvidence({ record, detailed }) {
  const source = type => record.documentSources[type]
  const found = type => record.keyDocuments[type]
  return <div className={detailed ? 'srd-document-evidence' : ''} role="group" aria-label="Key document coverage">
    {dpwhKeyDocuments.map(([type, label]) => {
      const state = found(type) ? '✓' : source(type) === 'none' ? '✗' : '?'
      return <small key={type}
        className={found(type) ? 'oo-doc-found' : source(type) === 'none' ? 'oo-doc-missing' : ''}
        title={label + ' · ' + sourceLabels[source(type)]}>
        {state} {detailed ? label : docShort[type]}
      </small>
    })}
  </div>
}

const recordFilter = (record, route) => {
  if (route.bucket && record.bucket !== route.bucket) return false
  if (route.disposition && record.disposition !== route.disposition) return false
  if (route.oo === '1' && !record.ooSources.length) return false
  if (route.oo === '0' && record.ooSources.length) return false
  return true
}

function downloadCsv(rows, route, scope) {
  const columns = [
    ['Chain ID', r => r.id],
    ['Record kind', r => r.kind],
    ['House title', r => r.title],
    ['Senate second-reading title', r => r.senateTitle],
    ['Program', r => r.program],
    ['PAP', r => r.pap],
    ['Region', r => r.region],
    ['Implementing office', r => r.office],
    ['Office type', r => r.officeType],
    ['House PHP', r => r.house_php],
    ['Senate second-reading PHP', r => r.second_php],
    ['Second-reading disposition', r => r.dispositionLabel],
    ['Key documents found (of 5)', r => r.keyCount],
    ['Coverage bucket', r => coverageLabels[r.bucket]],
    ...dpwhKeyDocuments.map(([type, label]) => [label, r => {
      const source = r.documentSources[type]
      return source === 'both' ? 'Found (HGAB and amendment folder)' : source === 'hgab' ? 'Found (HGAB review)'
        : source === 'folder' ? 'Found (amendment folder)' : source === 'none' ? 'Not found' : 'Unknown'
    }]),
    ['OO amendment folder evidence', r => r.ooSources.map(s => `${s.inventory} ${s.sheet} row ${s.row}`).join('; ')],
    ['HGAB ID', r => r.hgabId],
    ['Red flag codes', r => r.flags.join('; ')],
    ['Flag families', r => r.families.join('; ')],
    ['House PDF page', r => r.housePage],
    ['Annex A-5 PDF page', r => r.a5Page],
    ['Project page', r => r.projectPage],
    ['Reviewer page', r => r.reviewerPage],
  ]
  // Prevent spreadsheet formula execution in untrusted text fields; keep amounts numeric.
  const quote = value => {
    let text = String(value ?? '')
    if (typeof value === 'string' && /^(?:[\t\r\n]|[\s]*[=+\-@])/.test(text)) text = "'" + text
    return '"' + text.replaceAll('"', '""') + '"'
  }
  const csv = [columns.map(([label]) => label),
    ...rows.map(row => columns.map(([, get]) => quote(get(row))).join(','))].join('\r\n')
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = ['dpwh-senate-documents', route.bucket, route.disposition, scope,
    rows.length + '-records'].filter(Boolean).join('-') + '.csv'
  const parent = document.querySelector('.pap-record-dialog[open]') ?? document.body
  a.hidden = true
  parent.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

const PAGE_SIZE = 50

function RecordsSection({ records, route, update }) {
  const [query, debouncedQuery, setQuery] = useDebouncedSearchParam('q', 220)
  const [sort, setSort] = useState('amount-desc')
  const field = 'second_php'
  const filtered = useMemo(() => records
    .filter(record => recordFilter(record, route) && record.search.includes(debouncedQuery.trim().toLowerCase()))
    .sort((a, b) => sort === 'title' ? (a.title ?? '').localeCompare(b.title ?? '')
      : sort === 'amount-asc' ? a[field] - b[field]
      : sort === 'docs' ? (a.keyCount - b.keyCount) || b[field] - a[field]
      : b[field] - a[field]), [records, route, debouncedQuery, sort])
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const page = Math.min(pageCount - 1, Math.max(0, Number(route.recordPage) - 1 || 0))
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const change = setter => value => { setter(value); update({ recordPage: '1' }, { replace: true }) }

  return <section className="panel" id="srd-records">
    <h2>Second-reading project records</h2>
    <div className="pap-record-tools">
      <label>Search records
        <input type="search" value={query} onChange={e => change(setQuery)(e.target.value)}
          placeholder="Title, office, chain, HGAB ID…" /></label>
      <label>Sort records
        <select value={sort} onChange={e => setSort(e.target.value)}>
          <option value="amount-desc">Second-reading amount: high to low</option>
          <option value="amount-asc">Second-reading amount: low to high</option>
          <option value="title">Project title A–Z</option>
          <option value="docs">Key documents: low to high</option>
        </select></label>
    </div>
    <div className="pap-record-exports" aria-label="Export records">
      <button type="button" className="pap-record-export-primary" disabled={!filtered.length}
        onClick={() => downloadCsv(filtered, route, 'filtered')}>↓ Export {num.format(filtered.length)} filtered records (CSV)</button>
      <small>Includes all matching records, not just the current page.</small>
    </div>
    <p>{num.format(filtered.length)} matching records · {money.format(filtered.reduce((a, r) => a + r[field], 0))} surviving</p>
    <div className="pap-record-scroll" tabIndex={0} role="region" aria-label="Second-reading project records">
      <table><thead><tr>
        <th scope="col">Project</th>
        <th scope="col">Region / office / PAP</th>
        <th scope="col">House</th>
        <th scope="col">Second reading</th>
        <th scope="col">Key documents</th>
        <th scope="col">Disposition / sources</th>
      </tr></thead>
      <tbody>{visible.map(r => <tr key={r.id}>
        <th scope="row">
          {r.title}{r.senateTitle && r.senateTitle !== r.title && <small>Senate: {r.senateTitle}</small>}
          <small>{r.hgabId ?? r.id}</small>
        </th>
        <td data-label="Region / office / PAP" className="pap-record-location">{r.region}
          <small>{r.office}</small><small>{r.pap}</small></td>
        <td data-label="House allocation">{money.format(r.house_php)}</td>
        <td data-label="Second-reading allocation">{money.format(r.second_php)}</td>
        <td data-label="Key documents" className="pap-record-docs">
          <strong>{r.bucket === 'unchecked' ? 'Unknown' : r.keyCount + '/5'}</strong>
          <DocumentEvidence record={r} />
          {r.ooSources.length > 0 && <small className="srd-oo-sources">
            Folder evidence: {r.ooSources.map(s => `${s.inventory} ${s.sheet} r${s.row}`).join('; ')}
          </small>}
        </td>
        <td data-label="Disposition / sources" className="pap-record-sources">
          {r.dispositionLabel}
          <small>House PDF p. {r.housePage ?? '—'} · A-5 p. {r.a5Page ?? '—'}</small>
          {safeUrl(r.projectPage) && <a href={safeUrl(r.projectPage)} target="_blank" rel="noreferrer">Project page ↗</a>}
          {safeUrl(r.reviewerPage) && <small><a href={safeUrl(r.reviewerPage)} target="_blank" rel="noreferrer">Review evidence ↗</a></small>}
        </td>
      </tr>)}
      {!visible.length && <tr><td colSpan={6} className="pap-record-empty">No matching records.</td></tr>}
      </tbody></table>
    </div>
    <div className="pap-record-pagination">
      <button type="button" disabled={page === 0} onClick={() => update({ recordPage: String(page) })}>Previous</button>
      <span>Page {page + 1} of {pageCount} · {filtered.length ? num.format(page * PAGE_SIZE + 1) + '–' + num.format(Math.min((page + 1) * PAGE_SIZE, filtered.length)) : '0'} records</span>
      <button type="button" disabled={page + 1 >= pageCount} onClick={() => update({ recordPage: String(page + 2) })}>Next</button>
    </div>
  </section>
}

function App() {
  const [model, setModel] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      loadJson('data/dpwh.json'),
      loadJson('data/dpwh-senate-second-reading.json'),
      import('./dpwhSecondReadingReference.json'),
      import('../../update_oo2_dpwh/oo1/drive_reference_inventory.json'),
      import('../../update_oo2_dpwh/oo2/drive_reference_inventory.json'),
    ]).then(([ledger, annex, reference, oo1, oo2]) => {
      const amendmentEvidence = amendmentChainEvidence([
        { id: 'oo1', page: './dpwh-oo1-documents.html', inventory: oo1.default ?? oo1 },
        { id: 'oo2', page: './dpwh-oo2-documents.html', inventory: oo2.default ?? oo2 },
      ])
      setModel(buildSenateDocumentsModel({
        chains: ledger.chains, annex, reference: reference.default ?? reference, amendmentEvidence,
      }))
    }).catch(err => { if (err.name !== 'AbortError') setError(err.message) })
    return () => controller.abort()
  }, [])

  if (error) return <>
    <PageHeader program="dpwh" section="senate-documents"
      title="DPWH — Second-reading document breakdown"
      sub="Senate second reading (Annex A-5) Operations population · key-document coverage with OO1/OO2 amendment folder evidence" />
    <main><p role="alert">Unable to load the second-reading document coverage: {error}</p></main>
  </>
  if (!model) return <>
    <PageHeader program="dpwh" section="senate-documents"
      title="DPWH — Second-reading document breakdown"
      sub="Senate second reading (Annex A-5) Operations population · key-document coverage with OO1/OO2 amendment folder evidence" />
    <main role="status">Loading second-reading document coverage…</main>
  </>
  return <Dashboard model={model} />
}

function Dashboard({ model }) {
  const { route, update } = useSenateDocumentsRoute()
  const { records, totals, buckets: bucketTotals, excluded, summary, operations } = model
  const control = operations.control
  const isOffice = route.group === 'office'
  const groupLabel = isOffice ? 'implementing office / DEO' : 'PAP'

  const scopeRecords = useMemo(() => records.filter(record => {
    if (isOffice) {
      if (route.region && record.region !== route.region) return false
      if (route.officeType && record.officeType !== route.officeType) return false
    }
    return recordFilter(record, route)
  }), [records, route, isOffice])

  const groupSummaries = useMemo(() => {
    const groups = new Map()
    for (const record of scopeRecords) {
      const key = isOffice ? record.region + '|' + record.office : record.program + '|' + record.pap
      const entry = groups.get(key) ?? {
        program: isOffice ? record.region : record.program,
        pap: isOffice ? record.office : record.pap,
        total: { count: 0, second_php: 0 }, documents: Object.fromEntries(COVERAGE_BUCKETS.map(k => [k, { count: 0, second_php: 0 }])),
      }
      entry.total.count += 1
      entry.total.second_php += record.second_php
      entry.documents[record.bucket].count += 1
      entry.documents[record.bucket].second_php += record.second_php
      groups.set(key, entry)
    }
    return [...groups.values()].sort((a, b) => b.total.second_php - a.total.second_php
      || (a.program + a.pap).localeCompare(b.program + b.pap))
  }, [scopeRecords, isOffice])

  const regions = useMemo(() => [...new Set(scopeRecords.map(r => r.region))].sort(), [scopeRecords])
  const officeTypes = useMemo(() => [...new Set(scopeRecords.map(r => r.officeType))].sort(), [scopeRecords])

  return <>
    <PageHeader program="dpwh" section="senate-documents"
      title="DPWH — Second-reading document breakdown"
      sub="Senate second reading (Annex A-5) Operations population · key-document coverage with OO1/OO2 amendment folder evidence" />
    <main>
      <section className="panel" id="srd-intro">
        <h2>Senate second reading · document coverage</h2>
        <p>Population is <strong>{num.format(totals.count)}</strong> House-anchored record chains with
          {' '}<strong>{compactMoney(totals.second_php)}</strong> surviving second-reading allocations
          (Annex A-5 Operations printed control {money.format(control.sv_php)}; excluded unlisted House controls
          {' '}{money.format(excluded.house_controls_php)} reconcile both baselines exactly).
          Document coverage merges the five HGAB key-document types with the Drive-folder inventories from the
          {' '}<a href="./dpwh-oo1-documents.html">OO1</a> and <a href="./dpwh-oo2-documents.html">OO2</a> amendment workbooks.
          {' '}<a href={secondReadingPdf} target="_blank" rel="noreferrer">Open Annex A-5 PDF ↗</a>
          {' · '}<a href="./dpwh-findings.html">House and Senate committee stage breakdown ↗</a>
        </p>
      </section>
      <div className="kpirow">
        <Kpi lab="Second-reading records" val={num.format(totals.count)}
          note={num.format(totals.surviving) + ' surviving · ' + compactMoney(totals.second_php)} />
        <Kpi lab="5 of 5 key documents" val={num.format(bucketTotals.complete.count)}
          note={compactMoney(bucketTotals.complete.second_php) + ' surviving'} />
        <Kpi lab="1–4 of 5 key documents" val={num.format(bucketTotals.partial.count)}
          note={compactMoney(bucketTotals.partial.second_php) + ' surviving'} />
        <Kpi lab="0 of 5 key documents" val={num.format(bucketTotals.none.count)}
          note={compactMoney(bucketTotals.none.second_php) + ' surviving'} />
        <Kpi lab="Coverage unknown" val={num.format(bucketTotals.unchecked.count)}
          note={compactMoney(bucketTotals.unchecked.second_php) + ' surviving'} />
        <Kpi lab="Amendment folder evidence" val={num.format(summary.ooRecords)}
          note={num.format(summary.ooUpgraded) + ' upgraded over HGAB review counts'} />
      </div>
      <section className="panel pap-findings">
        <h2>Counts and allocations per {groupLabel}</h2>
        <div className="pap-tools">
          <label>Group by
            <select value={route.group} onChange={e => update({ group: e.target.value, region: '', officeType: '', q: '' })}>
              <option value="pap">Program / PAP</option>
              <option value="office">Implementing office / DEO</option>
            </select></label>
          <label>Coverage filter
            <select value={route.bucket} onChange={e => update({ bucket: e.target.value, recordPage: '1' })}>
              <option value="">Any coverage</option>
              {buckets.map(([key, label]) => <option key={key} value={key}>{coverageLabels[key]}</option>)}
            </select></label>
          <label>Disposition
            <select value={route.disposition} onChange={e => update({ disposition: e.target.value, recordPage: '1' })}>
              <option value="">Any disposition</option>
              {DISPOSITION_KEYS.map(key => <option key={key} value={key}>{dispositionLabels[key]}</option>)}
            </select></label>
          <label>Amendment folder
            <select value={route.oo} onChange={e => update({ oo: e.target.value, recordPage: '1' })}>
              <option value="">Any</option>
              <option value="1">With folder evidence</option>
              <option value="0">Without folder evidence</option>
            </select></label>
          {isOffice && <>
            <label>Region
              <select value={route.region} onChange={e => update({ region: e.target.value, recordPage: '1' })}>
                <option value="">All regions</option>
                {regions.map(r => <option key={r} value={r}>{r}</option>)}
              </select></label>
            <label>Office type
              <select value={route.officeType} onChange={e => update({ officeType: e.target.value, recordPage: '1' })}>
                <option value="">All office types</option>
                {officeTypes.map(t => <option key={t} value={t}>{t}</option>)}
              </select></label>
          </>}
        </div>
        <div className="pap-table" tabIndex={0} role="region" aria-label="Coverage summary by group">
          <table><thead><tr>
            <th scope="col">{isOffice ? 'Region / Implementing office' : 'Program / PAP'}</th>
            <th scope="col">Total</th>
            {buckets.map(([key]) => <th key={key} scope="col" className={'pap-' + key}>{coverageLabels[key].split(' — ')[0]}</th>)}
          </tr></thead>
          <tbody>
            <tr className="pap-total">
              <th scope="row">All {isOffice ? 'offices' : 'PAPs'}</th>
              <td data-label="Total"><strong>{num.format(totals.count)}</strong><small>{money.format(totals.second_php)}</small></td>
              {buckets.map(([key]) => <td key={key} data-label={coverageLabels[key]} className={'pap-cell-' + key}>
                <strong>{num.format(bucketTotals[key].count)}</strong><small>{money.format(bucketTotals[key].second_php)}</small>
              </td>)}
            </tr>
            {groupSummaries.map(g => <tr key={g.program + '|' + g.pap}>
              <th scope="row"><small>{g.program}</small>{g.pap}</th>
              <td data-label="Total"><strong>{num.format(g.count)}</strong><small>{money.format(g.total.second_php)}</small></td>
              {buckets.map(([key]) => <td key={key} data-label={coverageLabels[key]} className={'pap-cell-' + key}>
                <strong>{num.format(g.documents[key].count)}</strong><small>{money.format(g.documents[key].second_php)}</small>
              </td>)}
            </tr>)}
          </tbody></table>
        </div>
        <p>{groupSummaries.length} {groupLabel} groups. Each category shows record count and surviving second-reading allocation in pesos. The total row stays fixed.</p>
        <CoverageBars rows={groupSummaries} groupLabel={groupLabel}
          metric={route.metric} display={route.scale === 'percentage' ? 'percentage' : 'absolute'}
          showAll={route.chart === 'all'} setShowAll={all => update({ chart: all ? 'all' : '12' })}
          setDisplay={scale => update({ scale })} />
      </section>
      <RecordsSection records={scopeRecords} route={route} update={update} />
      <details className="panel pap-methodology">
        <summary>Scope and methodology</summary>
        <p>The population is House-anchored, mirroring the provenance explorer: House third-reading project leaves carry their
          Annex A-5 second-reading amounts, or the House amount when Annex A-5 lists no row for them. NEP restorations linked by
          reviewed BetterGov pairings and appended A-5 insertion rows (no House leaf) complete the Operations population.
          Record amounts plus the excluded unlisted House controls reconcile exactly with the printed Annex A-5 Operations control:
          {' '}{money.format(totals.house_php)} + {money.format(excluded.house_controls_php)} = {money.format(control.gab_php)} House;
          {' '}{money.format(totals.second_php)} + {money.format(excluded.house_controls_php)} = {money.format(control.sv_php)} Senate second reading.</p>
        <p>Key-document coverage merges the HGAB review-set booleans with the OO1/OO2 amendment Drive-folder inventories:
          a document type counts as found when either source contains it. Folders not yet downloaded do not count as checked,
          so records without any checked source remain <em>Unknown</em>. A missing document is not proof of non-existence;
          five documents does not establish technical clearance.</p>
        <p>Excluded: {num.format(excluded.house_controls)} unlisted House control chains ({money.format(excluded.house_controls_php)});
          {' '}{num.format(excluded.grouped_house)} grouped duplicate House rows (their A-5 lines remain as appended rows);
          {' '}{num.format(excluded.nep_only)} NEP-only chains ({money.format(excluded.nep_only_php)});
          {' '}{num.format(excluded.a4_only)} unlinked committee rows; {num.format(excluded.non_operations)} non-Operations annex rows
          ({compactMoney(excluded.non_operations_house_php)} House / {compactMoney(excluded.non_operations_sv_php)} Senate).</p>
      </details>
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<App />)
