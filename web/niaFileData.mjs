import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fileMatchIndex } from './src/niaFiles.mjs'

const base = fileURLToPath(new URL('../NIA_DATA/', import.meta.url))
const analysis = fileURLToPath(new URL('../analysis-nia/data/program_of_works/', import.meta.url))
const read = name => JSON.parse(readFileSync(join(base, name + '.json'), 'utf8'))
const output = 'data/nia-files.json'
const PBC_POW_PREFIX = 'PROGRAM OF WORKS AND PICTURES (ONGOING UPLOADING)/'

function loadPackages(file) {
  const path = join(analysis, file)
  if (!existsSync(path)) return []
  return JSON.parse(readFileSync(path, 'utf8')).packages || []
}

function attachMatches(files, byRel) {
  for (const file of files) {
    const match = byRel.get(file.path)
    if (match) file.match = match
  }
}

export function fileData(local = false) {
  const review = read('pow_review_drive_manifest')
  const earlier = read('pbc_requirements_drive_manifest')
  const folders = read('pow_review_drive_folders').folders
  const files = review.files.map(({ path, drive_id }) => ({ path, drive_id }))
  // Mirror-only documents can be served by the local Vite document endpoint.
  if (local) {
    const root = join(base, review.drive_folder_name)
    const known = new Set(files.map(f => f.path))
    const dirs = new Set(folders.map(f => f.path))
    function walk(dir) {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        if (/^(\.|~\$)/.test(entry.name)) continue
        const path = dir ? dir + '/' + entry.name : entry.name
        if (entry.isDirectory()) {
          if (!dirs.has(path)) folders.push({ path })
          walk(path)
        } else if (entry.isFile() && !known.has(path)) files.push({ path })
      }
    }
    if (existsSync(root)) walk('')
  }

  const reviewMatches = fileMatchIndex(loadPackages('pow_review_availability.json'))
  attachMatches(files, reviewMatches)

  const pbcFiles = earlier.files.map(({ path, drive_id }) => ({ path, drive_id }))
  const initialMatches = fileMatchIndex(
    loadPackages('pow_availability.json'), PBC_POW_PREFIX)
  attachMatches(pbcFiles, initialMatches)

  return [
    { name: 'POW for review', folders, files },
    { name: 'PBC requirements', folders: [{ path: '', drive_id: earlier.drive_url.split('/').pop() }],
      files: pbcFiles },
  ]
}

export default function niaFileData() {
  return {
    name: 'nia-file-explorer',
    configureServer(server) {
      // Match the coverage plugin: path-mounted Connect handlers can be skipped
      // by Vite's SPA HTML fallback, so check the URL explicitly.
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/' + output) return next()
        try {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(fileData(true)))
        } catch (err) {
          res.statusCode = 500
          res.end('Unable to load file inventory: ' + err.message)
        }
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: output, source: JSON.stringify(fileData()) })
    },
  }
}
