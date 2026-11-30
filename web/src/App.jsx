import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useLedger, fmtM, normTitle } from './lib.jsx'
import { Downloads } from './Detail.jsx'
import Regions from './Regions.jsx'
import Localities from './Localities.jsx'
import StageRail from './StageRail.jsx'
import { PageHeader, SiteNav } from './SiteHeader.jsx'

const Flow = lazy(() => import('./Flow.jsx'))
const Explorer = lazy(() => import('./Explorer.jsx'))

// Stage titles for the FMR title comparison. NEP/House/DA/Senate title cells
// come straight from the chain records; "Base title" is derived (the project
// name before the first comma, preferring the latest stage that printed one).
// The DA drafts appear as two vintages: Nov 5 and Nov 12.
export const FMR_COMPARE_TITLES = [
  { key: 'base', label: 'Base title', derived: true },
  { key: 'nep', label: 'NEP title' },
  { key: 'house', label: 'House title' },
  { key: 'da5', label: 'DA Nov 5 title' },
  { key: 'da12', label: 'DA Nov 12 title' },
  { key: 'senate', label: 'Senate title' },
]

export const TITLE_DIFF_OPTIONS = [
  ['', 'Any title pattern'],
  ['changed', 'Title differs across stages'],
  ['same', 'Same title across linked stages'],
  ['single', 'Only one stage has a title'],
]

function ExplorerSection({ drillCount, config, ...props }) {
  const [nearViewport, setNearViewport] = useState(false)
  const [anchor, setAnchor] = useState(null)
  const shouldLoad = nearViewport || drillCount > 0
  const heading = config?.explorerHeading ?? 'Project explorer'
  const loadLabel = config?.explorerLoadLabel ?? 'Load project explorer'
  useEffect(() => {
    if (!anchor || shouldLoad) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setNearViewport(true)
    }, { rootMargin: '240px' })
    observer.observe(anchor)
    return () => observer.disconnect()
  }, [anchor, shouldLoad])

  return (
    <section id="explorer" ref={setAnchor} aria-label={heading}>
      {shouldLoad ? (
        <Suspense fallback={<div className="panel" role="status">Loading {heading.toLowerCase()}…</div>}>
          <Explorer key={drillCount} config={config} {...props} />
        </Suspense>
      ) : (
        <div className="panel">
          <h2>{heading}</h2>
          <button type="button" onClick={() => setNearViewport(true)}>{loadLabel}</button>
        </div>
      )}
    </section>
  )
}

export function Kpi({ lab, val, note }) {
  return (
    <div className="kpi">
      <div className="lab">{lab}</div>
      <div className="val" style={{ color: val?.color || 'var(--text)' }}>{val?.v ?? val}</div>
      {note && <div className="note">{note}</div>}
    </div>
  )
}

// ---- title comparison adapters ----------------------------------------------

// DA prints two working-draft vintages (Nov 5 and Nov 12); keep both as
// separate comparison columns instead of collapsing to the latest.
const daDraftOf = (p, vintage) =>
  p.da_revision?.[vintage] ?? p[vintage] ?? null

function stageTitlesOf(p) {
  return {
    nep: p.nep?.title ?? null,
    house: p.title ?? null,
    da5: daDraftOf(p, 'da5')?.title ?? null,
    da12: daDraftOf(p, 'da12')?.title ?? null,
    senate: p.senate?.senate_title || p.senate?.hb_title || null,
  }
}

function stageAmountsOf(p) {
  // pesos (the *_m fields are millions) — the compare cell formats them
  // with fmtBudget, which expects raw amounts
  const amount = (m) => m != null ? m * 1e6 : null
  return {
    nep: amount(p.nep?.amount_m),
    house: amount(p.house_m),
    da5: amount(daDraftOf(p, 'da5')?.proposed_m),
    da12: amount(daDraftOf(p, 'da12')?.proposed_m),
    senate: amount(p.senate?.sv_m ?? p.restated_by?.sv_m),
  }
}

