import React, { useEffect, useRef, useState } from 'react'
import { BASEMAPS, DEFAULT_BASEMAP, prepareBasemaps } from './mapBasemaps.mjs'
import { formatMapPoint } from './NiaCoordinateMap.jsx'
import {
  GEOAGRI_COLOR, GEOAGRI_COLOR_WEAK, TILE_MIN_Z,
  LGU_PROPOSAL_TILE_URL, LGU_PROPOSAL_COLOR,
  LGU_TILE_MIN_Z, LGU_TILE_DETAIL_Z,
  MASTERLIST_COLOR, MASTERLIST_COLOR_WEAK, MASTERLIST_MIN_Z,
  API_PATH_TILE_URL, API_PATH_COLOR, API_PATH_MIN_Z, API_PATH_DETAIL_Z,
  createGeoagriTileController,
} from './fmrGeoagriTiles.mjs'
import './FmrMapCanvas.css'

// High-contrast stage palette (well-separated hues on both satellite and street basemaps).
export const STAGE_COLORS = {
  nep: '#40c9ff',
  house: '#ffda32',
  da5: '#ff851b',
  da12: '#be83ff',
  senate: '#4361ff',
  bicam: '#ff569b',
}
export const SELECTED_ROAD = '#00fff0'
const WARNING_RING = '#ff3434'
export const STAGE_LABELS = { nep: 'NEP', house: 'House', da5: 'DA Nov 5', da12: 'DA Nov 12', senate: 'Senate', bicam: 'BICAM' }
export const STAGE_ORDER = ['nep', 'house', 'da5', 'da12', 'senate', 'bicam']

const SEGMENTS = 'fmr-road-segments'
const DOTS = 'fmr-stage-dots'
const ARROWS = 'fmr-revision-arrows'
const PROPOSALS = 'fmr-geoagri-proposals'
const LGU = 'fmr-lgu-proposals'
const MASTERLIST = 'fmr-geoagri-masterlist'
const API_PATHS = 'fmr-api-paths'

// Radii in CSS pixels. Keep national views compact, then grow faster at
// street scale. Selection stays larger than the latest revised point.
function markerRadius(selected = false) {
  const sizes = (regular, earlier, latest, highlighted) => selected ? highlighted
    : ['match', ['get', 'moved'], 1, earlier, 2, latest, regular]
  return ['interpolate', ['exponential', 1.2], ['zoom'],
    5, sizes(1.5, 2, 2.5, 4),
    9, sizes(2.3, 3, 4, 6),
    12, sizes(4, 5.5, 7, 9),
    15, sizes(6, 8, 10, 12),
    18, sizes(7, 9, 11, 13)]
}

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

