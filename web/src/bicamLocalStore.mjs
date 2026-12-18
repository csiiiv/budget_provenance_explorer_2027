/** Local bicam approvals — disk via local server when available, else localStorage. */

import { chamberBounds } from './bicamData.mjs'

export const LOCAL_STORE_KEY = 'provenance-bicam-local-approvals-2027'
export const LOCAL_STORE_VERSION = 1
export const APPROVALS_API = '/api/local-bicam/approvals'

let backend = 'unknown' // 'server' | 'browser' | 'unknown'
let persistTimer = null
let persistChain = Promise.resolve()

export function getApprovalsBackend() {
  return backend
}

export function emptyLocalStore() {
  return {
    version: LOCAL_STORE_VERSION,
    updatedAt: null,
    approvals: {},
  }
}

function normalizeClientStore(parsed) {
  if (!parsed || typeof parsed !== 'object' || typeof parsed.approvals !== 'object') {
    return emptyLocalStore()
  }
  return {
    version: LOCAL_STORE_VERSION,
    updatedAt: parsed.updatedAt || null,
    approvals: parsed.approvals || {},
  }
}

export function loadLocalStore() {
  try {
    const raw = localStorage.getItem(LOCAL_STORE_KEY)
    if (!raw) return emptyLocalStore()
    return normalizeClientStore(JSON.parse(raw))
  } catch {
    return emptyLocalStore()
  }
}

function writeBrowser(store) {
  const next = {
    version: LOCAL_STORE_VERSION,
    updatedAt: store.updatedAt || new Date().toISOString(),
    approvals: store.approvals || {},
  }
  localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(next))
  return next
}

async function putServer(store) {
  const response = await fetch(APPROVALS_API, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      version: LOCAL_STORE_VERSION,
      updatedAt: store.updatedAt,
      approvals: store.approvals || {},
    }),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const saved = normalizeClientStore(await response.json())
  backend = 'server'
  return saved
}

function queueServerPersist(store) {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    persistTimer = null
    persistChain = persistChain
      .catch(() => {})
      .then(async () => {
        try {
          const saved = await putServer(store)
          writeBrowser(saved)
        } catch {
          if (backend === 'server') backend = 'browser'
        }
      })
  }, 150)
}

/** Sync write to localStorage; also queues a disk write when the local API is up. */
export function saveLocalStore(store) {
  const next = writeBrowser({
    ...store,
    updatedAt: new Date().toISOString(),
  })
  queueServerPersist(next)
  return next
}

/**
 * Prefer the local disk server when `npm run dev` (or the standalone approvals
 * server) is running. Falls back to browser storage and will push browser data
 * up if the server file is empty/older.
 */
