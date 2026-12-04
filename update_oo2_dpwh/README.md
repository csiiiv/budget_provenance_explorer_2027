# FY2027 DPWH amendment and lump-sum records

This directory contains the workbook inventories for the OO1 and OO2 amendments and a separate cross-check of the DPWH lump-sum requests. The viewers bring together project justifications, supporting documents, and linked NEP, House, HGAB, and Senate records. Select a chain ID to open its project drawer in place. PDF references open the cited pages in the BetterGov-hosted source documents. [Live DPWH overview](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh.html)

## Data and viewers

| Dataset | What it covers | Data and viewer |
| --- | --- | --- |
| OO1 road and bridge amendments | 12 workbook rows and 31 supporting files across four Drive folders. Includes the shared Daang Maharlika package folders, Ortigas sidewalk improvement, and Agana Bridge. | [Workbook](oo1/OO1%20with%20supporting%20docs.xlsx) · [JSON inventory](oo1/drive_reference_inventory.json) · [Document evidence](oo1/document_type_evidence.json) · [OO1 viewer](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh-oo1-documents.html) |
| OO2 amendments | Original and supplemental workbook rows, including assessment entries. The inventory contains 673 supporting files and preserves each workbook’s justification and source cell. | [Original workbook](oo2/OO2%20amendments.xlsx) · [Supplemental workbook](oo2/AMENDMENT%20OO2A%20-%20deleted%20in%20SV.xlsx) · [JSON inventory](oo2/drive_reference_inventory.json) · [Document evidence](oo2/document_type_evidence.json) · [OO2 viewer](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh-oo2-documents.html) |
| Lump-sum requests | 11 requests compared against 30 matched House chains, with NEP and HGAB source IDs and the available Senate references. The annex JSON covers Ligtas Pinoy Centers, road safety sites, and EV charging stations. | [Cross-check JSON](lump_sum/lump_sum_crosscheck.json) · [Annex JSON](lump_sum/lump_sum_annexes.json) · [Lump-sum viewer](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh-lump-sum.html) |

## Download supporting documents

| Dataset | Shared archive | Extract into |
| --- | --- | --- |
| OO1 | [downloads_oo1.7z](https://drive.google.com/file/d/1AuE7TEVkaNwzux6eNMfbV9uUsEB9u2CZ/view) · [Drive folder](https://drive.google.com/drive/folders/1urwCt1vOlYPay7WBKqER-P7BUF3ICs9u) | `update_oo2_dpwh/oo1/` |
| OO2 | [downloads_oo2.7z](https://drive.google.com/file/d/1z2FjTQM4lyf1uNzDnZLb_R68nRodscVn/view) · [Drive folder](https://drive.google.com/drive/folders/1UlWkGjgTQRpg20pFNhfDNubpulyrlp5X) | `update_oo2_dpwh/oo2/` |

Extract each archive so its `downloads/` directory sits alongside that dataset’s `drive_reference_inventory.json`. The JSON uses relative file paths. The archives and extracted supporting files are kept outside Git.

## Documentation

See the [documentation index](docs/README.md) for viewer instructions, downloader commands, inventory fields, and source lookup guidance. The data generation scripts live under each dataset’s `scripts/` directory.
