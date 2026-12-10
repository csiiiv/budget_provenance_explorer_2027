#!/usr/bin/env python3
"""Shared Google Drive drop utilities for the FMR and NIA support-document drops.

Adopted from update_oo2_dpwh/oo2/scripts/download_drive_references.py: public
(no auth) access via the embedded folder view, atomic downloads staged in a
temporary directory, and a JSON inventory whose relative paths resolve against
the directory that contains it.

This module adds three things the DPWH workbook downloader did not need:

* A **manifest** pass that records the upstream tree (path, Drive id, size,
  last-modified) without downloading any file content. Per-file metadata comes
  from the download endpoint's Content-Length / Last-Modified headers, probed
  with a stream request whose body is never read.
* A **reconcile** pass that compares the manifest against a local mirror by
  Drive file id (recorded during download) and reports
  identical / size-differs / drive-only / local-only outcomes.
* A **sync log** (log_sync): every manifest / reconcile / download /
  refresh-metadata pass appends one JSON line to drive_drops_sync_log.jsonl,
  so the run history survives after stderr evaporates. This is the only
  timestamped artifact; manifests and inventories stay deterministic.

Manifests and inventories are deterministic: same upstream state, same bytes
on disk, same JSON (no timestamps).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path

import bs4
import requests

USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) BetterGovPH-provenance-explorers/1.0"
FOLDER_VIEW = "https://drive.google.com/embeddedfolderview?id={id}"
DOWNLOAD = "https://drive.usercontent.google.com/download"
FILE_HREF = re.compile(r"/file/d/([-\w]{20,})/view")
FOLDER_HREF = re.compile(r"/folders/([-\w]{15,})")
PATH_SAFE = re.compile(r"[/\\]")
COPY_N_RE = re.compile(r"\(\d+\)")


class DriveDropClient:
    """Minimal public Drive client with retries and polite pacing.

    A single client is used per thread: requests.Session is not thread-safe,
    so walk_drop creates one client per worker.
    """

    def __init__(self, timeout: float = 30.0, retries: int = 3, pause: float = 0.15):
        self.session = requests.Session()
        self.session.headers.update({"User-Agent": USER_AGENT})
        self.timeout = timeout
        self.retries = retries
        self.pause = pause

    def _get(self, url: str, **kwargs):
        last = None
        for attempt in range(self.retries):
            if attempt and self.pause:
                time.sleep(self.pause * attempt)
            try:
                response = self.session.get(url, timeout=self.timeout, **kwargs)
                # 206 (Partial Content) is the expected success for the
                # Range-based metadata probe; 200 for everything else.
                if response.status_code in (200, 206):
                    return response
                last = RuntimeError(f"HTTP {response.status_code} for {url}")
            except requests.RequestException as error:
                last = error
        raise RuntimeError(f"Failed after {self.retries} attempts: {url}") from last

    def list_folder(self, folder_id: str) -> tuple[str, list[dict]]:
        """Return (folder_name, children) with title/href/kind per child."""
        response = self._get(FOLDER_VIEW.format(id=folder_id))
        soup = bs4.BeautifulSoup(response.text, "html.parser")
        if soup.title is None or soup.title.string is None:
            raise RuntimeError(f"Unparseable folder view for {folder_id}")
        children = []
        for entry in soup.find_all("div", class_="flip-entry"):
            anchor = entry.find("a")
            title = entry.find("div", class_="flip-entry-title")
            modified = entry.find("div", class_="flip-entry-last-modified")
            if anchor is None or title is None:
                continue
            href = anchor.get("href") or ""
            file_match = FILE_HREF.search(href)
            folder_match = FOLDER_HREF.search(href)
            if file_match:
                kind, drive_id = "file", file_match.group(1)
            elif folder_match:
                kind, drive_id = "folder", folder_match.group(1)
            else:
                continue  # Google Docs editors and other non-binary links
            children.append({
                "name": title.get_text(strip=True),
                "drive_id": drive_id,
                "kind": kind,
                "modified": modified.get_text(strip=True) if modified else None,
            })
        return soup.title.string, children

    def file_metadata(self, drive_id: str) -> dict:
        """Probe size and exact last-modified without reading the body.

        Uses a Range: bytes=0-0 request with `confirm=t` (bypasses the
        virus-scan interstitial that large files otherwise return as a small
        HTML page): headers arrive without the 2-3s latency of the full
        stream warm-up, and the 1-byte body is closed immediately.
        """
        response = self._get(
            DOWNLOAD,
            params={"id": drive_id, "export": "download", "confirm": "t"},
            stream=True,
            headers={"Range": "bytes=0-0"},
        )
        try:
            content_range = response.headers.get("Content-Range") or ""
            if content_range:
                size = int(content_range.rsplit("/", 1)[-1])
            else:
                size = int(response.headers.get("Content-Length") or 0)
            last_modified = response.headers.get("Last-Modified")
            return {"bytes": size, "last_modified": last_modified}
        finally:
            response.close()

    def download_file(self, drive_id: str, target: Path):
        """Stream a file to its target via a same-directory temp file, so an
        interrupted download never leaves a partial file in the mirror.

        The temp name is a short hash of the drive id: some drop filenames
        are near the 255-byte filesystem limit and cannot absorb a suffix.
        """
        target.parent.mkdir(parents=True, exist_ok=True)
        suffix = hashlib.sha1(drive_id.encode()).hexdigest()[:8]
        temp = target.with_name(f".{target.name}.{suffix}.part")
        try:
            with self._get(
                DOWNLOAD,
                params={"id": drive_id, "export": "download", "confirm": "t"},
                stream=True,
            ) as response:
                with temp.open("wb") as handle:
                    for chunk in response.iter_content(chunk_size=1024 * 1024):
                        handle.write(chunk)
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)


def walk_drop(client: DriveDropClient, root_id: str, report=None, workers: int = 6) -> list[dict]:
    """Recursively list the drop; returns one row per Drive file.

    Rows carry the root-relative path (gdown-style, `Folder Name/file.pdf`)
    and metadata from the per-file probe. Folders are walked breadth-first
    with a bounded thread pool; each worker uses its own requests session
    (requests.Session is not thread-safe). Rows are sorted by path so the
    manifest is deterministic regardless of fetch order.
    """
    rows: list[dict] = []
    rows_lock = threading.Lock()
    seen_folders: set[str] = {root_id}

    def worker_client() -> DriveDropClient:
        return DriveDropClient(timeout=client.timeout, retries=client.retries,
                               pause=client.pause)

    def process_folder(local_client, folder_id, prefix):
        _, children = local_client.list_folder(folder_id)
        next_folders: list[tuple[str, str]] = []
        for child in children:
            child_path = f"{prefix}{child['name']}"
            if report:
                report(child_path, child["kind"])
            if child["kind"] == "folder":
                if child["drive_id"] not in seen_folders:
                    next_folders.append((child["drive_id"], child_path + "/"))
            else:
                metadata = local_client.file_metadata(child["drive_id"])
                with rows_lock:
                    rows.append({
                        "path": child_path,
                        "drive_id": child["drive_id"],
                        **metadata,
                    })
        return next_folders

    frontier: list[tuple[str, str]] = [("", root_id)]
    while frontier:
        next_frontier: list[tuple[str, str]] = []
        with ThreadPoolExecutor(max_workers=workers) as pool:
            tasks = {pool.submit(process_folder, worker_client(), fid, prefix): None
                     for prefix, fid in frontier}
            for task in as_completed(tasks):
                for item in task.result():
                    folder_id = item[0]
                    if folder_id not in seen_folders:
                        seen_folders.add(folder_id)
                        next_frontier.append((item[1], folder_id))
        frontier = next_frontier
    rows.sort(key=lambda r: r["path"])
    # Distinct Drive files can share one name in one folder (upstream
    # duplicates). Disambiguate exactly like the DPWH downloader: append the
    # Drive id to the later row's filename so every path is unique.
    seen: set[str] = set()
    for row in rows:
        if row["path"] in seen:
            stem = row["path"].rsplit(".", 1)[0] if "." in row["path"].rsplit("/", 1)[-1] else row["path"]
            suffix = row["path"].rsplit(".", 1)[1] if "." in row["path"].rsplit("/", 1)[-1] else ""
            base = row["path"] if not suffix else stem
            row["path"] = (f"{base} [{row['drive_id']}]" + (f".{suffix}" if suffix else ""))
        seen.add(row["path"])
    return rows


def walk_folders(client: DriveDropClient, root_id: str, report=None, workers: int = 8) -> list[dict]:
    """Recursively list folder ids only (no file metadata probes).

    Returns rows with root-relative `path` ('' for the root) and `drive_id`.
    Used by the NIA document-coverage UIs to deep-link package directories.
    """
    folders: list[dict] = [{"path": "", "drive_id": root_id}]
    folders_lock = threading.Lock()
    seen_folders: set[str] = {root_id}

    def worker_client() -> DriveDropClient:
        return DriveDropClient(timeout=client.timeout, retries=client.retries,
                               pause=client.pause)

    def process_folder(local_client, folder_id, prefix):
        _, children = local_client.list_folder(folder_id)
        next_folders: list[tuple[str, str]] = []
        for child in children:
            if child["kind"] != "folder":
                continue
            child_path = f"{prefix}{child['name']}"
            if report:
                report(child_path, "folder")
            if child["drive_id"] not in seen_folders:
                next_folders.append((child["drive_id"], child_path))
        return next_folders

    frontier: list[tuple[str, str]] = [("", root_id)]
    while frontier:
        next_frontier: list[tuple[str, str]] = []
        with ThreadPoolExecutor(max_workers=workers) as pool:
            tasks = {pool.submit(process_folder, worker_client(), fid, prefix): None
                     for prefix, fid in frontier}
            for task in as_completed(tasks):
                for folder_id, path in task.result():
                    if folder_id in seen_folders:
                        continue
                    seen_folders.add(folder_id)
                    with folders_lock:
                        folders.append({"path": path, "drive_id": folder_id})
                    next_frontier.append((path + "/", folder_id))
        frontier = next_frontier
    folders.sort(key=lambda row: row["path"])
    return folders


def local_inventory(root: Path) -> list[dict]:
    """One row per local file, keyed by its path relative to the mirror root."""
    return [
        {"path": p.relative_to(root).as_posix(), "bytes": p.stat().st_size}
        for p in sorted(root.rglob("*"))
        if p.is_file()
    ]


def name_matches(path: str, entries: list[dict]) -> list[dict]:
    """Entries whose drive path basename (case/space-folded) equals the local one."""
    key = _basename_key(path)
    return [e for e in entries if _basename_key(e["path"]) == key]


def reconcile(manifest: dict, local_root: Path) -> dict:
    """Compare a manifest's drive rows against a local mirror.

    Matching happens in four tiers; each tier only sees files unmatched by
    the previous one:
    1. exact path match (byte count compared);
    2. basename-normalized match within the same top folder (leading
       spaces, case-only differences, numbered prefixes);
    3. alphanumeric-only normalization (drops `revalidation` tokens,
       punctuation, extensions) — e.g. `X.pdf` in the mirror pairs with
       `Revalidation-X` upstream in the same project folder;
    4. suggested fuzzy pairs (similarity >= 0.92, same top folder, unique
       best match) — reported separately as review candidates, never as
       authoritative matches.

    Remaining unmatched files are reported as drive_only (new upstream, or
    renamed beyond recognition) and local_only (absent upstream). Detail
    lists are capped to keep the report readable; counts are exact.
    """
    from difflib import SequenceMatcher

    drive_rows = manifest["files"]
    local_rows = local_inventory(local_root)
    by_local_path = {r["path"]: r for r in local_rows}

    matched: dict[str, dict] = {}       # local_path -> drive row
    identical: list[str] = []
    size_differs: list[str] = []
    renamed_matches: list[dict] = []    # tier 2/3 pairs, with byte verdict

    def take(row: dict, local_row: dict, renamed_pair: bool = False):
        if local_row["path"] in matched:
            return False
        matched[local_row["path"]] = row
        same = local_row["bytes"] == row["bytes"]
        if not renamed_pair:
            (identical if same else size_differs).append(row["path"])
        else:
            renamed_matches.append({
                "drive_path": row["path"], "local_path": local_row["path"],
                "identical": same,
            })
        return True

    drive_remaining: list[dict] = []
    for row in drive_rows:
        local = by_local_path.get(row["path"])
        if local is not None:
            take(row, local)
        else:
            drive_remaining.append(row)

    def tier(drive_pool: list[dict], key_fn) -> list[dict]:
        """Try to match each remaining drive row to one remaining local row.

        Ambiguity in either direction blocks a match: a local key with two
        drive rows (or vice versa) is left for the next tier, because the
        `Revalidation-` prefix is exactly the kind of sibling pair that
        must not collapse into one identity.
        """
        remaining_local = [r for r in local_rows if r["path"] not in matched]
        index: dict = {}
        for r in remaining_local:
            index.setdefault(key_fn(r["path"]), []).append(r)
        drive_count: dict = {}
        for row in drive_pool:
            drive_count[key_fn(row["path"])] = drive_count.get(key_fn(row["path"]), 0) + 1
        still: list[dict] = []
        for row in drive_pool:
            key = key_fn(row["path"])
            candidates = index.get(key, [])
            if drive_count[key] == 1 and len(candidates) == 1 and take(row, candidates[0], renamed_pair=True):
                pass
            else:
                still.append(row)
        return still

    drive_remaining = tier(drive_remaining, _basename_key)
    drive_remaining = tier(drive_remaining, lambda p: (_alnum_key(p), p.split("/")[0]))

    # tier 4: fuzzy suggestions (not authoritative)
    fuzzy: list[dict] = []
    fuzzy_local: set[str] = set()
    remaining_local_rows = [r for r in local_rows if r["path"] not in matched]
    drive_left = drive_remaining
    used_drive: set[str] = set()
    for local_row in remaining_local_rows:
        lkey = _alnum_key(local_row["path"])
        lfolder = local_row["path"].split("/")[0]
        best = None
        for row in drive_left:
            if row["path"] in used_drive or row["path"].split("/")[0] != lfolder:
                continue
            ratio = SequenceMatcher(None, lkey, _alnum_key(row["path"])).ratio()
            if ratio >= 0.92 and (best is None or ratio > best[0]):
                best = (ratio, row)
        if best is not None:
            used_drive.add(best[1]["path"])
            fuzzy_local.add(local_row["path"])
            fuzzy.append({
                "local_path": local_row["path"],
                "drive_path": best[1]["path"],
                "similarity": round(best[0], 3),
                "local_bytes": local_row["bytes"],
                "drive_bytes": best[1]["bytes"],
            })

    drive_only = [r["path"] for r in drive_left if r["path"] not in used_drive]
    local_only = sorted(
        r["path"] for r in local_rows
        if r["path"] not in matched and r["path"] not in fuzzy_local
    )
    return {
        "drive_files": len(drive_rows),
        "local_files": len(local_rows),
        "identical": len(identical),
        "size_differs": size_differs,
        "renamed": {
            "count": len(renamed_matches),
            "byte_identical": sum(1 for r in renamed_matches if r["identical"]),
            "details": renamed_matches[:20],
        },
        "fuzzy_suggested": {"count": len(fuzzy), "pairs": fuzzy[:20]},
        "drive_only": {"count": len(drive_only), "paths": drive_only[:20]},
        "local_only": {"count": len(local_only), "paths": local_only[:20]},
    }


def _basename_key(path: str) -> tuple[str, str]:
    """Case/space-folded basename and top folder, with known drift stripped."""
    name = path.rsplit("/", 1)[-1].casefold()
    name = COPY_N_RE.sub(" ", name)
    name = " ".join(name.split())
    if name.endswith(".pdf"):
        name = name[:-4]
    parts = name.split()
    if parts and parts[0].rstrip(".").isdigit():
        parts = parts[1:]  # numbered prefixes like "127." differ between copies
    return " ".join(parts), path.split("/")[0]


def _alnum_key(path: str) -> str:
    """Aggressive normalization: only letters and digits survive, tokens
    like `pdf` / `revalidation` / bare copy-numbers dropped."""
    name = path.rsplit("/", 1)[-1].casefold()
    name = COPY_N_RE.sub(" ", name)
    name = "".join(ch if ch.isalnum() else " " for ch in name)
    words = [w for w in name.split() if w not in {"pdf", "revalidation"}]
    return " ".join(words)


def write_json(path: Path, payload: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


SYNC_LOG_NAME = "drive_drops_sync_log.jsonl"


def log_sync(manifest_path: Path, drop: str, action: str, **extra) -> None:
    """Append one JSON line recording a manifest/reconcile/download run.

    The log lives next to the manifest (inside the mirror area) because it is
    the only timestamped artifact: manifests and inventories are deliberately
    deterministic, so without this the run history evaporates with stderr.
    Appends are atomic for line-sized writes on POSIX.
    """
    log_path = Path(manifest_path).parent / SYNC_LOG_NAME
    entry = {
        "drop": drop,
        "action": action,
        "ts": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        **extra,
    }
    with log_path.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")


def add_drop_arguments(parser: argparse.ArgumentParser):
    parser.add_argument("--manifest", action="store_true",
                        help="Only refresh the upstream manifest (no downloads)")
    parser.add_argument("--reconcile", action="store_true",
                        help="Compare manifest against the local mirror and report")
    parser.add_argument("--download", action="store_true",
                        help="Download files that are new or changed upstream")
    parser.add_argument("--workers", type=int, default=10, metavar="N",
                        help="Concurrent workers for listing and metadata probes")
    parser.add_argument("--hash-sample", type=int, default=3, metavar="N",
                        help="Verify byte-identity by hashing up to N local files")
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument("--retries", type=int, default=3)
    parser.add_argument("--pause", type=float, default=0.1,
                        help="Seconds between retries per request (politeness pacing)")
    return parser
