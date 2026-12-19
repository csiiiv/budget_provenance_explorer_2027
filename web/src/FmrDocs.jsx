import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { PdfPageLink } from './PdfPreviewModal.jsx'
import Detail from './Detail.jsx'
import { useLedger } from './lib.jsx'
import { fmrChains } from './fmrBicam.mjs'
import './styles.css'
import './niaCoverage.css'
import './fmrDocs.css'

const n = v => (v ?? 0).toLocaleString('en-PH')
const money = v => v == null ? '—' : '₱' + v.toLocaleString('en-PH', { maximumFractionDigits: 0 })
const shortMoney = v => v == null ? '—' : '₱' + (v / 1e9).toLocaleString('en-PH', { maximumFractionDigits: 2 }) + 'B'
const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '—'
const gradeColor = { strong: 'var(--senate)', weak: 'var(--nep)', review: 'var(--house)', unmatched: 'var(--cut)' }
const driveFileUrl = (driveId) => driveId
  ? `https://drive.google.com/file/d/${driveId}/view`
  : null

function ReportSourceLinks({ path, driveId, title, docKey = path && `fmr-val/${path}` }) {
  const drive = driveFileUrl(driveId)
  return <div className="coverage-note fmrdocs-source-links">
    {docKey && <PdfPageLink docKey={docKey} page={1} title={title}>{path} · Preview PDF</PdfPageLink>}
    {!docKey && path && <span>{path}</span>}
    {drive && <>
      {' · '}
      <a href={drive} target="_blank" rel="noopener noreferrer">Open on Drive ↗</a>
    </>}
  </div>
}
const grades = [
  ['strong', 'Strong match'], ['weak', 'Weak match'], ['review', 'Review candidates'],
  ['unmatched', 'No qualifying candidate'],
]
const reportStatusOptions = [
  ['', 'All reports'],
  ['matched', 'Matched'],
  ['review', 'Needs review'],
  ['unmatched', 'Not matched'],
]
const chainEvidenceLabels = { top: 'Top match', review: 'Candidate for review', unmatched: 'No candidate' }
const chainEvidenceOrder = { top: 0, review: 1, unmatched: 2 }
const chainStatusOptions = [
  ['', 'All chains'],
  ['matched', 'Matched'],
  ['review', 'Needs review'],
  ['unmatched', 'Not matched'],
]
const reportStatusOf = (grade) => (grade === 'strong' || grade === 'weak') ? 'matched' : (grade || 'unmatched')
const chainStatusOf = (evidence) => evidence === 'top' ? 'matched' : (evidence || 'unmatched')
const statusLabels = { matched: 'Matched', review: 'Needs review', unmatched: 'Not matched' }
const ALLOC_SOURCES = [
  ['all_nep', 'All NEP funded'],
  ['all_hgab', 'All HGAB funded'],
  ['all_senate', 'All SENATE funded'],
  ['nep_only', 'NEP Only'],
  ['hgab_only', 'HGAB Only'],
  ['senate_only', 'Senate Only'],
  ['nep_hgab', 'NEP + HGAB'],
  ['nep_senate', 'NEP + Senate'],
  ['hgab_senate', 'HGAB + Senate'],
  ['nep_hgab_senate', 'NEP + HGAB + Senate'],
]
const VALID_ALLOC = new Set(ALLOC_SOURCES.map(([k]) => k))

function allocFlagsOf(project, fallback) {
  const hasNep = ((project?.nep?.amount_m ?? fallback?.nep_m) ?? 0) > 0
  const hasHgab = ((project?.house_m ?? fallback?.house_m) ?? 0) > 0
  const senateM = project?.restated_by?.sv_m ?? project?.senate?.sv_m ?? 0
  const hasSenate = senateM > 0
  return { hasNep, hasHgab, hasSenate }
}

function matchesAlloc(alloc, project, fallback) {
  if (!alloc) return true
  const { hasNep, hasHgab, hasSenate } = allocFlagsOf(project, fallback)
  switch (alloc) {
    case 'all_nep': return hasNep
    case 'all_hgab': return hasHgab
    case 'all_senate': return hasSenate
    case 'nep_only': return hasNep && !hasHgab && !hasSenate
    case 'hgab_only': return !hasNep && hasHgab && !hasSenate
    case 'senate_only': return !hasNep && !hasHgab && hasSenate
    case 'nep_hgab': return hasNep && hasHgab && !hasSenate
    case 'nep_senate': return hasNep && !hasHgab && hasSenate
    case 'hgab_senate': return !hasNep && hasHgab && hasSenate
    case 'nep_hgab_senate': return hasNep && hasHgab && hasSenate
    default: return true
  }
}
const regionName = r => r || '—'

