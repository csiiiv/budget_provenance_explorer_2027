import { SenateFunding, fundingLabels } from './SenateFunding.jsx'
import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { compactPesos } from './dpwhSummaryFormat.mjs'
import './budgetSummary.css'
import './dpwhSummary.css'
import { PageHeader } from './SiteHeader.jsx'
import { classifyHouseSecondReading } from './dpwhSecondReading.mjs'
import { matchTitleLocality, regionMeta } from './dpwhInsertionLocalities.mjs'
import affiliations from './philippineSenateGeographicAffiliations2026.json'

const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
const countFmt = value => value.toLocaleString('en-PH')
const PAGE_SIZE = 50

function RecordsModal({ title, records, display, sourcePdf, onClose }) {
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState({ key: 'amount', dir: 'desc' })
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matched = !needle ? records : records.filter(row => [
      row.title, row.regionName, row.program, row.office, row.id, row.annexId,
    ].filter(Boolean).some(value => String(value).toLowerCase().includes(needle)))
    const factor = sort.dir === 'asc' ? 1 : -1
    return [...matched].sort((a, b) => {
      if (sort.key === 'amount') {
        const diff = (a.amount || 0) - (b.amount || 0)
        if (diff !== 0) return diff * factor
      } else if (sort.key === 'region') {
        const diff = (a.regionName || '').localeCompare(b.regionName || '', 'en', { sensitivity: 'base' })
        if (diff !== 0) return diff * factor
      } else if (sort.key === 'program') {
        const diff = (a.program || '').localeCompare(b.program || '', 'en', { sensitivity: 'base' })
        if (diff !== 0) return diff * factor
      } else {
        const diff = (a.title || '').localeCompare(b.title || '', 'en', { sensitivity: 'base' })
        if (diff !== 0) return diff * factor
      }
      return a.id.localeCompare(b.id)
    })
  }, [records, query, sort])
  const totalAmount = filtered.reduce((sum, row) => sum + (row.amount || 0), 0)
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageIndex = Math.min(page, pageCount - 1)
  const visible = filtered.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE)
  const toggleSort = (key) => {
    setSort(current => (
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'amount' ? 'desc' : 'asc' }
    ))
  }

  useEffect(() => {
    const el = dialog.current
    if (!el) return undefined
    if (!el.open) el.showModal()
    const onCancel = (event) => {
      event.preventDefault()
      onClose()
    }
    el.addEventListener('cancel', onCancel)
    return () => {
      el.removeEventListener('cancel', onCancel)
      if (el.open) el.close()
    }
  }, [onClose])

  useEffect(() => { setPage(0) }, [query, sort])

  const sortHeader = (key, label, className = '') => {
    const active = sort.key === key
    const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
    const marker = !active ? '↕' : sort.dir === 'asc' ? '↑' : '↓'
    return <th scope="col" className={className} aria-sort={ariaSort}>
      <button
        type="button"
        className={`dpwh-summary-sort${active ? ' is-active' : ''}`}
        onClick={() => toggleSort(key)}
        aria-label={`Sort by ${label}${active ? `, currently ${ariaSort}` : ''}`}
      >
        <span>{label}</span>
        <span aria-hidden="true">{marker}</span>
      </button>
    </th>
  }

  return <dialog
    ref={dialog}
    className="dpwh-summary-record-dialog"
    aria-labelledby="dpwh-insertion-records-title"
    onClick={(event) => { if (event.target === dialog.current) onClose() }}
  >
    <div className="dpwh-summary-record-inner">
      <div className="dpwh-summary-record-head">
        <div>
          <h3 id="dpwh-insertion-records-title">{title}</h3>
          <p>
            Projects · {countFmt(filtered.length)} of {countFmt(records.length)} rows
            {' · '}{display(totalAmount)}
          </p>
        </div>
        <button type="button" className="dpwh-summary-record-close" autoFocus onClick={onClose}>Close</button>
      </div>
      <label className="dpwh-summary-record-search">Search records
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Title, region, PAP…" aria-label={`Search ${title} records`} />
      </label>
      <div className="tablewrap summary-table dpwh-summary-record-table" tabIndex={0} role="region" aria-label={`${title} records`}>
        <table>
          <thead><tr>
            {sortHeader('title', 'Project')}
            {sortHeader('region', 'Region')}
            {sortHeader('program', 'PAP')}
            {sortHeader('amount', 'Senate', 'num')}
            <th scope="col">Source</th>
          </tr></thead>
          <tbody>
            {visible.length === 0
              ? <tr><td colSpan={5}>No matching records.</td></tr>
              : visible.map(row => <tr key={row.id}>
                <td className="fap-project">
                  <DpwhChainReference chainId={row.id} chain={row.chain}>{row.title || row.id}</DpwhChainReference>
                </td>
                <td>{row.regionName}</td>
                <td>{row.program || '—'}</td>
                <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                <td>
                  {row.page != null
                    ? <a href={`${sourcePdf}#page=${row.page}`} target="_blank" rel="noreferrer">A-5 p. {row.page}</a>
                    : '—'}
                </td>
              </tr>)}
          </tbody>
        </table>
      </div>
      <div className="dpwh-summary-record-pager">
        <button type="button" disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>Previous</button>
        <span>
          Page {countFmt(pageIndex + 1)} of {countFmt(pageCount)}
          {filtered.length > 0 && (
            <> · {countFmt(pageIndex * PAGE_SIZE + 1)}–{countFmt(Math.min((pageIndex + 1) * PAGE_SIZE, filtered.length))}</>
          )}
        </span>
        <button type="button" disabled={pageIndex + 1 >= pageCount} onClick={() => setPage(pageIndex + 1)}>Next</button>
      </div>
    </div>
  </dialog>
}

