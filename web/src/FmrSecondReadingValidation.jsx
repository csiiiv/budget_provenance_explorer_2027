import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { attachSecondReading, matchSenateAnnexes } from './fmrSecondReading.mjs'
import {
  FLAGS_FILE_NAME,
  isConfirmedMatch,
  isFlagged,
  loadFlagStore,
  mergeFlagStores,
  parseFlagStore,
  saveFlagStore,
  serializeFlagStore,
  upsertFlag,
} from './fmrSecondReadingFlags.mjs'
import sourcePdf from '../../senate_2nd_reading/Annex A-1. DA- Details of Farm-to-Market Roads.pdf?url'
import './styles.css'

const annexUrl = './data/fmr/senate-second-reading.json'
const projectsUrl = './data/fmr/projects.json'
const docsUrl = './data/fmr-docs.json'
const workbookUrl = './data/fmr/senate-workbook-val-reports.json'
const workbookSheetUrl = 'https://docs.google.com/spreadsheets/d/1ePwhIUwn5LJ57HOPUt7dj1TbLOksYPTw62-TGAf8EB8/edit?gid=436587335#gid=436587335'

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

function ReportLink({ report, label, suffix = null }) {
  if (!report) return null
  const { filename, directory } = splitPath(report.path)
  const href = report.url || driveFileUrl(report.drive_id)
  const meta = [label, report.grade, report.score != null ? String(report.score) : null]
    .filter(Boolean).join(' · ')
  return <div className="fmr-vr-drive">
    {href
      ? <a href={href} target="_blank" rel="noopener noreferrer">{filename || 'Open on Drive ↗'}</a>
      : <span>{filename || '—'}</span>}
    {directory && <div><small>{directory}</small></div>}
    {(meta || suffix) && <div className="fmr-vr-drive-meta">
      {meta && <small>{meta}</small>}
      {suffix}
    </div>}
  </div>
}

function workbookAsReport(workbook) {
  if (!workbook?.drive_id && !workbook?.url) return null
  return {
    report_id: workbook.fmr_report_id || `workbook:${workbook.drive_id || workbook.row}`,
    path: workbook.mirror_path || workbook.path || '',
    drive_id: workbook.drive_id || null,
    url: workbook.url || null,
    grade: workbook.drop_status === 'manifest_id' ? 'workbook' : (workbook.drop_status || 'workbook'),
    score: null,
    source: 'da_sheet',
    project_id: workbook.chain_id || null,
  }
}

/** Overlay a manual “mark as match” confirmation onto the inventory entry. */
function resolveEntry(entry, flag) {
  if (!entry) return null
  if (entry.attributed || !isConfirmedMatch(flag)) return entry
  const report = (entry.candidates ?? []).find((candidate) =>
    candidate.report_id === flag.confirmed_report_id)
    || workbookAsReport(entry.workbook)
    || entry.candidates?.[0]
  if (!report) return entry
  return {
    ...entry,
    attributed: { ...report, grade: 'confirmed' },
    manual: true,
  }
}

/** Attributed best (auto or manually confirmed), else DA-sheet link + ranked possibles. */
function ValidationDriveCell({ entry, rowId, flag, onConfirm }) {
  if (!entry) return '—'

  // Inventory-attributed match — read-only Drive link.
  if (entry.attributed && !entry.manual) {
    return <div className="fmr-vr-drive-stack">
      <ReportLink report={entry.attributed} label="attributed" />
      {entry.workbook?.url && entry.workbook.drive_id !== entry.attributed.drive_id && (
        <ReportLink report={workbookAsReport(entry.workbook)} label="DA sheet link" />
      )}
    </div>
  }

  const workbookReport = workbookAsReport(entry.workbook)
  const possibles = entry.candidates ?? []
  // Prefer the DA sheet hyperlink first, then fmr-docs candidates (deduped by drive/report id).
  const ranked = []
  const seen = new Set()
  const push = (report, label) => {
    if (!report) return
    const key = report.drive_id || report.report_id
    if (!key || seen.has(key)) return
    seen.add(key)
    ranked.push({ report, label })
  }
  push(workbookReport, entry.workbook?.drop_status === 'manifest_id'
    ? 'DA sheet · in drop'
    : 'DA sheet link')
  for (const report of possibles) push(report)

  if (!ranked.length) {
    if (entry.attributed) {
      return <ReportLink report={entry.attributed} label="confirmed match" />
    }
    return '—'
  }

  const confirmedId = isConfirmedMatch(flag) ? flag.confirmed_report_id : null
  const confirmed = Boolean(confirmedId)

  return <div className="fmr-vr-possible">
    <div className="fmr-vr-possible-lab">
      {confirmed
        ? 'Confirmed match · local only · uncheck to undo'
        : `Possible match${ranked.length > 1 ? `es (${ranked.length})` : ''} · DA sheet link first · check one to mark as match`}
    </div>
    {ranked.map(({ report, label }) => {
      const checked = confirmedId === report.report_id
      const name = splitPath(report.path).filename || report.report_id
      return <div key={report.report_id} className="fmr-vr-possible-row">
        <ReportLink
          report={report}
          label={checked ? 'confirmed match' : label}
          suffix={<label className="fmr-vr-match-check">
            <input
              type="checkbox"
              checked={checked}
              aria-label={`Mark ${name} as match`}
              onChange={(event) => {
                if (!onConfirm) return
                onConfirm(rowId, event.target.checked ? report.report_id : null)
              }}
            />
            <span className="fmr-vr-match-check-lab">{checked ? 'Match' : 'Match?'}</span>
          </label>}
        />
      </div>
    })}
  </div>
}

