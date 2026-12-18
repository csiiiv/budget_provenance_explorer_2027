const sortNames = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const normalize = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9/.]+/g, '')
const parent = path => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const name = path => path.split('/').at(-1)

/** Build path → strong package attribution. `prefix` is prepended to package
 * relative paths (e.g. '' for POW review files, or the PBC POW subfolder). */
export function fileMatchIndex(packages, prefix = '') {
  const byPath = new Map()
  for (const pkg of packages || []) {
    const best = pkg.best_match
    if (pkg.match_strength !== 'strong' || !best?.senate_id) continue
    const match = {
      senateId: best.senate_id,
      title: best.title || '',
      amount: best.amount ?? null,
      score: best.score ?? null,
      packageName: pkg.name || '',
      packagePath: pkg.path || '',
    }
    for (const rel of [...(pkg.pdfs || []), ...(pkg.images || [])]) {
      if (!rel) continue
      byPath.set(prefix + rel, match)
    }
  }
  return byPath
}

export function projectUrl(senateId) {
  return './nia-documents.html?q=' + encodeURIComponent(senateId)
}

export function fileIndex(drops) {
  const folders = new Map()
  function folder(path) {
    if (!folders.has(path)) {
      const node = { path, name: name(path) || 'All files', children: [], count: 0 }
      folders.set(path, node)
      if (path) folder(parent(path)).children.push(node)
    }
    return folders.get(path)
  }
  folder('')
  const files = []
  for (const [order, drop] of drops.entries()) {
    const full = path => path ? drop.name + '/' + path : drop.name
    for (const item of drop.folders) folder(full(item.path)).driveId = item.drive_id
    for (const item of drop.files) {
      const path = full(item.path)
      const dir = folder(parent(path))
      for (let node = dir; node; node = node.path ? folders.get(parent(node.path)) : null) node.count++
      const ext = name(path).match(/\.([a-z0-9]{1,6})$/i)?.[1].toUpperCase() || 'FILE'
      const type = ext === 'PDF' ? 'PDF' : /^(JPE?G?|JFIF|PNG|WEBP|TIFF?|GIF)$/.test(ext) ? 'Image'
        : /^(DOCX?|PPTX?|XLSX?|CSV)$/.test(ext) ? 'Office' : 'Other'
      const match = item.match || null
      files.push({ order, path, dir, name: name(path), ext, type, local: !item.drive_id,
        match,
        search: normalize(path + (match ? ' ' + match.senateId + ' ' + match.title : '')),
        url: item.drive_id
          ? 'https://drive.google.com/file/d/' + item.drive_id + '/view'
          : '/pdf-source/' + encodeURIComponent('nia-pow/' + item.path) })
    }
  }
  for (const node of folders.values()) {
    if (node.path) node.children.sort((a, b) => sortNames.compare(a.name, b.name))
  }
  files.sort((a, b) => a.order - b.order || sortNames.compare(a.path, b.path))
  return { folders, files }
}

export function searchFiles(files, path, query, type) {
  const terms = query.split(/\s+/).map(normalize).filter(Boolean)
  return files.filter(f => (!path || f.path.startsWith(path + '/'))
    && (!type || (type === 'Local only' ? f.local
      : type === 'Matched' ? Boolean(f.match)
      : type === 'Unmatched' ? !f.match
      : f.type === type))
    && terms.every(term => f.search.includes(term)))
}
