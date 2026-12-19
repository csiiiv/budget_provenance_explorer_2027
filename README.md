# FY2027 budget provenance explorers

Explore how Farm-to-Market Roads (FMR), National Irrigation Administration
(NIA), and Department of Public Works and Highways (DPWH) budget items changed
across the Philippine FY2027 budget process. The three explorers share a
React/Vite app and use program-specific data exports.

## Run locally

Run these commands from this folder. Use Node.js 22 or newer and npm.

```sh
npm --prefix web ci
npm --prefix web run dev
```

| Program | Local URL | Evidence and matching |
| --- | --- | --- |
| Explorers home | http://localhost:5180/ | Landing page for the three program explorers |
| FMR overview | http://localhost:5180/FMR.html | Landing page for the FMR analysis tools |
| FMR provenance | http://localhost:5180/FMR-provenance.html | [Budget-chain & suite notes](docs/fmr_budget_chain_web.md) · [Matching edge cases](docs/fmr_budget_chain_edge_cases.md) |
| FMR budget change summary | http://localhost:5180/FMR-summary.html | [Summary notes](docs/fmr_budget_change_summary.md) · House → Senate second reading with BetterGov and DA corroboration |
| FMR titles | http://localhost:5180/FMR-titles.html | Side-by-side titles across NEP · House · DA drafts · Senate |
| FMR coordinate coverage | http://localhost:5180/FMR-coordinates.html | Funding vs. coordinate evidence, regional gaps, and CSV export |
| FMR map | http://localhost:5180/FMR_map.html | Funded road endpoints and stage-to-stage coordinate revisions on an interactive map |
| FMR validation reports | http://localhost:5180/FMR_docs.html | DA ANNEX C validation reports cross-checked against FMR chains |
| NIA overview | http://localhost:5180/nia.html | Landing page for the NIA analysis tools |
| NIA provenance | http://localhost:5180/nia-provenance.html | [Explorer notes](docs/nia_provenance_explorer.md) · [Workbook review evidence](docs/nia_review_data_sources.md) |
| NIA budget change summary | http://localhost:5180/nia-summary.html | [Summary notes](docs/nia_budget_change_summary.md) · House → Senate second reading with BetterGov and NIA corroboration |
| NIA titles | http://localhost:5180/nia-titles.html | Side-by-side titles across NEP · House · workbooks · Senate |
| NIA document coverage | http://localhost:5180/nia-documents.html | Workbook-level POW/picture coverage, regional breakdowns, package matching, CSV exports |
| NIA second-reading documents | http://localhost:5180/nia-second-reading-documents.html | Funded Annex A-4 rows with POW/picture flags transferred through hearing-workbook IDs |
| NIA coordinate coverage | http://localhost:5180/nia-coordinates.html | Senate funding vs. coordinate evidence, exceptions, regional breakdown and CSV |
| NIA map | http://localhost:5180/nia_map.html | Workbook site coordinates on an interactive map |
| DPWH | http://localhost:5180/dpwh.html | [Explorer notes](docs/dpwh_provenance_explorer.md) |
| DPWH MPBs in subdivisions | http://localhost:5180/dpwh-mpb-subdivisions.html | [Explorer notes](docs/dpwh_provenance_explorer.md#mpbs-in-residential-subdivisions) · Senate-kept MPBs with printed coordinates placed against OSM residential outlines |

Read the methodology and download the original guides at
http://localhost:5180/about.html.

Build the explorer pages and About page with `npm --prefix web run build`. Serve
`web/dist/` as a static site at the host root, or run
`npm --prefix web run preview` locally.

### GitHub Pages

Pushes to `main` that touch `web/` (or the deploy workflow) build `web/dist/`
and publish it via GitHub Pages. After the first successful run, the site is
at `https://csiiiv.github.io/budget_provenance_explorer_2027/` (landing hub,
`FMR.html`, `nia.html`, `nia-provenance.html`, `nia-titles.html`, `nia-documents.html`, `nia-second-reading-documents.html`, `nia-coordinates.html`, `nia_map.html`, `dpwh.html`). The Vite `base`
is `./` so asset paths work under the project-pages subpath.

## Regenerate explorer data

The three exporters run with Python 3.12 and its standard library. The
bundled data under `web/public/data/` lets you build the frontend before
running them.

```sh
python3 data_formalization/scripts/export_web.py --program fmr
python3 data_formalization/scripts/export_fmr_docs.py
python3 data_formalization/scripts/export_nia_web.py
python3 data_formalization/scripts/export_dpwh_web.py
npm --prefix web run build
```

The DPWH MPB subdivision page needs an OSM extract. Download
`philippines-latest.osm.pbf` from Geofabrik (not committed), then run the
candidate extractor (pyosmium and shapely) and the MPB join:

```sh
python3 analysis/builders/osm_subdivision_candidates.py --pbf path/to/philippines-latest.osm.pbf
python3 analysis/builders/dpwh_mpb_subdivisions.py
```

