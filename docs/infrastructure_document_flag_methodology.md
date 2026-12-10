# DPWH NIA and FMR document flag methodology

Reviewed against the repository on 10 December 2026.

The infrastructure Overview assigns red, orange, yellow and green flags from supporting-document inventories linked to budget records. Each agency has its own document requirements and attribution rules. The flags describe the evidence available for a project within the inventory checked. Budget changes, title changes, location issues and document coverage are separate measures.

The current Overview flag columns cover the NEP, House bill and Senate committee report, with an additional hearing-workbook population for NIA. The second-reading title comparison and budget-change summaries use newer annexes. Their funding statuses do not automatically refresh the Overview document flags. A separate NIA tool, [Second reading · documents](../web/nia-second-reading-documents.html), transfers the same POW/picture workbook flags onto funded Annex A-4 rows through unique hearing-workbook IDs. [Overview implementation](../web/src/Overview.jsx), [assessment generator](../scripts/build_budget_overview.py), [second-reading coverage model](../web/src/niaSecondReadingCoverageModel.mjs)

## Meaning of the four colors

| Color | General meaning | Assignment in this analysis |
| --- | --- | --- |
| Red | No supporting document attributed in the checked inventory | DPWH has a checked record with zero key document types. NIA has neither an attributed POW nor photos. FMR has no report candidate above the configured score floor. |
| Orange | Some supporting evidence, with completeness incomplete or unconfirmed | DPWH has one to four of five key types. NIA has exactly one of POW or photos. |
| Yellow | Evidence meets the agency-specific availability rule and awaits expert review | DPWH has all five key types. NIA has both POW and photos. FMR has at least one attributed field verification or validation report. |
| Green | Complete evidence with a recorded review by the relevant scientific expert | The current assessment has no recorded green assignments. |

Yellow is operationalized differently by agency. In particular, the FMR rule treats an attributed report as sufficient for yellow. DPWH's five-type rule and NIA's POW-and-photo rule also measure document availability. Technical adequacy, authenticity, signature validity and scientific review require their own evidence.

Scanned reports qualify as documents. An available text layer, OCR output or GPS EXIF data is not a prerequisite imposed by the color classifier. A green correction marker elsewhere in an explorer identifies a recorded correction and has a different meaning from the green category here. [Existing policy and user-specific rules](hard_pork_red_flags_fill_plan.md), [Overview labels](../web/src/Overview.jsx)

## Workflow shared by all three agencies

1. **Choose the population and budget stage.** Retain a stable source ID, stage amount and source reference for every record. Include positive-funded records in a stage assessment. NIA's hearing-workbook table has its own workbook population and amount basis.
2. **Identify supporting evidence.** Use the existing project IDs, proposal-folder links or report-to-project matching results to attribute documents to that population.
3. **Apply the agency rule.** Evaluate the recorded document indicators only after attribution. Retain weak or unresolved candidates where the agency's attribution rules require review.
4. **Aggregate counts and amounts.** Count each assessment record once per stage. Add its whole-peso amount to its assigned bucket for that stage.
5. **Reconcile coverage.** Assigned flags plus the matching queue must equal the full assessed population, both by count and by value.

The matching queue is retained internally as `unresolved`. It is shown separately from the four flags. An unlinked DPWH inventory row or NIA workbook mapping cannot establish that a funded project has zero documents. FMR candidates awaiting attribution also remain in this queue. [Evidence and classification functions](../scripts/budget_overview_evidence.py)

Counts follow the unit stated on each table. A file count, a package count, a workbook-row count and a funded-project count can all describe the same inventory at different levels. Multiple files attributed to one project do not multiply that project's flag count. A project may appear in several budget stages, with its own amount in each stage.

## DPWH

### Inputs and attribution

The stage population comes from the retained Senate comparison release referenced by its import manifest. House and Senate records link to the review export using the existing `house_id`. The review export's `project_page` URL supplies that project ID. For NEP, existing comparison and stage-trace links identify the DPWH Transparency proposal folder. The assessment keeps these recorded associations even when a later budget title or allocation changes. [Release manifest](../data_formalization/data/nodes/import/senate_bettergov_2027.manifest.json), [DPWH project review export](../dpwh_HGAB_REVIEW_SET/house-bill-2027-dpwh-projects.csv), [file inventory](../dpwh_HGAB_REVIEW_SET/house-bill-2027-dpwh-documents.csv)

The five counted document types are

