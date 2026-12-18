import { senateOutcome } from './lib.jsx'
import DpwhBudgetControls, { billions } from './DpwhBudgetControls.jsx'
import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Kpi, ProvenancePage } from './App.jsx'
import { PageHeader, SiteNav } from './SiteHeader.jsx'
import { DeltaBar, DetailTable, FieldDiff, Flags, Meta, ProjectDrawer, Remark } from './Detail.jsx'
import { fmtBudget } from './lib.jsx'
import { BudgetStageRail } from './StageRail.jsx'
import AnnexTrail from './AnnexTrail.jsx'
import './styles.css'
import { dpwhKeyDocuments as KEY_DOCS } from './dpwhDocumentTypes.mjs'
import { PdfPageLink } from './PdfPreviewModal.jsx'
import {
  attachDpwhSecondReading, classifyHouseSecondReading, dpwhOperations, houseSecondReadingCategories,
  houseSecondReadingFacet,
} from './dpwhSecondReading.mjs'
import HouseSecondReadingSummary from './DpwhHouseSecondReadingSummary.jsx'
import DpwhSenateInsertions from './DpwhSenateInsertions.jsx'
import DpwhForeignAssisted from './DpwhForeignAssisted.jsx'
import betterGovReference from './dpwhSecondReadingReference.json'
import secondReadingPdf from "../../senate_2nd_reading/Annex A-5. Details of DPWH's Programs and Projects.pdf?url"

const DpwhStageFlow = lazy(() => import('./Flow.jsx').then((module) => ({ default: module.DpwhStageFlow })))

const stages = [
  ['nep', 'NEP'], ['house', 'House I-C'], ['review', 'HGAB review'], ['senate', 'Senate'],
]
const amount = (value) => fmtBudget(value, '₱')
const humanize = (key) => (key || '').replaceAll('_', ' ')
const regionKeyOf = (value) => value?.toUpperCase().replace(/^REGION 0+(?=\d)/, 'REGION ') || ''
const annexRegions = {
  'National Capital Region': 'NCR',
  'Cordillera Administrative Region': 'CAR',
  'Negros Island Region': 'NIR',
  'MIMAROPA Region': 'MIMAROPA',
}
function secondReadingRegion(value) {
  const label = value?.replace(/^(?:[a-z]|\d+)\.\s+/i, '') || ''
  return annexRegions[label] ?? label
}


const stageActions = [
  { key: 'nep_house', label: 'NEP → House' },
  { key: 'house_senate', label: 'House → Senate' },
]
const typeOptions = [
  ['house', 'House project rows'], ['nep_only', 'NEP without House link'],
  ['senate_only', 'Senate A-4 row without House link'], ['second_reading_only', 'Unlinked second-reading row'], ['control', 'House control or FAP total'],
]
const comparisonTitles = [
  { key: 'nep', label: 'NEP title' },
  { key: 'house', label: 'House I-C title' },
  { key: 'senate', label: 'Senate Committee Report title' },
  { key: 'secondReading', label: 'Senate second-reading title' },
]
const titleStageActions = [...stageActions, houseSecondReadingFacet, {
  key: 'scr_second_reading', label: 'SCR → Senate second reading',
  options: ['Title or amount changed', 'Title changed',
    'Amount changed from SCR', 'Amount increased from SCR', 'Amount decreased from SCR',
    'Same title and amount from SCR',
    'Amount changed from House', 'Amount increased from House', 'Amount decreased from House',
    'Cut to zero from House', 'Same title and amount from House',
    'Restored NEP',
    'Funded second reading without an SCR link', 'Funded SCR without a second-reading link'],
}]
const flagFamily = {
  documents: 'Documents', nep: 'NEP comparison', cost: 'Amount and cost',
  history: 'Repeats and history', location: 'Location and map',
}

function title(row) {
  return row.house?.title || row.nep?.title || row.senate?.hb_title || row.senate?.senate_title || row.secondReading?.senate_title || row.secondReading?.hb_title
}

function senateAction(s) {
  if (!s) return null
  if (s.sv_php == null) return 'Cut to zero'
  if (s.sv_php > s.gab_php) return 'Increase'
  if (s.sv_php < s.gab_php) return 'Decrease'
  if (s.senate_title && s.hb_title && normTitle(s.senate_title) !== normTitle(s.hb_title)) return 'Revised description'
  return 'No amount change'
}

