import { DpwhChainReference, DpwhChainReferences } from './DpwhChainReference.jsx'
import RecordsLink, { AllocationCell as StageAllocationCell } from './SummaryRecords.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { compactPesos } from './dpwhSummaryFormat.mjs'
import './budgetSummary.css'
import './dpwhSummary.css'
import { PageHeader } from './SiteHeader.jsx'
import {
  classifyPrintedReading, houseSecondReadingCategories, houseSecondReadingFacet,
  scrBaselineForChain, scrChangeByProgram, scrTotalsByProgram, summarizeHouseSecondReading,
} from './dpwhSecondReading.mjs'

const currency = { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }
const pesos = new Intl.NumberFormat('en-PH', currency)
const signedPesos = new Intl.NumberFormat('en-PH', { ...currency, signDisplay: 'exceptZero' })
const count = value => value.toLocaleString('en-PH')
const recordsLink = label => './dpwh-titles.html?' + new URLSearchParams({
  [houseSecondReadingFacet.key]: label,
})
const dispositionLabels = Object.fromEntries(
  houseSecondReadingCategories.map(({ key, label }) => [key, label]),
)
const PAGE_SIZE = 50

/** Column scopes: which listed rows belong to an allocation / change cell. */
const COLUMN_SCOPES = {
  house: {
    key: 'house',
    columnLabel: 'House bill',
    amountOf: row => row.house,
    filter: () => true,
    signed: false,
  },
  scr: {
    key: 'scr',
    columnLabel: 'SCR',
    amountOf: row => row.scr,
    filter: () => true,
    signed: false,
  },
  senate: {
    key: 'senate',
    columnLabel: 'Senate',
    amountOf: row => row.senate,
    filter: () => true,
    signed: false,
  },
  house_inc: {
    key: 'vsHouse',
    columnLabel: 'vs House · Increase',
    amountOf: row => row.vsHouse,
    filter: row => row.vsHouse > 0,
    signed: true,
  },
  house_dec: {
    key: 'vsHouse',
    columnLabel: 'vs House · Decrease',
    amountOf: row => row.vsHouse,
    filter: row => row.vsHouse < 0,
    signed: true,
  },
  house_net: {
    key: 'vsHouse',
    columnLabel: 'vs House · Net',
    amountOf: row => row.vsHouse,
    filter: row => row.vsHouse !== 0,
    signed: true,
  },
  scr_inc: {
    key: 'vsScr',
    columnLabel: 'vs SCR · Increase',
    amountOf: row => row.vsScr,
    filter: row => row.vsScr > 0,
    signed: true,
  },
  scr_dec: {
    key: 'vsScr',
    columnLabel: 'vs SCR · Decrease',
    amountOf: row => row.vsScr,
    filter: row => row.vsScr < 0,
    signed: true,
  },
  scr_net: {
    key: 'vsScr',
    columnLabel: 'vs SCR · Net',
    amountOf: row => row.vsScr,
    filter: row => row.vsScr !== 0,
    signed: true,
  },
}

function slimPrintedRecord(row, meta) {
  const house = row.gab_php ?? 0
  const senate = row.sv_php ?? 0
  const scr = meta?.scr?.amount ?? house
  const disposition = meta?.disposition ?? null
  return {
    chain: meta?.chain,
    id: row.id,
    title: row.hb_title || row.senate_title || '',
    senateTitle: row.senate_title || null,
    region: row.region || '—',
    office: row.office || null,
    program: row.program || '',
    house,
    senate,
    scr,
    scrLinked: meta?.scr?.linked ?? false,
    vsHouse: senate - house,
    vsScr: senate - scr,
    page: row.pdf_page ?? null,
    disposition,
    dispositionLabel: disposition ? dispositionLabels[disposition] : null,
  }
}

function scopeRecords(records, scopeKey) {
  const scope = COLUMN_SCOPES[scopeKey]
  const scoped = records.filter(scope.filter)
  const listedAmount = scoped.reduce((sum, row) => sum + scope.amountOf(row), 0)
  return { scope, scoped, listedAmount }
}

const MODAL_SORT_COLUMNS = [
  { key: 'region', label: 'Region / office', type: 'text', className: '' },
  { key: 'title', label: 'Project', type: 'text', className: '' },
  { key: 'house', label: 'House', type: 'number', className: 'num' },
  { key: 'scr', label: 'SCR', type: 'number', className: 'num' },
  { key: 'senate', label: 'Senate', type: 'number', className: 'num' },
  { key: 'column', label: 'Column amount', type: 'number', className: 'num' },
  { key: 'status', label: 'Status', type: 'text', className: '' },
]

function sortValue(row, key, amountKey) {
  if (key === 'column') return row[amountKey] || 0
  if (key === 'status') return row.dispositionLabel || ''
  if (key === 'region') return `${row.region || ''}\u0000${row.office || ''}`
  if (key === 'title') return row.title || ''
  return row[key] ?? (typeof row[key] === 'number' ? 0 : '')
}

