#!/usr/bin/env python3
"""Match FY2027 Senate-surviving DPWH projects to canonical PSGC locations.

Combines the DPWH/master-list PSGC title matcher (`psgc_tools.locations.Matcher`)
with FMR's blocking-flag discipline so ambiguous or conflicting locality matches
are flagged rather than silently merged.
"""
from __future__ import annotations

import json
import time
from pathlib import Path

from psgc_tools.locations import Matcher

ROOT = Path(__file__).resolve().parents[1]
PSGC_CATALOG = ROOT / "PSGC2LEG/data/psgc_locations.jsonl"
DPWH_JSON = ROOT / "web/public/data/dpwh.json"
OUT_JSON = ROOT / "web/public/data/dpwh-psgc-locations.json"

BLOCKING_FLAGS = {
    "title_or_heading_province_conflict",
    "ambiguous_barangay_name",
    "ambiguous_city_municipality_name",
    "barangay_scope_spans_multiple_municipalities",
}


def main() -> None:
    t0 = time.time()
    rows = [json.loads(line) for line in PSGC_CATALOG.open(encoding="utf-8")]
    matcher = Matcher(rows)
    print(f"Loaded PSGC catalog ({len(rows):,} rows) in {time.time() - t0:.2f}s")

    bundle = json.loads(DPWH_JSON.read_text(encoding="utf-8"))
    t1 = time.time()

    by_id: dict[str, list] = {}
    brgy_hits = 0
    muni_hits = 0
    blocked = 0
    total = 0

    for c in bundle.get("chains", []):
        h = c.get("house")
        if not h or h.get("allocation_kind") == "control":
            continue
        s = c.get("senate")
        sen_php = (h.get("amount_php") or 0) if s is None else (s.get("sv_php") or 0)
        if sen_php <= 0:
            continue
        total += 1
        title = (s.get("senate_title") if s and s.get("senate_title") else h.get("title")) or ""
        region_str = h.get("region") or (s.get("region") if s else "") or ""
        rh = matcher.region_code(region_str)
        res = matcher.match(title, region_hint=rh)
        flags = set(res.get("review_flags") or [])
        if flags & BLOCKING_FLAGS:
            blocked += 1
            continue
        locs = res.get("locations") or []
        if not locs:
            continue
        anc = locs[0].get("ancestry") or {}
        b = anc.get("barangay") or {}
        cm = anc.get("municipality") or anc.get("city") or anc.get("sub_municipality") or {}
        p = anc.get("province") or {}
        bc, bn = b.get("code") or "", b.get("name") or ""
        mc, mn = cm.get("code") or "", cm.get("name") or ""
        pn = p.get("name") or ""
        if bc:
            brgy_hits += 1
        if mc:
            muni_hits += 1
        if bc or mc:
            by_id[c["id"]] = [bc, bn, mc, mn, pn]

    payload = {
        "method": "psgc_tools.locations.Matcher",
        "total_senate_surviving": total,
        "barangay_matched": brgy_hits,
        "municipality_matched": muni_hits,
        "blocked_ambiguous": blocked,
        "locations": by_id,
    }
    OUT_JSON.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(
        f"Matched {total:,} Senate-surviving DPWH projects in {time.time() - t1:.2f}s "
        f"| barangay: {brgy_hits:,} ({100*brgy_hits/total:.1f}%) "
        f"| muni/city: {muni_hits:,} ({100*muni_hits/total:.1f}%) "
        f"| blocked: {blocked:,}"
    )
    print(f"Wrote {OUT_JSON} ({OUT_JSON.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
