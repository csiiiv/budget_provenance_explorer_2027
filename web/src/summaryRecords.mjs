import { attachSecondReading, classifyFmrSecondReading } from './fmrSecondReading.mjs'
import { attachNiaSecondReading, classifyNiaSecondReading } from './niaSecondReading.mjs'
import { attachDpwhSecondReading, classifyHouseSecondReading, dpwhOperations } from './dpwhSecondReading.mjs'

async function load(path) {
  const response = await fetch('./data/' + path)
  if (!response.ok) throw new Error('Unable to load ' + path)
  return response.json()
}

export async function loadProgram(program) {
  const [ledger, annex] = await Promise.all([
    load(program === 'fmr' ? 'fmr/projects.json' : program + '.json'),
    load(program === 'dpwh' ? 'dpwh-senate-second-reading.json' : program + '/senate-second-reading.json'),
  ])
  const options = { includeOrphans: true }
  if (program === 'dpwh') {
    const { default: audit } = await import('./dpwhSecondReadingReference.json')
    const reference = audit.annexSha256 === annex.metadata.source_pdf_sha256 ? audit : null
    return {
      operations: dpwhOperations(annex),
      chains: attachDpwhSecondReading(ledger.chains, annex.projects, reference?.restorations, reference),
    }
  }
  const chains = program === 'nia'
    ? attachNiaSecondReading(ledger.chains, annex, options)
    : attachSecondReading({ projects: ledger, secondReading: annex }, options)
  return { chains, annex, sources: ledger.agency_sources }
}

export const classifiers = {
  dpwh: classifyHouseSecondReading,
  fmr: classifyFmrSecondReading,
  nia: classifyNiaSecondReading,
}
