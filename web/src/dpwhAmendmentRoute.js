// Query strings keep filtered views and dialogs addressable on a static site.
import { useEffect, useState } from 'react'
import { documentTypes } from './dpwhDocumentTypes.mjs'

const defaults = { q: '', scope: 'amendments', type: '', coverage: '', project: '', modal: '' }
const filters = {
  scope: new Set(['amendments', 'supplement', 'assessment']),
  type: new Set(['', ...documentTypes.map(([key]) => key)]),
  coverage: new Set(['', 'all', 'missing', 'unknown']),
  modal: new Set(['', 'justification', 'documents', 'provenance']),
}

export function amendmentProjectId(project) {
  return `${project.isPrimary ? 'primary' : 'supplemental'}/${project.sheet}/${project.row}`
}

function readRoute(search) {
  const params = new URLSearchParams(search)
  const route = { ...defaults }
  for (const key of Object.keys(defaults)) {
    const value = params.get(key)
    if (value !== null && (!filters[key] || filters[key].has(value))) route[key] = value
  }
  if (!route.project || !route.modal) {
    route.project = ''
    route.modal = ''
  }
  return route
}

export function useAmendmentRoute() {
  const [route, setRoute] = useState(() => readRoute(window.location.search))

  useEffect(() => {
    const restoreRoute = () => setRoute(readRoute(window.location.search))
    window.addEventListener('popstate', restoreRoute)
    return () => window.removeEventListener('popstate', restoreRoute)
  }, [])

  function update(patch, { replace = false, modalEntry = false } = {}) {
    const url = new URL(window.location.href)
    const next = { ...readRoute(url.search), ...patch }
    for (const [key, defaultValue] of Object.entries(defaults)) {
      if (next[key] === defaultValue) url.searchParams.delete(key)
      else url.searchParams.set(key, next[key])
    }
    if (url.href !== window.location.href) {
      const state = replace ? window.history.state : { amendmentModalEntry: modalEntry }
      window.history[replace ? 'replaceState' : 'pushState'](state, '', url)
    }
    setRoute(readRoute(url.search))
  }

  function openModal(project, modal) {
    update({ project: amendmentProjectId(project), modal }, { modalEntry: true })
  }

  function closeModal() {
    if (window.history.state?.amendmentModalEntry) window.history.back()
    else update({ project: '', modal: '' }, { replace: true })
  }

  return { route, update, openModal, closeModal }
}
