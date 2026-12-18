import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { SiteNav } from './SiteHeader.jsx'
import {
  DOCS_BICAM, LIVE_API, LIVE_SITE, POLL_MS,
  buildLineTree, chamberBounds, decisionsFromState, formatDept, matchLineTree,
  loadDept, loadHierarchySnapshot, loadLogSince, loadOverview, loadState,
  overlayBicamOnTree, pathExpandKeys, programmedTotals, summarizeMotion,
} from './bicamData.mjs'
import {
  attachLenses, clearApproval, downloadLocalStore, getApprovalsBackend,
  hydrateLocalStore, importLocalStore, loadLocalStore,
  summarizeLens, upsertApproval,
} from './bicamLocalStore.mjs'
import './styles.css'
import './bicam.css'

const CLOCK_MS = 1000
const pesos = new Intl.NumberFormat('en-PH', {
  style: 'currency', currency: 'PHP', maximumFractionDigits: 0,
})
const countFmt = new Intl.NumberFormat('en-PH')
const whenFmt = new Intl.DateTimeFormat('en-PH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
})

function compact(value) {
  if (value == null) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '−' : ''
  if (abs >= 1e12) return `${sign}₱${(abs / 1e12).toLocaleString('en-US', { maximumFractionDigits: 3 })}T`
  if (abs >= 1e9) return `${sign}₱${(abs / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 })}B`
  if (abs >= 1e6) return `${sign}₱${(abs / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })}M`
  return pesos.format(value)
}

function signedCompact(value) {
  if (value == null) return '—'
  if (value === 0) return '₱0'
  return `${value > 0 ? '+' : ''}${compact(value)}`
}

function deltaClass(value) {
  if (value == null || value === 0) return 'flat'
  return value > 0 ? 'up' : 'down'
}

function itemCount(n) {
  return `${countFmt.format(n)} item${n === 1 ? '' : 's'}`
}

function formatAge(updatedAt, now) {
  if (!updatedAt) return '—'
  const seconds = Math.max(0, Math.round((now - updatedAt) / 1000))
  if (seconds < 5) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  return whenFmt.format(new Date(updatedAt))
}

function sortRows(rows, sort) {
  const { key, dir } = sort
  const factor = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const av = a[key]
    const bv = b[key]
    if (av == null && bv == null) return 0
    if (av == null) return 1
    if (bv == null) return -1
    if (typeof av === 'boolean' && typeof bv === 'boolean') return ((av === bv) ? 0 : av ? 1 : -1) * factor
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * factor
    return String(av).localeCompare(String(bv)) * factor
  })
}

