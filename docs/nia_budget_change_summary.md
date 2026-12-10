# NIA Budget Change Summary

House HB 10858 → Senate second reading (FY 2027 Annex A-4 Irrigation Projects).
Open `web/nia-summary.html` from the NIA hub or section navigation.

This page is the NIA counterpart of the FMR (`FMR-summary.html`) and DPWH
(`dpwh-summary.html`) budget-change summaries. Shared explorer notes live in
[nia_provenance_explorer.md](nia_provenance_explorer.md); this document is the
operator-facing summary of what the page does and how the counts reconcile.

## Printed controls

| Stage | Amount | Source |
|---|---:|---|
| House bill (GAB) | ₱17,999,305,000 | Annex A-4 grand heading |
| Senate Committee Report | ₱17,748,181,000 | SCR Annex A-3 national |
| Senate second reading | ₱17,953,181,000 | Annex A-4 grand heading |
| vs House | −₱46,124,000 | |
| vs SCR | +₱205,000,000 | |

Funded second-reading projects: **797**. Cut-to-zero annex rows: **149**.
Annex project rows: **946**.

Program totals use printed **level-3 activity categories** (15 groups under the
two L1 programs), with SCR rolled up from Annex A-3 project rows by the same
activity path. Examples:

| Category | House | SCR | Senate | vs House | vs SCR |
|---|---:|---:|---:|---:|---:|
| Repair of National Irrigation Systems | ₱3,726,155,000 | ₱2,171,555,000 | ₱2,171,555,000 | −₱1,554,600,000 | ₱0 |
| Repair of Pump Irrigation Systems | ₱460,000,000 | ₱3,000,000,000 | ₱3,000,000,000 | +₱2,540,000,000 | ₱0 |
| Establishment of Pump Irrigation Projects | ₱8,466,950,000 | ₱7,915,950,000 | ₱8,120,950,000 | −₱346,000,000 | +₱205,000,000 |

## Page sections

1. **House to Senate second reading** — KPI strip (House / SCR / Senate /
   vs SCR) and status table with SCR columns (local vs BetterGov).
2. **Program totals as printed** — level-3 activity categories grouped under
   Restoration / Development, columns Category / House / SCR / Senate /
   vs House / vs SCR / PDF page, with a national footer.
3. **Coverage and corroboration** — annex rows, local chains, duplicate cuts,
   SCR orphans, plus the BetterGov reference link.
4. **Why the counts differ** — NEP-restoration linking and title-comparison
   rules vs BetterGov.
5. **Agency statement verification** — NIA’s December 2026 explanation checked
   against annex arithmetic (six new projects, NEP restoration mechanism,
   equal increase/decrease entries, ±₱150M pre-2R realignment).

Record counts in the status table deep-link to
`nia-titles.html?house_second_reading=<label>`.

Document coverage for the same funded Annex A-4 population lives on
`nia-second-reading-documents.html` (NIA tools → Second reading · documents).

## Classification

Implemented in `web/src/niaSecondReading.mjs`:

- Attach Annex A-4 with `attachNiaSecondReading` (reuses the FMR annex linker
  with `niaAnnexRegion`).
- Classify with `classifyNiaSecondReading` / `summarizeNiaSecondReading`
  (SCR pesos from linked `chain.senate.sv_php`).
- Printed category SCR via `scrTotalsByPathIndex(..., 3)` on Annex A-3 rows.
- **Restored** = funded zero-House row with `senate_restoration` chain type or
  annex `restored` flag; otherwise **added**.
- Categories match the FMR/DPWH vocabulary: Removed, Reduced, Raised, New
  Senate project, Restored from the NEP, Renamed, Listed unchanged, Untouched,
  NEP only.

| Piece | Location |
|---|---|
| Page shell | `web/nia-summary.html` → `web/src/NiaSummary.jsx` → `Nia.jsx` (`mode="summary"`) |
| Classify / summarize | `web/src/niaSecondReading.mjs` |
| Titles facet | `niaSecondReadingFacet` (`house_second_reading`) in `web/src/Nia.jsx` |
| Shared summary styles | `web/src/budgetSummary.css` |
| Pinned BetterGov reference | `web/src/niaSecondReadingReference.json` |
| Annex snapshot | `web/public/data/nia/senate-second-reading.json` |
| Hub / nav entry | `niaPages` in `web/src/SiteHeader.jsx` (index `06`) |

## Corroboration with BetterGov

Pinned reference: `web/src/niaSecondReadingReference.json`, sourced from
https://budget-assets.bettergov.ph/senate/2027/r2/nia/summary.json
(page https://budget.bettergov.ph/senate/2027/nia), built 2026-12-09.

The reference activates when the local Annex A-4 SHA-256 matches
`annexSha256` (`3cfe5b62…ce16`). Printed House and Senate pesos agree to the
peso. Category counts differ by linking rules:

| Status | Local | BetterGov | Notes |
|---|---:|---:|---|
| Removed | 147 | 149 | Two duplicate House cut prints linked once locally |
| Reduced | 3 | 3 | |
| Raised | 8 | 8 | |
| New Senate project | 14 | 109 | Same funded-insertion pool as restored |
| Restored from the NEP | 104 | 9 | Local pairs through SCR + NEP workbook |
| Renamed | 658 | 657 | Title-comparison rule |
| Listed, unchanged | 10 | 11 | |
| Untouched | 4 | — | BetterGov does not publish this bucket |
| NEP only | 4 | 176 | Local attaches most unmatched NEP rows into restorations |

Funded insertions reconcile as a pool: local **14 + 104 = 118**, BetterGov
**109 + 9 = 118**.

## Agency statement verification

NIA (December 2026) explained the Senate-side changes. The page checks each
claim against Annex A-4 / committee-report arithmetic. High-level results:

| Claim | Verdict |
|---|---|
| Six new projects: 3 NIS ₱150M (committee report) + 3 pump ₱205M (2R) | Verified — 2R − NEP = ₱355M split exactly |
| NEP restoration by removing GAB increases | Verified — GAB-introduced lines removed; NEP-linked insertions restored |
| Equal increase/decrease entries ₱4,323,555,000 with no net effect | Verified from printed decrease column minus GAB removals |
| Pre-2R correction/realignment ±₱150M | Verified from CR → 2R column deltas |

Claim detail and row ids are pinned under `agencyStatement` in
`niaSecondReadingReference.json`.

## Refresh

```sh
python3 Senate_report_data/scripts/extract_annex_projects.py nia-second-reading
npm --prefix web run dev
# open http://localhost:5180/nia-summary.html
```

After regenerating the annex, confirm the local SHA-256 still matches
`annexSha256` in `niaSecondReadingReference.json` (or refresh the reference
from BetterGov’s published summary).
