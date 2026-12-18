/** BetterGov Live Bicam FY2027 — public /api/v1/bicam/2027 (+ enrichment). */

export const FY = 2027
export const LIVE_SITE = `https://budget.bettergov.ph/bicam/${FY}/`
export const DOCS_BICAM = 'https://budget.bettergov.ph/docs#bicam'
export const API_ORIGIN = 'https://budget.bettergov.ph'
/** Merged in PR #147; production may lag — preview stays as fallback. */
export const API_PREVIEW_ORIGIN = 'https://bicam-api-budget.bettergov.workers.dev'
export const V1_PATH = `/api/v1/bicam/${FY}`
export const LIVE_API = `${API_ORIGIN}${V1_PATH}`
export const LOCAL_OVERVIEW = './data/bicam/2027-overview.json'
export const LOCAL_CHANGES = './data/bicam/2027-changes.json'
export const LOCAL_HIERARCHY = './data/bicam/2027-hierarchy.json'
export const POLL_MS = 10000
export const DEPT_PAGE = 5000
export const CHANGES_PAGE = 1000

export const EXPENSE = { 0: '', 1: 'PS', 2: 'MOOE', 3: 'FinEx', 6: 'CO' }

const API_ORIGINS = [API_ORIGIN, API_PREVIEW_ORIGIN]
let preferredOrigin = null

export function formatDept(slug) {
  if (!slug) return '—'
  return slug
    .split('-')
    .map((part) => {
      if (['of', 'and', 'the', 'to', 'on'].includes(part)) return part
      if (['dpwh', 'nia', 'doh', 'da', 'doj', 'dilg', 'dof', 'dti', 'dot', 'dost', 'dar', 'dict', 'dhsud', 'csc', 'coa', 'chr'].includes(part)) {
        return part.toUpperCase()
      }
      return part.charAt(0).toUpperCase() + part.slice(1)
    })
    .join(' ')
    .replace(/^./, (c) => c.toUpperCase())
}

export function chamberBounds(house, senate) {
  const lo = Math.min(house ?? 0, senate ?? 0)
  const hi = Math.max(house ?? 0, senate ?? 0)
  return { lo, hi, disagree: (house ?? 0) !== (senate ?? 0) }
}

export function enrichDecision(entry) {
  const value = entry.value ?? 0
  const house = entry.house ?? 0
  const senate = entry.senate ?? 0
  const { lo, hi, disagree } = chamberBounds(house, senate)
  const outOfBounds = value < lo || value > hi
  const overshoot = outOfBounds ? (value > hi ? value - hi : value - lo) : 0
  return {
    ...entry,
    label: entry.label || entry.item,
    vsNep: value - (entry.nep ?? 0),
    vsHouse: value - house,
    vsSenate: value - senate,
    boundLo: lo,
    boundHi: hi,
    chambersDisagree: disagree,
    outOfBounds,
    overshoot,
    deptLabel: entry.deptLabel || formatDept(entry.dept),
    decided: entry.approved === 1,
  }
}

function pesosFields(row) {
  return {
    nep: row.nep_php ?? row.nep ?? 0,
    house: row.house_php ?? row.house ?? 0,
    senate: row.senate_php ?? row.senate ?? 0,
    value: row.bicam_php ?? row.value ?? 0,
  }
}

/** Normalize a /changes row into our decision shape. */
export function normalizeChange(entry) {
  const amounts = pesosFields(entry)
  const change = entry.change || (entry.approved === 1 ? 'decided' : 'withdrawn')
  return {
    item: entry.item_id || entry.item,
    dept: entry.department_id || entry.dept,
    deptLabel: entry.department || formatDept(entry.department_id || entry.dept),
    label: entry.what || entry.label || entry.item_id || entry.item,
    ...amounts,
    seq: entry.seq ?? 0,
    at: entry.at || null,
    change,
    approved: change === 'decided' ? 1 : 0,
    previous: entry.previous_decision_php ?? null,
    url: entry.url || null,
  }
}

