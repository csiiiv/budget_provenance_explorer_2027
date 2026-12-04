# JSON inventory and downloaded files

The inventory describes workbook rows, their supporting files, and linked budget records. A row can exist without a Drive URL or a written justification. Rows that share a folder can each carry their own project title, amount, and provenance references. [Drive reference inventory](../oo2/drive_reference_inventory.json)

## Workbook records

| Field | Meaning |
| --- | --- |
| `references` | Rows from the primary workbook. |
| `supplemental_references` | Rows from the supplemental workbook, including assessment rows. A `primary_match` identifies the related primary sheet and row and records the basis for that link. |
| `workbook`, `sheet`, `row`, `cell` | Source workbook, sheet, project row, and Drive reference cell for a record. |
| `project_title`, `from`, `to_amount` | Workbook project title, preceding item when supplied, and proposed amount in pesos. |
| `justification`, `justification_cell` | Workbook justification text and its source cell. A blank cell appears as a null value. |
| `supporting_docs_note`, `remarks` | Documentary notes and remarks supplied by the workbook. |
| `url`, `kind`, `drive_id` | Source URL and the extracted Drive resource type and ID. |
| `status`, `directory`, `files`, `errors` | Download outcome and the paths, sizes, or errors available for that resource. |
| `dpwh_provenance` | House candidates, available HGAB and NEP records, Senate action, and match evidence. |

The top-level `reference_count` counts link entries in the primary workbook, and `unique_drive_resources` counts distinct primary Drive resources. When present, `supplemental_summary` includes per-sheet row counts and a distinct resource count across both workbooks. For a unique downloaded-file count, deduplicate entries by `files[].path`.

## Locate downloaded files

Resolve `files[].path` relative to the directory containing the inventory. The default inventory sits beside `downloads/`. Completed resources use directories such as `downloads/folder-<drive-id>/`. An incomplete folder can have files in a directory ending in `.partial`. Distinct Drive files with the same name within a folder can have their IDs appended to the local names.

| Status | Meaning |
| --- | --- |
| `downloaded` | The files listed for a resource were retrieved. |
| `empty_folder` | The retrieved folder contained no files. |
| `partial` | Some files are available and the folder is incomplete. |
| `failed` | The download failed and no local files were inventoried for that resource. |
| `pending` | The resource has yet to download. |
| `no_reference` | The workbook cell has no Drive reference. |
| `unsupported_reference` | The cell has content the downloader could not resolve to a Drive resource. |

The repository excludes the downloaded files from version control. To share a copy with the files, keep the inventory and its `downloads/` directory together so that the relative paths continue to resolve. [Downloader guide](drive-downloader.md)

The shared Drive folder contains `downloads_oo2.7z`. Extract the archive alongside `drive_reference_inventory.json` so that its `downloads/` directory sits at the same level as the JSON. [OO2 archive](https://drive.google.com/file/d/1z2FjTQM4lyf1uNzDnZLb_R68nRodscVn/view) · [OO2 Drive folder](https://drive.google.com/drive/folders/1UlWkGjgTQRpg20pFNhfDNubpulyrlp5X)

## Interpret document coverage

The five key types used by the viewer are Program of Work, BP 202, development council endorsement, geotagged photos, and certificate of implementability. Coverage uses filenames, folder labels, and recorded content checks. One file can contribute to more than one type. A missing flag indicates that the inventory identified no matching file. An unavailable folder has unknown coverage.

Where present, `files[].document_type_evidence` records the reviewed category and supporting note. It can also flag differences between the workbook and the file, such as station limits. Evidence is applied to the recorded path and file size. HGAB flags describe the HGAB review set, which has its own file coverage. [Document-type evidence](../oo2/document_type_evidence.json)

## Trace a budget record

In the amendment viewers, select a chain ID to open its project drawer in place. PDF page references open BetterGov previews at the cited page.

- **Amended-project candidates** are stored under `dpwh_provenance.amended_project.candidates[]`. The match status distinguishes an exact House title and amount match from title-only matches and reviewed or crosswalk candidates.
- **Prior-project references** can appear under `dpwh_provenance.workbook_from_nep.matches[]` for exact workbook FROM-title matches. A different House chain selected by the crosswalk can appear under `dpwh_provenance.csv_match.reference`.
- **Senate status** comes from the linked Annex A-4 evidence. The supplemental workbook records which rows its author listed. A missing Annex A-4 link leaves the Senate outcome unconfirmed in this cross-check.

A provenance reference carries `chain_id` and may include `nep.id` or `hgab.hgab_id`. A direct FROM-title match carries its NEP source ID in `id`. Look up NEP IDs against `projects[].source_id` in the extract to find the PDF page. Look up HGAB IDs against `hgab_id` in the review data to find the reviewer URL in `reviewer_page`. [NEP source extract](../../analysis/data/nep_2027_source_projects.json) · [HGAB review set](../../dpwh_HGAB_REVIEW_SET/house-bill-2027-dpwh-projects.csv) · [DPWH provenance bundle](../../web/public/data/dpwh.json)

The separate lump-sum cross-check stores `nep_source_id` and `hgab_id` alongside `chain_id` in `items[].chains[]` and uses the same BetterGov source IDs. See [the lump-sum guide](lump-sum-crosscheck.md) for its structure and tally findings. [Lump-sum cross-check](../lump_sum/lump_sum_crosscheck.json)

## Read the workbook match CSV

[oo2_match_to_dpwh.csv](../oo2/oo2_match_to_dpwh.csv) records how each of the 70 OO2 amendment workbook rows was matched to a House chain: the match basis (`from`, `title`, or `from+amount`), the fuzzy match score, the matched House title, the chain ID, and the Senate outcome with the chain's key-document bucket. The cross-check script verifies each CSV row against the tracker before reusing it, so a workbook row whose title or amount no longer agrees is reported as a mismatch rather than silently reused.

## Refresh source references

Run these commands from the repository root. The first refreshes provenance fields in the existing Drive inventory. The second and third regenerate the lump-sum cross-check and its parsed annexes.

```bash
python3 update_oo2_dpwh/oo2/scripts/crosscheck_dpwh_provenance.py
python3 update_oo2_dpwh/lump_sum/scripts/build_lump_sum_crosscheck.py
python3 update_oo2_dpwh/lump_sum/scripts/build_lump_sum_annexes.py
```

[Provenance cross-check script](../oo2/scripts/crosscheck_dpwh_provenance.py) · [Lump-sum generator](../lump_sum/scripts/build_lump_sum_crosscheck.py) · [Annex parser](../lump_sum/scripts/build_lump_sum_annexes.py)
