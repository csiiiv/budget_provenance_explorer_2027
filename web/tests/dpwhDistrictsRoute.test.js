import test from 'node:test'
import assert from 'node:assert/strict'
import { districtUrl, readDistrictRoute } from '../src/dpwhDistrictsRoute.js'

test('district routes round-trip filters, search, sort direction and expanded offices', () => {
  const route = {
    group: 'district', scope: 'shared', basis: 'title_psgc', sort: 'senateCount',
    ascending: true, q: 'Peña & A+B', open: ['A|DEO', 'B|DEO'],
  }
  const url = districtUrl('https://example.org/?other=1#here', route)
  assert.deepEqual(readDistrictRoute(url.search), route)
  assert.equal(url.searchParams.get('other'), '1')
  assert.equal(url.hash, '#here')
})

test('invalid choices fall back and defaults leave the URL clean', () => {
  const url = 'https://example.org/?group=bad&basis=bad&sort=bad&scope=bad&dir=bad'
  assert.equal(districtUrl(url, readDistrictRoute(new URL(url).search)).search, '')
  assert.equal(readDistrictRoute('?sort=senate').ascending, false)
  assert.equal(readDistrictRoute('?dir=desc').ascending, false)
})