/** Collapse change log → current decided lines (withdrawals remove). */
export function decisionsFromChanges(entries) {
  const latest = new Map()
  for (const raw of [...entries].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
    const entry = raw.item && raw.approved != null ? raw : normalizeChange(raw)
    if (!entry.item) continue
    if (entry.change === 'withdrawn' || entry.approved !== 1) latest.delete(entry.item)
    else latest.set(entry.item, entry)
  }
  return [...latest.values()].map(enrichDecision).sort((a, b) => b.seq - a.seq)
}

/** @deprecated prefer decisionsFromChanges — kept for older call sites */
export function decisionsFromState(state) {
  if (Array.isArray(state?.changes)) return decisionsFromChanges(state.changes)
  const items = (state?.items || []).filter((entry) => entry.approved === 1)
  return items.map(enrichDecision).sort((a, b) => b.seq - a.seq)
}

export function decisionsFromLog(entries) {
  return decisionsFromChanges(entries)
}

export function summarizeMotion(rows) {
  let increases = 0
  let decreases = 0
  let unchanged = 0
  let increasePesos = 0
  let decreasePesos = 0
  let outOfBounds = 0
  let outAbove = 0
  let outBelow = 0
  let overshootPesos = 0
  for (const row of rows) {
    if (row.vsHouse > 0) {
      increases += 1
      increasePesos += row.vsHouse
    } else if (row.vsHouse < 0) {
      decreases += 1
      decreasePesos += row.vsHouse
    } else unchanged += 1
    if (row.outOfBounds) {
      outOfBounds += 1
      overshootPesos += row.overshoot
      if (row.overshoot > 0) outAbove += 1
      else outBelow += 1
    }
  }
  return {
    increases, decreases, unchanged, increasePesos, decreasePesos,
    outOfBounds, outAbove, outBelow, overshootPesos,
  }
}

export function programmedTotals(overview, decisions) {
  const programmed = overview?.totals?.programmed || { nep: 0, house: 0, senate: 0 }
  const nep = programmed.nep ?? 0
  const house = programmed.house ?? 0
  const senate = programmed.senate ?? 0
  const cap = overview?.cap ?? nep
  const bicam = programmed.bicam != null
    ? programmed.bicam
    : house + decisions.reduce((sum, row) => sum + row.vsHouse, 0)
  const vsHouse = bicam - house
  return {
    nep,
    house,
    senate,
    bicam,
    overCeiling: bicam - cap,
    cap,
    decided: overview?.decided?.lines ?? decisions.length,
    vsHouse,
  }
}

