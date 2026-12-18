import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useLedger, fmtM, normTitle, actionStages, titleCoreTokens,
         verbOnlyTitleChange, verbChangeLabel, workTypeOf } from './lib.jsx'
import { Downloads } from './Detail.jsx'
import Regions from './Regions.jsx'
import Localities from './Localities.jsx'
import StageRail from './StageRail.jsx'
import {
  classifyFmrSecondReading, committeeEntry, fmrSecondReadingCategories,
  fmrSecondReadingFacet, senateTitlesDiffer,
} from './fmrSecondReading.mjs'
import { SECOND_READING_OPTIONS, secondReadingNotes } from './secondReadingNotes.mjs'
import { fmrChains, bicamOutcomeFacet, bicamOutcomeLabels } from './fmrBicam.mjs'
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
  { key: 'senate', label: 'Senate Committee Report title' },
  { key: 'secondReading', label: 'Senate second-reading title' },
  { key: 'bicam', label: 'BICAM TO-side title' },
]

export const TITLE_DIFF_OPTIONS = [
  ['', 'Any title pattern'],
  ['changed', 'Title differs across stages'],
  ['verb', 'Only the work-type verb changed (same location)'],
  ['same', 'Same title across linked stages'],
  ['single', 'Only one stage has a title'],
]

const SCR_TO_SECOND_READING = {
  key: 'scr_second_reading',
  label: 'SCR → Senate second reading',
  options: SECOND_READING_OPTIONS,
}
const FMR_TITLE_STAGES = [...actionStages, SCR_TO_SECOND_READING, fmrSecondReadingFacet, bicamOutcomeFacet]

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
    house: p.type === 'house' ? p.title ?? null : null,
    da5: daDraftOf(p, 'da5')?.title ?? null,
    da12: daDraftOf(p, 'da12')?.title ?? null,
    senate: committeeEntry(p).title ?? null,
    secondReading: p.secondReading?.title ?? null,
    bicam: p.bicam?.title ?? null,
  }
}

function stageAmountsOf(p) {
  // pesos (the *_m fields are millions) — the compare cell formats them
  // with fmtBudget, which expects raw amounts
  const amount = (m) => m != null ? Math.round(m * 1e6) : null
  return {
    nep: amount(p.nep?.amount_m),
    house: amount(p.house_m),
    da5: amount(daDraftOf(p, 'da5')?.proposed_m),
    da12: amount(daDraftOf(p, 'da12')?.proposed_m),
    senate: amount(committeeEntry(p).amount),
    secondReading: p.secondReading?.amount ?? null,
    bicam: p.bicam ? p.bicam.amount != null ? Math.round(p.bicam.amount * 1e6) : null : null,
  }
}

function stageRefsOf(p) {
  return {
    nep: p.nep ? `NEP-p${p.nep.page}` : null,
    house: p.house_page != null ? `HB-IB-p${p.house_page}` : null,
    da5: daDraftOf(p, 'da5')?.ctrl ?? null,
    da12: daDraftOf(p, 'da12')?.ctrl ?? null,
    senate: committeeEntry(p).page != null ? `SCR Annex A-1 · p. ${committeeEntry(p).page}` : null,
    secondReading: p.secondReading ? `Second reading Annex A-1 · p. ${p.secondReading.page}` : null,
    bicam: p.bicam?.page != null ? `BICAM annex ${p.bicam.lineId ?? ''} · p. ${p.bicam.page}` : null,
  }
}

// Derived "base title": the project name before the first comma, preferring
// the latest stage that printed a title. NIA derives this from ':' headings;
// FMR titles use comma-separated locality tails instead.
function baseTitleOf(titles) {
  const heading = (text) => (text || '').split(',')[0].replace(/\s+/g, ' ').trim()
  for (const key of ['bicam', 'secondReading', 'senate', 'da12', 'da5', 'house', 'nep']) {
    const value = heading(titles[key])
    if (value) return value
  }
  return null
}

function titleDiffOf(titles) {
  const linked = Object.values(titles).filter(Boolean)
  if (linked.length < 2) return 'single'
  if (linked.every((text) => normTitle(text) === normTitle(linked[0]))) return 'same'
  // Titles differ. A genuine verb-only change requires BOTH: (a) at least one
  // pair of stages differs only by the work-type verb (identical locality
  // tokens), and (b) the verbs actually differ between stages. Otherwise
  // ("Brgy." added, dropped province, reordering) it stays "changed".
  const hasVerbPair = linked.some((a, i) =>
    linked.slice(i + 1).some((b) => verbOnlyTitleChange(a, b)))
  const verbs = new Set(linked.map(workTypeOf).filter(Boolean))
  if (hasVerbPair && verbs.size > 1) return 'verb'
  return 'changed'
}

