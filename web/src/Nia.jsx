import RecordsLink, { AllocationCell } from './SummaryRecords.jsx'
import React, { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Kpi, ProvenancePage } from './App.jsx'
import Trail from './AnnexTrail.jsx'
import { DeltaBar, DetailTable, Downloads, FieldDiff, Flags, ProjectDrawer, Remark } from './Detail.jsx'
import { fmtBudget, fmtM } from './lib.jsx'
import { BudgetStageRail } from './StageRail.jsx'
import NiaCoordinateMap, { formatMapPoint, workbookMapPoints, submissionMapPoints } from './NiaCoordinateMap.jsx'
import './styles.css'
import './budgetSummary.css'
import { PageHeader, SiteNav } from './SiteHeader.jsx'
import { PdfPageLink } from './PdfPreviewModal.jsx'
import {
  attachNiaSecondReading, classifyNiaSecondReading, summarizeNiaSecondReading,
  scrTotalsByPathIndex, niaSecondReadingCategories, niaSecondReadingFacet,
} from './niaSecondReading.mjs'
import betterGovReference from './niaSecondReadingReference.json'
import { senateTitlesDiffer } from './fmrSecondReading.mjs'
import { SECOND_READING_OPTIONS, secondReadingNotes } from './secondReadingNotes.mjs'
import secondReadingPdf from '../../senate_2nd_reading/Annex A-4 Details of NIA Irrigation Projects.pdf?url'

const stages = [
  ['nep', 'NEP'], ['house', 'House'], ['oct10', 'NIA Oct 10'],
  ['nov13', 'NIA Nov 13'], ['senate', 'Senate'],
]
const TITLE_COMPARE = [
  { key: 'base', label: 'Base title', derived: true },
  { key: 'nep', label: 'NEP title' },
  { key: 'house', label: 'House title' },
  { key: 'oct10', label: 'NIA Oct 10' },
  { key: 'nov13', label: 'NIA Nov 13' },
  { key: 'senate', label: 'Senate Committee Report title' },
  { key: 'secondReading', label: 'Senate second-reading title' },
]
const amount = (value) => fmtBudget(value, '₱')
const record = (row, stage) => row[stage] ?? row.agency?.[stage]
function stageTitles(row) {
  const oct = row.workbook?.length === 1 ? row.workbook[0] : null
  const nov = row.november_review?.length === 1 ? row.november_review[0] : null
  const second = row.secondReading
  return {
    nep: row.nep ? row.reconciliation?.full_nep_title || row.nep.title : null,
    house: row.reconciliation?.full_house_title || row.house?.title || null,
    oct10: row.nia_submission_only?.oct10?.submission_title || oct?.submission_label || oct?.label || record(row, 'oct10')?.title || null,
    nov13: row.nia_submission_only?.nov13?.submission_title || nov?.submission_title || nov?.title_nov13 || record(row, 'nov13')?.title || null,
    senate: row.senate?.senate_title || row.senate?.hb_title || null,
    secondReading: second?.title || second?.senate_title || second?.hb_title || null,
  }
}

function titleDiffOf(titles) {
  const linked = Object.values(titles).filter(Boolean)
  if (linked.length < 2) return 'single'
  const norm = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase()
  const first = norm(linked[0])
  return linked.every((text) => norm(text) === first) ? 'same' : 'changed'
}

// The exporter's budget_heading_key convention: the project/system name is
// the text before the first ':' or ';'. Derived per stage; the row's base
// title prefers the latest stage that printed one.
function baseTitleOf(titles) {
  const heading = (text) => (text || '').split(/[:;]/)[0].replace(/\s+/g, ' ').trim()
  for (const key of ['secondReading', 'senate', 'nov13', 'oct10', 'house', 'nep']) {
    const value = heading(titles[key])
    if (value) return { value, varies: baseTitleVaries(titles, value) }
  }
  return { value: null, varies: false }
}

function baseTitleVaries(titles, chosen) {
  const norm = (text) => (text || '').split(/[:;]/)[0].replace(/\s+/g, ' ').trim().toLowerCase()
  return Object.values(titles).some((text) => text && norm(text) && norm(text) !== norm(chosen))
}

// Prefer the latest printed stage: Annex A-3 Senate text (revised title when
// present, otherwise the annex's House column), then earlier stages.
const title = (row) => {
  const titles = stageTitles(row)
  return titles.secondReading || titles.senate || titles.nov13 || titles.oct10 || titles.house || titles.nep
}
const regionKeyOf = (value) => value?.toUpperCase()
  .replace(/^REGION (IV-A|IV-B|IV)\b/, (_, roman) => `REGION ${{ 'IV-A': '4A', 'IV-B': '4B', IV: '4' }[roman]}`)
  .replace(/^REGION 0+(?=\d)/, 'REGION ') || ''
const region = (row) => row.house?.region || row.nep?.region || row.senate?.region_key || row.senate?.region
const senateAction = (r, restoration) => {
  if (!r) return 'No Senate record'
  if (!r.house_id) return restoration ? 'NEP restored' : 'Insertion'
  if (r.sv_php === 0 && r.gab_php > 0) return 'Cut to zero'
  if (r.sv_php > r.gab_php) return 'Increase'
  if (r.sv_php < r.gab_php) return 'Decrease'
  if (r.senate_title && r.hb_title !== r.senate_title) return 'Revised description'
  return 'No amount change'
}
const stageActions = [
  { key: 'nep_house', label: 'NEP → House' },
  { key: 'oct10', label: 'House → NIA Oct 10' },
  { key: 'nov13', label: 'NIA Oct 10 → Nov 13' },
  { key: 'house_senate', label: 'House → Senate' },
]
const titleStageActions = [...stageActions, {
  key: 'scr_second_reading', label: 'SCR → Senate second reading',
  options: SECOND_READING_OPTIONS,
}, niaSecondReadingFacet]
const typeOptions = [
  ['house', 'House project'], ['nep_only', 'NEP without House link'],
  ['senate_restoration', 'NEP funding restored by Senate'],
  ['senate_insertion', 'Senate insertion'], ['agency_only', 'Agency without NEP/House link'],
  ['second_reading_only', 'Unlinked second-reading row'],
]
const reviewOptions = [
  ['', 'Any review status'], ['flagged', 'Flagged in review'],
  ['pending', 'Pending review'], ['fixed', 'Documented fix'],
  ['resolved', 'Resolved by evidence'], ['chain_review', 'Chain link needs review'],
  ['senate_nia_title_differs', 'Senate description differs from latest NIA submission'],
  ['senate_candidate_review', 'Senate–NIA candidate needs review'],
  ['senate_no_candidate', 'Senate insertion with no NIA candidate'],
]
const coverageOptions = [
  ['', 'Any coverage'], ['both', 'Both endpoints'], ['one', 'One coordinate pair'],
  ['none', 'No coordinate pair'], ['unlinked', 'No linked November row'],
  ['multiple', 'Multiple linked November rows'],
]
const humanize = (key) => key.replaceAll('_', ' ')
const stationOnlyFlag = 'no_coordinates_system_station_only'
const flagCategories = {
  no_coordinates_system_station_only: 'No coordinates · system or station only',
  no_coordinates_place_named: 'No coordinates · named locality',
  coordinate_region_mismatch: 'Coordinates outside booked region',
  workbook_defect_ref_errors: 'Workbook reference errors',
}
const flagCategoryGroups = {
  no_coordinates_system_station_only: 'No coordinates',
  no_coordinates_place_named: 'No coordinates',
  coordinate_region_mismatch: 'Geography checks',
  workbook_defect_ref_errors: 'Workbook defects',
}
const fixCategories = {
  re_assigned: 'Region or province reassigned',
  justification_added: 'Justification added',
  justification_refined: 'Justification refined',
}


function workbookAmount(row, key, side) {
  const nov = row.november_review?.length === 1 ? row.november_review[0] : null
  const oct = row.workbook?.length === 1 ? row.workbook[0] : null
  const value = key === 'nov13'
    ? nov?.[`${side}_amount_php`]
    : oct?.[`${side}_amount`]
  const parsed = value == null || value === '' ? null : Number(value)
  return Number.isFinite(parsed) ? parsed : record(row, key)?.[`${side}_amount_php`]
}