function normTitle(text) {
  return (text || '').replace(/\s+/g, ' ').trim()
}

function adapt(row, operations) {
  const second = row.secondReading
  const stageTitles = {
    nep: row.nep?.title,
    house: row.house?.title,
    senate: row.senate?.senate_title || row.senate?.hb_title,
    secondReading: second?.senate_title || second?.hb_title,
  }
  const stageAmounts = {
    nep: row.nep?.amount_php,
    house: row.house?.amount_php,
    senate: row.senate && (row.senate.sv_php ?? 0),
    secondReading: second?.sv_php ?? (second?.gab_php > 0 && second.net_php === -second.gab_php ? 0 : null),
  }
  const titleChanged = Boolean(stageTitles.senate && stageTitles.secondReading &&
    normTitle(stageTitles.senate).toLowerCase() !== normTitle(stageTitles.secondReading).toLowerCase())
  const delta = stageAmounts.senate != null && stageAmounts.secondReading != null
    ? stageAmounts.secondReading - stageAmounts.senate : null
  const senateChanges = [
    (titleChanged || (delta != null && delta !== 0)) && 'Title or amount changed',
    titleChanged && 'Title changed',
    delta != null && delta !== 0 && 'Amount changed from SCR',
    delta > 0 && 'Amount increased from SCR',
    delta < 0 && 'Amount decreased from SCR',
    delta === 0 && !titleChanged && 'Same title and amount from SCR',
    stageAmounts.house != null && stageAmounts.house > 0 && stageAmounts.secondReading != null && (() => {
      const houseDelta = stageAmounts.secondReading - stageAmounts.house
      const cutToZero = houseDelta === -stageAmounts.house
      return [
        houseDelta !== 0 && 'Amount changed from House',
        houseDelta > 0 && 'Amount increased from House',
        houseDelta < 0 && !cutToZero && 'Amount decreased from House',
        cutToZero && 'Cut to zero from House',
        houseDelta === 0 && !titleChanged && 'Same title and amount from House',
      ]
    })(),
    second?.restoredFromNep && 'Restored NEP',
    second && !second.basis && stageAmounts.secondReading > 0 && 'Funded second reading without an SCR link',
    !second && row.senate && stageAmounts.senate > 0 && 'Funded SCR without a second-reading link',
  ].flat().filter(Boolean)
  const region = row.house?.region_key || row.nep?.region_key
    || row.senate?.region_key || regionKeyOf(row.senate?.region) || secondReadingRegion(second?.region)
  const actions = {
    nep_house: row.nep && row.house
      ? (row.nep.amount_php === row.house.amount_php ? 'Same amount' : 'Amount changed')
      : row.house ? 'House without NEP link' : row.nep ? 'NEP without House link' : null,
    house_senate: senateAction(row.senate) ?? (row.house ? 'Unchanged from House (not in A-4)' : null),
  }
  const houseChangeKey = classifyHouseSecondReading(row, operations)
  const houseChange = houseSecondReadingCategories.find(({ key }) => key === houseChangeKey)
  const notes = {
    house_second_reading: houseChange ? [houseChange.label] : [],
    scr_second_reading: senateChanges,
    house_senate: [
      row.senate?.senate_title && row.senate.hb_title && normTitle(row.senate.senate_title) !== normTitle(row.senate.hb_title)
        ? 'Title revised' : null,
      row.senate?.is_fap ? 'Foreign-assisted' : null,
      row.house && !row.nep ? 'House insertion candidate' : null,
    ].filter(Boolean),
  }
  const review = row.review
  const type = row.house?.allocation_kind === 'control' ? 'control'
    : row.house ? 'house'
    : row.nep ? 'nep_only' : row.senate ? 'senate_only' : 'second_reading_only'
  return {
    id: row.id, raw: row, title: title(row), region, municipality: null, province: region,
    actions, stageNotes: notes, type, stageTitles, stageAmounts,
    stageTitleChanges: { secondReading: titleChanged },
    stageRefs: {
      nep: row.nep?.pdf_page != null ? `NEP · p. ${row.nep.pdf_page}` : null,
      house: row.house?.pdf_page != null ? `House Vol. I-C · p. ${row.house.pdf_page}` : null,
      senate: row.senate ? `Annex A-4 · p. ${row.senate.pdf_page}` : null,
      secondReading: second ? `Annex A-5 · p. ${second.pdf_page}` : null,
    },
    nep: row.nep && { amount_m: row.nep.amount_php / 1e6 },
    house_m: row.house ? row.house.amount_php / 1e6 : null,
    senate: row.senate && {
      sv_m: row.senate.sv_php == null ? 0 : row.senate.sv_php / 1e6,
      status: { 'Cut to zero': 'cut', 'Revised description': 'renamed',
        Increase: 'raised', Decrease: 'reduced' }[actions.house_senate] ?? 'restated',
    },
    reviewStatus: {
      flagged: !!review?.red_flags || (row.flags?.length ?? 0) > 0,
      pending: false,
      fixed: false,
      no_key_documents: review && review.key_documents_found === 0,
      all_key_documents: review && review.key_documents_found === 5,
      ...Object.fromEntries((row.flags ?? []).map(([code, family]) => [`${family}:${code}`, true])),
      ...review ? Object.fromEntries(KEY_DOCS
        .filter(([key]) => review[key] === false)
        .map(([key, label]) => [`missing:${key}`, true])) : [],
    },
    searchText: [
      row.id, region, row.house?.id, row.nep?.id, row.senate?.id,
      row.house?.title, row.nep?.title, row.house?.office, row.nep?.office, row.house?.program, row.nep?.program,
      row.house?.pap, row.nep?.pap, row.senate?.office, row.senate?.program,
      row.senate?.hb_title, row.senate?.senate_title,
      review?.hgab_id, review?.dpwh_proposal_code, review?.legislative_districts,
      row.comparison?.id, stageTitles.secondReading, second?.hb_title, second?.id, second?.office,
    ].filter(Boolean).join(' ').toLowerCase(),
  }
}