function Bicam() {
  const [state, setState] = useState(null)
  const [overview, setOverview] = useState(null)
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [refreshError, setRefreshError] = useState('')
  const [updatedAt, setUpdatedAt] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [dept, setDept] = useState('')
  const [focus, setFocus] = useState('all')
  const [sort, setSort] = useState({ key: 'seq', dir: 'desc' })
  const [localQuery, setLocalQuery] = useState('')
  const [localDept, setLocalDept] = useState('')
  const [localFocus, setLocalFocus] = useState('all')
  const [localSort, setLocalSort] = useState({ key: 'at', dir: 'desc' })
  const [drillId, setDrillId] = useState('')
  const [drillBundle, setDrillBundle] = useState(null)
  const [drillError, setDrillError] = useState('')
  const [drillLoading, setDrillLoading] = useState(false)
  const [drillFilter, setDrillFilter] = useState('all')
  const [drillQuery, setDrillQuery] = useState('')
  const [drillSort, setDrillSort] = useState({ key: 'label', dir: 'asc' })
  const [deptCache, setDeptCache] = useState(() => new Map())
  const deptCacheRef = useRef(deptCache)
  deptCacheRef.current = deptCache
  const [catalogProgress, setCatalogProgress] = useState(null) // { done, total, failed, lines }
  const [catalogErrors, setCatalogErrors] = useState([])
  const [deptQuery, setDeptQuery] = useState('')
  const [deptSearch, setDeptSearch] = useState('')
  const [deptHitIndex, setDeptHitIndex] = useState(0)
  const [expanded, setExpanded] = useState(() => new Set())
  const [openedDepts, setOpenedDepts] = useState(() => new Set())
  const [localStore, setLocalStore] = useState(() => loadLocalStore())
  const [approvalsBackend, setApprovalsBackend] = useState(() => getApprovalsBackend())
  const [draftAmounts, setDraftAmounts] = useState({}) // itemId -> string
  const importRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    hydrateLocalStore().then(({ store, backend }) => {
      if (cancelled) return
      setLocalStore(store)
      setApprovalsBackend(backend)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer = null
    let inFlight = false
    let seq = 0

    async function bootstrap() {
      const [stateResult, overviewResult] = await Promise.all([
        loadState(),
        loadOverview().catch((err) => ({ error: err })),
      ])
      if (cancelled) return
      setState(stateResult.data)
      setSource(stateResult.source)
      seq = stateResult.data.seq ?? 0
      setUpdatedAt(Date.now())
      if (overviewResult.data) setOverview(overviewResult.data)
      else if (overviewResult.error) setRefreshError(`overview: ${overviewResult.error.message}`)
    }

    async function poll() {
      if (inFlight) return
      inFlight = true
      setRefreshing(true)
      try {
        const { data } = await loadLogSince(seq)
        if (cancelled) return
        if ((data.entries || []).length > 0) {
          const fresh = await loadState()
          if (cancelled) return
          setState(fresh.data)
          setSource(fresh.source)
          seq = fresh.data.seq ?? seq
        }
        setUpdatedAt(Date.now())
        setRefreshError('')
      } catch (err) {
        if (!cancelled) setRefreshError(err.message || String(err))
      } finally {
        inFlight = false
        if (!cancelled) setRefreshing(false)
      }
    }

    function schedule() {
      timer = window.setTimeout(async () => {
        if (cancelled) return
        if (document.visibilityState === 'visible') await poll()
        if (!cancelled) schedule()
      }, POLL_MS)
    }

    bootstrap()
      .then(() => { if (!cancelled) schedule() })
      .catch((err) => { if (!cancelled) setError(err.message || String(err)) })

    const onVisible = () => {
      if (document.visibilityState === 'visible') poll()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelled = true
      if (timer != null) window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), CLOCK_MS)
    return () => window.clearInterval(id)
  }, [])

  // Static hierarchy snapshot (labels + NEP/House/Senate). Bicam standing is
  // layered from the changes log — not re-fetched with the tree.
  useEffect(() => {
    let cancelled = false
    setCatalogProgress({ done: 0, total: 1, failed: 0, lines: 0 })
    setCatalogErrors([])
    loadHierarchySnapshot()
      .then(({ results, meta }) => {
        if (cancelled) return
        setDeptCache(results)
        setCatalogProgress({
          done: meta.deptCount,
          total: meta.deptCount,
          failed: 0,
          lines: meta.lineCount,
          fromCache: true,
          generatedAt: meta.generatedAt,
        })
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogErrors([{ id: 'hierarchy', error: err.message || String(err) }])
          setCatalogProgress(null)
        }
      })
    return () => { cancelled = true }
  }, [])

  // Debounce department search so we don't scan/filter 70k lines per keystroke.
  useEffect(() => {
    const handle = window.setTimeout(() => setDeptSearch(deptQuery), 200)
    return () => window.clearTimeout(handle)
  }, [deptQuery])

  useEffect(() => {
    if (!drillId) {
      setDrillBundle(null)
      setDrillError('')
      return undefined
    }
    const cached = deptCacheRef.current.get(drillId)
    if (cached) {
      setDrillBundle(cached.bundle)
      setDrillError('')
      setDrillLoading(false)
      window.setTimeout(() => {
        document.getElementById('dept-drill')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 50)
      return undefined
    }
    let cancelled = false
    setDrillLoading(true)
    setDrillError('')
    loadDept(drillId)
      .then((data) => {
        if (cancelled) return
        const lines = (data.lines || []).map((line) => ({
          ...line,
          dept: drillId,
          deptName: data.name,
          roman: data.roman,
        }))
        const entry = { bundle: data, lines }
        setDeptCache((prev) => {
          const next = new Map(prev)
          next.set(drillId, entry)
          return next
        })
        setDrillBundle(data)
        setDrillError('')
        window.setTimeout(() => {
          document.getElementById('dept-drill')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }, 50)
      })
      .catch((err) => {
        if (!cancelled) {
          setDrillBundle(null)
          setDrillError(err.message || String(err))
        }
      })
      .finally(() => {
        if (!cancelled) setDrillLoading(false)
      })
    return () => { cancelled = true }
  }, [drillId])

  // If the bulk catalog finishes while a dept drill is open, swap in the cached tree.
  useEffect(() => {
    if (!drillId) return
    const cached = deptCache.get(drillId)
    if (cached) {
      setDrillBundle(cached.bundle)
      setDrillLoading(false)
      setDrillError('')
    }
  }, [deptCache, drillId])

  const approved = useMemo(
    () => (state ? decisionsFromState(state) : []),
    [state],
  )

  const decisionsById = useMemo(() => {
    const map = new Map()
    for (const row of approved) map.set(row.item, row)
    return map
  }, [approved])

  const localById = useMemo(
    () => new Map(Object.entries(localStore.approvals || {})),
    [localStore],
  )

  const bgHeadline = useMemo(
    () => programmedTotals(overview, approved),
    [overview, approved],
  )

  const decidedByDept = useMemo(() => {
    const map = new Map()
    for (const row of approved) {
      const cur = map.get(row.dept) || { count: 0, vsHouse: 0 }
      cur.count += 1
      cur.vsHouse += row.vsHouse
      map.set(row.dept, cur)
    }
    return map
  }, [approved])

  const deptRows = useMemo(() => {
    const rows = (overview?.depts || []).map((d) => {
      const fromChanges = decidedByDept.get(d.id) || { count: 0, vsHouse: 0 }
      const cached = deptCache.get(d.id)
      return {
        id: d.id,
        roman: d.roman,
        name: d.name,
        volume: d.volume || 'Other',
        nep: d.nep ?? 0,
        house: d.house ?? 0,
        senate: d.senate ?? 0,
        lines: cached?.lines?.length ?? d.lines ?? null,
        decided: d.decided ?? fromChanges.count,
        vsHouse: d.vsHouse ?? fromChanges.vsHouse,
        bicam: d.bicam ?? ((d.house ?? 0) + fromChanges.vsHouse),
      }
    })
    return rows
  }, [overview, decidedByDept, deptCache])

  const deptVolumeGroups = useMemo(() => {
    const groups = new Map()
    for (const row of deptRows) {
      const vol = row.volume || 'Other'
      if (!groups.has(vol)) groups.set(vol, [])
      groups.get(vol).push(row)
    }
    return [...groups.entries()].map(([volume, depts]) => ({ volume, depts }))
  }, [deptRows])

  // Build static trees once when hierarchy loads — not on each keystroke / log poll.
  const baseDeptTrees = useMemo(() => {
    const map = new Map()
    for (const [id, entry] of deptCache) {
      map.set(id, buildLineTree(entry.lines || []))
    }
    return map
  }, [deptCache])

  // Flat search hits across departments (dept name hits + line/node hits), overview order.
  const deptSearchHits = useMemo(() => {
    const needle = deptSearch.trim().toLowerCase()
    if (!needle) return []
    const hits = []
    for (const row of deptRows) {
      const deptHay = [row.name, row.roman, row.id, row.volume].filter(Boolean).join(' ').toLowerCase()
      if (deptHay.includes(needle)) {
        hits.push({
          kind: 'dept',
          deptId: row.id,
          volume: row.volume || 'Other',
          nodeKey: null,
          expandKeys: [],
          label: `${row.roman}. ${row.name}`,
        })
      }
      const base = baseDeptTrees.get(row.id)
      if (!base) continue
      const { matchKeys } = matchLineTree(base, needle)
      for (const nodeKey of matchKeys) {
        hits.push({
          kind: 'line',
          deptId: row.id,
          volume: row.volume || 'Other',
          nodeKey,
          expandKeys: pathExpandKeys(nodeKey),
          label: nodeKey.split('\0').at(-1) || nodeKey,
        })
      }
    }
    return hits
  }, [deptSearch, deptRows, baseDeptTrees])

  const activeDeptHit = deptSearchHits[deptHitIndex] || null

  // Materialize full child trees only for departments the user (or search) opened.
  const deptChildTrees = useMemo(() => {
    const map = new Map()
    for (const id of openedDepts) {
      const base = baseDeptTrees.get(id)
      if (!base) continue
      map.set(id, {
        nodes: overlayBicamOnTree(base, decisionsById),
      })
    }
    return map
  }, [openedDepts, baseDeptTrees, decisionsById])

  // Volumes start expanded so the department list is visible.
  useEffect(() => {
    const vols = [...new Set((overview?.depts || []).map((d) => `vol:${d.volume || 'Other'}`))]
    if (!vols.length) return
    setExpanded((prev) => {
      const next = new Set(prev)
      for (const key of vols) next.add(key)
      return next
    })
  }, [overview])

  // Reset result cursor when the debounced query changes.
  useEffect(() => {
    setDeptHitIndex(0)
  }, [deptSearch])

  // Keep cursor in range if the hit list shrinks.
  useEffect(() => {
    if (!deptSearchHits.length) return
    if (deptHitIndex > deptSearchHits.length - 1) {
      setDeptHitIndex(deptSearchHits.length - 1)
    }
  }, [deptSearchHits, deptHitIndex])

  // Open only the active hit's path and scroll it into view.
  useEffect(() => {
    if (!activeDeptHit) return undefined
    const hit = activeDeptHit
    setOpenedDepts((prev) => {
      if (prev.has(hit.deptId)) return prev
      const next = new Set(prev)
      next.add(hit.deptId)
      return next
    })
    setExpanded((prev) => {
      let changed = false
      const next = new Set(prev)
      const ensure = (key) => {
        if (next.has(key)) return
        next.add(key)
        changed = true
      }
      ensure(`vol:${hit.volume || 'Other'}`)
      if (hit.kind === 'line') {
        ensure(`dept:${hit.deptId}`)
        for (const key of hit.expandKeys || []) ensure(`node:${hit.deptId}\0${key}`)
      }
      return changed ? next : prev
    })
    const timer = window.setTimeout(() => {
      const esc = (value) => {
        if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value)
        return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      }
      const sel = hit.kind === 'dept'
        ? `.bicam tr[data-dept-id="${esc(hit.deptId)}"]`
        : '.bicam tr.tree-match'
      document.querySelector(sel)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }, 50)
    return () => window.clearTimeout(timer)
  }, [activeDeptHit])

  function goDeptHit(delta) {
    if (!deptSearchHits.length) return
    setDeptHitIndex((i) => {
      const len = deptSearchHits.length
      return (i + delta + len) % len
    })
  }

  const departments = useMemo(() => (
    [...new Set([
      ...approved.map((row) => row.dept),
      ...deptRows.map((row) => row.id),
    ])].sort((a, b) => formatDept(a).localeCompare(formatDept(b)))
  ), [approved, deptRows])

  const motion = useMemo(() => summarizeMotion(approved), [approved])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    let rows = approved
    if (dept) rows = rows.filter((row) => row.dept === dept)
    if (focus === 'increases') rows = rows.filter((row) => row.vsHouse > 0)
    else if (focus === 'decreases') rows = rows.filter((row) => row.vsHouse < 0)
    else if (focus === 'oob') rows = rows.filter((row) => row.outOfBounds)
    else if (focus === 'above') rows = rows.filter((row) => row.outOfBounds && row.overshoot > 0)
    else if (focus === 'below') rows = rows.filter((row) => row.outOfBounds && row.overshoot < 0)
    if (needle) {
      rows = rows.filter((row) => {
        const hay = [row.label, row.deptLabel, row.dept, row.item, row.text]
          .filter(Boolean).join(' ').toLowerCase()
        return hay.includes(needle)
      })
    }
    return sortRows(rows, sort)
  }, [approved, dept, focus, query, sort])

  const allCatalogLines = useMemo(() => {
    if (!deptCache.size) return []
    const rows = []
    for (const { lines } of deptCache.values()) {
      for (const line of lines) rows.push(line)
    }
    return attachLenses(rows, localById, decisionsById)
  }, [deptCache, localById, decisionsById])

  /** Our tracker decisions — catalog-enriched when loaded, else store baselines. */
  const localApprovedRows = useMemo(() => {
    if (allCatalogLines.length) {
      return allCatalogLines
        .filter((row) => row.localDecided)
        .map((row) => ({
          item: row.id,
          dept: row.dept,
          deptLabel: row.deptName || formatDept(row.dept),
          roman: row.roman,
          label: row.label,
          nep: row.nep,
          house: row.house,
          senate: row.senate,
          value: row.ourValue,
          vsHouse: row.ourVsHouse,
          vsSenate: row.ourVsSenate,
          outOfBounds: row.ourOutOfBounds,
          overshoot: row.ourOvershoot,
          boundLo: row.boundLo,
          boundHi: row.boundHi,
          lens: row.lens,
          bgValue: row.bgValue,
          bgDecided: row.bgDecided,
          basis: row.local?.basis || null,
          at: row.local?.at || null,
          note: row.local?.note || null,
        }))
    }
    return Object.values(localStore.approvals || {})
      .filter((entry) => entry.approved === 1)
      .map((entry) => {
        const house = entry.house ?? 0
        const senate = entry.senate ?? 0
        const nep = entry.nep ?? 0
        const value = entry.value ?? 0
        const { lo, hi } = chamberBounds(house, senate)
        const outOfBounds = value < lo || value > hi
        const bg = decisionsById.get(entry.item)
        const bgDecided = Boolean(bg?.decided || bg?.approved === 1)
        const bgValue = bgDecided ? (bg.value ?? 0) : house
        let lens = 'neither'
        if (bgDecided) lens = value === bgValue ? 'match' : 'differ'
        else lens = 'local-only'
        return {
          item: entry.item,
          dept: entry.dept,
          deptLabel: formatDept(entry.dept),
          roman: null,
          label: entry.label || entry.item,
          nep,
          house,
          senate,
          value,
          vsHouse: value - house,
          vsSenate: value - senate,
          outOfBounds,
          overshoot: outOfBounds ? (value > hi ? value - hi : value - lo) : 0,
          boundLo: lo,
          boundHi: hi,
          lens,
          bgValue,
          bgDecided,
          basis: entry.basis || null,
          at: entry.at || null,
          note: entry.note || null,
        }
      })
  }, [allCatalogLines, localStore, decisionsById])

  const localMotion = useMemo(
    () => summarizeMotion(localApprovedRows),
    [localApprovedRows],
  )

  const localFiltered = useMemo(() => {
    const needle = localQuery.trim().toLowerCase()
    let rows = localApprovedRows
    if (localDept) rows = rows.filter((row) => row.dept === localDept)
    if (localFocus === 'increases') rows = rows.filter((row) => row.vsHouse > 0)
    else if (localFocus === 'decreases') rows = rows.filter((row) => row.vsHouse < 0)
    else if (localFocus === 'oob') rows = rows.filter((row) => row.outOfBounds)
    else if (localFocus === 'match') rows = rows.filter((row) => row.lens === 'match')
    else if (localFocus === 'differ') rows = rows.filter((row) => row.lens === 'differ')
    else if (localFocus === 'local-only') rows = rows.filter((row) => row.lens === 'local-only')
    if (needle) {
      rows = rows.filter((row) => {
        const hay = [row.label, row.deptLabel, row.dept, row.item, row.basis]
          .filter(Boolean).join(' ').toLowerCase()
        return hay.includes(needle)
      })
    }
    return sortRows(rows, localSort)
  }, [localApprovedRows, localDept, localFocus, localQuery, localSort])

  const ourHeadline = useMemo(() => {
    if (!overview) return null
    const house = overview.totals?.programmed?.house ?? 0
    const cap = overview.cap ?? house
    let vsHouse = 0
    if (allCatalogLines.length) {
      for (const row of allCatalogLines) {
        if (row.localDecided) vsHouse += row.ourVsHouse
      }
    } else {
      // Before catalog loads, approximate from stored approvals only when baselines were saved.
      for (const entry of localById.values()) {
        if (entry.approved !== 1) continue
        if (entry.house != null) vsHouse += (entry.value ?? 0) - entry.house
      }
    }
    return {
      house,
      cap,
      bicam: house + vsHouse,
      vsHouse,
      overCeiling: house + vsHouse - cap,
      decided: localById.size,
    }
  }, [overview, allCatalogLines, localById])

  const drillLines = useMemo(() => {
    if (!drillBundle) return []
    const cached = deptCache.get(drillBundle.id)
    const base = cached?.lines || (drillBundle.lines || []).map((line) => ({
      ...line,
      dept: drillBundle.id,
      deptName: drillBundle.name,
      roman: drillBundle.roman,
    }))
    const joined = attachLenses(base, localById, decisionsById)
    const needle = drillQuery.trim().toLowerCase()
    let rows = joined
    if (drillFilter === 'decided' || drillFilter === 'local') rows = rows.filter((r) => r.localDecided)
    else if (drillFilter === 'pending') rows = rows.filter((r) => r.ourPending)
    else if (drillFilter === 'disagree') rows = rows.filter((r) => r.house !== r.senate)
    else if (drillFilter === 'oob') rows = rows.filter((r) => r.ourOutOfBounds)
    else if (drillFilter === 'bg') rows = rows.filter((r) => r.bgDecided)
    else if (drillFilter === 'match') rows = rows.filter((r) => r.lens === 'match')
    else if (drillFilter === 'differ') rows = rows.filter((r) => r.lens === 'differ')
    else if (drillFilter === 'local-only') rows = rows.filter((r) => r.lens === 'local-only')
    else if (drillFilter === 'bg-only') rows = rows.filter((r) => r.lens === 'bg-only')
    if (needle) {
      rows = rows.filter((r) => {
        const hay = [r.label, r.id].filter(Boolean).join(' ').toLowerCase()
        return hay.includes(needle)
      })
    }
    return sortRows(rows, drillSort)
  }, [drillBundle, deptCache, localById, decisionsById, drillFilter, drillQuery, drillSort])

  const drillStats = useMemo(() => {
    if (!drillBundle) return null
    const cached = deptCache.get(drillBundle.id)
    const base = cached?.lines || (drillBundle.lines || []).map((line) => ({
      ...line,
      dept: drillBundle.id,
      deptName: drillBundle.name,
      roman: drillBundle.roman,
    }))
    return summarizeLens(attachLenses(base, localById, decisionsById))
  }, [drillBundle, deptCache, localById, decisionsById])

  function approveLine(row, value, basis) {
    if (!row?.id) return
    setLocalStore(upsertApproval(localStore, {
      item: row.id,
      dept: row.dept,
      label: row.label,
      value,
      nep: row.nep,
      house: row.house,
      senate: row.senate,
      basis,
    }))
    setApprovalsBackend(getApprovalsBackend())
    setDraftAmounts((prev) => {
      const next = { ...prev }
      delete next[row.id]
      return next
    })
  }

  function clearLine(row) {
    if (!row?.id) return
    setLocalStore(clearApproval(localStore, row.id))
    setApprovalsBackend(getApprovalsBackend())
  }

  function draftValue(row) {
    if (draftAmounts[row.id] != null) return draftAmounts[row.id]
    if (row.localDecided) return String(row.ourValue)
    return String(row.house ?? 0)
  }

  function onImportFile(event) {
    const file = event.target.files?.[0]
    if (!file) return
    file.text().then((textValue) => {
      setLocalStore(importLocalStore(textValue))
      setApprovalsBackend(getApprovalsBackend())
    }).catch((err) => {
      setRefreshError(`import failed: ${err.message || err}`)
    }).finally(() => {
      event.target.value = ''
    })
  }

  function renderLineActions(row) {
    if (!row.id) return <span className="status pending">No item id</span>
    return (
      <div className="line-actions">
        <div className="action-presets">
          <button type="button" onClick={() => approveLine(row, row.house, 'house')}>House</button>
          <button type="button" onClick={() => approveLine(row, row.senate, 'senate')}>Senate</button>
          {row.bgDecided && (
            <button type="button" onClick={() => approveLine(row, row.bgValue, 'bettergov')}>BG</button>
          )}
        </div>
        <div className="action-custom">
          <input
            type="text"
            inputMode="numeric"
            aria-label={`Custom amount for ${row.id}`}
            value={draftValue(row)}
            onChange={(e) => setDraftAmounts((prev) => ({ ...prev, [row.id]: e.target.value }))}
          />
          <button
            type="button"
            onClick={() => {
              const raw = draftValue(row).replace(/[,\s]/g, '')
              const amount = Number(raw)
              if (!Number.isFinite(amount)) return
              approveLine(row, amount, 'custom')
            }}
          >
            Set
          </button>
          {row.localDecided && (
            <button type="button" className="danger" onClick={() => clearLine(row)}>Clear</button>
          )}
        </div>
      </div>
    )
  }

  function lensLabel(lens) {
    if (lens === 'match') return 'Match'
    if (lens === 'differ') return 'Differ'
    if (lens === 'local-only') return 'Ours only'
    if (lens === 'bg-only') return 'BG only'
    return 'Neither'
  }

  function toggleSort(key, current, setter) {
    setter(
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: ['label', 'name', 'deptLabel'].includes(key) ? 'asc' : 'desc' },
    )
  }

  function sortMark(key, current) {
    if (current.key !== key) return ''
    return current.dir === 'asc' ? ' ↑' : ' ↓'
  }

  function openDrill(id, seedQuery = '') {
    setDrillId(id)
    setDept(id)
    setDrillFilter('all')
    setDrillQuery(seedQuery)
  }

  function toggleExpanded(key) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function toggleDeptOpen(deptId) {
    const key = `dept:${deptId}`
    const willOpen = !expanded.has(key)
    setOpenedDepts((prev) => {
      const next = new Set(prev)
      if (willOpen) next.add(deptId)
      else next.delete(deptId)
      return next
    })
    toggleExpanded(key)
  }

  function isExpanded(key) {
    return expanded.has(key)
  }

  function renderAmountCells(row) {
    return (
      <>
        <td className="num">{compact(row.nep)}</td>
        <td className="num">{compact(row.house)}</td>
        <td className="num">{compact(row.senate)}</td>
        <td className="num">{compact(row.bicam)}</td>
        <td className={`num delta ${deltaClass(row.vsHouse)}`}>{signedCompact(row.vsHouse)}</td>
        <td className="num">
          {row.lineCount != null || row.lines != null
            ? `${countFmt.format(row.decided ?? 0)} / ${countFmt.format(row.lineCount ?? row.lines ?? 0)}`
            : countFmt.format(row.decided ?? 0)}
        </td>
      </>
    )
  }

  function renderDeptChildNodes(deptId, nodes, prefix, depth, matchSet) {
    const rows = []
    for (const node of nodes || []) {
      const key = prefix ? `${prefix}\0${node.label}` : node.label
      const expandKey = `node:${deptId}\0${key}`
      const hasChildren = (node.children || []).length > 0
      const open = hasChildren && isExpanded(expandKey)
      const isMatch = matchSet?.has(key)
      const leafJoined = node.leaf
        ? attachLenses([node.leaf], localById, decisionsById)[0]
        : null
      rows.push(
        <tr
          key={expandKey}
          data-tree-match={isMatch ? '1' : undefined}
          className={[
            'tree-row',
            `tree-depth-${Math.min(depth, 8)}`,
            open ? 'tree-parent' : '',
            isMatch ? 'tree-match' : '',
            leafJoined?.ourPending ? 'pending-row' : '',
            leafJoined?.ourOutOfBounds ? 'oob-row' : '',
          ].filter(Boolean).join(' ')}
        >
          <td>
            <div className="tree-cell" style={{ paddingLeft: `${depth * 1.1}rem` }}>
              {hasChildren ? (
                <button
                  type="button"
                  className="tree-toggle"
                  aria-expanded={open}
                  aria-label={open ? `Collapse ${node.label}` : `Expand ${node.label}`}
                  onClick={() => toggleExpanded(expandKey)}
                >
                  {open ? '▾' : '▸'}
                </button>
              ) : (
                <span className="tree-toggle spacer" aria-hidden="true" />
              )}
              <span className={`tree-label${node.leaf ? ' tree-leaf' : ''}`}>{node.label}</span>
              {!hasChildren && node.leaf?.id ? (
                <span className="item-meta tree-id">{node.leaf.id}</span>
              ) : null}
            </div>
          </td>
          {renderAmountCells({
            nep: node.nep,
            house: node.house,
            senate: node.senate,
            bicam: node.bicam,
            vsHouse: node.vsHouse,
            decided: node.decided,
            lineCount: node.lineCount,
          })}
          <td>
            {leafJoined ? renderLineActions(leafJoined) : null}
          </td>
        </tr>,
      )
      if (open) rows.push(...renderDeptChildNodes(deptId, node.children, key, depth + 1, matchSet))
    }
    return rows
  }

  if (error) {
    return <>
      <SiteNav current="bicam" />
      <main className="bicam" role="alert">
        <section className="panel">
          <h2>Unable to load bicam state</h2>
          <p className="summary-lead">{error}. Try again, or open the
            {' '}<a href={LIVE_SITE} target="_blank" rel="noopener noreferrer">BetterGov Live Bicam</a>.</p>
        </section>
      </main>
    </>
  }

  if (!state) {
    return <>
      <SiteNav current="bicam" />
      <main className="bicam" role="status">
        <section className="panel"><p className="summary-lead">Loading bicam state…</p></section>
      </main>
    </>
  }

  const tableNetHouse = filtered.reduce((sum, row) => sum + row.vsHouse, 0)
  const tableNetSenate = filtered.reduce((sum, row) => sum + row.vsSenate, 0)
  const localTableNetHouse = localFiltered.reduce((sum, row) => sum + row.vsHouse, 0)
  const localTableNetSenate = localFiltered.reduce((sum, row) => sum + row.vsSenate, 0)

  return <>
    <SiteNav current="bicam" />
    <main className="bicam">
      <section className="panel">
        <div className="bicam-heading">
          <h2>Bicameral conference · FY2027</h2>
          <p className="bicam-updated" aria-live="polite">
            <span className={`update-dot${refreshing ? ' pulse' : ''}`} aria-hidden="true" />
            {refreshing ? 'Refreshing…' : `Updated ${formatAge(updatedAt, now)}`}
            {updatedAt ? (
              <span className="update-exact"> · {whenFmt.format(new Date(updatedAt))}</span>
            ) : null}
            <span className="update-exact"> · seq {countFmt.format(state.seq ?? 0)}</span>
            {refreshError ? (
              <span className="update-error"> · refresh failed: {refreshError}</span>
            ) : null}
          </p>
        </div>
        <p className="summary-lead">
          Local approvals tracker for FY2027 — our decisions
          ({countFmt.format(ourHeadline?.decided ?? 0)} approved)
          {approvalsBackend === 'server'
            ? ' persist on disk through /api/local-bicam/approvals'
            : ' are stored in this browser until the approvals API is reachable'}
          .

          BetterGov’s public API ({countFmt.format(approved.length)} decided · {countFmt.format(state.entries ?? 0)} change events)
          is polled every {POLL_MS / 1000}s as a reference lens, not as our source of truth.
          Undecided lines carry the House amount until we approve them.
          {' '}<a href={LIVE_SITE} target="_blank" rel="noopener noreferrer">Live Bicam ↗</a>
          {' · '}<a href={DOCS_BICAM} target="_blank" rel="noopener noreferrer">API docs ↗</a>
        </p>

        <div className="tracker-toolbar">
          <button type="button" onClick={() => downloadLocalStore(localStore)}>Export approvals</button>
          <button type="button" onClick={() => importRef.current?.click()}>Import approvals</button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={onImportFile}
          />
          <span className="toolbar-meta">
            {approvalsBackend === 'server' ? 'Disk store' : 'Browser store'}
            {localStore.updatedAt ? ` · ${whenFmt.format(new Date(localStore.updatedAt))}` : ''}
          </span>
        </div>

        <div className="kpirow headline">
          <div className="kpi">
            <div className="lab">NEP (ceiling)</div>
            <div className="val amount">{compact(bgHeadline.nep)}</div>
            <div className="note">Programmed new appropriations</div>
          </div>
          <div className="kpi">
            <div className="lab">House bill</div>
            <div className="val amount">{compact(bgHeadline.house)}</div>
            <div className="note">Third-reading programmed total</div>
          </div>
          <div className="kpi">
            <div className="lab">Senate</div>
            <div className="val amount">{compact(bgHeadline.senate)}</div>
            <div className="note">Third-reading programmed total</div>
          </div>
        </div>

        <div className="lens-grid">
          <div className="lens-panel ours">
            <h3>Our tracker</h3>
            <div className="kpirow">
              <div className="kpi kpi-bicam">
                <div className="lab">Our bicam</div>
                <div className="val amount">{compact(ourHeadline?.bicam)}</div>
                <div className="count-line">House {signedCompact(ourHeadline?.vsHouse)}</div>
              </div>
              <div className={`kpi ${(ourHeadline?.overCeiling ?? 0) > 0 ? 'kpi-alert-static' : ''}`}>
                <div className="lab">Over the ceiling</div>
                <div className={`val amount ${deltaClass(ourHeadline?.overCeiling)}`}>
                  {signedCompact(ourHeadline?.overCeiling)}
                </div>
                <div className="note">vs NEP cap {compact(ourHeadline?.cap)}</div>
              </div>
              <div className="kpi">
                <div className="lab">Our approvals</div>
                <div className="val amount">{countFmt.format(ourHeadline?.decided ?? 0)}</div>
                <div className="note">Stored in this browser</div>
              </div>
            </div>
          </div>
          <div className="lens-panel bg">
            <h3>BetterGov reference</h3>
            <div className="kpirow">
              <div className="kpi">
                <div className="lab">BG bicam</div>
                <div className="val amount">{compact(bgHeadline.bicam)}</div>
                <div className="count-line">House {signedCompact(bgHeadline.vsHouse)}</div>
              </div>
              <div className={`kpi ${bgHeadline.overCeiling > 0 ? 'kpi-alert-static' : ''}`}>
                <div className="lab">Over the ceiling</div>
                <div className={`val amount ${deltaClass(bgHeadline.overCeiling)}`}>
                  {signedCompact(bgHeadline.overCeiling)}
                </div>
                <div className="note">vs NEP cap {compact(bgHeadline.cap)}</div>
              </div>
              <div className="kpi">
                <div className="lab">BG decided</div>
                <div className="val amount">{countFmt.format(bgHeadline.decided)}</div>
                <div className="note">{countFmt.format(state.entries ?? 0)} encoder events</div>
              </div>
            </div>
          </div>
        </div>

        <p className="lens-caption">BetterGov motion (reference feed — click to filter their approved-changes table)</p>
        <div className="kpirow">
          <button
            type="button"
            className={`kpi kpi-button${focus === 'increases' ? ' active' : ''}`}
            aria-pressed={focus === 'increases'}
            onClick={() => setFocus((f) => (f === 'increases' ? 'all' : 'increases'))}
          >
            <div className="lab">Increases vs House</div>
            <div className="val amount up">{signedCompact(motion.increasePesos)}</div>
            <div className="count-line">{itemCount(motion.increases)}</div>
          </button>
          <button
            type="button"
            className={`kpi kpi-button${focus === 'decreases' ? ' active' : ''}`}
            aria-pressed={focus === 'decreases'}
            onClick={() => setFocus((f) => (f === 'decreases' ? 'all' : 'decreases'))}
          >
            <div className="lab">Decreases vs House</div>
            <div className="val amount down">{signedCompact(motion.decreasePesos)}</div>
            <div className="count-line">
              {itemCount(motion.decreases)} · {countFmt.format(motion.unchanged)} unchanged
            </div>
          </button>
          <button
            type="button"
            className={`kpi kpi-button kpi-alert${focus === 'oob' ? ' active' : ''}`}
            aria-pressed={focus === 'oob'}
            onClick={() => setFocus((f) => (f === 'oob' ? 'all' : 'oob'))}
          >
            <div className="lab">Out of House–Senate bounds</div>
            <div className={`val amount ${motion.outOfBounds ? 'down' : 'flat'}`}>
              {motion.outOfBounds ? signedCompact(motion.overshootPesos) : '₱0'}
            </div>
            <div className="count-line">
              {motion.outOfBounds
                ? `${itemCount(motion.outOfBounds)} · ${countFmt.format(motion.outAbove)} above · ${countFmt.format(motion.outBelow)} below`
                : 'All approvals inside chamber envelope'}
            </div>
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>Departments</h2>
        <p className="summary-lead">
          Hierarchy is a static snapshot (labels + NEP / House / Senate) for fast search and browsing.
          Bicam amounts and decided counts are overlaid from the live changes log — expand a department
          for the agency → program → line tree, or open the full table to approve line by line.
        </p>
        {catalogProgress && (
          <p className="catalog-progress" aria-live="polite">
            {catalogProgress.done < catalogProgress.total ? (
              <>Loading hierarchy snapshot…</>
            ) : (
              <>Hierarchy snapshot · {countFmt.format(catalogProgress.done)} departments
                {' · '}{countFmt.format(catalogProgress.lines)} lines
                {' · '}labels / House / Senate are static
                {' · '}bicam standing from changes log
                {catalogProgress.generatedAt
                  ? ` · snapshotted ${whenFmt.format(new Date(catalogProgress.generatedAt))}`
                  : ''}
              </>
            )}
          </p>
        )}
        {catalogErrors.length > 0 && (
          <p className="summary-lead update-error">
            Failed: {catalogErrors.map((e) => `${e.id} (${e.error})`).join(' · ')}
          </p>
        )}
        <div className="filters dept-search-bar">
          <input
            type="search"
            value={deptQuery}
            onChange={(e) => setDeptQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !deptSearchHits.length) return
              e.preventDefault()
              goDeptHit(e.shiftKey ? -1 : 1)
            }}
            placeholder="Search departments or line items…"
            aria-label="Search departments or line items"
          />
          <button
            type="button"
            className="search-nav"
            disabled={!deptSearchHits.length}
            onClick={() => goDeptHit(-1)}
          >
            Prev
          </button>
          <button
            type="button"
            className="search-nav"
            disabled={!deptSearchHits.length}
            onClick={() => goDeptHit(1)}
          >
            Next
          </button>
          <span className="search-nav-status" aria-live="polite">
            {deptQuery !== deptSearch
              ? 'Searching…'
              : deptSearch.trim()
                ? (deptSearchHits.length
                  ? `${countFmt.format(deptHitIndex + 1)} of ${countFmt.format(deptSearchHits.length)} results`
                  : 'No results')
                : `${countFmt.format(deptRows.length)} departments`}
          </span>
        </div>
        <div className="tablewrap dept-table" tabIndex={0} role="region" aria-label="Department bicam tree">
          {deptRows.length === 0 ? (
            <div className="empty">No departments loaded yet.</div>
          ) : (
            <table className="dept-tree">
              <thead>
                <tr>
                  <th scope="col">Department / line</th>
                  <th scope="col" className="num">NEP</th>
                  <th scope="col" className="num">House</th>
                  <th scope="col" className="num">Senate</th>
                  <th scope="col" className="num">Bicam</th>
                  <th scope="col" className="num">vs House</th>
                  <th scope="col" className="num">Decided</th>
                  <th scope="col">Approve</th>
                </tr>
              </thead>
              <tbody>
                {deptVolumeGroups.map(({ volume, depts }) => {
                  const volKey = `vol:${volume}`
                  const volOpen = isExpanded(volKey)
                  return (
                    <Fragment key={volKey}>
                      <tr className="tree-volume">
                        <td colSpan={8}>
                          <button
                            type="button"
                            className="tree-toggle volume-toggle"
                            aria-expanded={volOpen}
                            onClick={() => toggleExpanded(volKey)}
                          >
                            {volOpen ? '▾' : '▸'} {volume}
                          </button>
                        </td>
                      </tr>
                      {volOpen && depts.map((row) => {
                        const deptKey = `dept:${row.id}`
                        const child = deptChildTrees.get(row.id)
                        const canExpand = baseDeptTrees.has(row.id)
                        const deptOpen = isExpanded(deptKey) && Boolean(child?.nodes)
                        const deptHit = activeDeptHit?.kind === 'dept' && activeDeptHit.deptId === row.id
                        const lineMatchSet = activeDeptHit?.kind === 'line' && activeDeptHit.deptId === row.id
                          ? new Set([activeDeptHit.nodeKey])
                          : null
                        return (
                          <Fragment key={row.id}>
                            <tr
                              data-dept-id={row.id}
                              className={[
                                'tree-dept',
                                deptOpen ? 'tree-parent' : '',
                                drillId === row.id ? 'active-row' : '',
                                deptHit ? 'tree-match' : '',
                              ].filter(Boolean).join(' ') || undefined}
                            >
                              <td>
                                <div className="tree-cell" style={{ paddingLeft: '1.1rem' }}>
                                  {canExpand ? (
                                    <button
                                      type="button"
                                      className="tree-toggle"
                                      aria-expanded={deptOpen}
                                      aria-label={deptOpen ? `Collapse ${row.name}` : `Expand ${row.name}`}
                                      onClick={() => toggleDeptOpen(row.id)}
                                    >
                                      {deptOpen ? '▾' : '▸'}
                                    </button>
                                  ) : (
                                    <span className="tree-toggle spacer" aria-hidden="true" />
                                  )}
                                  <button
                                    type="button"
                                    className="dept-link"
                                    onClick={() => {
                                      if (canExpand) toggleDeptOpen(row.id)
                                      else openDrill(row.id, deptSearch.trim())
                                    }}
                                  >
                                    <span className="roman">{row.roman}</span> {row.name}
                                  </button>
                                  <button
                                    type="button"
                                    className="text-btn tree-open-full"
                                    onClick={() => openDrill(row.id, deptSearch.trim())}
                                  >
                                    Full table
                                  </button>
                                </div>
                              </td>
                              {renderAmountCells({
                                nep: row.nep,
                                house: row.house,
                                senate: row.senate,
                                bicam: row.bicam,
                                vsHouse: row.vsHouse,
                                decided: row.decided,
                                lines: row.lines,
                              })}
                              <td />
                            </tr>
                            {deptOpen
                              ? renderDeptChildNodes(
                                row.id,
                                child.nodes,
                                '',
                                2,
                                lineMatchSet,
                              )
                              : null}
                          </Fragment>
                        )
                      })}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {drillId && (
        <section className="panel" id="dept-drill">
          <div className="bicam-heading">
            <h2>
              {drillBundle
                ? `${drillBundle.roman}. ${drillBundle.name}`
                : formatDept(drillId)}
            </h2>
            <button type="button" className="text-btn" onClick={() => setDrillId('')}>Close</button>
          </div>
          {drillLoading && <p className="summary-lead">Loading department lines…</p>}
          {drillError && <p className="summary-lead update-error">{drillError}</p>}
          {drillStats && (
            <>
              <p className="summary-lead">
                {itemCount(drillStats.lines)} · our {countFmt.format(drillStats.localDecided)} · BG {countFmt.format(drillStats.bgDecided)}
                {' · '}{countFmt.format(drillStats.pending)} pending · {countFmt.format(drillStats.disagree)} House/Senate disagreements
                {' · '}our standing {compact(drillStats.ourBicam)} · BG standing {compact(drillStats.bgBicam)}
                {' · '}match {countFmt.format(drillStats.match)} · differ {countFmt.format(drillStats.differ)}
              </p>
              <div className="filters">
                <input
                  type="search"
                  value={drillQuery}
                  onChange={(e) => setDrillQuery(e.target.value)}
                  placeholder="Search lines in this department…"
                  aria-label="Search department lines"
                />
                <label>
                  Show
                  <select value={drillFilter} onChange={(e) => setDrillFilter(e.target.value)}>
                    <option value="all">All lines</option>
                    <option value="local">Our approvals</option>
                    <option value="pending">Our pending</option>
                    <option value="bg">BetterGov decided</option>
                    <option value="match">Match ours ↔ BG</option>
                    <option value="differ">Differ ours ↔ BG</option>
                    <option value="local-only">Ours only</option>
                    <option value="bg-only">BG only</option>
                    <option value="disagree">House ≠ Senate</option>
                    <option value="oob">Our out of bounds</option>
                  </select>
                </label>
              </div>
              <p className="result-count">Showing {countFmt.format(drillLines.length)} lines</p>
              <div className="tablewrap" tabIndex={0} role="region" aria-label="Department line items">
                <table>
                  <thead>
                    <tr>
                      <th scope="col" onClick={() => toggleSort('label', drillSort, setDrillSort)}>Item{sortMark('label', drillSort)}</th>
                      <th scope="col" className="num" onClick={() => toggleSort('nep', drillSort, setDrillSort)}>NEP{sortMark('nep', drillSort)}</th>
                      <th scope="col" className="num" onClick={() => toggleSort('house', drillSort, setDrillSort)}>House{sortMark('house', drillSort)}</th>
                      <th scope="col" className="num" onClick={() => toggleSort('senate', drillSort, setDrillSort)}>Senate{sortMark('senate', drillSort)}</th>
                      <th scope="col" className="num" onClick={() => toggleSort('ourValue', drillSort, setDrillSort)}>Ours{sortMark('ourValue', drillSort)}</th>
                      <th scope="col" className="num" onClick={() => toggleSort('bgValue', drillSort, setDrillSort)}>BetterGov{sortMark('bgValue', drillSort)}</th>
                      <th scope="col" onClick={() => toggleSort('lens', drillSort, setDrillSort)}>Lens{sortMark('lens', drillSort)}</th>
                      <th scope="col">Approve</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drillLines.map((row) => (
                      <tr
                        key={row.id || row.label}
                        className={[
                          row.ourPending ? 'pending-row' : '',
                          row.ourOutOfBounds ? 'oob-row' : '',
                          row.lens === 'differ' ? 'differ-row' : '',
                        ].filter(Boolean).join(' ') || undefined}
                      >
                        <td>
                          <div className="item-label">{row.label}</div>
                          <div className="item-meta">{row.id || '—'}</div>
                        </td>
                        <td className="num">{compact(row.nep)}</td>
                        <td className="num">{compact(row.house)}</td>
                        <td className="num">{compact(row.senate)}</td>
                        <td className={`num ${row.ourPending ? 'pending-amt' : ''}`}>
                          {compact(row.ourValue)}
                          {row.localDecided && row.ourOutOfBounds ? ' · oob' : ''}
                        </td>
                        <td className={`num ${row.bgPending ? 'pending-amt' : ''}`}>{compact(row.bgValue)}</td>
                        <td>
                          <span className={`status lens-${row.lens}`}>{lensLabel(row.lens)}</span>
                        </td>
                        <td>{renderLineActions(row)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      <section className="panel" id="our-approvals">
        <h2>Our approved changes</h2>
        <p className="summary-lead">
          Decisions in our local tracker
          ({countFmt.format(localApprovedRows.length)} lines
          {localMotion.outOfBounds ? ` · ${countFmt.format(localMotion.outOfBounds)} out of bounds` : ''}
          ). Clear or re-set amounts here; department drill still works for new approvals.
        </p>
        <div className="filters">
          <input
            type="search"
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            placeholder="Search our approvals…"
            aria-label="Search our approved changes"
          />
          <label>
            Department
            <select
              value={localDept}
              onChange={(e) => {
                setLocalDept(e.target.value)
                if (e.target.value) setDrillId(e.target.value)
              }}
              aria-label="Filter our approvals by department"
            >
              <option value="">All departments</option>
              {[...new Set(localApprovedRows.map((row) => row.dept).filter(Boolean))]
                .sort((a, b) => formatDept(a).localeCompare(formatDept(b)))
                .map((slug) => (
                  <option key={slug} value={slug}>{formatDept(slug)}</option>
                ))}
            </select>
          </label>
          <label>
            Focus
            <select value={localFocus} onChange={(e) => setLocalFocus(e.target.value)} aria-label="Our approvals focus">
              <option value="all">All ours</option>
              <option value="increases">Increases vs House</option>
              <option value="decreases">Decreases vs House</option>
              <option value="oob">Out of bounds</option>
              <option value="match">Match BetterGov</option>
              <option value="differ">Differ from BetterGov</option>
              <option value="local-only">Ours only (not on BG)</option>
            </select>
          </label>
        </div>

        <p className="result-count" aria-live="polite">
          Showing {countFmt.format(localFiltered.length)} of {countFmt.format(localApprovedRows.length)} local approvals
          {localFiltered.length ? ` · table net vs House ${signedCompact(localTableNetHouse)} · vs Senate ${signedCompact(localTableNetSenate)}` : ''}
        </p>

        <div className="tablewrap" tabIndex={0} role="region" aria-label="Our local bicam approvals">
          {localFiltered.length === 0 ? (
            <div className="empty">
              {localApprovedRows.length === 0
                ? 'No local approvals yet — use House / Senate / BG / Set on catalog or department lines.'
                : 'No local approvals match the filters.'}
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col" onClick={() => toggleSort('deptLabel', localSort, setLocalSort)}>Department{sortMark('deptLabel', localSort)}</th>
                  <th scope="col" onClick={() => toggleSort('label', localSort, setLocalSort)}>Item{sortMark('label', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('nep', localSort, setLocalSort)}>NEP{sortMark('nep', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('house', localSort, setLocalSort)}>House{sortMark('house', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('senate', localSort, setLocalSort)}>Senate{sortMark('senate', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('value', localSort, setLocalSort)}>Ours{sortMark('value', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('bgValue', localSort, setLocalSort)}>BetterGov{sortMark('bgValue', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('vsHouse', localSort, setLocalSort)}>vs House{sortMark('vsHouse', localSort)}</th>
                  <th scope="col" onClick={() => toggleSort('lens', localSort, setLocalSort)}>Lens{sortMark('lens', localSort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('at', localSort, setLocalSort)}>Approved{sortMark('at', localSort)}</th>
                  <th scope="col">Approve</th>
                </tr>
              </thead>
              <tbody>
                {localFiltered.map((row) => (
                  <tr
                    key={row.item}
                    className={[
                      row.outOfBounds ? 'oob-row' : '',
                      row.lens === 'differ' ? 'differ-row' : '',
                    ].filter(Boolean).join(' ') || undefined}
                  >
                    <td>
                      <button type="button" className="dept-chip linkish" onClick={() => openDrill(row.dept)}>
                        {row.deptLabel}
                      </button>
                    </td>
                    <td>
                      <div className="item-label">{row.label}</div>
                      <div className="item-meta">
                        {row.item}
                        {row.basis ? ` · ${row.basis}` : ''}
                        {row.outOfBounds && (
                          <span className="oob-flag">
                            {' '}· outside [{compact(row.boundLo)}–{compact(row.boundHi)}]
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="num">{compact(row.nep)}</td>
                    <td className="num">{compact(row.house)}</td>
                    <td className="num">{compact(row.senate)}</td>
                    <td className="num">{compact(row.value)}</td>
                    <td className={`num ${row.bgDecided ? '' : 'pending-amt'}`}>{compact(row.bgValue)}</td>
                    <td className={`num delta ${deltaClass(row.vsHouse)}`}>
                      {signedCompact(row.vsHouse)}
                    </td>
                    <td>
                      <span className={`status lens-${row.lens}`}>{lensLabel(row.lens)}</span>
                    </td>
                    <td className="num">{row.at ? whenFmt.format(new Date(row.at)) : '—'}</td>
                    <td>
                      {renderLineActions({
                        id: row.item,
                        dept: row.dept,
                        label: row.label,
                        nep: row.nep,
                        house: row.house,
                        senate: row.senate,
                        bgDecided: row.bgDecided,
                        bgValue: row.bgValue,
                        localDecided: true,
                        ourValue: row.value,
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="panel">
        <h2>BetterGov approved changes</h2>
        <div className="filters">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search label, department, item id…"
            aria-label="Search approved changes"
          />
          <label>
            Department
            <select
              value={dept}
              onChange={(e) => {
                setDept(e.target.value)
                if (e.target.value) setDrillId(e.target.value)
              }}
              aria-label="Filter by department"
            >
              <option value="">All departments</option>
              {departments.map((slug) => (
                <option key={slug} value={slug}>{formatDept(slug)}</option>
              ))}
            </select>
          </label>
          <label>
            Focus
            <select value={focus} onChange={(e) => setFocus(e.target.value)} aria-label="Focus filter">
              <option value="all">All approved</option>
              <option value="increases">Increases vs House</option>
              <option value="decreases">Decreases vs House</option>
              <option value="oob">Out of bounds</option>
              <option value="above">Above bounds</option>
              <option value="below">Below bounds</option>
            </select>
          </label>
        </div>

        <p className="result-count" aria-live="polite">
          Showing {countFmt.format(filtered.length)} of {countFmt.format(dept ? approved.filter((r) => r.dept === dept).length : approved.length)} approved items
          {focus !== 'all' ? ` · focus: ${
            focus === 'oob' ? 'out of bounds'
              : focus === 'above' ? 'above bounds'
                : focus === 'below' ? 'below bounds'
                  : focus
          }` : ''}
          {filtered.length ? ` · table net vs House ${signedCompact(tableNetHouse)} · vs Senate ${signedCompact(tableNetSenate)}` : ''}
        </p>

        <div className="tablewrap" tabIndex={0} role="region" aria-label="Approved bicam changes">
          {filtered.length === 0 ? (
            <div className="empty">No approved changes match the filters.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th scope="col" onClick={() => toggleSort('deptLabel', sort, setSort)}>Department{sortMark('deptLabel', sort)}</th>
                  <th scope="col" onClick={() => toggleSort('label', sort, setSort)}>Item{sortMark('label', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('nep', sort, setSort)}>NEP{sortMark('nep', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('house', sort, setSort)}>House{sortMark('house', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('senate', sort, setSort)}>Senate{sortMark('senate', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('value', sort, setSort)}>Bicam{sortMark('value', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('vsHouse', sort, setSort)}>vs House{sortMark('vsHouse', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('overshoot', sort, setSort)}>Bounds{sortMark('overshoot', sort)}</th>
                  <th scope="col" className="num" onClick={() => toggleSort('at', sort, setSort)}>Approved{sortMark('at', sort)}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={`${row.item}-${row.seq}`} className={row.outOfBounds ? 'oob-row' : undefined}>
                    <td>
                      <button type="button" className="dept-chip linkish" onClick={() => openDrill(row.dept)}>
                        {row.deptLabel}
                      </button>
                    </td>
                    <td>
                      <div className="item-label">{row.label}</div>
                      <div className="item-meta">
                        {row.item} · seq {row.seq}
                        {row.outOfBounds && (
                          <span className="oob-flag">
                            {' '}· outside [{compact(row.boundLo)}–{compact(row.boundHi)}]
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="num" title={pesos.format(row.nep ?? 0)}>{compact(row.nep)}</td>
                    <td className="num" title={pesos.format(row.house ?? 0)}>{compact(row.house)}</td>
                    <td className="num" title={pesos.format(row.senate ?? 0)}>{compact(row.senate)}</td>
                    <td className="num" title={pesos.format(row.value ?? 0)}>{compact(row.value)}</td>
                    <td className={`num delta ${deltaClass(row.vsHouse)}`}>
                      {signedCompact(row.vsHouse)}
                    </td>
                    <td className={`num ${row.outOfBounds ? 'oob-cell' : 'delta flat'}`}>
                      {row.outOfBounds
                        ? `${row.overshoot > 0 ? 'above' : 'below'} ${signedCompact(row.overshoot)}`
                        : 'in range'}
                    </td>
                    <td className="num">{row.at ? whenFmt.format(new Date(row.at)) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <p className="source-note">
          Our approvals use <code>/api/local-bicam/approvals</code> when available (Vite dev or the VPS sidecar),
          else browser storage; export/import always works.
          Reference API: <a href={LIVE_API} target="_blank" rel="noopener noreferrer">{LIVE_API}</a>,
          {' '}<a href={`${LIVE_API}/changes`} target="_blank" rel="noopener noreferrer">/changes</a>,
          {' '}<a href={DOCS_BICAM} target="_blank" rel="noopener noreferrer">docs</a>.
          {source ? ` · via ${source}` : null}.
        </p>
      </section>
    </main>
  </>
}

createRoot(document.getElementById('app')).render(<Bicam />)
