#!/usr/bin/env python3
"""Add DPWH provenance cross-references to an OO2 inventory without downloading files."""

import argparse
from collections import Counter, defaultdict
import csv
from decimal import Decimal
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
MATCHES = ROOT / "oo2_match_to_dpwh.csv"
PROVENANCE = ROOT.parents[1] / "web/public/data/dpwh.json"
INVENTORY = ROOT / "drive_reference_inventory.json"
FROM_AMOUNT = re.compile(r"\s+-\s+Php\s+([\d,]+(?:\.\d+)?)\s*$", re.IGNORECASE)


# Independently reviewed title variants in the deleted-in-SV workbook.
# Check both title fragments and the amount before using a stored chain ID.
SUPPLEMENT_HOUSE_CANDIDATES = {
    13: ("hb:ic:c0996", "manila north rd, pampanga", "manila north rd, pampanga",
         "Same road, station ranges and amount. The workbook adds the programme heading."),
    16: ("hb:ic:c2844", "calauag–san felipe bypass road", "calauag - san felipe by-pass road",
         "Same bypass road and amount. The House title specifies the station range."),
    17: ("hb:ic:c1009", "calamba-sta. cruz, famy jct rd", "calamba-sta. cruz, famy jct rd",
         "Same road, station range and amount. The workbook adds the programme and locality."),
    18: ("hb:ic:c8004", "replacement of calaanan steel bridge", "replacement of calaanan steel bridge",
         "Same bridge, locality and amount. The House title specifies the station range."),
    19: ("hb:ic:c2931", "cdo-new western diversion road", "cdo-new western diversion road",
         "Same road section, station ranges and amount. The workbook adds Completion of."),
}


def title_key(title):
    return " ".join((title or "").casefold().split())


def money(value):
    return Decimal(str(value).replace(",", "")) if value not in (None, "") else None


def source_record(chain):
    return {
        "chain_id": chain["id"],
        "house": chain["house"],
        "nep": chain.get("nep"),
        "hgab": chain.get("review"),
        "comparison": chain.get("comparison"),
        "senate_action": chain.get("actions", {}).get("house_senate"),
        "senate": chain.get("senate") and {key: chain["senate"].get(key) for key in ("id", "pdf_page", "sv_php")},
    }


def check_csv_match(row, entry, chains):
    if not entry:
        return None, None
    if (title_key(entry["title"]) != title_key(row["project_title"])
            or money(entry["to_amount"]) != money(row["to_amount"])):
        return {"status": "workbook_row_mismatch"}, None

    match = {
        "chain_id": entry["chain_id"],
        "match_via": entry["match_via"],
        "match_score": float(entry["match_score"]) if entry["match_score"] else None,
        "matched_house_title": entry["matched_house_title"],
    }
    chain = chains.get(entry["chain_id"])
    if not chain:
        return {**match, "status": "chain_not_found"}, None
    house = chain.get("house") or {}
    if (house.get("kind") != "project"
            or title_key(entry["matched_house_title"]) != title_key(house.get("title"))
            or money(entry["house_php"]) != money(house.get("amount_php"))):
        return {**match, "status": "house_record_mismatch"}, None
    return {**match, "status": "house_record_checked"}, chain


def check_amended_project(row, exact_title, csv_match, csv_chain):
    amount = money(row["to_amount"])
    exact = [chain for chain in exact_title if amount is not None
             and money(chain["house"]["amount_php"]) == amount]
    if exact:
        status = "exact_title_and_amount" if len(exact) == 1 else "ambiguous_title_and_amount"
        candidates = exact
    elif exact_title:
        status, candidates = "exact_title_only", exact_title
    elif csv_chain and csv_match["match_via"] == "title":
        status, candidates = "csv_title_candidate", [csv_chain]
    else:
        status, candidates = "no_amended_house_match", []
    return {
        "status": status,
        "candidates": [
            {
                **source_record(chain),
                "amount_matches": (money(chain["house"]["amount_php"]) == amount
                                   if amount is not None else None),
            }
            for chain in candidates
        ],
    }


def supplement_house_candidate(row, chains):
    if row.get("workbook") != "AMENDMENT OO2A - deleted in SV.xlsx" or row["sheet"] != "Copy of 002":
        return None
    entry = SUPPLEMENT_HOUSE_CANDIDATES.get(row["row"])
    if not entry:
        return None
    chain_id, workbook_title, house_title, note = entry
    chain = chains.get(chain_id)
    house = (chain or {}).get("house", {})
    if (workbook_title in title_key(row["project_title"])
            and house_title in title_key(house.get("title"))
            and house.get("amount_php") == row["to_amount"]):
        return {
            "status": "reviewed_title_variant",
            "candidates": [{**source_record(chain), "amount_matches": True, "match_note": note}],
        }
    return None