FMR and NIA also export downloadable CSVs, full JSON and SHA-256 checksums
under `web/public/data/export/`. DPWH publishes its browser bundle as
`web/public/data/dpwh.json`. The FMR validation-report cross-check writes
`web/public/data/fmr-docs.json` (requires the validation-report PDFs under
`DA_FMR_DATA/VALIDATION_REPORTS/`; uses pdfplumber when available and falls
back to filename-only matching for image-only scans).

## Evidence and source layout

- `data_formalization/` holds the three ledgers, lineage manifests and
  registry, web exporters, and ledger tooling. Registry nodes are scoped to
  the included programs and their shared Senate import.
- `analysis/`, `analysis-nia/`, and `other-analysis/` hold the retained
  project snapshots, workbenches, comparison data, and review evidence.
- `Senate_report_data/`, `NIA_DATA/`, `DA_FMR_DATA/`, the House and NEP PDF
  folders, and `dpwh_HGAB_REVIEW_SET/` hold source documents and supporting
  evidence. `PSGC2LEG/` supplies the FMR locality lookup.
- The [DPWH, NIA and FMR document flag methodology](docs/infrastructure_document_flag_methodology.md) explains the red, orange, yellow and green assessments, source attribution, and snapshot timing.
- The [build guide](docs/provenance_explorer_build_guide.md),
  [chaining guide](docs/provenance_chaining_considerations.md),
  [UI/UX guide](docs/provenance_explorer_ui_ux.md), and
  [Drive drops guide](docs/drive_drops.md) describe shared conventions.

### Not in git (no LFS)

To keep the repository lean, large source and derived artifacts are
gitignored rather than stored with Git LFS:

- `NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES/` — the 8.2G PBC
  Program of Works drop. Its inventory and project attribution live in
  `analysis-nia/data/program_of_works/pow_review_availability.json`; the
  upstream folder is the
  [PBC Google Drive](https://drive.google.com/drive/u/0/folders/1orH0hcmtfTuYRz4qdOBXwcYhIKk1Yt-m)
  ([POW FOR REVIEW subfolder](https://drive.google.com/drive/u/0/folders/1g7d3hQXSGi7nbnNMPLIAxtUE77A8u0NA)).
- `DA_FMR_DATA/VALIDATION_REPORTS/` — the 2.2G DA validation-report drop.
  Its inventory lives in `web/public/data/fmr-docs.json`; the upstream
  folder is
  [REVISED NEP 2027 - VALIDATION REPORTS](https://drive.google.com/drive/folders/1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_?usp=sharing).
- `BICAM/FMR/data/VAL_LINKS_MIRROR/` — the 1.3G mirror of the 341 novel
  validation reports referenced only by the DA-signed BICAM reference
  (`FROM TO FMR 2027.xlsx`); re-download with
  `BICAM/FMR/scripts/mirror_bicam_val_links.py --download`. Its manifest
  (`bicam_val_links_manifest.json`, committed) records every referenced
  Drive id.
- House bill PDFs, the 72M OCR'd NEP volume, the DPWH review-set CSVs, the
  80M DPWH ledger, and a handful of >20M derived JSON/CSV bundles — see
  `.gitignore` for the full list; each is re-acquirable upstream or
  regenerable with the exporters in this repo.

### Refresh Drive drops

The support-document drops are public Drive folders and can be re-acquired
and checked for updates without authentication. From the repository root:

```sh
python3 scripts/fmr_validation_reports_drive.py --manifest   # FMR validation reports
python3 scripts/fmr_validation_reports_drive.py --reconcile
python3 scripts/nia_pbc_drive.py --drop pow --manifest       # NIA POW FOR REVIEW
python3 scripts/nia_pbc_drive.py --drop pow --folders        # package Drive-folder map for coverage UIs
python3 scripts/nia_pbc_drive.py --drop pbc --manifest       # NIA PBC parent folder
python3 scripts/nia_pbc_drive.py --drop pow --reconcile
python3 BICAM/FMR/scripts/mirror_bicam_val_links.py --probe    # BICAM val reports (DA reference)
python3 BICAM/FMR/scripts/mirror_bicam_val_links.py --download
```

Each script records the upstream tree (paths, Drive ids, sizes,
last-modified) into a deterministic JSON manifest next to the local mirror,
compares it against the mirror (exact path → normalized basename →
alphanumeric key, with fuzzy pairs suggested for review), and can download
new or changed files with `--download`. The DPWH amendment workbooks have
their own Drive downloader under `update_oo2_dpwh/oo2/scripts/`.

The standalone build starts from retained snapshots. Upstream extraction
and ledger maintenance scripts are included for reference. Historical
pipeline commands can require additional original-repository inputs,
including the PSGC geometry submodule for NIA boundary work, and Python
packages such as openpyxl, PyMuPDF, and pdfplumber.

The copy uses the source working tree, including local edits. Lineage
verification currently reports four inherited hash mismatches for the two
FMR DA draft extracts and the raw and mapped Senate Annex A-4 snapshots.
The registry retains the original recorded hashes.

## Browser smoke checks

After building, install Playwright 1.55.0 in your Python environment.
The checks use Google Chrome at `/usr/bin/google-chrome` when available.
Otherwise install Chromium with `python3 -m playwright install chromium`.

```sh
python3 web/check_smoke.py
python3 web/check_dpwh_smoke.py
```
