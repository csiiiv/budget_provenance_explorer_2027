import React, { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import { NiaMapCanvas, GoogleMapsLink, formatMapPoint } from './NiaCoordinateMap.jsx'
import './styles.css'

// Senate-kept DPWH multi-purpose buildings placed against OpenStreetMap
// residential outlines in the Philippines. The bundle is written by
// analysis/builders/dpwh_mpb_subdivisions.py.

const numFmt = new Intl.NumberFormat('en-PH')
const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const compactPeso = (v) => v >= 1e9 ? `₱${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `₱${(v / 1e6).toFixed(2)}M` : pesoFmt.format(v)
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '—')

const KIND_LABEL = {
  place_ph_subdivision: 'place:PH=subdivision',
  place_neighbourhood: 'place=neighbourhood / suburb',
  residential_named_keyword: 'Residential, subdivision-style name',
  residential_named: 'Residential, other name',
}
const KIND_ORDER = Object.keys(KIND_LABEL)
// Default tier: explicit subdivision tags, gated residential, and named
// residential areas with a subdivision-style name. Excludes place=neighbourhood
// and plain named residential areas, which include condos and mixed-use sites.
const STRICT_KINDS = new Set(['place_ph_subdivision', 'place_subdivision', 'residential_gated', 'residential_named_keyword'])
const GATED_LABEL = {
  explicitly_mapped: 'Explicitly mapped gated',
  high_confidence_gated: 'High-confidence gated',
  potentially_gated: 'Potentially gated',
  unknown: 'Unknown',
}
const GATED_ORDER = Object.keys(GATED_LABEL)
const formatGatedEvidence = (s) => {
  if (!s) return ''
  const parts = []
  if (s.gates) parts.push(`${s.gates} gate${s.gates === 1 ? '' : 's'}`)
  if (s.restricted_roads) parts.push(`${s.restricted_roads} restricted road${s.restricted_roads === 1 ? '' : 's'}`)
  if (s.perimeter_barriers) parts.push(`${s.perimeter_barriers} wall/fence`)
  return parts.join(', ')
}

function csvCell(v) {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function topValue(items, key) {
  const counts = new Map()
  for (const it of items) {
    const v = it[key]
    if (v) counts.set(v, (counts.get(v) || 0) + 1)
  }
  let best = '', n = 0
  for (const [v, c] of counts) if (c > n) { best = v; n = c }
  return best
}

function toMapPoints(mpbs) {
  return mpbs
    .filter((m) => m.lat != null && m.lng != null)
    .map((m) => ({ latitude: m.lat, longitude: m.lng, mpb: m }))
}

function MpbMapModal({ target, onClose }) {
  const dialog = useRef(null)
  const [selected, setSelected] = useState(null)
  const points = target.points
  const useDotLayer = points.length > 40

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => {
    setSelected(null)
  }, [target])

  return (
    <dialog ref={dialog} className="nia-coordinate-dialog" aria-labelledby="mpb-map-title" onClose={onClose}>
      <div className="nia-map-heading">
        <div>
          <h2 id="mpb-map-title">{target.title}</h2>
          <p>
            {target.subtitle}
            {target.osmUrl && (
              <>
                {' · '}
                <a href={target.osmUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7cb3ff' }}>
                  OSM outline ↗
                </a>
              </>
            )}
          </p>
        </div>
        <form method="dialog"><button type="submit" autoFocus>Close</button></form>
      </div>
      <NiaMapCanvas points={points} onSelectProject={useDotLayer ? setSelected : undefined} />
      {useDotLayer ? (
        <div className="nia-map-points" style={{ paddingLeft: 0 }}>
          {selected ? (
            <div>
              <strong>
                <DpwhChainReference chainId={selected.mpb.chain_id || selected.mpb.id}>
                  {selected.mpb.id}
                </DpwhChainReference>
              </strong>
              {' · '}
              <span>{selected.mpb.title}</span>
              <div className="sflow">
                {formatMapPoint(selected)} · <GoogleMapsLink point={selected} /> · {selected.mpb.office} · {selected.mpb.region}
                {' · '}House {pesoFmt.format(selected.mpb.house_php)} · Senate {pesoFmt.format(selected.mpb.senate_php)}
              </div>
            </div>
          ) : (
            <div className="sflow">
              Showing {numFmt.format(points.length)} placed MPBs. Click any dot on the map to inspect its record.
            </div>
          )}
        </div>
      ) : (
        <ol className="nia-map-points" aria-label="Printed MPB coordinates in latitude, longitude order">
          {points.map((point, index) => (
            <li key={point.mpb.id || index}>
              <strong>
                <DpwhChainReference chainId={point.mpb.chain_id || point.mpb.id}>
                  {point.mpb.id}
                </DpwhChainReference>
              </strong>
              <span>{formatMapPoint(point)}</span>{' '}
              <GoogleMapsLink point={point} />
              <small>
                {point.mpb.title} · Senate {pesoFmt.format(point.mpb.senate_php)}
              </small>
            </li>
          ))}
        </ol>
      )}
    </dialog>
  )
}

function Dashboard({ bundle }) {
  const initParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const [view, setView] = useState(() => (initParams.get('view') === 'mpbs' ? 'mpbs' : 'outlines'))
  const [stage, setStage] = useState(() => (['senate', 'house', 'cut'].includes(initParams.get('stage')) ? initParams.get('stage') : 'senate'))
  const [region, setRegion] = useState(() => initParams.get('region') || '')
  const [kind, setKind] = useState(() => {
    const k = initParams.get('kind')
    return k === 'all' || KIND_LABEL[k] ? k : 'strict'
  })
  const [gated, setGated] = useState(() => {
    const g = initParams.get('gated')
    return g === 'any_gated' || GATED_LABEL[g] ? g : 'all'
  })
  const [placement, setPlacement] = useState(() => (['inside', 'outside', 'all'].includes(initParams.get('place')) ? initParams.get('place') : 'inside'))
  const [sort, setSort] = useState(() => initParams.get('sort') || 'count')
  const [q, debouncedQ, setQ] = useDebouncedSearchParam('q', 220)
  const [openKey, setOpenKey] = useState(null)
  const [mapTarget, setMapTarget] = useState(null)

  useEffect(() => {
    const u = new URL(window.location.href)
    const set = (k, v, dflt) => (v && v !== dflt ? u.searchParams.set(k, v) : u.searchParams.delete(k))
    set('view', view, 'outlines')
    set('stage', stage, 'senate')
    set('region', region, '')
    set('kind', kind, 'strict')
    set('gated', gated, 'all')
    set('place', placement, 'inside')
    set('sort', sort, 'count')
    const next = `${u.pathname}${u.search}${u.hash}`
    const curr = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== curr) window.history.replaceState(window.history.state, '', next)
  }, [view, stage, region, kind, gated, placement, sort])

  const mpbById = useMemo(() => new Map(bundle.mpbs.map((m) => [m.id, m])), [bundle])
  const subdivisions = bundle.subdivisions || {}
  const needle = debouncedQ.trim().toLowerCase()

  const matchStage = (m) => (stage === 'house' ? true : stage === 'cut' ? m.status === 'cut' : m.status !== 'cut')
  const amt = (m) => (stage === 'senate' ? m.senate_php : m.house_php)

  // Stage + region scope drives every KPI and count on the page.
  const regionMpbs = useMemo(() => bundle.mpbs.filter((m) => !region || m.region === region), [bundle, region])
  const stageCounts = useMemo(() => {
    let senate = 0, cut = 0
    for (const m of regionMpbs) {
      if (m.status === 'cut') cut++
      else senate++
    }
    return { senate, house: regionMpbs.length, cut }
  }, [regionMpbs])
  const scopedMpbs = useMemo(() => regionMpbs.filter(matchStage), [regionMpbs, stage])
  // Tier filter: an MPB counts as inside only through outlines in the selected tier + gated status.
  const matchKind = (k) => (kind === 'all' ? true : kind === 'strict' ? STRICT_KINDS.has(k) : k === kind)
  const matchGated = (s) => {
    const t = s?.gated_tier || 'unknown'
    if (gated === 'all') return true
    if (gated === 'any_gated') return t !== 'unknown'
    return t === gated
  }
  const insideMatches = (m) => m.inside.filter((id) => {
    const s = subdivisions[id]
    return s && matchKind(s.kind) && matchGated(s)
  })
  const placedScoped = useMemo(() => scopedMpbs.filter((m) => m.lat != null), [scopedMpbs])
  const insideScoped = useMemo(() => placedScoped.filter((m) => insideMatches(m).length > 0), [placedScoped, kind, gated])
  const outlinesScoped = useMemo(() => {
    const ids = new Set()
    for (const m of insideScoped) for (const id of insideMatches(m)) ids.add(id)
    return ids.size
  }, [insideScoped, kind, gated])
  const within100Scoped = useMemo(
    () => placedScoped.filter((m) => !insideMatches(m).length && m.nearest_m != null && m.nearest_m <= 100
      && matchKind(m.nearest_kind)).length,
    [placedScoped, kind],
  )

  // Outline view: one row per candidate outline that holds at least one MPB in scope.
  const outlineRows = useMemo(() => {
    const rows = []
    for (const [osmId, s] of Object.entries(subdivisions)) {
      if (!matchKind(s.kind) || !matchGated(s)) continue
      const members = s.mpb_ids.map((id) => mpbById.get(id)).filter((m) => m && (!region || m.region === region) && matchStage(m))
      if (!members.length) continue
      const senatePhp = members.reduce((a, m) => a + m.senate_php, 0)
      const housePhp = members.reduce((a, m) => a + m.house_php, 0)
      const php = stage === 'senate' ? senatePhp : housePhp
      const hay = [s.name, KIND_LABEL[s.kind], topValue(members, 'municipality'),
        ...members.map((m) => `${m.id} ${m.title} ${m.office}`)].join(' ').toLowerCase()
      if (needle && !hay.includes(needle)) continue
      rows.push({
        key: osmId,
        name: s.name,
        kind: s.kind,
        tagEvidence: s.tag_evidence,
        osmUrl: s.osm_url,
        municipality: topValue(members, 'municipality'),
        region: topValue(members, 'region'),
        gatedTier: s.gated_tier || 'unknown',
        gatedEvidence: formatGatedEvidence(s),
        count: members.length,
        php,
        housePhp,
        senatePhp,
        members,
      })
    }
    return rows.sort((a, b) => (sort === 'amount' ? (b.php - a.php) || (b.count - a.count) : (b.count - a.count) || (b.php - a.php)))
  }, [subdivisions, mpbById, kind, gated, region, stage, needle, sort])

  // MPB view: one row per placed MPB in scope, filtered by placement and outline kind.
  const mpbRows = useMemo(() => {
    const rows = placedScoped.filter((m) => {
      const matched = insideMatches(m).length > 0
      if (placement === 'inside' && !matched) return false
      if (placement === 'outside' && matched) return false
      if (needle) {
        const names = m.inside.map((id) => subdivisions[id]?.name || '').join(' ')
        const hay = `${m.id} ${m.title} ${m.office} ${m.municipality} ${names} ${m.nearest_name}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
    return rows.sort((a, b) => (sort === 'amount' ? amt(b) - amt(a) : (a.nearest_m ?? 0) - (b.nearest_m ?? 0)))
  }, [placedScoped, placement, kind, gated, stage, needle, sort, subdivisions])

  const shownPhp = view === 'outlines'
    ? outlineRows.reduce((a, r) => a + r.php, 0)
    : mpbRows.reduce((a, m) => a + amt(m), 0)
  const shownCount = view === 'outlines' ? outlineRows.length : mpbRows.length

  const shownMapPoints = useMemo(() => {
    if (view === 'mpbs') return toMapPoints(mpbRows)
    const seen = new Set()
    const unique = []
    for (const r of outlineRows) {
      for (const m of r.members) {
        if (!seen.has(m.id)) {
          seen.add(m.id)
          unique.push(m)
        }
      }
    }
    return toMapPoints(unique)
  }, [view, outlineRows, mpbRows])

  const openFilteredMap = () => {
    if (!shownMapPoints.length) return
    setMapTarget({
      title: view === 'outlines' ? 'MPBs inside filtered outlines' : 'Filtered MPB records',
      subtitle: `${numFmt.format(shownMapPoints.length)} placed MPBs · ${region || 'All regions'} · ${stage === 'senate' ? 'Senate surviving' : stage === 'cut' ? 'Cut in Senate' : 'All House records'}`,
      points: shownMapPoints,
    })
  }

  const openOutlineMap = (r) => {
    const pts = toMapPoints(r.members)
    if (!pts.length) return
    setMapTarget({
      title: r.name,
      subtitle: `${KIND_LABEL[r.kind] || r.kind} · ${numFmt.format(pts.length)} MPB${pts.length === 1 ? '' : 's'} · ${r.municipality || 'municipality unknown'} · ${r.region}`,
      osmUrl: r.osmUrl,
      points: pts,
    })
  }

  const openMpbMap = (m) => {
    const pts = toMapPoints([m])
    if (!pts.length) return
    setMapTarget({
      title: m.id,
      subtitle: `${m.title} · ${m.office} · ${m.region}`,
      points: pts,
    })
  }

  const exportCsv = () => {
    const header = ['outline_osm_id', 'outline_name', 'outline_kind', 'outline_tag_evidence', 'outline_url',
      'mpb_id', 'chain_id', 'region', 'office', 'municipality', 'mpb_title', 'senate_php', 'house_php', 'senate_status',
      'lat', 'lng', 'coord_source', 'inside_outline_names', 'nearest_outline_name', 'nearest_outline_kind', 'nearest_m', 'a4_page', 'senate_link']
    const lines = [header.join(',')]
    const mpbLine = (m, outline) => [
      outline?.key ?? '', outline?.name ?? '', outline?.kind ?? '', outline?.tagEvidence ?? '', outline?.osmUrl ?? '',
      m.id, m.chain_id, m.region, m.office, m.municipality, m.title, m.senate_php, m.house_php, m.status,
      m.lat ?? '', m.lng ?? '', m.coord_source,
      m.inside.map((id) => subdivisions[id]?.name || id).join('; '),
      m.nearest_name, m.nearest_kind, m.nearest_m ?? '', m.a4_page ?? '', m.senate_link,
    ].map(csvCell).join(',')
    if (view === 'outlines') {
      for (const r of outlineRows) for (const m of r.members) lines.push(mpbLine(m, r))
    } else {
      for (const m of mpbRows) lines.push(mpbLine(m, null))
    }
    const blob = new Blob(['\ufeff', lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `dpwh-2027-mpb-subdivisions-${stage}-${view}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const regions = [...new Set(bundle.mpbs.map((m) => m.region))].sort((a, b) => a.localeCompare(b))
  const generated = bundle.osm_source?.replication_timestamp?.slice(0, 10) || 'unknown date'

  return (
    <main style={{ maxWidth: 1320, margin: '0 auto', padding: '16px 20px 48px' }}>
      <section className="panel" style={{ marginBottom: 14 }}>
        <h2>What this page checks</h2>
        <div className="callout">
          <div className="kind">Method and limits</div>
          Each Senate-kept MPB whose title prints a Philippine coordinate pair is tested against OpenStreetMap
          residential outlines (OSM extract replication date {generated}). Outlines come from explicit
          <code> place:PH=subdivision</code>, <code>place=subdivision</code>, gated <code>landuse=residential</code>, or
          subdivision-style names. Default counts use these strict tags only; the outline-type filter widens them to{' '}
          <code>place=neighbourhood</code> and other named residential areas, which include condos and mixed-use sites.
          “Inside” means the printed point falls within an outline. It does not establish private ownership, gating,
          or title status. OSM coverage of subdivisions is partial, so an MPB outside every outline is not evidence that
          it sits on public land. The DHSUD License to Sell and HOA registries are not yet used.
          MPBs without a printed coordinate ({numFmt.format(scopedMpbs.length - placedScoped.length)} of {numFmt.format(scopedMpbs.length)} in current scope) are not geocoded.
        </div>
      </section>

      <div className="kpirow">
        <div className="kpi">
          <div className="lab">{stage === 'senate' ? 'Senate-surviving MPB lines' : stage === 'cut' ? 'Senate-cut MPB lines' : 'All House MPB lines (incl. cut)'}</div>
          <div className="val">{numFmt.format(scopedMpbs.length)}</div>
          <div className="note">
            {stage === 'senate'
              ? `${compactPeso(scopedMpbs.reduce((a, m) => a + m.senate_php, 0))} Senate CR total`
              : stage === 'cut'
                ? `${compactPeso(scopedMpbs.reduce((a, m) => a + m.house_php, 0))} House total cut to ₱0`
                : `${compactPeso(scopedMpbs.reduce((a, m) => a + m.house_php, 0))} House · ${compactPeso(scopedMpbs.reduce((a, m) => a + m.senate_php, 0))} Senate`}
          </div>
        </div>
        <div className="kpi">
          <div className="lab">Placed by printed coordinates</div>
          <div className="val" style={{ color: 'var(--house)' }}>{numFmt.format(placedScoped.length)}</div>
          <div className="note">{pct(placedScoped.length, scopedMpbs.length)} of lines in scope</div>
        </div>
        <div className="kpi">
          <div className="lab">Inside an OSM residential outline</div>
          <div className="val" style={{ color: 'var(--senate)' }}>{numFmt.format(insideScoped.length)}</div>
          <div className="note">
            {compactPeso(insideScoped.reduce((a, m) => a + amt(m), 0))} {stage === 'senate' ? 'Senate' : 'House'} · {pct(insideScoped.length, placedScoped.length)} of placed
          </div>
        </div>
        <div className="kpi">
          <div className="lab">Outlines holding ≥1 MPB</div>
          <div className="val">{numFmt.format(outlinesScoped)}</div>
          <div className="note">{numFmt.format(within100Scoped)} placed MPBs sit within 100 m outside an outline</div>
        </div>
      </div>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="chips" style={{ marginBottom: 12, justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div className="chips" role="group" aria-label="View">
            <button type="button" className="chip" aria-pressed={view === 'outlines'} onClick={() => { setView('outlines'); setOpenKey(null) }}>
              By subdivision outline ({numFmt.format(outlinesScoped)})
            </button>
            <button type="button" className="chip" aria-pressed={view === 'mpbs'} onClick={() => { setView('mpbs'); setOpenKey(null) }}>
              MPB records ({numFmt.format(placedScoped.length)} placed)
            </button>
          </div>
          <div className="chips" role="group" aria-label="Budget stage">
            <button type="button" className="chip" aria-pressed={stage === 'senate'} onClick={() => { setStage('senate'); setOpenKey(null) }}>
              Senate surviving ({numFmt.format(stageCounts.senate)})
            </button>
            <button type="button" className="chip" aria-pressed={stage === 'house'} onClick={() => { setStage('house'); setOpenKey(null) }}>
              All House records ({numFmt.format(stageCounts.house)})
            </button>
            <button type="button" className="chip" aria-pressed={stage === 'cut'} onClick={() => { setStage('cut'); setOpenKey(null) }}>
              Cut in Senate ({numFmt.format(stageCounts.cut)})
            </button>
          </div>
        </div>

        <div className="filters">
          <input
            type="search"
            aria-label="Search outlines or MPBs"
            placeholder="Search outline name, MPB title, ID, municipality, office…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">All regions</option>
            {regions.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select aria-label="Outline type" value={kind} onChange={(e) => setKind(e.target.value)} style={{ maxWidth: 300 }}>
            <option value="strict">Strict subdivision tags (default)</option>
            <option value="all">All candidate tiers</option>
            {KIND_ORDER.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
          <select aria-label="Gated status" value={gated} onChange={(e) => setGated(e.target.value)}>
            <option value="all">All gated statuses</option>
            <option value="any_gated">Any gating signal</option>
            {GATED_ORDER.map((g) => <option key={g} value={g}>{GATED_LABEL[g]}</option>)}
          </select>
          {view === 'mpbs' && (
            <select aria-label="Placement" value={placement} onChange={(e) => setPlacement(e.target.value)}>
              <option value="inside">Inside an outline</option>
              <option value="outside">Outside every outline</option>
              <option value="all">All placed MPBs</option>
            </select>
          )}
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="count">{view === 'outlines' ? 'Most MPBs first' : 'Nearest outline first'}</option>
            <option value="amount">Largest {stage === 'senate' ? 'Senate' : 'House'} ₱ first</option>
          </select>
          <button type="button" className="chip" onClick={openFilteredMap} disabled={!shownMapPoints.length}>
            View on map ({numFmt.format(shownMapPoints.length)})
          </button>
          <button type="button" className="chip" onClick={exportCsv} disabled={!shownCount}>Export CSV</button>
        </div>
        <div className="sflow" style={{ marginBottom: 8 }}>
          Showing {numFmt.format(shownCount)} {view === 'outlines' ? 'outlines' : 'MPB records'} · {compactPeso(shownPhp)} {stage === 'senate' ? 'Senate CR' : 'House bill'}.
          The outline-type filter sets which OSM tiers count as a subdivision; the default is the strict tags only.
        </div>

        <div className="tablewrap" style={{ maxHeight: '64vh' }}>
          {view === 'outlines' ? (
            <table>
              <thead>
                <tr>
                  <th scope="col">OSM residential outline</th>
                  <th scope="col" style={{ textAlign: 'right' }}>MPBs inside</th>
                  <th scope="col" style={{ textAlign: 'right' }}>House ₱</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Senate ₱</th>
                </tr>
              </thead>
              <tbody>
                {outlineRows.map((r) => {
                  const isOpen = openKey === r.key
                  return (
                    <Fragment key={r.key}>
                      <tr onClick={() => setOpenKey(isOpen ? null : r.key)} style={{ cursor: 'pointer', background: isOpen ? 'rgba(110,168,254,0.08)' : undefined }}>
                        <td>
                          <strong>{isOpen ? '▾ ' : '▸ '}{r.name}</strong>
                          {' '}
                          <button
                            type="button"
                            className="chip"
                            style={{ padding: '1px 7px', fontSize: 11.5, marginLeft: 4 }}
                            onClick={(e) => { e.stopPropagation(); openOutlineMap(r) }}
                          >
                            View on map
                          </button>
                          <div className="sflow">
                            {KIND_LABEL[r.kind]} · {r.municipality || 'municipality unknown'} · {r.region}
                            {r.gatedTier !== 'unknown' && ` · ${GATED_LABEL[r.gatedTier]}${r.gatedEvidence ? ` (${r.gatedEvidence})` : ''}`}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{numFmt.format(r.count)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(r.housePhp)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><strong>{pesoFmt.format(r.senatePhp)}</strong></td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={4} style={{ padding: '10px 16px', background: 'var(--panel2)' }}>
                            <div className="sflow" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <button type="button" className="chip" onClick={() => openOutlineMap(r)}>
                                View on map ({numFmt.format(r.count)})
                              </button>
                              <a href={r.osmUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#7cb3ff' }}>OSM outline ↗</a>
                              <span>· {r.tagEvidence}</span>
                            </div>
                            <table style={{ width: '100%', fontSize: 12.5 }}>
                              <thead>
                                <tr>
                                  <th scope="col">MPB ID</th>
                                  <th scope="col">Title</th>
                                  <th scope="col">Senate status</th>
                                  <th scope="col" style={{ textAlign: 'right' }}>House ₱</th>
                                  <th scope="col" style={{ textAlign: 'right' }}>Senate ₱</th>
                                </tr>
                              </thead>
                              <tbody>
                                {r.members.map((m) => (
                                  <tr key={m.id}>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                      <div><DpwhChainReference chainId={m.chain_id || m.id}>{m.id}</DpwhChainReference></div>
                                      <div className="sflow" style={{ display: 'flex', gap: 8, marginTop: 2, alignItems: 'center' }}>
                                        {m.lat != null && (
                                          <button
                                            type="button"
                                            className="chip"
                                            style={{ padding: '1px 6px', fontSize: 11 }}
                                            onClick={() => openMpbMap(m)}
                                          >
                                            Map
                                          </button>
                                        )}
                                        {m.senate_link && <a href={m.senate_link} target="_blank" rel="noopener noreferrer" style={{ color: '#7cb3ff' }}>BetterGov ↗</a>}
                                      </div>
                                    </td>
                                    <td>
                                      <div>{m.title}</div>
                                      <div className="sflow">{m.office} · {m.region}{m.municipality ? ` · ${m.municipality}` : ''} · {m.lat?.toFixed(5)}, {m.lng?.toFixed(5)}</div>
                                    </td>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                      {m.status}{m.a4_page ? ` · A-4 p.${m.a4_page}` : ''}
                                    </td>
                                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(m.house_php)}</td>
                                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(m.senate_php)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                {!outlineRows.length && (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24 }}>No outlines match these filters.</td></tr>
                )}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col">MPB</th>
                  <th scope="col">Placement</th>
                  <th scope="col" style={{ textAlign: 'right' }}>House ₱</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Senate ₱</th>
                </tr>
              </thead>
              <tbody>
                {mpbRows.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <DpwhChainReference chainId={m.chain_id || m.id}>{m.id}</DpwhChainReference>
                        <span className="sflow">({m.status})</span>
                        {m.lat != null && (
                          <button
                            type="button"
                            className="chip"
                            style={{ padding: '1px 7px', fontSize: 11.5 }}
                            onClick={() => openMpbMap(m)}
                          >
                            View on map
                          </button>
                        )}
                      </div>
                      <div>{m.title}</div>
                      <div className="sflow">{m.office} · {m.region}{m.municipality ? ` · ${m.municipality}` : ''}{m.lat != null ? ` · ${m.lat.toFixed(5)}, ${m.lng.toFixed(5)}` : ''}</div>
                    </td>
                    <td>
                      {insideMatches(m).length
                        ? insideMatches(m).map((id) => {
                          const s = subdivisions[id]
                          return <div key={id}><strong>Inside:</strong> {s?.name || id} <span className="sflow">({KIND_LABEL[s?.kind] || 'unknown'})</span> <a href={s?.osm_url} target="_blank" rel="noopener noreferrer" style={{ color: '#7cb3ff' }}>OSM ↗</a></div>
                        })
                        : <div>
                          <strong>Outside</strong>
                          {m.nearest_m != null && <span className="sflow"> · nearest outline {m.nearest_name || '(unnamed)'} at ~{numFmt.format(Math.round(m.nearest_m))} m</span>}
                        </div>}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(m.house_php)}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(m.senate_php)}</td>
                  </tr>
                ))}
                {!mpbRows.length && (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24 }}>No MPB records match these filters.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
      {mapTarget && <MpbMapModal target={mapTarget} onClose={() => setMapTarget(null)} />}
    </main>
  )
}

function App() {
  const [bundle, setBundle] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch(new URL('data/dpwh-mpb-subdivisions.json', window.location.href))
      .then((r) => { if (!r.ok) throw Error(`HTTP ${r.status}`); return r.json() })
      .then(setBundle)
      .catch((e) => setError(e.message))
  }, [])
  return <>
    <PageHeader
      program="dpwh"
      section="subdivisions"
      title="DPWH — MPBs inside residential subdivisions"
      sub="FY2027 Senate-kept multi-purpose buildings placed by printed coordinates against OpenStreetMap residential outlines"
    />
    {error ? <main role="alert" style={{ padding: 24 }}>Unable to load MPB subdivision data: {error}</main>
      : bundle ? <Dashboard bundle={bundle} />
      : <main role="status" style={{ padding: 24 }}>Loading MPB records…</main>}
  </>
}

createRoot(document.getElementById('app')).render(<DpwhChainReferences><App /></DpwhChainReferences>)
