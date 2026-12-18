// Query-string routing for the Senate second-reading documents page. Extends
// the findings route param set with coverage-bucket, disposition and OO
// amendment-folder filters that only this page understands.
import { useEffect, useState } from 'react'

const defaults = {
  group: 'pap', region: '', officeType: '',
  bucket: '', disposition: '', oo: '',
  metric: 'php', scale: 'absolute', chart: '12',
  q: '', recordPage: '1',
}
const choices = {
  group: ['pap', 'office'], bucket: ['none', 'partial', 'complete', 'unchecked'],
  disposition: ['cut', 'reduced', 'raised', 'added', 'restored', 'renamed', 'unchanged', 'untouched'],
  oo: ['', '1', '0'], metric: ['php', 'count'], scale: ['absolute', 'percentage'], chart: ['12', 'all'],
}

export function readSenateDocumentsRoute(search) {
  const params = new URLSearchParams(search)
  const out = { ...defaults }
  for (const key of Object.keys(defaults)) {
    const value = params.get(key)
    if (value !== null && (!choices[key] || choices[key].includes(value))) out[key] = value
  }
  if (!/^[1-9]\d{0,8}$/.test(out.recordPage)) out.recordPage = '1'
  if (out.group !== 'office') { out.region = ''; out.officeType = '' }
  return out
}

function routeUrl(current, route) {
  const url = new URL(current)
  for (const key of Object.keys(defaults)) {
    const value = String(route[key] ?? defaults[key])
    if (value === defaults[key]) url.searchParams.delete(key)
    else url.searchParams.set(key, value)
  }
  return url
}

export function useSenateDocumentsRoute() {
  const [route, setRoute] = useState(() => readSenateDocumentsRoute(location.search))
  useEffect(() => {
    const onPop = () => setRoute(readSenateDocumentsRoute(location.search))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  function update(patch, { replace = false } = {}) {
    const next = { ...readSenateDocumentsRoute(location.search), ...patch }
    const url = routeUrl(location.href, next)
    if (url.href !== location.href) {
      history[replace ? 'replaceState' : 'pushState'](history.state, '', url)
    }
    setRoute(readSenateDocumentsRoute(location.search))
  }
  return { route, update }
}