function AgencyAmount({ project }) {
  const review = project.raw.review
  if (review?.key_documents_found == null) return '—'
  return <span title="Key documents found (of 5)">{review.key_documents_found}/5</span>
}

function railAction(row, key) {
  if (key === 'nep') return row.nep ? 'Proposed' : null
  if (key === 'house') return row.actions.nep_house
  if (key === 'review') {
    if (!row.review) return null
    if (row.review.key_documents_found === 5) return 'All key documents'
    if (row.review.red_flags == null) return 'Not yet checked'
    if (row.review.red_flags === 0) return 'No red flags'
    return `${row.review.red_flags} red flags`
  }
  return row.actions.house_senate === 'No Senate record' ? 'Unchanged from House (not in A-4)' : (row.actions.house_senate ?? (row.house ? 'Unchanged from House (not in A-4)' : null))
}

function Rail({ project, onSelect, selected, onlyStage }) {
  const { raw, actions } = project
  const second = raw.secondReading
  const ids = stages.map(([key]) => key)
  if (second) ids.push('secondReading')
  return <BudgetStageRail ids={ids} agency="DPWH" onlyStage={onlyStage}
    stages={[
      ['NEP', raw.nep ? 'Proposed' : null],
      ['House I-C', actions.nep_house],
      ['HGAB review', railAction(raw, 'review'), raw.review?.red_flags != null ? [{ status: raw.review.red_flags ? 'PENDING REVIEW' : 'RESOLVED' }] : null],
      ['Senate', senateOutcome(project)],
      ...(second ? [['Second reading',
        project.stageNotes.scr_second_reading?.includes('Same title and amount from SCR') ? 'Same from SCR'
          : second.basis ? 'Annex A-5' : 'Unlinked',
        null, false, project.stageNotes.scr_second_reading]] : []),
    ]} onSelect={onSelect} selected={selected} />
}

function amountChange(before, after, note) {
  const delta = before != null && after != null ? after - before : null
  return {
    chips: [{ text: delta == null ? amount(after) : `${delta > 0 ? '+' : ''}${amount(delta)}`,
      cls: delta > 0 ? 'up' : delta < 0 ? 'down' : 'muted' }],
    note,
  }
}

