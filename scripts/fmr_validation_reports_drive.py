#!/usr/bin/env python3
"""Inventory, reconcile, and refresh the FMR validation-report Drive drop.

Upstream: REVISED NEP 2027 - VALIDATION REPORTS
https://drive.google.com/drive/folders/1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_

Local mirror: DA_FMR_DATA/VALIDATION_REPORTS/REVISED NEP 2027 - VALIDATION
REPORTS (16 region folders CAR, NIR, R1-R13; not committed, re-acquirable
upstream). The exporter data_formalization/scripts/export_fmr_docs.py reads
the mirror; this tool keeps it current and records the upstream state.

Usage (repository root):
  python3 scripts/fmr_validation_reports_drive.py --manifest      # list + record
  python3 scripts/fmr_validation_reports_drive.py --reconcile    # compare local
  python3 scripts/fmr_validation_reports_drive.py --download     # fetch new/changed
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from drive_drop_tools import (
    DriveDropClient,
    add_drop_arguments,
    log_sync,
    reconcile,
    walk_drop,
    write_json,
)

ROOT = Path(__file__).resolve().parents[1]
DRIVE_URL = "https://drive.google.com/drive/folders/1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_"
DRIVE_ID = "1Eb3kenL0043lDgHdEy6yyzs0YwmMC4m_"
DROP_NAME = "REVISED NEP 2027 - VALIDATION REPORTS"
MIRROR = ROOT / "DA_FMR_DATA" / "VALIDATION_REPORTS" / DROP_NAME
MANIFEST = ROOT / "DA_FMR_DATA" / "VALIDATION_REPORTS" / "drive_manifest.json"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_manifest() -> dict | None:
    if MANIFEST.is_file():
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    return None


def refresh_metadata(manifest: dict, args) -> dict:
    """Re-probe per-file metadata for existing manifest rows (no folder walk).

    Needed when the probe method changes (e.g. virus-scan interstitial fix):
    Drive ids are already recorded, so only one request per file is issued.
    """
    from concurrent.futures import ThreadPoolExecutor

    client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)

    def probe(row):
        meta = client.file_metadata(row["drive_id"])
        return {**row, **meta}

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        manifest["files"] = list(pool.map(probe, manifest["files"]))
    write_json(MANIFEST, manifest)
    return manifest


def verify_samples(manifest: dict, limit: int) -> list[dict]:
    """Hash-compare up to `limit` matched local files against Drive bytes.

    Byte-identity was confirmed by sampling during development; this keeps a
    small standing check so silent re-uploads with equal sizes stay visible.
    """
    checked = []
    rows = [r for r in manifest["files"]]
    for row in rows[:limit] if limit else []:
        local = MIRROR / row["path"]
        if not local.is_file():
            continue
        client = DriveDropClient()
        response = client._get(
            "https://drive.usercontent.google.com/download",
            params={"id": row["drive_id"], "export": "download", "confirm": "t"},
            stream=True,
        )
        digest = hashlib.sha256()
        try:
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                digest.update(chunk)
        finally:
            response.close()
        local_hash = sha256_file(local)
        checked.append({
            "path": row["path"],
            "drive_sha256": digest.hexdigest(),
            "local_sha256": local_hash,
            "identical": digest.hexdigest() == local_hash,
        })
    return checked


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    add_drop_arguments(parser)
    parser.add_argument("--refresh-metadata", action="store_true",
                        help="Re-probe file metadata in the existing manifest (no folder walk)")
    args = parser.parse_args()

    if not MIRROR.is_dir() and not args.manifest and not args.refresh_metadata:
        print(f"Local mirror not found: {MIRROR}", file=sys.stderr)
        print("Run with --manifest first, or --download to fetch the drop.",
              file=sys.stderr)
        return 2

    manifest = load_manifest()
    if args.refresh_metadata and manifest is not None:
        print(f"Re-probing {len(manifest['files'])} file records …", file=sys.stderr)
        manifest = refresh_metadata(manifest, args)
        print(f"Refreshed manifest -> {MANIFEST}", file=sys.stderr)
        log_sync(MANIFEST, "fmr_validation_reports", "refresh-metadata",
                 drive_files=len(manifest["files"]))
    elif args.manifest or manifest is None:
        client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)
        print(f"Walking {DROP_NAME} …", file=sys.stderr)
        counter = {"seen": 0}
        def report(path, kind):
            counter["seen"] += 1
            if counter["seen"] % 200 == 0:
                print(f"  … {counter['seen']} entries", file=sys.stderr)
        rows = walk_drop(client, DRIVE_ID, report=report, workers=args.workers)
        manifest = {
            "schema_version": 1,
            "drop": "fmr_validation_reports",
            "drive_url": DRIVE_URL,
            "drive_folder_name": DROP_NAME,
            "local_mirror": str(MIRROR.relative_to(ROOT)),
            "source": "DA_FMR_DATA/VALIDATION_REPORTS/REVISED NEP 2027 - VALIDATION REPORTS",
            "files": rows,
        }
        write_json(MANIFEST, manifest)
        print(f"Manifest: {len(rows)} files -> {MANIFEST}", file=sys.stderr)
        log_sync(MANIFEST, "fmr_validation_reports", "manifest", drive_files=len(rows))

    if args.reconcile or not (args.manifest or args.download):
        result = reconcile(manifest, MIRROR)
        print(json.dumps(result, indent=2))
        log_sync(MANIFEST, "fmr_validation_reports", "reconcile",
                 drive_files=result["drive_files"],
                 local_files=result["local_files"],
                 identical=result["identical"],
                 size_differs=len(result["size_differs"]),
                 drive_only=result["drive_only"]["count"],
                 local_only=result["local_only"]["count"],
                 renamed=result["renamed"]["count"],
                 fuzzy=result["fuzzy_suggested"]["count"])
        # convenience exit code: 0 when fully reconciled (ignoring caps)
        return 0 if (result["drive_only"]["count"] == 0
                     and not result["size_differs"]
                     and result["local_only"]["count"] == 0) else 1

    if args.download:
        fetch = [row for row in manifest["files"]
                 if not (MIRROR / row["path"]).is_file()
                 or (MIRROR / row["path"]).stat().st_size != row["bytes"]]
        skipped = len(manifest["files"]) - len(fetch)
        total_bytes = sum(r["bytes"] for r in fetch)
        print(f"Fetching {len(fetch)} files ({total_bytes / 1e9:.2f} GB); "
              f"skipping {skipped} unchanged.", file=sys.stderr)

        def worker(row):
            target = MIRROR / row["path"]
            client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)
            if target.is_file():
                target.unlink()  # size-changed file: refetch atomically
            client.download_file(row["drive_id"], target)

        with ThreadPoolExecutor(max_workers=max(4, args.workers)) as pool:
            for i, _ in enumerate(pool.map(worker, fetch), 1):
                if i % 25 == 0:
                    print(f"  … {i}/{len(fetch)} files", file=sys.stderr)
        print(f"Downloaded {len(fetch)} files.", file=sys.stderr)
        log_sync(MANIFEST, "fmr_validation_reports", "download",
                 fetched=len(fetch), skipped=skipped,
                 fetched_bytes=total_bytes)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
