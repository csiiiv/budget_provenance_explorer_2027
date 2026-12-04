import React, { useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { GoogleMapsLink, formatMapPoint, NiaMapCanvas, workbookMapPoints, submissionMapPoints } from './NiaCoordinateMap.jsx'
import { adapt, Evidence } from './Nia.jsx'
import './styles.css'
import { PageHeader } from './SiteHeader.jsx'

function NiaMapPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState(null)
  const onSelectProject = useCallback((point) => {
    setSelection((current) => ({
      id: point.projectId,
      stage: current?.id === point.projectId ? current.stage : 'oct10',
      point,
    }))
  }, [])
  const selectedProject = selection && data?.byId.get(selection.id)
  const point = selection?.point

  useEffect(() => {
    const request = new AbortController()
    fetch(new URL('data/nia.json', window.location.href), { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then(({ chains, agency_sources: sources }) => {
        const workbook = new Map(chains.flatMap((chain) =>
          (chain.workbook ?? []).map((entry) => [entry.id, { entry, projectId: chain.id }])))
        const points = []
        let projectCount = 0
        for (const { entry, projectId } of workbook.values()) {
          const sites = workbookMapPoints([entry])
          if (!sites.length) continue
          projectCount++
          points.push(...sites.map((point) => ({ ...point, projectId })))
        }
        // Submission-only chains (Senate insertions / reallocation recipients)
        // carry their coordinates on the NIA submission entries.
        for (const chain of chains) {
          if (chain.workbook?.length) continue
          const sites = submissionMapPoints(chain.nia_submission_only)
          if (!sites.length) continue
          projectCount++
          points.push(...sites.map((point) => ({ ...point, projectId: chain.id })))
        }
        const projects = chains.map(adapt)
        const byId = new Map(projects.map((project) => [project.id, project]))
        setData({ projects, projectCount, points, sources, byId })
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message)
      })
    return () => request.abort()
  }, [])

  return <>
    <PageHeader program="nia" section="map"
      title="NIA Project Map — FY 2027"
      sub={data?.points.length > 0 && <span>
        {data.projectCount.toLocaleString()} projects · {data.points.length.toLocaleString()} workbook points
      </span>} />
    <main className="nia-map-page">
      {error ? <p role="alert">Unable to load NIA projects ({error}).</p>
        : !data ? <p role="status">Loading NIA projects…</p>
        : data.points.length ? <NiaMapCanvas points={data.points} onSelectProject={onSelectProject} />
        : <p>No linked workbook coordinates are available.</p>}
    </main>
    {selectedProject && <Evidence key={`${selection.id}:${selection.stage}`}
      rec={selectedProject} initialStage={selection.stage} sources={data.sources} projects={data.projects}
      titleDetails={point && <div className="drawer-current-point" role="status">
        <span>Current point:</span>{' '}
        {point.coordinate_pair_text && <><mark>{point.coordinate_pair_text}</mark>{' | '}</>}
        <span>{formatMapPoint(point)}</span>{' '}
        <GoogleMapsLink point={point} />
      </div>}
      onClose={() => setSelection(null)} onJump={(id, stage) => setSelection({ id, stage })} />}
  </>
}

createRoot(document.getElementById('app')).render(<NiaMapPage />)