export async function hydrateLocalStore() {
  const browser = loadLocalStore()
  try {
    const response = await fetch(APPROVALS_API, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const server = normalizeClientStore(await response.json())
    backend = 'server'

    const browserCount = Object.keys(browser.approvals || {}).length
    const serverCount = Object.keys(server.approvals || {}).length
    const browserAt = browser.updatedAt ? Date.parse(browser.updatedAt) : 0
    const serverAt = server.updatedAt ? Date.parse(server.updatedAt) : 0

    let chosen = server
    if (serverCount === 0 && browserCount > 0) chosen = browser
    else if (browserCount > 0 && browserAt > serverAt) chosen = browser

    if (chosen === browser) {
      chosen = await putServer(browser)
    }
    return { store: writeBrowser(chosen), backend }
  } catch {
    backend = 'browser'
    return { store: browser, backend }
  }
}

export function approvalsMap(store) {
  return new Map(Object.entries(store?.approvals || {}))
}

export function upsertApproval(store, draft) {
  const approvals = { ...store.approvals }
  approvals[draft.item] = {
    item: draft.item,
    dept: draft.dept,
    label: draft.label || null,
    value: Number(draft.value) || 0,
    nep: draft.nep ?? null,
    house: draft.house ?? null,
    senate: draft.senate ?? null,
    approved: 1,
    note: draft.note || null,
    basis: draft.basis || 'custom',
    at: new Date().toISOString(),
  }
  return saveLocalStore({ ...store, approvals })
}

export function clearApproval(store, itemId) {
  const approvals = { ...store.approvals }
  delete approvals[itemId]
  return saveLocalStore({ ...store, approvals })
}

export function importLocalStore(payload) {
  const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload
  if (!parsed || typeof parsed.approvals !== 'object') {
    throw new Error('Invalid local approvals file')
  }
  return saveLocalStore({
    version: LOCAL_STORE_VERSION,
    updatedAt: parsed.updatedAt || new Date().toISOString(),
    approvals: parsed.approvals,
  })
}

export function exportLocalStore(store) {
  return JSON.stringify({
    version: LOCAL_STORE_VERSION,
    updatedAt: store.updatedAt || new Date().toISOString(),
    approvals: store.approvals || {},
  }, null, 2)
}

export function downloadLocalStore(store, filename = 'bicam-local-approvals-2027.json') {
  const blob = new Blob([exportLocalStore(store)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Attach our tracker + BetterGov reference onto flattened department lines. */
export function attachLenses(lines, localById, bettergovById) {
  return lines.map((line) => {
    const local = line.id ? localById.get(line.id) : null
    const bg = line.id ? bettergovById.get(line.id) : null
    const localDecided = Boolean(local?.approved === 1)
    // Trust the changes feed only — cached department trees may have stale apiDecided.
    const bgDecided = Boolean(bg?.decided || bg?.approved === 1)

    const house = line.house ?? 0
    const senate = line.senate ?? 0
    const nep = line.nep ?? 0

    const ourValue = localDecided ? (local.value ?? 0) : house
    const bgValue = bgDecided ? (bg?.value ?? 0) : house

    const { lo, hi } = chamberBounds(house, senate)
    const ourOutOfBounds = localDecided && (ourValue < lo || ourValue > hi)
    const bgOutOfBounds = bgDecided && (bgValue < lo || bgValue > hi)

    let lens = 'neither'
    if (localDecided && bgDecided) {
      lens = ourValue === bgValue ? 'match' : 'differ'
    } else if (localDecided) lens = 'local-only'
    else if (bgDecided) lens = 'bg-only'

    return {
      ...line,
      house,
      senate,
      nep,
      localDecided,
      local,
      ourValue,
      ourPending: !localDecided,
      ourVsHouse: ourValue - house,
      ourVsSenate: ourValue - senate,
      ourOutOfBounds,
      ourOvershoot: ourOutOfBounds ? (ourValue > hi ? ourValue - hi : ourValue - lo) : 0,
      bgDecided,
      bg,
      bgValue,
      bgPending: !bgDecided,
      bgVsHouse: bgValue - house,
      bgSeq: bg?.seq ?? null,
      bgAt: bg?.at ?? null,
      bgOutOfBounds,
      lens,
      vsBg: ourValue - bgValue,
      boundLo: lo,
      boundHi: hi,
      decided: localDecided,
      pending: !localDecided,
      value: ourValue,
      outOfBounds: ourOutOfBounds,
      overshoot: ourOutOfBounds ? (ourValue > hi ? ourValue - hi : ourValue - lo) : 0,
      vsHouse: ourValue - house,
      vsSenate: ourValue - senate,
    }
  })
}

export function localDecisionsList(store) {
  return Object.values(store?.approvals || {})
    .filter((entry) => entry.approved === 1)
    .map((entry) => ({
      ...entry,
      item: entry.item,
      decided: true,
      approved: 1,
      vsHouse: null,
    }))
}

export function summarizeLens(rows) {
  let localDecided = 0
  let bgDecided = 0
  let match = 0
  let differ = 0
  let localOnly = 0
  let bgOnly = 0
  let neither = 0
  let ourBicam = 0
  let bgBicam = 0
  let ourOutOfBounds = 0
  let disagree = 0
  for (const row of rows) {
    ourBicam += row.ourValue ?? 0
    bgBicam += row.bgValue ?? 0
    if (row.house !== row.senate) disagree += 1
    if (row.ourOutOfBounds) ourOutOfBounds += 1
    if (row.localDecided) localDecided += 1
    if (row.bgDecided) bgDecided += 1
    if (row.lens === 'match') match += 1
    else if (row.lens === 'differ') differ += 1
    else if (row.lens === 'local-only') localOnly += 1
    else if (row.lens === 'bg-only') bgOnly += 1
    else neither += 1
  }
  return {
    lines: rows.length,
    localDecided,
    bgDecided,
    match,
    differ,
    localOnly,
    bgOnly,
    neither,
    ourBicam,
    bgBicam,
    ourOutOfBounds,
    disagree,
    pending: rows.length - localDecided,
  }
}
