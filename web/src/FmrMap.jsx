import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { FmrMapCanvas, STAGE_COLORS, STAGE_LABELS, STAGE_ORDER, REVISION_MIN_METERS, metersBetween, bearingOf } from './FmrMapCanvas.jsx'
import { stageCoordinatePoints, isZeroFunded } from './fmrCoordinateCoverage.mjs'
import Detail from './Detail.jsx'
import { GoogleMapsLink, formatMapPoint } from './NiaCoordinateMap.jsx'
import { useLedger } from './lib.jsx'
import { attachSecondReading } from './fmrSecondReading.mjs'
import './styles.css'
import './niaSection.css'
import './NiaCoordinateMap.css'
import './FmrMapCanvas.css'
import { PageHeader } from './SiteHeader.jsx'

function FmrMapPage() {
  const data = useLedger()
  const projects = useMemo(
    () => (data ? attachSecondReading(data, { includeOrphans: false }) : []),
    [data],
  )
  const [selection, setSelection] = useState(null)
  const [activeStages, setActiveStages] = useState(() => new Set(STAGE_ORDER))
  const [showArrows, setShowArrows] = useState(true)

  const onSelectProject = useCallback((point) => {
    setSelection((current) => ({
      id: point.projectId,
      stage: current?.id === point.projectId ? current.stage : (point.stage || 'senate'),
      point,
    }))
  }, [])

  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  // Stage-tagged endpoint points + revision arrows (only where a role's
  // location actually moved >= REVISION_MIN_METERS between stages).
  // Zero-funded chains (Senate cuts without a restatement, NEP/DA rows that
  // never reached funding) are skipped: nothing was ultimately funded.
  const { points, arrows, projectCount, revisionCount, hiddenZeroFunded } = useMemo(() => {
    const pts = []
    const arcs = []
    let count = 0
    let hidden = 0
    for (const project of projects) {
      const stagePoints = stageCoordinatePoints(project)
      if (!stagePoints.length) continue
      if (isZeroFunded(project)) { hidden++; continue }
      count++
      pts.push(...stagePoints)
      // Build revision arcs per role: consecutive stage points for the same
      // role whose coordinates differ by more than the threshold.
      const byRole = new Map()
      for (const point of stagePoints) {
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
    return { points: pts, arrows: arcs, projectCount: count, revisionCount: arcs.length, hiddenZeroFunded: hidden }
  }, [projects])

  const toggleStage = (stage) => {
    setActiveStages((current) => {
      const next = new Set(current)
      if (next.has(stage)) next.delete(stage)
      else next.add(stage)
      return next
    })
  }

  const selectedProject = selection && byId.get(selection.id)

  return <>
    <PageHeader program="fmr" section="map"
      title="FMR Project Map — FY 2027"
      sub={points.length > 0 && <span>
        {projectCount.toLocaleString()} funded projects · {points.length.toLocaleString()} endpoint points ·{' '}
        {revisionCount.toLocaleString()} revisions ≥{REVISION_MIN_METERS} m
        {hiddenZeroFunded > 0 && <> · {hiddenZeroFunded.toLocaleString()} zero-funded chains hidden (Senate cuts / unfunded drafts)</>}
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
            <button type="button" className="chip" aria-pressed={showArrows}
              onClick={() => setShowArrows((v) => !v)}>
              {showArrows ? 'Hide' : 'Show'} revision paths
            </button>
            <span className="coverage-note">
              Dots are colored by the stage that printed the coordinates. Dashed arrows connect
              endpoints that moved ≥{REVISION_MIN_METERS} m between stages; small translucent dots
              were never revised. Zero-funded chains (cut to ₱0 by the Senate with no paired
              insertion, or drafts that never reached funding) are not shown.
            </span>
          </div>
          <FmrMapCanvas points={points} arrows={arrows}
            visibleStages={[...activeStages]} showArrows={showArrows}
            onSelectProject={onSelectProject} />
        </>
        : <p>No parsed endpoint coordinates are available.</p>}
    </main>
    {selectedProject && <Detail key={`${selection.id}:${selection.stage || ''}`} rec={selectedProject}
      initialStage={selection.stage} projects={projects}
      titleDetails={selection.point && <div className="drawer-current-point">
        <span>Current point: {formatMapPoint(selection.point)}</span>{' '}
        <GoogleMapsLink point={selection.point} />
      </div>}
      onClose={() => setSelection(null)}
      onJump={(id, stage) => { const t = byId.get(id); if (t) setSelection({ id, stage }) }} />}
  </>
}

createRoot(document.getElementById('app')).render(<FmrMapPage />)
