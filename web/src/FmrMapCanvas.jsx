import React, { useEffect, useRef, useState } from 'react'
import { BASEMAPS, DEFAULT_BASEMAP, prepareBasemaps } from './mapBasemaps.mjs'
import { formatMapPoint } from './NiaCoordinateMap.jsx'
import './FmrMapCanvas.css'

// High-contrast stage palette (well-separated hues on both satellite and street basemaps).
export const STAGE_COLORS = {
  nep: '#38bdf8',     // cyan-blue
  house: '#facc15',   // vivid yellow
  da5: '#f97316',     // bright orange
  da12: '#e879f9',    // bright magenta
  bicam: '#fb7185',
  senate: '#22c55e',  // vivid green
}
export const STAGE_LABELS = { nep: 'NEP', house: 'House', da5: 'DA Nov 5', da12: 'DA Nov 12', senate: 'Senate', bicam: 'BICAM' }
export const STAGE_ORDER = ['nep', 'house', 'da5', 'da12', 'senate', 'bicam']

const SEGMENTS = 'fmr-road-segments'
const DOTS = 'fmr-stage-dots'
const ARROWS = 'fmr-revision-arrows'

// Revision links: an endpoint that moved >= 50 m between stages produces an
// arrow from the earlier stage's point to the later one.
export const REVISION_MIN_METERS = 50

export function metersBetween(a, b) {
  const rad = Math.PI / 180
  const mid = (a.latitude + b.latitude) / 2 * rad
  const x = (b.longitude - a.longitude) * rad * Math.cos(mid)
  const y = (b.latitude - a.latitude) * rad
  return Math.sqrt(x * x + y * y) * 6371000
}

// Compute arrow bearing in degrees for symbol rotation (0 = north).
export function bearingOf([from, to]) {
  const rad = Math.PI / 180
  const [x1, y1] = from, [x2, y2] = to
  const dy = (y2 - y1) * rad
  const dx = (x2 - x1) * rad * Math.cos((y1 + y2) / 2 * rad)
  return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
}

export function FmrMapCanvas({ points, segments, showSegments, arrows, visibleStages, showArrows, onSelectProject }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const pointsRef = useRef(points)
  const selectRef = useRef(onSelectProject)
  const basemapRef = useRef(DEFAULT_BASEMAP)
  const [basemap, setBasemap] = useState(DEFAULT_BASEMAP)
  const [status, setStatus] = useState('loading')
  pointsRef.current = points
  selectRef.current = onSelectProject

  useEffect(() => {
    let active = true
    let map
    let observer
    async function renderMap() {
      try {
        const [lib, { default: workerUrl }] = await Promise.all([
          import('maplibre-gl'),
          import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
          import('maplibre-gl/dist/maplibre-gl.css'),
        ])
        if (!active) return
        lib.setWorkerUrl(workerUrl)
        prepareBasemaps(lib)
        const bounds = new lib.LngLatBounds()
        for (const point of points) bounds.extend([point.longitude, point.latitude])
        map = new lib.Map({
          container: container.current,
          style: BASEMAPS[basemapRef.current].style,
          bounds,
          fitBoundsOptions: { padding: 44, maxZoom: 15 },
          renderWorldCopies: false,
        })
        mapRef.current = map
        map.addControl(new lib.NavigationControl({ showCompass: false }))
        map.addControl(new lib.ScaleControl())
        map.on('idle', () => setStatus((current) => current === 'loading' ? 'ready' : current))
        map.on('error', () => setStatus('error'))
        // Re-add layers whenever the style (re)loads, including after a
        // basemap switch. stateRef carries the latest display settings.
        map.on('style.load', () => {
          addStageLayers(map)
          updateStageLayers(map, stateRef.current)
          setStatus('ready')
        })
        map.on('mouseenter', DOTS, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', DOTS, () => { map.getCanvas().style.cursor = '' })
        map.on('click', DOTS, ({ features }) => {
          const feature = features?.[0]
          if (!feature) return
          const point = pointsRef.current[feature.id]
          if (point) selectRef.current?.(point)
        })
        observer = new ResizeObserver(() => map.resize())
        observer.observe(container.current)
      } catch {
        if (active) setStatus('error')
      }
    }
    renderMap()
    return () => {
      active = false
      observer?.disconnect()
      mapRef.current = null
      map?.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Current display settings, read by the style.load handler.
  const stateRef = useRef({ points, segments, showSegments, arrows, visibleStages, showArrows })
  stateRef.current = { points, segments, showSegments, arrows, visibleStages, showArrows }

  // Filter pass: update data + layer filters without rebuilding the map.
  useEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(DOTS)) updateStageLayers(map, stateRef.current)
  }, [points, segments, showSegments, arrows, visibleStages, showArrows])

  function switchBasemap(next) {
    if (next === basemapRef.current) return
    basemapRef.current = next
    setBasemap(next)
    if (mapRef.current) {
      setStatus('loading')
      mapRef.current.setStyle(BASEMAPS[next].style, { diff: false })
    }
  }

  return <>
    <div className="nia-map-basemaps" role="group" aria-label="Basemap">
      {Object.entries(BASEMAPS).map(([key, { label }]) =>
        <button key={key} className="chip" type="button" aria-pressed={basemap === key}
          onClick={() => switchBasemap(key)}>{label}</button>)}
    </div>
    <div className="nia-map-canvas" ref={container} aria-label="Map of project coordinates by stage" />
    {status === 'loading' && <p className="nia-map-status" role="status">Loading map…</p>}
    {status === 'error' && <p className="nia-map-status" role="status">The basemap could not load.</p>}
  </>
}

function addStageLayers(map) {
  // Idempotent: a style reload re-registers the same ids.
  for (const id of [ARROWS + '-heads', ARROWS, DOTS, SEGMENTS]) {
    if (map.getLayer(id)) map.removeLayer(id)
  }
  for (const id of [SEGMENTS, DOTS, ARROWS]) {
    if (map.getSource(id)) map.removeSource(id)
  }

  const stageColor = ['match', ['get', 'stage'],
    'nep', STAGE_COLORS.nep, 'house', STAGE_COLORS.house,
    'da5', STAGE_COLORS.da5, 'da12', STAGE_COLORS.da12,
    'senate', STAGE_COLORS.senate, 'bicam', STAGE_COLORS.bicam, '#888']
  map.addSource(SEGMENTS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: SEGMENTS, type: 'line', source: SEGMENTS,
    paint: {
      'line-color': stageColor,
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 14, 3],
      'line-opacity': 0.85,
    },
  })

  map.addSource(DOTS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  // moved: 0 = stable re-print (small, translucent), 1 = superseded location,
  // 2 = latest revised location (largest, with a bright stroke ring).
  map.addLayer({
    id: DOTS, type: 'circle', source: DOTS,
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 5,
        ['case', ['==', ['get', 'moved'], 2], 4.5, ['==', ['get', 'moved'], 1], 3.5, 2.2], 14,
        ['case', ['==', ['get', 'moved'], 2], 9, ['==', ['get', 'moved'], 1], 7, 4]],
      'circle-color': stageColor,
      'circle-opacity': ['case', ['==', ['get', 'moved'], 0], 0.5, 1],
      'circle-stroke-color': ['case', ['get', 'outsideBounds'], '#ef4444', '#fff'],
      'circle-stroke-width': ['case', ['get', 'outsideBounds'], 3, ['==', ['get', 'moved'], 2], 1.6, 0.5],
    },
  })

  map.addSource(ARROWS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: ARROWS, type: 'line', source: ARROWS,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['match', ['get', 'toStage'],
        'nep', STAGE_COLORS.nep, 'house', STAGE_COLORS.house,
        'da5', STAGE_COLORS.da5, 'da12', STAGE_COLORS.da12,
        'senate', STAGE_COLORS.senate, 'bicam', STAGE_COLORS.bicam, '#e05252'],
      'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.4, 14, 2.6],
      'line-dasharray': [2, 1.5],
      'line-opacity': 0.9,
    },
  })
  // Arrowheads: a '→' symbol rotated to the line bearing, offset toward the
  // midpoint so it sits on the dash line.
  map.addLayer({
    id: ARROWS + '-heads', type: 'symbol', source: ARROWS,
    minzoom: 8,
    layout: {
      'symbol-placement': 'line-center',
      'text-field': '→',
      'text-size': 12,
      'text-keep-upright': false,
      'text-allow-overlap': true,
      'text-font': ['Noto Sans Regular'],
    },
    paint: {
      'text-color': '#ffffff',
      'text-halo-color': '#202832',
      'text-halo-width': 1,
    },
  })
}