function packReport(reportMeta, full, projectId) {
  return {
    report_id: reportMeta.report_id,
    path: reportMeta.path || full?.path || '',
    drive_id: full?.drive_id ?? null,
    grade: reportMeta.grade,
    score: reportMeta.score,
    exact_title: Boolean(reportMeta.exact_title),
    project_id: projectId,
  }
}

const titleKey = (title) => (title || '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Strip glued coords / soft hyphens so annex titles join the DA sheet. */
function softTitleKey(title) {
  let text = titleKey(title)
  text = text.replace(/\s*\(\d+\)\s*-?\d+\.\d+\s*,\s*-?\d+\.\d+.*$/, '')
  text = text.replace(/-?\d+\.\d+\s*,\s*-?\d+\.\d+/g, ' ')
  text = text.replace(/brgy\./g, 'barangay ').replace(/brgy /g, 'barangay ')
  text = text.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text
}

function amountKey(amountM) {
  return Math.round((Number(amountM) || 0) * 1000) / 1000
}

function indexWorkbookMatches(workbook) {
  const byChain = new Map()
  const byTitleAmount = new Map()
  const bySoftAmount = new Map()
  for (const row of workbook?.records ?? []) {
    if (row.chain_id && !byChain.has(row.chain_id)) byChain.set(row.chain_id, row)
    const amt = amountKey(row.amount_m)
    const exact = `${titleKey(row.title)}|${amt}`
    if (!byTitleAmount.has(exact)) byTitleAmount.set(exact, row)
    const soft = `${softTitleKey(row.title)}|${amt}`
    if (!bySoftAmount.has(soft)) bySoftAmount.set(soft, row)
  }
  return { byChain, byTitleAmount, bySoftAmount }
}

function lookupWorkbook(indexes, project, annexRow) {
  if (!indexes) return null
  if (project?.id && indexes.byChain.has(project.id)) return indexes.byChain.get(project.id)
  const title = annexRow?.senate_title || annexRow?.hb_title || project?.title || ''
  const amountM = amountKey(((annexRow?.sv ?? project?.secondReading?.sv ?? 0) || 0) / 1e6)
  return indexes.byTitleAmount.get(`${titleKey(title)}|${amountM}`)
    || indexes.bySoftAmount.get(`${softTitleKey(title)}|${amountM}`)
    || null
}

/**
 * Map each second-reading annex row id → attributed best report (if any),
 * retained fmr-docs candidates, and the DA workbook Drive-sheet link.
 */
function buildReportIndex(projects, annex, docs, workbook) {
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
  const floor = docs.min_score ?? 0.4
  const reportsById = new Map((docs.reports ?? []).map((report) => [report.id, report]))
  const workbookIndex = indexWorkbookMatches(workbook)
  const bestByProject = new Map()
  for (const chain of docs.coverage ?? []) {
    if (chain.best?.report_id) bestByProject.set(chain.project_id, chain.best)
  }

  // All retained candidates per chain (same floor as Overview / FMR docs).
  const candidatesByProject = new Map()
  for (const report of docs.reports ?? []) {
    const retained = (report.candidates ?? []).filter((candidate) => candidate.score >= floor)
    retained.forEach((candidate, position) => {
      const attributed = Boolean(candidate.exact_title)
        || (position === 0 && (candidate.grade === 'strong' || candidate.grade === 'weak'))
      const list = candidatesByProject.get(candidate.project_id) ?? []
      list.push({
        report_id: report.id,
        path: report.path,
        grade: attributed ? candidate.grade : 'review',
        score: candidate.score,
        exact_title: Boolean(candidate.exact_title),
      })
      candidatesByProject.set(candidate.project_id, list)
    })
  }
  for (const list of candidatesByProject.values()) {
    list.sort((a, b) => b.score - a.score || a.report_id.localeCompare(b.report_id))
  }

  const annexIdsFor = (project) => {
    const annexIds = new Set()
    if (project.secondReading?.id) annexIds.add(project.secondReading.id)
    const cutScrId = project.senate?.id
    if (cutScrId) {
      const cutAnnex = pairs.get(cutScrId)?.row ?? restorations.get(cutScrId)?.row
      if (cutAnnex) annexIds.add(cutAnnex.id)
    }
    return annexIds
  }

  const annexById = new Map((annex.rows ?? []).filter((row) => row.kind === 'project')
    .map((row) => [row.id, row]))

  const bySecondReading = new Map()
  const writeEntry = (annexId, entry) => {
    if (!bySecondReading.has(annexId)) bySecondReading.set(annexId, entry)
  }

  for (const project of enriched) {
    const best = bestByProject.get(project.id)
    const attributed = best
      ? packReport(best, reportsById.get(best.report_id), project.id)
      : null
    const candidates = (candidatesByProject.get(project.id) ?? []).map((candidate) =>
      packReport(candidate, reportsById.get(candidate.report_id), project.id))
    const annexIds = [...annexIdsFor(project)]
    const primaryAnnex = annexIds.map((id) => annexById.get(id)).find(Boolean)
      || project.secondReading
    const workbookRow = lookupWorkbook(workbookIndex, project, primaryAnnex)
    if (!attributed && !candidates.length && !workbookRow) continue
    const entry = {
      attributed,
      candidates,
      workbook: workbookRow,
      project_id: project.id,
    }
    for (const annexId of annexIds) writeEntry(annexId, entry)
  }

  // Funded annex orphans with a DA-sheet link but no chain join still need a row.
  for (const row of annex.rows ?? []) {
    if (row.kind !== 'project' || !(row.sv > 0) || bySecondReading.has(row.id)) continue
    const workbookRow = lookupWorkbook(workbookIndex, null, row)
    if (!workbookRow) continue
    writeEntry(row.id, {
      attributed: null,
      candidates: [],
      workbook: workbookRow,
      project_id: workbookRow.chain_id || null,
    })
  }
  return bySecondReading
}

function hasAttributedReport(entry) {
  return Boolean(entry?.attributed)
}

function hasWorkbookLink(entry) {
  return Boolean(entry?.workbook?.url || entry?.workbook?.drive_id)
}

function hasPossibleMatch(entry) {
  return Boolean(entry?.candidates?.length || hasWorkbookLink(entry))
}

/** No attributed report, no fmr-docs candidate, and no DA-sheet Drive link. */
function hasNoMatch(entry) {
  return !hasAttributedReport(entry) && !hasPossibleMatch(entry)
}

function isNeedsReview(entry, flag) {
  const resolved = resolveEntry(entry, flag)
  return !hasAttributedReport(resolved) && hasPossibleMatch(entry)
}

/** Coarse match buckets — same language as FMR_docs.html. */
const matchStatusLabels = {
  matched: 'Matched',
  review: 'Needs review',
  unmatched: 'Not matched',
}

function matchStatusOf(entry, flag) {
  const resolved = resolveEntry(entry, flag)
  if (hasAttributedReport(resolved)) return 'matched'
  if (hasPossibleMatch(entry)) return 'review'
  return 'unmatched'
}

function MatchStatusBadge({ entry, flag }) {
  const resolved = resolveEntry(entry, flag)
  const status = matchStatusOf(entry, flag)
  const detail = status === 'matched'
    ? (resolved?.manual
      ? ' · confirmed'
      : (resolved?.attributed?.grade ? ` · ${resolved.attributed.grade}` : ' · attributed'))
    : status === 'review'
      ? ` · ${[
        hasWorkbookLink(entry) ? 'DA sheet' : null,
        entry?.candidates?.length ? `${entry.candidates.length} fmr-docs` : null,
      ].filter(Boolean).join(' + ') || 'possible'}`
      : ''
  return <span className={`fmr-vr-status fmr-vr-status-${status}`}>
    ● {matchStatusLabels[status]}{detail}
  </span>
}

function MatchStatusChips({ status, fundedOnly, counts, onChange }) {
  const options = [
    ['', 'All rows'],
    ['matched', 'Matched'],
    ['review', 'Needs review'],
    ['unmatched', 'Not matched'],
  ]
  return <div className="fmr-vr-status-chips" role="group" aria-label="Match status">
    {options.map(([value, label]) => {
      const count = value === '' ? counts.all : counts[value]
      const active = status === value
      return <button
        key={value || 'all'}
        type="button"
        className={`chip fmr-vr-status-chip${active ? ' is-active' : ''}${value ? ` fmr-vr-status-${value}` : ''}`}
        aria-pressed={active}
        onClick={() => onChange(value && value === status ? '' : value)}
      >{label}{count != null ? ` (${count.toLocaleString('en-PH')})` : ''}
        {fundedOnly && value === '' ? ' · Senate-funded' : ''}
      </button>
    })}
  </div>
}

function ReviewCell({ rowId, flag, onChange }) {
  const confirmed = isConfirmedMatch(flag)
  const [notes, setNotes] = useState(flag?.notes || '')
  useEffect(() => { setNotes(flag?.notes || '') }, [rowId, flag?.notes])
  const flagged = isFlagged(flag)

  const commitNotes = () => {
    const trimmed = notes.trim()
    if (trimmed === (flag?.notes || '').trim()) return
    onChange(rowId, {
      notes: trimmed,
      flagged: flagged || Boolean(trimmed),
      confirmed_match: confirmed,
      confirmed_report_id: confirmed ? flag?.confirmed_report_id || null : null,
    })
  }

  return <div className="fmr-vr-flag" onClick={(event) => event.stopPropagation()}>
    <label className="fmr-vr-flag-toggle">
      <input
        type="checkbox"
        checked={flagged}
        onChange={(event) => onChange(rowId, {
          flagged: event.target.checked,
          notes: notes.trim(),
          confirmed_match: confirmed,
          confirmed_report_id: confirmed ? flag?.confirmed_report_id || null : null,
        })}
      />
      <span>{flagged ? 'Flagged' : 'Flag'}</span>
    </label>
    <textarea
      rows={2}
      value={notes}
      placeholder="Why flag? wrong match, missing evidence…"
      aria-label={`Review note for ${rowId}`}
      onChange={(event) => setNotes(event.target.value)}
      onBlur={commitNotes}
    />
  </div>
}

function FlagToolbar({ flaggedCount, confirmedCount, exportPayload, importFlags, clearFlags }) {
  const importRef = useRef(null)
  const replaceRef = useRef(null)

  const onImport = async (event, { merge }) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!merge && !window.confirm('Replace all local review marks with this JSON file?')) return
    try {
      const payload = JSON.parse(await file.text())
      const count = importFlags(payload, { merge })
      window.alert(merge
        ? `Merged ${count} review record(s) from ${file.name} into this browser.`
        : `Replaced local reviews with ${count} record(s) from ${file.name}.`)
    } catch (err) {
      window.alert(`Could not import reviews: ${err.message}`)
    }
  }

  const downloadJson = (name, payload) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <div className="fmr-vr-flag-io">
    <p className="coverage-note" role="status">
      {confirmedCount.toLocaleString('en-PH')} confirmed match{confirmedCount === 1 ? '' : 'es'}
      {' · '}{flaggedCount.toLocaleString('en-PH')} flagged row{flaggedCount === 1 ? '' : 's'}
      {' '}saved in this browser. Marks persist after the page closes (local storage). Export downloads
      {' '}<code>{FLAGS_FILE_NAME}</code>.
    </p>
    <div className="chips" role="group" aria-label="Flag import and export">
      <button type="button" className="chip"
        onClick={() => downloadJson(FLAGS_FILE_NAME, exportPayload())}>
        Export flags JSON
      </button>
      <button type="button" className="chip" onClick={() => importRef.current?.click()}>
        Import / merge JSON
      </button>
      <button type="button" className="chip" onClick={() => replaceRef.current?.click()}>
        Replace from JSON
      </button>
      <button type="button" className="chip" onClick={() => {
        if (window.confirm('Clear all local flags and confirmed matches in this browser?')) clearFlags()
      }}>Clear local reviews</button>
      <input ref={importRef} type="file" accept="application/json,.json" hidden
        onChange={(event) => onImport(event, { merge: true })} />
      <input ref={replaceRef} type="file" accept="application/json,.json" hidden
        onChange={(event) => onImport(event, { merge: false })} />
    </div>
  </div>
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

