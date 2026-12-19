/**
 * Viewport GeoJSON tile loader for LGU FMR proposal alignments (GEOAGRI).
 *
 * Pattern ported from DPWN_NEP_API/DA_FMR_DATA/geoagri_national_explorer.html:
 *   - hard-cap tiles per request, debounce, generation counter
 *   - LRU prune so pan/zoom does not grow unbounded
 *
 * Matched GEOAGRI tiles: data/fmr/geoagri/tiles/{8|9}/… (build_fmr_web_tiles.py)
 * Full LGU proposals:    data/fmr/lgu_proposals/tiles/{10|11}/… (build_lgu_proposal_tiles.py)
 */

export const TILE_MIN_Z = 8
export const TILE_DETAIL_Z = 9
export const GEOAGRI_COLOR = '#16a34a'       // strong match
export const GEOAGRI_COLOR_WEAK = '#a3e635'  // possible / other tiers

/** Finer pyramid for the full LGU shapefile layer. */
export const LGU_TILE_MIN_Z = 10
export const LGU_TILE_DETAIL_Z = 11

/** API masterlist layer: every harvested GEOAGRI API record (points/ends). */
export const MASTERLIST_COLOR = '#f59e0b'        // amber — evaluated records
export const MASTERLIST_COLOR_WEAK = '#fcd34d'   // for-evaluation records
export const MASTERLIST_MIN_Z = 5               // points are cheap; show early

/** API path tiles: full road alignments from the complete-dataset harvest
 * (build_api_path_tiles.py). Dots cover z5–z9; real paths load at z10+. */
export const API_PATH_TILE_URL = (z, x, y) => `data/fmr/api_paths/tiles/${z}/${x}/${y}.geojson`
export const API_PATH_COLOR = '#f59e0b'
export const API_PATH_MIN_Z = 10
export const API_PATH_DETAIL_Z = 11

const MATCHED_TILE_URL = (z, x, y) => `data/fmr/geoagri/tiles/${z}/${x}/${y}.geojson`
/** Full national LGU proposal alignments (raw shapefile pyramid). */
export const LGU_PROPOSAL_TILE_URL = (z, x, y) =>
  `data/fmr/lgu_proposals/tiles/${z}/${x}/${y}.geojson`
export const LGU_PROPOSAL_COLOR = '#0d9488'  // teal — distinct from matched green

const MAX_TILES_PER_LOAD = 48
const CACHE_SOFT = 100
const CACHE_HARD = 72
const DEBOUNCE_MS = 120

function lng2tile(lng, z) {
  return Math.floor((lng + 180) / 360 * 2 ** z)
}

function lat2tile(lat, z) {
  const r = (lat * Math.PI) / 180
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z)
}

export function tileLevel(zoom, minZ = TILE_MIN_Z, detailZ = TILE_DETAIL_Z) {
  if (zoom < minZ) return null
  return zoom >= detailZ ? detailZ : minZ
}

function viewportTiles(map, z) {
  const b = map.getBounds()
  const x0 = Math.max(0, lng2tile(b.getWest(), z))
  const x1 = Math.min(2 ** z - 1, lng2tile(b.getEast(), z))
  const y0 = Math.max(0, lat2tile(Math.min(b.getNorth(), 85), z))
  const y1 = Math.min(2 ** z - 1, lat2tile(Math.max(b.getSouth(), -85), z))
  const out = []
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) out.push({ z, x, y, key: `${z}/${x}/${y}` })
  }
  return out
}

/**
 * Create a tile controller bound to one map + geojson source id.
 * Call schedule() on moveend/zoomend and whenever the layer is toggled on.
 *
 * @param {object} [opts]
 * @param {string|((z:number,x:number,y:number)=>string)} [opts.tileUrl]
 * @param {(f:object)=>string} [opts.featureKey]
 * @param {number} [opts.minZ]
 * @param {number} [opts.detailZ]
 */
export function createGeoagriTileController(
  map,
  sourceId,
  tileUrl = MATCHED_TILE_URL,
  featureKey = (f) => `${f.properties?.chain}:${f.properties?.pid}`,
  { minZ = TILE_MIN_Z, detailZ = TILE_DETAIL_Z } = {},
) {
  const keyFn = featureKey
  const urlOf = typeof tileUrl === 'function'
    ? tileUrl
    : (z, x, y) => `${tileUrl}/${z}/${x}/${y}.geojson`
  const tileCache = new Map()   // key -> FeatureCollection
  const inflight = new Map()    // key -> Promise
  let tileGen = 0
  let timer = null

  async function fetchTile(key) {
    if (tileCache.has(key)) return tileCache.get(key)
    if (inflight.has(key)) return inflight.get(key)
    const [z, x, y] = key.split('/')
    const p = fetch(urlOf(+z, +x, +y), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { type: 'FeatureCollection', features: [] }))
      .then((gj) => {
        tileCache.set(key, gj)
        inflight.delete(key)
        return gj
      })
      .catch(() => {
        inflight.delete(key)
        const empty = { type: 'FeatureCollection', features: [] }
        tileCache.set(key, empty)
        return empty
      })
    inflight.set(key, p)
    return p
  }

  function rebuild() {
    const source = map.getSource(sourceId)
    if (!source) return
    const z = tileLevel(map.getZoom(), minZ, detailZ)
    if (z == null) {
      source.setData({ type: 'FeatureCollection', features: [] })
      return
    }
    const keys = viewportTiles(map, z).map((t) => t.key)
    const seen = new Set()
    const features = []
    for (const key of keys) {
      const gj = tileCache.get(key)
      if (!gj) continue
      for (const f of gj.features) {
        const id = keyFn(f)
        if (seen.has(id)) continue
        seen.add(id)
        // Read the full alignment before MapLibre clips it to display tiles.
        if (f.properties.start_lat == null) {
          const parts = f.geometry.coordinates
          const [start_lng, start_lat] = parts[0][0]
          const [end_lng, end_lat] = parts.at(-1).at(-1)
          Object.assign(f.properties, { start_lat, start_lng, end_lat, end_lng, parts: parts.length })
        }
        features.push(f)
      }
    }
    source.setData({ type: 'FeatureCollection', features })
  }

  async function load() {
    const z = tileLevel(map.getZoom(), minZ, detailZ)
    const source = map.getSource(sourceId)
    if (!source) return
    if (z == null) {
      source.setData({ type: 'FeatureCollection', features: [] })
      return
    }
    const capped = viewportTiles(map, z).slice(0, MAX_TILES_PER_LOAD)
    const gen = ++tileGen
    await Promise.all(capped.map((t) => fetchTile(t.key)))
    if (gen !== tileGen) return
    rebuild()
    if (tileCache.size > CACHE_SOFT) {
      const keep = new Set(capped.map((t) => t.key))
      for (const k of [...tileCache.keys()]) {
        if (tileCache.size <= CACHE_HARD) break
        if (!keep.has(k)) tileCache.delete(k)
      }
    }
  }

  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(load, DEBOUNCE_MS)
  }

  function clear() {
    clearTimeout(timer)
    tileGen += 1
    const source = map.getSource(sourceId)
    if (source) source.setData({ type: 'FeatureCollection', features: [] })
  }

  return { schedule, clear, load, minZ, detailZ }
}