export function FmrMapCanvas({ points, segments, showSegments, arrows, visibleStages, showArrows,
  showProposals, showLguProposals, showMasterlist, masterlist, selected, onSelectProject }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const pointsRef = useRef(points)
  const selectRef = useRef(onSelectProject)
  const basemapRef = useRef(DEFAULT_BASEMAP)
  const showProposalsRef = useRef(showProposals)
  const showLguRef = useRef(showLguProposals)
  const showMasterlistRef = useRef(showMasterlist)
  const matchedTilesRef = useRef(null)
  const lguTilesRef = useRef(null)
  const apiPathsRef = useRef(null)
  const [legendOpen, setLegendOpen] = useState(() =>
    window.matchMedia('(min-width: 801px) and (min-height: 670px)').matches)
  const [basemap, setBasemap] = useState(DEFAULT_BASEMAP)
  const [status, setStatus] = useState('loading')
  const [zoomLabel, setZoomLabel] = useState('z—')
  pointsRef.current = points
  selectRef.current = onSelectProject
  showProposalsRef.current = showProposals
  showLguRef.current = showLguProposals
  showMasterlistRef.current = showMasterlist

  // Current display settings, read by the style.load handler.
  const stateRef = useRef({
    points, segments, showSegments, arrows, visibleStages, showArrows, showProposals, showLguProposals, showMasterlist, selected,
  })
  stateRef.current = {
    points, segments, showSegments, arrows, visibleStages, showArrows, showProposals, showLguProposals, showMasterlist, selected,
  }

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
        // Debug handle: window.__fmrMap lets the console (and tests) inspect
        // layers/sources, e.g. queryRenderedFeatures on the tile layers.
        window.__fmrMap = map
        map.addControl(new lib.NavigationControl({ showCompass: false }))
        map.addControl(new lib.ScaleControl())
        map.on('idle', () => setStatus((current) => current === 'loading' ? 'ready' : current))
        map.on('error', () => setStatus('error'))

        const syncZoom = () => {
          const z = map.getZoom()
          setZoomLabel(`z${z.toFixed(2)}`)
        }
        map.on('zoom', syncZoom)
        map.on('moveend', syncZoom)
        syncZoom()

        // Re-add layers whenever the style (re)loads, including after a
        // basemap switch. stateRef carries the latest display settings.
        matchedTilesRef.current = createGeoagriTileController(map, PROPOSALS)
        lguTilesRef.current = createGeoagriTileController(
          map, LGU, LGU_PROPOSAL_TILE_URL,
          (f) => String(f.properties?.id ?? ''),
          { minZ: LGU_TILE_MIN_Z, detailZ: LGU_TILE_DETAIL_Z },
        )
        apiPathsRef.current = createGeoagriTileController(
          map, API_PATHS, API_PATH_TILE_URL,
          (f) => String(f.properties?.id ?? ''),
          { minZ: API_PATH_MIN_Z, detailZ: API_PATH_DETAIL_Z },
        )
        const scheduleTiles = () => {
          if (showProposalsRef.current) matchedTilesRef.current?.schedule()
          if (showLguRef.current) lguTilesRef.current?.schedule()
          if (showMasterlistRef.current) apiPathsRef.current?.schedule()
        }
        map.on('moveend', scheduleTiles)
        map.on('style.load', () => {
          addStageLayers(map)
          updateStageLayers(map, stateRef.current)
          if (masterlist) {
            map.getSource(MASTERLIST)?.setData(masterlist)
          }
          highlightSelection(map, stateRef.current.selected)
          scheduleTiles()
          setStatus('ready')
        })
        const clickable = [DOTS, PROPOSALS, LGU, MASTERLIST, API_PATHS, ARROWS, ARROWS + '-heads', SEGMENTS]
        map.on('mouseenter', clickable, () => { map.getCanvas().style.cursor = 'pointer' })
        map.on('mouseleave', clickable, () => { map.getCanvas().style.cursor = '' })
        const proposalPopup = new lib.Popup({
          closeButton: false,
          closeOnClick: false,
          offset: 8,
          className: 'fmr-proposal-popup',
        })
        // MapLibre returns the topmost line first when both layers overlap.
        const proposalLayers = [PROPOSALS, LGU, API_PATHS]
        map.on('mousemove', [...proposalLayers, MASTERLIST], ({ features, lngLat }) => {
          const p = features[0].properties
          const content = document.createElement('div')
          const title = document.createElement('strong')
          title.textContent = features[0].layer.id === MASTERLIST || features[0].layer.id === API_PATHS ? 'GEOAGRI API record'
            : p.chain ? 'Chain-linked GEOAGRI proposal' : 'LGU FMR proposal'
          content.append(title)
          const meta = [
            p.length_km != null ? `${(+p.length_km).toFixed(2)} km` : null,
            p.tier ? `${p.tier} match` : null,
            p.historical ? 'Earlier match only' : p.stages,
            p.evaluated ? 'EVALUATED' : p.status,
          ].filter(Boolean).join(' · ')
          for (const text of [p.road, [p.muni, p.prov].filter(Boolean).join(', '), meta]) {
            if (!text) continue
            const line = document.createElement('div')
            line.textContent = text
            content.append(line)
          }
          proposalPopup.setLngLat(lngLat).setDOMContent(content).addTo(map)
        })
        map.on('mouseleave', [...proposalLayers, MASTERLIST], () => proposalPopup.remove())
        map.on('click', ({ point, lngLat }) => {
          if (!map.getLayer(DOTS)) return
          proposalPopup.remove()
          const hits = map.queryRenderedFeatures(point, { layers: clickable })
          if (!hits.length) {
            // Allow a little tolerance for thin lines and touch input.
            const { x, y } = point
            hits.push(...map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: clickable }))
          }
          // Prioritize endpoint dots and the linked road above its teal copy.
          const hit = hits.find(f => f.layer.id === DOTS) ?? hits[0]
          if (!hit) {
            selectRef.current(null)
            return
          }
          const p = hit.properties
          const marker = hit.layer.id === DOTS ? pointsRef.current[hit.id] : null
          selectRef.current(proposalLayers.includes(hit.layer.id) || hit.layer.id === MASTERLIST
            ? { proposal: p }
            : { id: p.chain, stage: p.stage, point: marker })

          // Keep the clicked location visible beside the drawer.
          const { clientWidth: w, clientHeight: h } = map.getContainer()
          const narrow = window.matchMedia('(max-width: 800px)').matches
          const right = narrow ? w : w - 540
          const bottom = narrow ? h * 0.5 : h
          if (point.x > right - 32 || point.y > bottom - 32) {
            map.easeTo({ center: lngLat, offset: [(right - w) / 2, (bottom - h) / 2 + 60], duration: 250 })
          }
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
      matchedTilesRef.current?.clear()
      lguTilesRef.current?.clear()
      mapRef.current = null
      map?.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Filter pass: update data + layer filters without rebuilding the map.
  useEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(DOTS)) updateStageLayers(map, stateRef.current)
  }, [points, segments, showSegments, arrows, visibleStages, showArrows, showProposals, showLguProposals, showMasterlist, masterlist])

  useEffect(() => {
    const map = mapRef.current
    if (map?.getLayer(DOTS)) highlightSelection(map, selected)
  }, [selected, visibleStages, showArrows, showSegments, showProposals, showLguProposals, showMasterlist])

  // Masterlist data arrives after the map exists — feed the live source.
  useEffect(() => {
    const map = mapRef.current
    if (map?.getSource(MASTERLIST)) map.getSource(MASTERLIST).setData(
      masterlist ?? { type: 'FeatureCollection', features: [] })
  }, [masterlist])

  const focus = selected?.focus
  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    const coords = focus.coordinates.filter(pair => pair.every(Number.isFinite))
    if (!coords.length) return
    const xs = coords.map(p => p[0]), ys = coords.map(p => p[1])
    const bounds = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]]
    const canvas = map.getContainer().getBoundingClientRect()
    const drawer = document.querySelector('.fmr-map-window .detail.open')?.getBoundingClientRect()
    const narrow = window.matchMedia('(max-width: 800px)').matches
    const width = !narrow && drawer ? drawer.left - canvas.left : canvas.width
    const height = narrow && drawer ? drawer.top - canvas.top : canvas.height
    const margin = Math.min(36, width / 6, height / 6)
    const panel = container.current.parentElement.querySelector('.fmr-map-controls')
    const top = Math.max(0, panel.getBoundingClientRect().bottom - canvas.top)
    // A narrow map cannot fit the expanded legend alongside the focused path.
    const legend = container.current.parentElement.querySelector('.fmr-legend')
    const legendWidth = legend.getBoundingClientRect().right - canvas.left
    if (width < 560) setLegendOpen(false)
    const padding = {
      left: margin + (width >= 560 && !legend.querySelector('[hidden]') ? legendWidth : 0),
      right: canvas.width - width + margin,
      top: Math.min(height / 2, top + margin),
      bottom: canvas.height - height + Math.min(height / 3, narrow ? 90 : 118),
    }
    map.fitBounds(bounds, { padding, maxZoom: 16, duration: 450, linear: true })
  }, [focus])

  useEffect(() => {
    if (showProposals) matchedTilesRef.current?.schedule()
    else matchedTilesRef.current?.clear()
  }, [showProposals])

  useEffect(() => {
    if (showLguProposals) lguTilesRef.current?.schedule()
    else lguTilesRef.current?.clear()
  }, [showLguProposals])

  useEffect(() => {
    // The path tiles are part of the masterlist layer: one toggle drives both
    // the z5–z9 dots and the z10+ full alignments.
    if (showMasterlist) apiPathsRef.current?.schedule()
    else apiPathsRef.current?.clear()
  }, [showMasterlist])

  function switchBasemap(next) {
    if (next === basemapRef.current) return
    basemapRef.current = next
    setBasemap(next)
    if (mapRef.current) {
      setStatus('loading')
      mapRef.current.setStyle(BASEMAPS[next].style, { diff: false })
    }
  }

  const zoomNum = Number.parseFloat(zoomLabel.slice(1))
  const zoomHint = [
    showProposals && zoomNum < TILE_MIN_Z && `Linked ≥ z${TILE_MIN_Z}`,
    showLguProposals && zoomNum < LGU_TILE_MIN_Z && `LGU ≥ z${LGU_TILE_MIN_Z}`,
    showMasterlist && zoomNum < MASTERLIST_MIN_Z && `API ≥ z${MASTERLIST_MIN_Z}`,
  ].filter(Boolean).join(' · ')
  return <>
    <div className="nia-map-basemaps" role="group" aria-label="Basemap">
      {Object.entries(BASEMAPS).map(([key, { label }]) =>
        <button key={key} className="chip" type="button" aria-pressed={basemap === key}
          onClick={() => switchBasemap(key)}>{label}</button>)}
    </div>
    <div className="nia-map-canvas" ref={container} aria-label="Map of project coordinates by stage" />
    <section className="fmr-legend" aria-label="Map legend">
      <button type="button" aria-expanded={legendOpen} aria-controls="fmr-legend-key"
        onClick={() => setLegendOpen(open => !open)}>
        Map legend <span aria-hidden="true">{legendOpen ? '−' : '+'}</span>
      </button>
      <div id="fmr-legend-key" hidden={!legendOpen}>
        <h3>Budget stages</h3>
        <div className="fmr-legend-stages">
          {STAGE_ORDER.map(stage => <div key={stage}>
            <i style={{ background: STAGE_COLORS[stage] }} />
            {STAGE_LABELS[stage]}{!visibleStages.includes(stage) && <small>off</small>}
          </div>)}
        </div>
        <div className="fmr-legend-row"><i className="line" />Start to end{!showSegments && <small>off</small>}</div>
        <div className="fmr-legend-row"><i className="line revision" />Revision ≥ {REVISION_MIN_METERS} m{!showArrows && <small>off</small>}</div>
        <h3>Proposal roads</h3>
        {[
          [GEOAGRI_COLOR, 'Strong match', TILE_MIN_Z, showProposals],
          [GEOAGRI_COLOR_WEAK, 'Possible match', TILE_MIN_Z, showProposals],
          [LGU_PROPOSAL_COLOR, 'All LGU proposals', LGU_TILE_MIN_Z, showLguProposals],
        ].map(([color, label, min, enabled]) => <div key={label} className="fmr-legend-row">
          <i className="line" style={{ color }} />{label}<small>{enabled ? `z${min}+` : 'off'}</small>
        </div>)}
        <div className="fmr-legend-row"><i className="line" style={{ color: SELECTED_ROAD }} />Selected proposal</div>
        <h3>API masterlist</h3>
        <div className="fmr-legend-row">
          <i className="dot" style={{ background: MASTERLIST_COLOR, borderColor: '#fff7ed' }} />Evaluated
          {!showMasterlist && <small>off</small>}
        </div>
        <div className="fmr-legend-row">
          <i className="dot" style={{ background: MASTERLIST_COLOR_WEAK, borderColor: '#fff7ed' }} />For evaluation
          {!showMasterlist && <small>off</small>}
        </div>
        <div className="fmr-legend-row">
          <i className="line" style={{ color: MASTERLIST_COLOR }} />Full alignments
          <small>{showMasterlist ? `z${API_PATH_MIN_Z}+` : 'off'}</small>
        </div>
        <h3>Endpoints</h3>
        <div className="fmr-legend-row"><i className="sizes" />Stable · earlier · latest</div>
        <div className="fmr-legend-row"><i className="ring" />Selected project</div>
        <div className="fmr-legend-row"><i className="ring" style={{ color: WARNING_RING }} />Outside PH bounds</div>
      </div>
    </section>
    <p className="fmr-map-zoom" data-below-min={!!zoomHint || undefined}>
      {zoomLabel}{zoomHint && ` · ${zoomHint}`}
    </p>
    {status === 'loading' && <p className="nia-map-status" role="status">Loading map…</p>}
    {status === 'error' && <p className="nia-map-status" role="status">The basemap could not load.</p>}
  </>
}

