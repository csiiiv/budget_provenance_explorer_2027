"""Summarize the verified Senate comparison release for the web overview."""

import argparse
import csv
import json
from pathlib import Path

from budget_overview_evidence import (
    DpwhEvidence, dpwh_breakdown, dpwh_document_coverage,
    fmr_inventory_assessment, hfep_combined_flags, hfep_combined_records,
    hfep_funding_types, hfep_inventory_coverage,
    inventory_coverage, nia_inventory_assessment,
)


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "data_formalization/data/nodes/import/senate_bettergov_2027.manifest.json"
OUTPUT = ROOT / "web/src/budgetOverviewData.json"
HFEP_COVERAGE = ROOT / "data_formalization/data/hfep_document_coverage.json"
HFEP_RECORDS = ROOT / "data_formalization/data/hfep_nep_senate_records.json"
CONTROLS = {
    "dpwh": 520_876_384_250,
    "fmr": 16_000_000_000,
    "nia": 17_748_181_000,
    "hfep": 15_513_059_000,
}
STAGES = ("nep", "house", "senate")


def summarize(rows):
    amounts = {
        stage: [int(row[f"{stage}_php"] or 0) for row in rows]
        for stage in STAGES
    }
    totals = {
        stage: {"amount": sum(values), "funded": sum(value > 0 for value in values)}
        for stage, values in amounts.items()
    }
    changes = []
    for before, after in zip(STAGES, STAGES[1:]):
        pairs = list(zip(amounts[before], amounts[after]))
        changes.append({
            "net": totals[after]["amount"] - totals[before]["amount"],
            "newlyFunded": sum(old <= 0 < new for old, new in pairs),
            "noLongerFunded": sum(new <= 0 < old for old, new in pairs),
            "increased": sum(0 < old < new for old, new in pairs),
            "decreased": sum(0 < new < old for old, new in pairs),
        })
    source = next(row["senate_pdf_url"] for row in rows if row["senate_pdf_url"])
    return {"totals": totals, "changes": changes, "source": source.split("#")[0]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hfep-catalog", type=Path, help="Refresh coverage from the HFEP facilities_catalog.json")
    args = parser.parse_args()
    source = ROOT / json.loads(MANIFEST.read_text())["path"]
    by_program = {program: [] for program in CONTROLS}
    with source.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["program"] in by_program:
                by_program[row["program"]].append(row)
    overview = {}
    for program, rows in by_program.items():
        if len({row["id"] for row in rows}) != len(rows):
            raise ValueError(f"Duplicate comparison IDs for {program}")
        overview[program] = summarize(rows)
        if overview[program]["totals"]["senate"]["amount"] != CONTROLS[program]:
            raise ValueError(f"Senate amount for {program} differs from the verified control")
    overview["dpwh"]["flags"] = dpwh_breakdown(by_program["dpwh"], STAGES, DpwhEvidence(ROOT))
    overview["dpwh"]["documentCoverage"] = dpwh_document_coverage(ROOT)
    overview["fmr"].update(fmr_inventory_assessment(ROOT, STAGES))
    overview["nia"].update(nia_inventory_assessment(ROOT, by_program["nia"]))
    overview["hfep"]["fundingTypes"] = hfep_funding_types(by_program["hfep"], STAGES)
    for stage in STAGES:
        values = [item["stages"][stage] for item in overview["hfep"]["fundingTypes"]]
        totals = overview["hfep"]["totals"][stage]
        if (
            sum(item["amount"] for item in values) != totals["amount"]
            or sum(item["count"] for item in values) != totals["funded"]
        ):
            raise ValueError(f"HFEP funding types do not reconcile for {stage}")
    coverage = inventory_coverage(ROOT)
    if args.hfep_catalog:
        catalogue = json.loads(args.hfep_catalog.read_text())
        summary = hfep_inventory_coverage(catalogue, by_program["hfep"], STAGES)
        combined = hfep_combined_records(catalogue)
        HFEP_RECORDS.write_text(json.dumps(combined, ensure_ascii=False, indent=2) + "\n")
        summary["combined"] = combined["summary"]
        HFEP_COVERAGE.write_text(json.dumps(summary, indent=2) + "\n")
    coverage["hfep"] = json.loads(HFEP_COVERAGE.read_text())
    overview["hfep"].update(hfep_combined_flags(json.loads(HFEP_RECORDS.read_text())))
    for program, summary in coverage.items():
        overview[program]["coverage"] = summary
    for program, assessment in overview.items():
        populations = [assessment]
        if "valueAssessment" in assessment:
            populations.append(assessment["valueAssessment"])
        for population in populations:
            for stage, buckets in population["flags"].items():
                totals = (population.get("flagTotals") or population["totals"])[stage]
                if sum(bucket["count"] for bucket in buckets.values()) != totals["funded"]:
                    raise ValueError(f"Flag counts do not reconcile for {program} {stage}")
                if totals["amount"] is not None and sum(bucket["amount"] for bucket in buckets.values()) != totals["amount"]:
                    raise ValueError(f"Flag amounts do not reconcile for {program} {stage}")
    OUTPUT.write_text(json.dumps(overview, indent=2) + "\n")


if __name__ == "__main__":
    main()