function senatorPrimaryIndex(dataset) {
  const byLocality = new Map()
  const byProvince = new Map()
  for (const senator of dataset.senators || []) {
    const primary = (senator.affiliations || []).find(row => row.is_primary) || senator.affiliations?.[0]
    if (!primary) continue
    const entry = {
      name: senator.senator_name,
      locality: primary.locality || null,
      province: primary.province || null,
      regionCode: primary.region_code || null,
    }
    if (entry.locality) {
      const key = entry.locality.toUpperCase()
      const list = byLocality.get(key) || []
      list.push(entry.name)
      byLocality.set(key, list)
    }
    if (entry.province) {
      const key = entry.province.toUpperCase()
      const list = byProvince.get(key) || []
      list.push(entry.name)
      byProvince.set(key, list)
    }
  }
  return { byLocality, byProvince }
}

function senatorsFor(locality, province, index) {
  const names = new Set()
  if (locality) for (const name of index.byLocality.get(locality.toUpperCase()) || []) names.add(name)
  if (province) for (const name of index.byProvince.get(province.toUpperCase()) || []) names.add(name)
  return [...names]
}

function senatorGeoIndex(dataset) {
  const byLocality = new Map()
  const byProvince = new Map()
  for (const senator of dataset.senators || []) {
    for (const aff of senator.affiliations || []) {
      if (aff.locality) {
        const key = aff.locality.toUpperCase()
        const list = byLocality.get(key) || []
        if (!list.includes(senator.senator_name)) list.push(senator.senator_name)
        byLocality.set(key, list)
      }
      if (aff.province) {
        const key = aff.province.toUpperCase()
        const list = byProvince.get(key) || []
        if (!list.includes(senator.senator_name)) list.push(senator.senator_name)
        byProvince.set(key, list)
      }
    }
  }
  return { byLocality, byProvince }
}

const MM_DEO_RE = /^metro manila\s+\d+(?:st|nd|rd|th)?\s+district engineering office$/i
const DEO_DISTRICT_RE = /^(.+?)\s+\d+(?:st|nd|rd|th)?\s+district engineering office$/i
const DEO_AT_LARGE_RE = /^(.+?)\s+district engineering office$/i

function deoProvince(office) {
  if (MM_DEO_RE.test(office)) return null
  const district = DEO_DISTRICT_RE.exec(office)
  if (district) return district[1].trim()
  const atLarge = DEO_AT_LARGE_RE.exec(office)
  if (atLarge) return atLarge[1].trim()
  return null
}

function buildInsertions(chains, operations) {
  const groups = { added: [], restored: [] }
  for (const chain of chains) {
    const annex = chain.secondReading
    if (!annex || !operations.ids.has(annex.id)) continue
    const rows = groups[classifyHouseSecondReading(chain, operations)]
    if (!rows) continue
    const title = annex.senate_title || annex.hb_title || ''
    const region = regionMeta(annex.region)
    const matched = matchTitleLocality(title)
    rows.push({
      chain,
      id: chain.id,
      annexId: annex.id,
      title,
      amount: annex.sv_php || 0,
      regionRaw: annex.region || '',
      regionCode: region.code,
      regionName: region.name,
      island: region.island,
      program: annex.program || '',
      office: annex.office || '',
      page: annex.pdf_page ?? null,
      locality: matched?.locality || null,
      province: matched?.province || null,
    })
  }
  return groups
}

function aggregate(rows, keyFn) {
  const map = new Map()
  for (const row of rows) {
    const key = keyFn(row)
    const cur = map.get(key) || { key, count: 0, amount: 0, records: [] }
    cur.count += 1
    cur.amount += row.amount
    cur.records.push(row)
    map.set(key, cur)
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || b.count - a.count)
}

const TOP_PAP_LIMIT = 3
const INSERTION_TABS = [
  { key: 'region', label: 'Region' },
  { key: 'pap', label: 'PAP' },
  { key: 'locality', label: 'Locality' },
  { key: 'office', label: 'Office / DEO' },
  { key: 'senator', label: 'Senator' },
  { key: 'records', label: 'Records' },
]
const TAB_KEYS = new Set(INSERTION_TABS.map(tab => tab.key))