function stageRefsOf(p) {
  return {
    nep: p.nep ? `NEP-p${p.nep.page}` : null,
    house: p.house_page != null ? `HB-IB-p${p.house_page}` : null,
    da5: daDraftOf(p, 'da5')?.ctrl ?? null,
    da12: daDraftOf(p, 'da12')?.ctrl ?? null,
    senate: p.senate ? `Senate-A1-p${p.senate.page}` : null,
  }
}

// Derived "base title": the project name before the first comma, preferring
// the latest stage that printed a title. NIA derives this from ':' headings;
// FMR titles use comma-separated locality tails instead.
function baseTitleOf(titles) {
  const heading = (text) => (text || '').split(',')[0].replace(/\s+/g, ' ').trim()
  for (const key of ['senate', 'da12', 'da5', 'house', 'nep']) {
    const value = heading(titles[key])
    if (value) return value
  }
  return null
}

function titleDiffOf(titles) {
  const linked = Object.values(titles).filter(Boolean)
  if (linked.length < 2) return 'single'
  return linked.every((text) => normTitle(text) === normTitle(linked[0])) ? 'same' : 'changed'
}

// Enrich FMR chain records with the fields the compareTitles table needs.
export function withTitleFields(project) {
  const titles = stageTitlesOf(project)
  return {
    ...project,
    stageTitles: titles,
    stageAmounts: stageAmountsOf(project),
    stageRefs: stageRefsOf(project),
    baseTitle: baseTitleOf(titles),
    titleDiff: titleDiffOf(titles),
    searchText: [
      project.id, project.region, project.province, project.municipality,
      ...Object.values(titles), project.senate?.id, project.nep?.id,
      project.da12?.ctrl, project.da5?.ctrl, project.da_revision?.ctrl,
    ].filter(Boolean).join(' ').toLowerCase(),
    reviewStatus: { flagged: false },
  }
}

// The compare table passes onlyStage as the title column key, which matches
// the FMR rail stop ids (nep, house, da5, da12, senate) directly.
export function CompareRail({ project, ...props }) {
  return <StageRail project={project} {...props} />
}