// A-4 heading rows print the unit's full budget (GAB → SV including lines the
// annex does not list), so the trail shows the printed full totals plus the
// verified net change — never a recomputed delta over listed rows only.
function AnnexTrailWrap({ s, amount: fmt }) {
  if (!s?.rollup) return null
  const { office, region } = s.rollup
  if (!office && !region) return null
  const change = (sub) => sub.net_php
    ? `${sub.net_php > 0 ? '+' : ''}${fmt(sub.net_php)} net` : 'no net change'
  const fullBudget = (sub) => `House ${fmt(sub.gab_php)} → Senate ${fmt(sub.sv_php)}`
  const geoRow = (name, sub, note) => ({
    name,
    amounts: `${fullBudget(sub)} · ${change(sub)}`,
    note: `${note} · annex p.${sub.pdf_page}`,
  })
  return <AnnexTrail
    steps={office?.path?.slice(2, -1).filter(Boolean)}
    rows={[
      ...(region ? [geoRow(region.name, region, 'region full budget (verified)')] : []),
      ...(office ? [geoRow(office.name, office, 'office full budget (verified)')] : []),
    ]}
    note={!office && !region
      ? 'Heading subtotal not verified for this block — printed amounts withheld.' : undefined}
  />
}

function Evidence({ rec, initialStage, onClose, onJump }) {
  const row = rec.raw
  const [selected, setSelected] = useState(initialStage ??
    (row.nep ? 'nep' : row.house ? 'house' : row.senate ? 'senate' : 'secondReading'))

  return <ProjectDrawer rec={rec} selected={selected} onSelect={setSelected} onClose={onClose}
    Rail={Rail} typeLabel={typeLabels[rec.type]}>
    {row.allocationGroup && <div className="callout">
      <div className="kind">Reviewed allocation group</div>
      <p>HGAB {amount(row.allocationGroup.house)} → SGAB {amount(row.allocationGroup.senate)}.
        The summary counts these lines together. Individual source amounts appear below.</p>
      {row.allocationGroup.houseRows.map(line => <p key={line.id}>
        <PdfPageLink docKey="hb3-ic" page={line.pdf_page} title="House third reading">{line.id} · p. {line.pdf_page}</PdfPageLink>
        {' · '}{amount(line.amount_php)} · {line.title}
      </p>)}
      {row.allocationGroup.annexRows.map(line => <p key={line.id}>
        <a href={secondReadingPdf + '#page=' + line.pdf_page} target="_blank" rel="noreferrer">{line.id}</a>
        {' · '}{amount(line.gab_php)} → {amount(line.sv_php ?? 0)}
      </p>)}
    </div>}
    {row.house?.note && <div className="callout">
      <div className="kind">House control observation</div>
      <p>{row.house.note}</p>
    </div>}
    {row.secondReadingGroup && <div className="callout">
      <div className="kind">Shared House allocation group</div>
      <p>Two House rows share the same title and amount. Annex A-5 raises one line and removes the other.
        {' '}<a href={`${secondReadingPdf}#page=${row.secondReadingGroup[0].pdf_page}`}
          target="_blank" rel="noreferrer">View both Annex A-5 lines</a>
      </p>
    </div>}
    {row.senate?.bridge_note && <div className="callout">
      <div className="kind">Unresolved bridge</div>
      <p>{row.senate.bridge_note}</p>
    </div>}
    {selected === 'nep' && <section className="stage">
      <h4 style={{ color: 'var(--nep)' }}>NEP — FY2027 Volume 2B</h4>
      {row.nep ? <>
        <FieldDiff label="Project title" to={row.nep.title} />
        <DetailTable label="Source reference" pairs={[
          ['Source ID', row.nep.id], ['amount', amount(row.nep.amount_php)],
          ['PDF page', row.nep.pdf_page != null ? <PdfPageLink docKey="dpwh-nep" page={row.nep.pdf_page} title="NEP FY 2027 Volume 2B">p. {row.nep.pdf_page} · Preview PDF</PdfPageLink> : null],
          ['region (normalized)', row.nep.region_key],
          ['printed region', row.nep.region_key !== row.nep.region ? row.nep.region : null],
          ['office', row.nep.office], ['PAP', row.nep.pap], ['program', row.nep.program],
          ['zone', row.nep.zone === 'fap' ? 'foreign-assisted' : null],
        ]} />
        {row.house && <DeltaBar label="NEP → House"
          {...amountChange(row.nep.amount_php, row.house.amount_php, actionsLabel(row))} />}
      </> : <div className="empty">
        {row.house ? 'No linked NEP row — the comparison classifies this as a House-only candidate.' : 'No NEP record.'}
      </div>}
    </section>}
    {selected === 'house' && <section className="stage">
      <h4 style={{ color: 'var(--house)' }}>House — HB 10858 Vol I-C, third reading</h4>
      {row.house ? <>
        <FieldDiff label="Project title"
          from={row.nep && normTitle(row.nep.title) !== normTitle(row.house.title) ? row.nep.title : null}
          to={row.house.title} />
        <DetailTable label="Source reference" pairs={[
          ['Source ID', row.house.id], ['amount', amount(row.house.amount_php)],
          ['PDF page', row.house.pdf_page != null ? <PdfPageLink docKey="hb3-ic" page={row.house.pdf_page} title="HB 10858 Vol I-C (3rd reading)">p. {row.house.pdf_page} · Preview PDF</PdfPageLink> : null],
          ['region (normalized)', row.house.region_key],
          ['printed region', row.house.region_key !== row.house.region ? row.house.region : null],
          ['office', row.house.office],
          ['PAP', row.house.pap], ['program', row.house.program],
          ['expense class', row.house.expense_class],
          ['record kind', row.house.node_kind === 'control' ? 'control / FAP total' : null],
        ]} />
        {row.comparison && <details className="source-evidence">
          <summary>Reading comparison evidence</summary>
          <DetailTable label="Comparison" pairs={[
            ['comparison ID', row.comparison.id],
            ['match status', humanize(row.comparison.match_status)],
            ['reading status', humanize(row.comparison.reading_status)],
            ['Transparency PHP', amount(row.comparison.transparency_php)],
            ['NEP PDF page', row.comparison.nep_pdf_page],
            ['House PDF page', row.comparison.house_pdf_page],
          ]} />
        </details>}
      </> : <div className="empty">
        {row.allocationGroup ? 'See both House records in the reviewed group above.' : row.nep ? 'No House row — the reading comparison left this NEP record unmatched.' : 'No House record on this chain.'}
      </div>}
    </section>}
    {selected === 'review' && <section className="stage">
      <h4 style={{ color: 'var(--da)' }}>HGAB review set — documents and red flags</h4>
      {row.review ? <>
        <p><b>{row.review.hgab_id}</b> · {row.review.key_documents_found == null ? 'Key documents not yet checked' : `${row.review.key_documents_found}/5 key documents`} · {row.review.red_flags == null ? 'Red flags not yet checked' : `${row.review.red_flags} red flags`}</p>
        <div className="flagrow">
          {KEY_DOCS.map(([key, label]) => (
            <span key={key} className={row.review[key] == null ? '' : row.review[key] ? 'review-fixed' : 'review-open'}
                  title={label}>{row.review[key] == null ? '?' : row.review[key] ? '✓' : '⚑'} {label.split(' ').slice(-1)[0]}</span>
          ))}
        </div>
        <Meta pairs={[
          ['Senate files', row.review.senate_files],
          ['redacted', row.review.senate_files_redacted],
          ['DPWH Transparency files', row.review.dpwh_transparency_files],
          ['proposal code', row.review.dpwh_proposal_code],
          ['legislative districts', row.review.legislative_districts],
          ['office scope', humanize(row.review.office_scope)],
        ]} />
        {(row.review.project_page || row.review.reviewer_page) && <p>
          {row.review.project_page && <a href={row.review.project_page} target="_blank" rel="noreferrer">Project page ↗</a>}
          {' '}{row.review.reviewer_page && <a href={row.review.reviewer_page} target="_blank" rel="noreferrer">Reviewer page ↗</a>}
        </p>}
      </> : <div className="empty">
        No bridged review row for this chain. The bridge joins on page, amount, and title;
        {row.house ? ' this leaf did not match uniquely.' : ' review rows join House leaves only.'}
      </div>}
      {(row.flags ?? []).slice(0, 30).map(([code, family, value], i) => (
        <div className="repbox evidence" key={code + i}>
          <div className="lab">{flagFamily[family] ?? family} · {humanize(code)}</div>
          {value != null && <Meta pairs={[['flag amount', amount(value)]]} />}
        </div>
      ))}
      {(row.flags?.length ?? 0) > 30 && <p className="sflow">
        +{row.flags.length - 30} more flags on the project reviewer page
      </p>}
    </section>}
    {selected === 'secondReading' && row.secondReading && <section className="stage">
      <h4>Senate second reading — Annex A-5</h4>
      <DetailTable label="Annex A-5 source" pairs={[
        ['House title printed in A-5', row.secondReading.hb_title],
        ['Senate title', rec.stageTitles.secondReading],
        ['House amount printed in A-5', amount(row.secondReading.gab_php)],
        ['SCR amount', amount(rec.stageAmounts.senate)],
        ['Second-reading amount', amount(rec.stageAmounts.secondReading)],
        ['Office', row.secondReading.office],
        ['Cited House page', row.secondReading.hb_page_cited],
        ['Match evidence', row.secondReading.basis || 'Unlinked'],
      ]} />
      <a href={`${secondReadingPdf}#page=${row.secondReading.pdf_page}`} target="_blank" rel="noreferrer">
        Open Annex A-5, page {row.secondReading.pdf_page}
      </a>
    </section>}
    {selected === 'senate' && <section className="stage">
      <h4 style={{ color: 'var(--senate)' }}>Senate — Committee Report Annex A-4</h4>
      {row.senate ? <>
        <p>{senateAction(row.senate)} · match: {humanize(row.senate.match)}</p>
        <FieldDiff label="Project title (House text → Senate text)" mono
          from={row.senate.hb_title} to={row.senate.senate_title || row.senate.hb_title} />
        <AnnexTrailWrap s={row.senate} amount={amount} />
        <DeltaBar label="House → Senate"
          {...amountChange(row.senate.gab_php, row.senate.sv_php, senateAction(row.senate))} />
        <DetailTable label="Annex A-4 source" pairs={[
          ['Source ID', row.senate.id],
          ['PDF page', row.senate.pdf_page != null && <PdfPageLink docKey="senate-a4" page={row.senate.pdf_page} title="Senate Annex A-4">p. {row.senate.pdf_page} · Preview PDF</PdfPageLink>],
          ['cited HB page', row.senate.hb_page_cited], ['office', row.senate.office],
          ['region (normalized)', row.senate.region_key],
          ['printed region', row.senate.region_key !== row.senate.region
            ? row.senate.region : null],
          ['program', row.senate.program],
          ['GAB amount', amount(row.senate.gab_php)],
          ['Senate amount', amount(row.senate.sv_php)],
          ['net change', amount(row.senate.net_php)],
          ['foreign-assisted', row.senate.is_fap ? 'yes' : null],
        ]} />
      </> : <div className="empty">
        Not listed in Annex A-4. The annex is change-only; absence means the Senate
        committee left the House amount as-is.
      </div>}
    </section>}
  </ProjectDrawer>
}