// Enrich FMR chain records with the fields the compareTitles table needs.
export function withTitleFields(project) {
  const titles = stageTitlesOf(project)
  const amounts = stageAmountsOf(project)
  const senateTitleChanged = senateTitlesDiffer(titles.senate, titles.secondReading)
  const hasScr = Boolean(titles.senate)
  const hasSecondReading = Boolean(titles.secondReading)
  const delta = amounts.senate == null || amounts.secondReading == null
    ? null : amounts.secondReading - amounts.senate
  const amountChanged = delta != null && delta !== 0
  const stageTitleChanges = {}
  const order = ['nep', 'house', 'da5', 'da12', 'senate', 'secondReading', 'bicam']
  let prevKey = null
  for (const key of order) {
    const text = titles[key]
    if (!text) continue
    if (prevKey) {
      if (normTitle(text) !== normTitle(titles[prevKey])) {
        // "verb" = stages agree on every locality token and only the
        // work-type verb differs (Construction↔Concreting-type swap).
        const verbsDiffer = workTypeOf(titles[prevKey]) !== workTypeOf(text)
        stageTitleChanges[key] = (verbsDiffer && verbOnlyTitleChange(titles[prevKey], text))
          ? 'verb' : true
      }
    }
    prevKey = key
  }
  stageTitleChanges.secondReading = senateTitleChanged
  const transition = secondReadingNotes({
    scrTitle: titles.senate,
    secondTitle: titles.secondReading,
    scrAmount: amounts.senate,
    secondAmount: amounts.secondReading,
    houseTitle: titles.house,
    houseAmount: amounts.house,
    houseCutAtScr: amounts.house > 0 && amounts.senate === 0,
    restoredNep: !amounts.house && (project.secondReading?.restored || project.senateRestoredNep),
    insertionReplaced: project.secondReading?.replacement,
  })
  return {
    ...project,
    stageTitles: titles,
    stageAmounts: amounts,
    stageRefs: stageRefsOf(project),
    baseTitle: baseTitleOf(titles),
    titleDiff: titleDiffOf(titles),
    stageTitleChanges,
    stageNotes: {
      ...project.stageNotes,
      scr_second_reading: transition,
      house_second_reading: [classifyFmrSecondReading(project)].flatMap(key => key
        ? [fmrSecondReadingCategories.find(({ key: entry }) => entry === key).label] : []),
      house_bicam: project.bicam?.outcomeLabel
        ? [project.bicam.outcomeLabel]
        : project.bicam?.presence
          ? [bicamOutcomeLabels[project.bicam.presence] || project.bicam.presence]
          : [],
    },
    searchText: [
      project.id, project.region, project.province, project.municipality,
      ...Object.values(titles), project.secondReading?.id, project.senate?.id, project.nep?.id,
      project.bicam?.id, project.bicam?.lineId,
      project.da12?.ctrl, project.da5?.ctrl, project.da_revision?.ctrl,
    ].filter(Boolean).join(' ').toLowerCase(),
    reviewStatus: { flagged: false },
  }
}

// The compare table passes onlyStage as the title column key, which matches
// the FMR rail stop ids (nep, house, da5, da12, senate, secondReading).
export function CompareRail({ project, ...props }) {
  if (props.onlyStage === 'senate' && !project.stageTitles?.senate) return null
  if (props.onlyStage === 'secondReading' && !project.secondReading) return null
  if (props.onlyStage === 'bicam' && !project.bicam) return null
  return <StageRail project={project} {...props} />
}

export default function App({ mode = 'explorer' } = {}) {
  const compare = mode === 'titles'
  const data = useLedger(true)
  const hasSecondReading = Boolean(data?.secondReading?.committee_report?.rows)
  const titleConfig = useMemo(() => compare ? {
    explorerOnly: true, explorerEager: true, infiniteScroll: true,
    titleSorting: true, defaultTitleSort: 'base:asc',
    compareTitles: FMR_COMPARE_TITLES,
    titleDiffOptions: TITLE_DIFF_OPTIONS,
    stages: hasSecondReading ? FMR_TITLE_STAGES : actionStages,
    explorerHeading: 'Title comparison',
    Rail: CompareRail,
  } : undefined, [compare, hasSecondReading])
  // Attach second-reading onto every FMR page that uses the drawer. Titles
  // mode also keeps unmatched annex orphans; provenance keeps chain counts.
  // BICAM rows attach on top (House chains by house_id, orphans in titles
  // mode for inserted/reinstated TO-side lines).
  const pageData = useMemo(() => {
    if (!data) return data
    const attached = fmrChains(data, compare)
    return { ...data, projects: compare ? attached.map(withTitleFields) : attached }
  }, [compare, data])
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
  const kpiProjects = pageData.projects
  return <ProvenancePage data={pageData}
    config={titleConfig}
    header={<PageHeader program="fmr" section={compare ? 'titles' : 'provenance'}
        title={compare
          ? 'FMR Title Comparison — FY2027 stages'
          : 'DA Farm-to-Market Roads — FY2027 budget chain'}
        sub={compare
          ? 'Side-by-side titles across NEP · House HB 10858 · DA drafts · Senate Committee Report · Senate second reading'
          : 'NEP → House HB 10858 → DA drafts → Senate CR → Senate second reading · own-extraction ledgers'}
        badges={[
          { label: `Integrity ${integrity ?? 'pending'}`, ok: integrity === 'pass' },
          { label: `Senate cross-check ${crossCheck ?? 'pending'}`, ok: crossCheck === 'clean' },
          `${c.nep} NEP · ${c.house} house · ${c.senate_rows} senate rows`,
        ]}
        actions={<Downloads program="fmr" />} />}
    footer={<>FMR ledger {manifest.ledger_sha256?.slice(0, 8)} · validation {manifest.generated_at ?? 'pending'}
      {' · '}{manifest.records.toLocaleString()} chain records</>}>
        {compare && <p>{hasSecondReading
          ? 'The comparison links shared House entries first, then compares Senate descriptions and endpoints. The unlinked filters count funded annex rows once.'
          : 'Second-reading data could not be loaded.'}</p>}
        <div className="kpirow">
          {compare ? <>
            <Kpi lab="Chains" val={kpiProjects.length.toLocaleString()} note="all FMR explorer records" />
            <Kpi lab="Title differs" val={kpiProjects.filter((p) => p.titleDiff === 'changed').length.toLocaleString()}
              note="linked stages disagree on the project title" />
            <Kpi lab="Verb change only" val={kpiProjects.filter((p) => p.titleDiff === 'verb').length.toLocaleString()}
              note="same location, only Construction↔Concreting-type verb differs" />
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
  const [localityKey, setLocalityKey] = useState(
    () => new URLSearchParams(window.location.search).get('locality') || '')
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
