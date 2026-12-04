#!/usr/bin/env python3
"""Inventory the OO1 workbook, local Drive exports, and DPWH provenance."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re
from shutil import copyfileobj
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent / "oo2/scripts"))
from crosscheck_dpwh_provenance import PROVENANCE, source_record, title_key, write_inventory
from download_drive_references import fetch_reference, load_workbook, read_references

WORKBOOK = ROOT / "OO1 with supporting docs.xlsx"
OUTPUT = ROOT / "drive_reference_inventory.json"
ARCHIVED_FOLDERS = {
    "1HXiXIHEYC7AE-3QwONgqhrtb5T4eXUs8": "B3-A",
    "10IMx6C8n7NJJXpFWumYk6r5eFyzyAg7Y": "B3-B",
}
BRIDGE_CODE = re.compile(r"\bB\d{5}[A-Z]{2}\b", re.I)
KEY_DOCUMENTS = ("BP 202", "Program of Work", "Certificate of implementability",
                 "Geotagged photos", "Development council endorsement")


TYPE_LABELS = {
    "has_bp202": "BP 202",
    "has_pow": "Program of Work",
    "has_certificate_of_implementability": "Certificate of implementability",
    "has_geotagged_photos": "Geotagged photos",
    "has_development_council": "Development council endorsement",
    "plans": "Engineering plans and designs",
    "budget_execution": "Budget execution forms",
    "cost": "Cost and unit price analysis",
    "profiles": "Project profiles and justifications",
    "maps": "Maps and spatial files",
    "approvals": "Other certifications and endorsements",
    "letters": "Letters and transmittals",
    "other": "Other files",
}


def import_archive(archive_path, dest):
    if dest.is_dir():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(archive_path) as archive, TemporaryDirectory(dir=dest.parent) as stage:
        payload = Path(stage) / "payload"
        payload.mkdir()
        for member in archive.infolist():
            path = PurePosixPath(member.filename)
            if path.is_absolute() or ".." in path.parts:
                raise ValueError(f"Invalid path in ZIP archive: {path}")
            if not member.is_dir():
                target = payload.joinpath(*path.parts[1:])
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(member) as source, target.open("xb") as output:
                    copyfileobj(source, output)
        payload.rename(dest)


def file_types(path):
    name = Path(path).name.upper()
    checks = {
        "has_bp202": ("BP202", "BP FORM 202"),
        "has_pow": ("POW",),
        "has_certificate_of_implementability": ("CERTIFICATE OF IMPLEMENTABILITY", "CERTIFICATE OF IMPLEMANTABILITY"),
        "has_development_council": ("PDC-",),
        "plans": ("PLAN_",),
        "budget_execution": ("BED",),
        "cost": ("DUPA",),
        "profiles": ("TECH JUSTIFICATION",),
        "maps": ("MAP PLOTTING",),
        "approvals": ("NO OBJECTION",),
        "letters": ("LETTER REQUEST", "L - DPWH"),
    }
    types = [kind for kind, terms in checks.items() if any(term in name for term in terms)]
    if "GEOTAG" in "/".join(PurePosixPath(path).parts[2:]).upper():
        types.append("has_geotagged_photos")
    return types or ["other"]


def folder_summary(rows, archives):
    summaries = []
    by_folder = defaultdict(list)
    for row in rows:
        if row["drive_id"]:
            by_folder[row["drive_id"]].append(row)
    for drive_id, group in by_folder.items():
        first = group[0]
        types = {kind for file in first["files"] for kind in file["document_types"]}
        summaries.append({
            "drive_id": drive_id,
            "rows": [row["row"] for row in group],
            "amount_php": sum(row["to_amount"] for row in group),
            "status": first["status"],
            "file_count": len(first["files"]),
            "local_source_archive": archives.get(drive_id),
            "key_document_types_found": [kind for kind in KEY_DOCUMENTS if kind in types],
        })
    return summaries


def add_provenance(rows):
    raw = PROVENANCE.read_bytes()
    data = json.loads(raw)
    house_index = defaultdict(list)
    nep_by_bridge = defaultdict(dict)
    for chain in data["chains"]:
        house = chain.get("house")
        if house and house.get("kind") == "project":
            house_index[(title_key(house["title"]), house["amount_php"])].append(chain)
        nep = chain.get("nep")
        if nep:
            for code in BRIDGE_CODE.findall(nep["title"]):
                nep_by_bridge[code.upper()][nep["id"]] = nep
    for row in rows:
        matches = house_index[title_key(row["project_title"]), row["to_amount"]]
        basis = "exact_title_and_amount"
        if not matches:
            matches = house_index[title_key(row["workbook_house_title"]), row["to_amount"]]
            basis = "workbook_column_a_title_and_amount"
        code = BRIDGE_CODE.search(row["project_title"])
        row["dpwh_provenance"] = {
            "amended_project": {
                "status": ("ambiguous_title_and_amount" if len(matches) > 1
                           else basis if matches else "no_amended_house_match"),
                "candidates": [{**source_record(chain), "amount_matches": True} for chain in matches],
            },
            "nep_bridge_code_candidates": [
                {**nep, "amount_matches": nep["amount_php"] == row["to_amount"]}
                for nep in nep_by_bridge[code[0].upper()].values()
            ] if code else [],
        }

    return {"source_bundle": "web/public/data/dpwh.json", "source_bundle_sha256": sha256(raw).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inventory-only", action="store_true", help="Use local archives and downloads")
    args = parser.parse_args()
    rows = read_references(WORKBOOK)
    workbook = load_workbook(WORKBOOK)
    try:
        for row in rows:
            sheet = workbook[row["sheet"]]
            row["workbook_house_title"] = sheet.cell(row["row"], 1).value
            if row["row"] > 20 and sheet["B20"].value == "MARKED AS RED FLAGS":
                row["section"] = sheet["B20"].value
    finally:
        workbook.close()

    resources = {(row["kind"], row["drive_id"]): row["url"] for row in rows if row["drive_id"]}
    archives = {}
    for drive_id, package in ARCHIVED_FOLDERS.items():
        copies = sorted(ROOT.glob(f"*Package {package}*.zip"))
        if len(copies) > 1:
            raise ValueError(f"Multiple local Drive exports for package {package}")
        if copies:
            dest = ROOT / "downloads" / f"folder-{drive_id}"
            import_archive(copies[0], dest)
            archives[drive_id] = copies[0].name

    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {key: pool.submit(fetch_reference, key, url, ROOT, args.inventory_only)
                for key, url in resources.items()}
        results = {key: job.result() for key, job in jobs.items()}

    reviewed_files = json.loads((ROOT / "document_type_evidence.json").read_text(encoding="utf-8"))
    for row in rows:
        row.update(results.get((row["kind"], row["drive_id"]), {"status": "no_reference", "files": []}))
        if row["drive_id"] in archives:
            row["local_source_archive"] = archives[row["drive_id"]]
        for file in row["files"]:
            reviewed = reviewed_files.get(file["path"])
            if reviewed and reviewed["bytes"] == file["bytes"]:
                file["document_type_evidence"] = {key: reviewed[key] for key in ("types", "note")}
                types = reviewed["types"]
            else:
                types = file_types(file["path"])
            file["document_type_ids"] = types
            file["document_types"] = [TYPE_LABELS[kind] for kind in types]
    provenance = add_provenance(rows)
    statuses = Counter(row["status"] for row in rows)
    write_inventory({
        "workbook": WORKBOOK.name,
        "unique_drive_resources": len(resources),
        "unique_downloaded_files": len({f["path"] for row in rows for f in row["files"]}),
        "status_counts": dict(statuses),
        "folder_summary": folder_summary(rows, archives),
        "dpwh_provenance": provenance,
        "references": rows,
    }, OUTPUT)
    print(OUTPUT, dict(statuses))
    return int(bool(statuses["failed"] or statuses["partial"]))


if __name__ == "__main__":
    raise SystemExit(main())
