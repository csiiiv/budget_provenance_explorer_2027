import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { bucket, buckets, csv, groupName, groupRows, pct, summarize } from './niaCoverageModel.mjs'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import { useNiaDocumentsRoute } from './niaDocumentsRoute.mjs'
import NiaPackageFiles from './NiaPackageFiles.jsx'
import {
  PowPhotoReviewBadge, PowPhotoReviewControls, PowPhotoReviewPersistenceBar,
  PowPhotoReviewToolbar, powPreviewFiles, reviewStatus, usePowPhotoReviews,
} from './NiaPowPhotoReview.jsx'
import './styles.css'
import './niaCoverage.css'

const n = v => (v ?? 0).toLocaleString('en-PH')
const money = v => v == null ? '—' : '₱' + v.toLocaleString('en-PH', { maximumFractionDigits: 2 })
const shortMoney = v => '₱' + (v / 1e9).toLocaleString('en-PH', { maximumFractionDigits: 2 }) + 'B'
const labels = { review: '[POW FOR REVIEW]', initial: 'Ongoing uploading (initial drop)' }
const strengths = ['strong', 'weak', 'review', 'unmatched']
const options = (rows, field) => [...new Set(rows.map(r => groupName(r[field])))]
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
const explorerUrl = id => './nia-titles.html?q=' + encodeURIComponent(id)

function download(name, text) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function KPI({ label, value, note }) {
  return <div className="kpi"><div className="lab">{label}</div><div className="val">{value}</div><div className="note">{note}</div></div>
}

function Select({ label, value, set, values }) {
  return <label className="coverage-filter">{label}<select value={value} onChange={e => set(e.target.value)}>
    <option value="">All</option>{values.map(x => <option key={x} value={x}>{x}</option>)}
  </select></label>
}

function SplitBar({ data }) {
  return <div className="coverage-bar" aria-label={Object.entries(buckets).map(([k, l]) => l + ': ' + data.buckets[k]).join(', ')}>
    {Object.keys(buckets).map(k => <span key={k} className={'coverage-' + k}
      style={{ width: pct(data.buckets[k], data.total) === '—' ? 0 : pct(data.buckets[k], data.total) }}
      title={buckets[k] + ': ' + n(data.buckets[k])} />)}
  </div>
}

function GroupTable({ rows, field, onPick }) {
  return <section className="panel">
    <h2>{field === 'region' ? 'Regional coverage' : 'Coverage by project category'}</h2>
    <div className="tablewrap"><table className="coverage-summary">
      <thead><tr>
        <th scope="col">{field}</th><th scope="col">Rows</th><th scope="col">Any docs</th>
        <th scope="col">POW</th><th scope="col">Pictures</th><th scope="col">No package</th>
        <th scope="col">Coverage</th><th scope="col">Amount without package</th>
      </tr></thead>
      <tbody>{groupRows(rows, field).map(g => <tr key={g.name}>
        <td><button className="linkish" onClick={() => onPick(g.name)}>{g.name}</button></td>
        <td>{n(g.total)}</td><td>{n(g.supported)}</td><td>{n(g.pow)}</td><td>{n(g.photos)}</td>
        <td>{n(g.buckets.none)}</td>
        <td><SplitBar data={g} />{pct(g.supported, g.total)}</td>
        <td>{money(g.amount - g.supportedAmount)}</td>
      </tr>)}</tbody>
    </table></div>
  </section>
}

