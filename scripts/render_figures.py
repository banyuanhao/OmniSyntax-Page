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

# figure stem -> (output width, width of the smaller srcset variant or None), in pixels.
# Full-width figures are shown at most 1160 CSS px wide, so 2400 px covers 2x displays; the
# 1200 px variant <stem>-1200w.webp is what phones and 1x screens download.
FIGURES = {
    "overview": (2400, None),  # lossless: the downscaled copy would be larger than this one
    "modalities": (2400, 1200),
    "omniread": (2400, None),  # lossless: 87 KB at 2400w
    "benchmarks": (2400, None),  # lossless: 91 KB at 2400w
    "transfer": (1200, None),
    "scores": (1300, None),  # legacy 3x3 fusion matrix
    "bench_icq": (2400, 1200),
    "bench_av50": (2400, 1200),
    "bench_mmqa": (2400, 1200),
    "bench_mmqa_2": (2400, 1200),
    "bench_msqa": (2400, 1200),
    "bench_ditto": (2400, 1200),
    "bench_mmsi": (2400, 1200),
}
WEBP_QUALITY = 88
LOSSLESS = {"overview", "omniread", "benchmarks", "transfer", "scores"}  # flat diagrams: lossless WebP keeps text crisp


def render(paper: Path, work: Path) -> None:
    import pymupdf  # PyMuPDF

    work.mkdir(parents=True, exist_ok=True)
    for stem, (width, _small) in FIGURES.items():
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

    def save(im, dst: Path, stem: str) -> None:
        # No EXIF/ICC/XMP is passed, so the files carry no metadata.
        if stem in LOSSLESS:
            im.save(dst, "WEBP", lossless=True, quality=100, method=6)
        else:
            im.save(dst, "WEBP", quality=WEBP_QUALITY, method=6)
        print(f"encode  {dst.name:22s} {im.size[0]}x{im.size[1]}  {dst.stat().st_size / 1024:.0f} KB")

    for stem, (_width, small) in FIGURES.items():
        with Image.open(work / f"{stem}.png") as src:
            im = src.convert("RGB")
        save(im, out / f"{stem}.webp", stem)
        if small:
            h = round(im.size[1] * small / im.size[0])
            save(im.resize((small, h), Image.LANCZOS), out / f"{stem}-{small}w.webp", stem)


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
