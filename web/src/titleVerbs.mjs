// Work-type modifiers describe *how* road work is labeled, not *where*.
// Both sides of a title comparison strip them, so Construction↔Concreting
// (and the rarer Improvement / Rehab / Upgrade / Paving / Widening / Repair
// swaps) with the same locality tokens compare as a "verb change", not a
// substantive "changed". Mirrors WORK_TYPE_MODIFIERS in
// data_formalization/scripts/export_fmr_docs.py.

export const WORK_TYPE_VERBS = [
  'construction', 'constructing', 'construct', 'con',
  'concreting', 'concrete', 'conc',
  'rehabilitation', 'rehabilitating', 'rehab',
  'improvement', 'improving', 'improve',
  'upgrading', 'upgrade',
  'reconstruction', 'reconstructing', 'reconstruct',
  'paving', 'pave', 'widening', 'widen', 'repair', 'repairing',
]

const WORK_TYPE_VERB_SET = new Set(WORK_TYPE_VERBS)

// Generic FMR boilerplate that carries no location signal.
const TITLE_FILLER = new Set(['the', 'of', 'and', 'to', 'brgy', 'brgys', 'brgy',
  'sitio', 'purok', 'prk', 'fmr', 'road', 'farm', 'market', 'phase', 'project',
  'street', 'st', 'sto', 'city', 'province', 'municipality', 'barangay', 'new'])

// Title reduced to locality-bearing tokens (verbs and filler removed).
export function titleCoreTokens(s) {
  const words = (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
  return words.filter((w) => w && !TITLE_FILLER.has(w) && !WORK_TYPE_VERB_SET.has(w))
}

// True when two titles differ only by their work-type verb: identical
// locality token sequences (same length, same order).
export function verbOnlyTitleChange(a, b) {
  if (a == null || b == null) return false
  const ta = titleCoreTokens(a), tb = titleCoreTokens(b)
  if (!ta.length || !tb.length || ta.length !== tb.length) return false
  return ta.every((w, i) => w === tb[i])
}

// First work-type verb appearing in the title (leading verb in practice).
export function workTypeOf(s) {
  const words = (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/)
  const verb = words.find((w) => WORK_TYPE_VERB_SET.has(w))
  return verb ?? null
}

// Human label for a verb swap, e.g. "concreting → construction".
export function verbChangeLabel(a, b) {
  const from = workTypeOf(a), to = workTypeOf(b)
  return from && to && from !== to ? `${from} → ${to}` : (from || to)
}