def check_nep_from(row, nep_by_title):
    original = row.get("from")
    if not original:
        return None
    suffix = FROM_AMOUNT.search(original)
    title = original[:suffix.start()] if suffix else original
    amount = money(suffix[1]) if suffix else None
    hits = nep_by_title.get(title_key(title), {})
    return {
        "title": title,
        "amount_php": float(amount) if amount is not None else None,
        "matches": [
            {**nep, "chain_ids": sorted(chain_ids),
             "amount_matches": money(nep["amount_php"]) == amount if amount is not None else None}
            for nep, chain_ids in hits.values()
        ],
    }


def enrich_inventory(inventory, matches_path=MATCHES, provenance_path=PROVENANCE, *, include_csv=True):
    data_bytes = provenance_path.read_bytes()
    data = json.loads(data_bytes)
    chains = {chain["id"]: chain for chain in data["chains"]}
    matches_bytes = matches_path.read_bytes()
    matches = {}
    for match in csv.DictReader(matches_bytes.decode("utf-8-sig").splitlines(keepends=True)):
        row_number = int(match["row"])
        if row_number in matches:
            raise ValueError(f"Multiple CSV matches for workbook row {row_number}")
        matches[row_number] = match

    house_by_title = defaultdict(list)
    nep_by_title = defaultdict(dict)
    for chain in chains.values():
        house = chain.get("house")
        if house and house.get("kind") == "project":
            house_by_title[title_key(house["title"])].append(chain)
        nep = chain.get("nep")
        if nep and nep.get("allocation_kind") == "project":
            _, ids = nep_by_title[title_key(nep["title"])].setdefault(nep["id"], (nep, set()))
            ids.add(chain["id"])

    counts = Counter()
    supplemental = inventory.get("supplemental_references", [])
    for row in inventory["references"] + supplemental:
        primary = row.get("workbook", inventory.get("workbook")) == "OO2 amendments.xlsx"
        entry = matches.get(row["row"]) if include_csv and primary and row["sheet"] == "002-A" else None
        csv_match, csv_chain = check_csv_match(row, entry, chains)
        amended = check_amended_project(
            row, house_by_title.get(title_key(row["project_title"]), []), csv_match, csv_chain,
        )
        if amended["status"] == "no_amended_house_match":
            amended = supplement_house_candidate(row, chains) or amended
        if csv_chain and all(item["chain_id"] != csv_chain["id"] for item in amended["candidates"]):
            csv_match["reference"] = source_record(csv_chain)
        row["dpwh_provenance"] = {
            "amended_project": amended,
            "csv_match": csv_match,
            "workbook_from_nep": check_nep_from(row, nep_by_title),
        }
        if primary or not supplemental:
            counts[amended["status"]] += 1

    inventory["dpwh_provenance"] = {
        "source_bundle": provenance_path.name,
        "source_bundle_sha256": sha256(data_bytes).hexdigest(),
        "match_csv": matches_path.name,
        "match_csv_sha256": sha256(matches_bytes).hexdigest(),
        "nep_source": "FY2027 NEP Volume II-B",
        "house_source": "HB 10858 third reading, Volume I-C",
        "hgab_match_basis": "Existing provenance bridge on House PDF page, amount and title.",
        "amended_project_status_counts": dict(counts),
    }


def write_inventory(inventory, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=target.parent) as stage:
        draft = Path(stage) / target.name
        draft.write_text(json.dumps(inventory, ensure_ascii=False, indent=2, default=str) + "\n",
                         encoding="utf-8")
        draft.replace(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", nargs="?", type=Path, default=INVENTORY)
    parser.add_argument("--matches", type=Path, default=MATCHES)
    parser.add_argument("--provenance", type=Path, default=PROVENANCE)
    args = parser.parse_args()
    inventory = json.loads(args.inventory.read_text(encoding="utf-8"))
    enrich_inventory(inventory, args.matches, args.provenance)
    write_inventory(inventory, args.inventory)
    print(args.inventory, inventory["dpwh_provenance"]["amended_project_status_counts"])


if __name__ == "__main__":
    main()
