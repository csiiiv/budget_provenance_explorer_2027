# DPWH Provenance Explorer

Run from the repository root.

```bash
python3 data_formalization/scripts/export_dpwh_web.py
npm --prefix web run dev
```

Open `http://localhost:5180/dpwh.html` or follow the DPWH link from the landing
hub, FMR or NIA dashboards. All three pages build with `npm --prefix web run build`.
With Playwright and Chromium available, run
`python3 web/check_dpwh_smoke.py` after the build.

## Shared project explorer

DPWH uses the same dashboard, project table, counted filter chips, stage
rail, and drawer shell as FMR and NIA. The chain unit is the House Vol I-C
third-reading **project leaf**; the stage rail shows NEP → House I-C →
HGAB review → Senate Annex A-4. Grouping by municipality does not apply —
DPWH geography resolves to region and implementing office, so the locality
panel is off and the region panel carries the stage totals. The agency
column shows the review set's key-document count (0–5) instead of an
amount.

The [traceability guide](provenance_chaining_considerations.md) defines the
shared model. The rules below describe the DPWH implementation.

## Sources and link evidence

- The NEP side comes from the [source projects extract]
  (../analysis/data/nep_2027_source_projects.json) (FY2027 Vol 2B
  operations; foreign-assisted projects at their printed totals). The
  [reading comparison](../analysis/data/dpwh_comparison_all_2027.csv)
  supplies the NEP→House candidate edges and match statuses. Each source
  row appears exactly once in the bundle.
- The House side is the [native I-C third-reading tree]
  (../analysis/data/hb_dpwh_native_ic_projects_3rd_reading.json):
  15,977 project leaves plus controls. Comparison rows that anchor on an
  office, region, allocation, or foreign-assisted project node become
  **control chains** shown at their own level; their amounts are never
  summed with the leaves. The five third-reading-only Caloocan rows and
  the three repeated-key groups retain their comparison evidence.
- Senate evidence is [mapped Annex A-4]
  (../Senate_report_data/data/derived/senate_annex_a4_dpwh_mapped.json),
  joined to House leaves through the verified printed-page crosswalk
  (+8 offset for Vol I-C). The printed action columns classify each row:
  an empty Senate amount with a decrease is **Cut to zero**, increases
  are **Increase**, equal amounts with a revised title are **Revised
  description**. The eight unmatched A-4 rows stay as their own chains
  with the bridge note visible. A-4 is change-only: absence of a Senate
  record means the Senate left the House amount as-is, and the rail says
  so rather than showing zero.
- The [HGAB review set](../dpwh_HGAB_REVIEW_SET/README.md) bridges to
  House leaves on (PDF page, amount, title): 15,972 of 15,979 rows join
  uniquely; 2 rows are ambiguous and 301 chains (mostly controls and
  FAP totals, which the review set does not cover at leaf level) have no
  bridged review. Key-document indicators, linked file counts, and red
  flags are separate measures and are shown separately. The first 30
  flag entries render in the drawer; the project and reviewer pages on
  budget.bettergov.ph are linked for the full evidence.