const typeLabels = Object.fromEntries(typeOptions)

function actionsLabel(row) {
  return row.nep && row.house
    ? (row.nep.amount_php === row.house.amount_php ? 'Same amount' : 'Amount changed') : null
}

function aggregate(projects) {
  const regions = new Map()
  for (const p of projects) {
    for (const [key, value] of [
      ['nep_m', p.nep?.amount_m], ['house_m', p.house_m], ['senate_m', p.senate?.sv_m],
      ['second_reading_m', p.stageAmounts.secondReading == null ? null : p.stageAmounts.secondReading / 1e6],
    ]) {
      if (value == null) continue
      const group = p.region || 'UNSPECIFIED'
      if (!regions.has(group)) regions.set(group, { key: group, label: group })
      const region = regions.get(group)
      region[key] = (region[key] ?? 0) + value
    }
  }
  return {
    regions: [...regions.values()].sort((a, b) => a.key.localeCompare(b.key)),
    localities: [],
  }
}

export default function DpwhProvenance({ mode = 'provenance' }) {
  const compare = mode === 'titles'
  const summary = mode === 'summary'
  const foreignAssisted = mode === 'foreign-assisted'
  const senateInsertions = mode === 'senate-insertions'
  const needsAnnex = compare || summary || foreignAssisted || senateInsertions
  const [bundle, setBundle] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const load = async (path) => {
      const response = await fetch(new URL(path, window.location.href))
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`)
      return response.json()
    }
    Promise.all([load('data/dpwh.json'), needsAnnex ? load('data/dpwh-senate-second-reading.json') : null])
      .then(([ledger, annex]) => setBundle({ ...ledger, annex })).catch((err) => setError(err.message))
  }, [needsAnnex])

  const annexOperations = useMemo(() => bundle?.annex ? dpwhOperations(bundle.annex) : null, [bundle])
  const reference = bundle?.annex?.metadata.source_pdf_sha256 === betterGovReference.annexSha256
    ? betterGovReference : null
  const chains = useMemo(() => {
    if (!bundle) return []
    return bundle.annex
      ? attachDpwhSecondReading(bundle.chains, bundle.annex.projects, reference?.restorations, reference)
      : bundle.chains
  }, [bundle, reference])
  const projects = useMemo(
    () => (summary || foreignAssisted || senateInsertions) ? [] : chains.map(chain => adapt(chain, annexOperations)),
    [chains, annexOperations, summary, foreignAssisted, senateInsertions],
  )
  const geography = useMemo(() => aggregate(projects), [projects])
  const config = useMemo(() => {
    const counts = new Map()
    for (const p of projects) {
      for (const flag of p.raw.flags ?? []) {
        const [code, family] = flag
        counts.set(`${family}:${code}`, (counts.get(`${family}:${code}`) ?? 0) + 1)
      }
    }
    const families = [...new Set([...counts.keys()].map((k) => k.split(':')[0]))]
    const flagOptions = [
      ['', 'Any finding'],
      ['no_key_documents', 'No key documents found', 'Key documents'],
      ['all_key_documents', 'All five key documents', 'Key documents'],
      ...families.flatMap((family) =>
        [...counts.entries()].filter(([k]) => k.startsWith(`${family}:`))
          .sort((a, b) => b[1] - a[1]).slice(0, 8)
          .map(([k, n]) => [k, `${humanize(k.split(':').slice(1).join(':'))} (${n})`,
                            flagFamily[family] ?? humanize(family)])),
    ]
    return {
      stages: compare ? titleStageActions : stageActions,
      typeOptions: compare ? typeOptions : typeOptions.filter(([type]) => type !== 'second_reading_only'),
      typeLabels,
      ...(compare && {
        explorerOnly: true, explorerEager: true, infiniteScroll: true,
        titleSorting: true, defaultTitleSort: 'project:asc',
        compareTitles: comparisonTitles, explorerHeading: 'Title comparison',
      }),
      grouping: null,
      comparisonOptions: [],
      agencyHeading: 'Key docs',
      AgencyAmount, Rail, flagOptions, fixOptions: [],
      Evidence: (props) => <Evidence {...props} />,
    }
  }, [projects, compare])

  if (error) return <><SiteNav current="dpwh" /><p role="alert">Unable to load the DPWH export ({error}).</p></>
  if (!bundle) return <><SiteNav current="dpwh" /><div className="loading" role="status">Loading DPWH records…</div></>

  if (foreignAssisted) return <DpwhForeignAssisted chains={chains}
    operations={annexOperations} sourcePdf={secondReadingPdf} />

  if (senateInsertions) return <DpwhSenateInsertions chains={chains}
    operations={annexOperations} sourcePdf={secondReadingPdf} />

  if (summary) return <HouseSecondReadingSummary annex={bundle.annex} chains={chains} operations={annexOperations}
    reference={reference} sourcePdf={secondReadingPdf} controls={bundle.budget_controls} />

  if (compare) return <ProvenancePage data={{ projects, ...geography, manifest: {} }} config={config}
    header={<PageHeader program="dpwh" section="titles"
      title="DPWH Title Comparison — FY2027 stages"
      sub="NEP Vol. II-B · House Vol. I-C · Senate Committee Report · Senate second reading" />}
    footer="Sources include SCR Annex A-4 and second-reading Annex A-5.">
    <p>Annex A-5 uses the House bill as its baseline. A blank Senate cell means there is no linked annex row.
      {' '}<a href={secondReadingPdf} target="_blank" rel="noreferrer">Open Annex A-5 PDF</a>
    </p>
  </ProvenancePage>

  const t = bundle.totals
  const totals = {
    nep_m: t.nep.amount_php / 1e6,
    house_m: t.house.amount_php / 1e6,
    senate_m: t.senate.amount_php / 1e6,
    counts: t.counts,
    actions: t.actions,
  }
  const review = bundle.review_totals
  const operations = bundle.budget_controls?.operations
  const uncoveredProjects = t.counts.house_projects_without_senate
    ?? projects.filter((project) => project.type === 'house' && !project.senate).length
  const uncoveredControls = t.counts.house_controls_without_senate
    ?? projects.filter((project) => project.type === 'control' && !project.senate).length
  const delta = t.senate.amount_php - t.senate.gab_php
  return <ProvenancePage current="dpwh" budgetFlow={bundle.budget_controls && (
      <Suspense fallback={<div className="panel">Loading stage flow…</div>}>
        <DpwhStageFlow controls={bundle.budget_controls} projects={projects} totals={totals} />
      </Suspense>
    )} senateScope="Annex A-4 listed rows" data={{ projects, ...geography, manifest: { totals } }} config={config}
    header={<PageHeader program="dpwh" section="provenance"
        title="DPWH Provenance Explorer — FY2027 budget chain"
        sub="NEP Vol 2B · House HB 10858 I-C 3rd reading · HGAB review set · Senate Annex A-4"
        badges={[
          `${t.nep.rows.toLocaleString()} NEP · ${t.house.rows.toLocaleString()} House · ${t.senate.rows.toLocaleString()} A-4 rows`,
          `${review.hgab_rows.toLocaleString()} review rows · ${review.flag_entries.toLocaleString()} red flags`,
        ]} />}
    footer={`DPWH export · ${bundle.inputs['analysis/data/dpwh_comparison_all_2027.csv'].slice(0, 8)} inputs · ${projects.length.toLocaleString()} chain records`}>
    {bundle.budget_controls && <DpwhBudgetControls controls={bundle.budget_controls}
      listed={t.senate.amount_php} />}
    <div className="kpirow">
      <Kpi lab="NEP operations" val={{ v: billions(operations?.nep_php ?? t.nep.amount_php), color: 'var(--nep)' }}
        note={`${t.nep.rows.toLocaleString()} source records in NEP Vol. II-B`} />
      <Kpi lab="House operations" val={{ v: billions(operations?.house_php), color: 'var(--house)' }}
        note={`${t.house.rows.toLocaleString()} project records · ${t.controls.rows.toLocaleString()} control records in the explorer`} />
      <Kpi lab="Senate committee operations" val={{ v: billions(operations?.senate_php), color: 'var(--senate)' }}
        note={`${t.senate.rows.toLocaleString()} A-4 rows totaling ${billions(t.senate.amount_php)}`} />
      <Kpi lab="Annex A-4 net change" val={{ v: `${delta < 0 ? '−' : delta > 0 ? '+' : ''}${billions(Math.abs(delta))}`,
        color: delta < 0 ? 'var(--cut)' : delta > 0 ? 'var(--raised)' : 'var(--text)' }}
        note={<>
          {`${t.counts.cuts.toLocaleString()} cuts to zero · ${t.counts.senate_insertion} A-4 rows without a House link`}
          <br />
          {`No Senate row in A-4 for ${uncoveredProjects.toLocaleString()} House projects and ${uncoveredControls.toLocaleString()} House controls`}
        </>} />
      <Kpi lab="HGAB review bridge" val={`${review.bridged.toLocaleString()}/${review.hgab_rows.toLocaleString()}`}
        note={`${review.ambiguous} ambiguous · ${review.missing} unbridged chains`} />
      <Kpi lab="Red flags carried" val={review.chains_with_flags.toLocaleString()}
        note={`${review.flag_entries.toLocaleString()} entries from the retained review set`} />
    </div>
  </ProvenancePage>
}

export function DpwhChainDrawer({ chain, initialStage, onClose }) {
  return <Evidence rec={adapt(chain)} initialStage={initialStage} onClose={onClose} />
}
