import changeSummaryData from './changeSummaryData.mjs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import niaFileData from './niaFileData.mjs'
import niaCoverageData from './niaCoverageData.mjs'
import pdfSourcePlugin from './pdfSourcePlugin.mjs'
import { bicamApprovalsPlugin } from './bicamApprovalsStore.mjs'
import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { sanitizePublishedNia } from './niaPublicDocuments.mjs'
import { fileURLToPath } from 'node:url'

const bicamApiOrigins = [
  'https://budget.bettergov.ph',
  'https://bicam-api-budget.bettergov.workers.dev',
]

const bicamSnapshots = [
  {
    pathSuffix: '/api/v1/bicam/2027',
    path: fileURLToPath(new URL('./public/data/bicam/2027-overview.json', import.meta.url)),
  },
  {
    pathSuffix: '/api/v1/bicam/2027/changes?limit=1000',
    path: fileURLToPath(new URL('./public/data/bicam/2027-changes.json', import.meta.url)),
  },
]

function bicamLogPlugin() {
  async function refreshSnapshots() {
    for (const snap of bicamSnapshots) {
      let saved = false
      let lastError
      for (const origin of bicamApiOrigins) {
        const url = `${origin}${snap.pathSuffix}`
        try {
          const response = await fetch(url, {
            headers: { 'user-agent': 'provenance-explorers-bicam-snapshot' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const body = await response.text()
          mkdirSync(dirname(snap.path), { recursive: true })
          writeFileSync(snap.path, body)
          saved = true
          break
        } catch (error) {
          lastError = error
        }
      }
      if (!saved) {
        console.warn(`[bicam] snapshot ${snap.pathSuffix} skipped: ${lastError?.message || 'unknown'}`)
      }
    }
  }

  return {
    name: 'bicam-log',
    async buildStart() {
      await refreshSnapshots()
    },
  }
}

// The Python exporter (data_formalization/scripts/export_web.py) writes
// bundles straight into web/data/<program>/ — served as static files by the
// dev server, and copied into dist/ on build so `vite preview` works too.
// Relative base keeps the bundle working under any subpath, including
// GitHub Pages project sites (/<repo>/).
export default defineConfig({
  base: './',
  plugins: [
    react(),
    changeSummaryData(),
    niaFileData(),
    niaCoverageData(),
    pdfSourcePlugin(),
    bicamApprovalsPlugin(),
    bicamLogPlugin(),
    {
      name: 'copy-ledger-data',
      apply: 'build',
      closeBundle() {
        cpSync(
          new URL('./public/data', import.meta.url),
          new URL('./dist/data', import.meta.url),
          { recursive: true },
        )
        sanitizePublishedNia(new URL('./dist/data/', import.meta.url))
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL('./index.html', import.meta.url)),
        overview: fileURLToPath(new URL('./Overview.html', import.meta.url)),
        'change-summary': fileURLToPath(new URL('./change-summary.html', import.meta.url)),
        fmr: fileURLToPath(new URL('./FMR.html', import.meta.url)),
        'fmr-provenance': fileURLToPath(new URL('./FMR-provenance.html', import.meta.url)),
        'fmr-senate-second-reading': fileURLToPath(new URL('./FMR-senate-second-reading.html', import.meta.url)),
        'fmr-summary': fileURLToPath(new URL('./FMR-summary.html', import.meta.url)),
        'fmr-senate-insertions': fileURLToPath(new URL('./FMR-senate-insertions.html', import.meta.url)),
        'fmr-second-reading-validation': fileURLToPath(new URL('./FMR-second-reading-validation.html', import.meta.url)),
        'fmr-bicam': fileURLToPath(new URL('./FMR-bicam.html', import.meta.url)),
        'fmr-titles': fileURLToPath(new URL('./FMR-titles.html', import.meta.url)),
        'fmr-coordinates': fileURLToPath(new URL('./FMR-coordinates.html', import.meta.url)),
        'fmr-districts': fileURLToPath(new URL('./FMR-districts.html', import.meta.url)),
        'fmr-map': fileURLToPath(new URL('./FMR_map.html', import.meta.url)),
        'fmr-docs': fileURLToPath(new URL('./FMR_docs.html', import.meta.url)),
        about: fileURLToPath(new URL('./about.html', import.meta.url)),
        nia: fileURLToPath(new URL('./nia.html', import.meta.url)),
        'nia-summary': fileURLToPath(new URL('./nia-summary.html', import.meta.url)),
        'nia-senate-insertions': fileURLToPath(new URL('./nia-senate-insertions.html', import.meta.url)),
        'nia-provenance': fileURLToPath(new URL('./nia-provenance.html', import.meta.url)),
        'nia-map': fileURLToPath(new URL('./nia_map.html', import.meta.url)),
        'nia-coordinates': fileURLToPath(new URL('./nia-coordinates.html', import.meta.url)),
        'nia-districts': fileURLToPath(new URL('./nia-districts.html', import.meta.url)),
        'nia-files': fileURLToPath(new URL('./nia-files.html', import.meta.url)),
        'nia-documents': fileURLToPath(new URL('./nia-documents.html', import.meta.url)),
        'nia-second-reading-documents': fileURLToPath(new URL('./nia-second-reading-documents.html', import.meta.url)),
        'nia-second-reading-attachments': fileURLToPath(new URL('./nia-second-reading-attachments.html', import.meta.url)),
        'nia-titles': fileURLToPath(new URL('./nia-titles.html', import.meta.url)),
        'dpwh-senate-documents': fileURLToPath(new URL('./dpwh-senate-documents.html', import.meta.url)),
        'dpwh-oo1-documents': fileURLToPath(new URL('./dpwh-oo1-documents.html', import.meta.url)),
        'dpwh-oo2-documents': fileURLToPath(new URL('./dpwh-oo2-documents.html', import.meta.url)),
        'dpwh-lump-sum': fileURLToPath(new URL('./dpwh-lump-sum.html', import.meta.url)),
        'dpwh-findings': fileURLToPath(new URL('./dpwh-findings.html', import.meta.url)),
        'dpwh-clusters': fileURLToPath(new URL('./dpwh-clusters.html', import.meta.url)),
        'dpwh-districts': fileURLToPath(new URL('./dpwh-districts.html', import.meta.url)),
        'dpwh-mpb-subdivisions': fileURLToPath(new URL('./dpwh-mpb-subdivisions.html', import.meta.url)),
        'dpwh-mpb-subdivisions-historical': fileURLToPath(new URL('./dpwh-mpb-subdivisions-historical.html', import.meta.url)),
        'dpwh-foreign-assisted': fileURLToPath(new URL('./dpwh-foreign-assisted.html', import.meta.url)),
        'dpwh-summary': fileURLToPath(new URL('./dpwh-summary.html', import.meta.url)),
        'dpwh-senate-insertions': fileURLToPath(new URL('./dpwh-senate-insertions.html', import.meta.url)),
        'dpwh-titles': fileURLToPath(new URL('./dpwh-titles.html', import.meta.url)),
        'dpwh-provenance': fileURLToPath(new URL('./dpwh-provenance.html', import.meta.url)),
        da_appro: fileURLToPath(new URL('./da_appro.html', import.meta.url)),
        bicam: fileURLToPath(new URL('./bicam.html', import.meta.url)),
        dpwh: fileURLToPath(new URL('./dpwh.html', import.meta.url)),
      },
    },
  },
  // `allowedHosts` permits access through reverse proxies / Cloudflare
  // tunnels that forward an external Host header to the dev server.
  // `true` allows any host (needed for random quick-tunnel hostnames);
  // to lock it down, use an explicit list instead, e.g.
  //   allowedHosts: ['g7-test-2.simple-systems.dev']
  server: {
    port: 5180,
    proxy: {
      '/api/v1/bicam': {
        target: 'https://budget.bettergov.ph',
        changeOrigin: true,
        secure: true,
        // Production may 404 until the bicam-api deploy lands; browser code also
        // falls back to the PR preview origin directly (CORS is open).
      },
    },
    fs: {
      allow: [
        fileURLToPath(new URL('.', import.meta.url)),
        fileURLToPath(new URL('../NIA_DATA', import.meta.url)),
        fileURLToPath(new URL('../update_oo2_dpwh/oo1/drive_reference_inventory.json', import.meta.url)),
        fileURLToPath(new URL('../update_oo2_dpwh/oo2/drive_reference_inventory.json', import.meta.url)),
        fileURLToPath(new URL('../update_oo2_dpwh/lump_sum/lump_sum_crosscheck.json', import.meta.url)),
        fileURLToPath(new URL('../update_oo2_dpwh/lump_sum/lump_sum_annexes.json', import.meta.url)),
      ],
    },
    allowedHosts: true,
  },
  // inotify watches fail under this sandbox (EMFILE); polling keeps HMR alive
  watch: { usePolling: true, interval: 300 },
})
