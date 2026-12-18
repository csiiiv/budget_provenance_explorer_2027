import test from 'node:test'
import assert from 'node:assert/strict'
import { fileData } from '../niaFileData.mjs'
import { fileIndex, fileMatchIndex, projectUrl, searchFiles } from '../src/niaFiles.mjs'

const index = fileIndex([{ name: 'POW', folders: [{ path: 'Empty', drive_id: 'empty' }], files: [
  { path: 'Region 1/Colo/colo_canal.jpg', drive_id: 'photo' },
  { path: 'Region 10/Colocol INIS/POW-55M.pdf', drive_id: 'report',
    match: { senateId: 'sen:r55', title: 'Colocol INIS: Repair', amount: 55_000_000 } },
  { path: 'Region 1/Nueva Vizcaya/NVBIS_5.5M.pdf' },
] }])

test('folder counts include descendants and preserve empty Drive folders', () => {
  assert.equal(index.folders.get('').count, 3)
  assert.equal(index.folders.get('POW/Region 1').count, 2)
  assert.equal(index.folders.get('POW/Empty').driveId, 'empty')
  assert.equal(searchFiles(index.files, 'POW/Region 1', '', 'PDF').length, 1)
})

test('path search combines terms without merging folder boundaries or decimal amounts', () => {
  const find = (q, type) => searchFiles(index.files, '', q, type).map(f => f.name)
  assert.deepEqual(find('Colocol'), ['POW-55M.pdf'])
  assert.deepEqual(find('55M'), ['POW-55M.pdf'])
  assert.deepEqual(find('nvbis vizcáya 5.5M', 'Local only'), ['NVBIS_5.5M.pdf'])
  assert.deepEqual(find('', 'Image'), ['colo_canal.jpg'])
})

test('matched files carry project attribution and are filterable', () => {
  const matched = searchFiles(index.files, '', '', 'Matched')
  const unmatched = searchFiles(index.files, '', '', 'Unmatched')
  assert.equal(matched.length, 1)
  assert.equal(matched[0].match.senateId, 'sen:r55')
  assert.equal(unmatched.length, 2)
  assert.equal(projectUrl('sen:r55'), './nia-documents.html?q=sen%3Ar55')
  assert.ok(searchFiles(index.files, '', 'sen:r55', '').some(f => f.name === 'POW-55M.pdf'))
})

test('fileMatchIndex maps strong package files only', () => {
  const byPath = fileMatchIndex([
    {
      name: 'JALAUR 5M', match_strength: 'strong', path: 'REGION 6',
      pdfs: ['REGION 6/POW CY2027-JALAUR RIS 5M.pdf'],
      images: [],
      best_match: { senate_id: 'sen:r116', title: 'Jalaur RIS: Service Road', amount: 5_000_000, score: 0.87 },
    },
    {
      name: 'weak only', match_strength: 'weak', path: 'REGION 6',
      pdfs: ['REGION 6/other.pdf'], images: [],
      best_match: { senate_id: 'sen:r999', title: 'Other', amount: 1, score: 0.3 },
    },
  ])
  assert.equal(byPath.get('REGION 6/POW CY2027-JALAUR RIS 5M.pdf').senateId, 'sen:r116')
  assert.equal(byPath.has('REGION 6/other.pdf'), false)
})

test('static inventory includes both Drive collections without local paths', () => {
  const drops = fileData()
  const { files, folders } = fileIndex(drops)
  assert.equal(drops.length, 2)
  assert.equal(files.length, drops.reduce((sum, drop) => sum + drop.files.length, 0))
  assert.ok(files.every(f => f.url.startsWith('https://drive.google.com/file/d/')))
  assert.equal(folders.get('POW for review/REGION 2 [FOR REVIEW]/nueva vizcaya imo/SERVICE ROAD NIS').driveId,
    '1DpaiQvxiGhlwOZh2d82FCK9QLTebifUJ')
  assert.ok(files.some(f => f.match?.senateId), 'at least one POW file should be matched')
  const sample = files.find(f => f.match)
  assert.ok(sample.match.title)
  assert.ok(sample.match.senateId.startsWith('sen:'))
})
