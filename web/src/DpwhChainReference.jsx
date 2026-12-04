import React, { createContext, lazy, Suspense, useContext, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

const Drawer = lazy(() => import('./Dpwh.jsx').then(module => ({ default: module.DpwhChainDrawer })))
const ChainReferenceContext = createContext(null)
let chainIndex

function loadChains() {
  chainIndex ??= fetch(new URL('data/dpwh.json', window.location.href))
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    })
    .then(bundle => new Map(bundle.chains.map(chain => [chain.id, chain])))
    .catch(error => {
      chainIndex = undefined
      throw error
    })
  return chainIndex
}

function DrawerMessage({ id, error, onClose }) {
  return <aside className="detail open" aria-label="Project details" onKeyDown={event => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }}>
    <div className="drawer-header">
      <button className="close" type="button" autoFocus onClick={onClose} aria-label="Close project details">✕</button>
      <h3>{id}</h3>
    </div>
    <div className="drawer-body" role={error ? 'alert' : 'status'}>
      {error || 'Loading project details…'}
    </div>
  </aside>
}

function ChainDrawer({ selection, onClose }) {
  const { id, chain, container } = selection
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (chain) return
    let active = true
    loadChains()
      .then(chains => {
        const match = chains.get(id)
        if (!match) throw new Error('Chain was not found in the DPWH export.')
        if (active) setResult({ chain: match })
      })
      .catch(error => {
        if (active) setResult({ error: error.message })
      })
    return () => { active = false }
  }, [chain, id])

  const record = chain ?? result?.chain
  return createPortal(
    record ? (
      <Suspense fallback={<DrawerMessage id={id} onClose={onClose} />}>
        <Drawer chain={record} onClose={onClose} />
      </Suspense>
    ) : <DrawerMessage id={id} error={result?.error} onClose={onClose} />,
    container,
  )
}

export function DpwhChainReferences({ children }) {
  const [selection, setSelection] = useState(null)
  function open(id, trigger, chain) {
    setSelection({ id, trigger, chain, container: trigger.closest('dialog') ?? document.body })
  }
  function close() {
    const trigger = selection?.trigger
    setSelection(null)
    requestAnimationFrame(() => trigger?.focus())
  }
  return <ChainReferenceContext.Provider value={open}>
    {children}
    {selection && <ChainDrawer key={selection.id} selection={selection} onClose={close} />}
  </ChainReferenceContext.Provider>
}

export function DpwhChainReference({ chainId, chain, children, ...props }) {
  const open = useContext(ChainReferenceContext)
  return <button type="button" className="linkish" {...props}
    onClick={event => open(chainId, event.currentTarget, chain)}>
    {children ?? chainId}
  </button>
}
