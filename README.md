# OmniSyntax project page

Static project page for the paper **OmniSyntax: Code as a Unified Multimodal Representation for Agents**.
Plain HTML, CSS, and JavaScript with no build step, ready for GitHub Pages with `.nojekyll` included.

## Preview locally

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

Opening `index.html` directly from disk also works.

## Page structure

The page mirrors the finalized 14-benchmark, 4-model paper across GPT-6-Astra, Claude Fable 5.2, Claude Opus 5.5, and Gemini 4 Argon in both encoder and decoder roles:

- **Overview & Key Results**: two core contributions (`OmniSyntax` and `OmniRead`) and four headline findings across all 16 encoder–decoder pairs.
- **Abstract & Method**: encoder–decoder formulation contrasting standard MLLM latent features with plain-text code, the three core properties of code (Inspectable, Unified, Universal), the animated 5-stage hourglass pipeline (`overview.webp`), the five modality instantiations table, and the animated multi-modality reconstruction figure (`modalities.webp`).
- **Benchmark (`OmniRead`)**: two equally weighted tracks totaling 14 benchmarks and 1,174 evaluation instances:
  - *Single Modality* (9 benchmarks, 850 items): `I` (`GQA`, `TextVQA`, `MMBench`), `T` (`WTQ`, `TabFact`, `HiTab`), `3D` (`ScanQA`), `A` (`MMAU`), and `V` (`MVBench`).
  - *Modality Fusion* (5 benchmarks, 324 items): `A+V+I` (`ICQ-Highlight`), `A+V` (`JointAVBench`), `I+T` (`MultiModalQA`), `I+3D` (`MSQA`), and `I+R` (`Ditto-Bench`).
- **Results**: interactive 3-panel 4×4 encoder–decoder heatmap (`omniread.webp`), per-benchmark grouped bar charts across all 14 tasks (`benchmarks.webp`), zero-shot cross-decoder transfer plot (`transfer.webp`), and tabbed full numerical tables for both Modality Fusion and Single Modality.
- **Ablations**: four controlled studies with GPT-6-Astra as decoder covering cumulative audio analyses, reading code versus viewing rendered replays, multi-view to 3D modality transfer on `MMSI-Bench`, and closed-loop robot control with simulator oracle geometry.
- **Qualitative Examples**: two-track 10-tab viewer (`img`, `tbl`, `scan`, `aud`, `vid` for Single Modality and `avi`, `av`, `it`, `i3d`, `ir` for Modality Fusion) showing side-by-side original inputs, source-free replays, all four decoders' answers, and expandable code excerpts.

## Layout

```
index.html                        the page
assets/css/style.css              styles
assets/js/site.js                 hero showcase, scroll reveal, count-up, tabs, example viewer, BibTeX copy
assets/js/figures.js              animated versions of the paper's figures
assets/js/zoom.js                 click/tap-to-zoom viewer for figures, figure panels, and example images
assets/js/scene3d.js              draggable WebGL view of 3D Blender replays (loaded on first use)
assets/favicon.svg                icon
assets/img/*.webp                 figures rendered from the paper PDFs (static fallbacks)
assets/figs/                      data and images for the animated figures (generated, see below)
assets/figclips/                  playable clips of the items shown in the benchmark figures
assets/examples/data/             qualitative examples, one JS data file per tab, loaded on demand
assets/examples/<comp>/           example media (webp, mp4, m4a)
assets/examples/i3d3d/            MSQA (I+3D) interactive 3D replay meshes (.glb)
assets/examples/scan3d/           ScanQA (3D) interactive 3D replay meshes (.glb)
scripts/render_figures.py         re-renders assets/img from the paper's figure PDFs
scripts/extract_figures.py        extracts the animated figures' data from the paper's figure PDFs
scripts/build_i3d3d.py            builds assets/examples/i3d3d and links GLB meshes into i3d.js
scripts/build_single_examples.py  exports curated Single-Modality examples (img, tbl, scan, aud, vid)
```

Inter is loaded from Google Fonts with system sans-serif and monospace fallbacks. Everything else is local.

## Interactive components and motion

- **Hero showcase**: cycles through five real examples showing the original input, its code typed line by line, and the source-free replay, driven by `#showcase-data` at the bottom of `index.html`.
- **Animated figures** (`assets/js/figures.js`):
  - the 5-stage hourglass method overview stepped through with a running caption;
  - the modality figure stepped from source observation to typed code excerpt to source-free replay;
  - the 3-panel 4×4 OmniRead score matrix (`S_single`, `S_fusion`, and overall `S`), whose cells count up and report exact pair scores on hover, focus, or tap.
  Each animated figure retains its static `.webp` fallback for no-JS readers, reduced-motion preferences, and the "Static figure" toggle.
- **Zoom viewer** (`assets/js/zoom.js`): figures and example images open at full resolution on click or tap, with keyboard focus management and Esc, backdrop click, or swipe-down dismissal.
- **Interactive 3D views** (`assets/js/scene3d.js`): `ScanQA` (`scan`) and `MSQA` (`i3d`) examples render each encoder's source-free Blender replay mesh (`.glb`) in an orbitable WebGL viewport while keeping the original ScanNet scan strictly as four fixed orthographic projection images with zero raw scan redistribution. Fixed replay projections remain in the data as automatic fallbacks when WebGL or `fetch` is unavailable.
- **Reduced motion**: all animations pause off-screen, respect `prefers-reduced-motion: reduce`, and expose explicit pause controls where continuous motion runs.

## Content sources and scripts

- All numbers, captions, and tables match the finalized paper, including the full Modality Fusion table (`Table 7`) and Single Modality table (`Table 6`) in the tabbed numerical results section.
- **Re-rendering static figures**:
  ```bash
  python3 scripts/render_figures.py --paper PATH/TO/PAPER_SOURCE
  ```
  Rasterizes `figures/*.pdf` via PyMuPDF to `.cache/figures/` (`--stage render`) and encodes crisp WebP assets into `assets/img/` via Pillow (`--stage encode`).
- **Extracting animated figure data**:
  ```bash
  python3 scripts/extract_figures.py --paper PATH/TO/PAPER_SOURCE --stage extract
  python3 scripts/extract_figures.py --stage build
  ```
  Rebuilds `assets/figs/figs.js` and panel WebP assets from the figure PDFs (using `.cache/figs_hd/` panels when present).
- **Building qualitative examples**:
  - `scripts/build_single_examples.py` exports curated single-modality examples from finished OmniRead runs into `assets/examples/data/{img,tbl,scan,aud,vid}.js` and `assets/examples/{img,tbl,scan,scan3d,aud,vid}/` with zero model calls, covering all nine single-modality benchmarks across all four encoders and four decoders.
  - `scripts/build_i3d3d.py` exports source-free Blender replay `.glb` meshes for `MSQA` into `assets/examples/i3d3d/` and links camera bounds into `assets/examples/data/i3d.js`.
