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

From the repository root, install the web dependencies and start the development server.

```bash
npm --prefix web ci
npm --prefix web run dev
```

Open `/dpwh-oo2-documents.html` or `/dpwh-lump-sum.html` on the address shown by Vite, or select **OO2 amendment documents** / **Lump sum requests** from the DPWH overview. Use **Workbook scope** to browse amendments or assessment rows. Search by project title, justification, filename, or provenance ID. Open a project's **Workbook justification**, file list, or **NEP and HGAB cross-check** for the source details. [Documents viewer entry point](../../web/dpwh-oo2-documents.html) · [Lump-sum viewer entry point](../../web/dpwh-lump-sum.html)

The DPWH overview also links to **Lump sum requests**, which includes the main requests and three annexes. NEP, House, and Senate references open the PDFs hosted by BetterGov. Local development can also preview the lump-sum request PDF when it is present in the configured location. [Lump sum cross-check guide](lump-sum-crosscheck.md)
