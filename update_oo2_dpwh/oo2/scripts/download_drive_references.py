#!/usr/bin/env python3
"""Download public Drive references and inventory the OO2 amendment workbook."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

import openpyxl

from crosscheck_dpwh_provenance import MATCHES, PROVENANCE, enrich_inventory, write_inventory

ROOT = Path(__file__).resolve().parents[1]
PRIMARY_WORKBOOK = ROOT / "OO2 amendments.xlsx"
DELETED_WORKBOOK = ROOT / "AMENDMENT OO2A - deleted in SV.xlsx"
DOCUMENT_EVIDENCE = ROOT / "document_type_evidence.json"
DRIVE_URL = re.compile(r'https?://(?:drive|docs)\.google\.com/[^\s"<>),]+')
SECTION_LABELS = {"CHANGES IN PROJECT TITLE", "NEW PROJECTS"}


def drive_reference(url):
    parsed = urlsplit(url)
    match = re.search(r"/(folders|d)/([\w-]+)(?:/|$)", parsed.path)
    if match:
        kind = "folder" if match[1] == "folders" else "file"
        return kind, match[2]
    file_id = parse_qs(parsed.query).get("id", [""])[0]
    if re.fullmatch(r"[\w-]+", file_id):
        return "file", file_id
    return None, None


def load_workbook(path):
    try:
        return openpyxl.load_workbook(path)
    except ValueError as error:
        if "could not read stylesheet" not in str(error):
            raise
    # This workbook has font-family values that openpyxl rejects. Repair styles in memory.
    buffer = BytesIO()
    with ZipFile(path) as source, ZipFile(buffer, "w") as target:
        for name in source.namelist():
            data = source.read(name)
            if name == "xl/styles.xml":
                data = re.sub(
                    rb'<family val="(\d+)"\s*/>',
                    lambda match: b"" if int(match[1]) > 14 else match[0],
                    data,
                )
            target.writestr(name, data)
    return openpyxl.load_workbook(buffer)


def read_references(workbook_path):
    workbook = load_workbook(workbook_path)
    try:
        rows = []
        for sheet in workbook:
            headers = {str(cell.value).strip().upper().split(' (')[0]: cell.column
                       for cell in sheet[2] if cell.value}
            drive_column = headers.get("GDRIVE") or headers.get("DRIVE")
            amount_column = headers.get("TO AMOUNT") or headers.get("AMOUNT")
            title_column = headers.get("PROJECT TITLE")
            if not (drive_column and amount_column and title_column):
                continue
            merged_sources = {
                (row, column): sheet.cell(merged.min_row, merged.min_col)
                for merged in sheet.merged_cells.ranges
                for row, column in merged.cells
            }
            section = sheet.cell(1, title_column).value if sheet.title == "For assessment" else None
            for row_number in range(3, sheet.max_row + 1):
                def source(column):
                    return merged_sources.get((row_number, column)) or sheet.cell(row_number, column)

                def field(header):
                    column = headers.get(header)
                    return source(column).value if column else None

                title = sheet.cell(row_number, title_column).value
                if title in SECTION_LABELS or (sheet.title == "For assessment" and title == "Pasig City, Metro Manila"):
                    section = title
                    continue
                amount = source(amount_column).value
                if not isinstance(title, str) or not title.strip() or not isinstance(amount, (int, float)):
                    continue
                reference = source(drive_column)
                reason = source(headers["JUSTIFICATION"])
                target = reference.hyperlink.target if reference.hyperlink else ""
                urls = list(dict.fromkeys(
                    DRIVE_URL.findall(target or "") + DRIVE_URL.findall(str(reference.value or ""))
                ))
                for url in urls or [None]:
                    kind, drive_id = drive_reference(url) if url else (None, None)
                    rows.append({
                        "workbook": workbook_path.name,
                        "sheet": sheet.title,
                        "row": row_number,
                        "cell": reference.coordinate,
                        "section": section,
                        "project_title": title,
                        "from": field("FROM"),
                        "to_amount": amount,
                        "justification": reason.value,
                        "justification_cell": reason.coordinate,
                        "classification": field("CLASSIFICATION"),
                        "supporting_docs_note": field("SUPPORTING DOCS"),
                        "remarks": field("REMARKS") or (
                            sheet.cell(row_number, drive_column + 1).value if sheet.title == "For assessment" else None
                        ),
                        "reference_cell_value": reference.value,
                        "url": url,
                        "drive_id": drive_id,
                        "kind": kind,
                    })
        if not rows:
            raise ValueError("No project rows found under supported workbook headers")
        return rows
    finally:
        workbook.close()


def normalized_title(text):
    return " ".join(re.sub(r"[^\w]+", " ", text.casefold()).split())


def link_supplement(primary, supplemental):
    for source in supplemental:
        if source["sheet"] == "For assessment":
            continue
        same_amount = [row for row in primary if row["to_amount"] == source["to_amount"]]
        title = normalized_title(source["project_title"])
        matches = [row for row in same_amount if normalized_title(row["project_title"]) == title]
        basis = "title_and_amount"
        if len(matches) != 1 and source["drive_id"]:
            matches = [row for row in same_amount if row["drive_id"] == source["drive_id"]]
            basis = "drive_folder_and_amount"
        if len(matches) != 1:
            # These entries vary by location detail or engineering programme prefix.
            variants = ("construction of parian urban drainage system",
                        "construction of cabayongan river multi purpose project",
                        "construction of low height dam in pagsangahan river watershed")
            matches = [row for row in same_amount if any(
                phrase in title and phrase in normalized_title(row["project_title"]) for phrase in variants
            )]
            basis = "distinctive_project_title_and_amount"
        if len(matches) != 1 and source["drive_id"]:
            # A revised amount can share a folder; require the distinctive Navotas asset title.
            phrase = "improvement of road dike leading to navotas pumping station no 1"
            matches = [row for row in primary if row["drive_id"] == source["drive_id"]
                       and phrase in title and phrase in normalized_title(row["project_title"])]
            basis = "shared_folder_and_distinctive_title_amount_differs"
        if len(matches) == 1:
            match = matches[0]
            source["primary_match"] = {"sheet": match["sheet"], "row": match["row"], "basis": basis}


def inventory_files(directory, output):
    return [
        {"path": path.relative_to(output).as_posix(), "bytes": path.stat().st_size}
        for path in sorted(directory.rglob("*")) if path.is_file()
    ]


def download_folder_file(gdown, entry, target, options):
    from gdown.exceptions import FileURLRetrievalError

    try:
        if not gdown.download(id=entry.id, output=str(target), **options):
            raise RuntimeError("Drive file download failed")
    except FileURLRetrievalError:
        import requests

        # Google also serves public binary files through its direct download endpoint.
        with requests.get(
            "https://drive.usercontent.google.com/download",
            params={"id": entry.id, "export": "download", "confirm": "t"},
            stream=True,
            timeout=options["timeout"],
        ) as response:
            response.raise_for_status()
            if response.status_code != 200 or "attachment" not in response.headers.get(
                "Content-Disposition", ""
            ).lower():
                raise
            with target.open("wb") as file:
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    file.write(chunk)


def download_folder(gdown, url, directory, options):
    entries = gdown.download_folder(url=url, skip_download=True, **options)
    by_path = defaultdict(set)
    for entry in entries:
        by_path[entry.path].add(entry.id)

    errors = []
    directory.mkdir(parents=True, exist_ok=True)
    for entry in entries:
        relative = Path(entry.path)
        if relative.is_absolute() or ".." in relative.parts:
            errors.append({"file": entry.path, "error": "Invalid relative path"})
            continue
        if len(by_path[entry.path]) > 1:
            relative = relative.with_name(f"{relative.stem} [{entry.id}]{relative.suffix}")
        target = directory / relative
        if target.is_file():
            continue
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=directory.parent) as stage:
                temporary = Path(stage) / target.name
                download_folder_file(gdown, entry, temporary, options)
                temporary.replace(target)
        except Exception as error:
            errors.append({"file": entry.path, "drive_id": entry.id, "error": str(error)})
    return errors


def fetch_reference(key, url, output, inventory_only):
    kind, drive_id = key
    dest = output / "downloads" / f"{kind}-{drive_id}"
    partial = dest.with_name(dest.name + ".partial")
    errors = []
    try:
        if not dest.is_dir() and not inventory_only:
            import gdown

            dest.parent.mkdir(parents=True, exist_ok=True)
            options = dict(quiet=True, use_cookies=False, timeout=25)
            if kind == "folder":
                errors = download_folder(gdown, url, partial, options)
                if not errors:
                    partial.rename(dest)
            else:
                with TemporaryDirectory(prefix=".drive-", dir=dest.parent) as stage:
                    if not gdown.download(url=url, output=stage + "/", **options):
                        raise RuntimeError("Drive file download failed")
                    Path(stage).rename(dest)
    except Exception as error:
        errors.append({"error": str(error)})

    if dest.is_dir():
        files = inventory_files(dest, output)
        return {
            "status": "downloaded" if files else "empty_folder",
            "directory": dest.relative_to(output).as_posix(),
            "files": files,
        }

    files = inventory_files(partial, output)
    result = {"status": "partial" if files else "failed" if errors else "pending",
              "files": files}
    if errors:
        result["errors"] = errors
    return result


def apply_document_evidence(inventory, evidence_path=DOCUMENT_EVIDENCE):
    if not evidence_path.is_file():
        return
    evidence = json.loads(evidence_path.read_text(encoding="utf-8"))
    for row in inventory["references"] + inventory.get("supplemental_references", []):
        for file in row["files"]:
            reviewed = evidence.get(file["path"])
            file.pop("document_type_evidence", None)
            if reviewed and reviewed["bytes"] == file["bytes"]:
                file["document_type_evidence"] = {
                    "types": reviewed["types"], "note": reviewed["note"],
                }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xlsx", nargs="?", type=Path, default=PRIMARY_WORKBOOK)
    parser.add_argument("--output-dir", type=Path, default=ROOT)
    parser.add_argument("--inventory-only", action="store_true", help="Skip network requests")
    parser.add_argument("--workers", type=int, default=4, help="Concurrent Drive downloads")
    args = parser.parse_args()
    if args.workers < 1:
        parser.error("--workers must be at least 1")
    if not args.inventory_only:
        try:
            import gdown  # noqa: F401
        except ImportError:
            parser.error("Install gdown before downloading (python3 -m pip install 'gdown>=6.5.2,<7')")

    rows = read_references(args.xlsx)
    primary_run = args.xlsx.resolve() == PRIMARY_WORKBOOK.resolve()
    supplemental = read_references(DELETED_WORKBOOK) if primary_run and DELETED_WORKBOOK.is_file() else []
    link_supplement(rows, supplemental)
    all_rows = rows + supplemental
    resources = {}
    for row in all_rows:
        if row["drive_id"]:
            resources.setdefault((row["kind"], row["drive_id"]), row["url"])

    results = {}
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        pending = {
            pool.submit(fetch_reference, key, url, args.output_dir, args.inventory_only): key
            for key, url in resources.items()
        }
        for task in as_completed(pending):
            key = pending[task]
            results[key] = task.result()
            if not args.inventory_only:
                print(f"{key[1]} {results[key]['status']}", flush=True)

    for row in all_rows:
        key = (row["kind"], row["drive_id"])
        if key in results:
            row.update(results[key])
        else:
            status = "unsupported_reference" if row["url"] or row["reference_cell_value"] else "no_reference"
            row.update(status=status, files=[])

    counts = Counter(row["status"] for row in rows)
    inventory = {
        "workbook": args.xlsx.name,
        "reference_count": sum(row["url"] is not None for row in rows),
        "unique_drive_resources": len({(row["kind"], row["drive_id"]) for row in rows if row["drive_id"]}),
        "status_counts": dict(counts),
        "references": rows,
    }
    if supplemental:
        inventory["supplemental_references"] = supplemental
        inventory["supplemental_summary"] = {
            "workbook": DELETED_WORKBOOK.name,
            "row_counts": dict(Counter(row["sheet"] for row in supplemental)),
            "linked_rows": sum("primary_match" in row for row in supplemental),
            "unique_drive_resources_across_workbooks": len(resources),
            "status_counts": dict(Counter(row["status"] for row in supplemental)),
        }
    if primary_run or args.xlsx.resolve() == DELETED_WORKBOOK.resolve():
        apply_document_evidence(inventory)
        if MATCHES.is_file() and PROVENANCE.is_file():
            enrich_inventory(inventory, include_csv=primary_run)

    target = args.output_dir / "drive_reference_inventory.json"
    write_inventory(inventory, target)
    print(f"{target} {dict(counts)}")
    return int(any(row["status"] in {"failed", "partial", "unsupported_reference"} for row in all_rows))


if __name__ == "__main__":
    raise SystemExit(main())
