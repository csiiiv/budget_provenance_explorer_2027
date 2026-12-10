import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, sep } from 'node:path'

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.jfif', '.jpe'])
const PICTURE_RE = /(?:^|[\s_\-([.])(?:pictures?|photos?|geotag|site\s*photo)/i

export const NIA_POW_DOC_PREFIX = 'nia-pow/'
export const NIA_POW_INITIAL_DOC_PREFIX = 'nia-pow-initial/'

export function isPdfPath(path) {
  const ext = extname(path).toLowerCase()
  return ext === '.pdf' || ext === ''
}

export function isImagePath(path) {
  return IMAGE_EXTS.has(extname(path).toLowerCase())
}

function classifyRel(rel) {
  const name = basename(rel)
  const ext = extname(name).toLowerCase()
  const parent = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
  const pictureContext = PICTURE_RE.test(name) || /(?:^|\/)pictures?\b/i.test(parent)
  if (ext === '.pdf' || !ext) {
    return pictureContext ? 'picture_pdf' : 'pow_pdf'
  }
  if (IMAGE_EXTS.has(ext) || pictureContext) return 'image'
  return 'other'
}

function walkFiles(root) {
  const out = []
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop()
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { continue }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name.startsWith('~$')) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.isFile()) out.push(full)
    }
  }
  return out.sort((a, b) => a.localeCompare(b))
}

function fileEntry(powRoot, absPath, docPrefix) {
  const rel = relative(powRoot, absPath).split(sep).join('/')
  const kind = classifyRel(rel)
  return {
    path: rel,
    name: basename(rel),
    kind,
    previewable: kind === 'pow_pdf' || kind === 'picture_pdf' || kind === 'image',
    doc_key: `${docPrefix}${rel}`,
  }
}

function fromInventoryLists(pkg, docPrefix) {
  const files = []
  for (const rel of pkg.pdfs || []) {
    const kind = classifyRel(rel)
    files.push({
      path: rel, name: basename(rel), kind,
      previewable: true, doc_key: `${docPrefix}${rel}`,
    })
  }
  for (const rel of pkg.images || []) {
    files.push({
      path: rel, name: basename(rel), kind: 'image',
      previewable: true, doc_key: `${docPrefix}${rel}`,
    })
  }
  return files
}

/**
 * Enumerate package files for the coverage UI.
 * project_dir packages walk the local mirror when present; loose_pdf packages
 * keep the inventory's attributed file lists (shared parent folders).
 */
export function listPackageFiles(powRoot, pkg, { docPrefix = NIA_POW_DOC_PREFIX } = {}) {
  if (!powRoot || !pkg?.path) return fromInventoryLists(pkg, docPrefix)
  const root = join(powRoot, pkg.path)
  if ((pkg.kind === 'project_dir' || pkg.kind == null) && existsSync(root) && statSync(root).isDirectory()) {
    // Prefer a disk walk for exclusive project directories so truncated
    // inventory samples (pdfs/images capped at 8) are completed.
    const listed = fromInventoryLists(pkg, docPrefix)
    const walked = walkFiles(root).map(abs => fileEntry(powRoot, abs, docPrefix))
      .filter(file => file.kind !== 'other' || isPdfPath(file.path) || isImagePath(file.path))
    if (walked.length >= listed.length) return walked.filter(file => file.kind !== 'other')
    return listed
  }
  return fromInventoryLists(pkg, docPrefix)
}

export function enrichPackagesWithFiles(packages, powRoot, docPrefix) {
  if (!Array.isArray(packages)) return packages
  return packages.map(pkg => {
    const files = listPackageFiles(powRoot, pkg, { docPrefix })
    return {
      ...pkg,
      files,
      // Keep sample arrays in sync for callers that still read them.
      pdfs: files.filter(f => f.kind === 'pow_pdf' || f.kind === 'picture_pdf').map(f => f.path),
      images: files.filter(f => f.kind === 'image').map(f => f.path),
    }
  })
}
