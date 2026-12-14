import { useEffect, useRef, useState } from 'react'
import { basisLabels } from './dpwhDistricts.js'

const options = {
  group: ['office', 'region', 'province', 'district'],
  scope: ['all', 'single', 'shared', 'none'],
  basis: ['all', ...Object.keys(basisLabels), 'flagged'],
  sort: ['name', 'houseCount', 'house', 'senateCount', 'senate'],
}

export function readDistrictRoute(search) {
  const params = new URLSearchParams(search)
  const route = { q: params.get('q') ?? '', open: params.getAll('open') }
  for (const [key, choices] of Object.entries(options)) {
    const value = params.get(key)
    route[key] = choices.includes(value) ? value : choices[0]
  }
  const dir = params.get('dir')
  route.ascending = dir === 'asc' || (dir !== 'desc' && route.sort === 'name')
  return route
}

export function districtUrl(current, route) {
  const url = new URL(current)
  const params = url.searchParams
  for (const [key, choices] of Object.entries(options)) {
    if (route[key] === choices[0]) params.delete(key)
    else params.set(key, route[key])
  }
  if (route.ascending === (route.sort === 'name')) params.delete('dir')
  else params.set('dir', route.ascending ? 'asc' : 'desc')
  if (route.q) params.set('q', route.q)
  else params.delete('q')
  params.delete('open')
  for (const id of route.open) params.append('open', id)
  return url
}

export function useDistrictRoute() {
  const [route, setRoute] = useState(() => readDistrictRoute(location.search))
  const typing = useRef(false)
  function endSearch() { typing.current = false }
  useEffect(() => {
    function restore() {
      endSearch()
      setRoute(readDistrictRoute(location.search))
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  function update(patch) {
    const next = { ...route, ...patch }
    if (patch.group) next.open = []
    const url = districtUrl(location.href, next)
    // Keep a single history entry for each search edit.
    const searching = 'q' in patch
    const replace = searching && typing.current
    typing.current = searching
    if (url.href !== location.href) {
      if (replace) history.replaceState(history.state, '', url)
      else history.pushState(history.state, '', url)
    }
    setRoute(next)
  }
  return { route, update, endSearch }
}
