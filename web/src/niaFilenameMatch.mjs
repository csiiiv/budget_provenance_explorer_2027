const compact = text => text.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '')
const regionKey = region => compact(region || '').replace('cordilleraadministrativeregion', 'car')
  .replace(/^regioniv/, 'region4')

const words = text => (text || '').split(/[^a-z0-9]+/i).filter(Boolean)

// System-type tokens at the end of a title prefix (…CIS, …RIS) already are
// the initials of their spelled-out form, so they contribute every letter:
// BACO-BUCAYAO RIS → BBR + RIS = BBRIS, Visitacion IS → V + IS = VIS.
const SYSTEM_TOKENS = new Set(['is', 'ris', 'cis', 'nis', 'pis', 'sris', 'srip', 'spip', 'sip'])
// Filename folder vocabulary — not system acronyms. "REPAIR NIS VIS 50M" must
// yield VIS (Visitacion IS), not NIS as a competing acronym candidate.
const GENERIC_TOKENS = new Set([
  'pow', 'pdf', 'photo', 'photos', 'plan', 'plans', 'annex', 'line', 'lines',
  'road', 'resto', 'repair', 'isr', 'epip', 'cy',
  'nis', 'cis', 'ris', 'pis', 'is', 'sip', 'srip', 'spip', 'sris',
  // Split place labels ("STA. RITA") are not system acronyms.
  'sta', 'for', 'and', 'the', 'lat', 'side',
])

const titleInitials = title => {
  const ws = words((title || '').split(':')[0].replace(/\([^)]*\)/g, ' '))
  if (!ws.length) return ''
  const last = ws.at(-1)
  const head = ws.slice(0, -1).map(word => word[0]).join('')
  return (SYSTEM_TOKENS.has(last.toLowerCase()) ? head + last : head + last[0]).toUpperCase()
}

/**
 * All acronym forms a title can claim: computed initials, an explicit
 * parenthetical (ADRIS), and a leading already-acronym token (TASMORIS).
 */
export function titleAcronyms(title) {
  const prefix = (title || '').split(':')[0]
  const out = new Set()
  const initials = titleInitials(prefix)
  if (initials.length >= 3) out.add(initials)
  for (const match of prefix.matchAll(/\(([A-Za-z]{3,10})\)/g)) {
    out.add(match[1].toUpperCase())
  }
  const first = words(prefix)[0]
  if (first && /^[A-Z]{3,10}$/.test(first)) out.add(first)
  return [...out]
}

// Acronym candidates: uppercase words of 3–10 letters (ARIS, UCRIS, TASMORIS),
// excluding generic NIA folder vocabulary (ROAD, POW, REPAIR, NIS …).
export const acronymTokens = stem => [...new Set(words(stem)
  .filter(word => /^[A-Z]{3,10}$/.test(word) && !GENERIC_TOKENS.has(word.toLowerCase())))]

