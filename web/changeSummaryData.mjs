import { houseSummary, allocationStages } from './src/allocationStages.mjs'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { attachDpwhSecondReading, classifyHouseSecondReading, dpwhOperations, summarizeHouseSecondReading } from './src/dpwhSecondReading.mjs'
import { attachSecondReading, classifyFmrSecondReading, fmrSecondReadingCategories, summarizeFmrSecondReading } from './src/fmrSecondReading.mjs'
import { attachNiaSecondReading, classifyNiaSecondReading, niaSecondReadingCategories, summarizeNiaSecondReading } from './src/niaSecondReading.mjs'

function movements(chains, classify, operations) {
  let increases = 0
  let decreases = 0
  for (const chain of chains) {
    const key = classify(chain, operations)
    if (!key) continue
    const { house, senate } = allocationStages(chain, key)
    increases += Math.max(0, senate - house)
    decreases += Math.max(0, house - senate)
  }
  return { increases, decreases }
}

function dpwhSummary(read) {
  const ledger = read('public/data/dpwh.json')
  const annex = read('public/data/dpwh-senate-second-reading.json')
  const audit = read('src/dpwhSecondReadingReference.json')
  const reference = audit.annexSha256 === annex.metadata.source_pdf_sha256 ? audit : null
  const chains = attachDpwhSecondReading(ledger.chains, annex.projects, reference?.restorations, reference)
  const operations = dpwhOperations(annex)
  return {
    ...movements(chains, classifyHouseSecondReading, operations),
    houseStatuses: houseSummary(ledger.chains),
    name: 'DPWH', scope: 'Operations · A-5', prefix: 'dpwh',
    house: operations.control.gab_php, scr: ledger.budget_controls.operations.senate_php,
    senate: operations.control.sv_php, statuses: summarizeHouseSecondReading(chains, operations),
  }
}

function agencySummary(read, program) {
  const nia = program === 'nia'
  const annex = read('public/data/' + program + '/senate-second-reading.json')
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const options = { includeOrphans: true }
  const source = nia ? read('public/data/nia.json').chains : read('public/data/fmr/projects.json')
  // The FMR web ledger rounds millions to three decimals. Preserve exact
  // source pesos for the small number of rows affected by rounding.
  const precise = {}
  if (!nia) {
    for (const line of read('../data_formalization/data/ledger/fmr.jsonl').trim().split('\n')) {
      const { type, subject, payload } = JSON.parse(line)
      if (type === 'line.observed' && /^(nep_fmr|ib):/.test(subject) && payload.amount_php % 1000) {
        precise[subject] = payload.amount_php
      }
    }
  }
  const chains = nia ? attachNiaSecondReading(source, annex, options)
    : attachSecondReading({ projects: source, secondReading: annex }, options)
  const statuses = nia ? summarizeNiaSecondReading(chains) : summarizeFmrSecondReading(chains)
  return {
    ...movements(chains, nia ? classifyNiaSecondReading : classifyFmrSecondReading),
    houseStatuses: houseSummary(source, precise), precise,
    name: program.toUpperCase(), scope: nia ? 'Irrigation · A-4' : 'Farm-to-market roads · A-1',
    prefix: nia ? 'nia' : 'FMR', house: grand.gab, scr: annex.committee_report.national.amount_php,
    senate: grand.sv, statuses,
  }
}

export function changeSummary(watch = () => {}) {
  function read(path) {
    const file = fileURLToPath(new URL(path, import.meta.url))
    watch(file)
    const text = readFileSync(file, 'utf8')
    return path.endsWith('.jsonl') ? text : JSON.parse(text)
  }
  return {
    programs: [dpwhSummary(read), agencySummary(read, 'fmr'), agencySummary(read, 'nia')],
    categories: [...new Map([...fmrSecondReadingCategories, ...niaSecondReadingCategories]
      .map(({ key, label }) => [key, { key, label }])).values()],
  }
}

export default function changeSummaryData() {
  const id = 'virtual:change-summary'
  return {
    name: 'change-summary-data',
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    load(source) {
      if (source !== '\0' + id) return
      const data = changeSummary(file => this.addWatchFile(file))
      return 'export default ' + JSON.stringify(data)
    },
  }
}
