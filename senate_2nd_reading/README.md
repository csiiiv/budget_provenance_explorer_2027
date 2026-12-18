# Senate 2nd reading materials

PDF annexes for House Bill No. 10858 (third-reading annex pack used as the
Senate second-reading project list), plus local scripts that reproduce
analyses against the extracted Annex A-5 / BetterGov comparison data.

## BIP Multi-Purpose Buildings samples

See [docs/mpb_second_reading_provenance.md](docs/mpb_second_reading_provenance.md).

```sh
# Full Senate 2R-only set (A-5 funded, no House amount)
node senate_2nd_reading/scripts/collate_senate_2r_only.mjs

# SCR lens (same insertion rule on Annex A-4) + raised comparison
python3 senate_2nd_reading/scripts/collate_scr_insertions.py

# MPB samples + BetterGov corroboration
node senate_2nd_reading/scripts/mpb_second_reading_samples.mjs
python3 senate_2nd_reading/scripts/corroborate_insertions.py
python3 senate_2nd_reading/scripts/crosscheck_mpb_bettergov.py
```

Outputs land in `outputs/`. Insertion corroboration vs the public
[BetterGov DPWH second-reading report](https://budget.bettergov.ph/senate/2027/report/second-reading/dpwh)
is documented in `docs/mpb_second_reading_provenance.md`.
