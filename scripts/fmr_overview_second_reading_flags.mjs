#!/usr/bin/env node
/**
 * Emit FMR Overview flag totals for the funded Senate second-reading Annex A-1
 * population. Reuses fmrFlagsModel attribution + attachSecondReading so Overview
 * stays aligned with FMR-second-reading-validation.html / fmr-docs coverage.
 *
 * Also joins the post-Senate 2R workbook support probe so the Overview modal
 * Detail column can distinguish wrong workbook links (with a correct drop twin),
 * missing links, implied title matches, and ordinary drop joins.
 *
 * Usage (repository root):
 *   node scripts/fmr_overview_second_reading_flags.mjs
 */
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { attachSecondReading } from '../web/src/fmrSecondReading.mjs'
import { assessSecondReading } from '../web/src/fmrFlagsModel.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const supportDir = join(root, 'DA_FMR_DATA/Validation_report_post_senate_2R')

const VERDICT_LABELS = {
  in_drop: 'Workbook link matches retained drop',
  new_file_name_match: 'New workbook file; filename matches title',
  new_file_name_variant: 'New workbook file; filename is a close variant of the title',
  folder_contains_match: 'Workbook folder link contains a matching report',
  fallback_title_match: 'No workbook link; implied match by title (correct report in drop)',
  wrong_link_drop_twin: 'Wrong workbook link; correct report already matched in drop',
  new_file_name_mismatch: 'Workbook link filename does not match the project',
  no_supporting_file: 'No workbook link and no title match in the drop',
}

const ISSUE_LABELS = {
  A_no_evidence: 'No validation-report URL',
  B_wrong_link_right_report_in_drop: 'Wrong workbook link; correct report already matched in drop',
  C_weak_or_wrong_link_no_drop_twin: 'Weak or wrong workbook filename; no alternate drop twin',
}

const REASON_LABELS = {
  strong: 'Attributed validation report (strong)',
  weak: 'Attributed validation report (weak)',
  review: 'Report candidate awaits attribution',
  unmatched: 'No report candidate above the score floor',
  no_chain: 'Annex row could not join to an FMR chain',
  ambiguous_chain: 'Multiple FMR chains claim this annex row',
  workbook_support: 'Workbook support file verified (not yet attributed in fmr-docs)',
  no_supporting_file: 'No validation-report URL and no title match in the drop',
}

/** Post-2R probe verdicts that mean a supporting file is available. */
const WORKBOOK_SUPPORTED = new Set([
  'in_drop',
  'new_file_name_match',
  'new_file_name_variant',
  'folder_contains_match',
  'fallback_title_match',
  'wrong_link_drop_twin',
])

const titleKey = (title) => (title || '').toLowerCase().replace(/\s+/g, ' ').trim()

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function moveBucket(buckets, from, to, amount) {
  buckets[from].count -= 1
  buckets[from].amount -= amount
  buckets[to].count += 1
  buckets[to].amount += amount
}

/**
 * Apply post-2R workbook support probe after fmr-docs classification:
 * - red/unmatched with a verified support file → yellow
 * - unresolved join failures with no support file → red (missing link)
 * - unresolved join failures with a verified support file → yellow
 *
 * Join failure alone is not a document-completeness finding; the probe decides
 * whether the funded annex row still has a supporting report.
 */
function applyWorkbookSupportOverrides(records, buckets) {
  const nextBuckets = Object.fromEntries(
    Object.entries(buckets).map(([key, value]) => [key, { ...value }]),
  )
  const nextRecords = records.map((row) => {
    const verdict = row.support?.verdict
    const joinFailure = row.flag === 'unresolved'
      && (row.reason === 'no_chain' || row.reason === 'ambiguous_chain')

    if (row.flag === 'red' && row.reason === 'unmatched' && WORKBOOK_SUPPORTED.has(verdict)) {
      moveBucket(nextBuckets, 'red', 'yellow', row.amount)
      return {
        ...row,
        flag: 'yellow',
        reason: 'workbook_support',
        reasonLabel: REASON_LABELS.workbook_support,
        reportPath: row.reportPath || row.support?.mirrorPath || row.support?.verdictDetail || null,
      }
    }

    if (joinFailure && verdict === 'no_supporting_file') {
      moveBucket(nextBuckets, 'unresolved', 'red', row.amount)
      return {
        ...row,
        flag: 'red',
        reason: 'no_supporting_file',
        reasonLabel: REASON_LABELS.no_supporting_file,
      }
    }

    if (joinFailure && WORKBOOK_SUPPORTED.has(verdict)) {
      moveBucket(nextBuckets, 'unresolved', 'yellow', row.amount)
      return {
        ...row,
        flag: 'yellow',
        reason: 'workbook_support',
        reasonLabel: REASON_LABELS.workbook_support,
        reportPath: row.reportPath || row.support?.mirrorPath || row.support?.verdictDetail || null,
      }
    }

    return row
  })
  return { records: nextRecords, buckets: nextBuckets }
}

