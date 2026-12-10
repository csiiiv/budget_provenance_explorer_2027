# Google Drive source drops

Four support-document drops are fetched from public Google Drive folders.
Each has a downloader that reads Drive without authentication, writes a JSON
record of what exists upstream, and reconciles it against the local mirror.

| Drop | Program | Upstream | Local mirror | Tool |
| --- | --- | --- | --- | --- |
| REVISED NEP 2027 – VALIDATION REPORTS | FMR | [Drive folder](https://drive.google.com/drive/folders/1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_?usp=sharing) | `DA_FMR_DATA/VALIDATION_REPORTS/REVISED NEP 2027 - VALIDATION REPORTS/` | `scripts/fmr_validation_reports_drive.py` |
| [POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES | NIA | [Drive subfolder](https://drive.google.com/drive/u/0/folders/1g7d3hQXSGi7nbnNMPLIAxtUE77A8u0NA) | `NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES/` | `scripts/nia_pbc_drive.py --drop pow` |
| PEOPLE'S BUDGET COALITION REQUIREMENTS (parent) | NIA | [Drive folder](https://drive.google.com/drive/u/0/folders/1orH0hcmtfTuYRz4qdOBXwcYhIKk1Yt-m) | `NIA_DATA/PBC_REQUIREMENTS/PEOPLE_S BUDGET COALITION REQUIREMENTS/` | `scripts/nia_pbc_drive.py --drop pbc` |
| OO2 amendment workbooks | DPWH | [OO2 Drive folder](https://drive.google.com/drive/folders/1UlWkGjgTQRpg20pFNhfDNubpulyrlp5X) | `update_oo2_dpwh/oo2/downloads/` | `update_oo2_dpwh/oo2/scripts/download_drive_references.py` |

The DPWH tool reads Drive references from workbook cells; see its own
[drive-downloader guide](../update_oo2_dpwh/docs/drive-downloader.md). The FMR
and NIA tools below share one client module
([`scripts/drive_drop_tools.py`](../scripts/drive_drop_tools.py)) and work in
three passes:

```bash
python3 scripts/fmr_validation_reports_drive.py --manifest    # 1. record upstream
python3 scripts/fmr_validation_reports_drive.py --reconcile   # 2. compare with mirror
python3 scripts/fmr_validation_reports_drive.py --download    # 3. fetch new/changed
python3 scripts/nia_pbc_drive.py --drop pow --folders         # NIA package Drive-folder map
```

The POW `--folders` pass walks directory ids only (no file metadata probes) and
writes `NIA_DATA/pow_review_drive_folders.json`. The NIA document-coverage pages
join those ids onto attributed packages so each project record can open its
Google Drive directory.

When the local POW mirror is present, the same coverage pages also enumerate
each package's files and serve them under `/pdf-source/nia-pow/…` (dev and
`vite preview`) so PDFs open in the shared preview modal for quick review.
Static GitHub Pages deploys do not include the gitignored mirror, so local
preview is a workstation feature; Drive folder links remain the public path.

## Manifest

`--manifest` walks the folder tree through Drive's public embedded folder
view (one request per folder) and probes every file's size and exact
last-modified timestamp with a `Range: bytes=0-0` request, so no file content
is transferred. The output JSON sits next to the local mirror
(`DA_FMR_DATA/VALIDATION_REPORTS/drive_manifest.json`,
`NIA_DATA/pow_review_drive_manifest.json`,
`NIA_DATA/pbc_requirements_drive_manifest.json`) and records, per file: the
drop-relative path, the Drive file id, the byte size, and the last-modified
time. Manifests are deterministic — same upstream state produces the same
bytes.

Use `--workers N` (default 10) to parallelize listing and probing. A full
FMR walk takes ~6 minutes; the 8.2G POW drop takes ~9. When only the probe
method changes (no new files), `--refresh-metadata` re-probes recorded Drive
ids without re-walking folders.

Distinct Drive files that share one name in one folder (upstream duplicates,
seen in the POW drop) are disambiguated with a ` [drive-id]` filename suffix,
the same convention as the DPWH downloader.

## Reconcile

`--reconcile` compares the manifest against the local mirror and prints a
JSON report. Matching runs in four tiers; each tier only sees files
unmatched by the previous one:

1. **Exact path** — identical or `size_differs` (byte counts compared).
2. **Normalized basename** (same region folder) — catches leading-space,
   case, and copy-number drift between the mirror and Drive.
3. **Alphanumeric key** — drops `revalidation` tokens, punctuation, and
   extensions, pairing e.g. `X.pdf` with upstream `Revalidation-X`.
4. **Fuzzy suggestions** (similarity ≥ 0.92, unique best pair, same region
   folder) — listed separately as review candidates, never counted as
   authoritative matches. Typos like `Nagsiluan`/`Nagsikuan` land here.

Anything left is `drive_only` (new upstream, or renamed beyond recognition)
or `local_only` (absent upstream). The exit code is 0 only when the mirror
exactly reconciles with the manifest.

## Download

`--download` fetches only files that are new or whose size changed upstream,
skipping everything already mirrored. Files are streamed to a same-directory
`.part` temp file and renamed into place, so interrupted runs never leave
partial files. After downloading, rerun the program exporters
(`export_fmr_docs.py`, `extract_pow_review_availability.py`) to rebuild the
inventories that the web tools read.

Downloads are parallel (same `--workers`). Observed throughput is ~2.8 MB/s
with 4 workers: the FMR delta (~0.3 GB) takes ~2 minutes; a full POW refresh
(~3.9 GB) takes ~25.

## Sync log

Every manifest / reconcile / download / `--refresh-metadata` run appends one
JSON line to `drive_drops_sync_log.jsonl` next to the drop's manifest
(inside the gitignored mirror area):

```json
{"drop": "fmr_validation_reports", "action": "download", "ts": "2026-12-09T03:42:11Z",
 "fetched": 3, "skipped": 839, "fetched_bytes": 7234156}
```

Reconcile lines carry the drift counts (`drive_only`, `local_only`,
`size_differs`, `renamed`, `fuzzy`); manifest lines carry `drive_files`. The
log is the only timestamped artifact — manifests and inventories stay
deterministic by design, so without it the run history evaporates with
stderr.

## Dates downstream

The manifests' per-file `last_modified` flows into the rebuilt inventories:

* `export_fmr_docs.py` joins the FMR manifest on drop-relative path and
  records `drive_last_modified` / `drive_id` per report in
  `web/public/data/fmr-docs.json` (local-only files carry none).
* `extract_pow_review_availability.py` joins
  `NIA_DATA/pow_review_drive_manifest.json` per package file and records
  `last_modified` / `last_modified_ymd` on packages, attributions, and the
  latest date (`last_sync_drive`) on coverage rows; the NIA coverage and
  FMR docs pages display these columns and include them in CSV exports.

Both joins run off the manifest JSON, so dates appear for files that are
recorded upstream — even before a `--download` fetches them — and are
absent for mirror-only leftovers of upstream renames.

## Tests

`python3 -m unittest scripts.test_drive_drop_tools` covers the matching
tiers offline, including the ambiguity guards.