- Senate drawer rows render the printed A‑4 hierarchy with the shared
  `AnnexTrail`: the program/sub-program breadcrumb, then the region and
  implementing-office rows with their printed **full-budget** totals
  (House → Senate, including lines the change-only annex does not list)
  and net change, with the annex page cited. Only blocks whose change
  columns reconcile exactly with Σ listed projects in the [raw A‑4
  snapshot](../Senate_report_data/data/derived/senate_annex_a4_dpwh.json)
  are shown (752 verified heading instances; 20 named exceptions are
  recorded in the snapshot's `rollup` section instead of displayed).
  The source table carries the normalized `region_key` alongside the
  printed region spelling.

## Limits

- The Transparency API snapshot is a separate comparison source with its
  own coverage; its amount travels on the comparison evidence, not as a
  chain stage.
- Volunteer verdicts and flag-to-fix history are not published and are
  not part of this explorer.
- Senate comparisons cover only rows Annex A-4 prints. Region totals for
  the Senate stage therefore cover A-4 rows, not the whole program —
  including the trail's full-budget subtotals, which are the annex's
  own accounting for the unit, not a Senate-vs-House regional delta.
- A-4 heading subtotals are not shown for the 20 heading instances
  whose change columns do not reconcile with Σ listed projects
  (trailing right-aligned region subtotals and office blocks printed
  before their region heading). The snapshot records each exception
  with printed and summed amounts for review.

## MPBs in residential subdivisions

`dpwh-mpb-subdivisions.html` asks whether Senate-kept DPWH multi-purpose
buildings sit inside private residential subdivisions. It is a lead-generating
screen, not an ownership or legality finding.

- **Universe.** The 4,007 lines in the `Senate 2027 MPB (Kept)` sheet of
  `bettergov-2027-senate-mpb.xlsx`. Only 2,423 (60.5%) print a Philippine
  coordinate pair in the Senate title, or the House title as a fallback.
  The other 1,584 are not geocoded.
- **Outlines.** [OpenStreetMap residential outlines]
  (../analysis/data/osm_ph_subdivision_candidates.geojson), extracted from the
  Geofabrik Philippines PBF (replication 2026-11-29) by
  `analysis/builders/osm_subdivision_candidates.py`. Tiers, in match order:
  `place:PH=subdivision` (197 areas), `place=subdivision` (48),
  gated or subdivision/estate `landuse=residential` (371),
  `place=neighbourhood|suburb|quarter` (3,425, broad),
  named residential with a subdivision-style name (3,459), and other named
  residential (9,809, broadest, includes condos and mixed-use sites).
- **Join.** `analysis/builders/dpwh_mpb_subdivisions.py` writes
  `web/public/data/dpwh-mpb-subdivisions.json`. A point must lie inside an
  outline to count as inside. Nearest-outline distances are approximate, using
  a cos(12.5°) longitude scale.
- **Default view.** Strict tiers only: `place:PH=subdivision`,
  `place=subdivision`, gated residential and subdivision-style names. Under
  these rules 34 MPBs (₱704.6M) fall inside 32 outlines. Widen the outline
  filter to see all tiers (101 MPBs, ₱1.98B).

### Limits

- The DHSUD License to Sell and HOA registries are the authoritative
  subdivision lists. Their pages returned HTTP 403 and are not yet used.
- OSM coverage of subdivisions is partial and uneven. Absence from the
  outlines is not evidence that an MPB stands on public land.
- Subdivision-style names include barangay-style "Village" areas and
  government housing. Each match should be checked against the source
  documents before it is reported.
- Only printed coordinates are used. The 1,584 ungeocoded lines are excluded
  from every count.


## Senate second-reading title comparison

Open `web/dpwh-titles.html` from the DPWH hub for side-by-side titles,
whole-peso amounts and source references. Regenerate the DPWH Annex A-5
snapshot from the repository root.

```sh
python3 Senate_report_data/scripts/extract_annex_a4.py --second-reading
```

Annex A-5 retains House Bill 10858 as the printed baseline. The extractor
reuses the SCR Annex A-4 parser with A-5 column positions and checks row
arithmetic. The title comparison links A-5 through the shared House title
and amount, using the cited page and office where available. It also
uses unique Senate title evidence for insertions absent from the House
baseline. Unlinked rows remain searchable with their Annex A-5 page.
A blank Senate column indicates an absent link to a printed annex row.
The annex project subtotals cover listed rows, while the printed department
total includes the full budget.
The snapshot retains office and region subtotal exceptions for review where
the projects assigned to a heading do not reconcile to its printed changes.


## House to Senate second-reading summary

Open `web/dpwh-summary.html` from the DPWH hub. The table uses the
BetterGov status vocabulary and compares local records with the published
status counts. The local project breakdown covers Annex A-5's Operations
section. Cuts to zero take precedence, then changes in funding, then
renames and explicitly unchanged titles. The status table includes SCR
and vs SCR columns and a totals footer. Annex A-4 is amendments-only, so
rows without an SCR amount carry the House figure for SCR / vs SCR; the
small coverage count under SCR is how many rows actually appear in A-4.
The NEP totals and deltas use linked NEP amounts and show coverage where
incomplete.

A **PAP totals as printed** section groups the 44 leaf PAP categories
(BIP Access Roads, BIP Multi-Purpose Buildings, Flood Mitigation, Water
Supply System, …) under their five Operations components, with House /
SCR / Senate / vs House / vs SCR / PDF page columns. Only leaf PAPs —
headings whose names appear as project rows — are listed; parent
sub-program headings that roll up child PAPs are excluded, so each PAP
counts exactly once. Component subtotals add the sub-program residual
(e.g. ₱2.64B under Convergence) to the leaf sum, so they equal the printed
component totals and the Operations footer tallies exactly with the
Program totals section on House and Senate. SCR pesos prefer linked Annex
A-4 rows with the same PAP name (`scrTotalsByProgram`); when A-4 omits the
PAP, the House amount is carried forward so vs SCR is not inflated.

The Operations control on page 6 prints ₱587,075,661,000 for the House
and ₱563,000,064,790 for the Senate. Both match BetterGov's second-reading
summary. The public PDF and local Annex A-5 have identical SHA-256 hashes.
The 9,984 locally extracted Operations rows reconcile to the printed
net change. The balance outside those listed rows is ₱299,922,306,000
in both stages. The audited local untouched count differs by one, while
its amount now reconciles to the published figure.

BetterGov identifies 23 NEP restorations. Each pairing was corroborated
against unique local source records using the title, page and amount
from each stage. The restoration rows total ₱5.43 billion in the Senate.
The other 1,066 Senate-funded additions total ₱51,508,452,540, matching
the published figures. A restoration link can include a revised project
description. Published status counts can differ from the local extraction.

The reference file is generated from BetterGov's
[second-reading summary](https://budget-assets.bettergov.ph/senate/2027/r2/dpwh/summary.json)
and [project comparison](https://budget-assets.bettergov.ph/senate/2027/compare/dpwh/projects.parquet).
Download both inputs, then run the corroboration script with their local paths.

```sh
python3 Senate_report_data/scripts/corroborate_dpwh_second_reading.py summary.json projects.parquet
```


### Count reconciliation against BetterGov

- **Annex A-5 pages 129 and 230–231.** The same printed Operations net change
  comes from 9,984 local allocation rows and 9,982 BetterGov records.
  For the Guagua drainage road, the annex shows a ₱12M House line raised to
  ₱24M and another ₱12M line cut to zero. BetterGov groups both as ₱24M
  unchanged. For the Poblacion West building in Taysan, the annex shows a
  ₱15M cut and a ₱10M rename. BetterGov groups both into a single reduction
  from ₱25M to ₱10M. These two groups account for the category differences
  across Removed, Reduced, Raised, Renamed and Listed, unchanged.
- **Untouched.** Six House cuts totaling ₱281M were corroborated using House
  and A-5 title, page and amount evidence from the reference. Three of those
  also had corroborated SCR rows that the title view now displays on their
  House chain. The two identical Guagua House rows are covered together by
  the ₱24M A-5 group. The local untouched list drops from 7,388 to 7,380 and
  reconciles to BetterGov's ₱299,922,306,000. The one-record difference is
  Banga Pantar, Marantao. The House ledger has two ₱75M lines and BetterGov
  shows one ₱150M line.
- **NEP only.** The local count is 1,317 versus BetterGov's 1,318. The extra
  ₱114M BetterGov record is the Nagerong road in Lazi, Siquijor, NEP page 447.
  The local comparison links it to the ₱85M House row on page 434 and flags
  the link for scope review because both segment limits changed. BetterGov
  leaves the records separate. The existing local link remains a review item.


## Foreign assisted projects

Open `web/dpwh-foreign-assisted.html` from the DPWH hub or section navigation.
The tab lists the 29 House foreign-assisted project allocations with House,
SCR and second-reading amounts, differences against each baseline, and PDF
source links. It reuses the title comparison's project links. An absent
Senate annex entry carries the House amount forward. The amounts cover the
FY2027 allocation for each project.
