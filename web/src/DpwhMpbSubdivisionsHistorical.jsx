import React, { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import { NiaMapCanvas, GoogleMapsLink, formatMapPoint } from './NiaCoordinateMap.jsx'
import './styles.css'

// Historical DPWH multi-purpose buildings (FY 2015–2027, from BetterGov's
// multi-purpose map dataset) placed by printed GPS coordinates against
// OpenStreetMap residential outlines. Built by
// analysis/builders/dpwh_mpb_subdivisions_historical.py.

const numFmt = new Intl.NumberFormat('en-PH')
const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const compactPeso = (v) => v >= 1e9 ? `₱${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `₱${(v / 1e6).toFixed(2)}M` : pesoFmt.format(v)
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '—')

const KIND_LABEL = {
  place_ph_subdivision: 'place:PH=subdivision',
  place_subdivision: 'place=subdivision',
  residential_gated: 'Residential, gated / estate',
  place_neighbourhood: 'place=neighbourhood / suburb',
  residential_named_keyword: 'Residential, subdivision-style name',
  residential_named: 'Residential, other name',
}
const KIND_ORDER = Object.keys(KIND_LABEL)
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
    <dialog ref={dialog} className="nia-coordinate-dialog" aria-labelledby="mpb-hist-map-title" onClose={onClose}>
      <div className="nia-map-heading">
        <div>
          <h2 id="mpb-hist-map-title">{target.title}</h2>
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
              <strong>FY {selected.mpb.year} · {selected.mpb.id}</strong>
              {' · '}
              <span>{selected.mpb.title}</span>
              <div className="sflow">
                {formatMapPoint(selected)} · <GoogleMapsLink point={selected} /> · {selected.mpb.office} · {selected.mpb.region}
                {' · '}{pesoFmt.format(selected.mpb.amount_php)}
              </div>
            </div>
          ) : (
            <div className="sflow">
              Showing {numFmt.format(points.length)} GPS-placed MPBs. Click any dot on the map to inspect its record.
            </div>
          )}
        </div>
      ) : (
        <ol className="nia-map-points" aria-label="Printed MPB coordinates in latitude, longitude order">
          {points.map((point, index) => (
            <li key={`${point.mpb.year}:${point.mpb.id}:${index}`}>
              <strong>FY {point.mpb.year} · {point.mpb.id}</strong>
              <span>{formatMapPoint(point)}</span>{' '}
              <GoogleMapsLink point={point} />
              <small>
                {point.mpb.title} · {pesoFmt.format(point.mpb.amount_php)}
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
  const [year, setYear] = useState(() => initParams.get('year') || '')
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
    set('year', year, '')
    set('region', region, '')
    set('kind', kind, 'strict')
    set('gated', gated, 'all')
    set('place', placement, 'inside')
    set('sort', sort, 'count')
    const next = `${u.pathname}${u.search}${u.hash}`
    const curr = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== curr) window.history.replaceState(window.history.state, '', next)
  }, [view, year, region, kind, gated, placement, sort])

  const mpbById = useMemo(() => new Map(bundle.mpbs.map((m) => [m.id, m])), [bundle])
  const subdivisions = bundle.subdivisions || {}
  const needle = debouncedQ.trim().toLowerCase()
  const years = useMemo(() => Object.keys(bundle.by_year || {}).sort((a, b) => Number(b) - Number(a)), [bundle])
  const regions = useMemo(() => [...new Set(bundle.mpbs.map((m) => m.region))].sort((a, b) => a.localeCompare(b)), [bundle])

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

  // Denominator from by_year (all 80,286 lines when region is All).
  const yearTotals = useMemo(() => {
    const entries = year ? [[year, bundle.by_year?.[year]]].filter(([, v]) => v) : Object.entries(bundle.by_year || {})
    return entries.reduce(
      (acc, [, v]) => ({
        lines: acc.lines + (v.lines || 0),
        amountPhp: acc.amountPhp + (v.amount_php || 0),
        gpsLines: acc.gpsLines + (v.gps_lines || 0),
      }),
      { lines: 0, amountPhp: 0, gpsLines: 0 },
    )
  }, [bundle, year])

  const placedScoped = useMemo(
    () => bundle.mpbs.filter((m) => (!year || String(m.year) === year) && (!region || m.region === region)),
    [bundle, year, region],
  )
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

  const yearCounts = useMemo(() => {
    const counts = new Map()
    for (const m of bundle.mpbs) {
      if (region && m.region !== region) continue
      if (insideMatches(m).length > 0) counts.set(String(m.year), (counts.get(String(m.year)) || 0) + 1)
    }
    return counts
  }, [bundle, region, kind, gated])

  const outlineRows = useMemo(() => {
    const rows = []
    for (const [osmId, s] of Object.entries(subdivisions)) {
      if (!matchKind(s.kind) || !matchGated(s)) continue
      const members = s.mpb_ids
        .map((id) => mpbById.get(id))
        .filter((m) => m && (!year || String(m.year) === year) && (!region || m.region === region))
      if (!members.length) continue
      const php = members.reduce((a, m) => a + m.amount_php, 0)
      const yrs = [...new Set(members.map((m) => m.year))].sort((a, b) => a - b)
      const hay = [s.name, KIND_LABEL[s.kind], topValue(members, 'place'),
        ...members.map((m) => `${m.id} ${m.year} ${m.title} ${m.office} ${m.district}`)].join(' ').toLowerCase()
      if (needle && !hay.includes(needle)) continue
      rows.push({
        key: osmId,
        name: s.name,
        kind: s.kind,
        tagEvidence: s.tag_evidence,
        osmUrl: s.osm_url,
        place: topValue(members, 'place'),
        region: topValue(members, 'region'),
        gatedTier: s.gated_tier || 'unknown',
        gatedEvidence: formatGatedEvidence(s),
        years: yrs,
        count: members.length,
        php,
        members: [...members].sort((a, b) => b.year - a.year || b.amount_php - a.amount_php),
      })
    }
    return rows.sort((a, b) => {
      if (sort === 'amount') return (b.php - a.php) || (b.count - a.count)
      if (sort === 'years') return (b.years.length - a.years.length) || (b.count - a.count) || (b.php - a.php)
      return (b.count - a.count) || (b.php - a.php)
    })
  }, [subdivisions, mpbById, kind, gated, year, region, needle, sort])

  const mpbRows = useMemo(() => {
    const rows = placedScoped.filter((m) => {
      const matched = insideMatches(m).length > 0
      if (placement === 'inside' && !matched) return false
      if (placement === 'outside' && matched) return false
      if (needle) {
        const names = m.inside.map((id) => subdivisions[id]?.name || '').join(' ')
        const hay = `${m.id} ${m.year} ${m.title} ${m.office} ${m.place} ${m.district} ${names} ${m.nearest_name}`.toLowerCase()
        if (!hay.includes(needle)) return false
      }
      return true
    })
    return rows.sort((a, b) => {
      if (sort === 'amount') return b.amount_php - a.amount_php
      if (sort === 'years') return (b.year - a.year) || (b.amount_php - a.amount_php)
      return (a.nearest_m ?? 0) - (b.nearest_m ?? 0)
    })
  }, [placedScoped, placement, kind, gated, needle, sort, subdivisions])

  const shownPhp = view === 'outlines'
    ? outlineRows.reduce((a, r) => a + r.php, 0)
    : mpbRows.reduce((a, m) => a + m.amount_php, 0)
  const shownCount = view === 'outlines' ? outlineRows.length : mpbRows.length

  const shownMapPoints = useMemo(() => {
    if (view === 'mpbs') return toMapPoints(mpbRows)
    const seen = new Set()
    const list = []
    for (const r of outlineRows) {
      for (const m of r.members) {
        const k = `${m.year}:${m.id}`
        if (!seen.has(k)) { seen.add(k); list.push(m) }
      }
    }
    return toMapPoints(list)
  }, [view, outlineRows, mpbRows])

  const openFilteredMap = () => {
    if (!shownMapPoints.length) return
    setMapTarget({
      title: view === 'outlines'
        ? `Historical MPBs inside ${numFmt.format(outlineRows.length)} shown outlines`
        : `${numFmt.format(shownMapPoints.length)} shown historical MPBs`,
      subtitle: `${year ? `FY ${year}` : 'FY 2015–2027'}${region ? ` · ${region}` : ''} · ${compactPeso(shownPhp)}`,
      points: shownMapPoints,
    })
  }

  const openOutlineMap = (r) => {
    setMapTarget({
      title: r.name,
      subtitle: `${KIND_LABEL[r.kind]} · ${r.years.join(', ')} · ${numFmt.format(r.count)} MPBs · ${compactPeso(r.php)}`,
      osmUrl: r.osmUrl,
      points: toMapPoints(r.members),
    })
  }

  const openMpbMap = (m) => {
    setMapTarget({
      title: `FY ${m.year} · ${m.id}`,
      subtitle: `${m.title} · ${pesoFmt.format(m.amount_php)}`,
      points: toMapPoints([m]),
    })
  }

  const exportCsv = () => {
    const header = ['outline_osm_id', 'outline_name', 'outline_kind', 'outline_tag_evidence', 'outline_url',
      'fiscal_year', 'mpb_id', 'region', 'office', 'place', 'district', 'mpb_title', 'amount_php', 'gaa_php', 'house_php', 'nep_php',
      'lat', 'lng', 'inside_outline_names', 'nearest_outline_name', 'nearest_outline_kind', 'nearest_m']
    const lines = [header.join(',')]
    const mpbLine = (m, outline) => [
      outline?.key ?? '', outline?.name ?? '', outline?.kind ?? '', outline?.tagEvidence ?? '', outline?.osmUrl ?? '',
      m.year, m.id, m.region, m.office, m.place, m.district, m.title, m.amount_php, m.gaa_php, m.house_php, m.nep_php,
      m.lat, m.lng,
      m.inside.map((id) => subdivisions[id]?.name || id).join('; '),
      m.nearest_name, m.nearest_kind, m.nearest_m ?? '',
    ].map(csvCell).join(',')
    if (view === 'outlines') {
      for (const r of outlineRows) for (const m of r.members) lines.push(mpbLine(m, r))
    } else {
      for (const m of mpbRows) lines.push(mpbLine(m, null))
    }
    const blob = new Blob(['\ufeff', lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `dpwh-mpb-subdivisions-2015-2027-${year || 'all'}-${view}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const generated = bundle.osm_source?.replication_timestamp?.slice(0, 10) || 'unknown date'

  return (
    <main style={{ maxWidth: 1320, margin: '0 auto', padding: '16px 20px 48px' }}>
      <section className="panel" style={{ marginBottom: 14 }}>
        <h2>Historical scope and limits (FY 2015–2027)</h2>
        <div className="callout">
          <div className="kind">Method and limits</div>
          Uses the BetterGov FY 2015–2027 DPWH MPB dataset ({numFmt.format(bundle.counts.total_lines)} lines total).
          Only lines whose title prints a GPS coordinate pair ({numFmt.format(bundle.counts.gps_lines)} lines) are
          tested against OpenStreetMap residential outlines (OSM replication {generated}); lines placed only by
          barangay, municipality, or province centroid are excluded from spatial containment.
          Default counts use strict subdivision tags only (explicit subdivision tags, gated residential, and
          subdivision-style names). “Inside” means the printed point falls within an OSM outline — it is a lead
          for verification, not proof of private ownership or gating.
        </div>
      </section>

      <div className="kpirow">
        <div className="kpi">
          <div className="lab">{year ? `FY ${year} MPB lines` : 'FY 2015–2027 MPB lines'}</div>
          <div className="val">{numFmt.format(yearTotals.lines)}</div>
          <div className="note">{compactPeso(yearTotals.amountPhp)} total{region ? ' (all regions)' : ''}</div>
        </div>
        <div className="kpi">
          <div className="lab">Placed by GPS in title</div>
          <div className="val" style={{ color: 'var(--house)' }}>{numFmt.format(placedScoped.length)}</div>
          <div className="note">{region ? `in ${region}` : `${pct(placedScoped.length, yearTotals.lines)} of lines in scope`}</div>
        </div>
        <div className="kpi">
          <div className="lab">Inside an OSM residential outline</div>
          <div className="val" style={{ color: 'var(--senate)' }}>{numFmt.format(insideScoped.length)}</div>
          <div className="note">
            {compactPeso(insideScoped.reduce((a, m) => a + m.amount_php, 0))} · {pct(insideScoped.length, placedScoped.length)} of GPS-placed
          </div>
        </div>
        <div className="kpi">
          <div className="lab">Outlines holding ≥1 MPB</div>
          <div className="val">{numFmt.format(outlinesScoped)}</div>
          <div className="note">{numFmt.format(within100Scoped)} GPS-placed MPBs within 100 m outside</div>
        </div>
      </div>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="chips" style={{ marginBottom: 12 }} role="group" aria-label="View">
          <button type="button" className="chip" aria-pressed={view === 'outlines'} onClick={() => { setView('outlines'); setOpenKey(null) }}>
            By subdivision outline ({numFmt.format(outlinesScoped)})
          </button>
          <button type="button" className="chip" aria-pressed={view === 'mpbs'} onClick={() => { setView('mpbs'); setOpenKey(null) }}>
            MPB records ({numFmt.format(placedScoped.length)} GPS-placed)
          </button>
        </div>

        <div className="filters">
          <input
            type="search"
            aria-label="Search outlines or MPBs"
            placeholder="Search outline name, MPB title, year, district, office…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select aria-label="Fiscal year" value={year} onChange={(e) => { setYear(e.target.value); setOpenKey(null) }}>
            <option value="">All years (2015–2027)</option>
            {years.map((y) => (
              <option key={y} value={y}>
                FY {y} ({numFmt.format(yearCounts.get(y) || 0)} inside)
              </option>
            ))}
          </select>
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
              <option value="all">All GPS-placed MPBs</option>
            </select>
          )}
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="count">{view === 'outlines' ? 'Most MPBs first' : 'Nearest outline first'}</option>
            <option value="years">{view === 'outlines' ? 'Most fiscal years first' : 'Newest year first'}</option>
            <option value="amount">Largest ₱ first</option>
          </select>
          <button type="button" className="chip" onClick={openFilteredMap} disabled={!shownMapPoints.length}>
            View on map ({numFmt.format(shownMapPoints.length)})
          </button>
          <button type="button" className="chip" onClick={exportCsv} disabled={!shownCount}>Export CSV</button>
        </div>
        <div className="sflow" style={{ marginBottom: 8 }}>
          Showing {numFmt.format(shownCount)} {view === 'outlines' ? 'outlines' : 'MPB records'} · {compactPeso(shownPhp)}.
          FY 2015–2026 amounts use GAA; FY 2027 uses House bill / NEP.
        </div>

        <div className="tablewrap" style={{ maxHeight: '64vh' }}>
          {view === 'outlines' ? (
            <table>
              <thead>
                <tr>
                  <th scope="col">OSM residential outline</th>
                  <th scope="col">Years</th>
                  <th scope="col" style={{ textAlign: 'right' }}>MPBs inside</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Total ₱</th>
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
                            {KIND_LABEL[r.kind]} · {r.place || 'place unknown'} · {r.region}
                            {r.gatedTier !== 'unknown' && ` · ${GATED_LABEL[r.gatedTier]}${r.gatedEvidence ? ` (${r.gatedEvidence})` : ''}`}
                          </div>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.years.join(', ')}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{numFmt.format(r.count)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><strong>{pesoFmt.format(r.php)}</strong></td>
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
                                  <th scope="col">FY</th>
                                  <th scope="col">Line ID</th>
                                  <th scope="col">Title</th>
                                  <th scope="col" style={{ textAlign: 'right' }}>Amount ₱</th>
                                </tr>
                              </thead>
                              <tbody>
                                {r.members.map((m) => (
                                  <tr key={`${m.year}:${m.id}`}>
                                    <td style={{ whiteSpace: 'nowrap' }}>{m.year}</td>
                                    <td style={{ whiteSpace: 'nowrap' }}>{m.id}</td>
                                    <td>
                                      <div>{m.title}</div>
                                      <div className="sflow">{m.office} · {m.region}{m.district ? ` · ${m.district}` : ''} · {m.lat?.toFixed(5)}, {m.lng?.toFixed(5)}</div>
                                    </td>
                                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(m.amount_php)}</td>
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
                  <th scope="col">FY</th>
                  <th scope="col">MPB</th>
                  <th scope="col">Placement</th>
                  <th scope="col" style={{ textAlign: 'right' }}>Amount ₱</th>
                </tr>
              </thead>
              <tbody>
                {mpbRows.map((m) => (
                  <tr key={`${m.year}:${m.id}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{m.year}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="sflow">{m.id}</span>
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
                      <div className="sflow">{m.office} · {m.region}{m.district ? ` · ${m.district}` : ''}</div>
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
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(m.amount_php)}</td>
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
    fetch(new URL('data/dpwh-mpb-subdivisions-historical.json', window.location.href))
      .then((r) => { if (!r.ok) throw Error(`HTTP ${r.status}`); return r.json() })
      .then(setBundle)
      .catch((e) => setError(e.message))
  }, [])
  return <>
    <PageHeader
      program="dpwh"
      section="subdivisions-historical"
      title="DPWH — Historical MPBs in subdivisions (FY 2015–2027)"
      sub="GPS-placed DPWH multi-purpose buildings across FY 2015–2027 tested against OpenStreetMap residential outlines"
    />
    {error ? <main role="alert" style={{ padding: 24 }}>Unable to load historical MPB subdivision data: {error}</main>
      : bundle ? <Dashboard bundle={bundle} />
      : <main role="status" style={{ padding: 24 }}>Loading historical MPB records…</main>}
  </>
}

createRoot(document.getElementById('app')).render(<App />)
