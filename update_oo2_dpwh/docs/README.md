# DPWH amendment document inventory

The inventory connects budget amendment rows to their workbook justifications, supporting files in Google Drive, and available NEP, House, HGAB, and Senate references. The OO2 workbooks are the inputs for this dataset. A separate lump-sum cross-check covers the DPWH 2027 priority lump-sum request PDF and its annexes.

- [Drive downloader guide](drive-downloader.md) covers workbook inputs, setup, downloads, and retries.
- [JSON inventory and downloaded files](inventory-and-downloads.md) explains the data structure, document flags, source IDs, and how to locate downloaded files.
- [Lump-sum cross-check](lump-sum-crosscheck.md) explains the priority lump-sum request cross-check, annex parsing, and how the amounts tally.

## Open the viewers

From the repository root, install the web dependencies and start the development server.

```bash
npm --prefix web ci
npm --prefix web run dev
```

Open `/dpwh-oo2-documents.html` or `/dpwh-lump-sum.html` on the address shown by Vite, or select **OO2 amendment documents** / **Lump sum requests** from the DPWH overview. Use **Workbook scope** to browse amendments or assessment rows. Search by project title, justification, filename, or provenance ID. Open a project's **Workbook justification**, file list, or **NEP and HGAB cross-check** for the source details. [Documents viewer entry point](../../web/dpwh-oo2-documents.html) · [Lump-sum viewer entry point](../../web/dpwh-lump-sum.html)

The DPWH overview also links to **Lump sum requests**, which includes the main requests and three annexes. The pages include PDF page references. Local development can open PDF previews when the source PDFs are available in the configured locations. [Lump sum cross-check guide](lump-sum-crosscheck.md)