function addStageLayers(map) {
  for (const id of HIGHLIGHTS) {
    if (map.getLayer(id + '-selected')) map.removeLayer(id + '-selected')
  }
  // Idempotent: a style reload re-registers the same ids.
  for (const id of [ARROWS + '-heads', ARROWS, DOTS, SEGMENTS, PROPOSALS, LGU, MASTERLIST, API_PATHS]) {
    if (map.getLayer(id)) map.removeLayer(id)
  }
  for (const id of [SEGMENTS, DOTS, ARROWS, PROPOSALS, LGU, MASTERLIST, API_PATHS]) {
    if (map.getSource(id)) map.removeSource(id)
  }

  const stageColor = ['match', ['get', 'stage'], ...Object.entries(STAGE_COLORS).flat(), '#888']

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
      'circle-radius': markerRadius(),
      'circle-color': stageColor,
      'circle-opacity': ['case', ['==', ['get', 'moved'], 0], 0.5, 1],
      'circle-stroke-color': ['case', ['get', 'outsideBounds'], WARNING_RING, '#fff'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'],
        6, ['case', ['get', 'outsideBounds'], 1.5, ['==', ['get', 'moved'], 2], 0.8, 0.35],
        12, ['case', ['get', 'outsideBounds'], 3, ['==', ['get', 'moved'], 2], 1.6, 0.5]],
    },
  })

  map.addSource(ARROWS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: ARROWS, type: 'line', source: ARROWS,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': stageColor,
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

  // Full LGU proposal alignments (raw shapefile tiles) under matched paths.
  map.addSource(LGU, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: LGU, type: 'line', source: LGU,
    minzoom: LGU_TILE_MIN_Z,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': LGU_PROPOSAL_COLOR,
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 14, 3.2],
      'line-opacity': 0.8,
    },
  })

  // GEOAGRI API masterlist records (static masterlist.json): center point or
  // first→last chord per record. Drawn under every alignment layer.
  map.addSource(MASTERLIST, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: MASTERLIST, type: 'circle', source: MASTERLIST,
    minzoom: MASTERLIST_MIN_Z,
    // Dots hand over to real path tiles at API_PATH_MIN_Z.
    maxzoom: API_PATH_MIN_Z,
    paint: {
      'circle-color': ['case', ['get', 'evaluated'], MASTERLIST_COLOR, MASTERLIST_COLOR_WEAK],
      'circle-radius': ['interpolate', ['linear'], ['zoom'],
        5, 1.2, 9, 2.2, 14, 4],
      'circle-opacity': 0.75,
      'circle-stroke-width': 0.5,
      'circle-stroke-color': '#fff7ed',
    },
  })

  // Full API road alignments (build_api_path_tiles.py): dense GPS traces at
  // z10/z11, amber like the masterlist dots so the layer reads as one.
  map.addSource(API_PATHS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: API_PATHS, type: 'line', source: API_PATHS,
    minzoom: API_PATH_MIN_Z,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': ['case', ['get', 'evaluated'], API_PATH_COLOR, MASTERLIST_COLOR_WEAK],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 14, 3.2],
      'line-opacity': 0.85,
    },
  })

  map.addSource(PROPOSALS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
  map.addLayer({
    id: PROPOSALS, type: 'line', source: PROPOSALS,
    minzoom: TILE_MIN_Z,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['case', ['==', ['get', 'tier'], 'strong'], GEOAGRI_COLOR, GEOAGRI_COLOR_WEAK],
      'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.6, 14, 3.5],
      'line-opacity': 0.95,
    },
  })
  // Selection layers share the live sources, including later viewport tile loads.
  for (const id of HIGHLIGHTS) {
    const dot = id === DOTS || id === MASTERLIST
    map.addLayer({
      id: id + '-selected', source: id, type: dot ? 'circle' : 'line',
      minzoom: id === LGU ? LGU_TILE_MIN_Z
        : id === PROPOSALS ? TILE_MIN_Z
        : id === MASTERLIST ? MASTERLIST_MIN_Z
        : id === API_PATHS ? API_PATH_MIN_Z : 0,
      filter: false,
      paint: dot ? {
        'circle-color': id === MASTERLIST ? MASTERLIST_COLOR : stageColor,
        'circle-radius': id === MASTERLIST
          ? ['interpolate', ['linear'], ['zoom'], 5, 3, 9, 5, 14, 7]
          : markerRadius(true),
        'circle-stroke-color': ['case', ['get', 'outsideBounds'], WARNING_RING, '#fff'],
        'circle-stroke-width': 3,
      } : {
        'line-color': id === LGU || id === PROPOSALS || id === API_PATHS ? SELECTED_ROAD : stageColor,
        'line-width': id === ARROWS ? 5 : 7,
        ...(id === ARROWS && { 'line-dasharray': [2, 1.5] }),
      },
    })
  }
}

