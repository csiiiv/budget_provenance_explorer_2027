import { allocationStages, hasStageRecord, houseTransition } from './allocationStages.mjs'
import { createPortal } from 'react-dom'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { classifiers, loadProgram } from './summaryRecords.mjs'
import './dpwhSummary.css'

const Detail = lazy(() => import('./Detail.jsx'))
const DpwhDrawer = lazy(() => import('./Dpwh.jsx').then(m => ({ default: m.DpwhChainDrawer })))
const NiaDrawer = lazy(async () => {
  const { adapt, Evidence } = await import('./Nia.jsx')
  return { default: function NiaEvidence({ chains, chain, ...props }) {
    const projects = useMemo(() => chains.map(adapt), [chains])
    return <Evidence {...props} projects={projects} rec={projects.find(p => p.id === chain.id)} />
  } }
})

export function RecordDrawer({ program, bundle, chain, initialStage, onClose }) {
  const [selection, setSelection] = useState({ chain, stage: initialStage })
  const rec = selection.chain
  const props = {
    initialStage: selection.stage ?? (rec.secondReading ? 'secondReading' : undefined),
    onClose,
    onJump(id, stage) {
      const target = bundle.chains.find(item => item.id === id)
      if (target) setSelection({ chain: target, stage })
    },
  }
  return <Suspense fallback={<p role="status">Loading evidence…</p>}>
    {program === 'dpwh' ? <DpwhDrawer chain={rec} initialStage={selection.stage} onClose={onClose} />
      : program === 'nia' ? <NiaDrawer key={rec.id} {...props} chain={rec} chains={bundle.chains} sources={bundle.sources} />
        : <Detail key={rec.id} {...props} rec={rec} projects={bundle.chains} />}
  </Suspense>
}

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })

function titleOf(chain, stage) {
  if (stage === 'house') return chain.house?.title || chain.secondReading?.hb_title || chain.title || chain.id
  const row = chain.secondReading
  return row?.senate_title || row?.hb_title || chain.title || chain.house?.title || chain.nep?.title || chain.id
}

function ChainRow({ record, stage, onSelect, houseBaseline }) {
  const { chain, title, amounts, key } = record
  const group = chain.allocationGroup
  const houseIds = group?.houseRows.map(row => row.id) ??
    [chain.house?.id || (chain.house_m != null ? chain.id : null)].filter(Boolean)
  const senateIds = group?.annexRows.map(row => row.id) ??
    [chain.secondReadingCut?.id, chain.secondReading?.id].filter(Boolean)
  const houseTitle = chain.house?.title || chain.title || chain.secondReading?.hb_title
  const senateTitle = chain.secondReading?.senate_title
  function sourceCell(ids, amount, tab, note) {
    return <td className="num">
      {ids.length > 0 ? <button className="linkish" onClick={event => onSelect(event, chain, tab)}>
        {ids.map(id => <div key={id}>{id}</div>)}
      </button> : '—'}
      <div>{pesos.format(amount)}</div>
      {note && <small>{note}</small>}
    </td>
  }
  if (houseBaseline) return <tr>
    <td>
      <button className="linkish" style={{ textAlign: 'left' }}
        onClick={event => onSelect(event, chain, amounts.house ? 'house' : 'nep')}>{title}</button>
      {chain.nep?.title && title !== chain.nep.title && <div><small>NEP · {chain.nep.title}</small></div>}
      <div><small>Chain · {chain.id}</small></div>
      {key === 'cut' && chain.secondReading?.sv_php > 0 &&
        <button className="linkish" onClick={event => onSelect(event, chain, 'secondReading')}>
          Restored in SGAB · {pesos.format(chain.secondReading.sv_php)}
        </button>}
    </td>
    {sourceCell(chain.nep ? [chain.nep.id] : [], amounts.nep, 'nep')}
    {sourceCell(amounts.house ? [chain.house?.id ?? chain.id] : [], amounts.house, 'house',
      key === 'cut' ? 'Removed by House' : '')}
  </tr>
  return <tr>
    <td>
      <button className="linkish" style={{ textAlign: 'left' }}
        onClick={event => onSelect(event, chain, stage === 'house' ? 'house' : chain.secondReading ? 'secondReading' : undefined)}>
        {title}
      </button>
      {houseTitle && senateTitle && houseTitle !== senateTitle &&
        <div><small>{stage === 'house' ? 'SGAB · ' + senateTitle : 'HGAB · ' + houseTitle}</small></div>}
      <div><small>Chain · {chain.id}</small></div>
      {chain.possibleEdit && <div>Possible edit · {chain.possibleEdit.basis}</div>}
      {group && <div>Reviewed allocation group</div>}
    </td>
    {sourceCell(houseIds, amounts.house, 'house')}
    {sourceCell(senateIds, amounts.senate, 'secondReading',
      key === 'cut' ? 'Removed' : key === 'untouched' ? 'Carried from HGAB' : chain.secondReadingCut ? 'Cut and replacement' : '')}
  </tr>
}

