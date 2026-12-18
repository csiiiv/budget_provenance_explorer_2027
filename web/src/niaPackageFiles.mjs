import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, sep } from 'node:path'

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.jfif', '.jpe'])
// Filename or parent folder that signals a geotagged / site-photo attachment.
// Any token containing the word "photo" (photo, photos, photograph, …) counts.
const PICTURE_RE = /(?:^|[\s_\-([.])(?:pictures?|photos?(?:graph(?:s|y)?)?|geotag(?:ged)?|pix\b|pic\d*)/i
const PHOTO_WORD_RE = /\bphotos?(?:graph(?:s|y)?)?\b/i
const PICTURE_DIR_RE = /(?:^|\/)(?:pictures?|photos?(?:graph(?:s|y)?)?|geotag(?:ged)?(?:\s+photos?)?|pix)\b/i

export const NIA_POW_DOC_PREFIX = 'nia-pow/'
export const NIA_POW_INITIAL_DOC_PREFIX = 'nia-pow-initial/'

export const isPhotoAttachmentName = (name) => PHOTO_WORD_RE.test(name || '')
  || PICTURE_RE.test(name || '')

export function isPdfPath(path) {
  const ext = extname(path).toLowerCase()
  return ext === '.pdf' || ext === ''
}

export function isImagePath(path) {
  return IMAGE_EXTS.has(extname(path).toLowerCase())
}

export function isPhotoAttachmentPath(rel) {
  const name = basename(rel || '')
  const parent = (rel || '').includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
  return isPhotoAttachmentName(name) || PICTURE_DIR_RE.test(parent)
}

function classifyRel(rel) {
  const name = basename(rel)
  const ext = extname(name).toLowerCase()
  const pictureContext = isPhotoAttachmentPath(rel)
  if (ext === '.pdf' || !ext) {
    return pictureContext ? 'picture_pdf' : 'pow_pdf'
  }
  if (IMAGE_EXTS.has(ext) || pictureContext) return 'image'
  return 'other'
}

/** Roll package/file-kind counts used by yellow/orange/red coverage. */
export function summarizeFileKinds(files = []) {
  let pow_pdf_count = 0
  let photo_count = 0
  let pdf_count = 0
  let image_count = 0
  let other_count = 0
  for (const file of files) {
    const kind = file?.kind || classifyRel(file?.path || file?.name || '')
    if (kind === 'pow_pdf') { pow_pdf_count += 1; pdf_count += 1 }
    else if (kind === 'picture_pdf') { photo_count += 1; pdf_count += 1 }
    else if (kind === 'image') { photo_count += 1; image_count += 1 }
    else other_count += 1
  }
  return {
    pow_pdf_count,
    photo_count,
    pdf_count,
    image_count,
    other_count,
    doc_count: pow_pdf_count + photo_count,
    has_pow: pow_pdf_count > 0,
    has_photos: photo_count > 0,
  }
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
    const counts = summarizeFileKinds(files)
    return {
      ...pkg,
      ...counts,
      files,
      // Keep sample arrays in sync for callers that still read them.
      pdfs: files.filter(f => f.kind === 'pow_pdf' || f.kind === 'picture_pdf').map(f => f.path),
      images: files.filter(f => f.kind === 'image' || f.kind === 'picture_pdf').map(f => f.path),
    }
  })
}
