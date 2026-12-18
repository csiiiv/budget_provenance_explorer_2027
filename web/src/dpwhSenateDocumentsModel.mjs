// Model for the DPWH Senate second-reading document-coverage page.
//
// The population is House-anchored, mirroring dpwhSecondReading.mjs: House
// third-reading leaves carry their Annex A-5 second-reading amounts (or the
// House amount when A-5 lists no row); NEP restorations and appended A-5
// insertion rows complete the Operations population. Unlisted House control
// totals, NEP-only chains, unlinked committee rows, grouped duplicate House
// rows and non-Operations annex rows are excluded and disclosed. The record
// amounts plus the excluded unlisted House controls reconcile exactly with
// the printed Annex A-5 Operations control.
//
// Key-document coverage merges the HGAB review-set booleans with the OO1/OO2
// amendment Drive-folder inventories: a type counts as found when either the
// review set or a downloaded amendment folder contains it.
import { attachDpwhSecondReading, classifyPrintedReading, dpwhOperations, houseSecondReadingCategories } from './dpwhSecondReading.mjs'
import { classifyDocumentTypes, dpwhKeyDocuments } from './dpwhDocumentTypes.mjs'

const KEY_TYPES = dpwhKeyDocuments.map(([type]) => type)
const CHECKED_FOLDER = new Set(['downloaded', 'empty_folder'])
const normKey = value => (value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export const COVERAGE_BUCKETS = ['none', 'partial', 'complete', 'unchecked']
// NEP-only chains are outside this population by construction, so their
// category column is dropped from the disposition breakdown.
export const DISPOSITION_KEYS = houseSecondReadingCategories.map(({ key }) => key).filter(key => key !== 'nep_only')

const annexRegions = {
  'National Capital Region': 'NCR',
  'Cordillera Administrative Region': 'CAR',
  'Negros Island Region': 'NIR',
  'MIMAROPA Region': 'MIMAROPA',
}

const dispositionLabels = new Map(houseSecondReadingCategories.map(({ key, label }) => [key, label]))

export function secondReadingRegionKey(value) {
  const label = (value ?? '').replace(/^(?:[a-z]|\d+)\.\s+/i, '').trim() || ''
  return annexRegions[label] ?? label
}

export function officeTypeOf(office) {
  const label = (office ?? '').toLowerCase()
  if (/district (?:engineering )?office|\bdeo\b/.test(label)) return 'District engineering office'
  if (label.includes('regional office')) return 'Regional office'
  if (label.includes('central office') || label.includes('bureau proper')) return 'Central / bureau office'
  if (!office) return 'Unspecified office'
  return 'Other implementing office'
}

export function applicableReference(annex, reference) {
  return reference && annex?.metadata?.source_pdf_sha256 === reference.annexSha256 ? reference : null
}

// --- OO1/OO2 amendment workbook evidence ---------------------------------

/** Distinct document types present in one inventory row's downloaded files. */
export function amendmentFileTypes(row) {
  const types = new Set()
  for (const file of row.files ?? []) {
    const evidence = file.document_type_evidence?.types ?? file.document_type_ids ?? classifyDocumentTypes(file.path)
    for (const type of evidence) types.add(type)
  }
  return types
}

function amendedCandidates(row) {
  const provenance = row.dpwh_provenance ?? {}
  const candidates = [...((provenance.amended_project ?? {}).candidates ?? [])]
  const crosswalk = (provenance.csv_match ?? {}).reference
  if (crosswalk) candidates.push(crosswalk)
  return candidates
}

/**
 * Index OO1/OO2 amendment-folder evidence by DPWH chain ID. Each entry keeps
 * the union of document types found in the row's Drive folder plus the
 * workbook rows that attributed it, so the coverage page can both merge the
 * five key-document flags and deep-link into the OO viewers.
 */
export function amendmentChainEvidence(inventories) {
  const map = new Map()
  for (const { id, page, inventory } of inventories) {
    const primaryWorkbook = inventory.workbook
    const rows = [...(inventory.references ?? []), ...(inventory.supplemental_references ?? [])]
    for (const row of rows) {
      const candidates = amendedCandidates(row)
      if (!candidates.length) continue
      const types = amendmentFileTypes(row)
      const isPrimary = (row.workbook ?? primaryWorkbook) === primaryWorkbook
      for (const candidate of candidates) {
        const entry = map.get(candidate.chain_id) ?? { types: new Set(), sources: [] }
        for (const type of types) entry.types.add(type)
        const sourceKey = `${isPrimary ? 'primary' : 'supplemental'}/${row.sheet}/${row.row}`
        if (!entry.sources.some(source => source.key === sourceKey)) {
          entry.sources.push({
            key: sourceKey, inventory: id, page, workbook: row.workbook ?? primaryWorkbook,
            isPrimary, sheet: row.sheet, row: row.row, cell: row.cell ?? null,
            status: row.status ?? null, files: (row.files ?? []).length,
            driveId: row.drive_id ?? null, url: row.url ?? null,
          })
        }
        map.set(candidate.chain_id, entry)
      }
    }
  }
  return map
}

// --- population -----------------------------------------------------------

/** Strip annex letter/number prefixes ("a. ", "1. ", "3.") and collapse space. */
export function stripAnnexPrefix(value) {
  return (value ?? '').replace(/^\s*[a-z0-9]+\.\s+/i, '').replace(/\s+/g, ' ').trim()
}

/**
 * Canonical major-program label for Overview / document grouping.
 * Annex LOCALLY-FUNDED PROJECTS ("Local Program") is the parent of
 * National Building Program; FAP letter prefixes and Convergence casing
 * are normalized onto the House program vocabulary.
 */
/** Annex headings that live under OPERATIONS → LOCALLY-FUNDED PROJECTS. */
function isLocallyFundedHeading(key) {
  return key === 'localprogram'
    || key === 'locallyfundedprojects'
    || key === 'nationalbuildingprogram'
    || key === 'buildingsandotherstructures'
    || key === 'multipurposefacilities'
    || key === 'nationalroads'
    || key === 'nationalroadsandbridges'
    || key === 'publicprivatepartnershipstrategicsupportfundincludingrowsubsidyandvariations'
    || key.startsWith('publicprivatepartnershipstrategicsupportfund')
}

export function canonicalMajorProgram(program) {
  const stripped = stripAnnexPrefix(program)
  const key = normKey(stripped)
  if (!key) return 'Unclassified program'
  if (isLocallyFundedHeading(key)) return 'Local Program'
  if (key === 'convergenceandspecialsupportprogram') {
    return 'CONVERGENCE AND SPECIAL SUPPORT PROGRAM'
  }
  return stripped || 'Unclassified program'
}

/**
 * House VOL I-C prints Convergence leaf controls under combined PAP parents.
 * Map those leaves (and already-canonical siblings) onto the printed parents
 * so Granular PAP rows match the House rollup vocabulary.
 */
const WATER_SUPPLY_PAP = 'Construction/ Rehabilitation of Water Supply/ Septage and Sewerage/ Rain Water Collector Systems'
const PWD_ELDERLY_PAP = 'Construction/Rehabilitation/Improvement of Facilities for Persons with Disabilities (PWD) and Elderlies/Senior Citizens, including Gender-Responsive Facilities'

function canonicalConvergencePap(pap) {
  const key = normKey(stripAnnexPrefix(pap))
  if (!key) return pap
  if (
    key === 'watersupplysystem'
    || key === 'septageandsewerage'
    || key === 'rainwatercollectorsystem'
    || key.startsWith('constructionrehabilitationofwatersupplyseptageandseweragerainwatercollector')
  ) {
    return WATER_SUPPLY_PAP
  }
  if (
    key === 'facilitiesforelderliesseniorcitizen'
    || key === 'facilitiesforpersonswithdisabilitiespwd'
    || key === 'genderresponsivefacilities'
    || key.startsWith('constructionrehabilitationimprovementoffacilitiesforpersonswithdisabilities')
  ) {
    return PWD_ELDERLY_PAP
  }
  return pap
}

function buildHousePapIndex(chains) {
  // Prefer project rows so control rows never win a label; controls only fill
  // labels that no project row carries. Index both PAP and program names so
  // annex headings like "b. Network Development Program" resolve as programs.
  const byPap = new Map()
  const byProgram = new Map()
  for (const pass of [false, true]) {
    for (const chain of chains) {
      const house = chain.house
      if (!house || (house.allocation_kind === 'control') !== pass) continue
      if (house.pap) {
        const papKey = normKey(house.pap)
        if (papKey && !byPap.has(papKey)) byPap.set(papKey, house)
      }
      if (house.program) {
        const programKey = normKey(stripAnnexPrefix(house.program))
        if (programKey && !byProgram.has(programKey)) byProgram.set(programKey, house)
      }
    }
  }
  return { byPap, byProgram }
}

function resolveLabeledPap(label, housePapIndex) {
  const stripped = stripAnnexPrefix(label)
  const fallback = stripped || 'No separate PAP heading'
  const key = normKey(fallback)
  const { byPap, byProgram } = housePapIndex

  const papExact = byPap.get(key)
  if (papExact) {
    return {
      pap: papExact.pap,
      program: canonicalMajorProgram(papExact.program ?? 'Unclassified program'),
    }
  }

  const programExact = byProgram.get(key)
  if (programExact) {
    return {
      pap: 'No separate PAP heading',
      program: canonicalMajorProgram(programExact.program ?? fallback),
    }
  }

  // Local Program / LOCALLY-FUNDED PROJECTS parents National Building and PPP.
  if (isLocallyFundedHeading(key)) {
    if (key === 'nationalroads' || key === 'nationalroadsandbridges') {
      return { program: 'Local Program', pap: 'National Roads' }
    }
    if (key.startsWith('publicprivatepartnershipstrategicsupportfund')) {
      return {
        program: 'Local Program',
        pap: 'Public-Private Partnership Strategic Support Fund (including ROW, Subsidy, and Variations)',
      }
    }
    const leaf = byPap.get(normKey('Multipurpose / Facilities'))
    const pap = key === 'buildingsandotherstructures'
      ? 'Buildings And Other Structures'
      : (leaf?.pap ?? 'Multipurpose / Facilities')
    return { program: 'Local Program', pap }
  }

  const papPrefixes = [...byPap.keys()].filter(candidate => candidate.startsWith(key) || key.startsWith(candidate))
  if (papPrefixes.length === 1) {
    const hit = byPap.get(papPrefixes[0])
    return {
      pap: hit.pap,
      program: canonicalMajorProgram(hit.program ?? 'Unclassified program'),
    }
  }
  const programPrefixes = [...byProgram.keys()].filter(candidate => candidate.startsWith(key) || key.startsWith(candidate))
  if (programPrefixes.length === 1) {
    const hit = byProgram.get(programPrefixes[0])
    return {
      pap: 'No separate PAP heading',
      program: canonicalMajorProgram(hit.program ?? fallback),
    }
  }
  return {
    pap: fallback,
    program: canonicalMajorProgram(label ?? 'Unclassified program'),
  }
}

function resolveAnnexPap(program, housePapIndex) {
  return resolveLabeledPap(program, housePapIndex)
}

/** Normalize House/NEP program+pap onto the same canonical major vocabulary. */
function canonicalizeRecordProgramPap(program, pap) {
  const papStripped = stripAnnexPrefix(pap)
  const papKey = normKey(papStripped)
  // House sometimes leaves program blank on LOCALLY-FUNDED control lines
  // (e.g. PPP National Roads) while pap still names the leaf heading.
  let major = canonicalMajorProgram(program)
  if (major === 'Unclassified program' && isLocallyFundedHeading(papKey)) {
    major = 'Local Program'
  }
  if (major === 'Local Program') {
    if (papKey === 'nationalroads' || papKey === 'nationalroadsandbridges') {
      return { program: major, pap: 'National Roads' }
    }
    if (papKey.startsWith('publicprivatepartnershipstrategicsupportfund')) {
      return {
        program: major,
        pap: 'Public-Private Partnership Strategic Support Fund (including ROW, Subsidy, and Variations)',
      }
    }
    if (
      !pap
      || papKey === 'nationalbuildingprogram'
      || papKey === 'buildingsandotherstructures'
      || papKey === 'multipurposefacilities'
      || papKey === 'noseparatepapheading'
    ) {
      if (papKey === 'multipurposefacilities') return { program: major, pap: papStripped || 'Multipurpose / Facilities' }
      if (papKey === 'buildingsandotherstructures') return { program: major, pap: 'Buildings And Other Structures' }
      if (papKey === 'nationalbuildingprogram') return { program: major, pap: 'Multipurpose / Facilities' }
      return { program: major, pap: papStripped || 'Multipurpose / Facilities' }
    }
  }
  const leaf = papStripped || 'No separate PAP heading'
  if (major === 'CONVERGENCE AND SPECIAL SUPPORT PROGRAM') {
    return { program: major, pap: canonicalConvergencePap(leaf) }
  }
  return { program: major, pap: leaf }
}

function documentEvidence(review, amendment) {
  const folderChecked = amendment ? amendment.sources.some(source => CHECKED_FOLDER.has(source.status)) : false
  const reviewChecked = review ? review.key_documents_found != null : false
  const documents = {}
  const documentSources = {}
  for (const type of KEY_TYPES) {
    const inReview = review ? review[type] : null
    const inFolder = amendment ? amendment.types.has(type) : false
    const found = inReview === true || inFolder
    documents[type] = found
    documentSources[type] = found
      ? (inReview === true && inFolder ? 'both' : inReview === true ? 'hgab' : 'folder')
      : inReview === false ? 'none' : 'unknown'
  }
  const keyCount = KEY_TYPES.filter(type => documents[type]).length
  const checked = reviewChecked || folderChecked
  const bucket = !checked ? 'unchecked' : keyCount === 0 ? 'none' : keyCount === 5 ? 'complete' : 'partial'
  const reviewCount = review ? KEY_TYPES.filter(type => review[type] === true).length : null
  return { documents, documentSources, keyCount, bucket, folderChecked, reviewCount }
}

function makeRecord({ chain, row, kind, fallbackSecond, housePapIndex, operations, amendmentEvidence }) {
  const house = chain.house ?? null
  const nep = chain.nep ?? null
  const review = chain.review ?? null
  const amendment = amendmentEvidence.get(chain.id) ?? null
  const flags = [...new Set((chain.flags ?? []).map(flag => flag[0]))]
  const families = [...new Set((chain.flags ?? []).map(flag => flag[1]))]
  const disposition = classifyPrintedReading(chain, operations)
  const evidence = documentEvidence(review, amendment)
  const second = row
    ? row.sv_php ?? (row.gab_php > 0 && row.net_php === -row.gab_php ? 0 : 0)
    : fallbackSecond ?? 0
  let program, pap
  if (house) {
    // Prefer House labels; if House program is blank, borrow NEP program so
    // LOCALLY-FUNDED control lines (PPP / National Roads) still classify.
    ({ program, pap } = canonicalizeRecordProgramPap(
      house.program || nep?.program || 'Unclassified program',
      house.pap || nep?.pap || 'No separate PAP heading',
    ))
  } else if (row?.program) {
    // NEP restorations and annex-only rows: follow Annex A-5 PAP so Major
    // feet match printed SGAB controls when NEP labels diverge (e.g. JLO
    // Local→BIP Multi, Bukidnon Missing Links→BIP Access, CDOC Access→By-Pass).
    ({ program, pap } = resolveAnnexPap(row.program, housePapIndex))
    ;({ program, pap } = canonicalizeRecordProgramPap(program, pap))
  } else if (nep) {
    ({ program, pap } = canonicalizeRecordProgramPap(
      nep.program ?? 'Unclassified program',
      nep.pap ?? 'No separate PAP heading',
    ))
  } else {
    ({ program, pap } = resolveAnnexPap(row?.program, housePapIndex))
    ;({ program, pap } = canonicalizeRecordProgramPap(program, pap))
  }
  const office = house?.office || nep?.office || row?.office || 'Unspecified implementing office'
  const region = house?.region_key || nep?.region_key || nep?.region
    || (row ? secondReadingRegionKey(row.region) : '') || 'Unspecified region'
  const title = house?.title || nep?.title || row?.senate_title || row?.hb_title || ''
  const effectiveDisposition = kind === 'annex' && disposition == null ? 'added' : disposition
  return {
    id: chain.id,
    kind,
    disposition: effectiveDisposition,
    dispositionLabel: dispositionLabels.get(effectiveDisposition ?? '') ?? null,
    title,
    senateTitle: row?.senate_title || null,
    program, pap, region, office,
    officeType: officeTypeOf(office === 'Unspecified implementing office' ? null : office),
    house_php: house ? house.amount_php : (row?.gab_php ?? 0),
    second_php: second,
    bucket: evidence.bucket,
    keyDocuments: evidence.documents,
    documentSources: evidence.documentSources,
    keyCount: evidence.keyCount,
    folderChecked: evidence.folderChecked,
    reviewCount: evidence.reviewCount,
    ooSources: amendment?.sources ?? [],
    flags,
    families,
    flagged: flags.length > 0 || ((review?.red_flags ?? 0) > 0),
    hgabId: review?.hgab_id ?? null,
    projectPage: review?.project_page ?? null,
    reviewerPage: review?.reviewer_page ?? null,
    housePage: house?.pdf_page ?? null,
    a5Page: row?.pdf_page ?? null,
    a5Basis: row?.basis ?? null,
    search: [
      chain.id, title, row?.senate_title, program, pap, region, office,
      review?.hgab_id, dispositionLabels.get(effectiveDisposition ?? ''),
      ...ooSourcesOf(amendment).map(source => `${source.inventory} ${source.sheet} row ${source.row}`),
    ].filter(Boolean).join(' ').toLowerCase(),
  }
}

const ooSourcesOf = amendment => amendment?.sources ?? []

const metric = () => ({ count: 0, house_php: 0, surviving: 0, second_php: 0 })
const addTo = (m, record) => {
  m.count += 1
  m.house_php += record.house_php
  if (record.second_php > 0) {
    m.surviving += 1
    m.second_php += record.second_php
  }
}

/**
 * Build the Senate second-reading document-coverage population.
 * `amendmentEvidence` comes from amendmentChainEvidence(). The returned
 * totals reconcile with the printed Annex A-5 Operations control once the
 * excluded unlisted House controls are added back.
 */
export function buildSenateDocumentsModel({ chains, annex, reference, amendmentEvidence = new Map() }) {
  const operations = dpwhOperations(annex)
  const applicable = applicableReference(annex, reference)
  const linked = attachDpwhSecondReading(chains, annex.projects, applicable?.restorations ?? [], applicable)
  const housePapIndex = buildHousePapIndex(chains)
  const records = []
  const excludedHouseControls = []
  const excluded = {
    house_controls: 0, house_controls_php: 0, grouped_house: 0,
    nep_only: 0, nep_only_php: 0, a4_only: 0,
    non_operations: 0, non_operations_house_php: 0, non_operations_sv_php: 0,
  }

  for (const chain of linked) {
    const house = chain.house
    const row = chain.secondReading ?? null
    const inOperations = row ? operations.ids.has(row.id) : false
    if (house?.allocation_kind === 'control' && !inOperations) {
      excluded.house_controls += 1
      excluded.house_controls_php += house.amount_php
      const controlLabels = canonicalizeRecordProgramPap(
        house.program ?? 'Unclassified program',
        house.pap ?? 'No separate PAP heading',
      )
      excludedHouseControls.push({
        id: chain.id,
        title: house.title || '',
        region: house.region_key || house.region || 'Unspecified region',
        office: house.office || 'Unspecified implementing office',
        program: controlLabels.program,
        pap: controlLabels.pap,
        amount: house.amount_php,
        housePage: house.pdf_page ?? null,
        kind: 'control',
      })
      continue
    }
    if (chain.secondReadingGroup) {
      // Two House rows share a title and amount; Annex A-5 prints both lines,
      // which enter below as appended annex rows.
      excluded.grouped_house += 1
      continue
    }
    if (house) {
      records.push(makeRecord({
        chain, row: inOperations ? row : null,
        kind: house.allocation_kind === 'control' ? 'control' : 'house',
        fallbackSecond: house.amount_php, housePapIndex, operations, amendmentEvidence,
      }))
      continue
    }
    if (chain.nep) {
      if (inOperations) {
        records.push(makeRecord({ chain, row, kind: 'restored', housePapIndex, operations, amendmentEvidence }))
      } else {
        excluded.nep_only += 1
        excluded.nep_only_php += chain.nep.amount_php
      }
      continue
    }
    if (chain.senate && !row) {
      excluded.a4_only += 1
      continue
    }
    if (inOperations) {
      records.push(makeRecord({ chain, row, kind: 'annex', housePapIndex, operations, amendmentEvidence }))
    } else {
      excluded.non_operations += 1
      excluded.non_operations_house_php += row?.gab_php ?? 0
      excluded.non_operations_sv_php += row?.sv_php ?? 0
    }
  }

  const buckets = Object.fromEntries(COVERAGE_BUCKETS.map(key => [key, metric()]))
  const dispositions = Object.fromEntries(DISPOSITION_KEYS.map(key => [key, metric()]))
  const totals = metric()
  let ooRecords = 0
  let ooUpgraded = 0
  let surviving = 0
  for (const record of records) {
    addTo(totals, record)
    addTo(buckets[record.bucket], record)
    if (record.disposition) addTo(dispositions[record.disposition], record)
    if (record.second_php > 0) surviving += 1
    if (record.ooSources.length) {
      ooRecords += 1
      if (record.reviewCount != null && record.keyCount > record.reviewCount) ooUpgraded += 1
    }
  }

  return {
    records,
    excludedHouseControls,
    operations,
    excluded,
    totals,
    buckets,
    dispositions,
    summary: { records: records.length, surviving, ooRecords, ooUpgraded, referenceApplied: Boolean(applicable) },
  }
}

// --- grouping and aggregation ---------------------------------------------

export function recordGroup(record, grouping) {
  if (grouping === 'office') {
    return { key: `${record.region}|${record.office}`, program: record.region, pap: record.office, region: record.region, office: record.office }
  }
  return { key: `${record.program}|${record.pap}`, program: record.program, pap: record.pap }
}

export function groupRecords(records, grouping) {
  const groups = new Map()
  for (const record of records) {
    const group = recordGroup(record, grouping)
    const entry = groups.get(group.key) ?? { ...group, records: [] }
    entry.records.push(record)
    groups.set(group.key, entry)
  }
  return [...groups.values()]
}

function newGroupSummary(identity) {
  return {
    ...identity,
    total: metric(), flagged: metric(), oo: metric(),
    documents: Object.fromEntries(COVERAGE_BUCKETS.map(key => [key, metric()])),
    dispositions: Object.fromEntries(DISPOSITION_KEYS.map(key => [key, metric()])),
    families: {}, flags: {},
  }
}

/** Aggregate records into the summary shape used by the page and data file. */
export function summarizeRecords(records, identity = {}) {
  const summary = newGroupSummary(identity)
  for (const record of records) {
    addTo(summary.total, record)
    if (record.flagged) addTo(summary.flagged, record)
    if (record.ooSources.length) addTo(summary.oo, record)
    addTo(summary.documents[record.bucket], record)
    if (record.disposition) addTo(summary.dispositions[record.disposition], record)
    for (const family of record.families) {
      summary.families[family] ??= metric()
      addTo(summary.families[family], record)
    }
    for (const code of record.flags) {
      summary.flags[code] ??= metric()
      addTo(summary.flags[code], record)
    }
  }
  return summary
}

/** Group summaries for a grouping ('pap' | 'office'), sorted by group name. */
export function summarizeGroups(records, grouping) {
  return groupRecords(records, grouping)
    .map(({ records: groupRecords_, ...identity }) => summarizeRecords(groupRecords_, identity))
    .sort((a, b) => a.program.localeCompare(b.program) || a.pap.localeCompare(b.pap))
}

export { KEY_TYPES }
