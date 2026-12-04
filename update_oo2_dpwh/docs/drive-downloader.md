# Drive downloader

The downloader reads project rows and Google Drive references from an Excel workbook, downloads the referenced files and folders, and writes a JSON inventory. It reads hyperlinks and Drive URLs written in cells. Merged cells retain their source coordinate and can supply one reference or justification to multiple rows.

## Requirements and inputs

Use Python 3 with `openpyxl` and `gdown`. The downloader uses public Drive access. If Drive restricts a resource, the inventory keeps the original reference and records the download error.

The default run reads the original OO2 workbook and includes the supplemental workbook when it is present. To use another workbook with the supported layout, pass its path as the first argument. The reader looks for the project headers in row 2, including `PROJECT TITLE`, `AMOUNT` or `TO AMOUNT`, `JUSTIFICATION`, and `DRIVE` or `GDRIVE`. [Original workbook](../oo2/OO2%20amendments.xlsx) · [Supplemental workbook](../oo2/AMENDMENT%20OO2A%20-%20deleted%20in%20SV.xlsx)

## Run the downloader

From the repository root, create a Python environment and install the dependencies.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install openpyxl 'gdown>=6.5.2,<7'
python update_oo2_dpwh/oo2/scripts/download_drive_references.py
```

The default output directory is `update_oo2_dpwh/oo2/`. Use `--output-dir` to write elsewhere or `--workers` to change the number of concurrent downloads. Each distinct Drive resource is processed once per run, even when several rows reference it. Reruns reuse complete resource directories and keep the files already retrieved for partial folders.

## Check workbook extraction offline

Use a separate output directory to inspect the parsed rows while keeping the current inventory and download statuses available.

```bash
python update_oo2_dpwh/oo2/scripts/download_drive_references.py \
  --inventory-only --output-dir /tmp/oo2-inventory-check
```

In inventory-only mode, resources with no local copy in the selected output directory are marked `pending`. A normal download run returns a nonzero exit status if any resource failed, remained partial, or had an unsupported reference. Check the affected rows' `status` and `errors` fields before rerunning.

[Downloader script](../oo2/scripts/download_drive_references.py) · [Inventory and download layout](inventory-and-downloads.md)
