#!/usr/bin/env node
/**
 * Snapshot static bicam hierarchy: labels + NEP / House / Senate only.
 *
 * Bicam decisions are live (changes log) and are NOT stored here.
 *
 * Usage: node ./scripts/snapshot-bicam-hierarchy.mjs
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FY = 2027
const ORIGINS = [
  'https://budget.bettergov.ph',
  'https://bicam-api-budget.bettergov.workers.dev',
]
const V1 = `/api/v1/bicam/${FY}`
const DEPT_PAGE = 5000
const CONCURRENCY = 4
const OUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '../public/data/bicam/2027-hierarchy.json',
)

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'provenance-explorers-bicam-hierarchy-snapshot',
    },
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
  return response.json()
}

async function fetchV1(path) {
  let lastError
  for (const origin of ORIGINS) {
    try {
      return await fetchJson(`${origin}${V1}${path}`)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError ?? new Error(`Unable to load ${path}`)
}

function slimLine(row) {
  return {
    id: row.id,
    agency: row.agency || null,
    headings: Array.isArray(row.headings) ? row.headings : [],
    expense: row.expense_class || '',
    nep: row.nep_php ?? 0,
    house: row.house_php ?? 0,
    senate: row.senate_php ?? 0,
  }
}

async function fetchDept(deptId) {
  const rows = []
  let cursor = null
  let header = null
  for (;;) {
    const params = new URLSearchParams({ limit: String(DEPT_PAGE) })
    if (cursor) params.set('cursor', cursor)
    const payload = await fetchV1(`/departments/${encodeURIComponent(deptId)}?${params}`)
    const data = payload.data || {}
    if (!header) {
      header = {
        id: data.id || deptId,
        roman: data.roman || null,
        name: data.name || deptId,
        volume: data.volume || null,
        nep: data.nep_php ?? 0,
        house: data.house_php ?? 0,
        senate: data.senate_php ?? 0,
      }
    }
    const batch = Array.isArray(data.rows) ? data.rows : []
    rows.push(...batch.map(slimLine))
    cursor = payload.next_cursor || null
    if (!cursor || batch.length === 0) break
  }
  return { ...header, lines: rows }
}

async function main() {
  const overview = await fetchV1('')
  const departments = overview?.data?.departments || []
  if (!departments.length) throw new Error('Overview returned no departments')

  const ids = departments.map((d) => d.id)
  console.log(`[bicam] snapshotting ${ids.length} departments → ${OUT}`)

  const depts = []
  const queue = [...ids]
  let done = 0
  let lineCount = 0

  async function worker() {
    while (queue.length) {
      const id = queue.shift()
      if (!id) break
      const dept = await fetchDept(id)
      depts.push(dept)
      done += 1
      lineCount += dept.lines.length
      console.log(`[bicam] ${done}/${ids.length} ${dept.roman || '?'} ${dept.name} · ${dept.lines.length} lines`)
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, ids.length) }, () => worker()),
  )

  // Keep overview order
  const byId = new Map(depts.map((d) => [d.id, d]))
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean)

  const payload = {
    version: 1,
    fy: FY,
    generatedAt: new Date().toISOString(),
    notice: 'Static hierarchy only (labels + NEP/House/Senate). Bicam standing comes from the changes log.',
    deptCount: ordered.length,
    lineCount,
    depts: ordered,
  }

  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, `${JSON.stringify(payload)}\n`)
  console.log(`[bicam] wrote ${ordered.length} depts · ${lineCount} lines · ${(Buffer.byteLength(JSON.stringify(payload)) / 1e6).toFixed(1)} MB`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
