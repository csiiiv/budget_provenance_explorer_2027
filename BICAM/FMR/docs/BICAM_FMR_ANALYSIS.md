# BICAM FMR annex — difference analysis and stage plan (FY2027)

**Inputs**

| File | Notes |
|---|---|
| `BICAM/FMR/data/FMR FY 2027.pdf` | 133 pp, scanned (no text layer), 47.3 MB, iLovePDF output, ModDate 2026-12-16. Landscape two-sided amendment schedule. Signed on p. 133 by the DA Secretary. |
| `BICAM/FMR/data/2027 Farm-to-Market Roads _ Budget Database.xlsx` | Validated companion transcription: 1,417 detail lines, From/Increase/Decrease/To amounts + both descriptions w/ coordinates. `Checks` sheet reconciles all 16 regional rollups **and** the national control with **zero gaps**. |
| `BICAM/FMR/data/FROM TO FMR 2027.xlsx` | **Official DA reference** (added 2026-12-19): same 1,417 lines and identical amounts, approved and signed by DA Secretary Francisco P. Tiu Laurel, Jr. (GRAND TOTAL + signature block, rows 1525–1534). Adds a `VALIDATION REPORT` column whose cells carry 894 live Google Drive hyperlinks (see below). |

## What the document is

The annex prints, per line: a **FROM** side (description + amount), **INCREASE**, **DECREASE**, and a **TO** side (description + amount) — the conference-committee reconcile format. National control (p. 1, repeated p. 133):

```
FROM 19,628,100,000 + 7,632,512,500 − 9,817,055,500 = TO 17,443,557,000
```

The FROM total is **exactly the House GAB** (HB 10858 Vol I-B FMR annex total, ₱19,628,100,000) — not the Senate version (₱16.16B). So the document reconciles **House → BICAM**, with the TO side being the bicam-approved list. It is DA-signed (transmittal), pages 1–133, regions I…XIII in order.

## Stage ladder after adding BICAM

| Stage | Amount (₱) | Source |
|---|---|---|
| NEP | 16,000,000,000 | dbm-other-nep-line-data/FMR.pdf |
| House GAB (Vol I-B) | 19,628,100,000 | HB_BUDGET Vol I-B pp 667–726 |
| Senate CR Annex A-1 | 16,000,000,000 | Senate_report_data |
| Senate second reading | 16,160,000,000 | senate_2nd_reading Annex A-1 |
| **BICAM (TO column)** | **17,443,557,000** | this annex |

- BICAM vs House: **−2,184,543,000**
- BICAM vs Senate 2R: **+1,283,557,000** (BICAM restored more than it cut relative to the Senate)
- BICAM vs NEP: +1,443,557,000

## Line-level differences (exact title+amount joins, preliminary)

