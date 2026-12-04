export const DEFAULT_BASEMAP = 'satellite'

const IMAGERY_MAX_TILE_ZOOM = 17

export const BASEMAPS = {
  street: {
    label: 'Street',
    style: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  },
  satellite: {
    label: 'Satellite',
    // MapLibre uses 512px camera tiles, so a 256px source requests one level higher.
    maxZoom: IMAGERY_MAX_TILE_ZOOM - 1,
    style: {
      version: 8,
      sources: {
        imagery: {
          type: 'raster',
          tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          maxzoom: IMAGERY_MAX_TILE_ZOOM,
          attribution: 'Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
        },
      },
      layers: [{ id: 'imagery', type: 'raster', source: 'imagery' }],
    },
  },
}
