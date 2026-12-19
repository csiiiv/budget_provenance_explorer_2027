#!/usr/bin/env python3
"""Fix shapefile main-file headers whose length field overflowed.

ESRI .shp stores file length at bytes 24–27 as a big-endian int32 count of
16-bit words. Writers that put the byte size there (or any file ≥ 2 GiB with
a buggy writer) end up with a negative/wrong length; pyshp then warns
PossiblyCorruptFileHeader and may refuse to read.

This rewrites that field from the on-disk size (size // 2). Safe no-op when
already correct.

Usage:
  python3 other-analysis/scripts/repair_shapefile_header.py path/to/file.shp
  python3 other-analysis/scripts/repair_shapefile_header.py --all-lgu
"""
from __future__ import annotations

import argparse
import struct
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[2]
LGU_ROOT = (
    BASE / 'DA_FMR_DATA' / 'lgu_fmr_proposal_shapes' / 'LGU FMR PROPOSALS_11062026'
)


def repair(shp: Path, dry_run: bool = False) -> bool:
    actual = shp.stat().st_size
    words = actual // 2
    if words > 0x7FFFFFFF:
        raise SystemExit(f'{shp}: {actual} bytes still exceeds signed int32 word cap')
    with shp.open('r+b' if not dry_run else 'rb') as f:
        hdr = bytearray(f.read(100))
        if len(hdr) < 100:
            raise SystemExit(f'{shp}: truncated header')
        code = struct.unpack('>i', hdr[0:4])[0]
        if code != 9994:
            raise SystemExit(f'{shp}: bad file code {code}')
        old = struct.unpack('>i', hdr[24:28])[0]
        if old == words:
            print(f'OK  {shp} (words={words})')
            return False
        print(f'FIX {shp}')
        print(f'    was words={old} ({old * 2 if old > 0 else "n/a"} bytes) '
              f'→ {words} ({actual} bytes)')
        if dry_run:
            return True
        struct.pack_into('>i', hdr, 24, words)
        f.seek(0)
        f.write(hdr)
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('paths', nargs='*', type=Path)
    ap.add_argument('--all-lgu', action='store_true',
                    help='Repair every fmr_profile_flipLine.shp under lgu_fmr_proposal_shapes')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()
    paths = list(args.paths)
    if args.all_lgu:
        paths.extend(sorted(LGU_ROOT.rglob('fmr_profile_flipLine.shp')))
    # de-dupe resolved paths (symlinks)
    seen, uniq = set(), []
    for p in paths:
        key = p.resolve()
        if key in seen:
            continue
        seen.add(key)
        uniq.append(p)
    if not uniq:
        ap.error('no shapefiles')
    n = sum(repair(p, dry_run=args.dry_run) for p in uniq)
    print(f'{n} repaired, {len(uniq) - n} already ok')


if __name__ == '__main__':
    main()
