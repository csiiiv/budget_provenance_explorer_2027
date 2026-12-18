#!/usr/bin/env python3
"""Raw OCR pass over the BICAM FMR FY2027 annex PDF (scanned, 133 pp).

Renders each page at 150 dpi and runs PaddleOCR (PP-OCRv6, GPU), saving one
JSON per page under BICAM/FMR/data/ocr_pages/ with:
  page, width, height, texts[], boxes[] (x0, y0, x1, y1)

This is the raw-evidence layer only — parsing into annex rows happens in
extract_bicam_fmr.py; the companion Budget Database xlsx (validated against
printed regional/national controls) cross-checks the transcription.

Idempotent: pages with an existing JSON are skipped, so the pass can be
restarted after interruption.

Run: python3 BICAM/FMR/scripts/ocr_bicam_fmr.py [--pages 1-133] [--dpi 150]
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[3]
PDF = ROOT / 'BICAM' / 'FMR' / 'data' / 'FMR FY 2027.pdf'
OUT_DIR = ROOT / 'BICAM' / 'FMR' / 'data' / 'ocr_pages'


def page_range(spec: str, total: int):
    pages = set()
    for part in spec.split(','):
        if '-' in part:
            lo, hi = part.split('-')
            pages.update(range(int(lo), int(hi) + 1))
        else:
            pages.add(int(part))
    return sorted(p for p in pages if 1 <= p <= total)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--pages', default=f'1-{PDF and 999}')
    ap.add_argument('--dpi', type=int, default=150)
    args = ap.parse_args()

    doc = pymupdf.open(PDF)
    total = doc.page_count
    pages = page_range(args.pages, total)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    from paddleocr import PaddleOCR
    ocr = PaddleOCR(use_doc_orientation_classify=False, use_doc_unwarping=False,
                    use_textline_orientation=False, lang='en')

    t0 = time.time()
    done = 0
    for p in pages:
        out_path = OUT_DIR / f'page_{p:03d}.json'
        if out_path.exists():
            continue
        page = doc[p - 1]
        pix = page.get_pixmap(dpi=args.dpi)
        img_path = OUT_DIR / f'page_{p:03d}.png'
        pix.save(img_path)
        result = ocr.predict(str(img_path))
        rec = result[0] if result else None
        texts = [str(t) for t in (rec['rec_texts'] if rec else [])]
        boxes = [[int(v) for v in box] for box in (rec['rec_boxes'] if rec else [])]
        payload = {
            'page': p,
            'width': pix.width,
            'height': pix.height,
            'dpi': args.dpi,
            'texts': texts,
            'boxes': boxes,
        }
        tmp = out_path.with_suffix('.tmp')
        tmp.write_text(json.dumps(payload, ensure_ascii=False))
        tmp.replace(out_path)
        img_path.unlink(missing_ok=True)
        done += 1
        if done % 10 == 0 or p == pages[-1]:
            rate = (time.time() - t0) / max(done, 1)
            print(f'[{time.strftime("%H:%M:%S")}] page {p}/{pages[-1]} done '
                  f'({rate:.1f}s/page, ~{(len(pages) - done) * rate / 60:.0f} min left)',
                  flush=True)
    print(f'OCR pass complete: {done} pages processed, '
          f'{sum(1 for p in pages if (OUT_DIR / f"page_{p:03d}.json").exists())}/{len(pages)} present',
          flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
