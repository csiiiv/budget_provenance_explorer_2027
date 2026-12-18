import { filenameIndex } from './niaFilenameMatch.mjs'
import { secondReadingCoverageRows } from './niaSecondReadingCoverageModel.mjs'

function basename(path = '') {
  const parts = String(path).split('/').filter(Boolean)
  return parts.at(-1) || ''
}

function regionOf(row) {
  return row?.path?.at(-2) || row?.path?.at(-1) || null
}

function provinceOf(row) {
  const province = row?.path?.at(-1)
  const region = regionOf(row)
  return province && province !== region ? province : null
}

function categoryOf(row) {
  return row?.path?.[3] || row?.path?.[2] || null
}

/** Flatten package/file evidence into annex attachment columns. */
export function attachmentFields(coverageRow) {
  const packages = coverageRow?.packages || []
  const files = coverageRow?.files?.length
    ? coverageRow.files
    : packages.flatMap(pkg => pkg.files || [])
  const fileNames = [...new Set(files.map(file => file.name || basename(file.path)).filter(Boolean))]
  const directories = [...new Set(packages.map(pkg =>
    pkg.package_path || pkg.package_name || pkg.path || '').filter(Boolean))]
  const driveUrls = [...new Set([
    coverageRow?.drive_url,
    ...packages.map(pkg => pkg.drive_url),
  ].filter(Boolean))]
  return {
    has_attachment: fileNames.length > 0 || packages.length > 0,
    file_names: fileNames,
    directories,
    drive_urls: driveUrls,
    file_attachment_name: fileNames.join(' | '),
    directory_name: directories.join(' | '),
    drive_url: driveUrls[0] || null,
    drive_urls_joined: driveUrls.join(' | '),
    package_count: packages.length,
    file_count: fileNames.length,
  }
}

/**
 * One row per Annex A-4 project line, with POW/picture attachment columns
 * transferred through the hearing-workbook join used by document coverage.
 */
export function secondReadingAttachmentRows(chains, annex, coverageByWorkbook, packages = []) {
  const coverageRows = secondReadingCoverageRows(chains, annex, coverageByWorkbook, packages)
  const byId = new Map(coverageRows.map(row => [row.id, row]))
  return (annex.rows || []).filter(row => row.kind === 'project').map(row => {
    const coverage = byId.get(row.id) || null
    const attachments = attachmentFields(coverage)
    const annexPackages = coverage?.packages.filter(p => p.annex_match) || []
    return {
      id: row.id,
      path: row.path || [],
      region: regionOf(row),
      province: provinceOf(row),
      category: categoryOf(row),
      hb_title: row.hb_title || '',
      senate_title: row.senate_title || '',
      hb_coords: row.hb_coords || [],
      senate_coords: row.senate_coords || [],
      gab: row.gab ?? null,
      inc: row.inc ?? null,
      dec: row.dec ?? null,
      sv: row.sv ?? null,
      pdf_page: row.pdf_page ?? row.page ?? null,
      funded: (row.sv ?? 0) > 0,
      workbook_id: coverage?.workbook_id ?? null,
      annex_package_ids: annexPackages.map(p => p.package_id),
      annex_match_bases: [...new Set(annexPackages.map(p => p.match_basis || 'title'))],
      flag: coverage?.flag ?? null,
      ...attachments,
    }
  })
}

export function summarizeAttachments(rows) {
  let funded = 0
  let withAttachment = 0
  let withDrive = 0
  let amount = 0
  let attachedAmount = 0
  let unattachedAmount = 0
  let driveAmount = 0
  for (const row of rows) {
    if (row.funded) {
      funded += 1
      amount += row.sv || 0
    }
    if (row.has_attachment) {
      withAttachment += 1
      if (row.funded) attachedAmount += row.sv || 0
    } else if (row.funded) {
      unattachedAmount += row.sv || 0
    }
    if (row.drive_url) {
      withDrive += 1
      if (row.funded) driveAmount += row.sv || 0
    }
  }
  return {
    total: rows.length,
    funded,
    withAttachment,
    withoutAttachment: rows.length - withAttachment,
    withDrive,
    amount,
    attachedAmount,
    unattachedAmount,
    driveAmount,
  }
}

/** Start with every Drive path, retaining mirror-only files and unresolved candidates. */
export function fileProjectRows(inventory, rows) {
  const lookup = filenameIndex(inventory.coverage)
  const direct = new Map(rows.flatMap(row => (row.annex_package_ids || []).map(id => [id, row])))
  const projects = new Map()
  for (const row of rows) {
    if (!row.funded || !row.workbook_id) continue
    if (!projects.has(row.workbook_id)) projects.set(row.workbook_id, [])
    projects.get(row.workbook_id).push(row)
  }
  const manifest = new Set(inventory.manifest_paths)
  const owners = new Map([...manifest].map(path => [path, []]))
  for (const pkg of inventory.packages) {
    for (const file of pkg.files || []) {
      if (!owners.has(file.path)) owners.set(file.path, [])
      owners.get(file.path).push(pkg)
    }
  }
  return [...owners].map(([path, packages]) => {
    const { amount, candidates } = lookup(path)
    const pkg = packages.length === 1 ? packages[0] : null
    const match = pkg?.best_match
    const assigned = pkg?.match_strength === 'strong' && match
    const annexRow = direct.get(pkg?.id)
    const linked = annexRow ? [annexRow] : assigned ? projects.get(match.senate_id) || [] : []
    return {
      file_path: path,
      filename_amount_php: amount,
      filename_candidate_ids: candidates.join(' | '),
      filename_conflict: assigned && candidates.length ? !candidates.includes(match.senate_id) : null,
      in_drive_manifest: inventory.manifest_paths ? manifest.has(path) : null,
      drive_folder: pkg?.drive_url,
      package_id: pkg?.id,
      annex_match_basis: annexRow ? 'Senate title, region and allocation' : linked.length ? 'workbook' : null,
      match_status: pkg?.match_strength || (packages.length ? 'multiple packages' : 'no package'),
      candidate_id: match?.senate_id,
      candidate_title: match?.title,
      candidate_amount_php: match?.amount,
      workbook_id: assigned ? match.senate_id : null,
      funded_annex_ids: linked.map(row => row.id).join(' | '),
      funded_annex_titles: linked.map(row => row.senate_title || row.hb_title).join(' | '),
    }
  })
}