function download(name, text) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function csv(rows, fields) {
  const cell = v => {
    let s = v == null ? '' : String(v)
    if (typeof v === 'string' && /^[\s]*[=+\-@]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return [fields.map(([name]) => cell(name)).join(','), ...rows.map(r =>
    fields.map(([, get]) => cell(get(r))).join(','))].join('\r\n') + '\r\n'
}
function KPI({ label, value, note, accent, valColor, bar, active, onClick }) {
  const className = 'kpi' + (onClick ? ' fmrdocs-kpi-btn' : '') + (active ? ' is-active' : '')
  const body = <>
    <div className="lab">{label}</div>
    <div className="val">{value}</div>
    {bar}
    <div className="note">{note}</div>
  </>
  if (!onClick) {
    return <div className={className} style={{ '--kpi-accent': accent, '--kpi-val': valColor }}>{body}</div>
  }
  return <button type="button" className={className} style={{ '--kpi-accent': accent, '--kpi-val': valColor }}
    aria-pressed={Boolean(active)} onClick={onClick}>{body}</button>
}
function SplitBar({ parts }) {
  const total = Object.values(parts).reduce((a, b) => a + b, 0)
  return <div className="coverage-bar" aria-label={Object.entries(parts).map(([k, v]) => k + ': ' + v).join(', ')}>
    {Object.entries(parts).filter(([, v]) => v > 0).map(([k, v]) =>
      <span key={k} className={'fmrdocs-' + k} style={{ width: total ? (100 * v / total) + '%' : 0 }} title={k + ': ' + n(v)}/>)}
  </div>
}
function GradeDots({ report }) {
  const g = report.match_grade
  const status = reportStatusOf(g)
  return <span className={'fmrdocs-status fmrdocs-status-' + status} style={{ color: gradeColor[g] }}>
    ● {statusLabels[status]}{g === 'strong' || g === 'weak' ? ` · ${grades.find(([k]) => k === g)?.[1] ?? g}` : ''}
  </span>
}

function MatchStatusChips({ view, status, onChange, counts }) {
  const options = view === 'reports' ? reportStatusOptions : chainStatusOptions
  return <div className="fmrdocs-status-chips" role="group" aria-label="Match status">
    {options.map(([value, label]) => {
      const count = value === '' ? counts.all : counts[value]
      const active = status === value
      return <button
        key={value || 'all'}
        type="button"
        className={'chip fmrdocs-status-chip' + (active ? ' is-active' : '') + (value ? ' fmrdocs-status-' + value : '')}
        aria-pressed={active}
        onClick={() => onChange(value)}
      >{label}{count != null ? ` (${n(count)})` : ''}</button>
    })}
  </div>
}

function RegionTable({ byRegion, onPick }) {
  const rows = Object.entries(byRegion).sort((a, b) => b[1].reports - a[1].reports)
  return <section className="panel"><h2>Regional cross-check</h2>
    <div className="tablewrap"><table className="coverage-summary"><thead><tr>
      <th scope="col">Region folder</th><th scope="col">Reports</th><th scope="col">Strong</th><th scope="col">Weak</th>
      <th scope="col">Review</th><th scope="col">Unmatched</th><th scope="col">Chains</th><th scope="col">Chains with evidence</th><th scope="col">Chain coverage</th>
    </tr></thead><tbody>
      {rows.map(([folder, r]) => <tr key={folder}>
        <td><button className="linkish" onClick={() => onPick(folder)}>{folder} → {r.region}</button></td>
        <td>{n(r.reports)}</td><td>{n(r.strong)}</td><td>{n(r.weak)}</td><td>{n(r.review)}</td><td>{n(r.unmatched)}</td>
        <td>{n(r.chains)}</td><td>{n(r.supported_chains)}</td>
        <td><SplitBar parts={{ strong: r.strong, weak: r.weak, review: r.review, unmatched: r.unmatched }} />{pct(r.supported_chains, r.chains)}</td>
      </tr>)}
    </tbody></table></div>
    <p className="coverage-note">Coverage includes shared exact title matches and reports that rank a chain first with a Strong or Weak grade.</p>
  </section>
}

function MatchContext({ match }) {
  const evidence = match.evidence
  if (!evidence) return null
  const details = [
    `title ${match.title_score}`,
    `region ${evidence.region}`,
    evidence.modifier_only
      ? `same location · work-type ${evidence.report_work_type} → ${evidence.project_work_type}`
      : null,
    evidence.locality,
    evidence.amount === 'agrees' ? `cost matches ${evidence.amount_stages.join(', ')}`
      : evidence.amount === 'differs' ? 'cost differs' : null,
    evidence.endpoint_distance_m != null ? `endpoints within ${n(evidence.endpoint_distance_m)} m` : null,
  ]
  return <small className="coverage-note">{details.filter(Boolean).join(' · ')}</small>
}

function ReportRow({ r, onOpenProject }) {
  return <tr>
    <td><strong>{r.title}</strong>
      {r.ocr_title && r.ocr_title !== r.title && <div className="coverage-note">OCR: {r.ocr_title}</div>}
      {r.work_type && <div className="coverage-note">Work type: {r.work_type}</div>}
      <ReportSourceLinks path={r.path} driveId={r.drive_id} title={r.title} />
    </td>
    <td>{r.region_folder}{r.province_folder ? <><br/>{r.province_folder}</> : ''}</td>
    <td>{n(r.pages)}</td>
    <td>{r.amount ? money(r.amount) : '—'}</td>
    <td>{r.length_km ?? '—'}</td>
    <td><GradeDots report={r}/>{r.match && <div className="coverage-note">
      <button type="button" className="linkish" onClick={() => onOpenProject(r.match.project_id)}>{r.match.project_id}</button><br/>
      score {r.match.score}<br/><MatchContext match={r.match} />
    </div>}</td>
    <td>{r.candidates.length > 1 ? <details><summary>Shared match · {r.candidates.length} chains</summary>
      {r.candidates.slice(1).map(c => <p key={c.project_id}><button type="button" className="linkish" onClick={() => onOpenProject(c.project_id)}>{c.project_id}</button> · {c.grade} · {c.score}<br/>
        <small>{c.title}</small><br/><MatchContext match={c} /></p>)}
    </details> : '—'}</td>
    <td>{r.drive_last_modified ? <small>{String(r.drive_last_modified).split(',').slice(1).join(',').trim() || r.drive_last_modified}</small> : '—'}</td>
  </tr>
}

function ProjectRow({ c, onOpenProject }) {
  const status = chainStatusOf(c.evidence)
  const tone = c.evidence === 'top' ? c.best.grade : c.evidence
  return <tr>
    <td><strong>{c.title}</strong>
      <div><button type="button" className="linkish" onClick={() => onOpenProject(c.project_id)}>{c.project_id} · View provenance</button></div>
    </td>
    <td>{regionName(c.region)}<br/>{c.type}</td>
    <td>{c.house_m != null ? '₱' + c.house_m + 'M' : c.nep_m != null ? '₱' + c.nep_m + 'M (NEP)' : '—'}</td>
    <td><span className={'fmrdocs-status fmrdocs-status-' + status} style={{ color: gradeColor[tone] }}>
      ● {statusLabels[status]}{c.evidence === 'top' && c.best?.grade ? ` · ${grades.find(([k]) => k === c.best.grade)?.[1] ?? c.best.grade}` : ''}
    </span></td>
    <td>{c.reports.length > 0 ? <details><summary>{c.reports.length} report{c.reports.length > 1 ? 's' : ''}{c.shared && ' · Shared match'}</summary>
      {c.reports.map(x => <div key={x.report_id}>
        <strong><PdfPageLink docKey={`fmr-val/${x.path}`} page={1} title={x.title}>{x.title}</PdfPageLink></strong>
        <ReportSourceLinks path={x.path} driveId={x.drive_id} title={x.title} docKey={null} />
        {x.grade} · score {x.score}<br/><MatchContext match={x} />
        {x.otherChains.length > 0 && <details>
          <summary>Shared match · {x.otherChains.length + 1} chains</summary>
          <ul>{x.otherChains.map(other => <li key={other.project_id}>
            <button type="button" className="linkish" onClick={() => onOpenProject(other.project_id)}>{other.project_id}</button>
            {' · '}{other.title}{' · score '}{other.score}<br/><MatchContext match={other} />
          </li>)}</ul>
        </details>}
      </div>)}
    </details> : '—'}</td>
  </tr>
}

const linkStatus = {
  invalid: 'Invalid URL', not_found: 'Not found', restricted: 'Access required',
  unverified: 'Unverified', missing: 'Missing link', opens: 'Opens publicly',
}

function WorkbookLinks() {
  const [audit, setAudit] = useState(null)
  const [scope, setScope] = useState('issues')
  const [query, setQuery] = useState('')
  useEffect(() => {
    fetch('data/fmr/bicam-validation-audit.json')
      .then(r => { if (!r.ok) throw Error(r.status); return r.json() })
      .then(setAudit).catch(() => setAudit(false))
  }, [])
  if (!audit) return <section className="panel" role="status">
    {audit === false ? 'BICAM link check unavailable.' : 'Loading BICAM link check…'}
  </section>

  const primary = audit.rows.filter(r => r.cell.startsWith('G'))
  const funded = primary.filter(r => r.amount > 0)
  const opened = funded.filter(r => r.status === 'opens').length
  const issues = audit.rows.filter(r => r.status !== 'opens')
  const search = query.trim().toLowerCase()
  const groups = [
    ['issues', 'Needs attention', issues],
    ...Object.entries(linkStatus).filter(([status]) => status !== 'opens')
      .map(([status, label]) => [status, label, issues.filter(r => r.status === status)]),
    ['extra', 'Other attachments', audit.rows.filter(r => !r.cell.startsWith('G'))],
    ['all', 'All checks', audit.rows],
  ]
  const shown = groups.find(([key]) => scope === key)[2].filter(r =>
    !search || [r.cell, r.line_id, r.region, r.title, r.viewer, r.url].join(' ').toLowerCase().includes(search))
  const date = new Date(audit.checked).toLocaleString('en-PH', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
  })
  const fields = [
    ['Cell', r => r.cell], ['Line', r => r.line_id], ['Region', r => r.region],
    ['Project', r => r.title], ['BICAM PHP', r => r.amount], ['Status', r => linkStatus[r.status]],
    ['Workbook note', r => r.note], ['URL', r => r.url], ['Viewer title', r => r.viewer],
    ['Checked', () => audit.checked],
  ]
  return <section className="panel fmrdocs-audit" id="workbook-links">
    <h2>BICAM validation report links</h2>
    <p><strong>{opened} of {audit.funded} funded rows</strong> opened a public Google viewer in column G.
      {' '}{audit.funded - opened} funded rows need attention.</p>
    <p className="coverage-note">{audit.workbook} · Sheet1 · Checked {date} Manila time without signing in.
      Opening a viewer does not verify the report contents. Columns H and I are separate attachments.
      Checks include unfunded rows with links or attachment claims.</p>
    <div className="filters">
      <label className="coverage-filter">Link status
        <select value={scope} onChange={e => setScope(e.target.value)}>
          {groups.map(([key, label, rows]) =>
            <option key={key} value={key}>{label} ({n(rows.length)})</option>)}
        </select>
      </label>
      <input type="search" aria-label="Search workbook links" placeholder="Cell, project, region or URL"
        value={query} onChange={e => setQuery(e.target.value)} />
      <button className="chip" disabled={!shown.length}
        onClick={() => download('bicam-validation-links.csv', csv(shown, fields))}>Export link checks</button>
    </div>
    <div className="tablewrap">
      <table><thead><tr>
        <th>Cell</th><th>Status</th><th>Project</th><th>BICAM amount</th><th>Workbook link or note</th>
      </tr></thead><tbody>
        {shown.map(r => <tr key={r.cell}>
          <td>{r.cell}</td>
          <td className={'fmrdocs-link-' + r.status}>{linkStatus[r.status]}</td>
          <td>{r.title}<br/><small className="coverage-note">{r.region} · {r.line_id}</small></td>
          <td>{r.amount ? money(r.amount) : 'Unfunded'}</td>
          <td>{r.status === 'invalid' ? <code>{r.url}</code> : r.url
            ? <a href={r.url} target="_blank" rel="noopener noreferrer">{r.viewer || 'Check on Google ↗'}</a>
            : r.note || 'Blank cell'}
            {r.status === 'missing' && audit.rows.filter(a => a.row === r.row && a.url && a.status === 'opens')
              .map(a => <div key={a.cell}><a href={a.url} target="_blank" rel="noopener noreferrer">
                Separate attachment in {a.cell} ↗</a></div>)}</td>
        </tr>)}
      </tbody></table>
      {!shown.length && <p>No checks match these filters.</p>}
    </div>
  </section>
}

function Dashboard({ data, byId, onOpenProject }) {
  const { summary, by_region: byRegion, reports: allReports, coverage } = data
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const scoreFloor = data.min_score ?? 0.4
  // Candidate cutoff: raises the bar for top-match / grade attribution.
  const [minScore, setMinScore] = useState(() => initialParams.get('min_score') || '')
  const threshold = Math.min(1, Math.max(scoreFloor, Number(minScore) || scoreFloor))
  // Display-only score band: hides rows whose attributed score falls outside
  // the range. Does not change candidates, top matches, or grades.
  // score_min/score_max are canonical; max_score is kept as a short alias.
  const [filterMin, setFilterMin] = useState(
    () => initialParams.get('score_min') || '')
  const [filterMax, setFilterMax] = useState(
    () => initialParams.get('score_max') || initialParams.get('max_score') || '')
  const clampScore = (raw, fallback) => {
    if (raw === '' || raw == null) return fallback
    const n = Number(raw)
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback
  }
  let filterLo = clampScore(filterMin, 0)
  let filterHi = clampScore(filterMax, 1)
  if (filterLo > filterHi) [filterLo, filterHi] = [filterHi, filterLo]
  const scoreFilterActive = filterLo > 0 || filterHi < 1
  const inScoreBand = (score) => score != null && score >= filterLo && score <= filterHi
  const reports = useMemo(() => allReports.map(report => {
    const candidates = report.candidates.filter(candidate => candidate.score >= threshold)
    const match = candidates[0] ?? null
    return { ...report, candidates, match, match_grade: match?.grade ?? 'unmatched' }
  }), [allReports, threshold])
  const chainEvidence = useMemo(() => {
    const candidatesByProject = new Map()
    for (const report of reports) {
      for (const candidate of report.candidates) {
        const entries = candidatesByProject.get(candidate.project_id) ?? []
        const attributed = candidate.exact_title || (candidate.project_id === report.match?.project_id
          && ['strong', 'weak'].includes(report.match_grade))
        entries.push({
          report_id: report.id, title: report.title, path: report.path,
          drive_id: report.drive_id,
          score: candidate.score, grade: attributed ? candidate.grade : 'review',
          amount_agrees: candidate.amount_agrees,
          title_score: candidate.title_score, evidence: candidate.evidence,
          otherChains: report.candidates.filter(other => other.project_id !== candidate.project_id),
        })
        candidatesByProject.set(candidate.project_id, entries)
      }
    }
    return coverage.map(chain => {
      const candidates = candidatesByProject.get(chain.project_id) ?? []
      candidates.sort((a, b) => b.score - a.score)
      const attributed = candidates.find(candidate => candidate.grade !== 'review')
      const best = attributed ?? candidates[0] ?? null
      const second = best ? (candidates.find(candidate => candidate.report_id !== best.report_id) ?? null) : null
      const evidence = attributed ? 'top' : candidates.length ? 'review' : 'unmatched'
      return { ...chain, supported: Boolean(attributed), evidence, best, second, reports: candidates,
        shared: candidates.some(candidate => candidate.otherChains.length > 0) }
    })
  }, [coverage, reports])
  const [view, setView] = useState(() => initialParams.get('view') === 'coverage' ? 'coverage' : 'reports')
  const [status, setStatus] = useState(() => {
    const s = initialParams.get('status') || ''
    return ['matched', 'review', 'unmatched'].includes(s) ? s : ''
  })
  const [grade, setGrade] = useState(() => {
    const g = initialParams.get('grade') || ''
    // Legacy: grade=matched used to mean strong+weak; map onto status.
    if (g === 'matched') return ''
    return g
  })
  const [region, setRegion] = useState(() => initialParams.get('region') || '')
  const [textOnly, setTextOnly] = useState(() => initialParams.get('text') || '')
  const [alloc, setAlloc] = useState(() => {
    const a = initialParams.get('alloc') || ''
    return VALID_ALLOC.has(a) ? a : ''
  })
  const [query, setQuery] = useState(() => initialParams.get('q') || '')
  const [sharedOnly, setSharedOnly] = useState(() => initialParams.get('shared') === '1')
  const [page, setPage] = useState(1)

  // Keep URL query parameters in sync with active filters.
  useEffect(() => {
    const params = new URLSearchParams()
    if (view !== 'reports') params.set('view', view)
    if (region) params.set('region', region)
    if (status) params.set('status', status)
    if (grade) params.set('grade', grade)
    if (view === 'reports' && textOnly) params.set('text', textOnly)
    if (alloc) params.set('alloc', alloc)
    if (query.trim()) params.set('q', query.trim())
    if (sharedOnly) params.set('shared', '1')
    if (threshold !== scoreFloor) params.set('min_score', String(threshold))
    if (filterLo > 0) params.set('score_min', String(filterLo))
    if (filterHi < 1) params.set('score_max', String(filterHi))
    const qs = params.toString()
    const nextUrl = window.location.pathname + (qs ? '?' + qs : '') + window.location.hash
    window.history.replaceState(null, '', nextUrl)
  }, [view, region, status, grade, textOnly, alloc, query, sharedOnly, threshold, scoreFloor, filterLo, filterHi])

  const reportMatchesAlloc = (r, key) => !key || (r.match ? matchesAlloc(key, byId.get(r.match.project_id), r.match) : false)
  const chainMatchesAlloc = (c, key) => matchesAlloc(key, byId.get(c.project_id), c)
  const reportMatchesStatus = (r, key) => !key || reportStatusOf(r.match_grade) === key
  const chainMatchesStatus = (c, key) => !key || chainStatusOf(c.evidence) === key
  const reportMatchesGrade = (r, key) => {
    if (!key) return true
    if (key === 'matched') return reportStatusOf(r.match_grade) === 'matched'
    return r.match_grade === key
  }
  const chainMatchesGrade = (c, key) => {
    if (!key) return true
    if (key === 'matched') return c.supported
    return c.evidence === key || (c.supported && c.best?.grade === key)
  }

  // Seed status from legacy ?grade=matched links.
  useEffect(() => {
    if (initialParams.get('grade') === 'matched' && !status) setStatus('matched')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const baseReports = useMemo(() => reports.filter(r => reportMatchesStatus(r, status) &&
    reportMatchesGrade(r, grade) &&
    (!sharedOnly || r.candidates.length > 1) &&
    (!region || r.region_folder === region) &&
    (!textOnly || (textOnly === 'text' ? r.has_text : !r.has_text)) &&
    (!scoreFilterActive || inScoreBand(r.match?.score)) &&
    [r.title, r.ocr_title, r.match?.title, r.path].join(' ').toLowerCase().includes(query.trim().toLowerCase())),
  [reports, status, grade, region, textOnly, query, sharedOnly, scoreFilterActive, filterLo, filterHi])

  const baseCoverage = useMemo(() => chainEvidence.filter(c => chainMatchesStatus(c, status) &&
    chainMatchesGrade(c, grade) &&
    (!sharedOnly || c.shared) &&
    (!region || regionName(c.region) === (byRegion[region]?.region ?? region)) &&
    (!scoreFilterActive || inScoreBand(c.best?.score)) &&
    [c.title, c.project_id, ...c.reports.flatMap(report => [report.title, report.path])].join(' ').toLowerCase().includes(query.trim().toLowerCase())),
  [chainEvidence, status, grade, region, byRegion, query, sharedOnly, scoreFilterActive, filterLo, filterHi])

  const allocCounts = useMemo(() => {
    const counts = Object.fromEntries(ALLOC_SOURCES.map(([k]) => [k, 0]))
    if (view === 'reports') {
      for (const r of baseReports) {
        if (!r.match) continue
        const p = byId.get(r.match.project_id)
        for (const [k] of ALLOC_SOURCES) if (matchesAlloc(k, p, r.match)) counts[k]++
      }
    } else {
      for (const c of baseCoverage) {
        const p = byId.get(c.project_id)
        for (const [k] of ALLOC_SOURCES) if (matchesAlloc(k, p, c)) counts[k]++
      }
    }
    return counts
  }, [view, baseReports, baseCoverage, byId])

  const matchedReports = useMemo(() => baseReports
    .filter(r => reportMatchesAlloc(r, alloc))
    .sort((a, b) => (gradeOrder(a.match_grade) - gradeOrder(b.match_grade)) || (b.match?.score ?? 0) - (a.match?.score ?? 0) || a.title.localeCompare(b.title)), [baseReports, alloc, byId])

  const matchedCoverage = useMemo(() => baseCoverage
    .filter(c => chainMatchesAlloc(c, alloc))
    .sort((a, b) => chainEvidenceOrder[a.evidence] - chainEvidenceOrder[b.evidence]
      || (b.house_m ?? b.nep_m ?? 0) - (a.house_m ?? a.nep_m ?? 0)), [baseCoverage, alloc, byId])

  const budgetOf = (project, fallback) => {
    const nep = (project?.nep?.amount_m ?? fallback?.nep_m ?? 0) * 1e6
    const hgab = (project?.house_m ?? fallback?.house_m ?? 0) * 1e6
    const senate = (project?.restated_by?.sv_m ?? project?.senate?.sv_m ?? 0) * 1e6
    if (alloc === 'all_nep' || alloc === 'nep_only') return nep
    if (alloc === 'all_hgab' || alloc === 'hgab_only') return hgab
    if (alloc === 'all_senate' || alloc === 'senate_only') return senate
    return senate || hgab || nep
  }

  const budgetBasisLabel = alloc === 'all_nep' || alloc === 'nep_only' ? 'NEP'
    : alloc === 'all_hgab' || alloc === 'hgab_only' ? 'HGAB'
    : alloc === 'all_senate' || alloc === 'senate_only' ? 'Senate'
    : 'Senate / HGAB / NEP'

  const liveSummary = useMemo(() => {
    let withText = 0, strong = 0, weak = 0, review = 0, unmatched = 0
    let agree = 0, differ = 0
    const linkedChainIds = new Set()
    let linkedBudget = 0
    for (const r of matchedReports) {
      if (r.has_text) withText++
      if (r.match_grade === 'strong') strong++
      else if (r.match_grade === 'weak') weak++
      else if (r.match_grade === 'review') review++
      else unmatched++
      if (r.match?.amount_agrees === true) agree++
      else if (r.match?.amount_agrees === false) differ++
      if (r.match?.project_id && !linkedChainIds.has(r.match.project_id)) {
        linkedChainIds.add(r.match.project_id)
        linkedBudget += budgetOf(byId.get(r.match.project_id), r.match)
      }
    }

    let supportedChains = 0, strongChains = 0, weakChains = 0, attributedReports = 0
    let reviewChains = 0, unmatchedChains = 0
    let totalBudget = 0, coveredBudget = 0, unmatchedBudget = 0
    let nepFunded = 0, hgabFunded = 0, senateFunded = 0
    for (const c of matchedCoverage) {
      const p = byId.get(c.project_id)
      const amt = budgetOf(p, c)
      const flags = allocFlagsOf(p, c)
      if (flags.hasNep) nepFunded++
      if (flags.hasHgab) hgabFunded++
      if (flags.hasSenate) senateFunded++
      totalBudget += amt
      if (c.supported) {
        supportedChains++
        coveredBudget += amt
        attributedReports += c.reports.filter(report => report.grade !== 'review').length
        if (c.best?.grade === 'strong') strongChains++
        else if (c.best?.grade === 'weak') weakChains++
      } else if (c.evidence === 'review') {
        reviewChains++
      } else {
        unmatchedChains++
        unmatchedBudget += amt
      }
    }
    return {
      reports: matchedReports.length,
      with_text: withText,
      image_only: matchedReports.length - withText,
      strong, weak, review, unmatched,
      agree, differ, checkedAmount: agree + differ,
      linkedChains: linkedChainIds.size,
      linkedBudget,
      chains: matchedCoverage.length,
      supported_chains: supportedChains,
      reviewChains, unmatchedChains,
      strongChains, weakChains, attributedReports,
      totalBudget, coveredBudget, unmatchedBudget,
      nepFunded, hgabFunded, senateFunded,
    }
  }, [matchedReports, matchedCoverage, byId, alloc])

  const clearScoreFilter = () => { setFilterMin(''); setFilterMax(''); setPage(1) }
  const clearAllFilters = () => {
    setStatus(''); setGrade(''); setRegion(''); setTextOnly(''); setAlloc(''); setQuery('')
    setSharedOnly(false); setMinScore(''); clearScoreFilter()
  }
  const change = setter => value => { setter(value); setPage(1) }
  const setMatchStatus = (next) => {
    change(setStatus)(next)
    // Drop fine-grained grade when it conflicts with the chosen status bucket.
    if (next === 'matched' && grade && grade !== 'strong' && grade !== 'weak') change(setGrade)('')
    if ((next === 'review' || next === 'unmatched') && grade && grade !== next) change(setGrade)('')
  }
  const toggleMatchStatus = (next) => setMatchStatus(status === next ? '' : next)
  const activeFilters = [
    threshold !== scoreFloor && {
      key: 'min_score', label: `Candidate cutoff ${threshold}`,
      clear: () => change(setMinScore)(''),
    },
    scoreFilterActive && {
      key: 'score_filter', label: `Shown score ${filterLo}–${filterHi}`,
      clear: clearScoreFilter,
    },
    sharedOnly && { key: 'shared', label: 'Shared matches', clear: () => change(setSharedOnly)(false) },
    region && { key: 'region', label: `Region: ${region}`, clear: () => change(setRegion)('') },
    status && { key: 'status', label: `Status: ${statusLabels[status]}`, clear: () => change(setStatus)('') },
    grade && { key: 'grade', label: (view === 'coverage' ? chainEvidenceLabels[grade] : null)
      ?? grades.find(([k]) => k === grade)?.[1] ?? grade, clear: () => change(setGrade)('') },
    view === 'reports' && textOnly && { key: 'text', label: textOnly === 'text' ? 'With text layer' : 'Image-only scans', clear: () => change(setTextOnly)('') },
    alloc && { key: 'alloc', label: `Allocation: ${ALLOC_SOURCES.find(([k]) => k === alloc)?.[1] ?? alloc}`, clear: () => change(setAlloc)('') },
    query.trim() && { key: 'q', label: `Search: “${query.trim()}”`, clear: () => change(setQuery)('') },
  ].filter(Boolean)

  // Status chips count against the current filter scope excluding status.
  const statusChipCounts = useMemo(() => {
    if (view === 'reports') {
      const pool = reports.filter(r => reportMatchesGrade(r, grade) &&
        (!sharedOnly || r.candidates.length > 1) &&
        (!region || r.region_folder === region) &&
        (!textOnly || (textOnly === 'text' ? r.has_text : !r.has_text)) &&
        (!scoreFilterActive || inScoreBand(r.match?.score)) &&
        reportMatchesAlloc(r, alloc) &&
        [r.title, r.ocr_title, r.match?.title, r.path].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
      const counts = { all: pool.length, matched: 0, review: 0, unmatched: 0 }
      for (const r of pool) counts[reportStatusOf(r.match_grade)]++
      return counts
    }
    const pool = chainEvidence.filter(c => chainMatchesGrade(c, grade) &&
      (!sharedOnly || c.shared) &&
      (!region || regionName(c.region) === (byRegion[region]?.region ?? region)) &&
      (!scoreFilterActive || inScoreBand(c.best?.score)) &&
      chainMatchesAlloc(c, alloc) &&
      [c.title, c.project_id, ...c.reports.flatMap(report => [report.title, report.path])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    const counts = { all: pool.length, matched: 0, review: 0, unmatched: 0 }
    for (const c of pool) counts[chainStatusOf(c.evidence)]++
    return counts
  }, [view, reports, chainEvidence, grade, sharedOnly, region, textOnly, scoreFilterActive, filterLo, filterHi, alloc, query, byRegion, byId])

  const items = view === 'reports' ? matchedReports : matchedCoverage
  const maxPage = Math.max(1, Math.ceil(items.length / 50))
  const current = Math.min(page, maxPage)
  const visible = items.slice((current - 1) * 50, current * 50)

  const reportCsv = [['report_id', r => r.id], ['filename_title', r => r.title],
    ['ocr_title', r => r.ocr_title], ['work_type', r => r.work_type],
    ['region_folder', r => r.region_folder], ['province_folder', r => r.province_folder],
    ['pages', r => r.pages], ['has_text', r => r.has_text], ['report_amount_php', r => r.amount], ['length_km', r => r.length_km],
    ['match_status', r => reportStatusOf(r.match_grade)],
    ['grade', r => r.match_grade], ['matched_project_id', r => r.match?.project_id], ['matched_title', r => r.match?.title],
    ['score', r => r.match?.score], ['amount_agrees', r => r.match?.amount_agrees], ['path', r => r.path],
    ['drive_id', r => r.drive_id],
    ['drive_url', r => driveFileUrl(r.drive_id)],
    ['drive_last_modified', r => r.drive_last_modified],
    ['modifier_only', r => r.match?.evidence?.modifier_only],
    ['project_work_type', r => r.match?.evidence?.project_work_type],
    ['title_score', r => r.match?.title_score], ['locality', r => r.match?.evidence?.locality],
    ['amount_stages', r => r.match?.evidence?.amount_stages?.join(' | ')],
    ['endpoint_distance_m', r => r.match?.evidence?.endpoint_distance_m],
    ['shared_match', r => r.candidates.length > 1], ['candidate_chain_ids', r => r.candidates.map(c => c.project_id).join(' | ')]]
  const coverageCsv = [['project_id', c => c.project_id], ['title', c => c.title], ['region', c => c.region], ['type', c => c.type],
    ['house_m', c => c.house_m], ['nep_m', c => c.nep_m], ['supported', c => c.supported],
    ['match_status', c => chainStatusOf(c.evidence)], ['evidence', c => c.evidence],
    ['best_report', c => c.best?.report_id], ['best_report_title', c => c.best?.title], ['best_report_path', c => c.best?.path],
    ['best_drive_url', c => driveFileUrl(c.best?.drive_id)],
    ['best_score', c => c.best?.score], ['best_grade', c => c.best?.grade],
    ['title_score', c => c.best?.title_score], ['locality', c => c.best?.evidence?.locality],
    ['amount_stages', c => c.best?.evidence?.amount_stages?.join(' | ')],
    ['endpoint_distance_m', c => c.best?.evidence?.endpoint_distance_m],
    ['second_report', c => c.second?.report_id], ['second_report_title', c => c.second?.title], ['second_report_path', c => c.second?.path],
    ['second_drive_url', c => driveFileUrl(c.second?.drive_id)],
    ['second_score', c => c.second?.score], ['second_grade', c => c.second?.grade],
    ['second_title_score', c => c.second?.title_score], ['second_locality', c => c.second?.evidence?.locality],
    ['second_amount_stages', c => c.second?.evidence?.amount_stages?.join(' | ')],
    ['second_endpoint_distance_m', c => c.second?.evidence?.endpoint_distance_m],
    ['report_count', c => c.reports.length], ['shared_match', c => c.shared]]

  return <main className="coverage-main">
    <WorkbookLinks />
    <section className="panel"><h2>Document source and scope</h2>
      <div className="filters">
        <label className="coverage-filter">Analysis view
          <select value={view} onChange={e => { setView(e.target.value); setStatus(''); setGrade(''); setPage(1) }}>
            <option value="reports">Validation reports</option>
            <option value="coverage">FMR chains</option>
          </select>
        </label>
        <label className="coverage-filter">Region folder
          <select value={region} onChange={e => change(setRegion)(e.target.value)}>
            <option value="">All</option>
            {Object.keys(byRegion).map(f => <option key={f} value={f}>{f} → {byRegion[f].region}</option>)}
          </select>
        </label>
        <label className="coverage-filter">Candidate score cutoff
          <input type="number" min={scoreFloor} max="1" step="0.001" placeholder={String(scoreFloor)}
            title="Raises the bar for top-match assignment and grade. Does not merely hide rows."
            value={minScore} onChange={e => change(setMinScore)(e.target.value)}
            onBlur={() => { if (minScore) setMinScore(String(threshold)) }} />
        </label>
        <label className="coverage-filter">Shown score
          <span className="coverage-score-range">
            <input type="number" min="0" max="1" step="0.01" inputMode="decimal"
              aria-label="Minimum shown score" placeholder="0.0"
              title="Display filter only — does not change top matches or grades."
              value={filterMin} onChange={e => change(setFilterMin)(e.target.value)}
              onBlur={() => { if (filterMin !== '') setFilterMin(String(filterLo)) }} />
            <span aria-hidden="true">to</span>
            <input type="number" min="0" max="1" step="0.01" inputMode="decimal"
              aria-label="Maximum shown score" placeholder="1.0"
              title="Display filter only — does not change top matches or grades."
              value={filterMax} onChange={e => change(setFilterMax)(e.target.value)}
              onBlur={() => { if (filterMax !== '') setFilterMax(String(filterHi)) }} />
          </span>
        </label>
        {view === 'reports' && <label className="coverage-filter">Match grade
          <select value={grade} onChange={e => change(setGrade)(e.target.value)}>
            <option value="">All</option>
            {grades.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>}
        {view === 'reports' && <label className="coverage-filter">Text layer
          <select value={textOnly} onChange={e => change(setTextOnly)(e.target.value)}>
            <option value="">All</option>
            <option value="text">With text layer</option>
            <option value="image">Image-only scans</option>
          </select>
        </label>}
        {view === 'coverage' && <label className="coverage-filter">Chain evidence
          <select value={grade} onChange={e => change(setGrade)(e.target.value)}>
            <option value="">All</option>
            {Object.entries(chainEvidenceLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>}
        <label className="coverage-filter">Budget allocation source
          <select value={alloc} onChange={e => change(setAlloc)(e.target.value)}>
            <option value="">All ({n(view === 'reports' ? baseReports.length : baseCoverage.length)})</option>
            {ALLOC_SOURCES.map(([k, l]) => (
              <option key={k} value={k}>{l} ({n(allocCounts[k])})</option>
            ))}
          </select>
        </label>
        <button className="chip" onClick={clearAllFilters}>Clear filters</button>
      </div>
      <p className="coverage-note">Source drop: {data.source}. {n(summary.reports)} PDF validation reports matched against {n(summary.chains)} FMR budget chains by
        title and available supporting evidence within each region. {n(summary.with_text)} reports have a PDF text layer; {n(summary.image_only)} are
        image-only scans scored using filenames and folders. Candidate score cutoff changes which chain is the top match; shown score only hides rows (inventory scores start at {scoreFloor}).{' '}
        <a href={data.source_drive_url} target="_blank" rel="noopener noreferrer">Open upstream Drive folder ↗</a></p>
    </section>
    {activeFilters.length > 0 && (
      <div className="fmrdocs-scope" role="status">
        <span>Active scope ({view === 'reports' ? 'Validation reports' : 'FMR chains'}):</span>
        {activeFilters.map(f => (
          <span key={f.key} className="fmrdocs-scope-tag">
            {f.label}
            <button type="button" aria-label={`Remove ${f.label}`} onClick={f.clear}>×</button>
          </span>
        ))}
        <button type="button" className="linkish" onClick={clearAllFilters}>Reset all</button>
      </div>
    )}
    <div className="kpirow fmrdocs-kpis" role="group" aria-label="Match status filters">
      {view === 'reports' ? <>
        <KPI
          label="Validation reports"
          value={n(statusChipCounts.all)}
          accent="var(--nep)"
          active={!status}
          onClick={() => setMatchStatus('')}
          note={status
            ? `${n(items.length)} shown · ${statusLabels[status].toLowerCase()} · click to clear`
            : `${statusChipCounts.all !== summary.reports ? `of ${n(summary.reports)} total · ` : ''}${n(summary.with_text)} text · ${n(summary.image_only)} scans`}
        />
        <KPI
          label="Matched"
          value={n(statusChipCounts.matched)}
          accent="var(--senate)"
          valColor="var(--senate)"
          active={status === 'matched'}
          onClick={() => toggleMatchStatus('matched')}
          note={`${pct(statusChipCounts.matched, statusChipCounts.all)} of reports · click to list`}
        />
        <KPI
          label="Needs review"
          value={n(statusChipCounts.review)}
          accent="var(--house)"
          valColor={statusChipCounts.review ? 'var(--house)' : 'var(--text)'}
          active={status === 'review'}
          onClick={() => toggleMatchStatus('review')}
          note="Top candidate below attribution threshold · click to list"
        />
        <KPI
          label="Not matched"
          value={n(statusChipCounts.unmatched)}
          accent={statusChipCounts.unmatched ? 'var(--cut)' : 'var(--line)'}
          valColor={statusChipCounts.unmatched ? 'var(--cut)' : 'var(--text)'}
          active={status === 'unmatched'}
          onClick={() => toggleMatchStatus('unmatched')}
          note="No qualifying FMR chain candidate · click to list"
        />
        <KPI
          label={`Linked budget (${budgetBasisLabel})`}
          value={shortMoney(liveSummary.linkedBudget)}
          accent="var(--da)"
          note={`across ${n(liveSummary.linkedChains)} distinct matched chains in list`}
        />
        <KPI
          label="Report cost agreement"
          value={liveSummary.checkedAmount ? pct(liveSummary.agree, liveSummary.checkedAmount) : '—'}
          accent="var(--reinstated)"
          note={liveSummary.checkedAmount
            ? `${n(liveSummary.agree)} agree · ${n(liveSummary.differ)} differ`
            : 'no extracted costs in list'}
        />
      </> : <>
        <KPI
          label="FMR chains"
          value={n(statusChipCounts.all)}
          accent="var(--nep)"
          active={!status}
          onClick={() => setMatchStatus('')}
          note={`${statusChipCounts.all !== summary.chains ? `of ${n(summary.chains)} total · ` : ''}${n(liveSummary.nepFunded)} NEP · ${n(liveSummary.hgabFunded)} HGAB · ${n(liveSummary.senateFunded)} Senate in list`}
        />
        <KPI
          label="Matched"
          value={n(statusChipCounts.matched)}
          accent="var(--senate)"
          valColor="var(--senate)"
          active={status === 'matched'}
          onClick={() => toggleMatchStatus('matched')}
          note={`${pct(statusChipCounts.matched, statusChipCounts.all)} covered · click to list`}
        />
        <KPI
          label="Needs review"
          value={n(statusChipCounts.review)}
          accent="var(--house)"
          active={status === 'review'}
          onClick={() => toggleMatchStatus('review')}
          note="Candidate present, not attributed · click to list"
        />
        <KPI
          label="Not matched"
          value={n(statusChipCounts.unmatched)}
          accent="var(--cut)"
          valColor={statusChipCounts.unmatched ? 'var(--cut)' : 'var(--text)'}
          active={status === 'unmatched'}
          onClick={() => toggleMatchStatus('unmatched')}
          note={`${shortMoney(liveSummary.unmatchedBudget)} with no candidate in list`}
        />
        <KPI
          label={`Filtered budget (${budgetBasisLabel})`}
          value={shortMoney(liveSummary.totalBudget)}
          accent="var(--da)"
          note={`${pct(liveSummary.coveredBudget, liveSummary.totalBudget)} covered (${shortMoney(liveSummary.coveredBudget)})`}
        />
        <KPI
          label="Attributed reports"
          value={n(liveSummary.attributedReports)}
          accent="var(--reinstated)"
          note={liveSummary.supported_chains
            ? `avg ${(liveSummary.attributedReports / liveSummary.supported_chains).toFixed(1)} reports per covered chain`
            : 'no covered chains in list'}
        />
      </>}
    </div>
    <section className="panel" id="fmrdocs-records"><h2>Validation report list</h2>
      <p className="coverage-note">{view === 'reports'
        ? 'Browse every validation report and filter by match status: matched to an FMR chain, needs review, or not matched.'
        : 'Browse every FMR budget chain and filter by whether a validation report was attributed, needs review, or is missing.'}</p>
      <MatchStatusChips
        view={view}
        status={status}
        onChange={(value) => setMatchStatus(value && value === status ? '' : value)}
        counts={statusChipCounts}
      />
      <div className="filters coverage-controls">
        <label><input type="checkbox" checked={sharedOnly} onChange={e => change(setSharedOnly)(e.target.checked)}/> Shared matches only</label>
        <input type="search" aria-label="Search records" placeholder="Title, ID, path, candidate…" value={query}
          onChange={e => change(setQuery)(e.target.value)}/>
      </div>
      <div className="coverage-toolbar">
        <span role="status">{n(items.length)} {view === 'reports' ? 'reports' : 'chains'}
          {status ? ` · ${statusLabels[status].toLowerCase()}` : ''} · page {current} of {maxPage}</span>
        <button className="chip" onClick={() => download('fmr-docs-' + view + '.csv', csv(items, view === 'reports' ? reportCsv : coverageCsv))}>Export filtered CSV</button>
      </div>
      <div className="tablewrap coverage-record-table">
        {view === 'reports' ? <table><thead><tr>
          <th scope="col">Report (filename title)</th><th scope="col">Region</th><th scope="col">Pages</th>
          <th scope="col">Reported cost</th><th scope="col">Length (km)</th><th scope="col">Match status</th><th scope="col">Other candidates</th><th scope="col">Drive last modified</th>
        </tr></thead><tbody>{visible.map(r => <ReportRow key={r.id} r={r} onOpenProject={onOpenProject}/>)}</tbody></table>
        : <table><thead><tr>
          <th scope="col">FMR chain</th><th scope="col">Region / type</th><th scope="col">Amount</th>
          <th scope="col">Match status</th><th scope="col">Validation reports</th>
        </tr></thead><tbody>{visible.map(c => <ProjectRow key={c.project_id} c={c} onOpenProject={onOpenProject}/>)}</tbody></table>}
      </div>
      {!items.length && <p>No records match the selected filters.</p>}
      <div className="coverage-toolbar">
        <button className="chip" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
        <button className="chip" disabled={current === maxPage} onClick={() => setPage(current + 1)}>Next</button>
      </div>
    </section>
    <RegionTable byRegion={byRegion} onPick={change(setRegion)} />
    <section className="panel"><h2>Methodology and limits</h2>
      <p className="coverage-note">The report folder determines the candidate region. Scores start with title similarity and adjust for province, municipality, reported cost, and GPS endpoints when available.
        Strong starts at 0.75, Weak at 0.55, and the candidate cutoff is {data.min_score ?? 0.4}.
        Exact normalized titles stay Strong. Other top scores less than 0.05 apart go to Review.
        Report costs are compared with positive amounts across the budget stages. Image-only PDFs use filename and folder evidence. Treat every grade as
        evidence to verify, not certified identity. This inventory does not validate document authenticity, signatures, or completeness of the underlying ANNEX C forms.</p>
    </section>
  </main>
}

function gradeOrder(g) { return { strong: 0, weak: 1, review: 2, unmatched: 3 }[g] ?? 4 }

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const ledger = useLedger()
  const projects = useMemo(
    () => fmrChains(ledger),
    [ledger],
  )
  const [selection, setSelection] = useState(null)
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const selectedProject = selection ? byId.get(selection.id) : null
  useEffect(() => {
    fetch(new URL('data/fmr-docs.json', window.location.href))
      .then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json() })
      .then(setData).catch(e => setError(e.message))
  }, [])
  return <><PageHeader program="fmr" section="docs"
      title="FMR Validation Report Cross-Check — FY2027"
      sub="DA ANNEX C validation reports · FMR budget chains · regional title matching" />
    {error ? <main><p role="alert">Unable to load cross-check data: {error}</p></main>
      : data ? <Dashboard data={data} byId={byId} onOpenProject={(id) => setSelection({ id })}/>
      : <main role="status">Loading validation-report cross-check…</main>}
    {selectedProject && <Detail key={`${selection.id}:${selection.stage || ''}`} rec={selectedProject}
      initialStage={selection.stage} projects={projects}
      onClose={() => setSelection(null)}
      onJump={(id, stage) => { if (byId.has(id)) setSelection({ id, stage }) }} />}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