/** Locality tokens used to break same-system / same-amount ties. */
export function localityTokens(text) {
  const raw = text || ''
  const folded = raw.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  const out = new Set()
  if (/sta\.?\s*rita|starita/i.test(folded)) out.add('starita')
  if (/lat(?:eral)?[\s._-]*b[\s._-]*2|\blatb2\b/i.test(folded)) out.add('latb2')
  if (/lat(?:eral)?[\s._-]*b[\s._-]*1|\blatb1\b/i.test(folded)) out.add('latb1')
  if (/o['’_]?donnell|odonnell/i.test(folded)) out.add('odonnell')
  if (/calingcuan/i.test(folded)) out.add('calingcuan')
  if (/saguday/i.test(folded)) out.add('saguday')
  if (/aglipay/i.test(folded)) out.add('aglipay')
  if (/service\s*roads?|serviceroad/i.test(folded)) out.add('serviceroad')
  return [...out]
}

const sharesLocality = (pathOrStem, title) => {
  const left = localityTokens(pathOrStem)
  const right = localityTokens(title)
  return left.some(token => right.includes(token))
}

/** Prefer locality tokens that do not appear on every tied candidate.
 *  Score by overlap count so a shared token (odonnell) cannot keep a twin
 *  that lacks the path-specific token (starita / latb2). */
function narrowByLocality(pathOrStem, hits) {
  if (hits.length <= 1) return hits
  const pathLocal = localityTokens(pathOrStem)
  const discriminative = pathLocal.filter(token => {
    const count = hits.filter(row => localityTokens(row.title).includes(token)).length
    return count >= 1 && count < hits.length
  })
  if (!discriminative.length) return hits
  const scored = hits.map(row => {
    const titleLocal = localityTokens(row.title)
    return {
      row,
      score: discriminative.filter(token => titleLocal.includes(token)).length,
    }
  }).filter(item => item.score > 0)
  if (!scored.length) return hits
  const best = Math.max(...scored.map(item => item.score))
  return scored.filter(item => item.score === best).map(item => item.row)
}

const acronymHit = (acronyms, title) => {
  if (!acronyms.length) return false
  const claimed = titleAcronyms(title)
  return acronyms.some(acr => claimed.includes(acr))
}

// Independent filename evidence. Keep ties visible and never grant coverage here.
export function filenameIndex(coverage) {
  const index = new Map()
  for (const row of coverage) {
    const name = compact((row.title || '').split(':')[0])
    if (name.length < 4) continue
    const region = regionKey(row.region)
    if (!index.has(region)) index.set(region, [])
    index.get(region).push({ name, row })
  }
  return path => {
    const region = regionKey(path.split('/')[0].split('[')[0])
    const stem = path.split('/').at(-1).replace(/\.[^.]+$/, '')
    const name = compact(stem)
    const millions = stem.match(/(?:^|[\s_(-])P?(\d+(?:\.\d+)?)\s*M\b/i)
    const amount = millions ? Math.round(Number(millions[1]) * 1e6) : null
    const candidates = (index.get(region) || []).filter(item =>
      (item.name.length >= 6 ? name.includes(item.name)
        : stem.toLowerCase().split(/[^a-z0-9]+/).includes(item.name)) && (amount == null || item.row.amount === amount))
    return { amount, candidates: candidates.map(item => item.row.senate_id) }
  }
}

/**
 * Amount-first filename evidence. NIA POW filenames routinely abbreviate the
 * irrigation system (ARIS, ADRIS in parentheses, TASMORIS as a bare token) and
 * append the allocation (…-3M). Searching by amount within the region first,
 * then narrowing by acronym forms and locality tokens (LAT B2 vs STA. RITA),
 * recovers packages the full-title containment matcher cannot see.
 */
export function amountFirstIndex(coverage) {
  const byRegionAmount = new Map()
  for (const row of coverage) {
    if (!((row.amount ?? 0) > 0)) continue
    const region = regionKey(row.region)
    const key = `${region}|${row.amount}`
    if (!byRegionAmount.has(key)) byRegionAmount.set(key, [])
    byRegionAmount.get(key).push(row)
  }
  return (path, { amountOverride = null } = {}) => {
    const region = regionKey(path.split('/')[0].split('[')[0])
    const stem = path.split('/').at(-1).replace(/\.[^.]+$/, '')
    const millions = stem.match(/(?:^|[\s_(-])P?(\d+(?:\.\d+)?)\s*M\b/i)
    const parsed = millions ? Math.round(Number(millions[1]) * 1e6) : null
    const amount = parsed ?? amountOverride
    const fromFilename = parsed != null
    if (amount == null) return { amount: null, candidates: [], basis: null, fromFilename }
    const pool = byRegionAmount.get(`${region}|${amount}`) || []
    if (!pool.length) return { amount, candidates: [], basis: 'no-amount-pool', fromFilename }
    const acronyms = acronymTokens(stem)
    let hits = acronyms.length ? pool.filter(row => acronymHit(acronyms, row.title)) : []
    if (hits.length > 1) hits = narrowByLocality(path, hits)
    // When amount came only from the package (not the filename), demand
    // locality uniqueness so bare acronyms cannot claim every same-peso row.
    if (!fromFilename) {
      hits = narrowByLocality(path, hits)
      if (hits.length !== 1 || !sharesLocality(path, hits[0].title)) {
        return { amount, candidates: [], basis: 'amount-package-needs-locality', fromFilename }
      }
    }
    if (hits.length !== 1) return { amount, candidates: [], basis: 'amount-region-unresolved', fromFilename }
    return {
      amount,
      candidates: [hits[0].senate_id],
      basis: sharesLocality(path, hits[0].title)
        ? 'amount-region-initials-locality' : 'amount-region-initials',
      fromFilename,
    }
  }
}

/** Workbook candidate ids the package already considered (best_match + top-N). */
function workbookCandidateIds(pkg) {
  const ids = new Set()
  if (pkg?.best_match?.senate_id) ids.add(pkg.best_match.senate_id)
  for (const candidate of pkg?.candidates || []) {
    if (candidate?.senate_id) ids.add(candidate.senate_id)
  }
  return ids
}

function packagePaths(pkg) {
  return [
    ...(pkg?.pdfs || []),
    ...(pkg?.images || []),
    pkg?.path,
    pkg?.name,
  ].filter(Boolean)
}

/**
 * Wrap amountFirstIndex with workbook agreement: an amount-first candidate is
 * only granted when it appears among the package's workbook candidates
 * (best_match or any top-N candidate). Package amount fills in when the
 * filename has no …M token, but then locality must uniquely pick the row.
 * Path (folder name) is searched too — LAT B2 / STA. RITA live in folders.
 */
export function amountFirstMatch(coverage, pkg, { requireWorkbook = true } = {}) {
  const lookup = amountFirstIndex(coverage)
  const workbookIds = workbookCandidateIds(pkg)
  const matches = new Map()
  for (const path of packagePaths(pkg)) {
    const { amount, candidates, basis } = lookup(path, {
      amountOverride: pkg?.amount_php ?? null,
    })
    if (amount == null || candidates.length !== 1) continue
    if (pkg?.amount_php != null && amount !== pkg.amount_php) continue
    const senateId = candidates[0]
    if (requireWorkbook && (!workbookIds.size || !workbookIds.has(senateId))) continue
    matches.set(senateId, { senate_id: senateId, amount, basis })
  }
  if (matches.size !== 1) return null
  return [...matches.values()][0]
}

// Place-name tokens for amount+region recovery when titles omit middle words
// (IGUIG-AMULUNG vs IAAPIS) or folders use barangay names (Katipunan, Bagumbayan).
const PLACE_STOP = new Set([
  'irrigation', 'system', 'systems', 'improvement', 'construction', 'repair',
  'restoration', 'establishment', 'canal', 'lining', 'service', 'road', 'roads',
  'lateral', 'station', 'pump', 'solar', 'powered', 'project', 'unit', 'units',
  'national', 'communal', 'river', 'with', 'along', 'from', 'main', 'farm',
  'ditch', 'protection', 'works', 'structure', 'structures', 'concreting',
  'existing', 'access', 'slope', 'steel', 'gate', 'gates', 'diversion',
  'monitoring', 'region', 'province', 'barangay', 'brgy', 'side', 'lower',
  'upper', 'extension', 'photos', 'picture', 'pictures', 'pow', 'plan', 'plans',
  'epip', 'spip', 'resto', 'nis', 'cis', 'ris', 'pis', 'ccaw', 'proposed',
  'supply', 'delivery', 'installation', 'conversion', 'diesel', 'engine',
  'water', 'intake', 'pilot', 'area', 'site', 'sites', 'phase', 'north', 'south',
  'east', 'west', 'city', 'replacement', 'modification', 'fuel', 'dependent',
  'into', 'ai', 'bagong', 'sibol', 'one', 'two', 'three', 'four', 'five',
  'seven', 'inspection', 'report', 'fence', 'quarter', 'house', 'prop', 'final',
  'resolution', 'watermaster', 'review', 'office', 'satellite', 'division',
  'photo', 'for', 'and', 'the', 'imo', 'lrimo', 'upriis', 'egpip', 'csimo',
  'acimo', 'qimo', 'cbimo', 'smimo', 'mariis', 'power', 'driven', 'santa',
  'maria', 'munti', 'norte', 'sur', 'este', 'oeste', 'cruz', 'pila', 'sitio',
  // Provinces / broad geography — too wide for a unique hit (TARLAC → three SPIPs).
  'tarlac', 'pangasinan', 'bulacan', 'nueva', 'ecija', 'cagayan', 'isabela',
  'aurora', 'oriental', 'occidental', 'davao', 'antique', 'iloilo',
])

const editDistanceOne = (a, b) => {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i] && ++diff > 1) return false
  }
  return diff === 1
}

/** Distinctive place tokens from package paths / titles (length ≥ 5). */
export function placeTokens(text) {
  return [...new Set((text || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .split(/[^a-z0-9]+/)
    .filter(word => word.length >= 5 && !PLACE_STOP.has(word) && !/^\d/.test(word)))]
}

function placeOverlap(packagePlaces, title, { allowFuzzy = false } = {}) {
  const titlePlaces = placeTokens(title)
  const folded = compact(title)
  const exact = packagePlaces.filter(place =>
    titlePlaces.includes(place) || folded.includes(place))
  if (!allowFuzzy) return exact
  // One-letter spelling variants (Bogwac/BOGWAG). Never use fuzzy alone to
  // bridge distinct barangays (Bulilan vs Bulihan).
  const fuzzy = packagePlaces.filter(place =>
    place.length >= 6
    && !exact.includes(place)
    && titlePlaces.some(token => editDistanceOne(place, token)))
  return [...new Set([...exact, ...fuzzy])]
}

/**
 * Amount + region + distinctive place name. Recovers packages whose filenames
 * use barangay / system place words instead of title initials (IAAPIS, Batutu
 * Katipunan, Bogwac/BOGWAG). Uniqueness is by place score across the full
 * amount+region pool; workbook candidates only break residual ties or gate
 * single-token hits.
 */
export function placeAmountMatch(coverage, pkg, { requireWorkbook = true } = {}) {
  const amount = pkg?.amount_php
  if (!(amount > 0)) return null
  const pkgRegion = regionKey((pkg.path || pkg.pdfs?.[0] || '').split('/')[0]?.split('[')[0] || '')
  if (!pkgRegion) return null
  const packagePlaces = placeTokens([
    pkg.name, pkg.path, ...(pkg.pdfs || []), ...(pkg.images || []),
  ].filter(Boolean).join(' '))
  if (!packagePlaces.length) return null

  const workbookIds = workbookCandidateIds(pkg)
  const pool = coverage.filter(row =>
    row.amount === amount && regionKey(row.region) === pkgRegion)
  if (!pool.length) return null

  // Exact place overlap first. Fuzzy (edit-distance-1) only when the package
  // already lists the row as a workbook candidate — blocks Bulilan→Bulihan.
  const scored = pool.map(row => {
    const inCand = workbookIds.has(row.senate_id)
    const shared = placeOverlap(packagePlaces, row.title || '', { allowFuzzy: inCand })
    const exact = placeOverlap(packagePlaces, row.title || '')
    return { row, shared, exact, inCand, score: shared.length }
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score)

  if (!scored.length) return null
  const topScore = scored[0].score
  let leaders = scored.filter(item => item.score === topScore)
  // Place-score ties: prefer a workbook candidate when that uniquely resolves
  // (Bakod Bayan twin: funded workbook vs orphan A-4 reprint).
  if (leaders.length > 1 && workbookIds.size) {
    const narrowed = leaders.filter(item => item.inCand)
    const placesOk = narrowed[0]
      && (narrowed[0].exact.length >= 2 || narrowed[0].exact.some(token => token.length >= 6))
    if (narrowed.length === 1 && placesOk) leaders = narrowed
  }
  if (leaders.length !== 1) return null

  const { row, shared, exact, inCand } = leaders[0]
  const strongExact = exact.filter(token => token.length >= 6)
  const strongFuzzy = shared.filter(token => token.length >= 6 && !exact.includes(token))
  const multiExact = exact.length >= 2 || strongExact.length >= 2
  if (requireWorkbook) {
    if (multiExact) {
      // Two distinctive places (Batutu+Katipunan, Iguig+Amulung) — cand optional.
    } else if (strongExact.length === 1 && inCand) {
      // One strong place + workbook agreement (Bonifacio, Cotmon, Ligaya).
    } else if (strongFuzzy.length >= 1 && inCand) {
      // Spelling variant with cand agreement (Bogwac/BOGWAG).
    } else {
      return null
    }
  } else if (!multiExact && strongExact.length < 1 && strongFuzzy.length < 1) {
    return null
  }
  return {
    senate_id: row.senate_id,
    amount,
    basis: strongFuzzy.length && !strongExact.length
      ? 'amount-region-place-fuzzy' : 'amount-region-place',
  }
}

/**
 * No-amount packages (e.g. SERVICE ROAD NIS- ADRIS SAGUDAY.pdf): require an
 * acronym hit among the package's workbook candidates, then a unique locality
 * overlap (SERVICE ROAD → Service Road title). Never grants on acronym alone.
 */
export function acronymLocalityMatch(coverage, pkg) {
  const workbookIds = workbookCandidateIds(pkg)
  if (!workbookIds.size) return null
  const paths = packagePaths(pkg)
  const acronyms = [...new Set(paths.flatMap(path => acronymTokens(
    path.split('/').at(-1).replace(/\.[^.]+$/, ''))))]
  if (!acronyms.length) return null
  let hits = coverage.filter(row =>
    workbookIds.has(row.senate_id) && acronymHit(acronyms, row.title))
  if (hits.length > 1) {
    for (const path of paths) {
      const narrowed = narrowByLocality(path, hits)
      if (narrowed.length === 1) {
        hits = narrowed
        break
      }
      if (narrowed.length > 1 && narrowed.length < hits.length) hits = narrowed
    }
  }
  if (hits.length !== 1) return null
  if (!paths.some(path => sharesLocality(path, hits[0].title))) return null
  return {
    senate_id: hits[0].senate_id,
    amount: hits[0].amount ?? null,
    basis: 'acronym-locality',
  }
}
