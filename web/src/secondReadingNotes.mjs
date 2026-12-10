import { senateTitlesDiffer } from './fmrSecondReading.mjs'

/**
 * SCR → Senate second-reading classifications shared by the FMR, NIA and
 * DPWH title-comparison filters. Amounts are compared against two baselines:
 * the Senate Committee Report entry (SCR) and the House amount printed in the
 * second-reading annex itself.
 */
export const SECOND_READING_OPTIONS = [
  'Title or amount changed', 'Title changed',
  'Amount changed from SCR', 'Amount increased from SCR', 'Amount decreased from SCR',
  'Same title and amount from SCR',
  'Amount changed from House', 'Amount increased from House', 'Amount decreased from House',
  'Cut to zero from House', 'Same title and amount from House',
  'Restored NEP', 'Restored House', 'Insertion replaced between readings',
  'Funded second reading without an SCR link', 'Funded SCR without a second-reading link',
]

export function secondReadingNotes({
  scrTitle, secondTitle, scrAmount, secondAmount,
  houseTitle, houseAmount, houseCutAtScr = false,
  restoredNep = false, restoredHouse = false, insertionReplaced = false,
} = {}) {
  // "Restored House" requires a House-funded row the committee cut (sv=0)
  // that second reading funds again. "Insertion replaced" is a different
  // event: a Senate insertion swapped for another between readings, with no
  // House funding on either row.
  if (restoredHouse && !(houseAmount > 0 && houseCutAtScr && secondAmount > 0)) {
    restoredHouse = false
  }
  const notes = [
    restoredNep && 'Restored NEP',
    restoredHouse && 'Restored House',
    insertionReplaced && 'Insertion replaced between readings',
  ]
  const hasScr = scrTitle != null || scrAmount != null
  const hasSecond = secondTitle != null || secondAmount != null

  if (!hasScr && hasSecond) {
    if (secondAmount > 0) notes.push('Funded second reading without an SCR link')
    return notes.filter(Boolean)
  }
  if (hasScr && !hasSecond) {
    if ((scrAmount ?? 0) > 0) notes.push('Funded SCR without a second-reading link')
    return notes.filter(Boolean)
  }
  if (!hasScr || !hasSecond) return []

  const titleChanged = senateTitlesDiffer(scrTitle, secondTitle)
  const delta = scrAmount == null || secondAmount == null
    ? null : secondAmount - scrAmount
  const amountChanged = delta != null && delta !== 0
  notes.push(
    (titleChanged || amountChanged) && 'Title or amount changed',
    titleChanged && 'Title changed',
    amountChanged && 'Amount changed from SCR',
    delta > 0 && 'Amount increased from SCR',
    delta < 0 && 'Amount decreased from SCR',
    !titleChanged && delta === 0 && 'Same title and amount from SCR',
  )

  // House baseline: the annex prints the House bill amount next to the
  // second-reading amount. Insertions print no House funding, so they are
  // classified against the SCR only. A funded row dropping to exactly zero
  // is a cut, not a decrease.
  if (houseAmount != null && houseAmount > 0 && secondAmount != null) {
    const houseDelta = secondAmount - houseAmount
    const titleMatchesHouse = !senateTitlesDiffer(houseTitle, secondTitle)
    const cutToZero = houseDelta === -houseAmount
    notes.push(
      houseDelta !== 0 && 'Amount changed from House',
      houseDelta > 0 && 'Amount increased from House',
      houseDelta < 0 && !cutToZero && 'Amount decreased from House',
      cutToZero && 'Cut to zero from House',
      houseDelta === 0 && titleMatchesHouse && 'Same title and amount from House',
    )
  }
  return notes.filter(Boolean)
}
