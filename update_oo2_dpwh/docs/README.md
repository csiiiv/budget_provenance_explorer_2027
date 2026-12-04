# DPWH amendment document inventory

The inventory connects budget amendment rows to their workbook justifications, supporting files in Google Drive, and available NEP, House, HGAB, and Senate references. The DPWH tools cover the OO1 and OO2 amendment workbooks and the lump-sum requests. A separate lump-sum cross-check covers the DPWH 2027 priority lump-sum request PDF and its annexes.

- [Drive downloader guide](drive-downloader.md) covers workbook inputs, setup, downloads, and retries.
- [JSON inventory and downloaded files](inventory-and-downloads.md) explains the data structure, document flags, source IDs, and how to locate downloaded files.
- [OO1 amendment inventory](oo1-amendments.md) covers shared folders, package documents, and source matches.
- [Lump-sum cross-check](lump-sum-crosscheck.md) explains the priority lump-sum request cross-check, annex parsing, and how the amounts tally.

## Shared Drive data

- [OO1 Drive data](https://drive.google.com/drive/folders/1urwCt1vOlYPay7WBKqER-P7BUF3ICs9u)
- [OO2 Drive data](https://drive.google.com/drive/folders/1UlWkGjgTQRpg20pFNhfDNubpulyrlp5X)

## Project directories

- `update_oo2_dpwh/oo1/` contains the road and bridge workbook, inventory, and its extraction script.
- `update_oo2_dpwh/oo2/` contains the amendment workbooks, Drive inventory, document evidence, and download and provenance scripts.
- `update_oo2_dpwh/lump_sum/` contains the lump-sum cross-check, annex data, and extraction scripts.

## Open the viewers

The DPWH overview links to the amendment and lump-sum tools. [Live DPWH overview](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh.html)

- [OO1 Amendment Documents](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh-oo1-documents.html) covers the road and bridge amendments.
- [OO2 Amendment Documents](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh-oo2-documents.html) includes the supplemental workbook and its assessment rows under **Workbook scope**.
- [Lump Sum Requests](https://csiiiv.github.io/budget_provenance_explorer_2027/dpwh-lump-sum.html) covers the main requests and three annexes.

The amendment summary shows project totals, document coverage, and HGAB links for the full inventory. Search the table by project title, justification, filename, or provenance ID. Use the buttons in each table row to open the justification, supporting files, or NEP and HGAB cross-check in a modal. Select a chain ID to open its project drawer on the same page. Close it with the close button or Escape to return to the current view.

Copy the address bar URL to share an amendment table view. It preserves search, workbook scope, document type, and coverage filters, plus any open justification, supporting files, or provenance modal. Browser Back and Forward restore those views.

NEP, House, and Senate page references preview BetterGov-hosted PDFs at the cited page. HGAB review links open the corresponding BetterGov project review. The lump-sum request PDF and its own annexes can be previewed locally when the source PDF is present. [DPWH NEP Volume II-B](https://budget-assets.bettergov.ph/hgab/2027/pdf/nep2027-vol-iib.pdf) · [House Volume I-C](https://budget-assets.bettergov.ph/hgab/2027/pdf/hb10858-3r-vol-ic.pdf) · [Senate Annex A-4](https://budget-assets.bettergov.ph/senate/2027/pdf/senate-cr-annex-a4.pdf)

## Run locally

From the repository root, install the web dependencies and start Vite.

```bash
npm --prefix web ci
npm --prefix web run dev
```

Open `/dpwh.html` on the address printed by Vite to reach the same viewers. [DPWH overview entry point](../../web/dpwh.html)