async function fetchJson(url, { headers } = {}) {
  const response = await fetch(url, {
    cache: 'no-store',
    headers: {
      accept: 'application/json',
      'user-agent': 'provenance-explorers-bicam',
      ...headers,
    },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
  return response.json()
}

async function fetchV1(path) {
  const origins = preferredOrigin
    ? [preferredOrigin, ...API_ORIGINS.filter((o) => o !== preferredOrigin)]
    : API_ORIGINS
  let lastError
  for (const origin of origins) {
    try {
      const data = await fetchJson(`${origin}${V1_PATH}${path}`)
      preferredOrigin = origin
      return { data, source: `${origin}${V1_PATH}${path}`, origin }
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error(`Unable to load ${V1_PATH}${path}`)
}

function normalizeOverview(payload) {
  const meta = payload.meta || {}
  const data = payload.data || payload
  const programmed = data.totals?.programmed || {}
  const unprogrammed = data.totals?.unprogrammed || {}
  const ceiling = data.totals?.ceiling || {}
  return {
    title: data.title,
    summary: data.summary,
    rules: data.rules,
    totals: {
      programmed: {
        nep: programmed.nep_php ?? 0,
        house: programmed.house_php ?? 0,
        senate: programmed.senate_php ?? 0,
        bicam: programmed.bicam_php ?? 0,
      },
      unprogrammed: {
        nep: unprogrammed.nep_php ?? 0,
        house: unprogrammed.house_php ?? 0,
        senate: unprogrammed.senate_php ?? 0,
        bicam: unprogrammed.bicam_php ?? 0,
      },
      ceiling,
    },
    cap: ceiling.nep_programmed_php ?? programmed.nep_php ?? 0,
    decided: data.decided || { lines: 0, last_decision_at: null },
    depts: (data.departments || []).map((d) => ({
      id: d.id,
      roman: d.roman,
      name: d.name,
      volume: d.volume,
      nep: d.nep_php ?? 0,
      house: d.house_php ?? 0,
      senate: d.senate_php ?? 0,
      bicam: d.bicam_php ?? 0,
      vsHouse: d.bicam_minus_house_php ?? 0,
      vsSenate: d.bicam_minus_senate_php ?? 0,
      decided: d.decided ?? 0,
      lines: null,
      url: d.url,
      api_url: d.api_url,
    })),
    annexes: data.annexes || [],
    links: data.links || {},
    meta,
    lastDecisionAt: meta.last_decision_at || data.decided?.last_decision_at || null,
  }
}

export function normalizeDeptRow(row, dept) {
  const headings = Array.isArray(row.headings) ? row.headings : []
  const labelParts = [row.agency, ...headings, row.expense_class].filter(Boolean)
  return {
    id: row.id,
    kind: row.kind || 'line',
    label: labelParts.join(' › ') || row.id,
    nep: row.nep_php ?? 0,
    house: row.house_php ?? 0,
    senate: row.senate_php ?? 0,
    expense: row.expense_class || '',
    agency: row.agency || null,
    headings,
    pdf_pages: row.pdf_pages || null,
    only_in: row.only_in ?? null,
    // BetterGov already embeds standing bicam on each row
    apiBicam: row.bicam_php ?? 0,
    apiDecided: Boolean(row.decided),
    apiDecidedAt: row.decided_at || null,
    dept: dept?.id,
    deptName: dept?.name,
    roman: dept?.roman,
  }
}

async function fetchAllChanges({ since = null } = {}) {
  const rows = []
  let cursor = null
  let source = null
  for (;;) {
    const params = new URLSearchParams()
    params.set('limit', String(CHANGES_PAGE))
    if (since != null) params.set('since', String(since))
    if (cursor) params.set('cursor', cursor)
    const { data: payload, source: src } = await fetchV1(`/changes?${params}`)
    source = src
    const batch = Array.isArray(payload.data) ? payload.data : []
    rows.push(...batch)
    cursor = payload.next_cursor || null
    if (!cursor || batch.length === 0) break
  }
  return { entries: rows, source }
}

export async function loadOverview() {
  try {
    const { data, source, origin } = await fetchV1('')
    return { data: normalizeOverview(data), source, origin }
  } catch (liveError) {
    try {
      const data = await fetchJson(LOCAL_OVERVIEW)
      return { data: normalizeOverview(data?.data ? data : { data }), source: LOCAL_OVERVIEW }
    } catch {
      throw liveError
    }
  }
}

/** Build a state-like object from the public changes feed. */
export async function loadState() {
  try {
    const changes = await fetchAllChanges()
    const decisions = decisionsFromChanges(changes.entries)
    const seq = changes.entries.reduce((max, row) => Math.max(max, row.seq || 0), 0)
    return {
      data: {
        fy: FY,
        seq,
        entries: changes.entries.length,
        items: decisions,
        changes: changes.entries.map(normalizeChange),
      },
      source: changes.source,
      origin: preferredOrigin,
    }
  } catch (liveError) {
    try {
      const raw = await fetchJson(LOCAL_CHANGES)
      const entries = Array.isArray(raw.data) ? raw.data : (raw.entries || [])
      const decisions = decisionsFromChanges(entries)
      const seq = entries.reduce((max, row) => Math.max(max, row.seq || 0), 0)
      return {
        data: {
          fy: FY,
          seq,
          entries: entries.length,
          items: decisions,
          changes: entries.map(normalizeChange),
        },
        source: LOCAL_CHANGES,
      }
    } catch {
      throw liveError
    }
  }
}

export async function loadLogSince(seq) {
  const { entries, source } = await fetchAllChanges({ since: seq })
  return {
    data: {
      entries: entries.map(normalizeChange),
      since: seq,
    },
    source,
  }
}

async function fetchDeptPages(deptId) {
  const rows = []
  let cursor = null
  let meta = null
  let header = null
  let source = null
  for (;;) {
    const params = new URLSearchParams()
    params.set('limit', String(DEPT_PAGE))
    if (cursor) params.set('cursor', cursor)
    const { data: payload, source: src } = await fetchV1(
      `/departments/${encodeURIComponent(deptId)}?${params}`,
    )
    source = src
    const data = payload.data || {}
    if (!header) {
      header = {
        id: data.id || deptId,
        roman: data.roman,
        name: data.name,
        volume: data.volume,
        nep: data.nep_php ?? 0,
        house: data.house_php ?? 0,
        senate: data.senate_php ?? 0,
        bicam: data.bicam_php ?? 0,
        decided: data.decided ?? 0,
        url: data.url,
      }
      meta = payload.meta
    }
    const batch = Array.isArray(data.rows) ? data.rows : []
    rows.push(...batch)
    cursor = payload.next_cursor || null
    if (!cursor || batch.length === 0) break
  }
  return { header, rows, meta, source }
}

export async function loadDept(deptId) {
  const { header, rows, source } = await fetchDeptPages(deptId)
  const lines = rows.map((row) => normalizeDeptRow(row, header))
  return {
    ...header,
    lines,
    agencies: [],
    source,
  }
}

function hierarchyLineToApp(line, dept) {
  const headings = Array.isArray(line.headings) ? line.headings : []
  const labelParts = [line.agency, ...headings, line.expense].filter(Boolean)
  const label = labelParts.join(' › ') || line.id
  const searchHay = [label, line.id, line.agency, line.expense, ...headings]
    .filter(Boolean).join(' ').toLowerCase()
  return {
    id: line.id,
    kind: 'line',
    label,
    searchHay,
    nep: line.nep ?? 0,
    house: line.house ?? 0,
    senate: line.senate ?? 0,
    expense: line.expense || '',
    agency: line.agency || null,
    headings,
    apiBicam: line.house ?? 0,
    apiDecided: false,
    dept: dept.id,
    deptName: dept.name,
    roman: dept.roman,
  }
}

/**
 * Load the static hierarchy snapshot (labels + NEP/House/Senate).
 * Bicam standing is applied later from the changes log — not stored here.
 */
export async function loadHierarchySnapshot() {
  const data = await fetchJson(LOCAL_HIERARCHY)
  const results = new Map()
  for (const dept of data.depts || []) {
    const bundle = {
      id: dept.id,
      roman: dept.roman,
      name: dept.name,
      volume: dept.volume,
      nep: dept.nep ?? 0,
      house: dept.house ?? 0,
      senate: dept.senate ?? 0,
      lines: [],
      agencies: [],
      source: LOCAL_HIERARCHY,
    }
    const lines = (dept.lines || []).map((line) => hierarchyLineToApp(line, dept))
    bundle.lines = lines.map(({ dept: _d, deptName: _n, roman: _r, ...rest }) => rest)
    results.set(dept.id, { bundle, lines })
  }
  return {
    results,
    meta: {
      generatedAt: data.generatedAt || null,
      deptCount: data.deptCount ?? results.size,
      lineCount: data.lineCount
        ?? [...results.values()].reduce((sum, entry) => sum + entry.lines.length, 0),
      source: LOCAL_HIERARCHY,
    },
  }
}

/** Fetch every department via the public API (paged, max 5k/page). Offline fallback. */
export async function loadAllDepts(deptIds, { concurrency = 3, onProgress } = {}) {
  const ids = [...deptIds]
  const results = new Map()
  const failed = []
  let done = 0
  let lineCount = 0
  const total = ids.length

  async function worker() {
    while (ids.length) {
      const id = ids.shift()
      if (!id) break
      try {
        const bundle = await loadDept(id)
        const lines = (bundle.lines || []).map((line) => ({
          ...line,
          dept: id,
          deptName: bundle.name,
          roman: bundle.roman,
        }))
        results.set(id, { bundle, lines })
        lineCount += lines.length
      } catch (error) {
        failed.push({ id, error: error.message || String(error) })
      }
      done += 1
      onProgress?.({
        done,
        total,
        failed: failed.length,
        id,
        lines: lineCount,
      })
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, Math.max(total, 1)) }, () => worker())
  await Promise.all(workers)
  return { results, failed }
}

/**
 * Nest flattened department lines into agency → headings → expense tree.
 * Bicam standing is NOT baked in — use overlayBicamOnTree with the changes log.
 */
export function buildLineTree(lines) {
  const root = new Map()

  function ensure(map, label) {
    if (!map.has(label)) {
      map.set(label, {
        label,
        children: new Map(),
        leaf: null,
        nep: 0,
        house: 0,
        senate: 0,
        lineCount: 0,
      })
    }
    return map.get(label)
  }

  for (const line of lines || []) {
    const parts = [line.agency, ...(line.headings || []), line.expense || null].filter(Boolean)
    if (!parts.length) parts.push(line.label || line.id || 'Line')

    let map = root
    let node = null
    for (const part of parts) {
      node = ensure(map, part)
      node.nep += line.nep ?? 0
      node.house += line.house ?? 0
      node.senate += line.senate ?? 0
      node.lineCount += 1
      map = node.children
    }
    if (node) node.leaf = line
  }

  function finalize(map) {
    return [...map.values()].map((node) => {
      const children = finalize(node.children)
      const house = node.house
      return {
        label: node.label,
        nep: node.nep,
        house,
        senate: node.senate,
        bicam: house,
        vsHouse: 0,
        decided: 0,
        lineCount: node.lineCount,
        children,
        leaf: children.length ? null : node.leaf,
      }
    })
  }

  return finalize(root)
}

/** Overlay BetterGov decisions onto a static tree (leaves → re-sum branches). */
export function overlayBicamOnTree(nodes, decisionsById) {
  if (!decisionsById?.size) return nodes || []

  function walk(node) {
    if (node.leaf) {
      const bg = node.leaf.id ? decisionsById.get(node.leaf.id) : null
      const bgDecided = Boolean(bg?.decided || bg?.approved === 1)
      const bicam = bgDecided ? (bg.value ?? 0) : (node.house ?? 0)
      return {
        ...node,
        bicam,
        vsHouse: bicam - (node.house ?? 0),
        decided: bgDecided ? 1 : 0,
        children: [],
      }
    }
    const children = (node.children || []).map(walk)
    let bicam = 0
    let decided = 0
    for (const child of children) {
      bicam += child.bicam ?? 0
      decided += child.decided ?? 0
    }
    return {
      ...node,
      children,
      bicam,
      vsHouse: bicam - (node.house ?? 0),
      decided,
    }
  }

  return (nodes || []).map(walk)
}

/**
 * Find matching nodes in a line tree without pruning siblings.
 * Returns keys that matched (and ancestor expand keys for each via pathExpandKeys).
 */
export function matchLineTree(nodes, needle) {
  const matchKeys = []
  if (!needle) return { matchKeys }

  function walk(list, prefix) {
    for (const node of list || []) {
      const key = prefix ? `${prefix}\0${node.label}` : node.label
      const leafHay = node.leaf?.searchHay
        || (node.leaf
          ? [node.leaf.label, node.leaf.id].filter(Boolean).join(' ').toLowerCase()
          : '')
      if (node.label.toLowerCase().includes(needle) || leafHay.includes(needle)) {
        matchKeys.push(key)
      }
      walk(node.children, key)
    }
  }

  walk(nodes, '')
  return { matchKeys }
}

/** Ancestor node keys to expand so `nodeKey` is visible. */
export function pathExpandKeys(nodeKey) {
  if (!nodeKey) return []
  const parts = String(nodeKey).split('\0')
  const keys = []
  for (let i = 1; i < parts.length; i += 1) {
    keys.push(parts.slice(0, i).join('\0'))
  }
  return keys
}


export function summarizeCatalog(joinedRows) {
  let decided = 0
  let pending = 0
  let disagree = 0
  let outOfBounds = 0
  let bicam = 0
  let house = 0
  let senate = 0
  let nep = 0
  for (const row of joinedRows) {
    if (row.decided) decided += 1
    else pending += 1
    if (row.house !== row.senate) disagree += 1
    if (row.outOfBounds) outOfBounds += 1
    bicam += row.value ?? 0
    house += row.house ?? 0
    senate += row.senate ?? 0
    nep += row.nep ?? 0
  }
  return {
    lines: joinedRows.length,
    decided,
    pending,
    disagree,
    outOfBounds,
    bicam,
    house,
    senate,
    nep,
  }
}

/** Flatten legacy asset department trees (offline fallback only). */
export function flattenDeptLines(deptJson) {
  const rows = []

  function pushLine(path, line) {
    const expense = EXPENSE[String(line.e)] || line.e || ''
    rows.push({
      id: line.id,
      kind: 'line',
      label: [...path, expense].filter(Boolean).join(' › '),
      nep: line.n ?? 0,
      house: line.h ?? 0,
      senate: line.s ?? 0,
      expense: String(line.e ?? ''),
    })
  }

  function walk(node, path) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node.x)) {
      for (const line of node.x) pushLine(path, line)
    }
    if (typeof node.t === 'string' && (node.n != null || node.h != null || node.s != null)) {
      rows.push({
        id: node.id || null,
        kind: 'project',
        label: [...path, node.t].filter(Boolean).join(' › '),
        nep: node.n ?? 0,
        house: node.h ?? 0,
        senate: node.s ?? 0,
        expense: '',
      })
    }
    if (Array.isArray(node.c)) {
      for (const child of node.c) {
        const next = child.l ? [...path, child.l] : path
        walk(child, next)
      }
    }
  }

  for (const agency of deptJson.agencies || []) {
    walk({ c: agency.tree || [] }, [agency.name].filter(Boolean))
  }
  return rows
}

export function joinDeptWithDecisions(lines, decisionsById) {
  return lines.map((line) => {
    const decision = line.id ? decisionsById.get(line.id) : null
    const decided = Boolean(decision?.decided) || Boolean(line.apiDecided)
    const value = decided
      ? (decision?.value ?? line.apiBicam ?? 0)
      : (line.house ?? 0)
    const house = line.house ?? 0
    const senate = line.senate ?? 0
    const nep = line.nep ?? 0
    const { lo, hi } = chamberBounds(house, senate)
    const outOfBounds = decided && (value < lo || value > hi)
    return {
      ...line,
      decided,
      pending: !decided,
      value,
      nep,
      house,
      senate,
      vsHouse: value - house,
      vsSenate: value - senate,
      outOfBounds,
      overshoot: outOfBounds ? (value > hi ? value - hi : value - lo) : 0,
      boundLo: lo,
      boundHi: hi,
      seq: decision?.seq ?? null,
      at: decision?.at ?? line.apiDecidedAt ?? null,
    }
  })
}
