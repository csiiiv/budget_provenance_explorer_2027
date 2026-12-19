# LGU FMR proposal shapes

Local copy of the GEOAGRI / LGU FMR proposal shapefile export
(`LGU FMR PROPOSALS_11062026`, Drive drop dated 2026-11-06).

**Not committed** (~10 GB raw). Rebuild from the six Drive split zips in
`~/Downloads/`:

```bash
OUT=DA_FMR_DATA/lgu_fmr_proposal_shapes
mkdir -p "$OUT"
for z in ~/Downloads/LGU\ FMR\ PROPOSALS_11062026-20261126T154927Z-1-00{1,2,3,4,5,6}.zip; do
  unzip -n -q "$z" -d "$OUT"
done
# CAR nested zip (Line.shp missing from split):
unzip -n -q "$OUT/LGU FMR PROPOSALS_11062026/1-CAR/"*.zip \
  -d "$OUT/LGU FMR PROPOSALS_11062026/1-CAR"
```

Layout after extract: `LGU FMR PROPOSALS_11062026/<region>/fmr_profile_flip (*)/fmr_profile_flipLine.{shp,shx,dbf,prj}`.

NIR ships an empty placeholder shapefile (see its README).

**CAR note:** this export’s CAR Line layer is ~3.7 GB (earlier tooling saw
~1.2 GB). The `.shp` header stored a bad file-length field (classic >2 GiB /
wrong-unit bug). Fix in place, then tile:

```bash
python3 other-analysis/scripts/repair_shapefile_header.py --all-lgu
python3 other-analysis/scripts/build_lgu_proposal_tiles.py --refresh
```

Web tile pyramid:

```bash
python3 other-analysis/scripts/build_lgu_proposal_tiles.py --refresh
# or one region first:
python3 other-analysis/scripts/build_lgu_proposal_tiles.py --region '5-REGION IV-A' --refresh
```

→ `web/public/data/fmr/lgu_proposals/tiles/{10|11}/…`

### Chain-linked GEOAGRI layer

Run from the repository root with Node 20+, PyShp, Shapely 2.1+ and pyproj
installed. Build the national z11 tiles first. To rerun matching and validate
both zoom levels, run these commands in order.

```bash
python3 other-analysis/scripts/match_fmr_chains.py
python3 other-analysis/scripts/build_fmr_web_tiles.py
python3 other-analysis/scripts/review_fmr_matches.py
```

The matcher uses the same annex attachments as the explorer, including
standalone additions. It scores funded stage rows separately against the
deduplicated z11 multipart lines and cached API roads. It skips invalid or
zero-length geometry. Distances are approximate because tiles simplify GPS
traces. With endpoints, the matcher searches nationally for candidates near
both points. It falls back to the parsed province or a national scan if the
province is unknown. It uses v2 scoring, excludes far vetoes and records the
best hit at 1.15 (possible) or 1.4 (strong). Equal scores favor the lower ID.

Review `other-analysis/data/geoagri_stage_review.csv` for individual stage
scores. SCR copy rows represent standalone records whose committee evidence
also appears on a House chain. DA original records show pre-cut amounts.
Do not sum these rows as appropriations. The green tiles use the highest
score per chain and proposal, with later stages winning ties. The popup lists
all supporting stages. Earlier links absent from the rerun remain labeled
separately and are listed in `geoagri_historical_only.csv`.

The builder joins `web/public/data/fmr/projects.json` to the existing control
number, House and NEP maps in `other-analysis/data/geoagri_fmr_geometry.json`.
Control numbers include DA Nov 5, DA Nov 12 and linked DA revisions. For each
distinct chain and proposal pair, the first matching map in that order supplies
the tier and score. No fuzzy matching runs during tiling.

The builder reads the local line whose DBF `id` equals the matched `pid`.
The November export covers 480 of the original 499 linked proposals. The other 19 retain
cached API geometry and are listed in `web/public/data/fmr/geoagri/tiles.json`
under `fallback_pids`. Green tiles use zooms 8 and 9. The teal layer includes
linked roads too. Its November build counts 37,741 input features, of which
37,660 have a tile inside the geographic bounds at each zoom. The 81 omitted
features account for 162 skips across the two zooms.
