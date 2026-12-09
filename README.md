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
assets/js/site.js          hero showcase, scroll reveal, count-up, tabs, example viewer, BibTeX copy
assets/js/figures.js       animated versions of the paper's figures
assets/js/zoom.js          click/tap-to-zoom viewer for figures, figure panels and example images
assets/js/scene3d.js       draggable WebGL views of the I3D scans and Blender replays (loaded on first use)
assets/favicon.svg         icon
assets/img/*.webp          figures rendered from the paper PDFs (static fallbacks)
assets/figs/               data and images for the animated figures (generated, see below)
assets/figclips/           playable clips of the same items as the benchmark figures
assets/examples/data/      qualitative examples, one data file per task, loaded when its tab first opens
assets/examples/<task>/    example media (webp, mp4, m4a)
assets/examples/i3d3d/     I3D 3D views: scan point samples (.bin) and replay meshes (.glb), see below
scripts/render_figures.py  re-renders assets/img from the paper's figure PDFs
scripts/extract_figures.py extracts the animated figures' data from the same PDFs
scripts/build_i3d3d.py     builds assets/examples/i3d3d and links it into the I3D example data
```

Fonts come from Google Fonts (Space Grotesk for headings, Inter for text, JetBrains Mono for code) with system
fallbacks. Everything else is local.

## Motion

- The hero cycles through five real examples: the original input, its program typed out line by line, and the
  source-free replay. Data for the scenes is the JSON block at the end of `index.html` (`#showcase-data`).
- The paper's large figures are rebuilt as animated components (`assets/js/figures.js`):
  - the method overview, panels (a) to (g) in HTML, stepped through in order with a running caption;
  - the modality figure, row by row: source, program typed out, then the replay;
  - the score heatmap, whose numbers count up and whose cells read out their value on hover, focus or tap;
  - the AVI, AV, IT, I3D, IR and MMSI-Bench example figures, each stepping through question, original input,
    program, replay and answers, one example after another, with chips to jump to any step or example.

  Each keeps its static image: shown without JavaScript, by default under reduced motion, and behind the
  "Static figure" button. The animations run only while on screen and pause on request; manual navigation
  pauses them.
- The four findings count up; sections fade in as they enter the viewport.
- Figures, animated-figure panels and example images open at full resolution in a zoom viewer
  (`assets/js/zoom.js`) on click or tap: "Zoom in" for a closer look, and Esc, the close button, a click on the
  backdrop or a downward swipe to close; keyboard focus stays in the viewer and returns to the image afterwards.
  The links still lead to the image file without JavaScript or with a modified click. Static figures and
  animated-figure panels also come as a smaller variant (`-800w`, or `-1200w` for the static figures) listed in
  `srcset`; example images are always the full-resolution file.
- Examples: one viewer per task with ten items (`assets/examples/data/<comp>.js`). The items of the paper's
  benchmark figures come first (converted from `assets/figs/figs.js`), then code-right / original-wrong items, a
  mixed case and failures. Media are shown large, at most at their own size; a "Program by" switch picks the
  reconstructor whose replay and program excerpt are shown, and robot items switch between episode recordings.
- I3D examples show the 3D scan and the Blender replay as two draggable WebGL views (`assets/js/scene3d.js`)
  instead of four fixed projections: the original scan as a point cloud (a random half of its points, at most
  150,000) and the mesh that the selected reconstructor's replayed scene program builds. Both views share one
  orbit camera, which starts at the fixed isometric view and is kept when "Program by" changes; drag to orbit,
  pinch or scroll to zoom (the wheel zooms once the view has been clicked, so page scrolling is never captured),
  arrow keys and +/- from the keyboard, and Reset. Nothing moves on its own. Files load when the view comes near
  the viewport, and the WebGL contexts are released when another example is shown. The fixed projection images
  stay in the data (`v3d: true`) and come back when WebGL, the script or a file is unavailable (also when the
  page is opened from disk, where `fetch` cannot read local files).
- All motion is skipped when the reader's system asks for reduced motion: the hero then shows a complete static
  scene and nothing is hidden. The hero has a pause button, stops when scrolled out of view or when the tab is
  hidden, and example videos pause when they leave the viewport.

## Placeholders to fill in later

- **Links**: the Paper, arXiv, PDF and Code buttons are disabled "coming soon" buttons (also marked with comments).
- **BibTeX**: a `@misc` entry without venue or arXiv id; update it when the paper is public.

## Content sources

- Text, numbers, tables and figures come from the main paper. The pairwise results table was copied cell by
  cell from the paper's LaTeX table.
- The qualitative examples (`assets/examples/`) were exported from the paper's supplementary example pages and
  from the benchmark results behind them: items where code is right and the original is wrong come first, then
  other cases, then failures. Only the paper's three models appear. Media files are web encodings with
  container metadata stripped; video posters are frames taken from each clip.
- The I3D 3D views (`assets/examples/i3d3d/`) come from the same benchmark runs. Each item was matched to its
  MSQA question by the exact situation and question text. `scan-<id>-xyz.bin` and `scan-<id>-rgb.bin` hold a
  random sample (fixed seed) of the XYZRGB scan the reconstructors received, in its world frame (Z up, metres):
  at most half of its points and at most 150,000; positions as little-endian uint16 scaled into the sample's
  bounding box, colors as uint8. Each item's `scan3d` field records the counts, the sampled fraction, the
  bounds and the default camera (taken from the fixed isometric projection). `rep-<id>-<model>.glb` are the GLB
  files Blender exported when each reconstructor's final scene program was replayed without the source, copied
  unchanged; the GPT-6-Astra files come from a fresh source-free replay of its saved programs with the same
  decoder (its scene inspection matches the recorded replay). `scripts/build_i3d3d.py` rebuilds all of it. The scans
  are derived from ScanNet through MSQA, so their terms of use apply to these files.
- The animated figures show the same items, text, numbers and images as the paper's figures: everything in
  `assets/figs/` is read from the figure PDFs by `scripts/extract_figures.py`. The clips in `assets/figclips/`
  are web encodings of the same items.

## Re-rendering the figures

`scripts/render_figures.py` reads `figures/*.pdf` from the paper's LaTeX source directory (read only) and writes
`assets/img/*.webp` at 2400 px wide (twice the widest display width; the score heatmap at 1300 px), plus a
1200 px variant `<name>-1200w.webp` for `srcset`. It needs PyMuPDF for rendering and Pillow for WebP encoding:

```bash
python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE
```

If the two libraries live in different Python environments, run the stages separately:

```bash
python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE --stage render   # needs PyMuPDF
python3 scripts/render_figures.py --stage encode                                # needs Pillow
```

Intermediate PNGs go to `.cache/figures/`, which is git-ignored.

The animated figures' data is extracted from the same PDFs: text spans with their positions and the embedded
images, parsed by one small layout parser per figure. Again two stages:

```bash
python3 scripts/extract_figures.py --paper PATH/TO/PAPER_SOURCE --stage extract   # needs PyMuPDF
python3 scripts/extract_figures.py --stage build                                  # needs Pillow
```

The build replaces `assets/figs/` (WebP images and `figs.js`); the dumps go to `.cache/figdata/`.

The images embedded in the figure PDFs are small. For sharper panels, put full-resolution exports of the same
panels, with the same framing, in `.cache/figs_hd/<figure>/<name>.webp` (or pass `--hd-dir`): the build uses
them instead of the PDF pixels and adds an 800 px variant for on-page display. Panels without such a file keep
the PDF pixels.