function SummaryPanel({ annex, reportBySecondReading, flags, scope, onScope }) {
  const entryOf = (row) => resolveEntry(reportBySecondReading.get(row.id), flags.get(row.id))
  const projectRows = annex.rows.filter((row) => row.kind === 'project')
  const withReport = projectRows.filter((row) => hasAttributedReport(entryOf(row)))
  const withoutReport = projectRows.filter((row) => !hasAttributedReport(entryOf(row)))
  const possibleOnly = withoutReport.filter((row) =>
    isNeedsReview(reportBySecondReading.get(row.id), flags.get(row.id)))
  const noMatch = withoutReport.filter((row) => hasNoMatch(entryOf(row)))
  // “Senate funded” = printed Senate version (sv) > 0 in Annex A-1.
  const senateFunded = projectRows.filter((row) => (row.sv || 0) > 0)
  const senateFundedWithReport = senateFunded.filter((row) => hasAttributedReport(entryOf(row)))
  const senateFundedWithoutReport = senateFunded.filter((row) => !hasAttributedReport(entryOf(row)))
  const senatePossibleOnly = senateFundedWithoutReport.filter((row) =>
    isNeedsReview(reportBySecondReading.get(row.id), flags.get(row.id)))
  const senateNoMatch = senateFundedWithoutReport.filter((row) => hasNoMatch(entryOf(row)))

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
      label: 'Matched',
      count: withReport.length,
      house: sumRows(withReport, 'gab'),
      senate: sumRows(withReport, 'sv'),
      note: `${sharePct(withReport.length, projectRows.length)} of all rows · attributed ANNEX C report`,
      accent: 'var(--senate)',
    },
    {
      id: 'possible-only',
      label: 'Needs review',
      count: possibleOnly.length,
      house: sumRows(possibleOnly, 'gab'),
      senate: sumRows(possibleOnly, 'sv'),
      note: `${sharePct(possibleOnly.length, projectRows.length)} of all rows · DA sheet link and/or fmr-docs candidates, not attributed`,
      accent: 'var(--house)',
    },
    {
      id: 'no-match',
      label: 'Not matched',
      count: noMatch.length,
      house: sumRows(noMatch, 'gab'),
      senate: sumRows(noMatch, 'sv'),
      note: `${sharePct(noMatch.length, projectRows.length)} of all rows · no DA sheet link and no fmr-docs candidate`,
      accent: 'var(--cut)',
    },
    {
      id: 'without-report',
      label: 'Without attributed report',
      count: withoutReport.length,
      house: sumRows(withoutReport, 'gab'),
      senate: sumRows(withoutReport, 'sv'),
      note: `${sharePct(withoutReport.length, projectRows.length)} of all rows · needs review + not matched`,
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
      label: 'Senate-funded · matched',
      count: senateFundedWithReport.length,
      house: sumRows(senateFundedWithReport, 'gab'),
      senate: sumRows(senateFundedWithReport, 'sv'),
      note: `${sharePct(senateFundedWithReport.length, senateFunded.length)} of ${senateFunded.length.toLocaleString('en-PH')} Senate-funded rows · ${sharePct(sumRows(senateFundedWithReport, 'sv'), sumRows(senateFunded, 'sv'))} of funded pesos`,
      accent: 'var(--senate)',
    },
    {
      id: 'senate-possible-only',
      label: 'Senate-funded · needs review',
      count: senatePossibleOnly.length,
      house: sumRows(senatePossibleOnly, 'gab'),
      senate: sumRows(senatePossibleOnly, 'sv'),
      note: `${sharePct(senatePossibleOnly.length, senateFunded.length)} of Senate-funded rows · DA sheet / fmr-docs possibles only`,
      accent: 'var(--house)',
    },
    {
      id: 'senate-no-match',
      label: 'Senate-funded · not matched',
      count: senateNoMatch.length,
      house: sumRows(senateNoMatch, 'gab'),
      senate: sumRows(senateNoMatch, 'sv'),
      note: `${sharePct(senateNoMatch.length, senateFunded.length)} of Senate-funded rows · no DA sheet link and no fmr-docs candidate`,
      accent: 'var(--cut)',
    },
    {
      id: 'senate-without-report',
      label: 'Senate-funded · without attributed report',
      count: senateFundedWithoutReport.length,
      house: sumRows(senateFundedWithoutReport, 'gab'),
      senate: sumRows(senateFundedWithoutReport, 'sv'),
      note: `${sharePct(senateFundedWithoutReport.length, senateFunded.length)} of Senate-funded rows · ${sharePct(sumRows(senateFundedWithoutReport, 'sv'), sumRows(senateFunded, 'sv'))} of funded pesos`,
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
      (blank for Senate insertions). “Senate-funded” means Senate version &gt; 0.
      <strong> Matched</strong> = attributed ANNEX C report (exact title or first strong/weak match),
      or a possible match you marked as match in this browser.
      <strong> Needs review</strong> = DA sheet validation-report hyperlink and/or fmr-docs candidates
      above the score floor, not yet attributed or confirmed.
      <strong> Not matched</strong> = no DA sheet link and no fmr-docs candidate.
      Click a card or the chips below to filter the list.
    </p>
  </section>
}

