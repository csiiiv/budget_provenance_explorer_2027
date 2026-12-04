# Lump-sum cross-check

The cross-check compares the DPWH 2027 priority lump-sum request PDF against the provenance tracker, and parses the PDF's annex line items into structured JSON. Both datasets are inputs for the lump-sum viewer page.

- Local source PDF `update_oo2_dpwh/lump_sum/Priority 2027 DPWH Lump Sum Items_with Annexes.pdf` (pp. 1–8 main items, pp. 9–31 annexes)
- [Lump-sum cross-check JSON](../lump_sum/lump_sum_crosscheck.json) — 11 main items matched to House chains
- [Annex line items JSON](../lump_sum/lump_sum_annexes.json) — Annexes A, B, and C parsed row by row
- [Viewer entry point](../../web/dpwh-lump-sum.html) — `/dpwh-lump-sum.html`

## What the PDF is

The PDF lists DPWH's FY2027 priority requests that **itemize lump-sum appropriations already in the budget**. Every requested item already exists as a recorded House line item — the document asks for earlier restoration or reallocation of existing appropriations, not new money. The main section tables eleven requests (A.1–F.1) with amounts, breakdowns, and justifications.

## Cross-check structure

Each of the 11 items in [lump_sum_crosscheck.json](../lump_sum/lump_sum_crosscheck.json) carries:

| Field | Meaning |
| --- | --- |
| `id`, `section`, `title` | Item identifier (A.1–F.1), PDF section, and full title. |
| `pdf_pages`, `justification` | Main-text pages where the item is tabled and its written justification. |
| `pdf_request_php`, `breakdown` | Requested amount and, where printed, its Primary/Secondary split. |
| `house_chains`, `house_amount_php` | Count of matched House chains and their summed amounts. |
| `nep_amount_php` | NEP Vol. II-B counterpart amounts for the same chains. |
| `house_minus_pdf_php`, `nep_minus_house_php` | Deltas of the House amount against the PDF ask and the NEP. |
| `senate_status`, `cut_count` | Senate Annex A-4 outcome summary and zero-cut chain count. |
| `chains_with_doc_records`, `chains_with_ge_1_key_doc` | HGAB document coverage counts (records present; at least one of the five key documents). |
| `chains[]` | Per-chain detail: `chain_id`, `nep_source_id`, `hgab_id`, House title and amount, NEP amount, Senate action, region, office, match status, document bucket, and flags. Source fields include `nep_pdf_page`, `house_pdf_page`, `senate_pdf_page`, and `hgab_reviewer_page` where available. |

Matching runs fixed title patterns per item against the ~16,000 House project chains in the provenance tracker (`web/public/data/dpwh.json`), then reads NEP, Senate A-4, and HGAB finding records for each matched chain. `totals` aggregates the eleven items: PDF asks ₱6.063B against House ₱5.943B and NEP ₱8.043B.

### Reading the deltas

- **Item C (Ligtas Pinoy Centers)** — PDF asks ₱2.88B, but the House bill carries ₱3.06B: 17 regional lines at ₱180M each, including an NCR line with no NDRRMC-validated list behind it.
- **Item D.1 (Off-Carriageway Road Safety)** — PDF asks ₱703M (Primary ₱500M + Secondary ₱203M), but the House cut the Primary component to ₱200M, leaving ₱403M.
- **Items A.1–A.3, B.1–B.3, E.1–E.2, F.1** — House amounts match the PDF asks exactly.

## Annex line items

[lump_sum_annexes.json](../lump_sum/lump_sum_annexes.json) parses the three annexes with pdfplumber word geometry (column x-cutoffs, anchor-based row grouping, wrapped-line folding). The viewer shows the source PDF page for each row.

| Annex | Pages | Rows | Ties to |
| --- | --- | --- | --- |
| A — Ligtas Pinoy Centers | 9 | 32 projects, 16 regions × 2, each ₱90M | Item C (₱2.88B) |
| B — Intersections & school zones | 10–14 | 57 sites, no individual costs | Item D.1 (uncosted priority list) |
| C — EV charging stations | 15–31 | 200 stations, 18 regional sections | Item F.1 (₱203M) |

Annex A rows carry region, LGU, province, amount, and coordinates; Annex B rows carry regional office, implementing office, site name, and road; Annex C rows carry section (Central Office or regional office), office, location, charger type, units, and amount.

### How the annexes tally

- **Annex A tallies exactly with Item C**: 32 projects × ₱90M = ₱2,880,000,000. NCR ("No NDRRMC-indicative list") and BARMM ("No funds in 2027 NEP") have no lines, so the annex covers 16 regions. The ₱3.06B discrepancy is against the House bill, not the annex.
- **Annex B cannot tally with Item D.1** by design: it is an uncosted priority list, so there is nothing to sum against the ₱703M ask.
- **Annex C tallies with Item F.1 on pesos only**: all 200 row amounts, every printed regional subtotal, and the printed grand total reconcile to ₱203,000,000. The **units column does not reconcile anywhere** — rows sum to 402 units, printed regional subtotals sum to 407, and the printed grand total says 331. Unit pricing is also mixed (most 60 kW DC rows show 2 units for ₱1.5M; two Central Office rows show 2 units for ₱3M). Treat the units column as unreliable; the peso column is authoritative.

## Regenerate

Run from the repository root. The first builds the cross-check; the second re-parses the annexes.

```bash
python3 update_oo2_dpwh/lump_sum/scripts/build_lump_sum_crosscheck.py
python3 update_oo2_dpwh/lump_sum/scripts/build_lump_sum_annexes.py
```

Both scripts hash the source PDF into their output, so a changed PDF is detectable. The cross-check reads the tracker bundle in `web/public/data/`; the annex parser needs only the PDF (and `pdfplumber`). [Cross-check generator](../lump_sum/scripts/build_lump_sum_crosscheck.py) · [Annex parser](../lump_sum/scripts/build_lump_sum_annexes.py)

## Viewer

`/dpwh-lump-sum.html` renders KPI totals, one card per main item (PDF ask vs NEP vs House vs Senate A-4, matched House chains with document badges and flags, justifications), and searchable annex tabs. Expand **Matched House chains** and select a chain ID to open its project drawer on the same page. The listed PDF page references open BetterGov previews, and **HGAB review** opens the corresponding reviewer record. The request PDF and its own annexes can be previewed in local development when the source PDF is present. The static build displays their page numbers.
