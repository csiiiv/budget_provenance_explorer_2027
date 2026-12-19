// Use the same chain ownership and annex-only records as FmrMap.
import { readFileSync } from 'node:fs'
import { fmrChains } from '../../web/src/fmrBicam.mjs'
import { coordsPoints } from '../../web/src/fmrCoordinateCoverage.mjs'

const load = name => JSON.parse(readFileSync(new URL(
  `../../web/public/data/fmr/${name}.json`, import.meta.url)))
const secondReading = load('senate-second-reading')
const chains = fmrChains({ projects: load('projects'), secondReading, bicam: load('bicam') }, true)
const index = rows => new Map(rows.map(row => [row.id, row]))
const committee = index(secondReading.committee_report.rows)
const senate = index(secondReading.rows)
const pesos = millions => Math.round(millions * 1e6)

function rowsFor(c) {
  const rows = []
  function add(stage, id, title, amount, lines) {
    if (!title || !(amount > 0)) return
    const points = coordsPoints(lines).filter(p => !p.outsideBounds)
    const start = points.find(p => p.role === 'start')
    const end = points.findLast(p => p.role === 'end')
    const endpoints = start && end ? [start, end].map(p => [p.longitude, p.latitude]) : null
    rows.push({ stage, id, title, amount, endpoints })
  }
  add('NEP', c.nep?.id, c.nep?.title, pesos(c.nep?.amount_m), c.nep?.coords)
  add('House', c.id, c.title, pesos(c.house_m), c.house_coords)
  for (const key of ['da5', 'da12']) {
    const da = c.da_revision?.[key] ?? c[key]
    add(key, da?.ctrl ?? c.da_revision?.ctrl, da?.title, pesos(da?.proposed_m), da?.to_coords)
  }
  for (const [stage, entry, source] of [
    ['SCR', c.committeeAnnex, committee], ['Senate', c.secondReading, senate],
  ]) {
    const row = source.get(entry?.id)
    if (row) add(stage, entry.id, entry.title, entry.sv_php,
      row.senate_coords ?? (!row.senate_title ? row.hb_coords : null))
  }
  add('BICAM', c.bicam?.id, c.bicam?.title, c.bicamRow?.to_php, c.bicam?.toCoords)
  // Preserve standalone SCR records also shown as House restatements,
  // and original DA amounts on records dropped before the proposed list.
  if (!rows.length && c.senate) {
    add("SCR copy", c.senate.id, c.senate.senate_title, pesos(c.senate.sv_m), c.senate.senate_coords)
  }
  if (!rows.length && c.da5) add("DA original", c.da5.ctrl, c.title, pesos(c.da5.from_m), c.da5.from_coords)
  return { chain: c.id, rows }
}
console.log(JSON.stringify(chains.map(rowsFor)))