function readInsertionTab() {
  try {
    const tab = new URLSearchParams(window.location.search).get('tab')
    return TAB_KEYS.has(tab) ? tab : 'region'
  } catch {
    return 'region'
  }
}

function writeInsertionTab(tab) {
  try {
    const url = new URL(window.location.href)
    if (tab === 'region') url.searchParams.delete('tab')
    else url.searchParams.set('tab', tab)
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  } catch { /* ignore */ }
}

function topBuckets(records, keyFn, limit = TOP_PAP_LIMIT) {
  const all = aggregate(records, keyFn)
  if (all.length <= limit) return all
  const top = all.slice(0, limit)
  const rest = all.slice(limit)
  return [
    ...top,
    {
      key: 'Others',
      count: rest.reduce((sum, row) => sum + row.count, 0),
      amount: rest.reduce((sum, row) => sum + row.amount, 0),
      records: rest.flatMap(row => row.records),
      others: true,
      otherKeys: rest.map(row => row.key),
    },
  ]
}

const topPrograms = records => topBuckets(records, row => row.program || '(unspecified program)')
const topRegions = records => topBuckets(records, row => row.regionName)

function SubRows({ parentKey, parentLabel, buckets, parentAmount, display, colSpanBefore, padAfter = 0, onView, othersLabel = 'PAP' }) {
  if (!buckets.length) return null
  return buckets.map(bucket => {
    const title = bucket.others
      ? `${parentLabel} · Others`
      : `${parentLabel} · ${bucket.key}`
    const label = bucket.others
      ? `Others (${countFmt(bucket.otherKeys.length)} ${othersLabel}${bucket.otherKeys.length === 1 ? '' : 's'})`
      : bucket.key
    return <tr key={`${parentKey}::${bucket.key}`} className={`dpwh-pap-sub${bucket.others ? ' dpwh-pap-others' : ''}`}>
      <th scope="row" colSpan={colSpanBefore || 1} className="dpwh-pap-label"
        title={bucket.others ? bucket.otherKeys.join('\n') : undefined}>
        <span className="dpwh-pap-marker" aria-hidden="true">›</span>
        {label}
      </th>
      <td className="num">{countFmt(bucket.count)}</td>
      <td className="num" title={money.format(bucket.amount)}>{display(bucket.amount)}</td>
      <td className="num">{parentAmount
        ? ((bucket.amount / parentAmount) * 100).toFixed(1)
        : '0.0'}%</td>
      {padAfter > 0 && <td colSpan={padAfter}></td>}
      <td className="num">
        <button type="button" className="dpwh-summary-view"
          onClick={() => onView({ title, records: bucket.records })}
          aria-label={`View records for ${title}`}>
          View
        </button>
      </td>
    </tr>
  })
}

export default function DpwhSenateInsertions({ chains, operations, sourcePdf }) {
  const groups = useMemo(() => buildInsertions(chains, operations), [chains, operations])
  return <div className="budget-summary dpwh-summary">
    <PageHeader program="dpwh" section="senate-insertions" title="DPWH Senate Insertions and NEP Restorations"
      sub="Annex A-5 Operations · Senate second reading" />
    <main>
      <SenateFunding groups={groups}>
        {(status, rows) => <Breakdown key={status} status={status} insertions={rows} operations={operations} sourcePdf={sourcePdf} />}
      </SenateFunding>
    </main>
  </div>
}