function PrintedRecordsModal({
  title, subtitle, records, printedAmount, amountKey, signed, display, delta, onClose,
}) {
  const dialog = useRef(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [sort, setSort] = useState({ key: 'column', dir: 'desc' })
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matched = !needle ? records : records.filter(row => [
      row.title, row.senateTitle, row.region, row.office, row.program, row.id, row.dispositionLabel,
    ].filter(Boolean).some(value => String(value).toLowerCase().includes(needle)))
    const column = MODAL_SORT_COLUMNS.find(entry => entry.key === sort.key) ?? MODAL_SORT_COLUMNS[5]
    const factor = sort.dir === 'asc' ? 1 : -1
    return [...matched].sort((a, b) => {
      const left = sortValue(a, sort.key, amountKey)
      const right = sortValue(b, sort.key, amountKey)
      if (column.type === 'number') {
        const diff = (Number(left) || 0) - (Number(right) || 0)
        if (diff !== 0) return diff * factor
      } else {
        const diff = String(left).localeCompare(String(right), 'en', { sensitivity: 'base' })
        if (diff !== 0) return diff * factor
      }
      return a.id.localeCompare(b.id)
    })
  }, [records, query, sort, amountKey])
  const amountOf = row => row[amountKey] || 0
  const totalAmount = filtered.reduce((sum, row) => sum + amountOf(row), 0)
  const formatAmount = value => (signed ? delta(value) : display(value))
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const pageIndex = Math.min(page, pageCount - 1)
  const visible = filtered.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE)
  const toggleSort = (key) => {
    setSort(current => (
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'region' || key === 'title' || key === 'status' ? 'asc' : 'desc' }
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

  return <dialog
    ref={dialog}
    className="dpwh-summary-record-dialog"
    aria-labelledby="dpwh-summary-record-title"
    onClick={(event) => { if (event.target === dialog.current) onClose() }}
  >
    <div className="dpwh-summary-record-inner">
      <div className="dpwh-summary-record-head">
        <div>
          <h3 id="dpwh-summary-record-title">{title}</h3>
          <p>
            {subtitle}
            {' · '}{count(filtered.length)} of {count(records.length)} rows
            {' · '}{formatAmount(totalAmount)}
            {printedAmount != null && totalAmount !== printedAmount && (
              <> · printed {formatAmount(printedAmount)}</>
            )}
          </p>
        </div>
        <button type="button" className="dpwh-summary-record-close" autoFocus onClick={onClose}>Close</button>
      </div>
      <label className="dpwh-summary-record-search">Search records
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Title, region, PAP, status…" aria-label={`Search ${title} records`} />
      </label>
      <div className="tablewrap summary-table dpwh-summary-record-table" tabIndex={0} role="region" aria-label={`${title} records`}>
        <table>
          <thead><tr>
            {MODAL_SORT_COLUMNS.map(column => {
              const active = sort.key === column.key
              const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'
              const marker = !active ? '↕' : sort.dir === 'asc' ? '↑' : '↓'
              return <th scope="col" className={column.className} key={column.key} aria-sort={ariaSort}>
                <button
                  type="button"
                  className={`dpwh-summary-sort${active ? ' is-active' : ''}`}
                  onClick={() => toggleSort(column.key)}
                  aria-label={`Sort by ${column.label}${active ? `, currently ${ariaSort}` : ''}`}
                >
                  <span>{column.label}</span>
                  <span aria-hidden="true">{marker}</span>
                </button>
              </th>
            })}
          </tr></thead>
          <tbody>
            {visible.length === 0
              ? <tr><td colSpan={7}>No matching records.</td></tr>
              : visible.map(row => <tr key={row.id}>
                <td>
                  {row.region}
                  {row.office && <div><small>{row.office}</small></div>}
                </td>
                <td>
                  <div>{row.chain
                    ? <DpwhChainReference chainId={row.chain.id} chain={row.chain}>{row.title || row.id}</DpwhChainReference>
                    : row.title || '—'}</div>
                  {row.senateTitle && row.senateTitle !== row.title && (
                    <div><small>Senate · {row.senateTitle}</small></div>
                  )}
                  <div><small>{row.id}{row.page != null ? ` · p.${row.page}` : ''}</small></div>
                </td>
                <td className="num" title={pesos.format(row.house)}>{display(row.house)}</td>
                <td className="num" title={pesos.format(row.scr)}>
                  {display(row.scr)}
                  {!row.scrLinked && <div><small>carried House</small></div>}
                </td>
                <td className="num" title={pesos.format(row.senate)}>{display(row.senate)}</td>
                <td className="num" title={(signed ? signedPesos : pesos).format(amountOf(row))}>
                  {formatAmount(amountOf(row))}
                </td>
                <td>{row.dispositionLabel || '—'}</td>
              </tr>)}
          </tbody>
        </table>
      </div>
      <div className="dpwh-summary-record-pager">
        <button type="button" disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>Previous</button>
        <span>
          Page {count(pageIndex + 1)} of {count(pageCount)}
          {filtered.length > 0 && (
            <> · {count(pageIndex * PAGE_SIZE + 1)}–{count(Math.min((pageIndex + 1) * PAGE_SIZE, filtered.length))}</>
          )}
        </span>
        <button type="button" disabled={pageIndex + 1 >= pageCount} onClick={() => setPage(pageIndex + 1)}>Next</button>
      </div>
    </div>
  </dialog>
}

function AllocationCell({
  amount, records, scopeKey, rowLabel, printedAmount, note, display, delta, tone, shade, openColumn,
}) {
  const { scope, scoped } = scopeRecords(records, scopeKey)
  const n = scoped.length
  const showSigned = scope.signed
  const className = [
    'num',
    shade,
    showSigned ? `summary-delta ${tone(amount)}` : '',
  ].filter(Boolean).join(' ')
  const formatted = showSigned ? delta(amount) : display(amount)
  const titleValue = showSigned ? signedPesos.format(amount) : pesos.format(amount)
  return <td className={className} title={titleValue}>
    <div className="summary-count-pair">
      <span>{formatted}</span>
      <small>{count(n)} listed</small>
      {note && <small>{note}</small>}
      {n > 0 && <button
        type="button"
        className="dpwh-summary-view"
        onClick={() => openColumn({
          rowLabel,
          scopeKey,
          records: scoped,
          printedAmount: printedAmount ?? amount,
        })}
        aria-label={`View ${scope.columnLabel} records for ${rowLabel}`}
      >View</button>}
    </div>
  </td>
}

/** Attribute any residual so Increase + Decrease equals the printed net. */
function withResidual(inc, dec, net) {
  if (net == null) return { inc: null, dec: null, net: null }
  const linked = (inc || 0) + (dec || 0)
  const residual = net - linked
  return {
    inc: (inc || 0) + (residual > 0 ? residual : 0),
    dec: (dec || 0) + (residual < 0 ? residual : 0),
    net,
  }
}

function ChangeCells({ change, records, rowLabel, group, display, delta, tone, openColumn }) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  const prefix = group === 'scr' ? 'scr' : 'house'
  if (!change || change.net == null) {
    return <>
      <td className={`num ${shade}`}>—</td>
      <td className={`num ${shade}`}>—</td>
      <td className={`num ${shade}`}>—</td>
    </>
  }
  return <>
    <AllocationCell
      amount={change.inc}
      records={records}
      scopeKey={`${prefix}_inc`}
      rowLabel={rowLabel}
      printedAmount={change.inc}
      display={display}
      delta={delta}
      tone={tone}
      shade={shade}
      openColumn={openColumn}
    />
    <AllocationCell
      amount={change.dec}
      records={records}
      scopeKey={`${prefix}_dec`}
      rowLabel={rowLabel}
      printedAmount={change.dec}
      display={display}
      delta={delta}
      tone={tone}
      shade={shade}
      openColumn={openColumn}
    />
    <AllocationCell
      amount={change.net}
      records={records}
      scopeKey={`${prefix}_net`}
      rowLabel={rowLabel}
      printedAmount={change.net}
      display={display}
      delta={delta}
      tone={tone}
      shade={shade}
      openColumn={openColumn}
    />
  </>
}