export default function App({ mode = 'explorer' } = {}) {
  const compare = mode === 'titles'
  const data = useLedger()
  const titleConfig = useMemo(() => compare ? {
    explorerOnly: true, explorerEager: true, infiniteScroll: true,
    titleSorting: true, defaultTitleSort: 'base:asc',
    compareTitles: FMR_COMPARE_TITLES,
    titleDiffOptions: TITLE_DIFF_OPTIONS,
    explorerHeading: 'Title comparison',
    Rail: CompareRail,
  } : undefined, [compare])
  const compareData = useMemo(() => compare && data
    ? { ...data, projects: data.projects.map(withTitleFields) }
    : data, [compare, data])
  if (!data) return <><SiteNav current="fmr" /><div className="loading">loading ledger bundles…</div></>
  const { manifest, projects } = data
  const t = manifest.totals, c = t.counts
  const senate = t.actions?.house_senate ?? {
    cut: t.true_cuts, realigned: t.realigned_house, inserted: c.senate_insertion,
  }
  const latestCheck = (check) => manifest.validation_runs?.findLast((run) => run.check === check)?.result
  const integrity = latestCheck('integrity-fmr')
  const crossCheck = latestCheck('senate_a1_vs_bettergov_2027')
  const senateDelta = Math.round((t.senate_m - t.house_m) * 10) / 10
  const deltaLabel = (senateDelta < 0 ? '−' : senateDelta > 0 ? '+' : '') + fmtM(Math.abs(senateDelta))
  const houseNote = t.house_insertion_m == null ? `${c.house} roads`
    : `${c.house} roads · ${fmtM(t.house_insertion_m)} in insertions`
  const houseMatches = t.house_annex_matches ?? projects.filter(
    (project) => project.type === 'house' && project.senate
  ).length
  const kpiProjects = compare ? compareData.projects : projects
  return <ProvenancePage data={compareData}
    config={titleConfig}
    header={<PageHeader program="fmr" section={compare ? 'titles' : 'provenance'}
        title={compare
          ? 'FMR Title Comparison — FY2027 stages'
          : 'DA Farm-to-Market Roads — FY2027 budget chain'}
        sub={compare
          ? 'Side-by-side titles across NEP · House HB 10858 · DA drafts · Senate Annex A-1'
          : 'NEP → House HB 10858 → DA drafts → Senate CR · own-extraction ledgers'}
        badges={[
          { label: `Integrity ${integrity ?? 'pending'}`, ok: integrity === 'pass' },
          { label: `Senate cross-check ${crossCheck ?? 'pending'}`, ok: crossCheck === 'clean' },
          `${c.nep} NEP · ${c.house} house · ${c.senate_rows} senate rows`,
        ]}
        actions={<Downloads program="fmr" />} />}
    footer={<>FMR ledger {manifest.ledger_sha256?.slice(0, 8)} · validation {manifest.generated_at ?? 'pending'}
      {' · '}{manifest.records.toLocaleString()} chain records</>}>
        <div className="kpirow">
          {compare ? <>
            <Kpi lab="Chains" val={kpiProjects.length.toLocaleString()} note="all FMR explorer records" />
            <Kpi lab="Title differs" val={kpiProjects.filter((p) => p.titleDiff === 'changed').length.toLocaleString()}
              note="linked stages disagree on the project title" />
            <Kpi lab="NEP → House revised" val={kpiProjects.filter((p) => p.stageTitles.nep && p.stageTitles.house
              && normTitle(p.stageTitles.nep) !== normTitle(p.stageTitles.house)).length.toLocaleString()}
              note="House title differs from the NEP title" />
            <Kpi lab="Senate description revised" val={kpiProjects.filter((p) => p.senate?.status === 'renamed').length.toLocaleString()}
              note="Annex A-1 prints a revised description" />
          </> : <>
          <Kpi lab="NEP proposal" val={{ v: fmtM(t.nep_m), color: 'var(--nep)' }} note={`${c.nep} roads`} />
          <Kpi lab="House bill" val={{ v: fmtM(t.house_m), color: 'var(--house)' }} note={houseNote} />
          <Kpi lab="Senate committee" val={{ v: fmtM(t.senate_m), color: 'var(--senate)' }}
               note={`${senate.cut ?? 0} true cuts · ${senate.realigned ?? 0} realigned · ${senate.inserted ?? 0} insertions`} />
          <Kpi lab="Senate vs House"
               val={{ v: deltaLabel, color: senateDelta < 0 ? 'var(--cut)' : senateDelta > 0 ? 'var(--raised)' : 'var(--text)' }}
               note={t.senate_m === t.nep_m ? 'back to the NEP level' : undefined} />
          <Kpi lab="Realigned projects" val={String(senate.realigned ?? 0)} note="paired House and Senate rows" />
          <Kpi lab="Match audit" val={`${houseMatches}/${c.house}`} note="House roads linked to Annex A-1" />
          </>}
        </div>
  </ProvenancePage>
}

export function ProvenancePage({ data, header, footer, config, children }) {
  const { manifest, regions, projects, localities } = data
  const [localityKey, setLocalityKey] = useState('')
  const [drillCount, setDrillCount] = useState(0)
  const locality = localities.find((entry) => entry.key === localityKey)
  const explorerOnly = !!config?.explorerOnly
  const onDrill = (key) => {
    setLocalityKey(key)
    setDrillCount((count) => count + 1)
    document.getElementById('explorer')?.scrollIntoView({ behavior: 'smooth' })
  }
  return (
    <div>
      {header}
      <main>
        {children}
        <ExplorerSection drillCount={config?.explorerEager ? Math.max(drillCount, 1) : drillCount}
                         projects={projects} regions={regions}
                         localities={localities} locality={locality} setLocalityKey={setLocalityKey}
                         config={config} />
        {!explorerOnly && <>
          <Suspense fallback={<div className="panel">Loading stage flow…</div>}>
            <Flow projects={projects} totals={manifest.totals} nia={!!config} />
          </Suspense>
          <Regions regions={regions} />
          <Localities localities={localities} onDrill={onDrill}
                      stages={config?.stages} grouping={config?.grouping} />
        </>}
      </main>
      <footer>{footer}</footer>
    </div>
  )
}
