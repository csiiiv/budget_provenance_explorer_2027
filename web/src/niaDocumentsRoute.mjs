// Query-string routing for nia-documents.html filters.
import { useEffect, useState } from 'react'

export const niaDocumentsDefaults = {
  drop: 'review',
  region: '',
  category: '',
  coverage: '',
  sort: 'gap',
  view: 'projects',
  strength: '',
  folder: '',
  page: '1',
  review: '',
  reviewStatus: '',
}

const choices = {
  drop: ['review', 'initial'],
  coverage: ['both', 'pow', 'photos', 'other', 'none'],
  sort: ['gap', 'review', 'amount', 'files', 'title'],
  view: ['projects', 'packages'],
  strength: ['strong', 'weak', 'review', 'unmatched'],
  review: ['', '1'],
  reviewStatus: ['', 'unreviewed', 'yes', 'no', 'unclear'],
}

export function readNiaDocumentsRoute(search = '') {
  const params = new URLSearchParams(typeof search === 'string' ? search : String(search || ''))
  const out = { ...niaDocumentsDefaults }
  for (const key of Object.keys(niaDocumentsDefaults)) {
    const value = params.get(key)
    if (value === null) continue
    if (choices[key] && !choices[key].includes(value)) continue
    out[key] = value
  }
  if (!/^[1-9]\d{0,8}$/.test(out.page)) out.page = '1'
  // Review mode implies the POW-only project view.
  if (out.review === '1') {
    out.view = 'projects'
    if (!out.coverage) out.coverage = 'pow'
    if (!out.reviewStatus) out.reviewStatus = 'unreviewed'
    if (out.sort === 'gap') out.sort = 'review'
  }
  if (out.view !== 'packages') {
    out.strength = ''
    out.folder = ''
  }
  return out
}

export function niaDocumentsRouteUrl(current, route) {
  const url = new URL(current, 'http://localhost')
  for (const key of Object.keys(niaDocumentsDefaults)) {
    const value = String(route[key] ?? niaDocumentsDefaults[key])
    if (value === niaDocumentsDefaults[key]) url.searchParams.delete(key)
    else url.searchParams.set(key, value)
  }
  // Preserve q / pkgQ owned by useDebouncedSearchParam.
  const currentParams = new URL(current, 'http://localhost').searchParams
  for (const key of ['q', 'pkgQ']) {
    const value = currentParams.get(key)
    if (value) url.searchParams.set(key, value)
    else url.searchParams.delete(key)
  }
  return `${url.pathname}${url.search}${url.hash}`
}

export function useNiaDocumentsRoute() {
  const [route, setRoute] = useState(() => readNiaDocumentsRoute(location.search))

  useEffect(() => {
    const onPop = () => setRoute(readNiaDocumentsRoute(location.search))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  function update(patch, { replace = false } = {}) {
    const next = { ...readNiaDocumentsRoute(location.search), ...patch }
    if (patch.page == null && Object.keys(patch).some(key => key !== 'page')) {
      next.page = '1'
    }
    if (next.review === '1') {
      next.view = 'projects'
      next.coverage = next.coverage || 'pow'
      next.reviewStatus = next.reviewStatus || 'unreviewed'
      if (!patch.sort && next.sort === 'gap') next.sort = 'review'
    }
    if (next.view !== 'packages') {
      next.strength = ''
      next.folder = ''
    }
    const href = niaDocumentsRouteUrl(location.href, next)
    if (href !== `${location.pathname}${location.search}${location.hash}`) {
      history[replace ? 'replaceState' : 'pushState'](history.state, '', href)
    }
    setRoute(readNiaDocumentsRoute(location.search))
  }

  return { route, update }
}