// Public table cell: package names and upstream source, not local filesystem links.
function SupportingDocsCell({ docs }) {
  if (!docs) return <span className="title-missing" aria-label="No supporting docs">—</span>
  return <div className="pow-docs-cell">
    <strong>{docs.doc_count.toLocaleString()}</strong>
    <small>{docs.pdf_count} PDF · {docs.image_count} photo{docs.image_count === 1 ? '' : 's'}</small>
    {docs.packages.map((p, i) => (
      <span className="pow-package-name" key={i}>{p.name}</span>
    ))}
    <a href={docs.drive_url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>PBC source folder ↗</a>
  </div>
}

function AgencyAmount({ project: { raw } }) {
  if (raw.nia_submission_only) {
    return amount(raw.nia_submission_only.nov13.submission_amount_php)
  }
  const oct = workbookAmount(raw, 'oct10', 'hgab')
  const nov = workbookAmount(raw, 'nov13', 'hgab')
  if (oct == null && nov == null) return '—'
  if (oct === nov) return fmtBudget(nov)
  return <>
    {nov != null && <div>{fmtBudget(nov)} <small className="amount-draft">Nov 13</small></div>}
    {oct != null && <div>{fmtBudget(oct)} <small className="amount-draft">Oct 10</small></div>}
  </>
}

// Per-stage allocation shown under each title cell in the comparison view.
// NEP/House use the chain records; NIA stages use the workbook HGAB amount
// (the submission amount when the row is submission-only); Senate uses sv_php.
const TITLE_STAGES = ['nep', 'house', 'oct10', 'nov13', 'senate', 'secondReading']
function stageAmount(row, key) {
  if (key === 'nep') return row.nep?.amount_php ?? null
  if (key === 'house') return row.house?.amount_php ?? null
  if (key === 'senate') return row.senate?.sv_php ?? null
  if (key === 'secondReading') return row.secondReading?.sv_php ?? row.secondReading?.sv ?? null
  if (row.nia_submission_only?.[key]) return row.nia_submission_only[key].submission_amount_php ?? null
  return workbookAmount(row, key, 'hgab')
}

// Source locator shown under the amount: NEP-p1 · HB-IB-p896-r18 ·
// NIA-Oct-10-R2299 · NIA-Nov-13-R2306 · Senate-A3-p34-r493.
// NIA stages fall back from the linked workbook row to a submission-only row
// and finally the agency leaf's Excel row.
function stageRef(row, key) {
  if (key === 'nep') {
    const page = row.nep?.source?.pdf_page
    return page != null ? `NEP-p${page}` : null
  }
  if (key === 'house') {
    const { pdf_page, row_number } = row.house?.source ?? {}
    return pdf_page != null && row_number != null ? `HB-IB-p${pdf_page}-r${row_number}` : null
  }
  if (key === 'senate') {
    const { pdf_page, row_index } = row.senate ?? {}
    return pdf_page != null && row_index != null ? `Senate-A3-p${pdf_page}-r${row_index}` : null
  }
  if (key === 'secondReading') {
    const page = row.secondReading?.pdf_page ?? row.secondReading?.page
    return page != null ? `Second reading Annex A-4 · p. ${page}` : null
  }
  const submission = row.nia_submission_only?.[key]
  if (submission) return `NIA-${key === 'oct10' ? 'Oct-10' : 'Nov-13'}-R${submission.row}`
  const agencyRow = record(row, key)?.excel_row
  const workbookRow = key === 'oct10' ? row.workbook?.[0]?.row : row.november_review?.[0]?.nov13_row
  const ref = workbookRow ?? agencyRow
  return ref != null ? `NIA-${key === 'oct10' ? 'Oct-10' : 'Nov-13'}-R${ref}` : null
}

function baselineTitleRef(row, key) {
  const projectId = row[key]?.id
  if (!projectId) return null
  const workbookRow = row.workbook?.find((entry) => entry[`${key}_join`]?.id === projectId)?.row
  return workbookRow != null ? `NIA-Oct-10-G${workbookRow} (From)` : null
}

function railAction(row, key) {
  const submission = row.nia_submission_only?.[key]
  if (submission) {
    return key === 'oct10' ? 'NIA submitted' : 'Same submission amount'
  }
  const previous = key === 'oct10' ? row.house?.amount_php : workbookAmount(row, 'oct10', 'hgab')
  const current = workbookAmount(row, key, 'hgab')
  if (current == null) return key === 'nov13' && row.findings?.length ? 'Review evidence' : null
  if (previous == null) return 'No prior amount'
  if (current === 0 && previous > 0) return 'Cut to zero'
  return current === previous ? 'Same amount' : 'Amount changed'
}

const senateAttributionNeedsReview = (row) =>
  row.reconciliation?.basis === 'workbook_pair_senate_attribution_review' &&
  row.reconciliation?.decision === 'review'

// November takes precedence when its submission is available for comparison.
const latestNiaRevision = (row) =>
  row.senate_revision_comparison?.nov13 ?? row.senate_revision_comparison?.oct10

function stageChanges(row) {
  const badges = { house: [], oct10: [], nov13: [], senate: [] }
  const key = (value) => value?.trim().replace(/\s+/g, ' ').toLowerCase()
  const differs = (before, after) => key(before) && key(after) && key(before) !== key(after)
  if (differs(row.nep?.title, row.reconciliation?.full_house_title || row.house?.title)) badges.house.push('Title revised')
  if (row.reconciliation?.detail_difference === 'nep_house_station') badges.house.push('Station description differs from NEP')
  if (row.reconciliation?.basis === 'documented_replacement') badges.oct10.push('Replacement proposed')
  if (row.reconciliation?.basis === 'funding_restoration') badges.senate.push('NEP amount restored')
  if (row.nia_reallocation || row.nia_submission_only) badges.senate.push('Documented reallocation')
  if (row.workbook?.length === 1 &&
      differs(row.house?.title, row.workbook[0].submission_label)) {
    badges.oct10.push('Submission title differs')
  }
  if (row.november_review?.length === 1) {
    const nov = row.november_review[0]
    if (differs(nov.title_oct10, nov.title_nov13) ||
        differs(nov.submission_title_oct10, nov.submission_title)) badges.nov13.push('Title revised')
    if (row.workbook?.length === 1) {
      const oct = row.workbook[0]
      if (differs(oct.region_canonical || oct.region, nov.region)) badges.nov13.push('Region reassigned')
      if (differs(oct.province, nov.province)) badges.nov13.push('Province reassigned')
      const before = coordinates(oct.title_parse?.coordinates?.points)
      const after = novemberCoords(nov)
      const pairs = (text) => text.split('\n').map((line) => line.replace(/^.*?: /, ''))
      if (before && after) {
        const oldPairs = pairs(before)
        const newPairs = pairs(after)
        if (oldPairs.length === newPairs.length && oldPairs.some((point, i) => point !== newPairs[i])) {
          badges.nov13.push('Coordinates differ')
        }
      }
    }
  }
  for (const flag of row.findings ?? []) {
    if (flag.status_nov13 === 'FIXED') {
      if (flag.disposition === 'justification_added') badges.nov13.push('Justification added')
      if (flag.disposition === 'justification_refined') badges.nov13.push('Justification revised')
      if (flag.disposition === 're_assigned' && !badges.nov13.some((x) => x.endsWith('reassigned'))) {
        badges.nov13.push('Location reassigned')
      }
    }
    if (flag.status_nov13 === 'RESOLVED-BY-EVIDENCE' && flag.disposition === 'distinct_confirmed') {
      badges.nov13.push('Confirmed distinct')
    }
  }
  const revision = row.senate_revision_comparison
  if (senateAttributionNeedsReview(row)) badges.senate.push('Senate attribution needs review')
  if (row.reconciliation?.detail_difference === 'senate_locality') {
    badges.senate.push('Locality description differs from NIA')
  } else if (row.senate_restoration?.barangay_wording_differs) {
    badges.senate.push('Description differs from NIA: barangay wording')
  } else if (row.senate_reverse_review?.decision === 'join' &&
      row.senate_reverse_review.detail_difference === 'coordinates') {
    badges.senate.push('Coordinates differ from NIA')
  } else if (row.senate_reverse_review?.decision === 'join' &&
      row.senate_reverse_review.detail_difference === 'locality') {
    badges.senate.push('Locality description differs from NIA')
  } else if (revision?.oct10?.matches && revision.nov13?.matches) {
    badges.senate.push('Matches both NIA submissions')
  } else if (revision?.nov13?.matches) {
    badges.senate.push('Matches NIA Nov 13')
  } else if (revision?.oct10?.matches) {
    badges.senate.push('Matches NIA Oct 10')
  }
  if (row.reconciliation?.detail_difference !== 'senate_locality' && !row.senate_restoration?.barangay_wording_differs &&
      !row.senate_reverse_review?.detail_difference && latestNiaRevision(row)?.matches === false) {
    badges.senate.push('Description differs from NIA')
  }
  if (row.senate?.house_id && differs(row.senate.hb_title, row.senate.senate_title)
      && senateAction(row.senate) !== 'Revised description') badges.senate.push('Description revised')
  return Object.fromEntries(Object.entries(badges).map(([stage, labels]) => [stage, [...new Set(labels)]]))
}

function Rail({ project, onSelect, selected, onlyStage }) {
  const { raw, actions, changes } = project
  const second = raw.secondReading || project.secondReading
  const ids = stages.map(([key]) => key)
  if (second) ids.push('secondReading')
  if (onlyStage === 'secondReading' && !second) return null
  return <BudgetStageRail ids={ids} agency="NIA" onlyStage={onlyStage}
    stages={[
      ['NEP', raw.nep ? 'Proposed' : null],
      ['House', raw.senate_restoration ? 'No House funding' : actions.nep_house, null, false, changes.house],
      ['NIA Oct 10', actions.oct10, null, false, changes.oct10],
      ['NIA Nov 13', actions.nov13, raw.findings?.map((f) => ({ status: f.status_nov13, warning: f.flag_category === stationOnlyFlag })), false, changes.nov13],
      ['Senate', raw.senate ? actions.house_senate : null,
        null, false, changes.senate],
      ...(second ? [['Senate second reading',
        project.stageNotes?.scr_second_reading?.includes('Same title and amount from SCR')
          ? 'Same from SCR'
          : (project.stageNotes?.scr_second_reading?.[0] || (second.basis ? 'Changed from SCR' : 'No SCR link')),
        null, false, project.stageNotes?.scr_second_reading ?? []]] : []),
    ]} onSelect={onSelect} selected={selected} />
}

function coordinateCoverage(rows = []) {
  if (!rows.length) return 'unlinked'
  if (rows.length > 1) return 'multiple'
  const [row] = rows
  const start = row.start_lat && row.start_lon
  const end = row.end_lat && row.end_lon
  return start && end ? 'both' : start || end ? 'one' : 'none'
}

// [POW FOR REVIEW] supporting docs attached by the exporter: file counts
// plus the attributed package names and upstream source URL.
function supportingDocsOf(row) {
  const docs = row.supporting_docs
  if (!docs || !docs.packages?.length) return null
  return docs
}

function adapt(row) {
  const findings = row.findings ?? []
  const fixes = findings.filter((f) => f.status_nov13 === 'FIXED')
  const changes = stageChanges(row)
  const second = row.secondReading
  const regionKey = regionKeyOf(region(row) || second?.path?.at(-2) || second?.path?.at(-1))
  const province = (row.house?.province || row.nep?.province || row.senate?.path?.at(-1)
    || second?.path?.at(-1))?.toUpperCase()
  const municipality = regionKey && province && province !== regionKey ? province : null
  const docs = supportingDocsOf(row)
  const actions = {
    nep_house: row.nep && row.house
      ? (row.nep.amount_php === row.house.amount_php ? 'Same amount' : 'Amount changed')
      : row.house ? 'House without NEP link' : row.nep ? 'NEP without House link' : null,
    oct10: railAction(row, 'oct10'),
    nov13: railAction(row, 'nov13'),
    house_senate: senateAction(row.senate, row.senate_restoration),
  }
  const titles = stageTitles(row)
  const amounts = Object.fromEntries(TITLE_STAGES.map((key) => [key, stageAmount(row, key)]))
  const titleChanged = senateTitlesDiffer(titles.senate, titles.secondReading)
  const scrSecondReading = secondReadingNotes({
    scrTitle: titles.senate,
    secondTitle: titles.secondReading,
    scrAmount: amounts.senate,
    secondAmount: amounts.secondReading,
    houseTitle: titles.house,
    houseAmount: amounts.house,
    houseCutAtScr: amounts.house > 0 && amounts.senate === 0,
    restoredNep: second?.restored || row.senate_restoration != null,
    insertionReplaced: second?.replacement,
  })
  const baseTitle = baseTitleOf(titles)
  return {
    id: row.id, raw: row, title: title(row), stageTitles: titles, titleDiff: titleDiffOf(titles),
    baseTitle: baseTitle.value, baseTitleVaries: baseTitle.varies,
    region: regionKey, municipality, province: regionKey, actions, changes,
    stageAmounts: amounts,
    stageRefs: Object.fromEntries(TITLE_STAGES.map((key) => [key, stageRef(row, key)])),
    stageTitleChanges: { secondReading: titleChanged },
    stageNotes: { nep_house: changes.house, oct10: changes.oct10,
      nov13: changes.nov13, house_senate: changes.senate,
      scr_second_reading: scrSecondReading,
      house_second_reading: [classifyNiaSecondReading(row)].flatMap(key => key
        ? [niaSecondReadingCategories.find(({ key: k }) => k === key).label] : []) },
    baselineTitleRefs: { nep: baselineTitleRef(row, 'nep'), house: baselineTitleRef(row, 'house') },
    coordinateCoverage: coordinateCoverage(row.november_review),
    coordinatePoints: [...workbookMapPoints(row.workbook), ...submissionMapPoints(row.nia_submission_only)],
    supportingDocs: docs,
    secondReading: second && {
      id: second.id,
      title: titles.secondReading,
      amount: amounts.secondReading,
      page: second.pdf_page ?? second.page,
      basis: second.basis,
      replacement: second.replacement,
      restored: second.restored,
    },
    type: row.senate_restoration ? 'senate_restoration'
      : row.house ? 'house' : row.nep ? 'nep_only' : row.senate ? 'senate_insertion'
        : second ? 'second_reading_only' : 'agency_only',
    nep: row.nep && { amount_m: row.nep.amount_php / 1e6 },
    house_m: row.house ? row.house.amount_php / 1e6 : null,
    senate: row.senate && {
      id: row.senate.id,
      sv_m: row.senate.sv_php / 1e6,
      status: { 'Cut to zero': 'cut', 'Revised description': 'renamed',
        Increase: 'raised', Decrease: 'reduced' }[actions.house_senate] ?? 'restated',
    },
    searchText: [
      row.id, regionKey, row.house?.province, row.house?.subprogram_key, row.nep?.subprogram_key,
      ...Object.values(titles), row.reconciliation?.note, row.senate_reverse_review?.note, ...(row.senate?.path ?? []),
      second?.id, ...(second?.path ?? []),
      ...stages.flatMap(([key]) => {
        const r = record(row, key)
        return [r?.id, r?.title, ...(r?.candidate_nep_ids ?? [])]
      }),
      ...(row.workbook ?? []).flatMap((r) => [r.id, r.label, r.submission_label]),
      ...(row.november_review ?? []).flatMap((r) => [r.title_nov13, r.submission_title]),
      ...(docs?.packages ?? []).map((p) => p.name),
    ].join(' ').toLowerCase(),
    reviewStatus: {
      chain_review: row.reconciliation?.decision === 'review',
      senate_candidate_review: row.senate_reverse_review?.decision === 'review',
      senate_no_candidate: row.senate_reverse_review?.decision === 'unmatched',
      senate_nia_title_differs: latestNiaRevision(row)?.matches === false,
      flagged: findings.length > 0 || !!row.review?.length,
      pending: findings.some((f) => f.status_nov13.startsWith('PENDING')) || !!row.review?.length,
      fixed: fixes.length > 0,
      resolved: findings.some((f) => f.status_nov13 === 'RESOLVED-BY-EVIDENCE'),
      ...Object.fromEntries(findings.map((f) => [f.flag_category, true])),
      ...Object.fromEntries(fixes.map((f) => [f.disposition, true])),
    },
  }
}

const stageColors = {
  nep: 'var(--nep)', house: 'var(--house)', oct10: 'var(--da)',
  nov13: 'var(--da)', senate: 'var(--senate)', secondReading: 'var(--senate)',
}

// House → Senate second-reading summary tab, mirroring the DPWH Budget
// Change Summary (DpwhHouseSecondReadingSummary.jsx). The printed Annex A-4
// grand total anchors the table; per-category rows classify the NIA ledger
// chains with the shared second-reading linker, and the pinned BetterGov
// reference column appears when the annex sha matches.
const niaCurrency = { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }
const niaPesos = new Intl.NumberFormat('en-PH', niaCurrency)
const niaCount = value => value.toLocaleString('en-PH')
// Compact pesos for the summary table: two decimals in billions, one in millions.
// Exact figures stay on the hero strip and in each cell's title attribute.
const niaCompact = value => {
  if (value == null) return '—'
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1e9) {
    return sign + '₱' + (abs / 1e9).toLocaleString('en-US', { maximumFractionDigits: 2 }) + 'B'
  }
  if (abs >= 1e6) {
    return sign + '₱' + (abs / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'M'
  }
  return niaPesos.format(value)
}
const niaSignedCompact = value => {
  if (value == null) return '—'
  if (value === 0) return '₱0'
  return (value > 0 ? '+' : '') + niaCompact(value)
}
const niaDeltaClass = value => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat')
const niaRecordsLink = label => './nia-titles.html?' + new URLSearchParams({
  [niaSecondReadingFacet.key]: label,
})

function niaWithResidual(inc, dec, net) {
  if (net == null) return { inc: null, dec: null, net: null }
  const residual = net - ((inc || 0) + (dec || 0))
  return {
    inc: (inc || 0) + (residual > 0 ? residual : 0),
    dec: (dec || 0) + (residual < 0 ? residual : 0),
    net,
  }
}

function niaScrChangeByCategory(chains) {
  const totals = new Map()
  for (const chain of chains) {
    const category = chain.secondReading?.path?.[3] ?? chain.senate?.path?.[3]
    if (!category) continue
    const scr = chain.senate?.sv_php
    const senate = chain.secondReading?.sv_php
    if (scr == null || senate == null) continue
    const current = totals.get(category) ?? { inc: 0, dec: 0 }
    const change = senate - scr
    if (change > 0) current.inc += change
    else if (change < 0) current.dec += change
    totals.set(category, current)
  }
  return totals
}

function NiaChangeCells({ change, group }) {
  const shade = group === 'scr' ? 'col-vs-scr' : 'col-vs-house'
  if (!change || change.net == null) {
    return <>
      <td className={`num ${shade}`}>—</td>
      <td className={`num ${shade}`}>—</td>
      <td className={`num ${shade}`}>—</td>
    </>
  }
  return <>
    <td className={`num summary-delta ${shade} ${niaDeltaClass(change.inc)}`}
      title={niaPesos.format(change.inc)}>{niaSignedCompact(change.inc)}</td>
    <td className={`num summary-delta ${shade} ${niaDeltaClass(change.dec)}`}
      title={niaPesos.format(change.dec)}>{niaSignedCompact(change.dec)}</td>
    <td className={`num summary-delta ${shade} ${niaDeltaClass(change.net)}`}
      title={niaPesos.format(change.net)}>{niaSignedCompact(change.net)}</td>
  </>
}

function NiaHouseSecondReadingSummary({ annex, chains, sourcePdf, sources }) {
  const totals = summarizeNiaSecondReading(chains)
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const net = grand.sv - grand.gab
  const scrNational = annex.committee_report?.national?.amount_php
  const reference = annex.metadata.source_pdf_sha256 === betterGovReference.annexSha256
    ? betterGovReference : null
  const projectRows = annex.rows.filter(row => row.kind === 'project')
  const funded = projectRows.filter(row => (row.sv || 0) > 0)
  const cutRows = projectRows.filter(row => (row.gab || 0) > 0 && row.sv === 0)
  // L3 activity headings are the printed category groups under each sub-program.
  const categoryHeadings = annex.rows.filter(row => row.kind === 'heading' && row.level === 3)
  const scrByCategory = scrTotalsByPathIndex(annex.committee_report?.rows, 3)
  const scrChanges = niaScrChangeByCategory(chains)
  const classified = Object.values(totals).reduce((sum, t) => sum + t.count, 0)
  // Chains still funded in the committee report without a second-reading link
  const scrFunded = chains.filter(chain => !chain.secondReading && chain.senate
    && (chain.senate.sv_php ?? 0) > 0)
  // Annex cut rows the ledger does not own (duplicated House prints)
  const unlinkedCuts = cutRows.length - totals.cut.count
  const statusGrand = Object.values(totals).reduce((sum, total) => ({
    houseCount: sum.houseCount + total.houseCount,
    senateCount: sum.senateCount + total.senateCount,
    count: sum.count + total.count,
    house: sum.house + total.house,
    scr: sum.scr + total.scr,
    withScr: sum.withScr + total.withScr,
    senate: sum.senate + total.senate,
    nep: sum.nep + total.nep,
    withNep: sum.withNep + total.withNep,
    nepDelta: sum.nepDelta + total.nepDelta,
  }), { houseCount: 0, senateCount: 0, count: 0, house: 0, scr: 0, withScr: 0, senate: 0, nep: 0, withNep: 0, nepDelta: 0 })
  const categoryGrand = {
    house: categoryHeadings.reduce((sum, row) => sum + (row.gab || 0), 0),
    senate: categoryHeadings.reduce((sum, row) => sum + (row.sv || 0), 0),
    scr: scrNational ?? null,
    vsHouse: {
      inc: categoryHeadings.reduce((sum, row) => sum + (row.inc || 0), 0),
      dec: categoryHeadings.reduce((sum, row) => sum + (row.dec || 0), 0),
      net: categoryHeadings.reduce((sum, row) => sum + ((row.net ?? (row.sv || 0) - (row.gab || 0))), 0),
    },
  }
  const categoryLinkedScr = categoryHeadings.reduce((sum, row) => {
    const raw = scrChanges.get(row.hb_title)
    sum.inc += raw?.inc || 0
    sum.dec += raw?.dec || 0
    return sum
  }, { inc: 0, dec: 0 })
  categoryGrand.vsScr = niaWithResidual(
    categoryLinkedScr.inc,
    categoryLinkedScr.dec,
    categoryGrand.scr == null ? null : categoryGrand.senate - categoryGrand.scr,
  )
  const bgGrand = reference
    ? Object.values(reference.status).reduce((sum, total) => sum + total.count, 0)
    : null
  const categoryGroups = []
  for (const row of categoryHeadings) {
    const program = row.path?.[1] || 'Program'
    const current = categoryGroups.at(-1)
    if (!current || current.program !== program) {
      categoryGroups.push({ program, rows: [row] })
    } else {
      current.rows.push(row)
    }
  }

  return <div className="budget-summary">
    <PageHeader program="nia" section="summary" title="NIA Budget Change Summary"
      sub="House HB 10858 → Senate second reading · FY 2027 Annex A-4 Irrigation Projects" />
    <main>
      <section className="panel">
        <h2>House to Senate second reading</h2>
        <p className="summary-lead">
          Printed Annex A-4 project total{' '}
          <strong>{niaPesos.format(grand.gab)} → {niaPesos.format(grand.sv)}</strong>
          {' '}({niaSignedCompact(net)}).
          {' '}<a href={`${sourcePdf}#page=${grand.pdf_page}`} target="_blank" rel="noreferrer">Open Annex A-4, page {grand.pdf_page}</a>
        </p>
        <div className="kpirow summary-kpis">
          <div className="kpi">
            <div className="lab">House bill</div>
            <div className="val" style={{ color: 'var(--house)' }}>{niaPesos.format(grand.gab)}</div>
            <div className="note">{niaCompact(grand.gab)} printed in Annex A-4</div>
          </div>
          <div className="kpi">
            <div className="lab">Senate Committee Report</div>
            <div className="val" style={{ color: 'var(--senate)' }}>
              {scrNational == null ? '—' : niaPesos.format(scrNational)}
            </div>
            <div className="note">
              {scrNational == null ? 'SCR total unavailable' : `${niaCompact(scrNational)} SCR Annex A-3`}
            </div>
          </div>
          <div className="kpi">
            <div className="lab">Senate second reading</div>
            <div className="val" style={{ color: 'var(--senate)' }}>{niaPesos.format(grand.sv)}</div>
            <div className="note">{niaCompact(grand.sv)} after second reading</div>
          </div>
          <div className="kpi">
            <div className="lab">Change from SCR</div>
            <div className={`val ${scrNational == null ? 'flat' : niaDeltaClass(grand.sv - scrNational)}`}>
              {scrNational == null ? '—'
                : (grand.sv - scrNational > 0 ? '+' : '') + niaPesos.format(grand.sv - scrNational)}
            </div>
            <div className="note">
              {scrNational == null ? '—' : `${niaSignedCompact(grand.sv - scrNational)} vs committee report`}
            </div>
          </div>
          <div className="kpi">
            <div className="lab">Funded projects</div>
            <div className="val">{niaCount(funded.length)}</div>
            <div className="note">{niaCount(totals.cut.count)} removals</div>
          </div>
        </div>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="House to Senate second-reading summary">
          <table>
            <thead><tr>
              <th scope="col">Status</th>
              <th scope="col">Records</th>
              <th scope="col">HGAB baseline</th>
              <th scope="col">SCR</th>
              <th scope="col">SGAB outcome</th>
              <th scope="col">vs House</th>
              <th scope="col">vs SCR</th>
              <th scope="col">Linked NEP</th>
              <th scope="col">vs NEP</th>
            </tr></thead>
            <tbody>{niaSecondReadingCategories.map(({ key, label, rule, tone }) => {
              const total = totals[key]
              const external = reference?.status[key]
              const houseDelta = total.senate - total.house
              return <tr key={key}>
                <td className="status">
                  <div className="summary-status">
                    <span className={`st st-${tone}`}>{label}</span>
                    <span className="summary-rule">{rule}</span>
                  </div>
                </td>
                <td className="num">
                  <div className="summary-count-pair">
                    <RecordsLink program="nia" status={key} label={label} bundle={{ chains, sources }} href={niaRecordsLink(label)} aria-label={`View records for ${label.toLowerCase()}`}>
                      {niaCount(total.count)}
                    </RecordsLink>
                    {reference && <small>{external
                      ? <a href={`${reference.page}?view=projects&sv=${key}`}
                          target="_blank" rel="noreferrer"
                          aria-label={`BetterGov records for ${label.toLowerCase()}`}>
                          BetterGov {niaCount(external.count)}
                        </a>
                      : 'BetterGov —'}</small>}
                  </div>
                </td>
                <AllocationCell program="nia" stage="house" status={key} label={label}
                  entry={total} bundle={{ chains, sources }} format={niaCompact} />
                <td className="num" title={total.withScr ? niaPesos.format(total.scr) : undefined}>
                  {total.withScr ? niaCompact(total.scr) : '—'}
                  {total.withScr > 0 && total.withScr < total.count && <>
                    <br /><small>{niaCount(total.withScr)} linked</small>
                  </>}
                </td>
                <AllocationCell program="nia" stage="senate" status={key} label={label}
                  entry={total} bundle={{ chains, sources }} format={niaCompact} />
                <td className={`num summary-delta ${niaDeltaClass(houseDelta)}`}
                  title={niaPesos.format(houseDelta)}>{niaSignedCompact(houseDelta)}</td>
                <td className={`num summary-delta ${total.withScr ? niaDeltaClass(total.senate - total.scr) : 'flat'}`}
                  title={total.withScr ? niaPesos.format(total.senate - total.scr) : undefined}>
                  {total.withScr ? niaSignedCompact(total.senate - total.scr) : '—'}
                </td>
                <td className="num" title={total.withNep ? niaPesos.format(total.nep) : undefined}>
                  {total.withNep ? niaCompact(total.nep) : '—'}
                  {total.withNep > 0 && total.withNep < total.count && <>
                    <br /><small>{niaCount(total.withNep)} linked</small>
                  </>}
                </td>
                <td className={`num summary-delta ${total.withNep ? niaDeltaClass(total.nepDelta) : 'flat'}`}
                  title={total.withNep ? niaPesos.format(total.nepDelta) : undefined}>
                  {total.withNep ? niaSignedCompact(total.nepDelta) : '—'}
                </td>
              </tr>
            })}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">Total</th>
                <td className="num">
                  <div className="summary-count-pair">
                    <strong>{niaCount(statusGrand.count)}</strong>
                    {bgGrand != null && <small>BetterGov {niaCount(bgGrand)}</small>}
                  </div>
                </td>
                <AllocationCell program="nia" stage="house" label="Total"
                  entry={statusGrand} bundle={{ chains, sources }} format={niaCompact} />
                <td className="num" title={statusGrand.withScr ? niaPesos.format(statusGrand.scr) : undefined}>
                  {statusGrand.withScr ? niaCompact(statusGrand.scr) : '—'}
                  {statusGrand.withScr > 0 && statusGrand.withScr < statusGrand.count && <>
                    <br /><small>{niaCount(statusGrand.withScr)} linked</small>
                  </>}
                </td>
                <AllocationCell program="nia" stage="senate" label="Total"
                  entry={statusGrand} bundle={{ chains, sources }} format={niaCompact} />
                <td className={`num summary-delta ${niaDeltaClass(statusGrand.senate - statusGrand.house)}`}
                  title={niaPesos.format(statusGrand.senate - statusGrand.house)}>
                  {niaSignedCompact(statusGrand.senate - statusGrand.house)}
                </td>
                <td className={`num summary-delta ${statusGrand.withScr ? niaDeltaClass(statusGrand.senate - statusGrand.scr) : 'flat'}`}
                  title={statusGrand.withScr ? niaPesos.format(statusGrand.senate - statusGrand.scr) : undefined}>
                  {statusGrand.withScr ? niaSignedCompact(statusGrand.senate - statusGrand.scr) : '—'}
                </td>
                <td className="num" title={statusGrand.withNep ? niaPesos.format(statusGrand.nep) : undefined}>
                  {statusGrand.withNep ? niaCompact(statusGrand.nep) : '—'}
                  {statusGrand.withNep > 0 && statusGrand.withNep < statusGrand.count && <>
                    <br /><small>{niaCount(statusGrand.withNep)} linked</small>
                  </>}
                </td>
                <td className={`num summary-delta ${statusGrand.withNep ? niaDeltaClass(statusGrand.nepDelta) : 'flat'}`}
                  title={statusGrand.withNep ? niaPesos.format(statusGrand.nepDelta) : undefined}>
                  {statusGrand.withNep ? niaSignedCompact(statusGrand.nepDelta) : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">Hover any amount for the exact peso figure. SCR and NEP pesos cover rows with a linked committee-report or NEP amount.</p>
      </section>

      <section className="panel">
        <h2>Program totals as printed</h2>
        <div className="tablewrap summary-table" tabIndex={0} role="region" aria-label="Program totals as printed">
          <table>
            <thead>
              <tr>
                <th scope="col" rowSpan={2}>Category</th>
                <th scope="col" className="num" rowSpan={2}>House bill</th>
                <th scope="col" className="num" rowSpan={2}>SCR</th>
                <th scope="col" className="num" rowSpan={2}>Senate</th>
                <th scope="col" className="change-group-label col-vs-house" colSpan={3}>vs House</th>
                <th scope="col" className="change-group-label col-vs-scr" colSpan={3}>vs SCR</th>
                <th scope="col" className="num" rowSpan={2}>PDF page</th>
              </tr>
              <tr>
                <th scope="col" className="num col-vs-house">Increase</th>
                <th scope="col" className="num col-vs-house">Decrease</th>
                <th scope="col" className="num col-vs-house">Net</th>
                <th scope="col" className="num col-vs-scr">Increase</th>
                <th scope="col" className="num col-vs-scr">Decrease</th>
                <th scope="col" className="num col-vs-scr">Net</th>
              </tr>
            </thead>
            <tbody>{categoryGroups.flatMap(({ program, rows }) => [
              <tr className="summary-group" key={`program:${program}`}>
                <th scope="colgroup" colSpan={11}>{program}</th>
              </tr>,
              ...rows.map(row => {
                const scr = scrByCategory.get(row.hb_title)
                const linked = scrChanges.get(row.hb_title)
                const vsHouse = {
                  inc: row.inc || 0,
                  dec: row.dec || 0,
                  net: row.net ?? (row.sv || 0) - (row.gab || 0),
                }
                const vsScr = niaWithResidual(
                  linked?.inc || 0,
                  linked?.dec || 0,
                  scr == null ? null : row.sv - scr,
                )
                return <tr key={row.id}>
                  <td>
                    <div className="summary-status">
                      <span>{row.hb_title}</span>
                      {row.path?.[2] && <span className="summary-rule">{row.path[2]}</span>}
                    </div>
                  </td>
                  <td className="num" title={niaPesos.format(row.gab)}>{niaCompact(row.gab)}</td>
                  <td className="num" title={scr == null ? undefined : niaPesos.format(scr)}>
                    {scr == null ? '—' : niaCompact(scr)}
                  </td>
                  <td className="num" title={niaPesos.format(row.sv)}>{niaCompact(row.sv)}</td>
                  <NiaChangeCells change={vsHouse} group="house" />
                  <NiaChangeCells change={vsScr} group="scr" />
                  <td><a href={`${sourcePdf}#page=${row.pdf_page}`} target="_blank" rel="noreferrer"
                    aria-label={`Open Annex A-4 page ${row.pdf_page}`}>{row.pdf_page}</a></td>
                </tr>
              }),
            ])}</tbody>
            <tfoot>
              <tr className="summary-total">
                <th scope="row">National total</th>
                <td className="num" title={niaPesos.format(categoryGrand.house)}>{niaCompact(categoryGrand.house)}</td>
                <td className="num" title={categoryGrand.scr == null ? undefined : niaPesos.format(categoryGrand.scr)}>
                  {categoryGrand.scr == null ? '—' : niaCompact(categoryGrand.scr)}
                </td>
                <td className="num" title={niaPesos.format(categoryGrand.senate)}>{niaCompact(categoryGrand.senate)}</td>
                <NiaChangeCells change={categoryGrand.vsHouse} group="house" />
                <NiaChangeCells change={categoryGrand.vsScr} group="scr" />
                <td><a href={`${sourcePdf}#page=${grand.pdf_page}`} target="_blank" rel="noreferrer"
                  aria-label={`Open Annex A-4 page ${grand.pdf_page}`}>{grand.pdf_page}</a></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="summary-footnote">vs House Increase / Decrease / Net are the printed Annex A-4 columns.
          vs SCR Net is Senate − SCR; its Increase / Decrease come from linked SCR→2R project changes.</p>
      </section>

      <section className="panel">
        <h2>Coverage and corroboration</h2>
        <div className="coverage-grid">
          <div className="kpi">
            <div className="lab">Annex rows</div>
            <div className="val">{niaCount(projectRows.length)}</div>
            <div className="note">{niaCount(funded.length)} funded</div>
          </div>
          <div className="kpi">
            <div className="lab">Local chains</div>
            <div className="val">{niaCount(chains.length)}</div>
            <div className="note">{niaCount(classified)} classified</div>
          </div>
          <div className="kpi">
            <div className="lab">Unlinked cuts</div>
            <div className="val">{niaCount(unlinkedCuts)}</div>
            <div className="note">Annex cuts without a chain</div>
          </div>
          <div className="kpi">
            <div className="lab">SCR orphans</div>
            <div className="val">{niaCount(scrFunded.length)}</div>
            <div className="note">funded SCR, no A-4 link</div>
          </div>
        </div>
        {reference && <p>The published reference reads the same Annex A-4 PDF (built {betterGovReference.builtAt.slice(0, 10)})
          and agrees with the printed project-annex total to the peso. Matched categories agree within counting choices
          {' '}(removed {niaCount(totals.cut.count)} vs {niaCount(reference.status.cut.count)},
          renamed {niaCount(totals.renamed.count)} vs {niaCount(reference.status.renamed.count)}).
          {' '}<a href={reference.page} target="_blank" rel="noreferrer">BetterGov NIA second-reading comparison</a>
        </p>}
      </section>

      {reference && <section className="panel">
        <h2>Why the counts differ</h2>
        <p>The local ledger pairs NIA workbooks with the Senate committee report before linking the second-reading
          {' '}annex, so restorations found through the committee report count as restored here ({niaCount(totals.restored.count)}) while the
          {' '}reference resolves fewer NEP matches ({niaCount(reference.status.restored.count)}); the difference stays inside the
          {' '}{niaCount(totals.added.count + totals.restored.count + totals.reallocated.count)} funded rows with no House amount. Documented transfers are listed under Reallocated. Renamed and unchanged counts also differ by the
          {' '}title-comparison rule: the local rule normalizes separators and case only, while the reference additionally links rows by
          {' '}station and coordinates.</p>
      </section>}
      {reference?.agencyStatement && <NiaAgencyStatementVerification annex={annex} />}
    </main>
  </div>
}

function NiaAgencyStatementVerification({ annex }) {
  const statement = betterGovReference.agencyStatement
  const grand = annex.rows.find(row => row.kind === 'heading' && row.level === 0)
  const M = value => (value / 1e6).toLocaleString('en-PH', { maximumFractionDigits: 1 }) + 'M'
  const claim = key => statement.claims.find(c => c.id === key)
  return <section className="panel">
    <h2>Agency statement verification</h2>
    <p>NIA’s December 2026 explanation of the Senate-side changes was checked row by row against the
      annexes. Every peso-level claim reconciles:</p>
    <div className="tablewrap" tabIndex={0} role="region" aria-label="NIA statement claims">
      <table>
        <thead><tr>
          <th scope="col">Claim</th><th scope="col">Stated</th><th scope="col">In the annexes</th>
        </tr></thead>
        <tbody>
          <tr>
            <td>Six new projects</td>
            <td>3 NIS ₱150M + 3 pump ₱205M</td>
            <td>2nd reading − NEP = {M(grand.sv - 17598181000)}, split NIS +{M(150000000)} / pump +{M(205000000)}</td>
          </tr>
          <tr>
            <td>NEP restoration mechanism</td>
            <td>Remove GAB increases, reinstate NEP</td>
            <td>145 GAB lines (₱5,742.5M) removed; 108 NEP lines (₱4,311.4M) reinserted; 672 chains stay at NEP</td>
          </tr>
          <tr>
            <td>Equal increase/decrease entries</td>
            <td>₱4,323,555,000, no net effect</td>
            <td>Decrease column ₱10,066.055M − GAB removals ₱5,742.5M = ₱4,323.555M; 341 rows print both columns</td>
          </tr>
          <tr>
            <td>Pre-2nd-reading realignment</td>
            <td>±₱150M</td>
            <td>CR → 2R column deltas: +{M(355000000)} increase / −{M(150000000)} decrease</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p>The three committee-report NIS additions — Matanda River (canal lining and protection works) and
      Vargas (Bankud) River (protection works), each ₱50M in Region 4A–Cavite — total {M(claim('nis150').amountPhp)};
      the three 2nd-reading pump additions are City of Ilagan Clustered SPIP (₱100M), Santa Maria SPIP (₱100M),
      and Balantang SPIP (₱5M) for {M(claim('pump205').amountPhp)}. NIA’s “replacement projects within the same
      barangay or municipality” appear as the swapped SPIP lines (₱70M dropped ≈ ₱70M reinserted) and
      Luttuad CIS (₱2M, Quirino) standing in for cut CIS road projects.</p>
  </section>
}

function coordinates(points) {
  return points?.filter((p) => p.latitude != null && p.longitude != null).map((p) => {
    const role = p.role && p.role !== 'unspecified' ? `${p.role}: ` : ''
    return `${role}${Number(p.latitude).toFixed(6)}, ${Number(p.longitude).toFixed(6)}`
  }).join('\n') || null
}

function CoordinateWorkbookEvidence({ evidence }) {
  if (!evidence) return null
  const { row, map_url: mapUrl } = evidence
  const points = evidence.coordinates?.points ?? []
  const inBounds = points.filter((point) => !point.issues?.includes('outside_philippines_screening_bounds'))
  const outsideCount = points.length - inBounds.length
  const mapMismatch = evidence.map_points_over_100m_from_supplied
  const mapLink = /^https?:\/\//i.test(mapUrl ?? '') ? mapUrl : null
  return <details className="source-evidence">
    <summary>NIA coordinate workbook · Excel row {row}</summary>
    <FieldDiff label="Revised NIA project description" to={evidence.revised_title} />
    <FieldDiff label={`Geographical coordinates · Y${row}`}
      to={evidence.coordinate_text} mono />
    <FieldDiff label="Parsed coordinates (latitude, longitude)"
      to={coordinates(inBounds)} mono />
    {outsideCount > 0 && <p>{outsideCount} parsed coordinate {outsideCount === 1 ? 'pair falls' : 'pairs fall'} outside the Philippine screening bounds.</p>}
    {mapMismatch > 0 && <p>{mapMismatch} map cell {mapMismatch === 1 ? 'point is' : 'points are'} more than 100 m from the nearest supplied point.</p>}
    <DetailTable label="Workbook fields" pairs={[
      [`CORPLAN checking · Z${row}`, evidence.corplan_checking],
      ['Region', evidence.region], ['Province', evidence.province],
      ['Match method', evidence.match_method],
    ]} />
    <FieldDiff label={`Map link cell · AA${row}`} to={evidence.map_link_text} mono />
    {mapLink && <a href={mapLink} target="_blank" rel="noopener noreferrer">Open workbook map link</a>}
    {evidence.geography_review && <p>{evidence.geography_review.note}</p>}
    <Remark label="Workbook justification" text={evidence.justification} />
  </details>
}

function novemberCoords(row) {
  return coordinates(['start', 'end'].flatMap((role) =>
    row[`${role}_lat`] && row[`${role}_lon`] ? [{
      role, latitude: row[`${role}_lat`], longitude: row[`${role}_lon`],
    }] : []))
}

function amountChange(before, after, note) {
  const delta = before != null && after != null ? after - before : null
  return {
    chips: [{ text: delta == null ? amount(after) : `${delta > 0 ? '+' : ''}${amount(delta)}`,
      cls: delta > 0 ? 'up' : delta < 0 ? 'down' : 'muted' }],
    note,
  }
}

// Annex A-3 prints every line under a five-deep hierarchy whose region and
// province steps carry their own printed subtotals; show the trail and the
// roll-up amounts instead of a joined string.
function AnnexTrailWrap({ r, amount }) {
  const [, program, subprogram, activity, regionName, provinceName] = r.path ?? []
  if (!program) return null
  const region = r.region_subtotal
  const province = r.province_subtotal
  const share = (subtotal) => subtotal?.sv_php
    ? `this row is ${Math.round(r.sv_php / subtotal.sv_php * 1000) / 10}% of it` : null
  const geoRow = (name, sub, note) => ({
    name,
    amounts: `House ${amount(sub.gab_php)} → Senate ${amount(sub.sv_php)}`,
    note: `${note} · annex p.${sub.pdf_page}`,
  })
  return <Trail
    steps={[program, subprogram, activity]}
    rows={[
      ...(region ? [geoRow(regionName, region, 'region subtotal')] : []),
      ...(province ? [geoRow(provinceName, province, share(province) || 'province subtotal')] : []),
    ]}
    note={!region && !province ? 'National line — printed without a region/province roll-up.' : undefined}
  />
}

function SupportingDocsEvidence({ docs }) {
  if (!docs) return null
  return <div className="callout">
    <div className="kind">Supporting documents · [POW FOR REVIEW]</div>
    <p>{docs.doc_count.toLocaleString()} file{docs.doc_count === 1 ? '' : 's'} attributed to this chain's
      Senate workbook row — {docs.pdf_count} PDF{docs.pdf_count === 1 ? '' : 's'} ·{' '}
      {docs.image_count} photo{docs.image_count === 1 ? '' : 's'}
      {docs.match_strength && ` · ${docs.match_strength} filename match`}
      {docs.pdf_confirmed ? ' · PDF text confirmed' : ''}.</p>
    <DetailTable label="Attributed packages" pairs={docs.packages.map((p) => [
      p.name,
      `${p.doc_count} file${p.doc_count === 1 ? '' : 's'} · ${p.pdf_count} PDF · ${p.image_count} photo${p.image_count === 1 ? '' : 's'}${p.score != null ? ` · score ${Math.round(p.score * 100)}%` : ''}`,
    ])} />
    <p>Source: <a href={docs.drive_url} target="_blank" rel="noopener noreferrer">PBC Google Drive folder</a></p>
    <p>Package names identify the attributed evidence; the source link opens the shared folder, not an individual file.</p>
  </div>
}

function Evidence({ rec, initialStage, sources, onClose, onJump, projects, titleDetails }) {
  const row = rec.raw
  const [selected, setSelected] = useState(initialStage ??
    (rec.type === 'second_reading_only' ? 'secondReading'
      : row.nep ? 'nep' : row.house ? 'house' : row.senate ? 'senate'
        : row.agency?.nov13 ? 'nov13' : 'oct10'))

  const agencyStage = selected === 'oct10' || selected === 'nov13'
  const reverseReview = row.senate_reverse_review
  const reallocationTarget = row.nia_reallocation?.senate_id ?? reverseReview?.donor_senate_id
  const reallocatedProject = reallocationTarget && projects.find((p) => p.raw.senate?.id === reallocationTarget)
  const candidate = reverseReview?.decision === 'review' && projects.find((p) =>
    p.id !== rec.id && (row.senate
      ? p.raw.nep?.id === reverseReview.nep_id
      : p.raw.senate?.id === reverseReview.senate_id))

  const linkedProject = (id) => projects.find((p) => p.id !== rec.id &&
    (p.raw.nep?.id === id || p.raw.house?.id === id))
  const second = row.secondReading || rec.secondReading

  return <ProjectDrawer rec={rec} selected={selected} onSelect={setSelected} onClose={onClose}
    Rail={Rail} typeLabel={typeLabels[rec.type]} titleDetails={titleDetails}>
    {selected === 'secondReading' && second && <section className="stage">
      <h4 style={{ color: 'var(--senate)' }}>Senate second reading — Annex A-4</h4>
      <FieldDiff label="Project title (SCR → second reading)"
        from={senateTitlesDiffer(rec.stageTitles?.senate, rec.stageTitles?.secondReading)
          ? rec.stageTitles?.senate : null}
        to={rec.stageTitles?.secondReading} />
      <DetailTable label="Amounts" pairs={[
        ['SCR (committee report)', amount(rec.stageAmounts?.senate)],
        ['Second reading', amount(rec.stageAmounts?.secondReading)],
      ]} />
      <DetailTable label="Match evidence" pairs={[
        ['Basis', second.basis ?? 'No confirmed SCR project link'],
        ['Replacement after shared House cut', second.replacement ? 'yes' : null],
        ['Funding restored after SCR cut', second.restored ? 'yes' : null],
        ['Repeated House line', second.ambiguous ? 'The budget line appears more than once. Individual project identity is uncertain.' : null],
        ['Description revised between readings', second.revised ? 'yes — same region and amounts, edited title text' : null],
      ]} />
      <DetailTable label="Annex A-4 source" pairs={[
        ['Annex row', second.id],
        ['PDF page', second.pdf_page != null || second.page != null
          ? <a href={`${secondReadingPdf}#page=${second.pdf_page ?? second.page}`}
              target="_blank" rel="noreferrer">
              p. {second.pdf_page ?? second.page} · Open PDF
            </a>
          : null],
      ]} />
    </section>}
    {row.comparison?.method && <div className="callout">
      <div className="kind">NEP and House comparison</div>
      <DetailTable label="Source details" pairs={[['method', humanize(row.comparison.method)],        ['strict result', humanize(row.comparison.strict_status)]]} />
    </div>}
    <SupportingDocsEvidence docs={rec.supportingDocs} />
    {row.senate_restoration && <div className="callout">
      <div className="kind">NEP funding restored by Senate</div>
      <p>{reverseReview?.decision === 'join' ? reverseReview.note : row.senate_restoration.barangay_wording_differs
        ? 'Both NIA workbooks show zero House funding. The scope, coordinates, region, province, and amount match the Senate insertion. The barangay names differ.'
        : 'Both NIA workbooks show zero House funding. The NIA submission title, region, province, and amount match the Senate insertion.'}</p>
      <DetailTable label="NIA to Senate evidence" pairs={[
        ['October workbook row', row.senate_restoration.oct10_row],
        ['November workbook row', row.senate_restoration.nov13_row],
        ['Annex action relative to House', 'Senate inserted'],
      ]} />
    </div>}
    {reallocationTarget && <div className="callout">
      <div className="kind">Documented NIA reallocation</div>
      {row.nia_reallocation
        ? <p>{amount(row.nia_reallocation.amount_php)} reallocated to {row.nia_reallocation.title}</p>
        : <p>{reverseReview.note}</p>}
      {reallocatedProject && <button className="linkish" onClick={() => onJump(reallocatedProject.id, 'senate')}>
        {row.nia_reallocation ? 'Open recipient project' : 'Open donor project'}
      </button>}
    </div>}
    {reverseReview && ['review', 'unmatched'].includes(reverseReview.decision) && <div className="callout">
      <div className="kind">{reverseReview.decision === 'review'
        ? 'Senate–NIA candidate needs review' : 'No NIA candidate found'}</div>
      <p>{reverseReview.note}</p>
      <DetailTable label="Reverse review evidence" pairs={[
        ['Senate source ID', reverseReview.senate_id],
        ['NEP candidate ID', reverseReview.nep_id],
        ['October workbook row', reverseReview.oct10_row],
        ['November workbook row', reverseReview.nov13_row],
      ]} />
      {candidate && <button className="linkish" onClick={() => onJump(candidate.id, row.senate ? 'nov13' : 'senate')}>
        {row.senate ? 'Open NIA candidate' : 'Open Senate candidate'}
      </button>}
    </div>}
    {row.reconciliation && <div className="callout">
      <div className="kind">{senateAttributionNeedsReview(row) ? 'Senate attribution needs review'
        : row.reconciliation.decision === 'join' ? 'Chain link verified' : 'Chain link needs review'}</div>
      <DetailTable label="Reconciliation evidence" pairs={[
        ['October workbook row', row.reconciliation.workbook_row], ['NEP PDF page', row.reconciliation.pdf_page],
      ]} />
      <p>{row.reconciliation.note}</p>
      {row.reconciliation.full_nep_title && <FieldDiff label="Full NEP title from PDF"
        from={row.nep?.title} to={row.reconciliation.full_nep_title} />}
    </div>}
    {row.comparison?.variant_mark && <p>Review candidates · {row.comparison.variant_mark.counterpart_ids.join(', ')}</p>}
    {row.review?.map(({ question, note }, i) => <p key={i}>{question} · {note}</p>)}
    <div>
      {stages.filter(([key]) => key === selected).map(([key, label]) => {
        const r = record(row, key)
        const submission = row.nia_submission_only?.[key]
        return <section className="stage" key={key}>
          <h4 style={{ color: stageColors[key] }}>{label}</h4>
          {submission ? <>
            <FieldDiff label="NIA submission title" to={submission.submission_title} />
            <DetailTable label="Workbook source" pairs={[
              ['Excel row', submission.row], ['NIA submission amount', amount(submission.submission_amount_php)],
              ['Region', submission.region], ['Province', submission.province],
            ]} />
            <CoordinateWorkbookEvidence evidence={submission.coordinate_workbook} />
          </> : !r ? <div className="empty">{(key === 'oct10' && row.workbook?.length) ||
            (key === 'nov13' && row.november_review?.length)
            ? 'Workbook row evidence below' : 'No linked record'}</div> : <>
            <FieldDiff label="Project title"
              from={key === 'house' ? rec.stageTitles.nep : key === 'senate' ? r.hb_title : null}
              to={key === 'house' ? rec.stageTitles.house : r.title || r.senate_title || r.hb_title} />
            {r.source && <DetailTable label="Source reference" pairs={[
              ['Source ID', r.id],
              ['source', r.source.source_pdf],
              ['PDF page', r.source.pdf_page != null && (key === 'nep' || key === 'house')
                ? <PdfPageLink docKey={key === 'nep' ? 'nia-nep' : 'hb-ib'} page={r.source.pdf_page} title={r.source.source_pdf || (key === 'nep' ? 'NIA NEP (FY 2027)' : 'HB 10858 Vol I-B')}>p. {r.source.pdf_page} · Preview PDF</PdfPageLink>
                : r.source.pdf_page],
              ['printed page', r.source.printed_page], ['row', r.source.row_number],
              ['vertical position', r.source.y0], ['category', r.category], ['province', r.province],
            ]} />}
            <Flags flags={r.extraction_flags} />
            {key === 'senate' ? <>
              <AnnexTrailWrap r={r} amount={amount} />
              {row.senate_revision_comparison && <DetailTable label="Comparison with NIA submission titles"
                pairs={Object.entries(row.senate_revision_comparison).map(([stage, evidence]) => [
                  `NIA ${stage === 'oct10' ? 'Oct 10' : 'Nov 13'} · row ${evidence.row}`,
                  evidence.matches ? 'Title matches' : 'Title differs',
                ])} />}
              {latestNiaRevision(row)?.matches === false && <FieldDiff
                label={row.senate_revision_comparison.nov13
                  ? 'November NIA submission → Senate description' : 'October NIA submission → Senate description'}
                from={row.senate_revision_comparison.nov13 ? rec.stageTitles.nov13 : rec.stageTitles.oct10}
                to={r.senate_title} />}
              <DetailTable label="Annex A-3 source" pairs={[
                ['Source ID', r.id],
                ['PDF page', r.pdf_page != null && <PdfPageLink docKey="senate-a3" page={r.pdf_page} title="Senate Annex A-3">p. {r.pdf_page} · Preview PDF</PdfPageLink>],
                ['Row', r.row_index],
                ['Region (normalized)', r.region_key || null],
                ['Linked House row', r.house_id], ['Match method', r.house_id && r.match],
              ]} />
              <DeltaBar label="House → Senate" {...amountChange(r.gab_php, r.sv_php, senateAction(r, row.senate_restoration))} />
              <DetailTable label="Amounts" pairs={[[ 'House amount', amount(r.gab_php)], ['Senate amount', amount(r.sv_php)]]} />
              <FieldDiff label="Annex GPS coordinates (latitude, longitude)" mono
                from={coordinates(r.hb_gps?.points)} to={coordinates(r.senate_gps?.points)} />
              {!!(r.hb_coords.length || r.senate_coords.length) && <details className="source-evidence">
                <summary>Source evidence</summary>
                <FieldDiff label="Printed coordinates" mono from={r.hb_coords.join('\n') || null}
                  to={r.senate_coords.join('\n') || null} />
              </details>}
            </> : r.leaf_index != null ? <>
              <DetailTable label="Workbook source" pairs={[
                ['Source ID', r.id], ['Workbook', sources[key].source_xlsx],
                ['Sheet', sources[key].source_sheet], ['Extracted leaf', r.leaf_index],
                ['Source Excel row', r.excel_row],
                ['Matched Excel row', r.matched_workbook_row],
                ['Paired October agency record', r.paired_agency_id],
              ]} />
              <DetailTable label="Amounts" pairs={[[ 'Workbook NEP', amount(r.nep_amount_php)], ['Workbook House', amount(r.hgab_amount_php)]]} />
              <p>{r.link_status}{r.house_amount_agrees === false && ' · Workbook House amount differs from the linked House record'}</p>
              {!!r.candidate_nep_ids.length && <p>NEP evidence · {r.candidate_nep_ids.join(', ')}</p>}
            </> : <>
              <DetailTable label="Amount" pairs={[[ 'Allocation', amount(r.amount_php)]]} />
              {key === 'house' && row.nep && <DeltaBar label="NEP → House"
                {...amountChange(row.nep.amount_php, r.amount_php)} />}
            </>}
          </>}
        </section>
      })}
    </div>
    {agencyStage && (row.workbook?.length || row.november_review?.length) > 0 &&
      <details className="draft-compare">
        <summary>Compare drafts</summary>
        <div className="draft-comparison">
          <FieldDiff label="Submission title"
            from={row.workbook?.length === 1 ? row.workbook[0].submission_label : null}
            to={row.november_review?.length === 1 ? row.november_review[0].submission_title : null} />
          {row.workbook?.length === 1 && row.november_review?.length === 1 && <FieldDiff
            label="GPS coordinates (latitude, longitude)" mono
            from={coordinates(row.workbook[0].title_parse?.coordinates?.points)}
            to={novemberCoords(row.november_review[0])} />}
          <DetailTable label="Workbook amount comparison" pairs={['oct10', 'nov13'].map((key) => [
            key === 'oct10' ? 'Oct 10 House amount' : 'Nov 13 House amount',
            amount(workbookAmount(row, key, 'hgab')),
          ])} />
        </div>
      </details>}
    {selected === 'oct10' && row.workbook?.map((r) => <section className="stage" key={r.id}>
      <h4 style={{ color: stageColors.oct10 }}>October 10 hearing workbook · Excel row {r.row}</h4>
      <FieldDiff label="Workbook project title" to={r.label} />
      <FieldDiff label="NIA submission title" to={r.submission_label} />
      <DetailTable label="Workbook amounts" pairs={[
        ['NEP', amount(r.nep_amount)], ['House', amount(r.hgab_amount)],
        ['NIA submission', r.submission_amount == null ? null : amount(r.submission_amount)],
      ]} />
      <FieldDiff label={r.title_parse?.source === 'submission_label'
        ? 'Submission GPS coordinates (latitude, longitude)' : 'Workbook listing GPS coordinates (latitude, longitude)'}
        to={coordinates(r.title_parse?.coordinates?.points)} mono />
      <DetailTable label="Source details" pairs={[[ 'chainage length', r.title_parse?.chainage?.length_m != null
        ? `${r.title_parse.chainage.length_m} m` : null], ['coordinate parse', r.title_parse?.coordinates?.status]]} />
      <Flags flags={[...new Set((r.title_parse?.coordinates?.points ?? []).flatMap((p) => p.issues ?? []))]} />
      <Remark label="NIA justification" text={r.justification} />
      <CoordinateWorkbookEvidence evidence={r.coordinate_workbook} />
      {['nep', 'house'].map((side) => {
        const join = r[`${side}_join`]
        if (!join) return null
        const linked = linkedProject(join.id)
        return <p key={side}>{join.id} · {humanize(join.method)}
          {join.similarity != null && ` · ${Math.round(join.similarity * 100)}% title similarity`}
          {linked && <> · <button className="linkish" onClick={() => onJump(linked.id, side)}>Open {side === 'nep' ? 'NEP' : 'House'} chain</button></>}
        </p>
      })}
    </section>)}
    {selected === 'nov13' && <>
      {row.november_review?.map((r) => <section className="stage" key={r.nov13_row}>
        <h4 style={{ color: stageColors.nov13 }}>November 13 workbook · Excel row {r.nov13_row}</h4>
        <FieldDiff label="Workbook project title" to={r.title_nov13} />
        <FieldDiff label="NIA submission title" to={r.submission_title} />
        <DetailTable label="Workbook amounts" pairs={[
          ['NEP', amount(r.nep_amount_php || null)], ['House', amount(r.hgab_amount_php || null)],
        ]} />
        <DetailTable label="Review status" pairs={[['Outcome', r.status_nov13]]} />
        <FieldDiff label="Workbook GPS coordinates (latitude, longitude)" to={novemberCoords(r)} mono />
        <DetailTable label="Source details" pairs={[[ 'booked province', r.province], ['start locality', r.psgc_where_start], ['end locality', r.psgc_where_end]]} />
        <Remark label="Coordinate review" text={r.coordinate_evidence} />
        <Remark label="NIA review remarks" text={r.remarks} />
        {r.coordinates_raw && <details className="source-evidence">
          <summary>Source evidence</summary>
          <FieldDiff label="Printed coordinates" to={r.coordinates_raw} mono />
        </details>}
      </section>)}
      {row.findings?.map((f) => <section className="stage" key={f.flag_id}>
        <h4>{flagCategories[f.flag_category] ?? humanize(f.flag_category)}</h4>
        <span className={f.status_nov13.startsWith('PENDING')
          ? (f.flag_category === stationOnlyFlag ? 'review-warning' : 'review-open') : 'review-fixed'}>
          {f.status_nov13}
        </span>
        <Remark label="Finding" text={f.issue_detail} />
        <Remark label="Resolution" text={f.resolution_detail} />
        <DetailTable label="Source details" pairs={[[ 'Oct 10 row', f.workbook_row_oct10], ['Nov 13 row', f.workbook_row_nov13], ['evidence', f.evidence]]} />
      </section>)}
    </>}
  </ProjectDrawer>
}

const typeLabels = Object.fromEntries(typeOptions)
const grouping = { unit: 'Province', parent: 'Region' }

function aggregate(projects) {
  const regions = new Map()
  const localities = new Map()
  for (const p of projects) {
    for (const [key, value, location] of [
      ['nep_m', p.nep?.amount_m, p.raw.nep?.region],
      ['house_m', p.house_m, p.raw.house?.region],
      ['senate_m', p.senate?.sv_m, p.raw.senate?.region_key ?? p.raw.senate?.region],
    ]) {
      if (value == null) continue
      const group = regionKeyOf(location) || p.region || 'UNSPECIFIED'
      if (!regions.has(group)) regions.set(group, { key: group })
      const region = regions.get(group)
      region[key] = (region[key] ?? 0) + value
    }
    if (!p.municipality) continue
    const key = `${p.province}|${p.municipality}`
    if (!localities.has(key)) localities.set(key, {
      key, municipality: p.municipality, province: p.province, region: p.region,
      chains: 0, house_m: 0, senate_m: 0, actions: {},
    })
    const group = localities.get(key)
    group.chains++
    group.house_m += p.house_m ?? 0
    group.senate_m += p.senate?.sv_m ?? 0
    for (const [stage, action] of Object.entries(p.actions)) {
      if (!action || ['Same amount', 'No prior amount', 'Review evidence', 'No amount change', 'No Senate record'].includes(action)) continue
      const counts = group.actions[stage] ??= {}
      counts[action] = (counts[action] ?? 0) + 1
    }
  }
  return {
    regions: [...regions.values()].sort((a, b) => a.key.localeCompare(b.key)),
    localities: [...localities.values()].sort((a, b) => a.municipality.localeCompare(b.municipality)),
  }
}

const TITLE_DIFF_OPTIONS = [
  ['', 'Any title pattern'],
  ['changed', 'Title differs across stages'],
  ['same', 'Same title across linked stages'],
  ['single', 'Only one stage has a title'],
]

export default function App({ mode = 'explorer' } = {}) {
  const compare = mode === 'titles'
  const summary = mode === 'summary'
  const [bundle, setBundle] = useState(null)
  const [mapProject, setMapProject] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const load = async (path) => {
      const response = await fetch(new URL(path, window.location.href))
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`)
      return response.json()
    }
    Promise.all([
      load('data/nia.json'),
      load('data/nia/senate-second-reading.json').catch(() => null),
    ]).then(([ledger, annex]) => setBundle({ ...ledger, annex }))
      .catch((err) => setError(err.message))
  }, [])

  const projects = useMemo(() => {
    if (!bundle) return []
    const rows = bundle.annex
      ? attachNiaSecondReading(bundle.chains, bundle.annex, { includeOrphans: compare })
      : bundle.chains
    return rows.map(adapt)
  }, [bundle, compare])
  const geography = useMemo(() => aggregate(projects), [projects])
  const hasSecondReading = Boolean(bundle?.annex?.committee_report?.rows)
  const reference = hasSecondReading &&
    bundle.annex.metadata.source_pdf_sha256 === betterGovReference.annexSha256
    ? betterGovReference : null
  const config = useMemo(() => {
    const options = (field, names, any) => [
      ['', any],
      ...[...new Set((bundle?.chains ?? []).flatMap((r) => (r.findings ?? [])
        .filter((f) => field !== 'disposition' || f.status_nov13 === 'FIXED').map((f) => f[field])))].sort()
        .map((key) => [key, names[key] ?? humanize(key)]),
    ]
    return {
      stages: compare && hasSecondReading ? titleStageActions : stageActions,
      typeOptions: compare
        ? typeOptions
        : typeOptions.filter(([type]) => type !== 'second_reading_only'),
      typeLabels, grouping,
      comparisonOptions: [], senateOptions: [], reviewOptions, coverageOptions, stationOnlyWarning: true,
      searchPlaceholder: 'search title or id… (Abra River, senate_a3:p1:r6)',
      agencyHeading: 'NIA', AgencyAmount, Rail,
      SupportingDocsCell,
      Coordinates: ({ project }) => {
        const [first, ...rest] = project.coordinatePoints ?? []
        if (!first) return <span aria-label="No linked workbook coordinates">—</span>
        return <>
          <small>{formatMapPoint(first)}{rest.length ? ` +${rest.length}` : ''}</small>
          <button type="button" className="linkish" aria-haspopup="dialog" onClick={(event) => {
            event.stopPropagation()
            setMapProject(project)
          }}>View on map</button>
        </>
      },
      titleSorting: true, defaultTitleSort: 'senate:asc',
      flagOptions: options('flag_category', flagCategories, 'Any finding')
        .map(([value, text]) => [value, text, flagCategoryGroups[value]]),
      fixOptions: options('disposition', fixCategories, 'Any fix'),
      Evidence: (props) => <Evidence {...props} sources={bundle.agency_sources} />,
      ...(compare ? {
        explorerOnly: true,
        explorerEager: true,
        infiniteScroll: true,
        compareTitles: hasSecondReading
          ? TITLE_COMPARE
          : TITLE_COMPARE.filter(({ key }) => key !== 'secondReading'),
        titleDiffOptions: TITLE_DIFF_OPTIONS,
        explorerHeading: 'Title comparison',
      } : {}),
    }
  }, [bundle, compare, hasSecondReading])

  if (error) return <><SiteNav current="nia" /><p role="alert">Unable to load the NIA export ({error}).</p></>
  if (!bundle) return <><SiteNav current="nia" /><div className="loading" role="status">Loading NIA records…</div></>

  if (summary) return bundle.annex
    ? <NiaHouseSecondReadingSummary annex={bundle.annex} sources={bundle.agency_sources}
      chains={attachNiaSecondReading(bundle.chains, bundle.annex, { includeOrphans: true })}
      sourcePdf={secondReadingPdf} />
    : <><SiteNav current="nia" /><p role="alert">The second-reading annex data could not be loaded.</p></>

  const totals = Object.fromEntries(Object.entries(bundle.totals).map(([stage, data]) =>
    [`${stage}_m`, data.amount_php / 1e6]))
  const counts = {
    senate_insertion: projects.filter((p) => p.actions.house_senate === 'Insertion').length,
    senate_restoration: projects.filter((p) => p.actions.house_senate === 'NEP restored').length,
    cuts: projects.filter((p) => p.senate?.status === 'cut').length,
    matched: projects.filter((p) => p.type === 'house' && p.senate).length,
    titleChanged: projects.filter((p) => p.titleDiff === 'changed').length,
    withDocs: projects.filter((p) => p.supportingDocs).length,
    secondReading: projects.filter((p) => p.secondReading).length,
    secondReadingChanged: projects.filter((p) =>
      p.stageNotes?.scr_second_reading?.includes('Title or amount changed')).length,
  }
  const delta = (bundle.totals.senate.amount_php - bundle.totals.house.amount_php) / 1e6
  const secondReadingSv = bundle.annex?.summary?.sv_total_php
  return <><ProvenancePage data={{ projects, ...geography, manifest: { totals: { ...totals, counts } } }}
    config={config}
    header={<PageHeader program="nia" section={compare ? 'titles' : 'provenance'}
        title={compare
          ? 'NIA Title Comparison — FY2027 stages'
          : 'NIA Provenance Explorer — FY2027 budget chain'}
        sub={compare
          ? 'Side-by-side titles across NEP · House · NIA workbooks · Senate Annex A-3 · second reading A-4'
          : 'NEP · House HB 10858 · NIA workbooks · Senate Annex A-3 · second reading A-4'}
        badges={[`${bundle.totals.nep.rows} NEP · ${bundle.totals.house.rows} House · ${bundle.totals.senate.rows} Senate rows${hasSecondReading ? ` · ${bundle.annex.summary.projects} second-reading` : ''}`]}
        actions={<Downloads program="nia" />} />}
    footer={`NIA ledger ${bundle.inputs['data_formalization/data/ledger/nia.jsonl'].slice(0, 8)} · ${projects.length.toLocaleString()} chain records`}>
    <div className="kpirow">
      {compare ? <>
        <Kpi lab="Chains" val={projects.length.toLocaleString()} note="all NIA explorer records" />
        <Kpi lab="Title differs" val={counts.titleChanged.toLocaleString()}
          note="linked stages disagree on the project title" />
        <Kpi lab="SCR → 2nd reading" val={counts.secondReadingChanged.toLocaleString()}
          note={`${counts.secondReading} chains with Annex A-4 link`} />
        <Kpi lab="House ↔ Senate" val={`${counts.matched}/${bundle.totals.house.rows}`}
          note="House projects linked to Annex A-3" />
      </> : <>
        <Kpi lab="NEP proposal" val={{ v: fmtM(totals.nep_m), color: 'var(--nep)' }} note={`${bundle.totals.nep.rows} projects`} />
        <Kpi lab="House bill" val={{ v: fmtM(totals.house_m), color: 'var(--house)' }} note={`${bundle.totals.house.rows} projects`} />
        <Kpi lab="Senate committee" val={{ v: fmtM(totals.senate_m), color: 'var(--senate)' }}
          note={`${counts.cuts} cuts to zero · ${counts.senate_restoration} NEP restorations · ${counts.senate_insertion} insertions`} />
        {hasSecondReading && <Kpi lab="Senate second reading" val={{ v: fmtM(secondReadingSv / 1e6), color: 'var(--senate)' }}
          note={`${counts.secondReading} linked Annex A-4 rows`} />}
        <Kpi lab="Senate vs House" val={{ v: `${delta < 0 ? '−' : delta > 0 ? '+' : ''}${fmtM(Math.abs(delta))}`,
          color: delta < 0 ? 'var(--cut)' : delta > 0 ? 'var(--raised)' : 'var(--text)' }} />
        <Kpi lab="Match audit" val={`${counts.matched}/${bundle.totals.house.rows}`} note="House projects linked to Annex A-3" />
      </>}
    </div>
    {!compare && reference && <div className="callout">
      <div className="kind">Crosschecked with the published Senate comparison</div>
      <p>The BetterGov Senate NIA page reads the same Annex A-4 PDF (built {new Date(reference.builtAt).toISOString().slice(0, 10)})
        and agrees to the peso on every printed total: House {fmtBudget(17999305000, '₱')},
        second reading {fmtBudget(17953181000, '₱')} (−46.1M), NEP {fmtBudget(17598181000, '₱')},
        and the 16 region columns. Status counts also agree: 149 removed, 3 reduced, 8 raised, 109 new Senate projects.
        Two counting choices differ, both explained in the reference notes: their 657 renamed + 11 unchanged vs our 658 + 10
        (the Malatgao RIS row differs only by hyphen spacing), and NEP attribution — they link NEP amounts through House
        bill ids and keep 9 NEP restorations and 176 NEP-only rows, while our chains also pair 108 NEP rows to Senate
        insertions through NIA's reviewed workbook reconciliation.{' '}
        <a href={reference.page} target="_blank" rel="noreferrer">BetterGov NIA Senate comparison</a>
      </p>
    </div>}
  </ProvenancePage>
    {mapProject && <NiaCoordinateMap project={mapProject} onClose={() => setMapProject(null)} />}
  </>
}

export {
  adapt, aggregate, AgencyAmount, Rail, Evidence, stageActions, typeOptions, typeLabels,
  grouping, reviewOptions, coverageOptions, flagCategories, flagCategoryGroups, fixCategories,
  humanize, stationOnlyFlag, SupportingDocsCell, SupportingDocsEvidence, NiaHouseSecondReadingSummary,
}

export function NiaExplorerApp({ mode = 'explorer' } = {}) {
  return <App mode={mode} />
}

if (document.documentElement.dataset.page === 'nia') {
  createRoot(document.getElementById('app')).render(<App />)
}