- Program of works, or POW
- BP 202 project profile
- Development council endorsement
- Geotagged photos
- Certificate of implementability

A separately labeled feasibility study is outside this five-type completeness rule. Repeated copies of the same type count once when distinct types are calculated. [Document types in the evidence code](../scripts/budget_overview_evidence.py)

### Color assignment

For House and Senate, use the review export's compiled `key_documents_found`, combining either document source. If multiple review rows share the House ID, the current implementation takes their maximum recorded count. The earlier audit found three such funded lines whose values agreed across their review rows. That observation should be rechecked when inputs change.

For NEP, count distinct recognized key types from the linked DPWH Transparency proposal folders. Where there is one corresponding review row, use its matching proposal-folder file records. Otherwise, take the union of key types across the linked proposal folders.

- A checked count of **0** assigns **red**.
- Counts **1–4** assign **orange**.
- A count of **5** assigns **yellow**.
- An absent checked review record or proposal-folder link enters the **matching queue**.
- The classifier has no automatic path to **green**.

The Overview also includes a document-source breakdown on a common House project cohort. Its Senate-copy and Transparency columns count distinct types from exported file rows. Its either-source column retains the compiled project count. “NEP” in that source breakdown refers to Transparency evidence on the common cohort. The stage-wide NEP table has its own population. [DPWH classification and document-source breakdown](../scripts/budget_overview_evidence.py)

### Recorded inventory discrepancies

