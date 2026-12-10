# FY 2027 infrastructure risk workbook fill plan

Reviewed 27 November 2026 against the [source workbook](https://docs.google.com/spreadsheets/d/18IniWxI6zzBXDiVUCe0rosT9Fg7B2jOc2hC5LKZf7Mo/edit?gid=0#gid=0) and the current checkout. The [downloaded Excel snapshot](../hard-pork-red-flags.xlsx) contains one tab, `Sheet1`, timestamped 27 November 2026 at 8:00 am. This review makes no spreadsheet edits.

## Senate committee report baseline

Use the [verified Senate project release](../Senate_report_data/data/bettergov-senate-2027-dataset/senate-2027-dataset/senate-2027-projects.csv) as the primary project roster for the Senate committee column. The checked-out CSV matches the SHA-256 in its [import manifest](../data_formalization/data/nodes/import/senate_bettergov_2027.manifest.json). Group by `program`, take rows with `senate_php > 0`, count unique `id` values, and sum `senate_php` in pesos. The four amounts tie exactly to the [Senate annex controls](../Senate_report_data/docs/VERIFICATION.md). DepEd is out of scope for this pass.

| Senate committee sector | Value cell | Verified value (₱ billions) | Count cell | Funded line items | Source and counting notes |
| --- | --- | ---: | --- | ---: | --- |
| DPWH | `J11` | 520.876384250 | `J19` | 12,793 | Annex A-4 Operations. The [raw A-4 extract](../Senate_report_data/data/derived/senate_annex_a4_dpwh.json) has 8,713 amendment rows, including 5,233 funded rows. Use the full release for the count because it carries forward funded House lines outside the annex changes. |
| DA farm-to-market roads | `N11` | 16.000000000 | `N19` | 778 | Annex A-1. The [mapped A-1 rows](../Senate_report_data/data/derived/senate_annex_a1_fmr_mapped.json) independently give 778 positive `sv_php` entries totaling ₱16B. |
| NIA irrigation | `R11` | 17.748181000 | `R19` | 792 | Annex A-3. The [mapped A-3 rows](../Senate_report_data/data/derived/senate_annex_a3_nia_mapped.json) independently give 792 positive `sv_php` entries and the same amount. |
| DOH health facilities | `V11` | 15.513059000 | `V19` | 727 | Annex A-2. The amount is the House baseline plus the Senate annex's ₱5.4914B net increase. The roster includes infrastructure and medical equipment funding lines. Enter 727 only if row 19 is defined at funding-line level. A distinct-facility count needs a facility grouping. |

The existing `N11` already shows ₱16B. For DPWH and DOH, keep each retained row's House page as provenance where the release has no Senate page for the line. There are 7,560 funded DPWH lines and 539 funded DOH lines without a Senate page in the CSV. Cite the relevant Senate annex for the program control.

## House and NEP comparison columns

Use the same release for the House baseline where it reconciles to the Senate annex comparison. Positive `house_php` gives DPWH Operations 16,272 lines / ₱587.075661B, FMR 964 / ₱19.6281B, NIA 828 / ₱17.999305B, and DOH 564 funding lines / ₱10.021659B. Apply the same DOH count-grain decision to both stages.

For NEP, use the original stage sources and check scope. The [FMR chain export](../web/public/data/export/fmr/chains-full.csv) gives 707 original NEP lines / ₱16.095001B. The Senate release's FMR comparison baseline gives 704 / ₱16B, and the [November 12 DA revision](../DA_FMR_DATA/fmr_revised_nep_nov12_ACTIVE_778.csv) contains 778 active lines. Label whichever baseline the workbook uses. NIA gives 791 / ₱17.598181B in the Senate release and [NIA chain export](../web/public/data/export/nia/chains-full.csv). For DOH, the release gives 545 NEP funding lines / ₱14.472519B. The [provenance map](../analysis/docs/data_provenance_map.md) records 464 NEP source rows and a ₱140,000 gap between the ledger and the printed control. Check the counting unit and control before entry. For DPWH, verify NEP scope and coverage before treating the release's matched NEP amounts as a stage-wide total.

## Funding changes by stage

The [web overview](../web/Overview.html) uses a consistent comparison from the Senate release. In the table, counts are in the order **newly funded / no longer funded / increased / decreased**.

| Program | NEP comparison to House net | Line changes | House to Senate net | Line changes |
| --- | ---: | ---: | ---: | ---: |
| DPWH Operations | +₱14.151587B | 6,193 / 1,341 / 203 / 206 | −₱66.199276750B | 0 / 3,479 / 13 / 1 |
| DA farm-to-market roads | +₱3.628100B | 355 / 95 / 1 / 3 | −₱3.628100B | 213 / 399 / 17 / 9 |
| NIA irrigation | +₱0.401124B | 222 / 185 / 0 / 4 | −₱0.251124B | 112 / 148 / 7 / 1 |
| DOH health facilities | −₱4.450860B | 201 / 182 / 37 / 45 | +₱5.491400B | 164 / 1 / 23 / 1 |

The first two counts compare whether a row has a positive amount in either stage. The last two compare amounts on rows funded in both stages. A newly funded House row may reflect an NEP match gap. Missing and zero amounts both count as unfunded in this release-based comparison. The counts capture funding changes and leave unchanged amounts, renames and other scope changes outside the four categories.

Regenerate the website's [summary data](../web/src/budgetOverviewData.json) with `python3 scripts/build_budget_overview.py` after refreshing the comparison release or document inventories. The [generator](../scripts/build_budget_overview.py) checks unique comparison IDs and reconciles each Senate amount to its control. The [evidence code](../scripts/budget_overview_evidence.py) builds the provisional flags and inventory matches.

## Flag rules used by the Overview

The four flag descriptions were read from the reference spreadsheet, Sheet1 A6:B19, on 27 November 2026. Orange reads “with incomplete supporting documents” in both tables. Yellow reads “for further review” in the value table and “for review by the relevant scientific expert” in the count table.

The user's clarification establishes orange when at least one supporting document has been attributed and completeness is unconfirmed or incomplete. There is no minimum text length or requirement to finish document review before assigning orange. Scanned documents count.

For FMR, the user's later agency-specific instruction assigns yellow when a project has at least one attributed verification report. This supersedes the earlier orange assignment for attributed FMR reports.

| Flag | Assignment |
| --- | --- |
| Red | No supporting document attributed within the source inventory checked, or the recorded link is restricted, missing, or broken. |
| Orange | At least one supporting document attributed, with completeness unconfirmed or incomplete. |
| Yellow | The applicable required document set is confirmed complete and awaits expert review. |
| Green | The complete set has a recorded review by the relevant scientific expert. |

The public flag tables contain those four categories. Their Total sums assigned flags. Candidate matches and public resources awaiting access checks are listed below the tables in a matching and access queue. Those records remain part of the source population and can receive a flag after the check. Internal summary data retains that queue in the existing `unresolved` field.

The funding overview retains the full source budget totals. A flag total can cover a subset of the funding population. Each flag table labels its source population and counting unit. Inventory absence is scoped to the documents checked.

## FMR attribution and stage values

Use the same attribution as the [FMR document explorer](https://budget-provenance-2027.simple-systems.dev/FMR_docs.html). The source files are the [report index](../web/public/data/fmr-docs.json) and the [project ledger](../web/public/data/fmr/projects.json).

> **Refresh note (5 December 2026):** the validation-report drop was re-synced
> from [Drive](https://drive.google.com/drive/folders/1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_?usp=sharing)
> (`scripts/fmr_validation_reports_drive.py --download`): the index grew from
> 700 to 854 reports (upstream added ~142 files, and a case-sensitive
> `*.pdf` glob previously skipped 53 `.PDF` files). The counts below are the
> 27 November snapshot; recompute the flag tables when the Overview is
> regenerated.

The Overview uses the per-project coverage view labeled [FMR chains](https://budget-provenance-2027.simple-systems.dev/FMR_docs.html?view=coverage&alloc=all_senate). Each project chain is the counting unit and can have several reports. In the Senate-funded scope, 778 of 1,297 chains qualify, including 612 with NEP funding and 542 with House funding. Of the 778, 618 have attributed reports (595 strong and 23 weak), 106 have candidates for review, and 54 have no candidate. The Overview's coverage summary and flag tables derive from these project rows.

Apply the report index's default score floor. A report candidate is attributed when it has an exact title match, or it is the report's first-ranked candidate with an existing strong or weak grade. A chain with at least one attributed verification or validation report counts yellow under the user's FMR-specific instruction. A chain with candidates awaiting attribution stays in the matching queue. A chain with no candidates counts red within this inventory. Reports do not need a text layer.

For stage membership and amount, use the project ledger's NEP amount, House amount, and Senate amount. For Senate, use `restated_by.sv_m` where present, then `senate.sv_m`, matching the document explorer's treatment of restated chains. Convert millions to integer pesos before aggregation. Count only positive allocations in the selected stage.

| FMR population | Red | Yellow | Awaiting attribution | Source total |
| --- | ---: | ---: | ---: | ---: |
| Original NEP chains | 62 | 495 | 150 | 707 |
| House bill chains | 255 | 445 | 264 | 964 |
| Senate committee chains | 54 | 618 | 106 | 778 |

The 618 Senate yellow chains include 595 strong and 23 weak top matches. The Senate assigned flags total 672 chains, and the matching queue contains the remaining 106. Senate amounts are ₱1.171B red, ₱12.502245B yellow, and ₱2.326755B awaiting attribution, reconciling to ₱16B. No orange or green assignments are recorded for FMR in this pass.

The original NEP chain population totals ₱16.095001B. House chains total ₱19.628101B. The funding comparison at the top of the page uses the Senate release's NEP comparison baseline of ₱16B and House control of ₱19.628100B. Their population and rounding differences are retained visibly through the flag column labels.

## NIA workbook and committee mapping

Use the compiled `POW FOR REVIEW` coverage from the [NIA document explorer](https://budget-provenance-2027.simple-systems.dev/nia-documents.html). Its [inventory](../analysis-nia/data/program_of_works/pow_review_availability.json) has one coverage record per original Senate hearing workbook ID.

| NIA population | Red | Orange | Yellow | Awaiting mapping | Source total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Hearing workbook | 434 | 266 | 237 | 0 | 937 |
| Funded Senate committee lines | 306 | 250 | 229 | 7 | 792 |

Apply the user's NIA-specific update to the inventory's existing `has_pow` and `has_photos` indicators. Both indicators make a record yellow. Exactly one makes it orange. Neither makes it red. The 491 rows with POW and 249 with pictures overlap on 237 workbook records. The remaining 266 documented records have exactly one type. Photo availability uses the compiled inventory indicator, which includes images and picture PDFs. This update adds no new PDF-confirmation or GPS EXIF screen.

Workbook amounts use House allocations when nonzero, otherwise NEP allocations. Red totals ₱12.548526B, orange ₱5.096555B, and yellow ₱4.665600B, reconciling to ₱22.310681B on that workbook basis.

Map workbook IDs to the committee roster through the [NIA chain export](../web/public/data/export/nia/chains-full.csv). Require a unique Senate annex page, normalized title, and Senate amount, then a unique workbook ID in the chain. Transfer the existing workbook classification without adding a PDF-confirmation or GPS EXIF eligibility screen. Seven funded Senate lines remain in the mapping queue.

Committee amounts come from the funded Senate roster. They total ₱7.811326B red, ₱4.882555B orange, ₱4.871600B yellow, and ₱0.182700B awaiting mapping, reconciling to ₱17.748181B. No green assignments are recorded.

The initial 61-row upload remains visible in the coverage summary. It can overlap with the review upload and is not added to the 503 supported rows.

## HFEP combined NEP and Senate list

The compiled facility catalog comes from `/home/temp/Code/BetterGovPH/Budget-2027/HFEP/data/json/facilities_catalog.json`. Its existing facility IDs join NEP and Senate memberships into the [combined record list](../data_formalization/data/hfep_nep_senate_records.json).

There are 464 NEP memberships and 174 Senate memberships, sharing 33 facilities. The union has 605 facility records. Each retains its source memberships, separate source amounts, downloaded status, and recorded access status.

| HFEP combined population | Count |
| --- | ---: |
| Orange, downloaded package attributed | 226 |
| Provisional red, restricted or missing link | 370 |
| Public resource awaiting download or access check | 9 |
| Total combined population | 605 |
| Total assigned flags | 596 |

The 379 pending-download records comprise 364 authentication-required resources, five records with no URL, one broken link, and nine public resources awaiting download. Public-but-undownloaded resources stay in the access queue. Downloaded packages establish orange while the land title, implementability certificate, and available-manpower certificate await completeness review.

The source's populated Senate field totals ₱5.6914B. The full committee funding control remains ₱15.513059B. Both flag tables have three columns, NEP, Senate, and NEP + Senate List. NEP uses the 464 NEP source memberships. Senate uses the 174 Senate source memberships. The combined list counts 605 distinct facility IDs.

| HFEP value | NEP | Senate | NEP + Senate List |
| --- | ---: | ---: | ---: |
| Red | ₱11.623293B | ₱4.633960B | ₱16.257253B |
| Orange | ₱2.726526B | ₱0.957440B | ₱3.683966B |
| Yellow, confirmed | ₱0 | ₱0 | ₱0 |
| Green, confirmed | ₱0 | ₱0 | ₱0 |
| Total assigned flags | ₱14.349819B | ₱5.591400B | ₱19.941219B |
| Awaiting access checks | ₱0.122700B | ₱0.100000B | ₱0.222700B |
| Full source amount | ₱14.472519B | ₱5.691400B | ₱20.163919B |

The combined value is the arithmetic sum of the two source lists. It retains both allocations for each of the 33 shared facilities. It therefore represents values across both source lists. The funding overview continues to report each legislative stage's own allocation.

The 250 NEP red records and 137 Senate red records share some facilities, as do the 206 NEP orange and 35 Senate orange records. Their union remains 370 red and 226 orange facilities. Eight NEP entries and two Senate entries await access checks and represent nine facilities in the combined list.

The [HFEP aggregate coverage](../data_formalization/data/hfep_document_coverage.json) also maps funded lines from the full committee roster to the catalog by normalized region and facility name, corroborating province when available. That coverage table reports 664 committee lines matched to a facility and 251 lines with attributed files worth ₱4.605846B. Those line counts have a different unit from the 605-facility union.

## DPWH inventory rules

Use the House review's project-page ID to join to the Senate comparison release's existing House ID. For NEP, use the proposal link already present in the stage trace and comparison export. There are no extra title, page, amount, or match-grade eligibility screens. A linked project retains its recorded five-document count even if its title or budget changes.

Apply the user's DPWH-specific rule to the existing five-document count. Zero is red, one through four is orange, and five is yellow. The five types in the review dataset are POW, BP 202, development council endorsement, geotagged photos, and implementability certificate. The earlier requirement for a separately labeled feasibility study has been removed.

The House and Senate stages use the project export's `key_documents_found` field, which combines either source; funded lines with no checked review record go to the matching queue rather than Red. The NEP stage counts distinct key types in that project's linked DPWH Transparency proposal folder; lines with no linked folder go to the matching queue. Individual file URLs, duplicate copies, and match grades do not introduce additional completeness requirements. No scientific-expert review data are carried in this export.

### Cross-check against the supplied screenshot

The [reference transcription](../data_formalization/data/dpwh_document_source_reference.json) preserves all six bands and the screenshot's three document-source columns.

| Flag | House bill, Senate copies | NEP, DPWH Transparency | Either source |
| --- | ---: | ---: | ---: |
| Red, 0 of 5 | 11,516 | 6,402 | 2,119 |
| Orange, 1–4 of 5 | 2,656 | 6,935 | 9,433 |
| Yellow, 5 of 5 | 1,807 | 2,642 | 4,427 |
| Total checked | 15,979 | 15,979 | 15,979 |

The screenshot excludes 296 unchecked projects. Its columns compare document sources on a common House project cohort. “NEP” in that table identifies DPWH Transparency as the document source. The Senate committee funded population has its own 12,793 rows.

All six either-source count bands reconcile exactly with the local project aggregate. Exact local House amounts are ₱63.516799B red, ₱330.012439B orange, and ₱147.269212B yellow, totaling ₱540.798450B. The screenshot displays rounded amounts.

The separate document-file export yields different per-source bands. Grouping distinct listed key types gives Senate-copy counts of 11,636 red, 2,545 orange, and 1,798 yellow. Transparency gives 6,590 red, 6,815 orange, and 2,574 yellow. Updating the per-source inventory snapshot is still needed to reconcile those columns with the screenshot.

### Reproduced DPWH table from local data

The Overview's six-row table is generated entirely from the local project and document exports. Its three columns are House bill (Senate copies), NEP (DPWH Transparency), and Either source. The source columns count distinct key document types in the file export for each project. Either source retains the existing compiled `key_documents_found` value. All columns use the same 15,979 project IDs and each project's House amount.

Each cell displays its project count and share of the checked 15,979-project cohort, then its peso amount and share of the checked ₱540.798450B House value. Unrounded percentages sum to 100% per column across the six bands. The screenshot's percentages used a larger baseline. The 296 unchecked projects mentioned in the screenshot are outside this table's retained cohort.

There are 240 projects whose compiled key-document count exceeds the union of types in their exported file rows. Their House allocations total **₱7.424603B**, counting each affected project once. The table notes that difference and retains each source's recorded measure. No minimum text, public-link, title, amount, or match-grade filter is added to this aggregation.

The discrepancy assessment groups the full House allocations attached to the affected projects.

| Compiled document count | File-export count | Projects | House allocation |
| --- | --- | ---: | ---: |
| 5 of 5 | 4 of 5 | 13 | ₱592.000M |
| 5 of 5 | 3 of 5 | 1 | ₱15.000M |
| 5 of 5 | 0 of 5 | 55 | ₱2,186.466M |
| 4 of 5 | 3 of 5 | 7 | ₱61.434M |
| 4 of 5 | 0 of 5 | 78 | ₱2,398.850M |
| 3 of 5 | 2 of 5 | 1 | ₱50.000M |
| 3 of 5 | 0 of 5 | 33 | ₱1,242.683M |
| 2 of 5 | 0 of 5 | 19 | ₱326.000M |
| 1 of 5 | 0 of 5 | 33 | ₱552.170M |
| **Total affected** | | **240** | **₱7,424.603M** |

Examples from the same assessment follow.

| Project | Review ID | Compiled count | File-export count | House allocation |
| --- | --- | ---: | ---: | ---: |
| Jct Bolodbolod–Albor Road, Region XIII | HB10858-3-0172-001153 | 5 | 0 | ₱45.806M |
| Calapan North Road, MIMAROPA | HB10858-3-0112-000030 | 4 | 0 | ₱100.000M |
| Tanauan–Talisay–Tagaytay Road | HB10858-3-0131-000408 | 4 | 3 | ₱18.434M |

The Tanauan record marks an implementability certificate as present, while the file export lists only POW, BP 202, and geotagged photos. The first two records have zero file rows. Source amounts and recorded indicators are in the [DPWH project export](../dpwh_HGAB_REVIEW_SET/house-bill-2027-dpwh-projects.csv), compared with the [file export](../dpwh_HGAB_REVIEW_SET/house-bill-2027-dpwh-documents.csv).

| Key documents | House bill, Senate copies | NEP, Transparency | Either source |
| --- | ---: | ---: | ---: |
| 5 of 5 | 1,798 / ₱55.256687B | 2,574 / ₱89.371911B | 4,427 / ₱147.269212B |
| 4 of 5 | 1,987 / ₱57.236593B | 5,753 / ₱220.826390B | 7,756 / ₱274.798525B |
| 3 of 5 | 431 / ₱10.698560B | 1,018 / ₱36.654518B | 1,455 / ₱48.191942B |
| 2 of 5 | 97 / ₱2.825602B | 4 / ₱0.214800B | 119 / ₱3.316402B |
| 1 of 5 | 30 / ₱0.569500B | 40 / ₱2.583900B | 103 / ₱3.705570B |
| 0 of 5 | 11,636 / ₱414.211508B | 6,590 / ₱191.146931B | 2,119 / ₱63.516799B |

### Updated funded-stage results

| Stage population | Red | Orange | Yellow | Green | Matching queue | Full source |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| NEP comparison, Transparency proposal folders | 1,982 | 6,815 | 2,574 | 0 | 49 | 11,420 |
| House bill, either-source evidence | 2,118 | 9,432 | 4,426 | 0 | 296 | 16,272 |
| Senate committee, either-source evidence | 1,093 | 7,807 | 3,597 | 0 | 296 | 12,793 |

Flag tables use the four defined flags only. A line with no checked inventory record (no unique House review row for House and Senate, or no linked Transparency proposal folder for NEP) is not counted as Red. It stays in the matching queue, which the methodology keeps outside the four flags. Lines with a checked record and zero key document types are Red. Senate amounts are ₱38.480896B red, ₱282.997371250B orange, ₱120.023644B yellow, and ₱79.374473B in the matching queue, reconciling to the ₱520.876384250B funded Senate control. House amounts are ₱63.516799B red, ₱330.012439B orange, ₱147.269212B yellow, and ₱46.277211B in the queue (₱587.075661B total). NEP amounts are ₱89.978997B red, ₱264.000665B orange, ₱91.348401B yellow, and ₱127.596011B in the queue (₱572.924074B total). The three funded lines whose `house_id` maps to two review rows have unanimous `key_documents_found` values (0, 4, and 5) and are classified accordingly.

## Reproduction and checks

Run `python3 scripts/build_budget_overview.py` to regenerate the [Overview summary](../web/src/budgetOverviewData.json) from retained local data. To refresh the HFEP union and coverage from the sibling workspace, use `python3 scripts/build_budget_overview.py --hfep-catalog ../Budget-2027/HFEP/data/json/facilities_catalog.json`.

The [generator](../scripts/build_budget_overview.py) checks unique release IDs, verifies Senate funding controls, and reconciles flag buckets plus the matching queue to each explicitly labeled source population. The [evidence module](../scripts/budget_overview_evidence.py) uses the compiled attribution rules described above.

The Google Sheet remains the reference for wording and the requested output layout. DepEd is excluded from this pass.