function ProjectRow({ row, review, onReviewChange, reviewMode }) {
  const files = powPreviewFiles(row)
  return <tr>
    <td>
      <strong>{row.title}</strong>
      <div>
        <a href={explorerUrl(row.senate_id)}>{row.senate_id} · View provenance ↗</a>
        {row.drive_url && <>
          {' · '}<a href={row.drive_url} target="_blank" rel="noopener noreferrer">Open Drive folder ↗</a>
        </>}
      </div>
    </td>
    <td>{groupName(row.region)}<br />{groupName(row.category)}</td>
    <td>{money(row.amount)}</td>
    <td>
      <span className={'coverage-dot coverage-' + bucket(row)} />
      {buckets[bucket(row)]}
      {row.pdf_confirmed && <div className="coverage-note">PDF match signal</div>}
      {!reviewMode && <PowPhotoReviewBadge review={review} />}
    </td>
    <td>{n(row.doc_count)} / {n(row.pow_pdf_count)} / {n(row.photo_count)}</td>
    <td>{row.last_sync_drive
      ? <small>{row.last_sync_drive.split(',')[1]?.trim() || row.last_sync_drive}</small>
      : '—'}</td>
    <td>{row.packages.length
      ? <details open={reviewMode || undefined}>
        <summary>{row.packages.length} package(s) · {n(row.files?.length || 0)} local file(s)</summary>
        {row.packages.map(p => <div key={p.package_id} style={{ marginBottom: 10 }}>
          <strong>{p.package_name}</strong><br />
          <small>{p.package_path}</small><br />
          {n(p.doc_count)} files · {p.pdf_confirmed ? 'PDF-confirmed match signal' : 'filename match'}
          {p.last_modified_ymd && <> · <small>drive: {p.last_modified_ymd}</small></>}
          {p.drive_url && <>
            {' · '}<a href={p.drive_url} target="_blank" rel="noopener noreferrer">Open Drive folder ↗</a>
          </>}
          <NiaPackageFiles files={p.files} />
        </div>)}
      </details>
      : '—'}
    </td>
    <td>
      <PowPhotoReviewControls
        workbookId={row.senate_id}
        review={review}
        files={files}
        onChange={patch => onReviewChange(row.senate_id, patch)} />
    </td>
  </tr>
}

