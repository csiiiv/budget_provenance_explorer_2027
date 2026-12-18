import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader } from './SiteHeader.jsx'
import { fileIndex, projectUrl, searchFiles } from './niaFiles.mjs'
import './styles.css'
import './niaFiles.css'

const fmt = n => n.toLocaleString('en-PH')
const peso = n => n == null ? '' : '₱' + (n / 1e6).toLocaleString('en-PH', {
  maximumFractionDigits: 3,
}) + 'M'
const limit = 50
const params = new URLSearchParams(location.search)
const ancestors = path => path.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/'))

function Branch({ node, active, expanded, toggle, select }) {
  const open = expanded.has(node.path)
  return <li>
    <div className="nf-branch" data-current={active === node.path}>
      {node.children.length ? <button aria-expanded={open} aria-label={(open ? 'Collapse ' : 'Expand ') + node.name}
        onClick={() => toggle(node.path)}>{open ? '⌄' : '›'}</button> : <span />}
      <button className="nf-folder" title={node.path} onClick={() => select(node.path)}
        aria-current={active === node.path ? 'location' : undefined}>
        <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path fill="currentColor" d="M1 4q0-1 1-1h6l2 2h8q1 0 1 1v10H1z"/></svg>
        <span>{node.name}</span><small>{fmt(node.count)}</small>
      </button>
    </div>
    {open && <ul>{node.children.map(child => <Branch key={child.path} node={child}
      {...{ active, expanded, toggle, select }} />)}</ul>}
  </li>
}

function Explorer({ index }) {
  const { files, folders } = index
  const [path, setPath] = useState(folders.has(params.get('folder')) ? params.get('folder') : '')
  const [expanded, setExpanded] = useState(() => new Set(ancestors(path || 'POW for review')))
  const [query, setQuery] = useState(params.get('q') || '')
  const types = ['PDF', 'Image', 'Office', 'Other', 'Matched', 'Unmatched']
  if (files.some(file => file.local)) types.push('Local only')
  const [type, setType] = useState(types.includes(params.get('type')) ? params.get('type') : '')
  const [page, setPage] = useState(0)
  const results = useMemo(() => searchFiles(files, path, query, type), [files, path, query, type])
  const matchedCount = useMemo(() => files.filter(f => f.match).length, [files])
  const offset = page * limit
  const node = folders.get(path)
  function select(next) {
    setPath(next)
    setExpanded(new Set([...expanded, ...ancestors(next)]))
    setPage(0)
  }
  function toggle(key) {
    const next = new Set(expanded)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setExpanded(next)
  }
  function reset() {
    select('')
    setQuery('')
    setType('')
  }
  useEffect(() => {
    const url = new URL(location.href)
    for (const [key, value] of Object.entries({ folder: path, q: query, type })) {
      if (value) url.searchParams.set(key, value)
      else url.searchParams.delete(key)
    }
    history.replaceState(history.state, '', url)
  }, [path, query, type])
  return <main className="nf">
    <div className="nf-tools">
      <input type="search" value={query} aria-label="Search filenames and paths"
        placeholder="Search filenames and paths, e.g. Nueva Vizcaya 5.5M"
        onChange={e => { setQuery(e.target.value); setPage(0) }} />
      <select aria-label="Filter files" value={type} onChange={e => { setType(e.target.value); setPage(0) }}>
        <option value="">All files</option>{types.map(t => <option key={t}>{t}</option>)}
      </select>
      <button className="chip" onClick={reset}>Reset</button>
    </div>
    <div className="nf-layout">
      <aside className="panel" aria-label="Folder tree">
        <button className="nf-root" onClick={() => select('')}>All folders <small>{fmt(files.length)} files</small></button>
        <ul>{folders.get('').children.map(child => <Branch key={child.path} node={child}
          active={path} {...{ expanded, toggle, select }} />)}</ul>
      </aside>
      <section className="panel nf-list">
        <div className="nf-top">
          <nav aria-label="Folder path">
            <button onClick={() => select('')}>All folders</button>
            {path && ancestors(path).map(key => <React.Fragment key={key}> / <button
              onClick={() => select(key)}>{folders.get(key).name}</button></React.Fragment>)}
          </nav>
          {node.driveId && <a href={'https://drive.google.com/drive/u/0/folders/' + node.driveId}
            target="_blank" rel="noreferrer">Open folder in Drive ↗</a>}
        </div>
        <div className="nf-top">
          <span role="status">{results.length ? fmt(offset + 1) + '–' + fmt(Math.min(offset + limit, results.length)) + ' of ' : ''}
            {fmt(results.length)} files · includes subfolders · {fmt(matchedCount)} matched to a project</span>
          {results.length > limit && <div>
            <button className="chip" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>{' '}
            <button className="chip" disabled={offset + limit >= results.length} onClick={() => setPage(page + 1)}>Next</button>
          </div>}
        </div>
        {!results.length && <p>No files found in this selection. <button className="chip" onClick={reset}>Show all files</button></p>}
        {results.slice(offset, offset + limit).map(file => <div key={file.path} className="nf-row">
          <span className="nf-ext" data-type={file.type}>{file.ext}</span>
          <div><a href={file.url} target="_blank" rel="noreferrer">{file.name} ↗</a>
            <button className="nf-path" title="Browse this folder" onClick={() => select(file.dir.path)}>{file.dir.path}</button>
            {file.match && <div className="nf-match">
              <span className="nf-match-label">Matched</span>
              <a href={projectUrl(file.match.senateId)} title={file.match.title}>
                {file.match.senateId}
                {file.match.amount != null ? ` · ${peso(file.match.amount)}` : ''}
                {' · '}{file.match.title}
              </a>
            </div>}
          </div>
          {file.local && <small>Local only</small>}
        </div>)}
      </section>
    </div>
  </main>
}

function App() {
  const [index, setIndex] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch('./data/nia-files.json').then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    }).then(data => setIndex(fileIndex(data))).catch(err => setError(err.message))
  }, [])
  return <>
    <PageHeader program="nia" section="files" title="NIA File Explorer"
      sub="Browse the POW review and PBC inventories. Strong package matches link each file to its Senate project." />
    {error ? <main role="alert">Unable to load files. {error}</main>
      : index ? <Explorer index={index} /> : <main role="status">Loading files…</main>}
  </>
}
createRoot(document.getElementById('app')).render(<App />)
