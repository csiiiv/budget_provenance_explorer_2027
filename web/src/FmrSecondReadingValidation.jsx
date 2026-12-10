import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { attachSecondReading, matchSenateAnnexes } from './fmrSecondReading.mjs'
import sourcePdf from '../../senate_2nd_reading/Annex A-1. DA- Details of Farm-to-Market Roads.pdf?url'
import './styles.css'

const annexUrl = './data/fmr/senate-second-reading.json'
const projectsUrl = './data/fmr/projects.json'
const docsUrl = './data/fmr-docs.json'

const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0,
})

const amountColumns = [
  ['gab', 'House bill'], ['inc', 'Increase'], ['dec', 'Decrease'], ['sv', 'Senate version'],
]

const compactPesos = (value) => value == null ? '—'
  : '₱' + (value / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'B'
const sharePct = (part, whole) => whole > 0 ? `${(100 * part / whole).toFixed(1)}%` : '—'

const driveFileUrl = (driveId) => driveId
  ? `https://drive.google.com/file/d/${driveId}/view`
  : null

function splitPath(path = '') {
  const parts = path.split('/').filter(Boolean)
  if (!parts.length) return { filename: '', directory: '' }
  return { filename: parts.at(-1), directory: parts.slice(0, -1).join('/') }
}

function downloadCsv(name, text) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function toCsv(rows, fields) {
  const cell = (value) => {
    let text = value == null ? '' : String(value)
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = `'${text}`
    return `"${text.replaceAll('"', '""')}"`
  }
  return [
    fields.map(([name]) => cell(name)).join(','),
    ...rows.map((row) => fields.map(([, get]) => cell(get(row))).join(',')),
  ].join('\r\n') + '\r\n'
}

function Description({ title, coordinates }) {
  return <>{title || '—'}{(coordinates ?? []).map((line, i) => <div key={i}><small>{line}</small></div>)}</>
}

function ValidationDriveCell({ report }) {
  if (!report) return '—'
  const { filename, directory } = splitPath(report.path)
  const href = driveFileUrl(report.drive_id)
  return <div className="fmr-vr-drive">
    {href
      ? <a href={href} target="_blank" rel="noopener noreferrer">{filename || 'Open on Drive ↗'}</a>
      : <span>{filename || '—'}</span>}
    {directory && <div><small>{directory}</small></div>}
    {(report.grade || report.score != null) && (
      <div><small>{report.grade}{report.score != null ? ` · ${report.score}` : ''}</small></div>
    )}
  </div>
}

/** Map each second-reading annex row id → top matching validation report (with drive_id). */
function buildReportIndex(projects, annex, docs) {
  const enriched = attachSecondReading(
    { projects, secondReading: annex },
    { includeOrphans: true },
  )
  // Realigned chains own the funded SCR/second-reading insertion. Also map the
  // paired House-cut annex row so searching the printed House title still finds
  // the same validation report (e.g. San Lorenzo Bangui cut on p.1 vs insertion on p.7).
  const { pairs, restorations } = matchSenateAnnexes(
    annex.committee_report?.rows ?? [],
    annex.rows ?? [],
  )
  const reportsById = new Map((docs.reports ?? []).map((report) => [report.id, report]))
  const bestByProject = new Map()
  for (const chain of docs.coverage ?? []) {
    if (chain.best?.report_id) bestByProject.set(chain.project_id, chain.best)
  }
  const bySecondReading = new Map()
  for (const project of enriched) {
    const best = bestByProject.get(project.id)
    if (!best) continue
    const full = reportsById.get(best.report_id)
    const info = {
      report_id: best.report_id,
      path: best.path || full?.path || '',
      drive_id: full?.drive_id ?? null,
      grade: best.grade,
      score: best.score,
      project_id: project.id,
    }
    const annexIds = new Set()
    if (project.secondReading?.id) annexIds.add(project.secondReading.id)
    const cutScrId = project.senate?.id
    if (cutScrId) {
      const cutAnnex = pairs.get(cutScrId)?.row ?? restorations.get(cutScrId)?.row
      if (cutAnnex) annexIds.add(cutAnnex.id)
    }
    for (const annexId of annexIds) {
      if (!bySecondReading.has(annexId)) bySecondReading.set(annexId, info)
    }
  }
  return bySecondReading
}

function sumRows(rows, key) {
  return rows.reduce((total, row) => total + (row[key] || 0), 0)
}

function AllocNote({ house, senate }) {
  return <div className="fmr-vr-alloc">
    <div><span className="fmr-vr-alloc-lab">House bill</span> {compactPesos(house)}</div>
    <div><span className="fmr-vr-alloc-lab">Senate version</span> {compactPesos(senate)}</div>
  </div>
}

function SummaryPanel({ annex, reportBySecondReading, scope, onScope }) {
  const projectRows = annex.rows.filter((row) => row.kind === 'project')
  const withReport = projectRows.filter((row) => reportBySecondReading.has(row.id))
  // “Senate funded” = printed Senate version (sv) > 0 in Annex A-1.
  const senateFunded = projectRows.filter((row) => (row.sv || 0) > 0)
  const senateFundedWithReport = senateFunded.filter((row) => reportBySecondReading.has(row.id))

  const cards = [
    {
      id: 'all',
      label: 'Total records',
      count: projectRows.length,
      house: sumRows(projectRows, 'gab'),
      senate: sumRows(projectRows, 'sv'),
      note: `${projectRows.length.toLocaleString('en-PH')} Annex A-1 project rows`,
    },
    {
      id: 'with-report',
      label: 'With validation reports',
      count: withReport.length,
      house: sumRows(withReport, 'gab'),
      senate: sumRows(withReport, 'sv'),
      note: `${sharePct(withReport.length, projectRows.length)} of all rows`,
    },
    {
      id: 'senate-funded',
      label: 'Senate-funded records',
      count: senateFunded.length,
      house: sumRows(senateFunded, 'gab'),
      senate: sumRows(senateFunded, 'sv'),
      note: `${sharePct(senateFunded.length, projectRows.length)} of all rows · Senate version > 0`,
      accent: 'var(--senate)',
    },
    {
      id: 'senate-with-report',
      label: 'Senate-funded with validation reports',
      count: senateFundedWithReport.length,
      house: sumRows(senateFundedWithReport, 'gab'),
      senate: sumRows(senateFundedWithReport, 'sv'),
      note: `${sharePct(senateFundedWithReport.length, senateFunded.length)} of ${senateFunded.length.toLocaleString('en-PH')} Senate-funded rows · ${sharePct(sumRows(senateFundedWithReport, 'sv'), sumRows(senateFunded, 'sv'))} of funded pesos`,
      accent: 'var(--senate)',
    },
  ]

  return <section className="panel fmr-vr-summary">
    <h2>Summary</h2>
    <div className="kpirow" role="group" aria-label="Annex summary filters">
      {cards.map((card) => {
        const active = scope === card.id
        return <button
          key={card.id}
          type="button"
          className={`kpi fmr-vr-kpi${active ? ' is-active' : ''}`}
          aria-pressed={active}
          onClick={() => onScope(card.id)}
        >
          <div className="lab">{card.label}</div>
          <div className="val" style={card.accent ? { color: card.accent } : undefined}>
            {card.count.toLocaleString('en-PH')}
          </div>
          <AllocNote house={card.house} senate={card.senate} />
          <div className="note">{card.note}</div>
        </button>
      })}
    </div>
    <p className="fmr-vr-summary-note">
      Counts and pesos are raw Annex A-1 project rows. House bill is the printed House baseline
      (blank for Senate insertions). “Senate-funded” means Senate version &gt; 0. A row has a
      validation report when its linked FMR chain has a top-matching ANNEX C report. Click a card
      to filter the table below.
    </p>
  </section>
}

function AnnexTable({ annex, reportBySecondReading, scope, onScope }) {
  const [region, setRegion] = useState(() => new URLSearchParams(window.location.search).get('region') || '')
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get('q') || '')
  const onlyLinked = scope === 'with-report' || scope === 'senate-with-report'
  const onlySenateFunded = scope === 'senate-funded' || scope === 'senate-with-report'

  const regions = useMemo(
    () => annex.rows.filter((row) => row.kind === 'heading' && row.level === 1),
    [annex],
  )

  useEffect(() => {
    const params = new URLSearchParams()
    if (region) params.set('region', region)
    if (query.trim()) params.set('q', query.trim())
    if (scope === 'with-report') params.set('vr', '1')
    if (scope === 'senate-funded') params.set('funded', '1')
    if (scope === 'senate-with-report') params.set('vr', 'senate')
    const qs = params.toString()
    const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
    const curr = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== curr) window.history.replaceState(window.history.state, '', next)
  }, [region, query, scope])

  const search = query.trim().toLocaleLowerCase()
  const rows = annex.rows.filter((row) => {
    if (row.kind !== 'project') return false
    if (region && !row.path.includes(region)) return false
    if (onlyLinked && !reportBySecondReading.has(row.id)) return false
    if (onlySenateFunded && !(row.sv > 0)) return false
    if (!search) return true
    return [row.hb_title, row.senate_title].some((title) =>
      (title || '').toLocaleLowerCase().includes(search))
  })
  const linkedCount = rows.filter((row) => reportBySecondReading.has(row.id)).length

  const exportCsv = () => {
    // Same columns as the on-screen annex table, including PDF page and Drive fields.
    const description = (title, coordinates) =>
      [title, ...(coordinates ?? [])].filter(Boolean).join('\n')
    const fields = [
      ['Region', (row) => row.path.at(-1)],
      ['House description', (row) => description(row.hb_title, row.hb_coords)],
      ['Senate description', (row) => description(row.senate_title, row.senate_coords)],
      ['House bill', (row) => row.gab],
      ['Increase', (row) => row.inc],
      ['Decrease', (row) => row.dec],
      ['Senate version', (row) => row.sv],
      ['PDF page', (row) => row.pdf_page],
      ['Validation filename', (row) => splitPath(reportBySecondReading.get(row.id)?.path).filename],
      ['Validation directory', (row) => splitPath(reportBySecondReading.get(row.id)?.path).directory],
      ['Validation Drive URL', (row) => driveFileUrl(reportBySecondReading.get(row.id)?.drive_id)],
    ]
    downloadCsv('fmr-second-reading-validation.csv', toCsv(rows, fields))
  }

  return <section className="panel" id="fmr-vr-rows">
    <h2>Annex A-1 project rows · validation report Drive links</h2>
    <p>Columns follow the printed second-reading Annex A-1 (House bill baseline, Senate version “For Third Reading”).
      The validation report column is the top-matching ANNEX C report for the linked FMR chain, when one exists.</p>
    <div className="filters fmr-vr-toolbar">
      <input type="search" aria-label="Search project titles"
        placeholder="Search House or Senate title…"
        value={query} onChange={(event) => setQuery(event.target.value)} />
      <label className="fmr-vr-region">Region
        <select value={region} onChange={(event) => setRegion(event.target.value)}>
          <option value="">All regions</option>
          {regions.map((row) => <option key={row.id} value={row.hb_title}>{row.hb_title}</option>)}
        </select>
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={onlyLinked}
          onChange={(event) => onScope(event.target.checked
            ? (onlySenateFunded ? 'senate-with-report' : 'with-report')
            : (onlySenateFunded ? 'senate-funded' : 'all'))} />
        With validation report only
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={onlySenateFunded}
          onChange={(event) => onScope(event.target.checked
            ? (onlyLinked ? 'senate-with-report' : 'senate-funded')
            : (onlyLinked ? 'with-report' : 'all'))} />
        Senate-funded only
      </label>
      <button type="button" className="dlbtn fmr-vr-export" onClick={exportCsv}
        disabled={rows.length === 0}>
        ⬇ Export filtered CSV
      </button>
    </div>
    <p role="status">
      {rows.length.toLocaleString()} annex rows · {linkedCount.toLocaleString()} with a top validation report
      {onlySenateFunded ? ' · Senate-funded filter on' : ''}
    </p>
    {rows.length > 0 && <div className="tablewrap title-compare" tabIndex={0} role="region"
      aria-label="Annex project rows with validation reports">
      <table>
        <thead><tr>
          <th scope="col">Region</th>
          <th scope="col">House description</th>
          <th scope="col">Senate description</th>
          {amountColumns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
          <th scope="col">PDF page</th>
          <th scope="col">Top validation report (Drive)</th>
        </tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <td>{row.path.at(-1)}</td>
          <td className="title-col"><Description title={row.hb_title} coordinates={row.hb_coords} /></td>
          <td className="title-col"><Description title={row.senate_title} coordinates={row.senate_coords} /></td>
          {amountColumns.map(([key]) => (
            <td key={key}>{row[key] == null ? '—' : pesos.format(row[key])}</td>
          ))}
          <td><a href={`${sourcePdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
            aria-label={`Open Annex A-1 page ${row.pdf_page}`}>{row.pdf_page}</a></td>
          <td><ValidationDriveCell report={reportBySecondReading.get(row.id)} /></td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>
}

function readScope(params = new URLSearchParams(window.location.search)) {
  const vr = params.get('vr')
  if (vr === 'senate') return 'senate-with-report'
  if (vr === '1') return 'with-report'
  if (params.get('funded') === '1') return 'senate-funded'
  return 'all'
}

function App() {
  const [bundle, setBundle] = useState(null)
  const [error, setError] = useState('')
  const [scope, setScope] = useState(readScope)

  useEffect(() => {
    const load = async (url) => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Could not load ${url}`)
      return response.json()
    }
    Promise.all([load(annexUrl), load(projectsUrl), load(docsUrl)])
      .then(([annex, projects, docs]) => setBundle({ annex, projects, docs }))
      .catch((err) => setError(err.message))
  }, [])

  const reportBySecondReading = useMemo(() => {
    if (!bundle) return new Map()
    return buildReportIndex(bundle.projects, bundle.annex, bundle.docs)
  }, [bundle])

  const onScope = (next) => {
    setScope(next)
    // Bring the filtered table into view when a summary card is used as a filter.
    requestAnimationFrame(() => document.getElementById('fmr-vr-rows')?.scrollIntoView({
      behavior: 'smooth', block: 'start',
    }))
  }

  return <>
    <PageHeader program="fmr" section="second-reading-validation"
      title="FMR Second Reading · Validation Reports"
      sub="FY 2027 Annex A-1 rows with Drive links to top-matching ANNEX C validation reports" />
    <main style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <section className="panel">
        <a href={sourcePdf} target="_blank" rel="noreferrer">Open Annex A-1 PDF</a>
        {' · '}<a href="./FMR-senate-second-reading.html">Senate stage totals</a>
        {' · '}<a href="./FMR_docs.html">Validation report cross-check</a>
        {bundle?.docs?.source_drive_url && <>
          {' · '}<a href={bundle.docs.source_drive_url} target="_blank" rel="noopener noreferrer">
            Validation reports Drive folder ↗
          </a>
        </>}
      </section>
      {error ? <p role="alert">Unable to load annex or validation data: {error}</p>
        : bundle ? <>
          <SummaryPanel annex={bundle.annex} reportBySecondReading={reportBySecondReading}
            scope={scope} onScope={onScope} />
          <AnnexTable annex={bundle.annex} reportBySecondReading={reportBySecondReading}
            scope={scope} onScope={setScope} />
        </>
          : <p role="status">Loading annex and validation reports…</p>}
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<App />)
