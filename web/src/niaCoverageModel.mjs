// Coverage is measured in original workbook rows, not provenance chains.
// The two inventory drops are independent; never sum them as distinct files.
export const number = n => Number(n || 0)
export const ratio = (n, d) => d ? n / d : null
export const pct = (n, d) => d ? (100 * n / d).toFixed(1) + '%' : '—'
export const groupName = x => x || 'Unspecified'
export const bucket = r => !r.supported ? 'none' : r.has_pow && r.has_photos ? 'both'
  : r.has_pow ? 'pow' : r.has_photos ? 'photos' : 'other'
export const buckets = {
  both: 'POW + pictures', pow: 'POW only', photos: 'Pictures only',
  other: 'Other attributed files', none: 'No attributed package',
}

/** Public Google Drive folder URL for a known folder id. */
export const driveFolderUrl = id => id
  ? `https://drive.google.com/drive/u/0/folders/${id}` : null

/**
 * Resolve a package path to the deepest matching Drive folder id.
 * Loose-file packages sit under a parent folder that is not itself a package
 * directory; falling back to the longest path prefix still opens the right
 * place in Drive.
 */
export function driveFolderIdForPath(path, folderIdByPath) {
  if (!path || !folderIdByPath?.size) return null
  if (folderIdByPath.has(path)) return folderIdByPath.get(path)
  const parts = path.split('/')
  for (let i = parts.length - 1; i >= 1; i -= 1) {
    const key = parts.slice(0, i).join('/')
    if (folderIdByPath.has(key)) return folderIdByPath.get(key)
  }
  return null
}

