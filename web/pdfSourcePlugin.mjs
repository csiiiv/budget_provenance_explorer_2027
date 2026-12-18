import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const VAL_REPORTS_ROOT = resolve(
  REPO_ROOT,
  'DA_FMR_DATA/VALIDATION_REPORTS/REVISED NEP 2027 - VALIDATION REPORTS',
)
const NIA_POW_ROOT = resolve(
  REPO_ROOT,
  'NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES',
)
const NIA_POW_INITIAL_ROOT = resolve(
  REPO_ROOT,
  'NIA_DATA/PBC_REQUIREMENTS/PEOPLE_S BUDGET COALITION REQUIREMENTS/PROGRAM OF WORKS AND PICTURES (ONGOING UPLOADING)',
)

// Map logical document keys used by the UI to local PDF files in the repo.
const SENATE_PDF_ROOT = resolve(
  REPO_ROOT,
  'Senate_report_data/data/senate_pdf',
)

const DOC_FILES = {
  'fmr-nep': resolve(REPO_ROOT, 'dbm-other-nep-line-data/FMR.pdf'),
  'nia-nep': resolve(REPO_ROOT, 'dbm-other-nep-line-data/NIA.pdf'),
  'dpwh-nep': resolve(REPO_ROOT, 'dbm-nep-data/NEP-2027-VOLUME-2B_OCR.pdf'),
  'hb-ia': resolve(REPO_ROOT, 'HB_BUDGET/1 - HB 10858 VOL IA.pdf'),
  'hb-ib': resolve(REPO_ROOT, 'HB_BUDGET/2 - HB 10858 VOL IB.pdf'),
  'hb-ic': resolve(REPO_ROOT, 'HB_BUDGET/3 - HB 10858 VOL IC.pdf'),
  'hb-ii': resolve(REPO_ROOT, 'HB_BUDGET/4 - HB 10858 VOL II.pdf'),
  'hb3-ib': resolve(REPO_ROOT, 'HB_BUDGET_3rd_reading/2- HB 10858 FOR 3RD READING VOL I-B.pdf'),
  'hb3-ic': resolve(REPO_ROOT, 'HB_BUDGET_3rd_reading/3- HB 10858 FOR 3RD READING VOL I-C .pdf'),
  // Senate committee report annexes (FY 2027 GAB line-by-line amendments)
  'senate-a1': resolve(SENATE_PDF_ROOT, 'Annex A-1 DA Farm-to-Market Roads.pdf'),
  'senate-a2': resolve(SENATE_PDF_ROOT, 'Annex A-2 DOH Health Facilities Enhancement Program (HFEP).pdf'),
  'senate-a3': resolve(SENATE_PDF_ROOT, "Annex A-3 BSGC-OEOs-NIA-Details of NIA's Operations Budget.pdf"),
  'senate-a4': resolve(SENATE_PDF_ROOT, "Annex A-4 Details of DPWH's Programs-Projects (FY 2027 General Appropriations Bill Volume I-C).pdf"),
  'senate-a5': resolve(SENATE_PDF_ROOT, 'Annex A-5 Details of BSGC-DOT-TIEZA and TPB.pdf'),
  'senate-annex-a': resolve(SENATE_PDF_ROOT, 'Annex A - Line By Line Amendments (1).pdf'),
  'senate-annex-b': resolve(SENATE_PDF_ROOT, 'Annex B - Amendments to the Special and General Provisions.pdf'),
  // BICAM conference committee FMR annex (FY 2027)
  'bicam-fmr': resolve(REPO_ROOT, 'BICAM/FMR/data/FMR FY 2027.pdf'),
  // OO2/DPWH 2027 lump-sum priority request (update_oo2_dpwh)
  'dpwh-lump-sum': resolve(REPO_ROOT, 'update_oo2_dpwh/lump_sum/Priority 2027 DPWH Lump Sum Items_with Annexes.pdf'),
  'senate-summary': resolve(SENATE_PDF_ROOT, 'General Summary of Committee Report No. __ on House Bill No. 10858 (FY 2027 GAB).pdf'),
}

const MIME = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jpe': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.gif': 'image/gif',
}

function resolveUnder(root, rel) {
  const candidate = resolve(root, rel)
  if (!candidate.startsWith(root + sep) && candidate !== root) return null
  return existsSync(candidate) ? candidate : null
}

function resolveDocPath(rawKey) {
  const key = decodeURIComponent(rawKey)
  if (Object.hasOwn(DOC_FILES, key)) return DOC_FILES[key]
  if (key.startsWith('fmr-val/')) {
    const rel = key.slice('fmr-val/'.length)
    for (const base of [REPO_ROOT, VAL_REPORTS_ROOT]) {
      const candidate = resolve(base, rel)
      if (candidate.startsWith(VAL_REPORTS_ROOT + sep) && existsSync(candidate)) {
        return candidate
      }
    }
  }
  if (key.startsWith('nia-pow/')) {
    return resolveUnder(NIA_POW_ROOT, key.slice('nia-pow/'.length))
  }
  if (key.startsWith('nia-pow-initial/')) {
    return resolveUnder(NIA_POW_INITIAL_ROOT, key.slice('nia-pow-initial/'.length))
  }
  return null
}

function contentTypeFor(filePath) {
  return MIME[extname(filePath).toLowerCase()] || 'application/octet-stream'
}

function serveFileWithRanges(req, res, next) {
  const urlPath = (req.url || '').split('?')[0]
  const prefix = '/pdf-source/'
  if (!urlPath.startsWith(prefix)) return next()

  const filePath = resolveDocPath(urlPath.slice(prefix.length))
  if (!filePath || !existsSync(filePath)) {
    res.statusCode = 404
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ error: 'PDF source not available on this server' }))
    return
  }

  const stat = statSync(filePath)
  const total = stat.size
  res.setHeader('Content-Type', contentTypeFor(filePath))
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', 'public, max-age=3600')

  if (req.method === 'HEAD') {
    res.statusCode = 200
    res.setHeader('Content-Length', total)
    res.end()
    return
  }

  const range = req.headers.range
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (!match) {
      res.statusCode = 416
      res.setHeader('Content-Range', `bytes */${total}`)
      res.end()
      return
    }
    const start = match[1] ? Number(match[1]) : 0
    const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1
    if (start > end || start >= total) {
      res.statusCode = 416
      res.setHeader('Content-Range', `bytes */${total}`)
      res.end()
      return
    }
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`)
    res.setHeader('Content-Length', end - start + 1)
    createReadStream(filePath, { start, end }).pipe(res)
    return
  }

  res.statusCode = 200
  res.setHeader('Content-Length', total)
  createReadStream(filePath).pipe(res)
}

// Serves local source PDFs (and NIA package images) under /pdf-source/<key>
// with HTTP Range (206) support so PDF.js only fetches the active page.
export default function pdfSourcePlugin() {
  return {
    name: 'pdf-source-range-server',
    configureServer(server) {
      server.middlewares.use(serveFileWithRanges)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveFileWithRanges)
    },
  }
}
