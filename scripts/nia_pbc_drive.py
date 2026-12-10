#!/usr/bin/env python3
"""Inventory, reconcile, and refresh the NIA PBC Drive drops.

Two upstream roots, both under PEOPLE'S BUDGET COALITION REQUIREMENTS:

* Parent folder (FGIS, NIMP, RIMP, RDC ENDORSEMENT, POW uploads, findings)
  https://drive.google.com/drive/u/0/folders/1orH0hcmtfTuYRz4qdOBXwcYhIKk1Yt-m
  Local mirror: NIA_DATA/PBC_REQUIREMENTS/PEOPLE_S BUDGET COALITION REQUIREMENTS
* [POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES (the 8.2G drop consumed by
  analysis-nia/data/program_of_works/extract_pow_review_availability.py)
  https://drive.google.com/drive/u/0/folders/1g7d3hQXSGi7nbnNMPLIAxtUE77A8u0NA
  Local mirror: NIA_DATA/[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES

Usage (repository root):
  python3 scripts/nia_pbc_drive.py --drop pow --manifest
  python3 scripts/nia_pbc_drive.py --drop pow --folders
  python3 scripts/nia_pbc_drive.py --drop pow --reconcile
  python3 scripts/nia_pbc_drive.py --drop pbc --reconcile
  python3 scripts/nia_pbc_drive.py --drop pow --download
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from drive_drop_tools import (
    DriveDropClient,
    add_drop_arguments,
    log_sync,
    reconcile,
    walk_drop,
    walk_folders,
    write_json,
)

ROOT = Path(__file__).resolve().parents[1]

PBC_DRIVE_URL = "https://drive.google.com/drive/u/0/folders/1orH0hcmtfTuYRz4qdOBXwcYhIKk1Yt-m"
PBC_DRIVE_ID = "1orH0hcmtfTuYRz4qdOBXwcYhIKk1Yt-m"
PBC_NAME = "PEOPLE_S BUDGET COALITION REQUIREMENTS"
PBC_MIRROR = ROOT / "NIA_DATA" / "PBC_REQUIREMENTS" / PBC_NAME

POW_DRIVE_URL = "https://drive.google.com/drive/u/0/folders/1g7d3hQXSGi7nbnNMPLIAxtUE77A8u0NA"
POW_DRIVE_ID = "1g7d3hQXSGi7nbnNMPLIAxtUE77A8u0NA"
POW_NAME = "[POW FOR REVIEW] PROGRAM OF WORKS AND PICTURES"
POW_MIRROR = ROOT / "NIA_DATA" / POW_NAME

DROPS = {
    "pow": {
        "drive_url": POW_DRIVE_URL, "drive_id": POW_DRIVE_ID,
        "drop": "nia_pow_for_review", "folder_name": POW_NAME,
        "mirror": POW_MIRROR,
        "manifest": ROOT / "NIA_DATA" / "pow_review_drive_manifest.json",
        "folders": ROOT / "NIA_DATA" / "pow_review_drive_folders.json",
    },
    "pbc": {
        "drive_url": PBC_DRIVE_URL, "drive_id": PBC_DRIVE_ID,
        "drop": "nia_pbc_requirements", "folder_name": PBC_NAME,
        "mirror": PBC_MIRROR,
        "manifest": ROOT / "NIA_DATA" / "pbc_requirements_drive_manifest.json",
        "folders": None,
    },
}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--drop", choices=sorted(DROPS), default="pow",
                        help="Which Drive drop to process (default: pow)")
    add_drop_arguments(parser)
    parser.add_argument("--refresh-metadata", action="store_true",
                        help="Re-probe file metadata in the existing manifest (no folder walk)")
    parser.add_argument("--folders", action="store_true",
                        help="Walk folder ids only and write the package Drive-folder map "
                             "(no file metadata probes; used by document-coverage UIs)")
    args = parser.parse_args()
    spec = DROPS[args.drop]
    mirror: Path = spec["mirror"]
    manifest_path: Path = spec["manifest"]
    folders_path: Path | None = spec.get("folders")

    if args.folders:
        if folders_path is None:
            print(f"--folders is only implemented for the POW drop", file=sys.stderr)
            return 2
        client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)
        print(f"Walking folders under {spec['folder_name']} …", file=sys.stderr)
        counter = {"seen": 0}
        def report(path, kind):
            counter["seen"] += 1
            if counter["seen"] % 100 == 0:
                print(f"  … {counter['seen']} folders", file=sys.stderr)
        folders = walk_folders(client, spec["drive_id"], report=report, workers=args.workers)
        payload = {
            "schema_version": 1,
            "drop": spec["drop"],
            "drive_url": spec["drive_url"],
            "drive_folder_id": spec["drive_id"],
            "folders": folders,
        }
        write_json(folders_path, payload)
        print(f"Folders: {len(folders)} -> {folders_path}", file=sys.stderr)
        log_sync(folders_path, spec["drop"], "folders", drive_folders=len(folders))
        return 0

    if not mirror.is_dir() and not args.manifest and not args.refresh_metadata:
        print(f"Local mirror not found: {mirror}", file=sys.stderr)
        print("Run with --manifest first, or --download to fetch the drop.",
              file=sys.stderr)
        return 2

    manifest = None
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    def refresh_metadata() -> dict:
        from concurrent.futures import ThreadPoolExecutor
        client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)
        def probe(row):
            return {**row, **client.file_metadata(row["drive_id"])}
        print(f"Re-probing {len(manifest['files'])} file records …", file=sys.stderr)
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            manifest["files"] = list(pool.map(probe, manifest["files"]))
        write_json(manifest_path, manifest)
        return manifest

    if args.refresh_metadata and manifest is not None:
        manifest = refresh_metadata()
        print(f"Refreshed manifest -> {manifest_path}", file=sys.stderr)
        log_sync(manifest_path, spec["drop"], "refresh-metadata",
                 drive_files=len(manifest["files"]))
    elif args.manifest or manifest is None:
        client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)
        print(f"Walking {spec['folder_name']} …", file=sys.stderr)
        counter = {"seen": 0}
        def report(path, kind):
            counter["seen"] += 1
            if counter["seen"] % 200 == 0:
                print(f"  … {counter['seen']} entries", file=sys.stderr)
        rows = walk_drop(client, spec["drive_id"], report=report, workers=args.workers)
        manifest = {
            "schema_version": 1,
            "drop": spec["drop"],
            "drive_url": spec["drive_url"],
            "drive_folder_name": spec["folder_name"],
            "local_mirror": str(mirror.relative_to(ROOT)),
            "files": rows,
        }
        write_json(manifest_path, manifest)
        print(f"Manifest: {len(rows)} files -> {manifest_path}", file=sys.stderr)
        log_sync(manifest_path, spec["drop"], "manifest", drive_files=len(rows))

    if args.reconcile or not (args.manifest or args.download):
        result = reconcile(manifest, mirror)
        print(json.dumps(result, indent=2))
        log_sync(manifest_path, spec["drop"], "reconcile",
                 drive_files=result["drive_files"],
                 local_files=result["local_files"],
                 identical=result["identical"],
                 size_differs=len(result["size_differs"]),
                 drive_only=result["drive_only"]["count"],
                 local_only=result["local_only"]["count"],
                 renamed=result["renamed"]["count"],
                 fuzzy=result["fuzzy_suggested"]["count"])
        return 0 if (result["drive_only"]["count"] == 0
                     and not result["size_differs"]
                     and result["local_only"]["count"] == 0) else 1

    if args.download:
        fetch = [row for row in manifest["files"]
                 if not (mirror / row["path"]).is_file()
                 or (mirror / row["path"]).stat().st_size != row["bytes"]]
        skipped = len(manifest["files"]) - len(fetch)
        total_bytes = sum(r["bytes"] for r in fetch)
        print(f"Fetching {len(fetch)} files ({total_bytes / 1e9:.2f} GB); "
              f"skipping {skipped} unchanged.", file=sys.stderr)

        def worker(row):
            target = mirror / row["path"]
            client = DriveDropClient(timeout=args.timeout, retries=args.retries, pause=args.pause)
            if target.is_file():
                target.unlink()  # size-changed file: refetch atomically
            client.download_file(row["drive_id"], target)

        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=max(4, args.workers)) as pool:
            for i, _ in enumerate(pool.map(worker, fetch), 1):
                if i % 50 == 0:
                    print(f"  … {i}/{len(fetch)} files", file=sys.stderr)
        print(f"Downloaded {len(fetch)} files.", file=sys.stderr)
        log_sync(manifest_path, spec["drop"], "download",
                 fetched=len(fetch), skipped=skipped,
                 fetched_bytes=total_bytes)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
