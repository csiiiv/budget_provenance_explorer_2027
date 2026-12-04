import React, { Fragment, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import { PageHeader } from './SiteHeader.jsx'
import { useDebouncedSearchParam } from './lib.jsx'
import './styles.css'

const COORD_RE = /(-?\d{1,2}\.\d{3,})\s*°?\s*,\s*(-?\d{2,3}\.\d{3,})\s*°?/
const STRIP_COORDS_RE = /[([\s]*-?\d{1,2}\.\d{3,}\s*°?\s*,\s*(-?\d{2,3}\.\d{3,})\s*°?[\s)\]]*/g

const numFmt = new Intl.NumberFormat('en-PH')
const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const compactPeso = (v) => v >= 1e9 ? `₱${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `₱${(v / 1e6).toFixed(2)}M` : pesoFmt.format(v)

function normTitle(title) {
  return (title || '')
    .replace(STRIP_COORDS_RE, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function extractCoord(title) {
  const m = COORD_RE.exec(title || '')
  if (!m) return null
  const lat = Number(m[1])
  const lng = Number(m[2])
  if (lat >= 4 && lat <= 22 && lng >= 116 && lng <= 128) return [lat, lng]
  return null
}

function csvCell(v) {
  const s = v == null ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function buildProjects(chains, psgcMap) {
  const out = []
  for (const c of chains) {
    const h = c.house
    if (!h || h.allocation_kind === 'control') continue
    const s = c.senate
    const senatePhp = s == null ? (h.amount_php ?? 0) : (s.sv_php ?? 0)
    if (senatePhp <= 0) continue
    const senateTitle = s?.senate_title || ''
    const displayTitle = senateTitle || h.title || ''
    const coord = extractCoord(senateTitle) || extractCoord(h.title)
    const loc = psgcMap?.[c.id] || null
    const [brgyCode, brgyName, muniCode, muniName, provName] = loc || ['', '', '', '', '']
    out.push({
      id: c.id,
      chain: c,
      hbTitle: h.title || '',
      senateTitle,
      displayTitle,
      norm: normTitle(displayTitle),
      coord,
      brgyCode,
      brgyLabel: brgyCode ? `Brgy. ${brgyName}, ${muniName}${provName ? `, ${provName}` : ''}` : '',
      muniCode,
      muniLabel: muniCode ? `${muniName}${provName ? `, ${provName}` : ''}` : '',
      hbPhp: h.amount_php ?? 0,
      senatePhp,
      region: h.region || s?.region || 'Unspecified',
      office: h.office || s?.office || 'Unspecified',
      pap: h.pap || s?.program || 'Unspecified',
      senatePage: s?.pdf_page ?? null,
      projectPage: c.review?.project_page || '',
      reviewerPage: c.review?.reviewer_page || '',
      action: c.actions?.house_senate === 'No Senate record' || !c.actions?.house_senate
        ? 'Unchanged from House (not in A-4)'
        : c.actions.house_senate,
    })
  }
  return out
}

function Dashboard({ bundle, psgc }) {
  const projects = useMemo(() => buildProjects(bundle.chains || [], psgc?.locations), [bundle, psgc])
  const initParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const [mode, setMode] = useState(() => {
    const m = initParams.get('mode')
    return ['title', 'coords', 'barangay', 'municipality', 'office'].includes(m) ? m : 'title'
  })
  const [precision, setPrecision] = useState(() => Number(initParams.get('prec')) || 3)
  const [region, setRegion] = useState(() => initParams.get('region') || '')
  const [pap, setPap] = useState(() => initParams.get('pap') || '')
  const [sort, setSort] = useState(() => initParams.get('sort') || 'count')
  const [q, debouncedQ, setQ] = useDebouncedSearchParam('q', 220)
  const [openKey, setOpenKey] = useState(null)

  useEffect(() => {
    const u = new URL(window.location.href)
    if (mode !== 'title') u.searchParams.set('mode', mode); else u.searchParams.delete('mode')
    if (mode === 'coords' && precision !== 3) u.searchParams.set('prec', String(precision)); else u.searchParams.delete('prec')
    if (region) u.searchParams.set('region', region); else u.searchParams.delete('region')
    if (pap) u.searchParams.set('pap', pap); else u.searchParams.delete('pap')
    if (sort !== 'count') u.searchParams.set('sort', sort); else u.searchParams.delete('sort')
    const next = `${u.pathname}${u.search}${u.hash}`
    const curr = `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (next !== curr) window.history.replaceState(window.history.state, '', next)
  }, [mode, precision, region, pap, sort])

  const countClusters = (subset) => {
    if (mode === 'office') {
      const tMap = new Map(), cMap = new Map(), offices = new Set()
      for (const p of subset) {
        if (p.norm) { const n = (tMap.get(p.norm) || 0) + 1; tMap.set(p.norm, n) }
        if (p.coord) { const k = `${p.coord[0].toFixed(precision)},${p.coord[1].toFixed(precision)}`; cMap.set(k, (cMap.get(k) || 0) + 1) }
      }
      for (const p of subset) {
        const inT = p.norm && tMap.get(p.norm) >= 2
        const inC = p.coord && cMap.get(`${p.coord[0].toFixed(precision)},${p.coord[1].toFixed(precision)}`) >= 2
        if (inT || inC) offices.add(p.office)
      }
      return offices.size
    }
    const m = new Map()
    for (const p of subset) {
      const k = mode === 'title' ? p.norm
        : mode === 'coords' ? (p.coord ? `${p.coord[0].toFixed(precision)},${p.coord[1].toFixed(precision)}` : '')
        : mode === 'barangay' ? p.brgyCode
        : p.muniCode
      if (k) m.set(k, (m.get(k) || 0) + 1)
    }
    let n = 0
    for (const c of m.values()) if (c >= 2) n++
    return n
  }

  const regionCounts = useMemo(() => {
    const byR = new Map()
    for (const p of projects) {
      if (pap && p.pap !== pap) continue
      let arr = byR.get(p.region)
      if (!arr) { arr = []; byR.set(p.region, arr) }
      arr.push(p)
    }
    return [...byR.entries()]
      .map(([r, arr]) => [r, countClusters(arr)])
      .filter(([r, c]) => c > 0 || r === region)
      .sort((a, b) => a[0].localeCompare(b[0]))
  }, [projects, pap, mode, precision, region])

  const papCounts = useMemo(() => {
    const byP = new Map()
    for (const p of projects) {
      if (region && p.region !== region) continue
      let arr = byP.get(p.pap)
      if (!arr) { arr = []; byP.set(p.pap, arr) }
      arr.push(p)
    }
    return [...byP.entries()]
      .map(([p, arr]) => [p, countClusters(arr)])
      .filter(([p, c]) => c > 0 || p === pap)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [projects, region, mode, precision, pap])

  const regionTotal = useMemo(() => countClusters(pap ? projects.filter((p) => p.pap === pap) : projects), [projects, pap, mode, precision])
  const papTotal = useMemo(() => countClusters(region ? projects.filter((p) => p.region === region) : projects), [projects, region, mode, precision])

  const scoped = useMemo(() => projects.filter((p) =>
    (!region || p.region === region) && (!pap || p.pap === pap)
  ), [projects, region, pap])

  const { titleClusters, coordClusters, barangayClusters, municipalityClusters, officeGroups } = useMemo(() => {
    const byTitle = new Map()
    const byCoord = new Map()
    const byBrgy = new Map()
    const byMuni = new Map()
    for (const p of scoped) {
      if (p.norm) {
        let arr = byTitle.get(p.norm)
        if (!arr) { arr = []; byTitle.set(p.norm, arr) }
        arr.push(p)
      }
      if (p.coord) {
        const key = `${p.coord[0].toFixed(precision)}, ${p.coord[1].toFixed(precision)}`
        let arr = byCoord.get(key)
        if (!arr) { arr = []; byCoord.set(key, arr) }
        arr.push(p)
      }
      if (p.brgyCode) {
        let arr = byBrgy.get(p.brgyCode)
        if (!arr) { arr = []; byBrgy.set(p.brgyCode, arr) }
        arr.push(p)
      }
      if (p.muniCode) {
        let arr = byMuni.get(p.muniCode)
        if (!arr) { arr = []; byMuni.set(p.muniCode, arr) }
        arr.push(p)
      }
    }
    const tClusters = []
    for (const [key, items] of byTitle) {
      if (items.length < 2) continue
      const senatePhp = items.reduce((a, x) => a + x.senatePhp, 0)
      const hbPhp = items.reduce((a, x) => a + x.hbPhp, 0)
      tClusters.push({
        key: `t:${key}`,
        label: items[0].displayTitle.replace(STRIP_COORDS_RE, '').replace(/,\s*$/, '').trim(),
        sub: `${items[0].office} · ${items[0].region}`,
        region: items[0].region,
        office: items[0].office,
        pap: items[0].pap,
        count: items.length,
        senatePhp,
        hbPhp,
        items,
      })
    }
    const cClusters = []
    for (const [key, items] of byCoord) {
      if (items.length < 2) continue
      const senatePhp = items.reduce((a, x) => a + x.senatePhp, 0)
      const hbPhp = items.reduce((a, x) => a + x.hbPhp, 0)
      cClusters.push({
        key: `c:${key}`,
        label: `(${key})`,
        sub: `${items[0].office} · ${items[0].region}`,
        region: items[0].region,
        office: items[0].office,
        pap: items[0].pap,
        count: items.length,
        senatePhp,
        hbPhp,
        items,
      })
    }
    const byOffice = new Map()
    for (const cl of [...tClusters, ...cClusters]) {
      const o = cl.office
      let entry = byOffice.get(o)
      if (!entry) {
        entry = { key: `o:${o}`, label: o, sub: cl.region, region: cl.region, office: o, titleIds: new Set(), coordIds: new Set(), itemsMap: new Map() }
        byOffice.set(o, entry)
      }
      for (const it of cl.items) {
        entry.itemsMap.set(it.id, it)
        if (cl.key.startsWith('t:')) entry.titleIds.add(it.id)
        else entry.coordIds.add(it.id)
      }
    }
    const oGroups = [...byOffice.values()].map((e) => {
      const items = [...e.itemsMap.values()]
      return {
        key: e.key,
        label: e.label,
        sub: `${e.region} · ${e.titleIds.size} in title clusters · ${e.coordIds.size} in coord clusters`,
        region: e.region,
        office: e.office,
        count: items.length,
        senatePhp: items.reduce((a, x) => a + x.senatePhp, 0),
        hbPhp: items.reduce((a, x) => a + x.hbPhp, 0),
        items,
      }
    })
    const bClusters = []
    for (const [code, items] of byBrgy) {
      if (items.length < 2) continue
      bClusters.push({
        key: `b:${code}`,
        label: items[0].brgyLabel,
        sub: `PSGC ${code} · ${items[0].office} · ${items[0].region}`,
        region: items[0].region,
        office: items[0].office,
        count: items.length,
        senatePhp: items.reduce((a, x) => a + x.senatePhp, 0),
        hbPhp: items.reduce((a, x) => a + x.hbPhp, 0),
        items,
      })
    }
    const mClusters = []
    for (const [code, items] of byMuni) {
      if (items.length < 2) continue
      mClusters.push({
        key: `m:${code}`,
        label: items[0].muniLabel,
        sub: `PSGC ${code} · ${items[0].office} · ${items[0].region}`,
        region: items[0].region,
        office: items[0].office,
        count: items.length,
        senatePhp: items.reduce((a, x) => a + x.senatePhp, 0),
        hbPhp: items.reduce((a, x) => a + x.hbPhp, 0),
        items,
      })
    }
    return { titleClusters: tClusters, coordClusters: cClusters, barangayClusters: bClusters, municipalityClusters: mClusters, officeGroups: oGroups }
  }, [scoped, precision])

  const activeList = mode === 'title' ? titleClusters
    : mode === 'coords' ? coordClusters
    : mode === 'barangay' ? barangayClusters
    : mode === 'municipality' ? municipalityClusters
    : officeGroups

  const filtered = useMemo(() => {
    const needle = debouncedQ.trim().toLowerCase()
    const list = needle
      ? activeList.filter((cl) =>
        cl.label.toLowerCase().includes(needle) ||
        cl.sub.toLowerCase().includes(needle) ||
        cl.items.some((it) =>
          it.displayTitle.toLowerCase().includes(needle) ||
          it.id.toLowerCase().includes(needle) ||
          it.office.toLowerCase().includes(needle)
        ))
      : activeList
    return [...list].sort((a, b) =>
      sort === 'amount'
        ? (b.senatePhp - a.senatePhp) || (b.count - a.count)
        : (b.count - a.count) || (b.senatePhp - a.senatePhp)
    )
  }, [activeList, debouncedQ, sort])

  const totalClusteredProjects = filtered.reduce((a, c) => a + c.count, 0)
  const totalClusteredPhp = filtered.reduce((a, c) => a + c.senatePhp, 0)

  const exportCsv = () => {
    const header = ['cluster_key', 'cluster_label', 'cluster_size', 'project_id', 'region', 'office', 'pap', 'hb_title', 'senate_title', 'hb_php', 'senate_php', 'senate_page', 'house_senate_action', 'project_page', 'reviewer_page']
    const lines = [header.join(',')]
    for (const cl of filtered) {
      for (const it of cl.items) {
        lines.push([
          cl.key, cl.label, cl.count, it.id, it.region, it.office, it.pap,
          it.hbTitle, it.senateTitle, it.hbPhp, it.senatePhp, it.senatePage ?? '', it.action,
          it.projectPage, it.reviewerPage,
        ].map(csvCell).join(','))
      }
    }
    const blob = new Blob(['\ufeff', lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `dpwh-2027-senate-${mode}-clusters.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <main style={{ maxWidth: 1320, margin: '0 auto', padding: '16px 20px 48px' }}>
      <div className="kpirow">
        <div className="kpi">
          <div className="lab">Senate-surviving projects</div>
          <div className="val">{numFmt.format(scoped.length)}</div>
          <div className="note">{compactPeso(scoped.reduce((a, p) => a + p.senatePhp, 0))} in current scope</div>
        </div>
        <div className="kpi">
          <div className="lab">Normalized title clusters</div>
          <div className="val" style={{ color: 'var(--house)' }}>{numFmt.format(titleClusters.length)}</div>
          <div className="note">{numFmt.format(titleClusters.reduce((a, c) => a + c.count, 0))} projects · {compactPeso(titleClusters.reduce((a, c) => a + c.senatePhp, 0))}</div>
        </div>
        <div className="kpi">
          <div className="lab">Coordinate proximity clusters</div>
          <div className="val" style={{ color: 'var(--senate)' }}>{numFmt.format(coordClusters.length)}</div>
          <div className="note">{numFmt.format(coordClusters.reduce((a, c) => a + c.count, 0))} projects · {compactPeso(coordClusters.reduce((a, c) => a + c.senatePhp, 0))}</div>
        </div>
        <div className="kpi">
          <div className="lab">Displayed groups</div>
          <div className="val">{numFmt.format(filtered.length)}</div>
          <div className="note">{numFmt.format(totalClusteredProjects)} projects · {compactPeso(totalClusteredPhp)}</div>
        </div>
      </div>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="chips" style={{ marginBottom: 12 }} role="group" aria-label="Clustering mode">
          <button type="button" className="chip" aria-pressed={mode === 'title'} onClick={() => { setMode('title'); setOpenKey(null) }}>
            Duplicate / repeated titles ({numFmt.format(titleClusters.length)})
          </button>
          <button type="button" className="chip" aria-pressed={mode === 'coords'} onClick={() => { setMode('coords'); setOpenKey(null) }}>
            Co-located GPS coordinates ({numFmt.format(coordClusters.length)})
          </button>
          <button type="button" className="chip" aria-pressed={mode === 'barangay'} onClick={() => { setMode('barangay'); setOpenKey(null) }}>
            PSGC barangay ({numFmt.format(barangayClusters.length)})
          </button>
          <button type="button" className="chip" aria-pressed={mode === 'municipality'} onClick={() => { setMode('municipality'); setOpenKey(null) }}>
            PSGC municipality / city ({numFmt.format(municipalityClusters.length)})
          </button>
          <button type="button" className="chip" aria-pressed={mode === 'office'} onClick={() => { setMode('office'); setOpenKey(null) }}>
            By implementing office ({numFmt.format(officeGroups.length)})
          </button>
        </div>

        <div className="filters">
          <input
            type="search"
            aria-label="Search clusters"
            placeholder="Search title, barangay, office, coordinates, or ID…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {mode === 'coords' && (
            <select aria-label="Coordinate grid precision" value={precision} onChange={(e) => setPrecision(Number(e.target.value))}>
              <option value={4}>Grid: ~11m (4 decimals)</option>
              <option value={3}>Grid: ~110m (3 decimals)</option>
              <option value={2}>Grid: ~1.1km (2 decimals)</option>
            </select>
          )}
          <select aria-label="Region" value={region} onChange={(e) => setRegion(e.target.value)}>
            <option value="">All regions ({numFmt.format(regionTotal)})</option>
            {regionCounts.map(([r, c]) => <option key={r} value={r}>{r} ({numFmt.format(c)})</option>)}
          </select>
          <select aria-label="PAP" value={pap} onChange={(e) => setPap(e.target.value)} style={{ maxWidth: 320 }}>
            <option value="">All PAPs ({numFmt.format(papTotal)})</option>
            {papCounts.map(([p, c]) => <option key={p} value={p}>{p} ({numFmt.format(c)})</option>)}
          </select>
          <select aria-label="Sort clusters" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="count">Most projects first</option>
            <option value="amount">Largest Senate ₱ first</option>
          </select>
          <button type="button" className="chip" onClick={exportCsv} disabled={!filtered.length}>
            Export CSV
          </button>
        </div>

        <div className="tablewrap" style={{ maxHeight: '68vh' }}>
          <table>
            <thead>
              <tr>
                <th scope="col">{mode === 'title' ? 'Normalized project title' : mode === 'coords' ? 'Coordinate cluster' : mode === 'barangay' ? 'PSGC barangay' : mode === 'municipality' ? 'PSGC municipality / city' : 'Implementing office / DEO'}</th>
                <th scope="col" style={{ textAlign: 'right' }}>Projects</th>
                <th scope="col" style={{ textAlign: 'right' }}>House total</th>
                <th scope="col" style={{ textAlign: 'right' }}>Senate total</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((cl) => {
                const isOpen = openKey === cl.key
                return (
                  <Fragment key={cl.key}>
                    <tr
                      onClick={() => setOpenKey(isOpen ? null : cl.key)}
                      style={{ cursor: 'pointer', background: isOpen ? 'rgba(110,168,254,0.08)' : undefined }}
                    >
                      <td>
                        <strong>{isOpen ? '▾ ' : '▸ '}{cl.label}</strong>
                        <div className="sflow">{cl.sub}</div>
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{numFmt.format(cl.count)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(cl.hbPhp)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}><strong>{pesoFmt.format(cl.senatePhp)}</strong></td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={4} style={{ padding: '10px 16px', background: 'var(--panel2)' }}>
                          <table style={{ width: '100%', fontSize: 12.5 }}>
                            <thead>
                              <tr>
                                <th scope="col">ID</th>
                                <th scope="col">Title (Senate / House)</th>
                                <th scope="col">Senate status</th>
                                <th scope="col" style={{ textAlign: 'right' }}>Senate ₱</th>
                              </tr>
                            </thead>
                            <tbody>
                              {cl.items.map((it) => (
                                <tr key={it.id}>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    <div><DpwhChainReference chainId={it.id} chain={it.chain} /></div>
                                    {(it.projectPage || it.reviewerPage) && (
                                      <div className="sflow" style={{ display: 'flex', gap: 8, marginTop: 2 }}>
                                        {it.projectPage && <a href={it.projectPage} target="_blank" rel="noopener noreferrer" style={{ color: '#7cb3ff' }}>Project page ↗</a>}
                                        {it.reviewerPage && <a href={it.reviewerPage} target="_blank" rel="noopener noreferrer" style={{ color: '#7cb3ff' }}>Reviewer page ↗</a>}
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    <div>{it.displayTitle}</div>
                                    {it.senateTitle && it.senateTitle !== it.hbTitle && (
                                      <div className="sflow">HB: {it.hbTitle}</div>
                                    )}
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    {it.action}{it.senatePage ? ` · A-4 p.${it.senatePage}` : ''}
                                  </td>
                                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{pesoFmt.format(it.senatePhp)}</td>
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
              {!filtered.length && (
                <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24 }}>No matching clusters in this scope.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  )
}

function App() {
  const [bundle, setBundle] = useState(null)
  const [psgc, setPsgc] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    Promise.all([
      fetch(new URL('data/dpwh.json', window.location.href)).then((r) => { if (!r.ok) throw Error(`HTTP ${r.status}`); return r.json() }),
      fetch(new URL('data/dpwh-psgc-locations.json', window.location.href)).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ])
      .then(([b, p]) => { setBundle(b); setPsgc(p) })
      .catch((e) => setError(e.message))
  }, [])
  return <>
    <PageHeader
      program="dpwh"
      section="clusters"
      title="DPWH — Senate clustering & grouping analysis"
      sub="FY2027 Senate-surviving DPWH projects grouped by normalized title, printed GPS coordinates, canonical PSGC barangay/municipality, and implementing office"
    />
    {error ? <main role="alert" style={{ padding: 24 }}>Unable to load DPWH data: {error}</main>
      : bundle ? <Dashboard bundle={bundle} psgc={psgc} />
      : <main role="status" style={{ padding: 24 }}>Loading DPWH chains…</main>}
  </>
}

createRoot(document.getElementById('app')).render(<DpwhChainReferences><App /></DpwhChainReferences>)