export function attachDriveFolderUrls(drop, folderIdByPath) {
  if (!folderIdByPath?.size) return drop
  const urlFor = path => driveFolderUrl(driveFolderIdForPath(path, folderIdByPath))
  const packages = drop.packages.map(pkg => ({
    ...pkg,
    drive_url: urlFor(pkg.path) || pkg.drive_url || null,
  }))
  const byId = new Map(packages.map(pkg => [pkg.id, pkg]))
  const coverage = drop.coverage.map(row => {
    const pkgs = (row.packages || []).map(pkg => {
      const full = byId.get(pkg.package_id)
      return {
        ...pkg,
        drive_url: full?.drive_url || urlFor(pkg.package_path) || pkg.drive_url || null,
        files: full?.files || pkg.files || [],
      }
    })
    const urls = [...new Set(pkgs.map(pkg => pkg.drive_url).filter(Boolean))]
    return {
      ...row,
      packages: pkgs,
      drive_url: urls.length === 1 ? urls[0] : null,
      files: pkgs.flatMap(pkg => pkg.files || []),
    }
  })
  return { ...drop, packages, coverage }
}
export function summarize(rows) {
  const s = { total: rows.length, supported: 0, pow: 0, photos: 0, pdfConfirmed: 0,
    amount: 0, supportedAmount: 0, unknownAmount: 0, files: 0, buckets: Object.fromEntries(Object.keys(buckets).map(k => [k, 0])) }
  for (const r of rows) {
    s.buckets[bucket(r)]++
    if (r.supported) { s.supported++; s.files += number(r.doc_count) }
    if (r.has_pow) s.pow++
    if (r.has_photos) s.photos++
    if (r.pdf_confirmed) s.pdfConfirmed++
    if (typeof r.amount === 'number' && Number.isFinite(r.amount)) {
      s.amount += r.amount
      if (r.supported) s.supportedAmount += r.amount
    } else s.unknownAmount++
  }
  return s
}
export function groupRows(rows, field) {
  const groups = new Map()
  for (const r of rows) {
    const name = groupName(r[field])
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(r)
  }
  return [...groups].map(([name, values]) => ({ name, ...summarize(values) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
}
export function selectDrop(raw, { folderIdByPath = null } = {}) {
  if (raw.schema_version !== 1 || !Array.isArray(raw.coverage) || !Array.isArray(raw.packages))
    throw new Error('Unrecognized document inventory schema')
  const coverage = raw.coverage.map(r => ({
    senate_id: r.senate_id, title: r.title, region: r.region, category: r.category, status: r.status,
    amount: r.amount, supported: r.supported, has_pow: r.has_pow, has_photos: r.has_photos,
    pdf_confirmed: !!r.pdf_confirmed, match_strength: r.match_strength, doc_count: r.doc_count,
    pdf_count: r.pdf_count, image_count: r.image_count, pow_pdf_count: r.pow_pdf_count, photo_count: r.photo_count,
    last_sync_drive: r.last_sync_drive || null,
    packages: (r.packages || []).map(p => ({
      package_id: p.package_id, package_name: p.package_name, package_path: p.package_path,
      score: p.score, pdf_confirmed: !!p.pdf_confirmed, doc_count: p.doc_count,
      pow_pdf_count: p.pow_pdf_count, photo_count: p.photo_count,
      last_modified: p.last_modified || null, last_modified_ymd: p.last_modified_ymd || null,
      drive_url: p.drive_url || null,
      files: p.files || [],
    })),
    files: r.files || [],
  }))
  const packages = raw.packages.map(p => ({
    id: p.id, name: p.name, path: p.path, region_folder: p.region_folder, province_folder: p.province_folder,
    kind: p.kind || null,
    amount_php: p.amount_php, doc_count: p.doc_count, pdf_count: p.pdf_count, image_count: p.image_count,
    pow_pdf_count: p.pow_pdf_count, photo_count: p.photo_count, other_count: p.other_count,
    match_strength: p.match_strength, last_modified: p.last_modified || null, last_modified_ymd: p.last_modified_ymd || null,
    drive_url: p.drive_url || null,
    pdfs: p.pdfs || [],
    images: p.images || [],
    files: p.files || [],
    best_match: p.best_match && {
      senate_id: p.best_match.senate_id, title: p.best_match.title, score: p.best_match.score,
      amount: p.best_match.amount, pdf_confirmed: !!p.best_match.pdf_confirmed,
    },
    // Slim candidate ids for amount-first agreement (best_match can be wrong).
    candidates: (p.candidates || [])
      .map(c => c?.senate_id && { senate_id: c.senate_id })
      .filter(Boolean),
  }))
  const byPackage = new Map(packages.map(pkg => [pkg.id, pkg]))
  const coverageWithFiles = coverage.map(row => {
    const pkgs = row.packages.map(pkg => {
      const full = byPackage.get(pkg.package_id)
      const files = full?.files || pkg.files || []
      return {
        ...pkg,
        files,
        drive_url: pkg.drive_url || full?.drive_url || null,
        // Prefer live file-kind counts when the package was enriched from disk.
        pow_pdf_count: full?.pow_pdf_count ?? pkg.pow_pdf_count,
        photo_count: full?.photo_count ?? pkg.photo_count,
        doc_count: full?.doc_count ?? pkg.doc_count,
      }
    })
    const files = pkgs.flatMap(pkg => pkg.files || [])
    // Filenames containing "photo" (and other picture kinds) upgrade has_photos
    // even when the static inventory still marked the row POW-only.
    const photo_count = files.length
      ? pkgs.reduce((n, pkg) => n + (pkg.photo_count || 0), 0)
      : row.photo_count
    const pow_pdf_count = files.length
      ? pkgs.reduce((n, pkg) => n + (pkg.pow_pdf_count || 0), 0)
      : row.pow_pdf_count
    const has_photos = files.length ? photo_count > 0 : row.has_photos
    const has_pow = files.length ? pow_pdf_count > 0 : row.has_pow
    return {
      ...row,
      packages: pkgs,
      files,
      photo_count,
      pow_pdf_count,
      has_photos,
      has_pow,
      doc_count: files.length ? files.length : row.doc_count,
    }
  })
  const drop = { label: raw.source_subfolder, drive_url: raw.source_drive_url,
    subfolder_drive_url: raw.source_subfolder_drive_url || null,
    coverage: coverageWithFiles, packages }
  return folderIdByPath ? attachDriveFolderUrls(drop, folderIdByPath) : drop
}
export function csv(rows, fields) {
  // Prevent spreadsheet formula interpretation of user/source-derived text.
  const cell = v => {
    let s = v == null ? '' : String(v)
    if (typeof v === 'string' && /^[\s]*[=+\-@]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return [fields.map(([name]) => cell(name)).join(','), ...rows.map(r =>
    fields.map(([, get]) => cell(get(r))).join(','))].join('\r\n') + '\r\n'
}