function Dashboard({ data }) {
  const { route, update } = useNiaDocumentsRoute()
  const {
    drop, region, category, coverage: status, sort, view, strength, folder,
    page: pageParam, review, reviewStatus: reviewFilter,
  } = route
  const page = Number(pageParam) || 1
  const reviewMode = review === '1'
  const [query, debouncedQuery, setQuery] = useDebouncedSearchParam('q', 220)
  const [pkgQuery, debouncedPkgQuery, setPkgQuery] = useDebouncedSearchParam('pkgQ', 220)
  const {
    reviews, setReview, importReviews, clearReviews, exportPayload,
    savedCount, lastSavedAt,
  } = usePowPhotoReviews()
  const reviewIo = {
    exportPayload, importReviews, clearReviews, savedCount, lastSavedAt,
  }

  const active = data[drop] || data.review
  const rows = active.coverage
  const scope = useMemo(() => rows.filter(r =>
    (!region || groupName(r.region) === region)
    && (!category || groupName(r.category) === category)),
  [rows, region, category])
  const summary = summarize(scope)
  const powOnlyRows = useMemo(() => scope.filter(r => bucket(r) === 'pow'), [scope])

  const projects = useMemo(() => {
    let list = scope.filter(r => {
      if (reviewMode) {
        if (bucket(r) !== 'pow') return false
        if (reviewFilter && reviewStatus(reviews.get(r.senate_id)) !== reviewFilter) return false
      } else if (status && bucket(r) !== status) {
        return false
      }
      const hay = [r.senate_id, r.title, r.region, r.category, ...r.packages.map(p => p.package_name)]
        .join(' ').toLowerCase()
      return hay.includes(debouncedQuery.trim().toLowerCase())
    })
    return list.sort((a, b) => {
      if (reviewMode || sort === 'review') {
        const order = { unreviewed: 0, yes: 1, unclear: 2, no: 3 }
        const ra = order[reviewStatus(reviews.get(a.senate_id))] ?? 9
        const rb = order[reviewStatus(reviews.get(b.senate_id))] ?? 9
        return ra - rb || (b.amount ?? -1) - (a.amount ?? -1)
      }
      if (sort === 'gap') return Number(a.supported) - Number(b.supported) || (b.amount ?? -1) - (a.amount ?? -1)
      if (sort === 'amount') return (b.amount ?? -1) - (a.amount ?? -1)
      if (sort === 'files') return b.doc_count - a.doc_count
      return (a.title || '').localeCompare(b.title || '')
    })
  }, [scope, status, debouncedQuery, sort, reviewMode, reviewFilter, reviews])

  const packages = useMemo(() => active.packages.filter(p =>
    (!strength || p.match_strength === strength)
    && (!folder || groupName(p.region_folder) === folder)
    && [p.name, p.path, p.best_match?.title, p.best_match?.senate_id].join(' ')
      .toLowerCase().includes(debouncedPkgQuery.trim().toLowerCase()))
    .sort((a, b) => a.match_strength.localeCompare(b.match_strength)
      || (a.name || '').localeCompare(b.name || '')),
  [active, strength, folder, debouncedPkgQuery])

  const items = view === 'projects' ? projects : packages
  const maxPage = Math.max(1, Math.ceil(items.length / 50))
  const current = Math.min(page, maxPage)
  const visible = items.slice((current - 1) * 50, current * 50)
  const change = key => value => update({ [key]: value, page: '1' })
  const resetDrop = value => update({
    drop: value, region: '', category: '', folder: '', coverage: '',
    strength: '', review: '', reviewStatus: '', page: '1',
  })
  useEffect(() => {
    if (page !== current) update({ page: String(current) }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clamp only when page is out of range
  }, [page, current])

  const projectCsv = [
    ['workbook_id', r => r.senate_id],
    ['title', r => r.title],
    ['region', r => r.region],
    ['category', r => r.category],
    ['workbook_amount_php', r => r.amount],
    ['coverage', r => buckets[bucket(r)]],
    ['pdf_confirmed', r => r.pdf_confirmed],
    ['files', r => r.doc_count],
    ['pow_pdfs', r => r.pow_pdf_count],
    ['picture_files_or_sheets', r => r.photo_count],
    ['pow_has_geotagged_photos_review', r => reviewStatus(reviews.get(r.senate_id))],
    ['pow_geotag_review_notes', r => reviews.get(r.senate_id)?.notes || ''],
    ['latest_drive_update', r => r.last_sync_drive],
    ['drive_folder_url', r => r.drive_url],
    ['packages', r => r.packages.map(p => p.package_path).join(' | ')],
    ['package_drive_urls', r => r.packages.map(p => p.drive_url).filter(Boolean).join(' | ')],
  ]
  const packageCsv = [
    ['package_id', p => p.id], ['name', p => p.name], ['relative_path', p => p.path],
    ['region_folder', p => p.region_folder], ['filename_amount_php', p => p.amount_php],
    ['match_strength', p => p.match_strength],
    ['candidate_workbook_id', p => p.best_match?.senate_id],
    ['candidate_title', p => p.best_match?.title], ['score', p => p.best_match?.score],
    ['files', p => p.doc_count], ['pow_pdfs', p => p.pow_pdf_count],
    ['picture_files_or_sheets', p => p.photo_count],
    ['drive_last_modified', p => p.last_modified], ['drive_folder_url', p => p.drive_url],
  ]

  return <main className="coverage-main">
    <section className="panel">
      <h2>Document source and scope</h2>
      <div className="filters">
        <label className="coverage-filter">Document drop
          <select value={drop} onChange={e => resetDrop(e.target.value)}>
            {Object.entries(labels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <Select label="Workbook region" value={region} set={change('region')} values={options(rows, 'region')} />
        <Select label="Project category" value={category} set={change('category')} values={options(rows, 'category')} />
        <button className="chip" onClick={() => update({ region: '', category: '', page: '1' })}>Clear scope</button>
        <a href={active.drive_url} target="_blank" rel="noopener noreferrer">Open PBC source folder ↗</a>
        {active.subfolder_drive_url && <a href={active.subfolder_drive_url} target="_blank" rel="noopener noreferrer">
          Open {active.label} subfolder ↗
        </a>}
      </div>
      <p className="coverage-note">
        Selected source: {active.label}. Coverage is based on original Senate hearing workbook rows,
        not the number of provenance chains. Missing attribution means no qualifying package was
        mapped in this inventory, not proof that a document does not exist. Strong/PDF-confirmed
        matches are not certified identity or document completeness. Pictures include image files,
        picture PDFs, and any attributed local file whose name contains the word “photo”
        (treated as a geotagged photo attachment). Manual review can still confirm geotags
        inside POW PDFs that are not photo-named.
      </p>
    </section>

    <div className="kpirow">
      <KPI label="Workbook rows" value={n(summary.total)} note="Current region/category scope" />
      <KPI label="Any attributed package" value={pct(summary.supported, summary.total)}
        note={n(summary.supported) + ' of ' + n(summary.total) + ' rows'} />
      <KPI label="With POW" value={n(summary.pow)} note={pct(summary.pow, summary.total) + ' of rows'} />
      <KPI label="With pictures" value={n(summary.photos)} note={pct(summary.photos, summary.total) + ' of rows'} />
      <KPI label="No attributed package" value={n(summary.buckets.none)}
        note={pct(summary.buckets.none, summary.total) + ' of rows'} />
      <KPI label="Known amount without package" value={shortMoney(summary.amount - summary.supportedAmount)}
        note={pct(summary.amount - summary.supportedAmount, summary.amount) + ' of known workbook amount'} />
    </div>

    <section className="panel">
      <h2>Coverage composition · current scope</h2>
      <SplitBar data={summary} />
      <div className="coverage-legend">{Object.entries(buckets).map(([k, l]) =>
        <button key={k} className="chip" aria-pressed={status === k}
          onClick={() => update({
            coverage: status === k ? '' : k,
            review: '',
            view: 'projects',
            page: '1',
          })}>
          <i className={'coverage-' + k} />{l}: {n(summary.buckets[k])} ({pct(summary.buckets[k], summary.total)})
        </button>)}</div>
      <p className="coverage-note">
        Workbook amount uses the extractor's House amount when nonzero, otherwise NEP amount;
        it is not the Senate-approved total. {n(summary.unknownAmount)} rows have an unknown amount.
        {' '}{n(summary.pdfConfirmed)} rows have a PDF-confirmed match signal.
        {' '}{n(summary.buckets.pow)} POW-only rows are the main geotag-review candidates.
        Filter state is kept in the URL so views can be bookmarked or shared.
      </p>
      <div className="filters">
        <button type="button" className="chip" aria-pressed={reviewMode}
          onClick={() => update({
            review: '1',
            coverage: 'pow',
            view: 'projects',
            reviewStatus: 'unreviewed',
            sort: 'review',
            page: '1',
          })}>
          Open POW geotag review queue ({n(summary.buckets.pow)})
        </button>
        {reviewMode && <button type="button" className="chip" onClick={() => update({
          review: '',
          reviewStatus: '',
          page: '1',
        })}>Exit review mode</button>}
      </div>
      <PowPhotoReviewPersistenceBar {...reviewIo} />
    </section>

    {reviewMode && <PowPhotoReviewToolbar
      powOnlyRows={powOnlyRows}
      reviews={reviews}
      reviewFilter={reviewFilter}
      setReviewFilter={change('reviewStatus')}
      {...reviewIo}
    />}

    <div className="coverage-groups">
      <GroupTable rows={scope} field="region" onPick={change('region')} />
      <GroupTable rows={scope} field="category" onPick={change('category')} />
    </div>

    <section className="panel">
      <h2>Compare the two document inventories · all workbook rows</h2>
      <div className="tablewrap"><table>
        <thead><tr>
          <th scope="col">Drop</th><th scope="col">Rows</th><th scope="col">Any docs</th>
          <th scope="col">POW</th><th scope="col">Pictures</th><th scope="col">No package</th>
          <th scope="col">Packages</th><th scope="col">Strong</th><th scope="col">Other match status</th>
        </tr></thead>
        <tbody>{Object.entries(data).map(([k, d]) => {
          const s = summarize(d.coverage)
          const strong = d.packages.filter(p => p.match_strength === 'strong').length
          return <tr key={k}>
            <td>{labels[k]}</td>
            <td>{n(s.total)}</td>
            <td>{n(s.supported)} ({pct(s.supported, s.total)})</td>
            <td>{n(s.pow)}</td><td>{n(s.photos)}</td><td>{n(s.buckets.none)}</td>
            <td>{n(d.packages.length)}</td><td>{n(strong)}</td><td>{n(d.packages.length - strong)}</td>
          </tr>
        })}</tbody>
      </table></div>
      <p className="coverage-note">Inventories may overlap; figures are not added or treated as a deduplicated combined collection.</p>
    </section>

    <section className="panel" id="coverage-records">
      <h2>{reviewMode ? 'POW geotag review records' : 'Coverage records'}</h2>
      <div className="chips" role="group" aria-label="Analysis view">
        <button className="chip" aria-pressed={view === 'projects'}
          onClick={() => update({ view: 'projects', page: '1' })}>Workbook projects</button>
        <button className="chip" aria-pressed={view === 'packages'}
          onClick={() => update({ view: 'packages', review: '', page: '1' })}>Document packages</button>
      </div>

      {view === 'projects'
        ? <div className="filters coverage-controls">
          <input type="search" aria-label="Search workbook projects"
            placeholder="Title, workbook ID, package…" value={query}
            onChange={e => { setQuery(e.target.value); update({ page: '1' }, { replace: true }) }} />
          {!reviewMode && <label className="coverage-filter">Coverage
            <select value={status} onChange={e => change('coverage')(e.target.value)}>
              <option value="">All</option>
              {Object.entries(buckets).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>}
          <label className="coverage-filter">Sort
            <select value={sort} onChange={e => change('sort')(e.target.value)}>
              <option value="gap">No package first, amount descending</option>
              <option value="review">Geotag review status, amount descending</option>
              <option value="amount">Amount descending</option>
              <option value="files">Files descending</option>
              <option value="title">Title A–Z</option>
            </select>
          </label>
        </div>
        : <>
          <p className="coverage-note">
            Package filters are independent of workbook region/category scope.
            Weak, review and unmatched packages remain visible; candidates are not attributed coverage.
          </p>
          <div className="chips">{strengths.map(s =>
            <button key={s} className="chip" aria-pressed={strength === s}
              onClick={() => change('strength')(strength === s ? '' : s)}>
              {s}: {n(active.packages.filter(p => p.match_strength === s).length)}
            </button>)}</div>
          <div className="filters coverage-controls">
            <input type="search" aria-label="Search document packages"
              placeholder="Package, path, candidate…" value={pkgQuery}
              onChange={e => { setPkgQuery(e.target.value); update({ page: '1' }, { replace: true }) }} />
            <Select label="Region folder" value={folder} set={change('folder')}
              values={options(active.packages, 'region_folder')} />
          </div>
        </>}

      <div className="coverage-toolbar">
        <span role="status">{n(items.length)} {view === 'projects' ? 'workbook rows' : 'packages'}
          {' · '}page {current} of {maxPage}
          {view === 'projects' ? ` · ${n(savedCount)} geotag review(s) saved` : ''}</span>
        <div className="chips">
          <button className="chip"
            onClick={() => download('nia-' + drop + '-' + view + '.csv',
              csv(items, view === 'projects' ? projectCsv : packageCsv))}>
            Export filtered CSV
          </button>
          {view === 'projects' && <button type="button" className="chip"
            onClick={() => {
              const blob = new Blob([JSON.stringify(exportPayload(), null, 2)], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = 'nia-pow-geotag-reviews.json'
              a.click()
              setTimeout(() => URL.revokeObjectURL(url), 1000)
            }}>
            Export reviews JSON
          </button>}
        </div>
      </div>

      <div className="tablewrap coverage-record-table">
        {view === 'projects'
          ? <table>
            <thead><tr>
              <th scope="col">Workbook project</th>
              <th scope="col">Region / category</th>
              <th scope="col">Workbook amount</th>
              <th scope="col">Coverage</th>
              <th scope="col">Files / POW / pictures</th>
              <th scope="col">Latest drive update</th>
              <th scope="col">Attributed packages</th>
              <th scope="col">POW geotag review</th>
            </tr></thead>
            <tbody>{visible.map(r =>
              <ProjectRow key={r.senate_id} row={r}
                review={reviews.get(r.senate_id)}
                reviewMode={reviewMode}
                onReviewChange={setReview} />)}
            </tbody>
          </table>
          : <table>
            <thead><tr>
              <th scope="col">Package / inventory reference</th>
              <th scope="col">Region folder</th>
              <th scope="col">Filename amount</th>
              <th scope="col">Match strength</th>
              <th scope="col">Candidate workbook row</th>
              <th scope="col">Local files</th>
              <th scope="col">Drive folder</th>
            </tr></thead>
            <tbody>{visible.map(p => <tr key={p.id}>
              <td>
                <strong>{p.name}</strong>
                <div className="coverage-note">{p.path}</div>
                {p.drive_url && <div><a href={p.drive_url} target="_blank" rel="noopener noreferrer">Open Drive folder ↗</a></div>}
              </td>
              <td>{groupName(p.region_folder)}<br />{p.province_folder}</td>
              <td>{money(p.amount_php)}</td>
              <td>{p.match_strength}{p.best_match?.pdf_confirmed
                && <div className="coverage-note">PDF match signal</div>}</td>
              <td>{p.best_match
                ? <><a href={explorerUrl(p.best_match.senate_id)}>{p.best_match.senate_id}</a>
                  <div>{p.best_match.title}</div>
                  <small>Score: {p.best_match.score ?? '—'} · workbook amount {money(p.best_match.amount)}</small></>
                : '—'}</td>
              <td><details><summary>{n(p.files?.length || p.doc_count)} file(s)</summary>
                <NiaPackageFiles files={p.files} /></details></td>
              <td>{p.drive_url
                ? <a href={p.drive_url} target="_blank" rel="noopener noreferrer">Open ↗</a>
                : p.last_modified_ymd ? <small>{p.last_modified_ymd}</small> : '—'}</td>
            </tr>)}</tbody>
          </table>}
      </div>

      {!items.length && <p>No records match the selected filters.</p>}
      <div className="coverage-toolbar">
        <button className="chip" disabled={current === 1}
          onClick={() => update({ page: String(current - 1) }, { replace: true })}>Previous</button>
        <button className="chip" disabled={current === maxPage}
          onClick={() => update({ page: String(current + 1) }, { replace: true })}>Next</button>
      </div>
    </section>

    <section className="panel">
      <h2>Methodology and limits</h2>
      <p>
        Coverage is an inventory and attribution measure only. It does not verify document
        sufficiency, signatures, authenticity, technical validity, RDC endorsement, or compliance
        with procurement requirements. Package references identify folders within the selected PBC
        drop. Manual POW geotag answers live in browser storage and are not part of the automated
        yellow/orange/red inventory until separately incorporated.
      </p>
      <a href="https://github.com/csiiiv/budget_provenance_explorer_2027/blob/main/analysis-nia/POW_REVIEW_FINDINGS.md"
        target="_blank" rel="noopener noreferrer">Review-drop matching methodology ↗</a>
      {' · '}
      <a href="https://github.com/csiiiv/budget_provenance_explorer_2027/blob/main/analysis-nia/POW_AVAILABILITY_FINDINGS.md"
        target="_blank" rel="noopener noreferrer">Initial-drop methodology ↗</a>
    </section>
  </main>
}

function App() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch(new URL('data/nia-document-coverage.json', window.location.href))
      .then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json() })
      .then(setData)
      .catch(e => setError(e.message))
  }, [])
  return <>
    <PageHeader program="nia" section="documents"
      title="NIA Document Coverage Analysis — FY2027" />
    {error
      ? <main><p role="alert">Unable to load document inventory: {error}</p></main>
      : data
        ? <Dashboard data={data} />
        : <main role="status">Loading document inventories…</main>}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
