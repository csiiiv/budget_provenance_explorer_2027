import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { selectDrop } from './src/niaCoverageModel.mjs'
import {
  NIA_POW_DOC_PREFIX, NIA_POW_INITIAL_DOC_PREFIX, enrichPackagesWithFiles,
} from './src/niaPackageFiles.mjs'

const files = {
  review: 'pow_review_availability.json',
  initial: 'pow_availability.json',
}
const output = 'data/nia-document-coverage.json'
const foldersPath = new URL('../NIA_DATA/pow_review_drive_folders.json', import.meta.url)
const reviewRoot = fileURLToPath(new URL(
  '../NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES/', import.meta.url))
const initialRoot = fileURLToPath(new URL(
  '../NIA_DATA/PBC_REQUIREMENTS/PEOPLE_S BUDGET COALITION REQUIREMENTS/PROGRAM OF WORKS AND PICTURES (ONGOING UPLOADING)/',
  import.meta.url))

function reviewFolderIds() {
  try {
    const raw = JSON.parse(readFileSync(foldersPath, 'utf8'))
    if (!Array.isArray(raw.folders)) return null
    return new Map(raw.folders.map(folder => [folder.path, folder.drive_id]))
  } catch {
    return null
  }
}

function loadDrop(id, file) {
  const raw = JSON.parse(readFileSync(
    new URL('../analysis-nia/data/program_of_works/' + file, import.meta.url), 'utf8'))
  const powRoot = id === 'review'
    ? (existsSync(reviewRoot) ? reviewRoot : null)
    : (existsSync(initialRoot) ? initialRoot : null)
  const docPrefix = id === 'review' ? NIA_POW_DOC_PREFIX : NIA_POW_INITIAL_DOC_PREFIX
  // Attach full local file lists before selectDrop so coverage packages inherit them.
  if (powRoot) raw.packages = enrichPackagesWithFiles(raw.packages, powRoot, docPrefix)
  else raw.packages = enrichPackagesWithFiles(raw.packages, null, docPrefix)
  const drop = selectDrop(raw, {
    folderIdByPath: id === 'review' ? reviewFolderIds() : null,
  })
  const manifest = new URL('../NIA_DATA/pow_review_drive_manifest.json', import.meta.url)
  if (id === 'review' && existsSync(manifest)) {
    drop.manifest_paths = JSON.parse(readFileSync(manifest, 'utf8')).files.map(file => file.path)
  }
  return drop
}

export default function niaCoverageData() {
  const payload = () => JSON.stringify(Object.fromEntries(
    Object.entries(files).map(([id, file]) => [id, loadDrop(id, file)])))
  return {
    name: 'nia-document-coverage-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/' + output) return next()
        try {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(payload())
        } catch (err) {
          res.statusCode = 500
          res.end('Unable to load coverage inventory: ' + err.message)
        }
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: output, source: payload() })
    },
  }
}
