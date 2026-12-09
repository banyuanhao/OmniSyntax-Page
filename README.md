# OmniSyntax project page

Static project page for the paper **OmniSyntax: Code as a Unified Multimodal Representation for Agents**.
Plain HTML, CSS and JavaScript with no build step, ready for GitHub Pages (`.nojekyll` is included).

## Preview locally

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

Opening `index.html` directly from disk also works.

## Layout

```
index.html                 the page
assets/css/style.css       styles
assets/js/site.js          hero showcase, scroll reveal, count-up, compare sliders, tabs, example viewer, BibTeX copy
assets/favicon.svg         icon
assets/img/*.webp          figures rendered from the paper PDFs
assets/examples/           qualitative examples: examples.js (data) and per-task media (webp, mp4, m4a)
scripts/render_figures.py  re-renders assets/img from the paper's figure PDFs
```

Fonts come from Google Fonts (Space Grotesk for headings, Inter for text, JetBrains Mono for code) with system
fallbacks. Everything else is local.

## Motion

- The hero cycles through five real examples: the original input, its program typed out line by line, and the
  source-free replay. Data for the scenes is the JSON block at the end of `index.html` (`#showcase-data`).
- The "Original vs. replay" sliders sweep once when they scroll into view, then follow the pointer or arrow keys.
- The method pipeline is CSS-only; the four findings count up; sections fade in as they enter the viewport.
- All motion is skipped when the reader's system asks for reduced motion: the hero then shows a complete static
  scene and nothing is hidden. The hero has a pause button, stops when scrolled out of view or when the tab is
  hidden, and example videos pause when they leave the viewport.

## Placeholders to fill in later

- **Links**: the Paper, arXiv, PDF and Code buttons are disabled "coming soon" buttons (also marked with comments).
- **BibTeX**: a `@misc` entry without venue or arXiv id; update it when the paper is public.

## Content sources

- Text, numbers, tables and figures come from the main paper. The pairwise results table was copied cell by
  cell from the paper's LaTeX table.
- The qualitative examples (`assets/examples/`) were exported from the paper's supplementary example pages.
  Media files are the supplementary web encodings with container metadata stripped; video posters are frames
  taken from each clip.

## Re-rendering the figures

`scripts/render_figures.py` reads `figures/*.pdf` from the paper's LaTeX source directory (read only) and writes
`assets/img/*.webp`. It needs PyMuPDF for rendering and Pillow for WebP encoding:

```bash
python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE
```

If the two libraries live in different Python environments, run the stages separately:

```bash
python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE --stage render   # needs PyMuPDF
python3 scripts/render_figures.py --stage encode                                # needs Pillow
```

Intermediate PNGs go to `.cache/figures/`, which is git-ignored.
