#!/usr/bin/env python3
"""Render the paper's PDF figures to web images for the project page.

Two stages, so they can run under different interpreters if needed:

  render  PyMuPDF rasterises each PDF to a lossless PNG in --work-dir.
  encode  Pillow converts those PNGs to WebP in --out.

Usage (both libraries in one interpreter):
  python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE

Usage (libraries in different interpreters):
  python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE --stage render
  python3 scripts/render_figures.py --stage encode

PATH/TO/PAPER_SOURCE is the LaTeX source directory that contains figures/*.pdf.
The PDF files are only read; nothing is written next to them.
"""
from __future__ import annotations

import argparse
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent

# figure stem -> output width in pixels (about 2x the largest CSS display width)
FIGURES = {
    "overview": 2000,
    "modalities": 2000,
    "scores": 1100,
    "bench_icq": 2000,
    "bench_av50": 2000,
    "bench_mmqa": 2000,
    "bench_mmqa_2": 2000,
    "bench_msqa": 2000,
    "bench_ditto": 2000,
    "bench_mmsi": 2000,
}
WEBP_QUALITY = 80
LOSSLESS = {"overview", "scores"}  # flat diagrams: lossless WebP keeps text crisp


def render(paper: Path, work: Path) -> None:
    import pymupdf  # PyMuPDF

    work.mkdir(parents=True, exist_ok=True)
    for stem, width in FIGURES.items():
        src = paper / "figures" / f"{stem}.pdf"
        with pymupdf.open(src) as doc:
            page = doc[0]
            zoom = width / page.rect.width
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
            pix.save(work / f"{stem}.png")
        print(f"render  {stem:12s} {pix.width}x{pix.height}")


def encode(work: Path, out: Path) -> None:
    from PIL import Image

    out.mkdir(parents=True, exist_ok=True)
    for stem in FIGURES:
        dst = out / f"{stem}.webp"
        with Image.open(work / f"{stem}.png") as im:
            if stem in LOSSLESS:
                im.convert("RGB").save(dst, "WEBP", lossless=True, quality=100, method=6)
            else:
                im.convert("RGB").save(dst, "WEBP", quality=WEBP_QUALITY, method=6)
            size = im.size
        print(f"encode  {stem:12s} {size[0]}x{size[1]}  {dst.stat().st_size / 1024:.0f} KB")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--paper", type=Path, help="paper LaTeX source directory (contains figures/*.pdf)")
    ap.add_argument("--stage", choices=["all", "render", "encode"], default="all")
    ap.add_argument("--work-dir", type=Path, default=REPO / ".cache" / "figures")
    ap.add_argument("--out", type=Path, default=REPO / "assets" / "img")
    args = ap.parse_args()

    if args.stage in ("all", "render"):
        if args.paper is None:
            ap.error("--paper is required for the render stage")
        render(args.paper, args.work_dir)
    if args.stage in ("all", "encode"):
        encode(args.work_dir, args.out)


if __name__ == "__main__":
    main()