const HIGHLIGHTS = [LGU, PROPOSALS, API_PATHS, MASTERLIST, SEGMENTS, ARROWS, DOTS]

function highlightSelection(map, selected) {
  for (const id of HIGHLIGHTS) {
    const layer = id + '-selected'
    const visible = selected && map.getLayoutProperty(id, 'visibility') !== 'none'
    const focus = selected?.focus
    const pid = selected?.pid
    const match = id === LGU || id === MASTERLIST || id === API_PATHS
      ? ['in', ['get', 'id'], ['literal', pid ? [pid] : selected?.pids ?? []]]
      : ['==', ['get', 'chain'], selected?.id ?? '']
    const filters = ['all', map.getFilter(id) ?? true, match]
    if (id === PROPOSALS && pid) filters.push(['==', ['get', 'pid'], pid])
    if (focus?.stage) {
      filters.push(id === SEGMENTS || id === DOTS ? ['==', ['get', 'stage'], focus.stage] : false)
    } else if (focus?.arrow) {
      const { fromStage, toStage, role } = focus.arrow
      filters.push(['==', ['get', 'role'], role])
      if (id === DOTS) filters.push(['in', ['get', 'stage'], ['literal', [fromStage, toStage]]])
      else if (id === ARROWS) filters.push(['==', ['get', 'fromStage'], fromStage], ['==', ['get', 'toStage'], toStage])
      else filters.push(false)
    } else if (focus?.pid && id !== LGU && id !== MASTERLIST && id !== API_PATHS && id !== PROPOSALS) {
      filters.push(false)
    }
    map.setFilter(layer, visible ? filters : false)
  }
}