function supportIndex() {
  const coveragePath = join(supportDir, 'funded_support_coverage.json')
  const matchesPath = join(supportDir, 'funded_val_report_matches.json')
  const issuesPath = join(supportDir, 'funded_support_issues.json')
  if (![coveragePath, matchesPath, issuesPath].every(existsSync)) return null

  const coverage = loadJson(coveragePath)
  const matches = loadJson(matchesPath)
  const issues = loadJson(issuesPath)
  const supportByRow = new Map(coverage.entries.map(entry => [entry.row, entry]))
  const issueByRow = new Map(issues.issues.map(entry => [entry.row, entry]))

  const byChain = new Map()
  const byTitleAmount = new Map()
  for (const rec of matches.records) {
    const support = supportByRow.get(rec.row)
    const issue = issueByRow.get(rec.row)
    const pack = {
      excelRow: rec.row,
      code: rec.code || null,
      tag: rec.tag || null,
      evidenceSource: rec.evidence_source || null,
      dropStatus: rec.drop_status || null,
      workbookUrl: support?.url || rec.url || null,
      verdict: support?.verdict || null,
      verdictLabel: VERDICT_LABELS[support?.verdict] || support?.verdict || null,
      verdictDetail: support?.detail || null,
      mirrorPath: rec.mirror_path || null,
      fmrReportId: rec.fmr_report_id || rec.coverage?.best_report_id || null,
      chainMatch: rec.coverage?.match || null,
      chainSupported: rec.coverage?.supported ?? null,
      issue: issue
        ? {
            label: ISSUE_LABELS[issue.bucket] || issue.issue,
            description: issue.description,
            bucket: issue.bucket,
            rightReportPath: issue.right_report_path || null,
            workbookUrl: issue.workbook_url || null,
          }
        : null,
    }
    if (rec.coverage?.chain_id) byChain.set(rec.coverage.chain_id, pack)
    byTitleAmount.set(`${titleKey(rec.title)}|${rec.amount_m}`, pack)
  }
  return { byChain, byTitleAmount }
}

function enrichRecords(records, support) {
  if (!support) return records
  return records.map((row) => {
    const pack = (row.projectId && support.byChain.get(row.projectId))
      || support.byTitleAmount.get(`${titleKey(row.title)}|${row.amount / 1e6}`)
      || null
    return {
      ...row,
      reasonLabel: REASON_LABELS[row.reason] || row.reason,
      support: pack,
    }
  })
}

const index = loadJson(join(root, 'web/public/data/fmr-docs.json'))
const projects = loadJson(join(root, 'web/public/data/fmr/projects.json'))
const annex = loadJson(join(root, 'web/public/data/fmr/senate-second-reading.json'))

const summary = assessSecondReading(index, projects, annex, { attachSecondReading })
const enriched = enrichRecords(summary.records, supportIndex())
const { records, buckets } = applyWorkbookSupportOverrides(enriched, summary.buckets)

const yellowFromWorkbook = records.filter(row => row.reason === 'workbook_support').length
const redNoLink = records.filter(row => row.reason === 'no_supporting_file').length
const unresolvedJoin = records.filter(row => row.flag === 'unresolved'
  && (row.reason === 'no_chain' || row.reason === 'ambiguous_chain')).length
const reviewQueue = records.filter(row => row.flag === 'unresolved' && row.reason === 'review').length

const payload = {
  schema_version: 1,
  population: 'fmr_senate_second_reading',
  source: 'web/public/data/fmr/senate-second-reading.json',
  inventory: 'web/public/data/fmr-docs.json',
  support: 'DA_FMR_DATA/Validation_report_post_senate_2R/funded_support_coverage.json',
  funded: summary.funded,
  amount: summary.amount,
  assigned: summary.funded - buckets.unresolved.count,
  unassigned: buckets.unresolved.count,
  join_failures: summary.joinFailures,
  flags: buckets,
  coverage: {
    funded: summary.funded,
    assigned: summary.funded - buckets.unresolved.count,
    supported: buckets.yellow.count,
    strong: summary.grades.strong,
    weak: summary.grades.weak,
    workbook_support: yellowFromWorkbook,
    review: reviewQueue,
    unmatched: buckets.red.count,
    unmatched_amount: buckets.red.amount,
    no_supporting_file: redNoLink,
    join_failures: unresolvedJoin,
    join_failure_amount: records
      .filter(row => row.flag === 'unresolved'
        && (row.reason === 'no_chain' || row.reason === 'ambiguous_chain'))
      .reduce((sum, row) => sum + row.amount, 0),
  },
  records,
}

process.stdout.write(JSON.stringify(payload) + '\n')
