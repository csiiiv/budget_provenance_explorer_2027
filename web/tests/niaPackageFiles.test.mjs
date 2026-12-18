import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import {
  enrichPackagesWithFiles, isPhotoAttachmentName, listPackageFiles,
  NIA_POW_DOC_PREFIX, summarizeFileKinds,
} from '../src/niaPackageFiles.mjs'
import { bucket, selectDrop } from '../src/niaCoverageModel.mjs'

const reviewRoot = fileURLToPath(new URL(
  '../../NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES/', import.meta.url))
const raw = JSON.parse(readFileSync(new URL(
  '../../analysis-nia/data/program_of_works/pow_review_availability.json', import.meta.url), 'utf8'))

test('inventory sample lists are used when the local mirror is absent', () => {
  const pkg = raw.packages.find(p => (p.pdfs || []).length)
  assert.ok(pkg)
  const files = listPackageFiles(null, pkg)
  assert.equal(files.length, (pkg.pdfs?.length || 0) + (pkg.images?.length || 0))
  assert.ok(files.every(f => f.doc_key.startsWith(NIA_POW_DOC_PREFIX)))
})

test('project_dir packages enumerate the full local file set', { skip: !existsSync(reviewRoot) }, () => {
  const pkg = raw.packages.find(p => p.path.endsWith('/EMILIA SPIP'))
  assert.ok(pkg)
  const files = listPackageFiles(reviewRoot, pkg)
  assert.equal(files.length, pkg.doc_count)
  assert.equal(files.length, 6)
  assert.ok(files.every(f => f.doc_key.startsWith(NIA_POW_DOC_PREFIX)))
  assert.ok(files.every(f => f.path.includes('/EMILIA SPIP/')))
  assert.ok(files.some(f => f.kind === 'pow_pdf' && f.previewable))
  assert.ok(files.some(f => f.kind === 'image' && f.previewable))
})

test('coverage bundle joins local files onto attributed packages', { skip: !existsSync(reviewRoot) }, () => {
  const enriched = {
    ...raw,
    packages: enrichPackagesWithFiles(raw.packages, reviewRoot, NIA_POW_DOC_PREFIX),
  }
  const drop = selectDrop(enriched)
  const covered = drop.coverage.filter(row => row.supported && row.files.length)
  assert.ok(covered.length > 400)
  const big = covered.find(row => row.files.length > 8)
  assert.ok(big, 'expected at least one project with more than 8 local files')
  assert.ok(big.packages.every(pkg => Array.isArray(pkg.files)))
})

test('filenames containing the word photo count as geotagged photo attachments', () => {
  assert.equal(isPhotoAttachmentName('SERVICEROADSNIS-LASANG RIS-1.95 (photo).pdf'), true)
  assert.equal(isPhotoAttachmentName('with Photographs - 3.pdf'), true)
  assert.equal(isPhotoAttachmentName('EPIPSOLAR-San Jose CIS-10M (photo).pdf'), true)
  assert.equal(isPhotoAttachmentName('REPAIRCIS-UPPER TUGANAYCIS-2M.pdf'), false)
  const counts = summarizeFileKinds([
    { kind: 'pow_pdf', name: 'POW.pdf' },
    { kind: 'picture_pdf', name: 'site (photo).pdf' },
  ])
  assert.equal(counts.has_pow, true)
  assert.equal(counts.has_photos, true)
  assert.equal(counts.photo_count, 1)
})

test('local photo-named files upgrade POW-only inventory rows to both', {
  skip: !existsSync(reviewRoot),
}, () => {
  const enriched = {
    ...raw,
    packages: enrichPackagesWithFiles(raw.packages, reviewRoot, NIA_POW_DOC_PREFIX),
  }
  const drop = selectDrop(enriched)
  const upgraded = drop.coverage.filter(row =>
    row.has_photos
    && row.has_pow
    && (row.files || []).some(file => isPhotoAttachmentName(file.name)))
  assert.ok(upgraded.length >= 30)
  assert.equal(drop.coverage.filter(row => bucket(row) === 'both').length, 413)
  assert.equal(drop.coverage.filter(row => bucket(row) === 'pow').length, 267)
  assert.ok(!drop.coverage.some(row =>
    bucket(row) === 'pow'
    && (row.files || []).some(file => isPhotoAttachmentName(file.name))))
})
