# OO1 road and bridge amendment documents

The OO1 viewer shows the amendment titles and amounts, workbook justifications, Drive files, and links to House and HGAB records. Open **OO1 amendment documents** from the DPWH overview. [OO1 viewer entry point](../../web/dpwh-oo1-documents.html) · [OO1 workbook](../oo1/OO1%20with%20supporting%20docs.xlsx) · [OO1 inventory](../oo1/drive_reference_inventory.json)

## Workbook and supporting files

The 12 project rows reference four Drive folders. The Daang Maharlika B3-A and B3-B packages each share a folder and justification with their bridge rows. The inventory retains the source cells and reports document coverage at the folder level. The four folders contain 31 unique files.

Each folder has a BP 202, Program of Work, certificate of implementability, and geotagged photos. The Agana file named `PDC-Agana_Bridge.jpg` is a provincial governor’s no-objection certification. The Ortigas geotag packet contains photos and map plots and appears in both categories. [Content review notes](../oo1/document_type_evidence.json)

The extracted `oo1/downloads/` directory includes all 14 files from the B3-A and B3-B ZIPs, verified byte-for-byte, plus 17 files from the Ortigas and Agana folders. The original two ZIPs are optional backups once the extracted files are available. Keep `downloads/` next to `drive_reference_inventory.json` so the file paths resolve. [OO1 archive](https://drive.google.com/file/d/1AuE7TEVkaNwzux6eNMfbV9uUsEB9u2CZ/view) · [OO1 Drive folder](https://drive.google.com/drive/folders/1urwCt1vOlYPay7WBKqER-P7BUF3ICs9u)

## Read the provenance references

OO1 matches House records by exact title and amount. Where the worksheet gives a different title in column A, the cross-check also tries that title with the same amount and records the match basis. Each row has a matched House chain and a traceable HGAB review ID. The linked Annex A-4 records show seven cuts to zero. Five rows have no linked Annex A-4 record.

The matched House chains have no direct NEP link. The Mauca Bridge row lists NEP source `p336:r21` as a same-bridge-code candidate with a different amount. Its match basis is separate from the House and HGAB references. [NEP source extract](../../analysis/data/nep_2027_source_projects.json) · [HGAB review set](../../dpwh_HGAB_REVIEW_SET/house-bill-2027-dpwh-projects.csv)

## Refresh the inventory

Use the Python environment described in the [Drive downloader guide](drive-downloader.md). Run from the repository root.

```bash
python update_oo2_dpwh/oo1/scripts/build_oo1_inventory.py
```

The script reuses completed local downloads or local Andaya package ZIPs when available and retrieves remaining files from Drive as needed. Use `--inventory-only` to rebuild from local archives and downloads without network requests. Local ZIPs and downloaded files are excluded from version control. [OO1 inventory script](../oo1/scripts/build_oo1_inventory.py)
