"""Attribute local document evidence to the Overview's budget populations."""

import csv
import json
import re
import unicodedata
from collections import Counter, defaultdict
from decimal import Decimal
from urllib.parse import unquote, urlsplit


KEY_DOCUMENT_TYPES = {
    "POW", "BP 202", "Certificate of Implementability",
    "Development Council", "Geotagged photos",
}
DASHES = str.maketrans("–—−", "---")


def csv_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        yield from csv.DictReader(stream)


def title_key(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", value).translate(DASHES).casefold())


def amount(row, stage):
    return int(row[f"{stage}_php"] or 0)


class DpwhEvidence:
    def __init__(self, root):
        folder = root / "dpwh_HGAB_REVIEW_SET"
        self.review = defaultdict(list)
        for row in csv_rows(folder / "house-bill-2027-dpwh-projects.csv"):
            house_id = unquote(urlsplit(row["project_page"]).path.rsplit("/", 1)[-1])
            self.review[house_id].append(row)

        self.documents = defaultdict(list)
        self.transparency_docs = defaultdict(set)
        for row in csv_rows(folder / "house-bill-2027-dpwh-documents.csv"):
            self.documents[row["hgab_id"]].append(row)
            if (
                row["source"] == "dpwh_transparency"
                and row["folder_code"]
                and row["document_type"] in KEY_DOCUMENT_TYPES
            ):
                self.transparency_docs[row["folder_code"]].add(row["document_type"])

        analysis = root / "analysis/data"
        pairs = json.loads((analysis / "stage_trace_2027.json").read_text())["projects"]
        self.proposals = defaultdict(list)
        for row in pairs:
            if row["api"] and row["nep"]:
                self.proposals[row["nep"]["id"]].append(row["api"]["id"])
        self.comparison = {
            row["ID"]: row for row in csv_rows(analysis / "dpwh_comparison_all_2027.csv")
        }

    def nep_document_count(self, row, candidates):
        comparison = self.comparison.get(row["id"])
        proposals = self.proposals[comparison["nep_source_id"]] if comparison else []
        if not proposals:
            return None
        if len(candidates) == 1 and candidates[0]["dpwh_proposal_code"] in proposals:
            review = candidates[0]
            return len({
                doc["document_type"] for doc in self.documents[review["hgab_id"]]
                if doc["source"] == "dpwh_transparency"
                and doc["folder_code"] == review["dpwh_proposal_code"]
                and doc["document_type"] in KEY_DOCUMENT_TYPES
            })
        doc_types = set()
        for proposal in proposals:
            doc_types.update(self.transparency_docs.get(proposal, ()))
        return len(doc_types)

    def classify(self, row, stage):
        """Return a four-flag value, or None when the line has no checked inventory record."""
        candidates = self.review.get(row["house_id"], [])
        if stage == "nep":
            found = self.nep_document_count(row, candidates)
        elif not candidates:
            found = None
        else:
            found = max(int(review["key_documents_found"]) for review in candidates)
        # Prior workbook fill on checked sources: 4–5 yellow, 1–3 orange, 0 red.
        # Unchecked inventory links return None → matching queue (unresolved).
        if found is None:
            return None
        if found >= 4:
            return "yellow"
        if found == 0:
            return "red"
        if 1 <= found <= 3:
            return "orange"
        raise ValueError(f"Invalid DPWH key-document count {found}")


def dpwh_breakdown(rows, stages, evidence):
    results = {}
    for stage in stages:
        buckets = {
            key: {"count": 0, "amount": 0} for key in ("red", "orange", "yellow", "green", "unresolved")
        }
        for row in rows:
            value = amount(row, stage)
            if value <= 0:
                continue
            bucket = buckets[evidence.classify(row, stage) or "unresolved"]
            bucket["count"] += 1
            bucket["amount"] += value
        results[stage] = buckets
    return results


def dpwh_second_reading_assessment(root):
    """Flag funded Annex A-5 Operations rows via the shared OO1/OO2 JS model.

    Overview's Senate column follows dpwh-senate-documents.html: five key
    document types from HGAB review-set booleans merged with downloaded OO1/OO2
    amendment folders. Unchecked sources land in unresolved.
    """
    import subprocess

    script = root / "scripts" / "dpwh_overview_second_reading_flags.mjs"
    result = subprocess.run(
        ["node", str(script)],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def dpwh_inventory_assessment(root, rows, stages):
    """HGAB stage flags retained for SCR comparison; Overview also shows 2R."""
    house_flags = dpwh_breakdown(rows, stages, DpwhEvidence(root))
    second = dpwh_second_reading_assessment(root)
    return {
        "flags": {
            **house_flags,
            "second_reading": second["flags"],
        },
        "flagTotals": {
            **{
                stage: {
                    "funded": sum(bucket["count"] for bucket in house_flags[stage].values()),
                    "amount": sum(bucket["amount"] for bucket in house_flags[stage].values()),
                }
                for stage in stages
            },
            "second_reading": {
                "funded": second["funded"],
                "amount": second["amount"],
            },
        },
        "flagColumns": [
            ["senate", "Senate committee (SCR)"],
            ["second_reading", "Senate second reading"],
        ],
        "documentCoverage": dpwh_document_coverage(root),
        "secondReading": {
            "coverage": second["coverage"],
            "excluded": second.get("excluded") or {},
            "cut_or_zero": second.get("cut_or_zero") or 0,
            "cut_or_zero_house_amount": second.get("cut_or_zero_house_amount") or 0,
            "uncheckedSlices": second.get("uncheckedSlices") or [],
            "unlistedSlices": second.get("unlistedSlices") or [],
            "fapOrange": second.get("fapOrange") or {},
            "operationsControl": second.get("operationsControl") or {},
            "evidenceLink": "./dpwh-senate-documents.html",
            "records": second.get("records") or [],
        },
    }


def dpwh_document_coverage(root):
    folder = root / "dpwh_HGAB_REVIEW_SET"
    projects = list(csv_rows(folder / "house-bill-2027-dpwh-projects.csv"))
    project_ids = {row["hgab_id"] for row in projects}
    if len(project_ids) != len(projects):
        raise ValueError("Duplicate DPWH review project IDs")
    documents = defaultdict(set)
    for row in csv_rows(folder / "house-bill-2027-dpwh-documents.csv"):
        if row["document_type"] in KEY_DOCUMENT_TYPES:
            documents[row["hgab_id"], row["source"]].add(row["document_type"])
    columns = [
        ["senate_copy", "House bill (Senate copies)"],
        ["dpwh_transparency", "NEP (DPWH Transparency)"],
        ["either", "Either source"],
    ]
    bands = {
        count: {
            "documents": count,
            **{source: {"count": 0, "amount": 0} for source, _ in columns},
        }
        for count in range(6)
    }
    incomplete_file_rows = 0
    discrepancy_amount = 0
    discrepancy_bands = defaultdict(lambda: {"count": 0, "amount": 0})
    for project in projects:
        project_id = project["hgab_id"]
        recorded = int(project["key_documents_found"])
        union = documents[project_id, "senate_copy"] | documents[project_id, "dpwh_transparency"]
        if len(union) != recorded:
            incomplete_file_rows += 1
            value = int(project["amount_php"])
            discrepancy_amount += value
            discrepancy = discrepancy_bands[recorded, len(union)]
            discrepancy["count"] += 1
            discrepancy["amount"] += value
        counts = {
            "senate_copy": len(documents[project_id, "senate_copy"]),
            "dpwh_transparency": len(documents[project_id, "dpwh_transparency"]),
            "either": recorded,
        }
        for source, count in counts.items():
            if count not in bands:
                raise ValueError(f"Invalid DPWH key-document count {count}")
            band = bands[count][source]
            band["count"] += 1
            band["amount"] += int(project["amount_php"])

    total_amount = sum(int(project["amount_php"]) for project in projects)
    for source, _ in columns:
        if (
            sum(band[source]["count"] for band in bands.values()) != len(projects)
            or sum(band[source]["amount"] for band in bands.values()) != total_amount
        ):
            raise ValueError(f"DPWH coverage does not reconcile for {source}")
    return {
        "columns": columns,
        "bands": [bands[count] for count in range(5, -1, -1)],
        "projects": len(projects),
        "amount": total_amount,
        "fileInventoryDifferences": incomplete_file_rows,
        "fileInventoryDifferenceAmount": discrepancy_amount,
        "fileInventoryDifferenceBands": [
            {"compiled": recorded, "files": listed, **values}
            for (recorded, listed), values in sorted(discrepancy_bands.items(), reverse=True)
        ],
    }


def scoped_breakdown(rows, stage, assignments):
    """Summarize the classified subset and retain the remaining funded lines."""
    buckets = defaultdict(lambda: {"count": 0, "amount": 0})
    buckets["unresolved"] = {"count": 0, "amount": 0}
    for row in rows:
        value = amount(row, stage)
        if value > 0:
            bucket = buckets[assignments.get(row["id"], "unresolved")]
            bucket["count"] += 1
            bucket["amount"] += value
    return dict(buckets)


def fmr_second_reading_assessment(root):
    """Flag funded Annex A-1 second-reading rows via the shared JS classifier."""
    import subprocess

    script = root / "scripts" / "fmr_overview_second_reading_flags.mjs"
    result = subprocess.run(
        ["node", str(script)],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def fmr_inventory_assessment(root, stages):
    index = json.loads((root / "web/public/data/fmr-docs.json").read_text())
    projects = {
        row["id"]: row for row in json.loads((root / "web/public/data/fmr/projects.json").read_text())
    }
    evidence = defaultdict(list)
    for report in index["reports"]:
        candidates = [row for row in report["candidates"] if row["score"] >= index["min_score"]]
        for position, candidate in enumerate(candidates):
            attributed = candidate["exact_title"] or (
                position == 0 and candidate["grade"] in ("strong", "weak")
            )
            grade = candidate["grade"] if attributed else "review"
            evidence[candidate["project_id"]].append((candidate["score"], grade))

    flags = {}
    totals = {}
    coverage = {}
    for stage in stages:
        buckets = defaultdict(lambda: {"count": 0, "amount": 0})
        buckets["unresolved"] = {"count": 0, "amount": 0}
        chain_counts = Counter()
        for chain in index["coverage"]:
            project = projects[chain["project_id"]]
            senate = project.get("restated_by") or project.get("senate") or {}
            values = {
                "nep": (project.get("nep") or {}).get("amount_m", chain.get("nep_m")),
                "house": project.get("house_m", chain.get("house_m")),
                "senate": senate.get("sv_m"),
            }
            value = int(Decimal(str(values[stage] or 0)) * 1_000_000)
            if value <= 0:
                continue
            matches = evidence[chain["project_id"]]
            ranked = sorted(matches, key=lambda match: -match[0])
            grade = next((grade for _, grade in ranked if grade != "review"), "review" if ranked else "unmatched")
            flag = "yellow" if grade in ("strong", "weak") else "unresolved" if matches else "red"
            chain_counts[grade] += 1
            for source, source_value in values.items():
                if (source_value or 0) > 0:
                    chain_counts[f"{source}_funded"] += 1
            bucket = buckets[flag]
            bucket["count"] += 1
            bucket["amount"] += value
        flags[stage] = dict(buckets)
        totals[stage] = {
            "funded": sum(bucket["count"] for bucket in buckets.values()),
            "amount": sum(bucket["amount"] for bucket in buckets.values()),
        }
        coverage[stage] = {
            "total": totals[stage]["funded"],
            "supported": chain_counts["strong"] + chain_counts["weak"],
            "strong": chain_counts["strong"],
            "weak": chain_counts["weak"],
            "review": chain_counts["review"],
            "unmatched": chain_counts["unmatched"],
            "unmatched_amount": buckets["red"]["amount"],
            "memberships": {source: chain_counts[f"{source}_funded"] for source in stages},
        }

    # Retain committee-chain flags for SCR comparison; Overview also shows 2R.
    second = fmr_second_reading_assessment(root)
    flags["second_reading"] = second["flags"]
    totals["second_reading"] = {
        "funded": second["funded"],
        "amount": second["amount"],
    }
    return {
        "flags": flags,
        "flagTotals": totals,
        "coverage": {"chains": index["summary"]["chains"], "stages": coverage},
        "flagColumns": [
            ["senate", "Senate committee (SCR)"],
            ["second_reading", "Senate second reading"],
        ],
        "secondReading": {
            "join_failures": second["join_failures"],
            "coverage": second["coverage"],
            "evidenceLink": "./FMR-second-reading-validation.html?funded=1",
            "records": second.get("records") or [],
        },
    }


def nia_workbook_ids(root, rows):
    chains = defaultdict(list)
    path = root / "web/public/data/export/nia/chains-full.csv"
    for row in csv_rows(path):
        key = (row["senate_pdf_page"], title_key(row["senate_senate_title"]), row["senate_sv_php"])
        chains[key].append(row)
    release_keys = {
        row["id"]: (row["senate_page"], title_key(row["title"]), row["senate_php"])
        for row in rows if amount(row, "senate") > 0
    }
    key_counts = Counter(release_keys.values())
    row_ids = {}
    for row_id, key in release_keys.items():
        matches = chains[key]
        if len(matches) != 1 or key_counts[key] != 1:
            continue
        workbook = json.loads(matches[0]["workbook"] or "[]")
        if len(workbook) == 1:
            row_ids[row_id] = workbook[0]["id"]
    workbook_counts = Counter(row_ids.values())
    return {key: value for key, value in row_ids.items() if workbook_counts[value] == 1}


def nia_second_reading_assessment(root):
    """Flag funded Annex A-4 second-reading rows via the shared JS classifier.

    The Overview Senate column follows nia-second-reading-documents.html:
    POW/picture flags transfer only through a unique hearing-workbook ID;
    join failures collapse into unresolved for the four-color table.
    """
    import subprocess

    script = root / "scripts" / "nia_overview_second_reading_flags.mjs"
    result = subprocess.run(
        ["node", str(script)],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(result.stdout)


def nia_inventory_assessment(root, rows):
    path = root / "analysis-nia/data/program_of_works/pow_review_availability.json"
    inventory = json.loads(path.read_text())
    by_workbook = {row["senate_id"]: row for row in inventory["coverage"]}
    if len(by_workbook) != len(inventory["coverage"]):
        raise ValueError("Duplicate NIA workbook IDs")
    workbook_flags = defaultdict(lambda: {"count": 0, "amount": 0})
    classification = {}
    for project in by_workbook.values():
        has_pow = project["has_pow"]
        has_photos = project["has_photos"]
        if has_pow and has_photos:
            flag = "yellow"
        elif has_pow or has_photos:
            flag = "orange"
        else:
            flag = "red"
        classification[project["senate_id"]] = flag
        bucket = workbook_flags[flag]
        bucket["count"] += 1
        bucket["amount"] += project["amount"] or 0

    # Retain the committee-roster transfer for reconciliation checks / audits,
    # but Overview's Senate column is the second-reading annex population.
    assignments = {
        row: classification[workbook]
        for row, workbook in nia_workbook_ids(root, rows).items()
        if workbook in by_workbook
    }
    second = nia_second_reading_assessment(root)
    return {
        "flags": {
            "workbook": dict(workbook_flags),
            "second_reading": second["flags"],
            "senate": scoped_breakdown(rows, "senate", assignments),
        },
        "flagTotals": {
            "workbook": {
                "funded": len(by_workbook),
                "amount": sum(row["amount"] or 0 for row in by_workbook.values()),
            },
            "second_reading": {
                "funded": second["funded"],
                "amount": second["amount"],
            },
            "senate": {
                "funded": sum(amount(row, "senate") > 0 for row in rows),
                "amount": sum(amount(row, "senate") for row in rows),
            },
        },
        "flagColumns": [
            ["workbook", "Senate hearing workbook"],
            ["second_reading", "Senate second reading"],
        ],
        "secondReading": {
            "join_failures": second["join_failures"],
            "coverage": second["coverage"],
            "evidenceLink": "./nia-second-reading-documents.html",
            "records": second.get("records") or [],
        },
    }


def hfep_funding_types(rows, stages):
    types = ("Infrastructure", "Medical equipment", "Motor vehicle")
    result = []
    for label in types:
        by_stage = {}
        for stage in stages:
            values = [amount(row, stage) for row in rows if row["pap"] == label and amount(row, stage) > 0]
            by_stage[stage] = {"count": len(values), "amount": sum(values)}
        result.append({"label": label, "stages": by_stage})
    return result


def inventory_coverage(root):
    nia = []
    for filename, label in [
        ("pow_availability.json", "Initial PBC upload"),
        ("pow_review_availability.json", "POW for review"),
    ]:
        source = root / "analysis-nia/data/program_of_works" / filename
        summary = json.loads(source.read_text())["summary"]
        nia.append({
            "label": label,
            "total": summary["senate_projects"],
            "matched": summary["senate_projects_with_docs"],
            "pow": summary["senate_projects_with_pow"],
            "pictures": summary["senate_projects_with_photos"],
        })
    return {
        "nia": nia,
    }


def hfep_inventory_coverage(catalogue, rows, stages):
    facilities = defaultdict(list)

    def region_key(value):
        return title_key(re.sub(r"^[a-z]\.\s*", "", value).replace("-", "")).replace("regionivb", "mimaropa")

    for facility in catalogue["facilities"]:
        key = (region_key(facility["region"]), title_key(facility["facility"]))
        facilities[key].append(facility)

    result = {}
    for stage in stages:
        linked = []
        public = []
        files = []
        for row in rows:
            if amount(row, stage) <= 0:
                continue
            title = row["house_title"] if stage == "house" else row["title"]
            if stage == "nep":
                if row["status"] != "nep_only" and not row["house_title"]:
                    continue
                if row["house_title"] and title_key(row["house_title"]) != title_key(row["title"]):
                    continue
            candidates = facilities[(region_key(row["region"]), title_key(title))]
            if len(candidates) != 1:
                continue
            candidate = candidates[0]
            if row["office"] and title_key(row["office"]) != title_key(candidate["province"]):
                continue
            linked.append(row)
            if (candidate["resource"] or {}).get("access_status") == "public":
                public.append(row)
            download = candidate["download"] or {}
            if download.get("file_count") and not download.get("needs_review") and download.get("match_type") in {
                "direct_1to1", "shared_subfolder_match", "shared_filename_match",
            }:
                files.append(row)

        result[stage] = {
            key: {"count": len(matches), "amount": sum(amount(row, stage) for row in matches)}
            for key, matches in (("matched", linked), ("public", public), ("files", files))
        }
    return {
        "snapshot": catalogue["generated_at"],
        "facilities": len(catalogue["facilities"]),
        "downloaded": catalogue["counts"]["downloaded_facilities"],
        "public": sum((row["resource"] or {}).get("access_status") == "public" for row in catalogue["facilities"]),
        "stages": result,
    }


def hfep_combined_records(catalogue):
    records = []
    for facility in catalogue["facilities"]:
        budget = facility["budget"]
        sources = [stage for stage in ("nep", "senate") if budget[f"{stage}_total"] > 0]
        if not sources:
            continue
        records.append({
            "facility_code": facility["facility_code"],
            "facility": facility["facility"],
            "region": facility["region"],
            "province": facility["province"],
            "sources": sources,
            "nep_php": int(budget["nep_total"]),
            "senate_php": int(budget["senate_total"]),
            "downloaded": bool(facility["download"]["downloaded"]),
            "access_status": (facility["resource"] or {}).get("access_status"),
        })
    if len({row["facility_code"] for row in records}) != len(records):
        raise ValueError("Duplicate facility IDs in the HFEP NEP and Senate union")
    downloaded = sum(row["downloaded"] for row in records)
    return {
        "snapshot": catalogue["generated_at"],
        "summary": {
            "nep": sum("nep" in row["sources"] for row in records),
            "senate": sum("senate" in row["sources"] for row in records),
            "overlap": sum(len(row["sources"]) == 2 for row in records),
            "total": len(records),
            "downloaded": downloaded,
            "pending": len(records) - downloaded,
        },
        "records": records,
    }


def hfep_combined_flags(combined):
    buckets = {
        source: defaultdict(lambda: {"count": 0, "amount": 0})
        for source in ("nep", "senate", "combined")
    }
    for record in combined["records"]:
        if record["downloaded"]:
            flag = "orange"
        elif record["access_status"] in ("auth_required", "not_found", "no_url"):
            flag = "red"
        else:
            flag = "unresolved"
        for source in ("nep", "senate"):
            value = record[f"{source}_php"]
            if value > 0:
                buckets[source][flag]["count"] += 1
                buckets[source][flag]["amount"] += value
        buckets["combined"][flag]["count"] += 1
        buckets["combined"][flag]["amount"] += record["nep_php"] + record["senate_php"]
    return {
        "flags": {source: dict(values) for source, values in buckets.items()},
        "flagTotals": {
            source: {
                "funded": sum(bucket["count"] for bucket in values.values()),
                "amount": sum(bucket["amount"] for bucket in values.values()),
            }
            for source, values in buckets.items()
        },
        "flagColumns": [
            ["nep", "NEP"],
            ["senate", "Senate"],
            ["combined", "NEP + Senate List"],
        ],
    }
