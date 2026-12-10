# FMR Budget Change Summary

House HB 10858 → Senate second reading (FY 2027 Annex A-1). Open
`web/FMR-summary.html` from the FMR hub or section navigation.

This page is the FMR counterpart of the NIA (`nia-summary.html`) and DPWH
(`dpwh-summary.html`) budget-change summaries. The longer FMR architecture note
is in [fmr_budget_chain_web.md](fmr_budget_chain_web.md); this document is the
operator-facing summary of what the page does and how the totals reconcile.

## Printed controls

| Stage | Amount | Source |
|---|---:|---|
| House bill (GAB) | ₱19,628,100,000 | Annex A-1 grand heading |
| Senate Committee Report | ₱16,000,000,000 | Committee-report national control |
| Senate second reading | ₱16,160,000,000 | Annex A-1 grand heading |
| vs House | −₱3,468,100,000 (−17.7%) | |
| vs SCR | +₱160,000,000 | |

Funded second-reading projects: **786**. Cut-to-zero annex rows: **577**.
House-baseline project rows (gab > 0): **964**.

## Page sections

1. **House to Senate second reading** — KPI strip, status table (local vs
   BetterGov), footer total over classified chains.
2. **Regional totals as printed** — region headings with SCR controls, national
   footer that matches the printed grand total, and a callout explaining the
   House gap vs the status table.
3. **Coverage and corroboration** — annex / chain / raw-cut / raw-insertion
   metrics plus the BetterGov reference link.
4. **Why the counts differ** — linking and rename-rule differences vs BetterGov
   and DA.
5. **Agency statement verification** — DA’s December 2026 worksheet claims
   checked against raw annex buckets.

Record counts in the status table deep-link to
`FMR-titles.html?house_second_reading=<label>`.

## Classification

Implemented in `web/src/fmrSecondReading.mjs`:

- Attach second-reading rows with `attachSecondReading({ includeOrphans: true })`.
- Classify with `classifyFmrSecondReading` using annex `gab_php` / `sv_php` and
  title comparison on `hb_title` / `senate_title`.
- **Restored** = funded zero-House row with linker `restored` flag or chain type
  `nep_only`; otherwise **added**.
- Raw DA-style buckets use `summarizeFmrAnnexRows` (no chain linking): cut,
  reduced, raised, same, insertion.

Shared UI tokens live in `web/src/budgetSummary.css`.

## BetterGov corroboration

Pinned reference: `web/src/fmrSecondReadingReference.json`, sourced from
https://budget-assets.bettergov.ph/senate/2027/r2/fmr/summary.json
(page https://budget.bettergov.ph/senate/2027/fmr).

Printed pesos match. Category counts differ because BetterGov pairs House/NEP
rows into annex lines before classifying, while the local page classifies after
ledger attachment. Typical gaps:

- Raised / reduced: local follows printed annex amount changes (3 / 2);
  BetterGov reports 16 / 11.
- New vs restored: same funded-insertion pool, different split (local 321 + 78
  vs BetterGov 153 + 71).
- Renamed vs unchanged: title-comparison and grouping rules (local 133 + 249 vs
  BetterGov 281 + 254).

## Why status House ≠ regional House

| Footer | House | Senate | vs SCR |
|---|---:|---:|---:|
| Status table (linked chains) | ~₱16.21B | ₱16.16B | +₱160M |
| Regional / national (printed) | ₱19.63B | ₱16.16B | +₱160M |

Senate and SCR agree. The House gap (~₱3.41B) is mostly **158** cut-to-zero
annex rows that never attach to a local chain — House roads dropped before or
at the Senate stages and left unpaired. The same pattern appears among NEP-only
records (17 local vs 24 BetterGov) that never gained a House or Senate line.

## DA worksheet

DA confirmed the printed net (−₱3.468B) and attributed count gaps vs PBC/BetterGov
to a stricter same-project rule (name + barangay + coordinates, with limited
spelling precedents). ~197 revisions count as deleted + new under that rule.

Raw annex checks used on the page:

- Raised **3**, +₱25M — verified
- Reduced **2** — verified
- Cut-to-zero **577**, −₱12,000.2M — verified as the printed cut pool
- Insertions **399**, ₱8,545.1M — reconciled as the pool DA splits into new vs
  NEP-restored
- Same-amount **382**, ₱7,512.15M — reconciled against DA’s lower same-budget
  count after their rename rule

## Refresh

```sh
python3 Senate_report_data/scripts/extract_annex_projects.py fmr-second-reading
npm --prefix web run dev
# open http://localhost:5180/FMR-summary.html
```

After regenerating the annex, confirm
`web/public/data/fmr/senate-second-reading.json` still matches the pinned
`annexSha256` in `fmrSecondReadingReference.json` (or update the reference from
BetterGov’s published summary).