function printedChangeHeader(label, group) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  return <th scope="col" className={`change-group-label ${shade}`} colSpan={3}>{label}</th>
}

function printedChangeSubheaders(group) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  return <>
    <th scope="col" className={`num ${shade}`}>Increase</th>
    <th scope="col" className={`num ${shade}`}>Decrease</th>
    <th scope="col" className={`num ${shade}`}>Net</th>
  </>
}

export default function HouseSecondReadingSummary({ annex, chains, operations, reference, sourcePdf, controls }) {
  const [exact, setExact] = useState(false)
  const [viewer, setViewer] = useState(null)
  const display = value => exact ? pesos.format(value) : compactPesos(value)
  const delta = value => exact ? signedPesos.format(value) : (value > 0 ? '+' : '') + compactPesos(value)
  const tone = value => value > 0 ? 'up' : value < 0 ? 'down' : 'flat'
  const totals = summarizeHouseSecondReading(chains, operations)
  const { control, ids } = operations
  const listed = annex.projects.filter(row => ids.has(row.id))
  const metaById = useMemo(() => {
    const map = new Map()
    for (const chain of chains) {
      const row = chain.secondReading
      if (!row || !ids.has(row.id)) continue
      map.set(row.id, {
        chain,
        disposition: classifyPrintedReading(chain, operations),
        scr: scrBaselineForChain(chain),
      })
    }
    return map
  }, [chains, operations, ids])
  const listedRecords = useMemo(
    () => listed.map(row => slimPrintedRecord(row, metaById.get(row.id))),
    [listed, metaById],
  )
  const recordsByPap = useMemo(() => {
    const map = new Map()
    for (const row of listedRecords) {
      if (!row.program) continue
      const bucket = map.get(row.program) ?? []
      bucket.push(row)
      map.set(row.program, bucket)
    }
    return map
  }, [listedRecords])
  const houseResidual = control.gab_php - listed.reduce((sum, row) => sum + (row.gab_php ?? 0), 0)
  const senateResidual = control.sv_php - listed.reduce((sum, row) => sum + (row.sv_php ?? 0), 0)
  const openColumn = ({ rowLabel, scopeKey, records, printedAmount }) => {
    const scope = COLUMN_SCOPES[scopeKey]
    setViewer({
      title: `${rowLabel} · ${scope.columnLabel}`,
      subtitle: 'Listed Annex A-5 Operations allocation rows for this column',
      records,
      printedAmount,
      amountKey: scope.key,
      signed: scope.signed,
    })
  }
  // Printed program totals: A-5 (second reading) components with SCR pesos
  // from the Annex A-4 committee-report components in budget_controls.
  // A-4 is amendments-only — when a control total is missing, carry House.
  const scrControls = new Map((controls?.components ?? []).map(component => [component.name, component]))
  const scrChanges = scrChangeByProgram(chains)
  const components = annex.headings
    .filter(heading => heading.kind === 'program' && heading.path?.length === 1 && heading.path[0] === 'OPERATIONS')
    .map(heading => {
      const linkedScr = scrControls.get(heading.name)?.senate_php
      const scr_php = linkedScr ?? heading.gab_php
      const vsScrNet = heading.sv_php - scr_php
      return {
        name: heading.name,
        house_php: heading.gab_php,
        senate_php: heading.sv_php,
        scr_php,
        scrLinked: linkedScr != null,
        pdf_page: heading.pdf_page,
        vsHouse: { inc: heading.inc_php || 0, dec: heading.dec_php || 0, net: heading.net_php ?? heading.sv_php - heading.gab_php },
        vsScr: { inc: null, dec: null, net: vsScrNet },
      }
    })
  // PAP-level categories: printed A-5 program headings whose names appear as
  // project rows (leaf PAPs; parent sub-program headings that roll up their
  // children are excluded). SCR from linked A-4 rows with the same PAP name;
  // when A-4 omits the PAP, carry the House amount.
  const papScr = scrTotalsByProgram(chains)
  const papNames = new Set(annex.projects.map(row => row.program).filter(Boolean))
  const papBest = new Map()
  for (const heading of annex.headings) {
    if (heading.kind !== 'program' || heading.path?.[0] !== 'OPERATIONS' || !papNames.has(heading.name)) continue
    const current = papBest.get(heading.name)
    if (!current || (heading.sv_php ?? 0) > (current.sv_php ?? 0)) papBest.set(heading.name, heading)
  }
  const paps = [...papBest.values()]
    .map(heading => {
      const scrLinked = papScr.has(heading.name)
      const scr_php = scrLinked ? papScr.get(heading.name) : (heading.gab_php ?? 0)
      const linked = scrChanges.get(heading.name)
      const vsScrNet = heading.sv_php - scr_php
      const records = recordsByPap.get(heading.name) ?? []
      return {
        name: heading.name,
        component: heading.path[1],
        house_php: heading.gab_php,
        senate_php: heading.sv_php,
        scr_php,
        scrLinked,
        pdf_page: heading.pdf_page,
        records,
        count: records.length,
        vsHouse: { inc: heading.inc_php || 0, dec: heading.dec_php || 0, net: heading.net_php ?? heading.sv_php - heading.gab_php },
        vsScr: withResidual(linked?.inc || 0, linked?.dec || 0, vsScrNet),
      }
    })
    .filter(pap => pap.senate_php > 0)
    .sort((a, b) => b.senate_php - a.senate_php)
  // Group leaf PAPs under their Operations component; subtotals use the
  // printed component totals so they tally with the Program totals section.
  const componentControls = new Map(components.map(component => [component.name, component]))
  const papGroups = [...componentControls.keys()].map(component => ({
    component,
    rows: paps.filter(pap => pap.component === component),
  }))
  const componentTotals = new Map(papGroups.map(({ component, rows }) => {
    const printed = componentControls.get(component)
    const linked = rows.reduce((sum, pap) => {
      const raw = scrChanges.get(pap.name)
      return {
        withScr: sum.withScr + (pap.scrLinked ? 1 : 0),
        scrInc: sum.scrInc + (raw?.inc || 0),
        scrDec: sum.scrDec + (raw?.dec || 0),
      }
    }, { withScr: 0, scrInc: 0, scrDec: 0 })
    const records = rows.flatMap(pap => pap.records)
    return [component, {
      house: printed.house_php,
      senate: printed.senate_php,
      scr: printed.scr_php,
      withScr: linked.withScr,
      count: records.length,
      records,
      vsHouse: printed.vsHouse,
      vsScr: withResidual(linked.scrInc, linked.scrDec, printed.vsScr?.net ?? null),
    }]
  }))
  // Fill program-level vs SCR Inc/Dec and listed-row counts from the PAP groups.
  for (const component of components) {
    const totals = componentTotals.get(component.name)
    if (!totals) continue
    if (totals.vsScr) component.vsScr = totals.vsScr
    component.count = totals.count
    component.records = totals.records
  }
  const scrOperations = controls?.operations?.senate_php ?? control.gab_php
  const opsVsHouse = { inc: control.inc_php || 0, dec: control.dec_php || 0, net: control.net_php ?? control.sv_php - control.gab_php }
  const opsLinkedScr = papGroups.reduce((sum, { rows }) => {
    for (const pap of rows) {
      const raw = scrChanges.get(pap.name)
      sum.inc += raw?.inc || 0
      sum.dec += raw?.dec || 0
    }
    return sum
  }, { inc: 0, dec: 0 })
  const opsVsScr = withResidual(
    opsLinkedScr.inc,
    opsLinkedScr.dec,
    control.sv_php - scrOperations,
  )
  const statusGrand = Object.values(totals).reduce((sum, total) => ({
    houseCount: sum.houseCount + total.houseCount,
    senateCount: sum.senateCount + total.senateCount,
    count: sum.count + total.count,
    house: sum.house + total.house,
    scr: sum.scr + total.scr,
    withScr: sum.withScr + total.withScr,
    senate: sum.senate + total.senate,
    nep: sum.nep + total.nep,
    withNep: sum.withNep + total.withNep,
    nepDelta: sum.nepDelta + total.nepDelta,
  }), { houseCount: 0, senateCount: 0, count: 0, house: 0, scr: 0, withScr: 0, senate: 0, nep: 0, withNep: 0, nepDelta: 0 })

  return <DpwhChainReferences><div className="budget-summary dpwh-summary">
    <PageHeader program="dpwh" section="summary" title="DPWH Budget Change Summary"
      sub="House HB 10858 → Senate second reading · FY 2027 Annex A-5 Operations" />
    <main>
      <section className="panel">
        <h2>House to Senate second reading</h2>
        <div className="kpirow summary-kpis">
          {[
            ['House bill', control.gab_php, 'var(--house)'],
            ['Senate second reading', control.sv_php, 'var(--senate)'],
            ['Net change from House', control.sv_php - control.gab_php],
          ].map(([label, value, color]) => <div className="kpi" key={label}>
            <div className="lab">{label}</div>
            <div className={'val summary-delta ' + (color ? '' : tone(value))} style={{ color }} title={pesos.format(value)}>
              {color ? display(value) : delta(value)}
            </div>
            <div className="note">Operations · Annex A-5</div>
          </div>)}
        </div>
        <div className="dpwh-table-toolbar">
          <a href={`${sourcePdf}#page=${control.pdf_page}`} target="_blank" rel="noreferrer">Annex A-5 · p. {control.pdf_page}</a>
          <label><input type="checkbox" checked={exact} onChange={event => setExact(event.target.checked)} /> Exact peso amounts</label>
        </div>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="House to Senate second-reading summary">
          <table>
            <thead><tr>
              <th scope="col">Status</th><th scope="col" className="num">Records</th>
              <th scope="col" className="num">HGAB baseline</th><th scope="col" className="num">SCR</th>
              <th scope="col" className="num">SGAB outcome</th><th scope="col" className="num">vs House</th>
              <th scope="col" className="num">vs SCR</th>
              <th scope="col" className="num">Linked NEP</th>
              <th scope="col" className="num">vs linked NEP</th>
            </tr></thead>
            <tbody>{houseSecondReadingCategories.map(({ key, label, rule }) => {
              const total = totals[key]
              const scrDelta = total.senate - total.scr
              return <tr key={key}>
                <td className="status"><div className="summary-status">
                  <span className={'st st-' + ({ cut: 'cut', reduced: 'reduced', raised: 'raised', added: 'inserted', restored: 'reinstated', renamed: 'renamed' }[key] ?? 'unchanged')}>{label}</span>
                  <span className="summary-rule">{rule}</span>
                </div></td>
                <td className="num"><div className="summary-count-pair">
                  <RecordsLink program="dpwh" status={key} label={label} bundle={{ chains, operations }} href={recordsLink(label)} aria-label={`View records for ${label.toLowerCase()}`}>{count(total.count)}</RecordsLink>
                  {reference && <small><a href={`${reference.page}?view=projects&sv=${key}`} target="_blank" rel="noreferrer"
                    aria-label={`BetterGov records for ${label.toLowerCase()}`}>BetterGov {count(reference.status[key].count)}</a></small>}
                </div></td>
                <StageAllocationCell program="dpwh" stage="house" status={key} label={label}
                  entry={total} bundle={{ chains, operations }} format={display} />
                <td className="num" title={pesos.format(total.scr)}>
                  {display(total.scr)}
                  {total.withScr < total.count && <><br /><small>{count(total.withScr)} of {count(total.count)} in A-4</small></>}
                </td>
                <StageAllocationCell program="dpwh" stage="senate" status={key} label={label}
                  entry={total} bundle={{ chains, operations }} format={display} />
                <td className={'num summary-delta ' + tone(total.senate - total.house)} title={signedPesos.format(total.senate - total.house)}>{delta(total.senate - total.house)}</td>
                <td className={'num summary-delta ' + tone(scrDelta)}
                  title={signedPesos.format(scrDelta)}>{delta(scrDelta)}</td>
                <td className="num" title={total.withNep ? pesos.format(total.nep) : undefined}>
                  {total.withNep ? display(total.nep) : '—'}
                  {total.withNep > 0 && total.withNep < total.count && <><br /><small>{count(total.withNep)} linked</small></>}
                </td>
                <td className={'num summary-delta ' + (total.withNep ? tone(total.nepDelta) : 'flat')}
                  title={total.withNep ? signedPesos.format(total.nepDelta) : undefined}>{total.withNep ? delta(total.nepDelta) : '—'}</td>
              </tr>
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Total</th>
                <td className="num"><strong>{count(statusGrand.count)}</strong></td>
                <StageAllocationCell program="dpwh" stage="house" label="Total"
                  entry={statusGrand} bundle={{ chains, operations }} format={display} />
                <td className="num" title={pesos.format(statusGrand.scr)}>
                  {display(statusGrand.scr)}
                  {statusGrand.withScr < statusGrand.count && <><br /><small>{count(statusGrand.withScr)} of {count(statusGrand.count)} in A-4</small></>}
                </td>
                <StageAllocationCell program="dpwh" stage="senate" label="Total"
                  entry={statusGrand} bundle={{ chains, operations }} format={display} />
                <td className={'num summary-delta ' + tone(statusGrand.senate - statusGrand.house)}
                  title={signedPesos.format(statusGrand.senate - statusGrand.house)}>{delta(statusGrand.senate - statusGrand.house)}</td>
                <td className={'num summary-delta ' + tone(statusGrand.senate - statusGrand.scr)}
                  title={signedPesos.format(statusGrand.senate - statusGrand.scr)}>
                  {delta(statusGrand.senate - statusGrand.scr)}
                </td>
                <td className="num" title={statusGrand.withNep ? pesos.format(statusGrand.nep) : undefined}>
                  {statusGrand.withNep ? display(statusGrand.nep) : '—'}
                  {statusGrand.withNep > 0 && statusGrand.withNep < statusGrand.count && <><br /><small>{count(statusGrand.withNep)} linked</small></>}
                </td>
                <td className={'num summary-delta ' + (statusGrand.withNep ? tone(statusGrand.nepDelta) : 'flat')}
                  title={statusGrand.withNep ? signedPesos.format(statusGrand.nepDelta) : undefined}>{statusGrand.withNep ? delta(statusGrand.nepDelta) : '—'}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">Hover amounts or enable exact pesos for the full figure. Annex A-4 is
          amendments-only, so rows without an SCR amount carry the House figure for SCR and vs SCR.
          The small count under SCR is how many rows actually appear in A-4. NEP columns still use
          linked NEP amounts only.</p>
      </section>
      {components.length > 0 && <section className="panel">
        <h2>Program totals as printed</h2>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Program totals as printed">
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>Program</th>
                <th scope="col" className="num" rowSpan={2}>House bill</th>
                <th scope="col" className="num" rowSpan={2}>SCR</th>
                <th scope="col" className="num" rowSpan={2}>Senate</th>
                {printedChangeHeader('vs House', 'house')}
                {printedChangeHeader('vs SCR', 'scr')}
                <th scope="col" className="num" rowSpan={2}>PDF page</th>
              </tr>
              <tr>
                {printedChangeSubheaders('house')}
                {printedChangeSubheaders('scr')}
              </tr>
            </thead>
            <tbody>{components.map(component => {
              const records = component.records ?? []
              return <tr key={component.name}>
                <td><div className="summary-status">
                  <span>{component.name}</span>
                  <span className="summary-rule">Operations component · A-5 p. {component.pdf_page}</span>
                </div></td>
                <AllocationCell
                  amount={component.house_php}
                  records={records}
                  scopeKey="house"
                  rowLabel={component.name}
                  printedAmount={component.house_php}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <AllocationCell
                  amount={component.scr_php}
                  records={records}
                  scopeKey="scr"
                  rowLabel={component.name}
                  printedAmount={component.scr_php}
                  note={!component.scrLinked ? 'carried House' : null}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <AllocationCell
                  amount={component.senate_php}
                  records={records}
                  scopeKey="senate"
                  rowLabel={component.name}
                  printedAmount={component.senate_php}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <ChangeCells
                  change={component.vsHouse}
                  records={records}
                  rowLabel={component.name}
                  group="house"
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <ChangeCells
                  change={component.vsScr}
                  records={records}
                  rowLabel={component.name}
                  group="scr"
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <td><a href={`${sourcePdf}#page=${component.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-5 page ${component.pdf_page}`}>{component.pdf_page}</a></td>
              </tr>
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Operations total</th>
                <AllocationCell
                  amount={control.gab_php}
                  records={listedRecords}
                  scopeKey="house"
                  rowLabel="Operations total"
                  printedAmount={control.gab_php}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <AllocationCell
                  amount={scrOperations}
                  records={listedRecords}
                  scopeKey="scr"
                  rowLabel="Operations total"
                  printedAmount={scrOperations}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <AllocationCell
                  amount={control.sv_php}
                  records={listedRecords}
                  scopeKey="senate"
                  rowLabel="Operations total"
                  printedAmount={control.sv_php}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <ChangeCells
                  change={opsVsHouse}
                  records={listedRecords}
                  rowLabel="Operations total"
                  group="house"
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <ChangeCells
                  change={opsVsScr}
                  records={listedRecords}
                  rowLabel="Operations total"
                  group="scr"
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <td><a href={`${sourcePdf}#page=${control.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-5 page ${control.pdf_page}`}>{control.pdf_page}</a></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">vs House Increase / Decrease / Net are the printed Annex A-5 columns.
          SCR uses the Annex A-4 printed component total when available; otherwise it carries House
          (A-4 is amendments-only). vs SCR Increase / Decrease come from SCR→2R project changes with
          House carry-forward where A-4 omitted the row (residual attributed so they sum to Net).
          Each amount cell shows how many listed A-5 Operations rows contribute and opens those records;
          printed peso totals can include residual control lines not shown as leaf rows.</p>
      </section>}
      {paps.length > 0 && <section className="panel">
        <h2>PAP totals as printed</h2>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="PAP totals as printed">
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>PAP</th>
                <th scope="col" className="num" rowSpan={2}>House bill</th>
                <th scope="col" className="num" rowSpan={2}>SCR</th>
                <th scope="col" className="num" rowSpan={2}>Senate</th>
                {printedChangeHeader('vs House', 'house')}
                {printedChangeHeader('vs SCR', 'scr')}
                <th scope="col" className="num" rowSpan={2}>PDF page</th>
              </tr>
              <tr>
                {printedChangeSubheaders('house')}
                {printedChangeSubheaders('scr')}
              </tr>
            </thead>
            <tbody>{papGroups.flatMap(({ component, rows }) => {
              const subtotal = componentTotals.get(component)
              return [
                <tr className="summary-group" key={`component:${component}`}>
                  <th scope="colgroup" colSpan={11}>{component}</th>
                </tr>,
                ...rows.map(pap => <tr key={pap.name}>
                  <td><div className="summary-status"><span>{pap.name}</span></div></td>
                  <AllocationCell
                    amount={pap.house_php}
                    records={pap.records}
                    scopeKey="house"
                    rowLabel={pap.name}
                    printedAmount={pap.house_php}
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <AllocationCell
                    amount={pap.scr_php}
                    records={pap.records}
                    scopeKey="scr"
                    rowLabel={pap.name}
                    printedAmount={pap.scr_php}
                    note={!pap.scrLinked ? 'carried House' : null}
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <AllocationCell
                    amount={pap.senate_php}
                    records={pap.records}
                    scopeKey="senate"
                    rowLabel={pap.name}
                    printedAmount={pap.senate_php}
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <ChangeCells
                    change={pap.vsHouse}
                    records={pap.records}
                    rowLabel={pap.name}
                    group="house"
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <ChangeCells
                    change={pap.vsScr}
                    records={pap.records}
                    rowLabel={pap.name}
                    group="scr"
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <td><a href={`${sourcePdf}#page=${pap.pdf_page}`} target="_blank" rel="noreferrer"
                    aria-label={`Open Annex A-5 page ${pap.pdf_page}`}>{pap.pdf_page}</a></td>
                </tr>),
                <tr className="summary-subtotal" key={`subtotal:${component}`}>
                  <th scope="row">Subtotal — {component}</th>
                  <AllocationCell
                    amount={subtotal.house}
                    records={subtotal.records}
                    scopeKey="house"
                    rowLabel={`Subtotal — ${component}`}
                    printedAmount={subtotal.house}
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <AllocationCell
                    amount={subtotal.scr}
                    records={subtotal.records}
                    scopeKey="scr"
                    rowLabel={`Subtotal — ${component}`}
                    printedAmount={subtotal.scr}
                    note={`${count(subtotal.withScr)} of ${count(rows.length)} in A-4`}
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <AllocationCell
                    amount={subtotal.senate}
                    records={subtotal.records}
                    scopeKey="senate"
                    rowLabel={`Subtotal — ${component}`}
                    printedAmount={subtotal.senate}
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <ChangeCells
                    change={subtotal.vsHouse}
                    records={subtotal.records}
                    rowLabel={`Subtotal — ${component}`}
                    group="house"
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <ChangeCells
                    change={subtotal.vsScr}
                    records={subtotal.records}
                    rowLabel={`Subtotal — ${component}`}
                    group="scr"
                    display={display}
                    delta={delta}
                    tone={tone}
                    openColumn={openColumn}
                  />
                  <td></td>
                </tr>,
              ]
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Operations total</th>
                <AllocationCell
                  amount={control.gab_php}
                  records={listedRecords}
                  scopeKey="house"
                  rowLabel="Operations total"
                  printedAmount={control.gab_php}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <AllocationCell
                  amount={scrOperations}
                  records={listedRecords}
                  scopeKey="scr"
                  rowLabel="Operations total"
                  printedAmount={scrOperations}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <AllocationCell
                  amount={control.sv_php}
                  records={listedRecords}
                  scopeKey="senate"
                  rowLabel="Operations total"
                  printedAmount={control.sv_php}
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <ChangeCells
                  change={opsVsHouse}
                  records={listedRecords}
                  rowLabel="Operations total"
                  group="house"
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <ChangeCells
                  change={opsVsScr}
                  records={listedRecords}
                  rowLabel="Operations total"
                  group="scr"
                  display={display}
                  delta={delta}
                  tone={tone}
                  openColumn={openColumn}
                />
                <td><a href={`${sourcePdf}#page=${control.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-5 page ${control.pdf_page}`}>{control.pdf_page}</a></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">Leaf PAP headings only — sub-program headings that roll up child PAPs are
          excluded to avoid double counting. Annex A-4 is amendments-only, so PAPs without an A-4 row
          carry the House amount for SCR (marked “carried House”). vs SCR uses that baseline.
          Subtotals and the Operations total tally with the Program totals section on House and Senate.
          View on each amount cell opens the listed A-5 rows for that column (House, SCR, Senate, or the
          matching increase / decrease / net set).</p>
      </section>}
      {viewer && <PrintedRecordsModal
        title={viewer.title}
        subtitle={viewer.subtitle}
        records={viewer.records}
        printedAmount={viewer.printedAmount}
        amountKey={viewer.amountKey}
        signed={viewer.signed}
        display={display}
        delta={delta}
        onClose={() => setViewer(null)}
      />}
      <section className="panel">
        <h2>Coverage and corroboration</h2>
        <p>The printed Operations totals leave a balance of {pesos.format(houseResidual)} in the House bill
          {' '}and {pesos.format(senateResidual)} in the Senate after subtracting the listed allocation rows.
          Local untouched rows contain {pesos.format(totals.untouched.house)} in House allocations.
        </p>
        {reference && <p>The published reference uses the same Annex A-5 PDF and agrees with the printed Operations totals.
          {' '}{count(totals.restored.count)} restorations are linked using BetterGov’s pairings after verifying both local source rows.
          Differences in the record counts remain visible.{' '}
          <a href={reference.page} target="_blank" rel="noreferrer">BetterGov DPWH second-reading comparison</a>
        </p>}
      </section>
      {reference && <details className="panel dpwh-summary-notes">
        <summary>Why the counts differ</summary>
        <p>The status summary follows BetterGov and combines the two Guagua drainage-road entries into one unchanged allocation. Annex A-5 prints
          a raise and a cut on <a href={`${sourcePdf}#page=129`} target="_blank" rel="noreferrer">page 129</a>.
          It also combines two Poblacion West building entries into one reduction. The annex prints a cut
          and a rename on <a href={`${sourcePdf}#page=230`} target="_blank" rel="noreferrer">pages 230–231</a>.
          Both groupings preserve the same funding totals.
        </p>
        <p>Six reviewed House links and the Guagua group reconcile the previously unmatched House amounts.
          One local untouched record remains above BetterGov’s count because the House ledger lists two Banga Pantar
          allocations that BetterGov groups together. The NEP-only count differs by one because the local Nagerong
          road link pairs records with different segment limits and remains under review.
        </p>
      </details>}
    </main>
  </div></DpwhChainReferences>
}