function updateStageLayers(map, { points, segments, showSegments, arrows, visibleStages, showArrows }) {
  if (!map.getLayer(DOTS)) return
  const dots = map.getSource(DOTS)
  if (dots) dots.setData({
    type: 'FeatureCollection',
    features: points.map((point, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
      properties: {
        stage: point.stage,
        role: point.role,
        outsideBounds: !!point.outsideBounds,
        moved: point.moved ?? 0,
        label: `${STAGE_LABELS[point.stage] ?? point.stage} · ${formatMapPoint(point)}`,
      },
    })),
  })

  const stageSet = new Set(visibleStages)
  const showAll = !stageSet.size
  const stageMatch = ['match', ['get', 'stage'], [...stageSet], true, false]
  map.getSource(SEGMENTS).setData({ type: 'FeatureCollection', features: segments })
  map.setLayoutProperty(SEGMENTS, 'visibility', showSegments ? 'visible' : 'none')
  map.setFilter(SEGMENTS, showAll ? null : stageMatch)
  map.setFilter(DOTS, showAll ? null : stageMatch)

  // When a stage is hidden, drop the arrows that touch it.
  const arrowFeatures = (showArrows ? arrows : []).filter((arrow) =>
    showAll || (stageSet.has(arrow.fromStage) && stageSet.has(arrow.toStage)))
  const arrowSource = map.getSource(ARROWS)
  if (arrowSource) arrowSource.setData({
    type: 'FeatureCollection',
    features: arrowFeatures.map((arrow, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'LineString', coordinates: [arrow.from, arrow.to] },
      properties: {
        toStage: arrow.toStage,
        fromStage: arrow.fromStage,
        stage: arrow.toStage,
        meters: Math.round(arrow.meters),
        role: arrow.role,
      },
    })),
  })
  const arrowFilter = showArrows && arrowFeatures.length
    ? (showAll ? null : ['match', ['get', 'stage'], [...stageSet], true, false])
    : false
  map.setFilter(ARROWS, arrowFilter)
  map.setFilter(ARROWS + '-heads', arrowFilter)
}
