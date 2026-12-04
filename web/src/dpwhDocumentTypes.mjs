export const dpwhKeyDocuments = [
  ['has_pow', 'Program of Work', /\b(?:p\s*o\s*w|program(?:me)? of works?)\b/i],
  ['has_bp202', 'BP 202', /\bbp\s*(?:form\s+)?0?202\b/i],
  ['has_development_council', 'Development council endorsement', /\b(?:[lrcpm]dc\d*|(?:development|devt) council|rdc endorsement)\b/i],
  ['has_geotagged_photos', 'Geotagged photos', /\bgeo\s*tag(?:s|ged|ging)?\b/i],
  ['has_certificate_of_implementability', 'Certificate of implementability', /\bimplementability\b/i],
]

export const documentTypes = [
  ...dpwhKeyDocuments,
  ['cost', 'Cost and unit price analysis', /\b(?:dupa|unit price analysis|certificate of reasonableness|cost estimate|bill of quantities|boq)\b/i],
  ['studies', 'Studies and master plans', /\b(?:feasibility|fs|master\s*plan|hydrolog(?:y|ic|ical)|hydraulic|impact analysis|pia)\b/i],
  ['approvals', 'Other certifications and endorsements', /\b(?:certificat(?:e|ion)|endorsement|no objection|cno|resolution|resn|clearance|authority to bid|cert of allotment)\b/i],
  ['profiles', 'Project profiles and justifications', /\b(?:project profile|justification|project brief)\b/i],
  ['letters', 'Letters and transmittals', /\b(?:transmittal|letter|memorandum|memo)\b/i],
  ['plans', 'Engineering plans and designs', /\b(?:ded|detailed engineering|plans?|drawings?|sld)\b/i],
  ['maps', 'Maps and spatial files', /\b(?:kml|kmz|maps?|shapefile)\b/i],
  ['budget_execution', 'Budget execution forms'],
  ['other', 'Other files'],
]

export function classifyDocumentTypes(path) {
  const parts = path.split('/')
  const filename = parts.pop()
  if (/\.(?:kml|kmz)$/i.test(filename)) return ['maps']
  const name = filename.replace(/[_\W]+/g, ' ')
  const parent = parts.join(' ').replace(/[_\W]+/g, ' ')
  // The OO2 Geotag-Location Map packets contain photo sheets and a location map.
  if (/^geotag location map\b/i.test(name)) return ['has_geotagged_photos', 'maps']
  if (/\bgeo\s*tag.*\bmap\b/i.test(name) && !/\bphotos?\b/i.test(name)) return ['maps']
  // Prefer the filename. A labeled subfolder can identify otherwise generic files.
  const type = documentTypes.find(([, , pattern]) => pattern?.test(name))?.[0]
    ?? documentTypes.find(([, , pattern]) => pattern?.test(parent))?.[0]
    ?? 'other'
  return [type]
}