From-side rows: **964 with From amounts — exactly our House-bill project count**; 865/964 match our House snapshot exactly (863/964 against the 2R annex's hb-side cells; the gap is OCR spelling variance, e.g. `Consruction`, `Bray.` for `Brgy.`).

XLSX `Budget change` categories over 1,417 lines: Same amount 528 · Decrease 433 · Increase 361 · No amount shown 95 (lines with dashes in all amount columns).

| Movement | Count | ₱ | Reading |
|---|---|---|---|
| From+To, same amount | 528 | — | line kept (carried from House through bicam) |
| From+To, repriced | 6 | — | only 6 inlined amount changes; 2 look like digit repairs (15,757,500→15,758,000; 17,712,500→17,712,000) |
| BICAM cut (From, no To) | 430 | 9,775,680,000 | 333 of these the Senate 2R had already cut to zero; ~97 are BICAM-specific cuts of Senate-funded lines |
| BICAM insertion (To, no From) | 358 | 7,597,512,000 | 243 match Senate-2R insertions (title+amt); 59 are exact NEP (title,amount) reinstatements (House-dropped NEP roads, incl. the delete+insert rename pattern, e.g. San Vicente–Limbauan 30M cut → Limbauan 40M insert) |
| Restored after Senate cut | 182 | 3,110,712,000 | From+To rows where Senate 2R sv=0 but BICAM To>0 |

(Senate insertion total in 2R annex was ₱8,545,092,000 — BICAM kept ~₱7.6B of insertions and dropped ~₱0.95B.)

Reading: **the House insertions survived bicam largely intact, while the Senate's cuts were partially rolled back** — consistent with a conference compromise that lands between the chambers (+1.28B above Senate, −2.18B below House).

## Current source and validation workflow

The Budget Database XLSX is the primary source. Use the Database sheet for detail and Checks for controls. The PDF is supporting evidence. Never replace workbook values automatically with OCR. The preliminary comparisons above describe earlier exploratory joins.

Run the scripts in BICAM/FMR/scripts in this order.

1. `build_bicam_fmr_snapshot.py` validates workbook arithmetic, IDs and regional and national totals. Add `--check` for a read-only run. The snapshot records source hashes, worksheet row numbers and PDF pages.
2. `extract_bicam_val_links.py` extracts the validation-report hyperlinks from the official DA reference and joins them to the snapshot lines (region+position). Add `--check` for a read-only run.
3. `map_bicam_fmr.py` infers links across stages, overlaying the cleaner DA-reference titles. These links require separate reconciliation.
4. `mirror_bicam_val_links.py --probe|--download` mirrors the novel validation reports referenced only by the DA reference into `data/VAL_LINKS_MIRROR/` with a manifest.
5. `export_bicam_web.py` exports the mapped rows, workbook references and validation links.

The local OCR comparison checks ordered nonzero amounts in each of four columns on all 133 pages, including repeated amounts and headings. It does not verify title alignment, empty rows or coordinates. Inspect `summary.ocr_crosscheck_notes` for page discrepancies and `data/derived/bicam_fmr_review.csv` for locality and coordinate flags. Coordinate checks use a broad bounding box and simple decimal pairs. Sections, nonstandard separators and longitude-first pairs may be valid.

## Direct scan checks on 2026-12-18

The PDF confirms all six inline changes.

| Line | From PHP | Change PHP | To PHP |
|---|---:|---:|---:|
| 019-09 | 20,000,000 | +5,000,000 | 25,000,000 |
| 039-10 | 15,757,500 | +500 | 15,758,000 |
| 042-08 | 17,712,500 | −500 | 17,712,000 |
| 056-10 | 70,000,000 | +30,000,000 | 100,000,000 |
| 071-02 | 50,000,000 | −28,000,000 | 22,000,000 |
| 086-04 | 25,000,000 | −13,375,000 | 11,625,000 |

Region XII starts at the bottom of page 122. Its first detail line is on page 123.
Line 002-07 prints only START on the TO side. Keep END blank unless another source documents it.

The dated review workbook [BICAM-FMR-review.xlsx](../data/derived/BICAM-FMR-review.xlsx) separates these verified lines from open checks. The generated CSV retains all screening flags, including 002-07. Record decisions in the workbook so rerunning the builder preserves them.

## Official DA reference: FROM TO FMR 2027.xlsx (checked 2026-12-19)

The new official reference reprints the annex as FROM/TO sides with the same
1,417 lines. Validation against our snapshot and the Budget Database:

- **Arithmetic**: every line satisfies FROM + INCREASE + DECREASE = TO; all 16
  regional rollups and the national control (19,628,100,000 → 17,443,557,000)
  tie exactly.
- **Line identity**: positional join by region matches all 1,417 lines with
  **zero amount divergences** (region labels differ only as `IVA`/`IV-A`).
- **Titles are cleaner than the OCR transcription**: fixes `Bray.`→`Brgy.`,
  `Nifio`→`Niño`, proper `ñ` (Samariñana), and inlines START/END coordinates
  on 963 TO sides. The mapper overlays these titles
  (`map_bicam_fmr.py` → `title_overlaid_from_da_reference`), which converts
  ~50 false `renamed` deltas into `kept` (494→544 kept, 181→132 renamed).

### Validation-report links

The `VALIDATION REPORT` column carries 894 live hyperlinks (URLs live on the
cells, not in the text):

| Kind | Count | Notes |
|---|---:|---|
| Drive file links | 883 | 876 distinct ids; 7 shared by two rows each |
| Drive folder links | 6 | per-project folders named after the road |
| Google Docs links | 4 | Region V / Sorsogon documents |
| auto-detected bad domain | 1 | row 1326 `http://tignapoloan/` — Excel hyperlinked the road name |
| claims without link | 3 | rows 219, 317, 393 — "Please see attached file" but no URL |

Coverage: **889 of 892 funded (TO>0) lines — 99.7%**. Links attach to the TO
side only (kept 533/535, inserts 362/428); cut lines carry none. Row 885
carries a substantive status note: "Already Concreted by LGU".

Cross-joins to prior inventories: 539 ids in the REVISED NEP validation drop
manifest, 472 in the fmr-docs bundle, 518 in the post-senate-2R workbook.
**340 file ids are novel** — new reports DA attached for the bicam-approved
list, concentrated in R2 (95), R3 (57), R4A (37), R5 (23).

Run `extract_bicam_val_links.py` to rebuild
[derived/bicam_val_links.json](../data/derived/bicam_val_links.json) (JSON +
review CSV), `mirror_bicam_val_links.py --probe|--download` to mirror the
novel reports into `data/VAL_LINKS_MIRROR/`, and `export_bicam_web.py` to
push links into the web bundle (rows carry `validation_report`; the
FMR-bicam page shows a Report column and a coverage KPI).