function RecordsDialog({ program, status, label, href, initial, onClose, stage, houseBaseline }) {
  const dialog = useRef(null)
  const trigger = useRef(null)
  function selectChain(event, chain, tab) {
    trigger.current = event.currentTarget
    setSelected({ chain, tab })
  }
  function closeDrawer() {
    setSelected(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const [bundle, setBundle] = useState(initial)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)
  const [limit, setLimit] = useState(50)
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    if (!initial) loadProgram(program).then(setBundle).catch(err => setError(err.message))
    return () => el.close()
  }, [program, initial])
  const records = useMemo(() => {
    if (!bundle) return []
    const rows = []
    for (const chain of bundle.chains) {
      if (houseBaseline) {
        const amounts = houseTransition(chain, houseBaseline)
        if (!amounts || (status && amounts.key !== status)) continue
        const title = chain.house?.title || chain.title || chain.nep?.title || chain.id
        rows.push({ chain, key: amounts.key, amounts, title })
        continue
      }
      const key = classifiers[program](chain, bundle.operations)
      if (!key || (status && key !== status)) continue
      const amounts = allocationStages(chain, key)
      if (stage && !hasStageRecord(stage, amounts[stage], key)) continue
      rows.push({ chain, key, amounts, title: titleOf(chain, stage) })
    }
    return rows
  }, [bundle, program, status, stage, houseBaseline])
  const needle = query.trim().toLowerCase()
  const matches = records.filter(({ chain, title }) => [
    title, chain.title, chain.id, chain.nep?.id, chain.nep?.title, chain.house?.id, chain.house?.title, chain.secondReading?.id,
    chain.secondReading?.hb_title, chain.secondReading?.senate_title, chain.secondReadingCut?.id,
    chain.possibleEdit?.id, ...(chain.allocationGroup?.houseRows.map(row => row.id) ?? []),
    ...(chain.allocationGroup?.annexRows.map(row => row.id) ?? []),
  ]
    .join(' ').toLowerCase().includes(needle))
  const removalList = status === 'cut' && (houseBaseline || stage !== 'house')
  const stageName = houseBaseline ? 'NEP → HGAB' : stage === 'house' ? 'HGAB' : 'SGAB'

  return <dialog ref={dialog} className="dpwh-summary-record-dialog" aria-label={label}
    onCancel={event => { event.preventDefault(); selected ? closeDrawer() : onClose() }}>
    <div className="dpwh-summary-record-inner" inert={selected ? true : undefined}>
      <div className="dpwh-summary-record-head">
        <div>
          <h3>{program.toUpperCase()} · {label}{stage && ' · ' + stageName}</h3>
          {(stage || removalList) && bundle && <p>{removalList
            ? pesos.format(matches.reduce((sum, row) => sum + row.amounts[houseBaseline ? 'nep' : 'house'], 0)) + ' removed · ₱0 remaining'
            : pesos.format(matches.reduce((sum, row) => sum + row.amounts[stage], 0))}</p>}
          <a href={href}>{houseBaseline ? 'Open provenance explorer' : 'Open title comparison'}</a>
        </div>
        <button className="dpwh-summary-record-close" onClick={onClose}>Close</button>
      </div>
      {error ? <p role="alert">{error}</p> : !bundle ? <p role="status">Loading records…</p> : <>
        <label className="dpwh-summary-record-search">Search chains ({matches.length.toLocaleString()})
          <input type="search" placeholder="Project or ID" value={query}
            onChange={event => { setQuery(event.target.value); setLimit(50) }} />
        </label>
        <div className="tablewrap dpwh-summary-record-table">
          <table>
            <thead><tr><th>Project chain</th><th className="num">{houseBaseline ? 'NEP' : 'HGAB'} source</th><th className="num">{houseBaseline ? 'HGAB' : 'SGAB'} source</th></tr></thead>
            <tbody>{matches.slice(0, limit).map(record =>
              <ChainRow houseBaseline={houseBaseline} key={record.chain.id} record={record} stage={stage} onSelect={selectChain} />
            )}</tbody>
          </table>
          {!matches.length && <p>No matching projects.</p>}
        </div>
        {matches.length > limit && <button className="dpwh-summary-record-close" onClick={() => setLimit(limit + 50)}>Show more</button>}
      </>}
    </div>
    {selected && <RecordDrawer key={selected.chain.id} program={program} bundle={bundle}
      chain={selected.chain} initialStage={selected.tab}
      onClose={closeDrawer} />}
  </dialog>
}

export default function RecordsLink({ program, status, label, bundle, stage, houseBaseline, children, ...props }) {
  const [open, setOpen] = useState(false)
  return <>
    <a {...props} onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      setOpen(true)
    }}>{children}</a>
    {open && createPortal(<RecordsDialog houseBaseline={houseBaseline} stage={stage} program={program} status={status} label={label} href={props.href}
      initial={bundle} onClose={() => setOpen(false)} />, document.body)}
  </>
}

export function AllocationCell({ program, stage, status, label, filterLabel = label, entry, bundle, format, houseBaseline, href }) {
  const stageName = stage === 'house' ? 'HGAB' : 'SGAB'
  const prefix = program === 'fmr' ? 'FMR' : program
  const query = status ? '?' + new URLSearchParams({ house_second_reading: filterLabel }) : ''
  const n = entry?.[stage + 'Count'] ?? 0
  const removed = status === 'cut' && (stage === 'senate' || houseBaseline)
  const noun = n === 1 ? 'chain' : 'chains'
  const text = n.toLocaleString('en-PH') + ' ' + noun
  return <td className={'num allocation-' + stage}>
    {entry?.[stage + 'Count'] == null ? <span aria-label="Not applicable">—</span> : <>
      {n ? <RecordsLink program={program} status={status} stage={stage} label={label} bundle={bundle}
        houseBaseline={houseBaseline} href={href ?? './' + prefix + '-titles.html' + query}
        aria-label={[program.toUpperCase(), label, stageName, text].join(' · ')}>
        {text}
      </RecordsLink> : <span className="allocation-empty">0 records</span>}
      <div title={pesos.format(removed && !entry[stage] ? entry.house : entry[stage]) + (removed ? ' removed · ₱0 remaining' : '')}>
        {format(entry[stage])}
      </div>
    </>}
  </td>
}
