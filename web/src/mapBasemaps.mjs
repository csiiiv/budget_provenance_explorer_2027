export const DEFAULT_BASEMAP = 'satellite'

// Esri World Imagery serves real tiles to ~z19 in PH cities and z17-18 in
// rural areas. Beyond the deepest real tile for a location, the server
// answers HTTP 200 with a fixed "Map data not yet available" placeholder
// JPEG instead of a 404. A custom protocol detects that placeholder and
// re-raises it as a 404 so MapLibre's own machinery takes over: it retains
// and GPU-upscales the nearest loaded real ancestor tile, and camera zoom
// beyond the source maxzoom also overzooms natively. Result: every map view
// can zoom as deep as the camera allows while always showing the latest
// tile imagery actually available for that location.
const IMAGERY_MAX_TILE_ZOOM = 19

// Placeholder signature: byte-identical 2521-byte JPEG served everywhere
// Esri lacks imagery; FNV-1a over the full bytes is 0x92d9118f. Hashing the
// whole tile (not just the header) keeps real tiles from matching.
const PLACEHOLDER_FNV1A = 0x92d9118f

const IMAGERY_URL = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile'
const PROTOCOL = 'esri-imagery'
const TILE_URL_PATTERN = new RegExp(`^${PROTOCOL}://(\\d+)/(\\d+)/(\\d+)$`)

function fnv1a(bytes) {
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

// Raster tile requests run on the main thread, so one main-thread
// registration covers every map instance. Registered before the first map
// is created; the guard keeps repeat calls cheap.
function registerImageryProtocol(lib) {
  if (registerImageryProtocol.done) return
  registerImageryProtocol.done = true
  lib.addProtocol(PROTOCOL, async (params, abortController) => {
    const match = TILE_URL_PATTERN.exec(params.url)
    if (!match) throw new Error(`Unrecognized imagery tile URL: ${params.url}`)
    const [, z, y, x] = match
    const response = await fetch(`${IMAGERY_URL}/${z}/${y}/${x}`, {
      signal: abortController.signal,
      mode: 'cors',
    })
    if (!response.ok) {
      const error = new Error(`Imagery tile request failed: ${response.status} ${response.statusText}`)
      error.status = response.status
      throw error
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (fnv1a(bytes) === PLACEHOLDER_FNV1A) {
      // Esri has no imagery at this zoom for this location. Report it as a
      // 404 so MapLibre renders the nearest real ancestor tile upscaled,
      // rather than painting the gray "Map data not yet available" slab.
      const error = new Error('No imagery available at this tile zoom')
      error.status = 404
      throw error
    }
    return { data: bytes.buffer }
  })
}

// Call once after importing maplibre-gl, before creating a map.
export function prepareBasemaps(lib) {
  registerImageryProtocol(lib)
}

export const BASEMAPS = {
  street: {
    label: 'Street',
    style: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  },
  satellite: {
    label: 'Satellite',
    style: {
      version: 8,
      sources: {
        imagery: {
          type: 'raster',
          // Custom scheme routes tile requests through the
          // placeholder-detecting protocol registered by prepareBasemaps().
          tiles: [`${PROTOCOL}://{z}/{y}/{x}`],
          tileSize: 256,
          // Requests top out here; deeper camera zooms upscale the deepest
          // available tile, and 404-style gaps fall back to real ancestors.
          maxzoom: IMAGERY_MAX_TILE_ZOOM,
          attribution: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
        },
      },
      layers: [{ id: 'imagery', type: 'raster', source: 'imagery' }],
    },
  },
}