The retained Overview records 240 projects whose compiled key-document counts differ from the union of types in their exported files. Their attached House allocations total ₱7,424,603,000. The assessment preserves the compiled count for the either-source result and the actual file-row count for each source column. Those measures need an inventory reconciliation before being substituted for one another. The affected allocation value is the full allocation attached to those records. [Discrepancy breakdown](hard_pork_red_flags_fill_plan.md#reproduced-dpwh-table-from-local-data)

Automated DPWH review findings, such as missing endorsements, cost outliers or geographic issues, are carried elsewhere as individual findings. Their count is separate from this four-color document assessment.

## NIA

### Inputs and attribution

Use the compiled `POW FOR REVIEW` inventory keyed by original Senate hearing workbook ID, stored as `senate_id` on coverage rows. The workbook covers 937 records. Packages can contain POW PDFs, photographs and picture sheets.

The inventory generator ranks candidate workbook rows using system or project names, region and category context, province, amount and available PDF text. It can expand regional irrigation-system acronyms and rescore candidates using PDF evidence. The current generator attributes package coverage through strong matches, with conflict checks for packages collected under a workbook row. Weak and review candidates remain visible in the package inventory. [Coverage inventory](../analysis-nia/data/program_of_works/pow_review_availability.json), [package matching implementation](../analysis-nia/data/program_of_works/extract_pow_review_availability.py)

The flag classifier consumes the compiled `has_pow` and `has_photos` indicators. It does not run an additional PDF-confirmation or GPS-EXIF eligibility test. Photo availability includes images and picture PDFs recognized by the inventory. The initial upload and the review upload can overlap, so their document coverage counts are assessed separately.

### Color assignment and amount basis

- **Both POW and photos** assigns **yellow**.
- **Exactly one** of POW or photos assigns **orange**.
- **Neither** assigns **red** on an inventory coverage row.
- A funded committee line without a unique workbook mapping enters the **matching queue**.
- A package being called “for review” provides no scientific-review evidence for **green**.

The hearing-workbook table uses its stored row amount, derived from House funding when nonzero and otherwise NEP funding. The committee table uses funded Senate committee amounts. These are different populations and amount bases.

To transfer a workbook flag to the committee roster, the evidence code requires a unique match on Senate annex page, normalized title and Senate amount in the NIA chain export. The chain must contain exactly one workbook record, and the resulting workbook ID must be unique across those assignments. Title normalization unifies Unicode, dash variants, case and whitespace. The seven committee lines without an accepted mapping stay in the queue. [NIA mapping and classifier](../scripts/budget_overview_evidence.py), [NIA chain export](../web/public/data/export/nia/chains-full.csv)

The second-reading document page uses the same POW/picture indicators and unique hearing-workbook ID rule, but its population is the funded Annex A-4 project rows after `attachNiaSecondReading`. Amounts are Annex A-4 Senate version pesos. Join failures are labeled exactly instead of a catch-all matching queue: **unlinked A-4 row** (no SCR chain), **no hearing workbook** (SCR-linked but empty workbook attachment), **multiple hearing workbooks** (two or more workbook rows), and **workbook not in POW inventory** (exactly one workbook ID absent from the inventory). [Second-reading documents UI](../web/src/NiaSecondReadingCoverage.jsx), [join classifier](../web/src/niaSecondReadingCoverageModel.mjs)

## FMR

### Inputs and report matching

Use the DA field validation or verification report index and its project coverage list, together with the FMR project ledger. The unit is a project chain in the selected budget stage. A chain may have several reports. [Report index](../web/public/data/fmr-docs.json), [FMR ledger](../web/public/data/fmr/projects.json)

The report exporter searches project candidates in the report's region. It compares normalized title and locality tokens from filenames, folder context and available OCR text against project title variants across the budget chain. Amount, locality and endpoint evidence can strengthen or penalize a candidate. Work-type modifiers such as Construction and Concreting are normalized for matching, and a modifier-only difference is recorded in the evidence.

The current defaults are

- Candidate score floor **0.40**
- Strong grade at **0.75 or above**
- Weak grade at **0.55 to below 0.75**
- Review grade for lower retained scores

An exact normalized title-token match receives a strong grade. Near ties within **0.05** of the leading score downgrade non-exact candidates to review. These are similarity scores, with no calibrated probability interpretation. [Report scoring and tie handling](../data_formalization/scripts/export_fmr_docs.py)

### Attribution and colors

For each report, the Overview keeps candidates at or above the index's stored score floor. It attributes an exact-title candidate, or the first-ranked candidate with a strong or weak grade. Other candidates remain review evidence. For each project chain, the presence of any attributed strong or weak report determines coverage, even if that chain also has candidates awaiting review.

- At least one attributed report assigns **yellow** under the FMR-specific rule.
- Retained candidates with no accepted attribution enter the **matching queue**.
- No retained candidate assigns **red** within this inventory.
- This pass assigns no **orange** or **green** FMR cases.

The match-grade names have an agency-specific meaning. A weak top FMR report match qualifies for attribution under this rule. NIA's package inventory has its own matching and conflict rules.

A scanned report remains eligible through its filename and folder evidence. An absence of extracted report text does not make a record red.

The classifier takes each chain's NEP amount, House amount or committee amount. For committee allocations, `restated_by.sv_m` takes precedence when present, followed by `senate.sv_m`. It converts millions to integer pesos with decimal arithmetic before aggregation, and includes positive amounts only. [FMR attribution and stage aggregation](../scripts/budget_overview_evidence.py)

## Snapshot timing and checks

The published Overview reads a precomputed JSON file. Refreshing a Drive inventory or project export alone does not change that file. The older numerical examples in the workbook fill plan describe their retained snapshot. On 10 December 2026, read-only execution of the evidence functions against the current local inventories gave the following committee results.

| Program and snapshot | Red | Orange | Yellow | Matching queue | Committee value including queue |
| --- | ---: | ---: | ---: | ---: | ---: |
| FMR, retained Overview | 54 | 0 | 618 | 106 | ₱16,000,000,000 |
| FMR, current inputs evaluated read-only | 5 | 0 | 725 | 48 | ₱16,000,000,000 |
| NIA, retained Overview | 306 | 250 | 229 | 7 | ₱17,748,181,000 |
| NIA, current inputs evaluated read-only | 191 | 275 | 319 | 7 | ₱17,748,181,000 |

Every row totals 778 funded FMR chains or 792 funded NIA committee lines. Green remains zero. The current FMR index contains 857 reports, and the current NIA inventory records 621 workbook rows with POW and 328 with photos. This documentation review leaves the published Overview data in place. [Retained Overview assessment](../web/src/budgetOverviewData.json)

To reproduce the published pipeline from the repository root after the intended inputs are selected, run

```sh
python3 scripts/build_budget_overview.py
```

That command writes `web/src/budgetOverviewData.json`. The generator checks unique comparison IDs, verifies committee amounts against the fixed controls, and requires the sum of flag counts and queue counts to equal the assessed record count. It also requires flag values plus the queue value to reconcile to the source amount. Document-source coverage bands receive separate reconciliation checks.

A reproducible refresh should record the input release and inventory revisions alongside the generated output. A change in color can follow a new upload or a better attribution even when the project's budget is unchanged. A change in budget stage requires linking that stage's roster and reconciling its amounts before reusing an earlier flag assessment. [Generator and checks](../scripts/build_budget_overview.py), [original workbook methodology and audit details](hard_pork_red_flags_fill_plan.md)