function Breakdown({ status, insertions, operations, sourcePdf }) {
  const [exact, setExact] = useState(false)
  const [tab, setTabState] = useState(readInsertionTab)
  const [regionFilter, setRegionFilter] = useState('')
  const [localityFilter, setLocalityFilter] = useState('')
  const [officeFilter, setOfficeFilter] = useState('')
  const [papFilter, setPapFilter] = useState('')
  const [query, setQuery] = useState('')
  const [viewer, setViewer] = useState(null)
  const display = value => (exact ? money.format(value) : compactPesos(value))
  const setTab = (next) => {
    setTabState(next)
    writeInsertionTab(next)
  }
  const filterToRecords = ({ region = '', locality = '', office = '', pap = '', search = '' } = {}) => {
    setRegionFilter(region)
    setLocalityFilter(locality)
    setOfficeFilter(office)
    setPapFilter(pap)
    setQuery(search)
    setTab('records')
  }
  const clearFilters = () => filterToRecords()
  const senatorIndex = useMemo(() => senatorPrimaryIndex(affiliations), [])
  const senatorGeo = useMemo(() => senatorGeoIndex(affiliations), [])

  const totalAmount = insertions.reduce((sum, row) => sum + row.amount, 0)
  const byIsland = useMemo(() => aggregate(insertions, row => row.island), [insertions])
  const byRegion = useMemo(() => aggregate(insertions, row => row.regionCode).map(row => {
    const sample = insertions.find(entry => entry.regionCode === row.key)
    return {
      ...row,
      regionName: sample?.regionName || row.key,
      island: sample?.island || 'Unknown',
      topPaps: topPrograms(row.records),
    }
  }), [insertions])
  const byPap = useMemo(() => {
    const buckets = aggregate(insertions, row => row.program || '(unspecified program)')
    return buckets.map(row => {
      const regions = [...new Set(row.records.map(entry => entry.regionName))]
      return {
        ...row,
        pap: row.key,
        regionNote: regions.length === 1 ? regions[0] : `${regions.length} regions`,
        regionCount: regions.length,
        offices: new Set(row.records.map(entry => entry.office)).size,
        topRegions: topRegions(row.records),
      }
    })
  }, [insertions])
  const byLocality = useMemo(() => {
    const buckets = aggregate(insertions, row => row.locality || '(unmatched)')
    return buckets.map(row => ({
      ...row,
      locality: row.key === '(unmatched)' ? null : row.key,
      unmatched: row.key === '(unmatched)',
      senators: row.key === '(unmatched)' ? [] : senatorsFor(row.key, row.key, senatorIndex),
      topPaps: topPrograms(row.records),
    }))
  }, [insertions, senatorIndex])
  const openLocality = (row) => setViewer({
    title: row.unmatched ? 'Unmatched title' : row.locality,
    records: row.records,
  })
  const byOffice = useMemo(() => {
    const buckets = aggregate(insertions, row => row.office || '(none)')
    return buckets.map(row => {
      const regions = [...new Set(row.records.map(entry => entry.regionName))]
      const regionCounts = new Map()
      for (const entry of row.records) {
        regionCounts.set(entry.regionName, (regionCounts.get(entry.regionName) || 0) + 1)
      }
      const isCentral = row.key === 'Central Office'
      return {
        ...row,
        office: row.key,
        isCentral,
        regions,
        regionNote: regions.length === 1
          ? regions[0]
          : `${regions.length} regions`,
        regionCounts,
        topPaps: topPrograms(row.records),
      }
    })
  }, [insertions])
  const openOffice = (row) => setViewer({
    title: row.office,
    records: row.records,
  })
  const officeLinks = useMemo(() => {
    const map = new Map() // office -> Map(senator -> {count, amount, basis})
    for (const row of byOffice) {
      const links = new Map()
      const prov = deoProvince(row.office)
      const provSenators = prov ? (senatorGeo.byProvince.get(prov.toUpperCase()) || []) : []
      if (provSenators.length) {
        for (const name of provSenators) {
          links.set(name, { count: row.count, amount: row.amount, basis: 'province' })
        }
      }
      for (const record of row.records) {
        if (!record.locality) continue
        for (const name of senatorsFor(record.locality, record.province, senatorGeo)) {
          const existing = links.get(name)
          if (existing && existing.basis === 'province') continue
          const entry = existing || { count: 0, amount: 0, basis: 'locality' }
          entry.count += 1
          entry.amount += record.amount
          links.set(name, entry)
        }
      }
      map.set(row.office, links)
    }
    return map
  }, [byOffice, senatorGeo])
  const senatorTotals = useMemo(() => {
    const map = new Map() // senator -> {count, amount, bases}
    for (const links of officeLinks.values()) {
      for (const [name, link] of links) {
        const cur = map.get(name) || { count: 0, amount: 0, bases: new Set() }
        cur.count += link.count
        cur.amount += link.amount
        cur.bases.add(link.basis)
        map.set(name, cur)
      }
    }
    return map
  }, [officeLinks])
  const bySenator = useMemo(() => {
    const list = []
    for (const [name, total] of senatorTotals) {
      const officeCount = [...officeLinks.values()].filter(links => links.has(name)).length
      list.push({
        name,
        count: total.count,
        amount: total.amount,
        offices: officeCount,
        bases: [...total.bases],
      })
    }
    return list.sort((a, b) => b.amount - a.amount || b.count - a.count)
  }, [senatorTotals, officeLinks])

  const localitySum = byLocality.reduce((sum, row) => sum + row.amount, 0)
  const localityCount = byLocality.reduce((sum, row) => sum + row.count, 0)
  const localityTallies = localitySum === totalAmount && localityCount === insertions.length

  const officeSum = byOffice.reduce((sum, row) => sum + row.amount, 0)
  const officeCount = byOffice.reduce((sum, row) => sum + row.count, 0)
  const officeTallies = officeSum === totalAmount && officeCount === insertions.length

  const papSum = byPap.reduce((sum, row) => sum + row.amount, 0)
  const papCount = byPap.reduce((sum, row) => sum + row.count, 0)
  const papTallies = papSum === totalAmount && papCount === insertions.length

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return insertions.filter(row => {
      if (regionFilter && row.regionCode !== regionFilter) return false
      if (localityFilter === '(unmatched)' && row.locality) return false
      if (localityFilter && localityFilter !== '(unmatched)' && row.locality !== localityFilter) return false
      if (officeFilter && row.office !== officeFilter) return false
      if (papFilter && (row.program || '(unspecified program)') !== papFilter) return false
      if (!needle) return true
      return [
        row.title, row.regionName, row.locality, row.province, row.program, row.office, row.id, row.annexId,
      ].filter(Boolean).some(value => String(value).toLowerCase().includes(needle))
    })
  }, [insertions, regionFilter, localityFilter, officeFilter, papFilter, query])

  const filteredAmount = filtered.reduce((sum, row) => sum + row.amount, 0)
  const unmatchedCount = byLocality.find(row => row.unmatched)?.count || 0
  const matchedCount = insertions.length - unmatchedCount
  const matchedPct = insertions.length
    ? ((matchedCount / insertions.length) * 100).toFixed(0)
    : '0'
  const tabCounts = {
    region: byRegion.length,
    pap: byPap.length,
    locality: byLocality.length,
    office: byOffice.length,
    senator: bySenator.length,
    records: filtered.length,
  }

  return <DpwhChainReferences>
      <section className="panel">
        <h2>{fundingLabels[status]}</h2>
        <div className="kpirow summary-kpis">
          {[
            ['Projects', countFmt(insertions.length), null],
            ['Senate amount', totalAmount, 'var(--senate)'],
            ['Regions', countFmt(byRegion.length), null],
            ['PAPs', countFmt(byPap.length), null],
            ['Title-matched', `${countFmt(matchedCount)} · ${matchedPct}%`, null],
            ['Implementing offices', countFmt(byOffice.length), null],
          ].map(([label, value, color]) => <div className="kpi" key={label}>
            <div className="lab">{label}</div>
            <div className="val" style={color ? { color } : undefined}
              title={typeof value === 'number' ? money.format(value) : undefined}>
              {typeof value === 'number' ? display(value) : value}
            </div>
          </div>)}
        </div>
        <div className="dpwh-table-toolbar">
          <a href={`${sourcePdf}#page=${operations.control?.pdf_page ?? 6}`} target="_blank" rel="noreferrer">
            Annex A-5 · Operations
          </a>
          <label><input type="checkbox" checked={exact} onChange={event => setExact(event.target.checked)} /> Exact peso amounts</label>
        </div>
        <p className="summary-footnote">
          Island split · {byIsland.map(row => `${row.key} ${display(row.amount)} (${row.count})`).join(' · ')}.
          Locality labels are exclusive longest title matches; unmatched titles stay in their own bucket so the locality table tallies with the project total
          {localityTallies ? '' : ' (currently does not tally — check matching)'}.
          Senator names are primary affiliations from a preliminary roster file and do not imply authorship.
        </p>
      </section>

      <section className="panel">
        <div className="dpwh-insertion-tabs" role="tablist" aria-label="Project breakdowns">
          {INSERTION_TABS.map(entry => <button
            key={entry.key}
            type="button"
            role="tab"
            id={`insertion-tab-${entry.key}`}
            aria-selected={tab === entry.key}
            aria-controls={`insertion-panel-${entry.key}`}
            className={tab === entry.key ? 'active' : ''}
            onClick={() => setTab(entry.key)}
          >
            {entry.label}
            <span aria-hidden="true"> ({countFmt(tabCounts[entry.key])})</span>
          </button>)}
        </div>

        {tab === 'region' && <div className="dpwh-insertion-tabpanel" role="tabpanel"
          id="insertion-panel-region" aria-labelledby="insertion-tab-region">
          <h2>By Annex A-5 region</h2>
          <p className="summary-footnote">
            Indented rows are the top {TOP_PAP_LIMIT} PAPs within each region, plus an Others rollup when more remain; share % is of that region&apos;s amount.
          </p>
          <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Projects by region">
            <table>
              <thead><tr>
                <th scope="col">Region</th>
                <th scope="col">Island</th>
                <th scope="col" className="num">Records</th>
                <th scope="col" className="num">Senate amount</th>
                <th scope="col" className="num">Share</th>
                <th scope="col" className="num"></th>
              </tr></thead>
              <tbody>{byRegion.map(row => <Fragment key={row.key}>
                <tr>
                  <th scope="row">{row.regionName}</th>
                  <td>{row.island}</td>
                  <td className="num">{countFmt(row.count)}</td>
                  <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                  <td className="num">{((row.amount / totalAmount) * 100).toFixed(1)}%</td>
                  <td className="num">
                    <button type="button" className="dpwh-summary-view"
                      onClick={() => filterToRecords({ region: row.key })}>
                      Filter
                    </button>
                  </td>
                </tr>
                <SubRows
                  parentKey={row.key}
                  parentLabel={row.regionName}
                  buckets={row.topPaps}
                  parentAmount={row.amount}
                  display={display}
                  colSpanBefore={2}
                  onView={setViewer}
                />
              </Fragment>)}</tbody>
              <tfoot><tr className="summary-total">
                <th scope="row">Total</th>
                <td></td>
                <td className="num">{countFmt(insertions.length)}</td>
                <td className="num" title={money.format(totalAmount)}>{display(totalAmount)}</td>
                <td className="num">100%</td>
                <td></td>
              </tr></tfoot>
            </table>
          </div>
        </div>}

        {tab === 'pap' && <div className="dpwh-insertion-tabpanel" role="tabpanel"
          id="insertion-panel-pap" aria-labelledby="insertion-tab-pap">
          <h2>By PAP</h2>
          <p className="summary-footnote">
            Projects grouped by the printed Annex A-5 PAP heading (program column).
            PAP buckets partition the selected projects
            {papTallies ? ' exactly' : ' (currently does not tally — check PAP parsing)'} —
            {' '}no project is double-counted. Indented rows are the top {TOP_PAP_LIMIT} regions within each
            PAP, plus an Others rollup when more remain; share % is of that PAP&apos;s amount.
          </p>
          <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Projects by PAP">
            <table>
              <thead><tr>
                <th scope="col">PAP</th>
                <th scope="col">Regions</th>
                <th scope="col" className="num">Records</th>
                <th scope="col" className="num">Senate amount</th>
                <th scope="col" className="num">Share</th>
                <th scope="col" className="num">Browse</th>
              </tr></thead>
              <tbody>{byPap.map(row => <Fragment key={row.key}>
                <tr>
                  <th scope="row">{row.pap}</th>
                  <td>{row.regionNote}</td>
                  <td className="num">{countFmt(row.count)}</td>
                  <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                  <td className="num">{((row.amount / totalAmount) * 100).toFixed(1)}%</td>
                  <td className="num">
                    <div className="summary-count-pair">
                      <button type="button" className="dpwh-summary-view"
                        onClick={() => setViewer({ title: row.pap, records: row.records })}
                        aria-label={`View records for ${row.pap}`}>
                        View
                      </button>
                      <button type="button" className="dpwh-summary-view"
                        onClick={() => filterToRecords({ pap: row.key })}>
                        Filter
                      </button>
                    </div>
                  </td>
                </tr>
                <SubRows
                  parentKey={row.key}
                  parentLabel={row.pap}
                  buckets={row.topRegions}
                  parentAmount={row.amount}
                  display={display}
                  colSpanBefore={2}
                  padAfter={1}
                  onView={setViewer}
                  othersLabel="region"
                />
              </Fragment>)}</tbody>
              <tfoot><tr className="summary-total">
                <th scope="row">
                  Total{papTallies ? ' · tallies' : ' · does not tally'}
                </th>
                <td></td>
                <td className="num">{countFmt(papCount)}</td>
                <td className="num" title={money.format(papSum)}>{display(papSum)}</td>
                <td className="num">100%</td>
                <td></td>
              </tr></tfoot>
            </table>
          </div>
        </div>}

        {tab === 'locality' && <div className="dpwh-insertion-tabpanel" role="tabpanel"
          id="insertion-panel-locality" aria-labelledby="insertion-tab-locality">
          <h2>By title-matched locality</h2>
          <p className="summary-footnote">
            One locality per row (longest needle). The unmatched bucket plus these rows
            {localityTallies ? ' equals ' : ' should equal '}
            {countFmt(insertions.length)} / {display(totalAmount)}.
            Indented rows are the top {TOP_PAP_LIMIT} PAPs within each locality, plus an Others rollup when more remain; share % is of that locality&apos;s amount.
          </p>
          <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Projects by locality">
            <table>
              <thead><tr>
                <th scope="col">Locality</th>
                <th scope="col" className="num">Records</th>
                <th scope="col" className="num">Senate amount</th>
                <th scope="col" className="num">Share</th>
                <th scope="col">Primary senator link</th>
                <th scope="col" className="num">Browse</th>
              </tr></thead>
              <tbody>{byLocality.map(row => <Fragment key={row.key}>
                <tr className={row.unmatched ? 'summary-subtotal' : undefined}>
                  <th scope="row">{row.unmatched ? 'Unmatched title' : row.locality}</th>
                  <td className="num">{countFmt(row.count)}</td>
                  <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                  <td className="num">{((row.amount / totalAmount) * 100).toFixed(1)}%</td>
                  <td>{row.senators.length ? row.senators.join(', ') : '—'}</td>
                  <td className="num">
                    <div className="summary-count-pair">
                      <button type="button" className="dpwh-summary-view"
                        onClick={() => openLocality(row)}
                        aria-label={`View records for ${row.unmatched ? 'unmatched titles' : row.locality}`}>
                        View
                      </button>
                      <button type="button" className="dpwh-summary-view"
                        onClick={() => filterToRecords({ locality: row.key })}>
                        Filter
                      </button>
                    </div>
                  </td>
                </tr>
                <SubRows
                  parentKey={row.key}
                  parentLabel={row.unmatched ? 'Unmatched title' : row.locality}
                  buckets={row.topPaps}
                  parentAmount={row.amount}
                  display={display}
                  colSpanBefore={1}
                  padAfter={1}
                  onView={setViewer}
                />
              </Fragment>)}</tbody>
              <tfoot><tr className="summary-total">
                <th scope="row">
                  Total{localityTallies ? ' · tallies' : ' · does not tally'}
                </th>
                <td className="num">{countFmt(localityCount)}</td>
                <td className="num" title={money.format(localitySum)}>{display(localitySum)}</td>
                <td className="num">100%</td>
                <td></td>
                <td></td>
              </tr></tfoot>
            </table>
          </div>
        </div>}

        {tab === 'office' && <div className="dpwh-insertion-tabpanel" role="tabpanel"
          id="insertion-panel-office" aria-labelledby="insertion-tab-office">
          <h2>By implementing office / DEO</h2>
          <p className="summary-footnote">
            Every selected project carries an implementing office: {countFmt(byOffice.length)} distinct
            offices — District Engineering Offices plus the Central Office, which administers the multi-region
            flood-control share. Office buckets always tally with the project total
            {officeTallies ? ' exactly.' : ' (currently does not tally — check office parsing).'}
            {' '}Indented rows are the top {TOP_PAP_LIMIT} PAPs within each office, plus an Others rollup when more remain; share % is of that office&apos;s amount.
          </p>
          <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Projects by implementing office">
            <table>
              <thead><tr>
                <th scope="col">Office / DEO</th>
                <th scope="col">Region</th>
                <th scope="col" className="num">Records</th>
                <th scope="col" className="num">Senate amount</th>
                <th scope="col" className="num">Share</th>
                <th scope="col">Primary senator link</th>
                <th scope="col" className="num">Browse</th>
              </tr></thead>
              <tbody>{byOffice.map(row => {
                const links = [...(officeLinks.get(row.office) || [])]
                  .sort((a, b) => b[1].count - a[1].count)
                return <Fragment key={row.key}>
                  <tr className={row.isCentral ? 'summary-subtotal' : undefined}>
                    <th scope="row">{row.office}</th>
                    <td title={row.regions.length > 1
                      ? [...row.regionCounts.entries()].map(([name, count]) => `${name}: ${count}`).join('\n')
                      : undefined}>
                      {row.regionNote}
                    </td>
                    <td className="num">{countFmt(row.count)}</td>
                    <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                    <td className="num">{((row.amount / totalAmount) * 100).toFixed(1)}%</td>
                    <td>{links.length
                      ? links.map(([name, link]) => (
                        <span key={name} className="dpwh-senator-link">
                          {name}{link.basis === 'province'
                            ? <span className="dpwh-senator-basis" title={`DEO province ${deoProvince(row.office)} — all ${link.count} records link via the office's province`}> · office</span>
                            : <span className="dpwh-senator-basis" title={`${link.count} of ${row.count} records title-matched to this senator's localities`}> · title</span>}
                        </span>
                      )).reduce((acc, el, i) => (i === 0 ? [el] : [...acc, <span key={`sep${i}`}>, </span>, el]), [])
                      : '—'}</td>
                    <td className="num">
                      <div className="summary-count-pair">
                        <button type="button" className="dpwh-summary-view"
                          onClick={() => openOffice(row)}
                          aria-label={`View records for ${row.office}`}>
                          View
                        </button>
                        <button type="button" className="dpwh-summary-view"
                          onClick={() => filterToRecords({ office: row.key })}>
                          Filter
                        </button>
                      </div>
                    </td>
                  </tr>
                  <SubRows
                    parentKey={row.key}
                    parentLabel={row.office}
                    buckets={row.topPaps}
                    parentAmount={row.amount}
                    display={display}
                    colSpanBefore={2}
                    padAfter={1}
                    onView={setViewer}
                  />
                </Fragment>
              })}</tbody>
              <tfoot><tr className="summary-total">
                <th scope="row">
                  Total{officeTallies ? ' · tallies' : ' · does not tally'}
                </th>
                <td></td>
                <td className="num">{countFmt(officeCount)}</td>
                <td className="num" title={money.format(officeSum)}>{display(officeSum)}</td>
                <td className="num">100%</td>
                <td></td>
                <td></td>
              </tr></tfoot>
            </table>
          </div>
        </div>}

        {tab === 'senator' && <div className="dpwh-insertion-tabpanel" role="tabpanel"
          id="insertion-panel-senator" aria-labelledby="insertion-tab-senator">
          <h2>By senator geographic link</h2>
          <p className="summary-footnote">
            Project records linked to each senator through DEO home provinces (office basis) or
            title-matched localities (title basis). Links are geographic associations from a preliminary
            roster file — they do not imply authorship. A record can link to multiple senators and the
            Central Office rows link only by title; expect the link counts to exceed the record total.
          </p>
          <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Projects by senator geographic link">
            <table>
              <thead><tr>
                <th scope="col">Senator</th>
                <th scope="col">Link basis</th>
                <th scope="col" className="num">Linked records</th>
                <th scope="col" className="num">Linked amount</th>
                <th scope="col" className="num">Share</th>
                <th scope="col" className="num">Offices</th>
              </tr></thead>
              <tbody>{bySenator.map(row => <tr key={row.name}>
                <th scope="row">{row.name}</th>
                <td>{row.bases.map(basis => (
                  <span key={basis} className="dpwh-senator-basis"
                    title={basis === 'province'
                      ? 'DEO home province matches a senator affiliation province'
                      : 'Project title matched a locality/province in the senator affiliation roster'}>
                    {basis === 'province' ? 'office' : 'title'}
                  </span>
                )).reduce((acc, el, i) => (i === 0 ? [el] : [...acc, <span key={`sep${i}`}> + </span>, el]), [])}</td>
                <td className="num">{countFmt(row.count)}</td>
                <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                <td className="num">{((row.amount / totalAmount) * 100).toFixed(1)}%</td>
                <td className="num">{countFmt(row.offices)}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </div>}

        {tab === 'records' && <div className="dpwh-insertion-tabpanel" role="tabpanel"
          id="insertion-panel-records" aria-labelledby="insertion-tab-records">
          <div className="dpwh-table-toolbar">
            <h2>Project records</h2>
            <div className="dpwh-insertion-filters">
              <label>Region
                <select value={regionFilter} onChange={event => setRegionFilter(event.target.value)}>
                  <option value="">All regions</option>
                  {byRegion.map(row => <option key={row.key} value={row.key}>{row.regionName}</option>)}
                </select>
              </label>
              <label>Locality
                <select value={localityFilter} onChange={event => setLocalityFilter(event.target.value)}>
                  <option value="">All localities</option>
                  {byLocality.map(row => <option key={row.key} value={row.key}>
                    {row.unmatched ? 'Unmatched title' : row.locality}
                  </option>)}
                </select>
              </label>
              <label>Office / DEO
                <select value={officeFilter} onChange={event => setOfficeFilter(event.target.value)}>
                  <option value="">All offices</option>
                  {byOffice.map(row => <option key={row.key} value={row.key}>{row.office}</option>)}
                </select>
              </label>
              <label>PAP
                <select value={papFilter} onChange={event => setPapFilter(event.target.value)}>
                  <option value="">All PAPs</option>
                  {byPap.map(row => <option key={row.key} value={row.key}>{row.pap}</option>)}
                </select>
              </label>
              <label>Search
                <input type="search" value={query} onChange={event => setQuery(event.target.value)}
                  placeholder="Title, PAP, office…" />
              </label>
              {(regionFilter || localityFilter || officeFilter || papFilter || query) && <button type="button" className="dpwh-summary-view"
                onClick={clearFilters}>Clear</button>}
            </div>
          </div>
          <p className="summary-footnote">
            Showing {countFmt(filtered.length)} of {countFmt(insertions.length)} · {display(filteredAmount)}
          </p>
          <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Senate project records">
            <table>
              <thead><tr>
                <th scope="col">Project</th>
                <th scope="col">Region</th>
                <th scope="col">Locality</th>
                <th scope="col">Office / DEO</th>
                <th scope="col">PAP</th>
                <th scope="col" className="num">Senate</th>
                <th scope="col">Source</th>
              </tr></thead>
              <tbody>
                {filtered.length === 0
                  ? <tr><td colSpan={7}>No matching projects.</td></tr>
                  : filtered.slice(0, 500).map(row => <tr key={row.id}>
                    <td className="fap-project">
                      <DpwhChainReference chainId={row.id} chain={row.chain}>{row.title || row.id}</DpwhChainReference>
                    </td>
                    <td>{row.regionName}</td>
                    <td>{row.locality || <span className="summary-rule">Unmatched</span>}</td>
                    <td>{row.office || '—'}</td>
                    <td>{row.program || '—'}</td>
                    <td className="num" title={money.format(row.amount)}>{display(row.amount)}</td>
                    <td>
                      {row.page != null
                        ? <a href={`${sourcePdf}#page=${row.page}`} target="_blank" rel="noreferrer">A-5 p. {row.page}</a>
                        : '—'}
                    </td>
                  </tr>)}
              </tbody>
            </table>
          </div>
          {filtered.length > 500 && <p className="summary-footnote">
            Showing the first 500 of {countFmt(filtered.length)} filtered rows. Narrow the filters to browse the rest.
          </p>}
        </div>}
      </section>

      {viewer && <RecordsModal
        title={viewer.title}
        records={viewer.records}
        display={display}
        sourcePdf={sourcePdf}
        onClose={() => setViewer(null)}
      />}
  </DpwhChainReferences>
}
