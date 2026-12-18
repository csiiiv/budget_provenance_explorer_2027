/** Manual review marks on FMR second-reading validation annex rows.
 *
 * Used while reviewing Senate-funded “needs review” (possible-match) rows and
 * related scopes. Supports:
 *   - flagging a row for follow-up
 *   - confirming a possible match as an attributed match
 *
 * Persists in browser localStorage; optional JSON import/export.
 */

export const STORAGE_KEY = 'fmr-second-reading-flags-v1'
export const SCHEMA_VERSION = 2
export const FLAGS_FILE_NAME = 'fmr-second-reading-flags.json'

export function emptyFlag(rowId = null) {
  return {
    row_id: rowId,
    flagged: false,
    confirmed_match: false,
    confirmed_report_id: null,
    notes: '',
    updated_at: null,
  }
}

export function normalizeFlag(raw, rowId = null) {
  const id = raw?.row_id || rowId || null
  const reportId = typeof raw?.confirmed_report_id === 'string' && raw.confirmed_report_id
    ? raw.confirmed_report_id
    : null
  const confirmed = Boolean(raw?.confirmed_match) && Boolean(reportId)
  return {
    row_id: id,
    flagged: Boolean(raw?.flagged),
    confirmed_match: confirmed,
    confirmed_report_id: confirmed ? reportId : null,
    notes: typeof raw?.notes === 'string' ? raw.notes : '',
    updated_at: typeof raw?.updated_at === 'string' ? raw.updated_at : null,
  }
}

export function isFlagged(flag) {
  return Boolean(flag?.flagged)
}

export function isConfirmedMatch(flag) {
  return Boolean(flag?.confirmed_match && flag?.confirmed_report_id)
}

export function hasReviewMark(flag) {
  const normalized = normalizeFlag(flag)
  return normalized.flagged || normalized.confirmed_match || Boolean(normalized.notes)
}

export function parseFlagStore(raw) {
  if (!raw || typeof raw !== 'object') return new Map()
  const entries = raw.flags && typeof raw.flags === 'object' ? raw.flags : raw
  const map = new Map()
  for (const [id, value] of Object.entries(entries || {})) {
    if (!id) continue
    const flag = normalizeFlag(value, id)
    if (!hasReviewMark(flag)) continue
    map.set(id, flag)
  }
  return map
}

export function serializeFlagStore(map) {
  const flags = {}
  for (const [id, flag] of map) {
    const normalized = normalizeFlag(flag, id)
    if (!hasReviewMark(normalized)) continue
    flags[id] = normalized
  }
  return {
    schema_version: SCHEMA_VERSION,
    kind: 'fmr_second_reading_flags',
    exported_at: new Date().toISOString(),
    flags,
  }
}

export function loadFlagStore(storage = globalThis.localStorage) {
  try {
    const text = storage?.getItem?.(STORAGE_KEY)
    if (!text) return new Map()
    return parseFlagStore(JSON.parse(text))
  } catch {
    return new Map()
  }
}

export function saveFlagStore(map, storage = globalThis.localStorage) {
  const payload = serializeFlagStore(map)
  try {
    storage?.setItem?.(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Quota or private-mode failures should not break the UI.
  }
  return payload
}

export function upsertFlag(map, rowId, patch) {
  const next = new Map(map)
  const current = normalizeFlag(next.get(rowId), rowId)
  const merged = normalizeFlag({
    ...current,
    ...patch,
    row_id: rowId,
    updated_at: new Date().toISOString(),
  }, rowId)
  if (!hasReviewMark(merged)) next.delete(rowId)
  else next.set(rowId, merged)
  return next
}

export function preferFlag(preferred, other) {
  const a = normalizeFlag(preferred)
  const b = normalizeFlag(other)
  if (!hasReviewMark(b)) return a
  if (!hasReviewMark(a)) return b
  const aTime = Date.parse(a.updated_at || '') || 0
  const bTime = Date.parse(b.updated_at || '') || 0
  return bTime > aTime ? b : a
}

export function mergeFlagStores(base, overlay) {
  const next = new Map()
  for (const [id, flag] of base || []) next.set(id, normalizeFlag(flag, id))
  for (const [id, flag] of overlay || []) {
    next.set(id, preferFlag(normalizeFlag(flag, id), next.get(id)))
  }
  return next
}