function updateStageLayers(map, { points, segments, showSegments, arrows, visibleStages, showArrows, showProposals, showLguProposals, showMasterlist }) {
  if (!map.getLayer(DOTS)) return
  const dots = map.getSource(DOTS)
  if (dots) dots.setData({
    type: 'FeatureCollection',
    features: points.map((point, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
      properties: {
        chain: point.projectId,
        stage: point.stage,
        role: point.role,
        outsideBounds: !!point.outsideBounds,
        moved: point.moved ?? 0,
        label: `${STAGE_LABELS[point.stage] ?? point.stage} · ${formatMapPoint(point)}`,
      },
    })),
  })

  map.setLayoutProperty(PROPOSALS, 'visibility', showProposals ? 'visible' : 'none')
  if (map.getLayer(LGU)) {
    map.setLayoutProperty(LGU, 'visibility', showLguProposals ? 'visible' : 'none')
  }
  if (map.getLayer(MASTERLIST)) {
    map.setLayoutProperty(MASTERLIST, 'visibility', showMasterlist ? 'visible' : 'none')
  }
  if (map.getLayer(API_PATHS)) {
    map.setLayoutProperty(API_PATHS, 'visibility', showMasterlist ? 'visible' : 'none')
  }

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
        chain: arrow.projectId,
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