function AnnexTable({
  annex, reportBySecondReading, scope, onScope,
  flags, onFlagChange, exportFlags, importFlags, clearFlags,
}) {
  const initialParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const [region, setRegion] = useState(() => initialParams.get('region') || '')
  const [query, setQuery] = useState(() => initialParams.get('q') || '')
  const [flaggedOnly, setFlaggedOnly] = useState(() => initialParams.get('flagged') === '1')
  const onlyLinked = scope === 'with-report' || scope === 'senate-with-report'
  const onlyMissing = scope === 'without-report' || scope === 'senate-without-report'
  const onlyPossible = scope === 'possible-only' || scope === 'senate-possible-only'
  const onlyEmpty = scope === 'no-match' || scope === 'senate-no-match'
  const onlySenateFunded = scope === 'senate-funded'
    || scope === 'senate-with-report'
    || scope === 'senate-without-report'
    || scope === 'senate-possible-only'
    || scope === 'senate-no-match'

  const regions = useMemo(
    () => annex.rows.filter((row) => row.kind === 'heading' && row.level === 1),
    [annex],
  )

  useEffect(() => {
    const params = new URLSearchParams()
    if (region) params.set('region', region)
    if (query.trim()) params.set('q', query.trim())
    if (flaggedOnly) params.set('flagged', '1')
    if (scope === 'with-report') params.set('vr', '1')
    if (scope === 'without-report') params.set('vr', 'none')
    if (scope === 'possible-only') params.set('vr', 'possible')
    if (scope === 'no-match') params.set('vr', 'empty')
    if (scope === 'senate-funded') params.set('funded', '1')
    if (scope === 'senate-with-report') params.set('vr', 'senate')
    if (scope === 'senate-without-report') {
      params.set('funded', '1')
      params.set('vr', 'none')
    }
    if (scope === 'senate-possible-only') {
      params.set('funded', '1')
      params.set('vr', 'possible')
    }
    if (scope === 'senate-no-match') {
      params.set('funded', '1')
      params.set('vr', 'empty')
    }
    const qs = params.toString()
    const next = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
    const curr = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== curr) window.history.replaceState(window.history.state, '', next)
  }, [region, query, flaggedOnly, scope])

  const search = query.trim().toLocaleLowerCase()
  const resolvedOf = (row) => resolveEntry(reportBySecondReading.get(row.id), flags.get(row.id))
  const rows = annex.rows.filter((row) => {
    if (row.kind !== 'project') return false
    if (region && !row.path.includes(region)) return false
    const raw = reportBySecondReading.get(row.id)
    const entry = resolveEntry(raw, flags.get(row.id))
    if (onlyLinked && !hasAttributedReport(entry)) return false
    if (onlyMissing && hasAttributedReport(entry)) return false
    if (onlyPossible && !isNeedsReview(raw, flags.get(row.id))) return false
    if (onlyEmpty && !hasNoMatch(entry)) return false
    if (onlySenateFunded && !(row.sv > 0)) return false
    if (flaggedOnly && !isFlagged(flags.get(row.id))) return false
    if (!search) return true
    return [row.hb_title, row.senate_title].some((title) =>
      (title || '').toLocaleLowerCase().includes(search))
  })
  const flaggedInScope = rows.filter((row) => isFlagged(flags.get(row.id))).length
  const confirmedInScope = rows.filter((row) => isConfirmedMatch(flags.get(row.id))).length
  const flaggedTotal = [...flags.values()].filter(isFlagged).length
  const confirmedTotal = [...flags.values()].filter(isConfirmedMatch).length
  const linkedCount = rows.filter((row) => hasAttributedReport(resolvedOf(row))).length
  const possibleCount = rows.filter((row) =>
    isNeedsReview(reportBySecondReading.get(row.id), flags.get(row.id))).length
  const emptyCount = rows.filter((row) => hasNoMatch(resolvedOf(row))).length

  const matchStatus = onlyLinked ? 'matched'
    : onlyPossible ? 'review'
    : onlyEmpty ? 'unmatched'
    : ''

  // Chip counts ignore the match-status filter so bucket sizes stay visible.
  const statusChipCounts = useMemo(() => {
    const pool = annex.rows.filter((row) => {
      if (row.kind !== 'project') return false
      if (region && !row.path.includes(region)) return false
      if (onlySenateFunded && !(row.sv > 0)) return false
      if (!search) return true
      return [row.hb_title, row.senate_title].some((title) =>
        (title || '').toLocaleLowerCase().includes(search))
    })
    const counts = { all: pool.length, matched: 0, review: 0, unmatched: 0 }
    for (const row of pool) {
      counts[matchStatusOf(reportBySecondReading.get(row.id), flags.get(row.id))]++
    }
    return counts
  }, [annex.rows, region, onlySenateFunded, search, reportBySecondReading, flags])

  const exportCsv = () => {
    // Same columns as the on-screen annex table, including PDF page and Drive fields.
    const description = (title, coordinates) =>
      [title, ...(coordinates ?? [])].filter(Boolean).join('\n')
    const entryOf = (row) => resolvedOf(row)
    const rawOf = (row) => reportBySecondReading.get(row.id)
    const primary = (row) => entryOf(row)?.attributed
      || workbookAsReport(rawOf(row)?.workbook)
      || rawOf(row)?.candidates?.[0]
    const fields = [
      ['Region', (row) => row.path.at(-1)],
      ['House description', (row) => description(row.hb_title, row.hb_coords)],
      ['Senate description', (row) => description(row.senate_title, row.senate_coords)],
      ['House bill', (row) => row.gab],
      ['Increase', (row) => row.inc],
      ['Decrease', (row) => row.dec],
      ['Senate version', (row) => row.sv],
      ['PDF page', (row) => row.pdf_page],
      ['Match status', (row) => matchStatusOf(rawOf(row), flags.get(row.id))],
      ['Match detail', (row) => {
        const entry = entryOf(row)
        const raw = rawOf(row)
        if (entry?.manual) return 'confirmed'
        if (entry?.attributed) return 'attributed'
        const bits = []
        if (hasWorkbookLink(raw)) bits.push('da_sheet')
        if (raw?.candidates?.length) bits.push(`fmr-docs(${raw.candidates.length})`)
        return bits.join('+') || 'none'
      }],
      ['Confirmed match', (row) => isConfirmedMatch(flags.get(row.id)) ? 'yes' : ''],
      ['Confirmed report id', (row) => flags.get(row.id)?.confirmed_report_id || ''],
      ['Flagged', (row) => isFlagged(flags.get(row.id)) ? 'yes' : ''],
      ['Flag notes', (row) => flags.get(row.id)?.notes || ''],
      ['DA sheet Drive URL', (row) => rawOf(row)?.workbook?.url || ''],
      ['DA sheet drop status', (row) => rawOf(row)?.workbook?.drop_status || ''],
      ['DA sheet mirror path', (row) => rawOf(row)?.workbook?.mirror_path || ''],
      ['Validation filename', (row) => splitPath(primary(row)?.path).filename],
      ['Validation directory', (row) => splitPath(primary(row)?.path).directory],
      ['Validation Drive URL', (row) => primary(row)?.url || driveFileUrl(primary(row)?.drive_id)],
      ['Validation grade', (row) => primary(row)?.grade],
      ['Validation score', (row) => primary(row)?.score],
      ['Possible match paths', (row) => (rawOf(row)?.candidates ?? [])
        .slice(0, 5).map((c) => c.path).join(' | ')],
    ]
    downloadCsv('fmr-second-reading-validation.csv', toCsv(rows, fields))
  }

  const reportFilterScope = ({ linked = false, missing = false, possible = false, empty = false }) => {
    if (linked) return onlySenateFunded ? 'senate-with-report' : 'with-report'
    if (possible) return onlySenateFunded ? 'senate-possible-only' : 'possible-only'
    if (empty) return onlySenateFunded ? 'senate-no-match' : 'no-match'
    if (missing) return onlySenateFunded ? 'senate-without-report' : 'without-report'
    return onlySenateFunded ? 'senate-funded' : 'all'
  }

  const senateToggleScope = (funded) => {
    if (funded) {
      if (onlyLinked) return 'senate-with-report'
      if (onlyPossible) return 'senate-possible-only'
      if (onlyEmpty) return 'senate-no-match'
      if (onlyMissing) return 'senate-without-report'
      return 'senate-funded'
    }
    if (onlyLinked) return 'with-report'
    if (onlyPossible) return 'possible-only'
    if (onlyEmpty) return 'no-match'
    if (onlyMissing) return 'without-report'
    return 'all'
  }

  const setMatchStatus = (next) => {
    if (!next) {
      onScope(onlySenateFunded ? 'senate-funded' : 'all')
      return
    }
    if (next === 'matched') onScope(reportFilterScope({ linked: true }))
    else if (next === 'review') onScope(reportFilterScope({ possible: true }))
    else if (next === 'unmatched') onScope(reportFilterScope({ empty: true }))
  }

  return <section className="panel" id="fmr-vr-rows">
    <h2>Validation report match list</h2>
    <p>Columns follow the printed second-reading Annex A-1 (House bill baseline, Senate version “For Third Reading”).
      Needs-review rows prefer the <a href={workbookSheetUrl} target="_blank" rel="noopener noreferrer">DA Senate workbook</a> validation-report hyperlink,
      then fmr-docs candidates. Check a box to mark a match locally, or <strong>Flag</strong> for follow-up.
      Confirmed matches count as Matched in filters and exports (browser-local only).</p>
    <MatchStatusChips
      status={matchStatus}
      fundedOnly={onlySenateFunded}
      counts={statusChipCounts}
      onChange={setMatchStatus}
    />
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
          onChange={(event) => onScope(reportFilterScope({ linked: event.target.checked }))} />
        Matched only
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={onlyPossible}
          onChange={(event) => onScope(reportFilterScope({ possible: event.target.checked }))} />
        Needs review only
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={onlyEmpty}
          onChange={(event) => onScope(reportFilterScope({ empty: event.target.checked }))} />
        Not matched only
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={onlyMissing}
          onChange={(event) => onScope(reportFilterScope({ missing: event.target.checked }))} />
        Without attributed report
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={onlySenateFunded}
          onChange={(event) => onScope(senateToggleScope(event.target.checked))} />
        Senate-funded only
      </label>
      <label className="fmr-vr-check">
        <input type="checkbox" checked={flaggedOnly}
          onChange={(event) => setFlaggedOnly(event.target.checked)} />
        Flagged only ({flaggedTotal.toLocaleString('en-PH')})
      </label>
      <button type="button" className="dlbtn fmr-vr-export" onClick={exportCsv}
        disabled={rows.length === 0}>
        ⬇ Export filtered CSV
      </button>
    </div>
    <FlagToolbar
      flaggedCount={flaggedTotal}
      confirmedCount={confirmedTotal}
      exportPayload={exportFlags}
      importFlags={importFlags}
      clearFlags={clearFlags}
    />
    <p role="status">
      {rows.length.toLocaleString()} annex rows
      {matchStatus ? ` · ${matchStatusLabels[matchStatus].toLowerCase()}` : ''}
      {' · '}{linkedCount.toLocaleString()} matched
      {possibleCount > 0 ? ` · ${possibleCount.toLocaleString()} needs review` : ''}
      {emptyCount > 0 ? ` · ${emptyCount.toLocaleString()} not matched` : ''}
      {confirmedInScope > 0 ? ` · ${confirmedInScope.toLocaleString()} confirmed in list` : ''}
      {` · ${flaggedInScope.toLocaleString()} flagged in list`}
      {onlySenateFunded ? ' · Senate-funded filter on' : ''}
      {flaggedOnly ? ' · flagged filter on' : ''}
    </p>
    {rows.length > 0 && <div className="tablewrap title-compare" tabIndex={0} role="region"
      aria-label="Annex project rows with validation report match status">
      <table>
        <thead><tr>
          <th scope="col">Region</th>
          <th scope="col">House description</th>
          <th scope="col">Senate description</th>
          {amountColumns.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
          <th scope="col">PDF page</th>
          <th scope="col">Match status</th>
          <th scope="col" className="fmr-vr-drive-col">Validation report (Drive)</th>
          <th scope="col" className="fmr-vr-review-col">Review</th>
        </tr></thead>
        <tbody>{rows.map((row) => {
          const raw = reportBySecondReading.get(row.id)
          const flag = flags.get(row.id)
          const entry = resolveEntry(raw, flag)
          const rowClass = [
            isFlagged(flag) ? 'fmr-vr-row-flagged' : '',
            isConfirmedMatch(flag) ? 'fmr-vr-row-confirmed' : '',
          ].filter(Boolean).join(' ') || undefined
          return <tr key={row.id} className={rowClass}>
            <td>{row.path.at(-1)}</td>
            <td className="title-col"><Description title={row.hb_title} coordinates={row.hb_coords} /></td>
            <td className="title-col"><Description title={row.senate_title} coordinates={row.senate_coords} /></td>
            {amountColumns.map(([key]) => (
              <td key={key}>{row[key] == null ? '—' : pesos.format(row[key])}</td>
            ))}
            <td><a href={`${sourcePdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
              aria-label={`Open Annex A-1 page ${row.pdf_page}`}>{row.pdf_page}</a></td>
            <td><MatchStatusBadge entry={raw} flag={flag} /></td>
            <td className="fmr-vr-drive-col"><ValidationDriveCell
              entry={entry}
              rowId={row.id}
              flag={flag}
              onConfirm={(id, reportId) => onFlagChange(id, {
                confirmed_match: Boolean(reportId),
                confirmed_report_id: reportId,
                flagged: isFlagged(flag),
                notes: flag?.notes || '',
              })}
            /></td>
            <td className="fmr-vr-review-col"><ReviewCell rowId={row.id} flag={flag} onChange={onFlagChange} /></td>
          </tr>
        })}</tbody>
      </table>
    </div>}
  </section>
}

function readScope(params = new URLSearchParams(window.location.search)) {
  const vr = params.get('vr')
  const funded = params.get('funded') === '1'
  if (vr === 'senate') return 'senate-with-report'
  if (vr === 'possible') return funded ? 'senate-possible-only' : 'possible-only'
  if (vr === 'empty' || vr === 'nomatch') return funded ? 'senate-no-match' : 'no-match'
  if (vr === 'none' || vr === '0') {
    return funded ? 'senate-without-report' : 'without-report'
  }
  if (vr === '1') return funded ? 'senate-with-report' : 'with-report'
  if (funded) return 'senate-funded'
  return 'all'
}

function App() {
  const [bundle, setBundle] = useState(null)
  const [error, setError] = useState('')
  const [scope, setScope] = useState(readScope)
  const [flags, setFlags] = useState(() => loadFlagStore())

  useEffect(() => {
    const load = async (url) => {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`Could not load ${url}`)
      return response.json()
    }
    Promise.all([
      load(annexUrl),
      load(projectsUrl),
      load(docsUrl),
      load(workbookUrl).catch(() => null),
    ])
      .then(([annex, projects, docs, workbook]) => setBundle({ annex, projects, docs, workbook }))
      .catch((err) => setError(err.message))
  }, [])

  useEffect(() => {
    saveFlagStore(flags)
  }, [flags])

  const reportBySecondReading = useMemo(() => {
    if (!bundle) return new Map()
    return buildReportIndex(bundle.projects, bundle.annex, bundle.docs, bundle.workbook)
  }, [bundle])

  const onScope = (next) => {
    setScope(next)
    // Bring the filtered table into view when a summary card is used as a filter.
    requestAnimationFrame(() => document.getElementById('fmr-vr-rows')?.scrollIntoView({
      behavior: 'smooth', block: 'start',
    }))
  }

  const onFlagChange = (rowId, patch) => {
    setFlags((prev) => upsertFlag(prev, rowId, patch))
  }

  const exportFlags = () => serializeFlagStore(flags)

  const importFlags = (payload, { merge }) => {
    const incoming = parseFlagStore(payload)
    setFlags((prev) => merge ? mergeFlagStores(prev, incoming) : incoming)
    return incoming.size
  }

  const clearFlags = () => setFlags(new Map())

  return <>
    <PageHeader program="fmr" section="second-reading-validation"
      title="FMR Second Reading · Validation Reports"
      sub="FY 2027 Annex A-1 rows with DA workbook Drive links and ANNEX C validation-report matches" />
    <main style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <section className="panel">
        <a href={sourcePdf} target="_blank" rel="noreferrer">Open Annex A-1 PDF</a>
        {' · '}<a href={workbookSheetUrl} target="_blank" rel="noopener noreferrer">DA Senate workbook (val reports) ↗</a>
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
            flags={flags} scope={scope} onScope={onScope} />
          <AnnexTable annex={bundle.annex} reportBySecondReading={reportBySecondReading}
            scope={scope} onScope={setScope}
            flags={flags} onFlagChange={onFlagChange}
            exportFlags={exportFlags} importFlags={importFlags} clearFlags={clearFlags} />
        </>
          : <p role="status">Loading annex and validation reports…</p>}
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<App />)
