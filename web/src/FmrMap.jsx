import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FmrMapCanvas, STAGE_COLORS, STAGE_LABELS, STAGE_ORDER, REVISION_MIN_METERS, metersBetween, bearingOf } from './FmrMapCanvas.jsx'
import { stageCoordinatePoints, projectSegments } from './fmrCoordinateCoverage.mjs'
import { RelatedPaths, ProposalDrawer, proposalStage } from './FmrRelatedPaths.jsx'
import { GEOAGRI_COLOR, LGU_PROPOSAL_COLOR, MASTERLIST_COLOR, API_PATH_MIN_Z } from './fmrGeoagriTiles.mjs'
import Detail from './Detail.jsx'
import { GoogleMapsLink, formatMapPoint } from './NiaCoordinateMap.jsx'
import { useLedger } from './lib.jsx'
import { fmrChains } from './fmrBicam.mjs'
import './styles.css'
import './niaSection.css'
import './NiaCoordinateMap.css'
import './FmrMapCanvas.css'
import { PageHeader } from './SiteHeader.jsx'

function FmrMapPage() {
  const data = useLedger()
  const projects = useMemo(
    () => fmrChains(data, true),
    [data],
  )
  const [selection, setSelection] = useState(null)
  // Default view: BICAM TO endpoints only (the DA-signed approved list),
  // with LGU proposal alignments and the GEOAGRI API masterlist alongside.
  const [activeStages, setActiveStages] = useState(() => new Set(['bicam']))
  const [showSegments, setShowSegments] = useState(true)
  const [showArrows, setShowArrows] = useState(true)
  const [showProposals, setShowProposals] = useState(true)
  const [showLguProposals, setShowLguProposals] = useState(true)
  const [showMasterlist, setShowMasterlist] = useState(true)

  const [lookup, setLookup] = useState(null)
  useEffect(() => {
    fetch('data/fmr/geoagri/links.json')
      .then(response => {
        if (!response.ok) throw new Error('Proposal lookup unavailable')
        return response.json()
      })
      .then(setLookup)
      .catch(() => setLookup(false))
  }, [])

  // Static GEOAGRI API masterlist (export_geoagri_masterlist.py) — one
  // center point or first→last chord per harvested API record. Fetched
  // lazily on first toggle so pages without the layer skip the payload.
  const [masterlist, setMasterlist] = useState(null)
  useEffect(() => {
    if (!showMasterlist || masterlist) return
    let active = true
    // no-store: Vite dev can serve a stale SPA-fallback (300B HTML) for a
    // data file that was just rebuilt; never let the browser cache that.
    fetch('data/fmr/geoagri/masterlist.json', { cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error('Masterlist unavailable')
        return response.json()
      })
      .then(d => { if (active) setMasterlist(d) })
      .catch(() => { if (active) setMasterlist(false) })
    return () => { active = false }
  }, [showMasterlist, masterlist])

  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  // Stage-tagged endpoint points + revision arrows (only where a role's
  // location actually moved >= REVISION_MIN_METERS between stages).
  const { points, segments, arrows } = useMemo(() => {
    const pts = []
    const segments = []
    const arcs = []
    for (const project of projects) {
      const stagePoints = stageCoordinatePoints(project)
      pts.push(...stagePoints)
      for (const segment of projectSegments(stagePoints)) {
        segment.properties.chain = project.id
        segments.push(segment)
      }
      // Build revision arcs per role: consecutive stage points for the same
      // role whose coordinates differ by more than the threshold.
      const byRole = new Map()
      for (const point of stagePoints) {
        if (!point.moved) continue
        if (!byRole.has(point.role)) byRole.set(point.role, [])
        byRole.get(point.role).push(point)
      }
      for (const entries of byRole.values()) {
        for (let i = 0; i < entries.length - 1; i++) {
          const from = entries[i], to = entries[i + 1]
          const meters = metersBetween(from, to)
          if (meters < REVISION_MIN_METERS) continue
          arcs.push({
            from: [from.longitude, from.latitude],
            to: [to.longitude, to.latitude],
            fromStage: from.stage,
            toStage: to.stage,
            meters,
            bearing: bearingOf([[from.longitude, from.latitude], [to.longitude, to.latitude]]),
            projectId: project.id,
            role: from.role,
          })
        }
      }
    }
    return { points: pts, segments, arrows: arcs }
  }, [projects])

  const visible = points.filter(point => activeStages.has(point.stage))
  const projectCount = new Set(visible.map(point => point.projectId)).size
  const revisionCount = arrows.filter(a => activeStages.has(a.fromStage) && activeStages.has(a.toStage)).length

  const toggleStage = (stage) => {
    setSelection(null)
    setActiveStages((current) => {
      const next = new Set(current)
      if (next.has(stage)) next.delete(stage)
      else next.add(stage)
      return next.size ? next : current
    })
  }

  const visibleStages = useMemo(() => [...activeStages], [activeStages])
  const selected = useMemo(() => {
    if (!selection) return null
    const { proposal } = selection
    const pid = selection.pid ?? proposal?.pid ?? proposal?.id
    const link = proposal?.chain ? proposal : pid && lookup && lookup.find(p => p.pid === pid)
    const id = selection.id ?? link?.chain
    const links = lookup && id ? lookup.filter(p => p.chain === id) : proposal?.chain ? [proposal] : []
    return {
      ...selection, id, pid, links,
      stage: selection.stage ?? (link ? proposalStage(link) : undefined),
      pids: [...new Set([...links.map(p => p.pid), pid].filter(Boolean))],
    }
  }, [selection, lookup])
  const selectedProject = selected && byId.get(selected.id)

  function focusPath(focus) {
    if (focus.pid) setShowProposals(true)
    else {
      const stages = focus.arrow ? [focus.arrow.fromStage, focus.arrow.toStage] : [focus.stage]
      setActiveStages(current => new Set([...current, ...stages]))
      if (focus.arrow) setShowArrows(true)
      else setShowSegments(true)
    }
    // Keep the drawer mounted so choosing a road preserves its scroll position.
    setSelection({ id: selected.id, stage: selected.stage, pid: focus.pid, focus })
  }

  const secondId = selectedProject?.secondReading?.id
  const secondRow = secondId && data.secondReading?.rows.find(row => row.id === secondId)

  return <>
    <PageHeader program="fmr" section="map"
      title="FMR Project Map — FY 2027"
      sub={points.length > 0 && <span>
        {projectCount.toLocaleString()} funded projects · {visible.length.toLocaleString()} endpoints ·{' '}
        {revisionCount.toLocaleString()} revisions ≥{REVISION_MIN_METERS} m
      </span>} />
    <main className="nia-map-page">
      {!data ? <p role="status">Loading FMR records…</p>
        : points.length ? <>
          <div className="fmr-map-controls panel" aria-label="Stage display">
            <div className="chips" role="group" aria-label="Filter by stage">
              {STAGE_ORDER.map((stage) => <button
                key={stage} type="button" className="chip" aria-pressed={activeStages.has(stage)}
                onClick={() => toggleStage(stage)}>
                <span className="fmr-stage-dot" style={{ background: STAGE_COLORS[stage] }} aria-hidden="true" />
                {STAGE_LABELS[stage]}
              </button>)}
            </div>
            <button type="button" className="chip" aria-pressed={showSegments}
              title="Straight lines connect each stage’s start and end points. Actual road routes may differ."
              onClick={() => setShowSegments((v) => !v)}>
              {showSegments ? 'Hide' : 'Show'} road segments
            </button>
            <button type="button" className="chip" aria-pressed={showArrows}
              onClick={() => setShowArrows((v) => !v)}>
              {showArrows ? 'Hide' : 'Show'} revision paths
            </button>
            <button type="button" className="chip" aria-pressed={showProposals}
              title="GEOAGRI proposals linked to budget chains. Click a green line to open its chain."
              onClick={() => setShowProposals((v) => !v)}>
              <span className="fmr-stage-dot" style={{ background: GEOAGRI_COLOR }} aria-hidden="true" />
              {showProposals ? 'Hide' : 'Show'} chain-linked proposals
            </button>
            <button type="button" className="chip" aria-pressed={showLguProposals}
              title="All LGU FMR proposal alignments from the GEOAGRI shapefile export (zoom ≥ 10; detail at z11)."
              onClick={() => setShowLguProposals((v) => !v)}>
              <span className="fmr-stage-dot" style={{ background: LGU_PROPOSAL_COLOR }} aria-hidden="true" />
              {showLguProposals ? 'Hide' : 'Show'} LGU proposals
            </button>
            <button type="button" className="chip" aria-pressed={showMasterlist}
              title={`GEOAGRI API masterlist — every record the API returned (${(masterlist && masterlist.features ? masterlist.features.length : 0).toLocaleString()} records). Amber dots at low zoom; full GPS road alignments at z${API_PATH_MIN_Z}+. Evaluated records are brighter.`}
              onClick={() => setShowMasterlist((v) => !v)}>
              <span className="fmr-stage-dot" style={{ background: MASTERLIST_COLOR }} aria-hidden="true" />
              {showMasterlist ? 'Hide' : 'Show'} API masterlist
            </button>
          </div>
          <FmrMapCanvas points={points} segments={segments} showSegments={showSegments} arrows={arrows}
            visibleStages={visibleStages} showArrows={showArrows}
            showProposals={showProposals} showLguProposals={showLguProposals}
            showMasterlist={showMasterlist} masterlist={masterlist}
            selected={selected} onSelectProject={setSelection} />
        </>
        : <p>No parsed endpoint coordinates are available.</p>}
    </main>
    {selectedProject ? <Detail key={`${selected.id}:${selected.stage || ''}`} rec={selectedProject}
      initialStage={selected.stage} projects={projects}
      titleDetails={(activeStage, selectStage) => <>
        {selected.point && <div className="drawer-current-point">
          <span>Current point: {formatMapPoint(selected.point)}</span>{' '}
          <GoogleMapsLink point={selected.point} />
        </div>}
        <RelatedPaths onFocusPath={focusPath} activeStage={activeStage} selectStage={selectStage} secondRow={secondRow}
          selected={selected} links={selected.links} lookup={lookup}
          points={points.filter(p => p.projectId === selected.id)}
          arrows={arrows.filter(a => a.projectId === selected.id)} onSelect={setSelection} />
      </>}
      onClose={() => setSelection(null)}
      onJump={(id, stage) => { if (byId.has(id)) setSelection({ id, stage }) }} />
      : selected?.proposal && <ProposalDrawer proposal={selected.proposal} lookup={lookup}
        onClose={() => setSelection(null)} />}
  </>
}

createRoot(document.getElementById('app')).render(<FmrMapPage />)
