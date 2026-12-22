#!/usr/bin/env python3
"""Turn the paper's figure PDFs into data for the page's animated figures.

The animated components show exactly what the static figures show: the same items, text, numbers and images.
Everything is read from the figure PDFs themselves (text spans with their positions, and the embedded raster
images), so nothing is retyped.

Two stages, so they can run under different interpreters if needed:

  extract  PyMuPDF dumps every text span (with bounding box and font) and every embedded image of each PDF
           into --work-dir (content.json + PNG files).
  build    Pure Python + Pillow: parses those dumps with one small layout parser per figure, writes the images as
           WebP to assets/figs/<figure>/ and the structured data to assets/figs/figs.js.

Sharper panels: the images embedded in the PDFs are small. When --hd-dir holds <figure>/<stem>.webp, a
full-resolution export of the same panel with the same framing (made from the original media and checked against
the PDF pixels), the build uses that file instead, and for files wider than 900 px also writes an 800 px variant
<stem>-800w.webp (the "s" field) for on-page display; the full file is what the zoom viewer opens. Panels without
such a file keep the PDF pixels.

Usage:
  python3 scripts/extract_figures.py --paper PATH/TO/PAPER_SOURCE --stage extract   # needs PyMuPDF
  python3 scripts/extract_figures.py --stage build                                  # needs Pillow

PATH/TO/PAPER_SOURCE is the LaTeX source directory that contains figures/*.pdf (only read).
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
FIGS = ["modalities", "omniread", "scores", "bench_icq", "bench_av50", "bench_mmqa", "bench_mmqa_2", "bench_msqa",
        "bench_ditto", "bench_mmsi"]
WEBP_QUALITY = 90  # PDF pixels are small; keep them close to lossless
HD_QUALITY = 88
SMALL_W = 800  # width of the on-page variant of a full-resolution panel
HD_DIR: Path | None = None  # set by main(); <prefix>/<stem>.webp full-resolution panels
INK, BLUE, RED, GREEN, GREY = "#1f2328", "#1559b0", "red", "#1a7f37", "grey"


# ---------------------------------------------------------------------------------------------- stage 1: extract
def extract(paper: Path, work: Path) -> None:
    import pymupdf

    for name in FIGS:
        od = work / name
        if od.exists():
            shutil.rmtree(od)
        od.mkdir(parents=True)
        with pymupdf.open(paper / "figures" / f"{name}.pdf") as doc:
            page = doc[0]
            spans = []
            for block in page.get_text("dict")["blocks"]:
                for line in block.get("lines", []):
                    for s in line["spans"]:
                        if s["text"].strip():
                            x0, y0, x1, y1 = s["bbox"]
                            spans.append(dict(t=s["text"], x=x0, y=y0, x1=x1, y1=y1, sz=s["size"],
                                              c="#%06x" % s["color"], f=s["font"], rot=line["dir"] != (1.0, 0.0)))
            imgs = []
            for i, info in enumerate(page.get_image_info(xrefs=True)):
                pix = pymupdf.Pixmap(doc, info["xref"])
                if pix.n - pix.alpha >= 4:
                    pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                if pix.alpha:
                    pix = pymupdf.Pixmap(pix, 0)
                fn = f"img_{i:03d}.png"
                pix.save(od / fn)
                imgs.append(dict(file=fn, w=pix.width, h=pix.height, bbox=list(info["bbox"])))
        (od / "content.json").write_text(json.dumps(dict(spans=spans, imgs=imgs)))
        print(f"extract {name:13s} spans {len(spans):4d}  images {len(imgs):3d}")


# ---------------------------------------------------------------------------------------------- span helpers
def inside(s, x0, x1, y0, y1):
    cx, cy = (s["x"] + s["x1"]) / 2, (s["y"] + s["y1"]) / 2
    return x0 <= cx < x1 and y0 <= cy < y1


def lines_of(spans, tol=1.6):
    """Group spans into visual lines (by vertical centre), each sorted left to right."""
    out = []
    for s in sorted(spans, key=lambda s: ((s["y"] + s["y1"]) / 2, s["x"])):
        cy = (s["y"] + s["y1"]) / 2
        if out and abs(out[-1]["cy"] - cy) <= tol:
            out[-1]["spans"].append(s)
        else:
            out.append(dict(cy=cy, spans=[s]))
    for ln in out:
        ln["spans"].sort(key=lambda s: s["x"])
    return out


def is_mono(s):
    return "Mono" in s["f"]


def is_bold(s):
    return "Bold" in s["f"]


def prose(spans):
    """Join proportional-font spans of one line."""
    text, prev = "", None
    for s in spans:
        t = s["t"]
        if prev is not None and s["x"] - prev["x1"] > 0.6 and not text.endswith(" ") and not t.startswith(" "):
            text += " "
        text += t
        prev = s
    return text


def mono_lines(spans, cw=None):
    """Rebuild monospaced code lines with their indentation from span positions."""
    spans = [s for s in spans if is_mono(s)]
    if not spans:
        return []
    if cw is None:
        ws = sorted((s["x1"] - s["x"]) / len(s["t"]) for s in spans if len(s["t"]) >= 3)
        cw = ws[len(ws) // 2]
    x0 = min(s["x"] for s in spans)
    out = []
    for ln in lines_of(spans):
        row = ""
        for s in ln["spans"]:
            col = int(round((s["x"] - x0) / cw))
            if col > len(row):
                row += " " * (col - len(row))
            row += s["t"]
        out.append(row.rstrip())
    return out


def paragraphs(spans):
    """Lines that start with a bold 'Lead:' open a paragraph; other lines continue the previous one."""
    paras = []
    for ln in lines_of([s for s in spans if not is_mono(s)]):
        sp = ln["spans"]
        if is_bold(sp[0]) and sp[0]["t"].rstrip().endswith(":"):
            paras.append(dict(k=sp[0]["t"].strip().rstrip(":"), v=prose(sp[1:]).strip()))
        elif paras:
            paras[-1]["v"] = (paras[-1]["v"] + " " + prose(sp).strip()).strip()
        else:
            paras.append(dict(k="", v=prose(sp).strip()))
    return paras


def colour_class(c):
    c = c.lower()
    if c in ("#1559b0",):
        return "code"
    if c in ("#b4443c", "#b5473f", "#b42318"):
        return "bad"
    if c in ("#57606a", "#6e7781"):
        return "muted"
    return ""


def answer_rows(spans, label_x, value_x, stop_labels=()):
    """Rows of an answer table: label at label_x, answer at value_x, optional check mark at the right."""
    rows = []
    for ln in lines_of(spans):
        sp = [s for s in ln["spans"] if s["t"].strip()]
        if not sp:
            continue
        marks = [s for s in sp if s["t"].strip() in ("✓", "✗")]
        lab = [s for s in sp if s["x"] < value_x - 2 and s not in marks]
        val = [s for s in sp if s["x"] >= value_x - 2 and s not in marks]
        if not lab and not val:
            if marks and rows and rows[-1]["ok"] is None:
                rows[-1]["ok"] = marks[0]["t"].strip() == "✓"
            continue
        label = prose(lab).strip()
        if label in stop_labels:
            continue
        rows.append(dict(label=label, a=prose(val).strip(), cls=colour_class(val[0]["c"]) if val else "",
                         ok=(marks[0]["t"].strip() == "✓") if marks else None))
    # A mark printed on its own line belongs to the nearest row without one.
    return rows


# ---------------------------------------------------------------------------------------------- image helpers
class Images:
    def __init__(self, work: Path, out: Path, name: str, prefix: str):
        self.work, self.name, self.prefix = work / name, name, prefix
        self.out = out / prefix
        self.out.mkdir(parents=True, exist_ok=True)
        self.content = json.loads((self.work / "content.json").read_text())
        self.spans = self.content["spans"]
        self.imgs = self.content["imgs"]
        self.written = []

    def save(self, img, stem):
        from PIL import Image

        dst = self.out / f"{stem}.webp"
        src = f"assets/figs/{self.prefix}/{stem}.webp"
        hd = HD_DIR / self.prefix / f"{stem}.webp" if HD_DIR else None
        if hd and hd.is_file():
            with Image.open(hd) as im:
                full = im.convert("RGB")
            # Re-encoded here so the page copy carries no metadata whatever the staged file holds.
            full.save(dst, "WEBP", quality=HD_QUALITY, method=6)
            self.written.append(dst)
            cell = dict(src=src, w=full.size[0], h=full.size[1])
            if full.size[0] > 900:
                small = full.resize((SMALL_W, round(full.size[1] * SMALL_W / full.size[0])), Image.LANCZOS)
                small.save(self.out / f"{stem}-{SMALL_W}w.webp", "WEBP", quality=HD_QUALITY, method=6)
                cell["s"] = f"assets/figs/{self.prefix}/{stem}-{SMALL_W}w.webp"
            return cell
        with Image.open(self.work / img["file"]) as im:
            im.convert("RGB").save(dst, "WEBP", quality=WEBP_QUALITY, method=6)
        self.written.append(dst)
        return dict(src=src, w=img["w"], h=img["h"])

    def caption(self, img):
        x0, y0, x1, y1 = img["bbox"]
        caps = [s for s in self.spans if s["c"] == "#ffffff" and inside(s, x0, x1, y0, y1)]
        return prose(sorted(caps, key=lambda s: s["x"])).strip()

    def in_box(self, x0, x1, y0, y1):
        return [i for i in self.imgs if inside(dict(x=i["bbox"][0], x1=i["bbox"][2], y=i["bbox"][1], y1=i["bbox"][3]),
                                                x0, x1, y0, y1)]

    def text_in(self, x0, x1, y0, y1, white=False):
        return [s for s in self.spans if inside(s, x0, x1, y0, y1) and (white or s["c"] != "#ffffff") and not s["rot"]]


def rows_of_images(imgs, tol=3):
    rows = []
    for im in sorted(imgs, key=lambda i: (i["bbox"][1], i["bbox"][0])):
        if rows and abs(rows[-1][0]["bbox"][1] - im["bbox"][1]) <= tol:
            rows[-1].append(im)
        else:
            rows.append([im])
    for r in rows:
        r.sort(key=lambda i: i["bbox"][0])
    return rows


def header_bits(spans):
    """Program header: language on the left, 'program: N KB' on the right."""
    lang = [s for s in spans if not is_mono(s) and not s["t"].startswith("program:")]
    size = [s for s in spans if s["t"].startswith("program:")]
    return prose(lang).strip(), (size[0]["t"].strip() if size else "")


# ---------------------------------------------------------------------------------------------- per-figure parsers
def parse_omniread(work: Path):
    """Parse Figure 3 (omniread.pdf): three 4x4 encoder-decoder panels with marginal means and fusion Orig."""
    sp = json.loads((work / "omniread" / "content.json").read_text())["spans"]
    nums = [s for s in sp if re.fullmatch(r"\d+\.\d|N/A", s["t"].strip())]
    panels = []
    specs = [
        ("single", "(a) Single Modality", "S_single", 40, 182, False),
        ("fusion", "(b) Modality Fusion", "S_fusion", 183, 351, True),
        ("overall", "(c) Overall Score", "OmniRead S", 352, 500, False),
    ]
    models = ["GPT-6-Astra", "Claude Fable 5.2", "Claude Opus 5.5", "Gemini 4 Argon"]
    short = ["Astra", "Fable", "Opus", "Argon"]
    for key, title, sym, x0, x1, has_orig in specs:
        ps = [s for s in nums if x0 <= (s["x"] + s["x1"]) / 2 < x1]
        lns = lines_of(ps, tol=3.0)
        assert len(lns) == 5, (key, len(lns))
        rows = [[None if s["t"].strip() == "N/A" else float(s["t"].strip()) for s in ln["spans"]] for ln in lns]
        if has_orig:
            assert all(len(rows[r]) == 6 for r in range(4)) and len(rows[4]) == 5, rows
            orig = [rows[r][0] for r in range(4)]
            cells = [rows[r][1:5] for r in range(4)]
            row_means = [rows[r][5] for r in range(4)]
        else:
            assert all(len(r) == 5 for r in rows), rows
            orig = None
            cells = [rows[r][:4] for r in range(4)]
            row_means = [rows[r][4] for r in range(4)]
        col_means = rows[4][:4]
        grand_mean = rows[4][4]
        panels.append(dict(key=key, title=title, sym=sym, orig=orig, cells=cells,
                           row_means=row_means, col_means=col_means, grand_mean=grand_mean))
    return dict(models=models, short=short, panels=panels)


def parse_scores(work: Path):
    sp = json.loads((work / "scores" / "content.json").read_text())["spans"]
    nums = [s for s in sp if re.fullmatch(r"\d+\.\d|N/A", s["t"].strip())]
    rows = []
    for ln in lines_of(nums, tol=3):
        rows.append([s["t"].strip() for s in ln["spans"]])
    solvers = ["Claude Opus 5.5", "GPT-6-Astra", "Gemini 4 Argon"]
    cols = ["Claude Opus 5.5", "GPT-6-Astra", "Gemini 4 Argon", "Original media"]
    assert len(rows) == 3 and all(len(r) == 4 for r in rows), rows
    return dict(title="OmniRead score S", solvers=solvers, cols=cols, short=["Opus", "Astra", "Argon", "Orig."],
                cells=[[None if v == "N/A" else float(v) for v in r] for r in rows])


def parse_modalities(work: Path, out: Path):
    I = Images(work, out, "modalities", "modalities")
    heads = sorted((s for s in I.spans if s["t"].startswith("program:")), key=lambda s: s["y"])
    keys = [("audio", "Audio", "JointAVBench"), ("video", "Video", "JointAVBench"), ("image", "Image", "MultiModalQA"),
            ("scan", "3D scan", "MSQA"), ("multi", "Multi-view", "MMSI-Bench"), ("robot", "Robot scene", "Ditto-Bench")]
    assert len(heads) == len(keys)
    bounds = [h["y"] - 6 for h in heads] + [1e9]
    rows = []
    for k, (key, name, data) in enumerate(keys):
        y0, y1 = bounds[k], bounds[k + 1]
        hdr = [s for s in I.spans if abs(s["y"] - heads[k]["y"]) < 2 and 160 < s["x"] < 352]
        lang, size = header_bits(hdr)
        code = mono_lines([s for s in I.text_in(160, 352, y0, y1) if s["y"] > heads[k]["y"] + 3])
        media = {}
        for side, (x0, x1) in (("orig", (0, 200)), ("rep", (300, 500))):
            ims = sorted(I.in_box(x0, x1, y0, y1), key=lambda i: (i["bbox"][1], i["bbox"][0]))
            media[side] = []
            for j, im in enumerate(ims):
                cell = I.save(im, f"{key}-{side}-{j}")
                cell["cap"] = I.caption(im)
                media[side].append(cell)
        rows.append(dict(key=key, name=name, data=data, lang=lang, size=size, code=code,
                         kind="spec" if key == "audio" else "frames" if key == "video" else "views",
                         orig=media["orig"], rep=media["rep"]))
    return rows


def split_items(I, cuts):
    return list(zip(cuts[:-1], cuts[1:]))


def media_rows(I, prefix, y0, y1, x0=0, x1=1e9, label_of=None):
    rows = []
    for r, imgs in enumerate(rows_of_images(I.in_box(x0, x1, y0, y1))):
        cells = []
        for c, im in enumerate(imgs):
            cell = I.save(im, f"{prefix}-r{r}-{c}")
            cell["cap"] = I.caption(im)
            cells.append(cell)
        label = label_of(r, imgs) if label_of else ("Original" if r % 2 == 0 else "Replay")
        rows.append(dict(label=label, cells=cells))
    return rows


def parse_av50(work, out):
    I = Images(work, out, "bench_av50", "av")
    items = []
    for n, (y0, y1) in enumerate([(0, 160), (160, 330)]):
        media = media_rows(I, f"i{n}", y0, y0 + 98)
        for row in media:
            for cell in row["cells"]:
                cell["kind"] = "spec" if cell["w"] > 2.5 * cell["h"] else "frame"  # spectrograms are much wider
        ty = y0 + 95
        q = paragraphs(I.text_in(0, 180, ty, y1))
        hdr_y = min(s["y"] for s in I.text_in(180, 365, ty, y1) if s["t"].startswith("program:"))
        lang, size = header_bits([s for s in I.text_in(180, 365, hdr_y - 1, hdr_y + 4)])
        code = mono_lines(I.text_in(180, 365, hdr_y + 4, y1))
        ans = answer_rows(I.text_in(365, 500, ty, y1), 365, 470)
        gold = [r for r in ans if r["label"] == "Gold"]
        items.append(dict(media=media, qa=q, program=dict(lang=lang, size=size, lines=code),
                          answers=dict(head="Answers · GPT-6-Astra", rows=[r for r in ans if r["label"] != "Gold"],
                                       gold=gold[0]["a"] if gold else "")))
    return dict(title="AV examples", items=items)


def parse_icq(work, out):
    I = Images(work, out, "bench_icq", "avi")
    items = []
    for n, (y0, y1) in enumerate([(0, 212), (212, 428), (428, 640)]):
        media = media_rows(I, f"i{n}", y0, y0 + 116)
        ty = y0 + 116
        q = paragraphs(I.text_in(0, 275, ty, y1))
        right = I.text_in(275, 500, ty, y1)
        hdr_y = min(s["y"] for s in right if s["t"].startswith("program:"))
        lang, size = header_bits([s for s in right if abs(s["y"] - hdr_y) < 2])
        code = mono_lines([s for s in right if s["y"] > hdr_y + 3])
        first_ans = min(s["y"] for s in right if s["t"].strip() == "Original media")
        ans = answer_rows([s for s in right if s["y"] >= first_ans - 3 and not is_mono(s)
                           and not re.fullmatch(r"\d+( s)?", s["t"].strip())], 277, 450)
        gold = [r for r in ans if r["label"] == "Gold"]
        gold_iv = parse_interval(gold[0]["a"]) if gold else None
        # Green outlines in the paper mark frames inside the gold moment.
        for row in media:
            for cell in row["cells"]:
                m = re.fullmatch(r"(\d+(?:\.\d+)?) s", cell["cap"])
                cell["kind"] = "frame" if m else "img"
                if m and gold_iv and gold_iv[0] <= float(m.group(1)) <= gold_iv[1]:
                    cell["gold"] = True
        rows = [r for r in ans if r["label"] != "Gold"]
        for r in rows:
            r["iv"] = parse_interval(r["a"])
        items.append(dict(media=media, qa=q, program=dict(lang=lang, size=size, lines=code),
                          answers=dict(head="Answers · GPT-6-Astra", rows=rows, gold=gold[0]["a"] if gold else "",
                                       timeline=dict(max=150, gold=gold_iv))))
    return dict(title="AVI examples", items=items)


def parse_interval(s):
    m = re.fullmatch(r"([\d.]+)–([\d.]+) s", s.strip())
    return [float(m.group(1)), float(m.group(2))] if m else None


TABLE_TINT = {  # rows the paper tints in each MultiModalQA table (values of the first column)
    "bench_mmqa": ("Rolene Strauss", "Remona Moodley"),
    "bench_mmqa_2": ("1. FC Köln", "Bayern Munich"),
}


def parse_mmqa_page(work, out, name, n):
    I = Images(work, out, name, "it")
    sp = [s for s in I.spans if not s["rot"]]
    label_y = {s["t"].strip(): s["y"] for s in sp if s["x"] < 40 and s["t"].strip() in
               ("Table", "Passages", "Question", "Program")}
    titles_y = min(s["y"] for s in sp if s["t"].startswith("Image titles"))
    # candidate images: pairs of rows above the titles line
    imgs = [i for i in I.imgs if i["bbox"][3] <= titles_y + 1]
    rows = rows_of_images(imgs)
    orig, rep = [], []
    for r, row in enumerate(rows):
        for c, im in enumerate(row):
            cell = I.save(im, f"i{n}-{'o' if r % 2 == 0 else 'r'}{len(orig) if r % 2 == 0 else len(rep)}")
            cell["cap"] = I.caption(im)
            (orig if r % 2 == 0 else rep).append(cell)
    tl_lines = lines_of([s for s in sp if titles_y - 1 <= s["y"] < label_y["Table"] - 3 and s["x"] > 150])
    titles = " ".join(prose(ln["spans"]).strip() for ln in tl_lines)
    titles = re.sub(r"(\d)([A-Z])", r"\1 \2", re.sub(r"\s*·\s*", " · ", titles))
    tline = [s for s in sp if abs(s["y"] - label_y["Table"]) < 2]
    table_note = prose([s for s in tline if 40 < s["x"] < 300]).strip()
    # table cells: lines between the table caption and Passages, left of the table replay image
    timg = [i for i in I.imgs if i["bbox"][1] > titles_y]
    assert len(timg) == 1
    timg = timg[0]
    cells_sp = [s for s in sp if label_y["Table"] + 4 < s["y"] < label_y["Passages"] - 2 and s["x"] < timg["bbox"][0] - 2]
    tl = lines_of(cells_sp)
    xs = sorted({round(s["x"]) for s in tl[0]["spans"]})
    def col(x):
        return max(i for i, cx in enumerate(xs) if x >= cx - 2)
    table = []
    for ln in tl:
        row = [""] * len(xs)
        for s in ln["spans"]:
            k = col(s["x"])
            row[k] = (row[k] + " " + s["t"].strip()).strip()
        table.append(row)
    tint = [i for i, r in enumerate(table) if r[0] in TABLE_TINT[name]]
    trep = I.save(timg, f"i{n}-table-replay")
    # passages: two columns of bold-titled paragraphs
    psp = [s for s in sp if label_y["Passages"] - 2 < s["y"] < label_y["Question"] - 4 and s["x"] > 40]
    mid = 270
    passages = []
    for x0, x1 in ((40, mid), (mid, 500)):
        for ln in lines_of([s for s in psp if x0 <= s["x"] < x1]):
            s0 = ln["spans"][0]
            if is_bold(s0):
                passages.append(dict(t=s0["t"].strip(), v=prose(ln["spans"][1:]).strip()))
            elif passages:
                passages[-1]["v"] = (passages[-1]["v"] + " " + prose(ln["spans"]).strip()).strip()
    q = paragraphs([s for s in sp if label_y["Question"] - 2 < s["y"] < label_y["Program"] - 4 and s["x"] > 40])
    prog = [s for s in sp if s["y"] >= label_y["Program"] - 2]
    hdr = [s for s in prog if abs(s["y"] - (label_y["Program"] + 3)) < 2.5 and 40 < s["x"] < 275]
    lang, size = header_bits(hdr)
    code = mono_lines([s for s in prog if 40 < s["x"] < 275 and s["y"] > label_y["Program"] + 6])
    ans = answer_rows([s for s in prog if s["x"] >= 275 and not s["t"].startswith("Answers")], 277, 325)
    gold = [r for r in ans if r["label"] == "Gold"]
    return dict(media=[dict(label="Original", cells=orig), dict(label="Replay", cells=rep)], titles=titles,
                table=dict(note=table_note, head=table[0], rows=table[1:], tint=[i - 1 for i in tint if i > 0],
                           replay=trep),
                passages=passages, qa=q, program=dict(lang=lang, size=size, lines=code),
                answers=dict(head="Answers · GPT-6-Astra", rows=[r for r in ans if r["label"] != "Gold"],
                             gold=gold[0]["a"] if gold else ""))


def parse_mmqa(work, out):
    return dict(title="IT examples", items=[parse_mmqa_page(work, out, "bench_mmqa", 0),
                                             parse_mmqa_page(work, out, "bench_mmqa_2", 1)])


def parse_msqa(work, out):
    I = Images(work, out, "bench_msqa", "i3d")
    items = []
    for n, (y0, y1) in enumerate([(0, 230), (230, 460)]):
        media = media_rows(I, f"i{n}", y0, y0 + 120)
        sp = [s for s in I.text_in(40, 500, y0 + 118, y1)]
        qy = min(s["y"] for s in I.spans if s["t"].strip() == "Program" and y0 < s["y"] < y1)
        q = paragraphs([s for s in sp if s["y"] < qy - 3])
        prog = [s for s in sp if s["y"] >= qy - 1]
        hdr = [s for s in prog if s["y"] < qy + 6 and s["x"] < 275]
        lang, size = header_bits(hdr)
        code = mono_lines([s for s in prog if s["x"] < 275 and s["y"] > qy + 6])
        ans = answer_rows([s for s in prog if s["x"] >= 275 and not s["t"].startswith("Answers")], 277, 340)
        gold = [r for r in ans if r["label"] == "Gold"]
        items.append(dict(media=media, qa=q, program=dict(lang=lang, size=size, lines=code),
                          answers=dict(head="Answers · GPT-6-Astra", rows=[r for r in ans if r["label"] != "Gold"],
                                       gold=gold[0]["a"] if gold else "")))
    return dict(title="I3D examples", items=items)


def parse_ditto(work, out):
    I = Images(work, out, "bench_ditto", "ir")
    items = []
    for n, (y0, y1) in enumerate([(0, 268), (268, 530)]):
        media = media_rows(I, f"i{n}", y0, y0 + 131)
        sp = I.text_in(-1, 500, y0 + 130, y1)
        head = prose([s for s in sp if s["y"] < y0 + 136 and s["x"] < 245]).strip()
        hdr_y = min(s["y"] for s in sp if s["t"].startswith("program:"))
        lang, size = header_bits([s for s in sp if abs(s["y"] - hdr_y) < 2 and s["x"] >= 245])
        code = mono_lines([s for s in sp if s["x"] >= 245 and s["y"] > hdr_y + 3])
        out_y = min(s["y"] for s in sp if s["t"].strip() == "Outcome")
        left = [s for s in sp if s["x"] < 245 and s["y"] > y0 + 138]
        q = paragraphs([s for s in left if s["y"] < out_y - 2])
        for p in q:  # "18 decisions in total" is a grey note on the decision line
            m = re.match(r"(.*?\))\s+(\d+ decisions in total)$", p["v"])
            if m:
                p["v"], p["note"] = m.group(1), m.group(2)
        ans = answer_rows([s for s in left if s["y"] > out_y + 3], 4, 85)
        gold = [r for r in ans if r["label"] == "Gold"]
        items.append(dict(head=head, media=media, qa=q, program=dict(lang=lang, size=size, lines=code),
                          answers=dict(head="Outcome · GPT-6-Astra policy reading",
                                       rows=[r for r in ans if r["label"] != "Gold"],
                                       gold=gold[0]["a"] if gold else "")))
    return dict(title="IR examples", items=items)


def parse_mmsi(work, out):
    I = Images(work, out, "bench_mmsi", "mmsi")
    items = []
    for n, (y0, y1) in enumerate([(-2, 200), (200, 402), (402, 600)]):
        imgs = I.in_box(0, 500, y0, y1)
        xr = max(i["bbox"][2] for i in imgs) + 4
        orig, rep = [], []
        for im in sorted(imgs, key=lambda i: (i["bbox"][1], i["bbox"][0])):
            cap = I.caption(im)
            side = orig if cap.startswith("photo") else rep
            cell = I.save(im, f"i{n}-{'o' if side is orig else 'r'}{len(side)}")
            cell["cap"] = cap
            side.append(cell)
        sp = I.text_in(xr, 500, y0, y1)
        head = prose([s for s in sp if s["t"].startswith("MMSI-Bench")]).strip()
        hdr_y = min(s["y"] for s in sp if s["t"].startswith("program:"))
        ans_y = min(s["y"] for s in sp if s["t"].strip() == "Answers")
        q = paragraphs([s for s in sp if s["y"] < hdr_y - 2 and not s["t"].startswith("MMSI-Bench")])
        lang, size = header_bits([s for s in sp if abs(s["y"] - hdr_y) < 2])
        code = mono_lines([s for s in sp if hdr_y + 3 < s["y"] < ans_y - 2])
        lab_x = min(s["x"] for s in sp if s["t"].strip() == "Gold")
        val_x = min(s["x"] for s in sp if s["y"] > ans_y + 3 and s["x"] > lab_x + 40 and s["t"].strip() not in ("✓", "✗"))
        ans = answer_rows([s for s in sp if s["y"] > ans_y + 3], lab_x, val_x)
        gold = [r for r in ans if r["label"] == "Gold"]
        items.append(dict(head=head, media=[dict(label="Original", cells=orig), dict(label="Replay", cells=rep)],
                          qa=q, program=dict(lang=lang, size=size, lines=code),
                          answers=dict(head="Answers · GPT-6-Astra reading", rows=[r for r in ans if r["label"] != "Gold"],
                                       gold=gold[0]["a"] if gold else "")))
    return dict(title="MMSI-Bench examples", items=items)


# ---------------------------------------------------------------------------------------------- clips
# Web-encoded media of the same items as the figures (assets/figclips/, kept outside --out because the build
# replaces --out). Keyed by panel and item index; "from" is the figure step at which the clip appears.
CLIP_DIR = "assets/figclips"
CLIPS = {
    "avi": [[("original", "Original video, 150 s, with audio", "video", 2),
             ("replay", "Replay of the GPT-6-Astra video program (no audio)", "video", 4)]] * 3,
    "av": [[("original", "Original clip, with audio", "video", 2),
            ("replay", "Replay of the Claude Opus 5.5 video program (muted)", "video", 4),
            ("replay-audio", "Replay of the Claude Opus 5.5 audio program", "audio", 4)]] * 2,
    "ir": [[("episode", "Recording of the encoded-scene-code episode (external and wrist cameras)", "video", 2)]] * 2,
}


def image_size(path: Path) -> tuple[int, int]:
    from PIL import Image

    with Image.open(path) as im:
        return im.size


def add_clips(bench: dict, out: Path) -> None:
    root = out.parent.parent  # the repository root (out is assets/figs)
    for key, per_item in CLIPS.items():
        for n, (item, clips) in enumerate(zip(bench[key]["items"], per_item)):
            item["clips"] = []
            for stem, label, kind, step in clips:
                name = f"{key}-{n + 1}-{stem}"
                ext = ".m4a" if kind == "audio" else ".mp4"
                src = f"{CLIP_DIR}/{name}{ext}"
                if not (root / src).is_file():
                    raise SystemExit(f"missing clip {src}")
                clip = dict(src=src, label=label, kind=kind, step=step)
                if kind == "video":
                    poster = f"{CLIP_DIR}/{name}-poster.webp"
                    w, h = image_size(root / poster)  # posters have the video's frame size
                    clip.update(w=w, h=h, poster=poster)
                item["clips"].append(clip)


# ---------------------------------------------------------------------------------------------- stage 2: build
def build(work: Path, out: Path) -> None:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    data = dict(omniread=parse_omniread(work), scores=parse_scores(work), modalities=parse_modalities(work, out),
                bench=dict(avi=parse_icq(work, out), av=parse_av50(work, out), it=parse_mmqa(work, out),
                           i3d=parse_msqa(work, out), ir=parse_ditto(work, out)))
    add_clips(data["bench"], out)
    js = "// Generated by scripts/extract_figures.py from the paper's figure PDFs. Do not edit by hand.\n" \
         "window.OMNI_FIGS = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (out / "figs.js").write_text(js, encoding="utf-8")
    n = sum(1 for _ in out.rglob("*.webp"))
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(f"build   {n} images, figs.js {len(js) / 1024:.0f} KB, total {size / 1024 / 1024:.1f} MB")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--paper", type=Path, help="paper LaTeX source directory (contains figures/*.pdf)")
    ap.add_argument("--stage", choices=["extract", "build"], required=True)
    ap.add_argument("--work-dir", type=Path, default=REPO / ".cache" / "figdata")
    ap.add_argument("--out", type=Path, default=REPO / "assets" / "figs")
    ap.add_argument("--hd-dir", type=Path, default=REPO / ".cache" / "figs_hd",
                    help="full-resolution panels <figure>/<stem>.webp to use instead of the PDF pixels")
    args = ap.parse_args()
    global HD_DIR
    HD_DIR = args.hd_dir if args.hd_dir and args.hd_dir.is_dir() else None
    if args.stage == "extract":
        if args.paper is None:
            ap.error("--paper is required for the extract stage")
        extract(args.paper, args.work_dir)
    else:
        build(args.work_dir, args.out)


if __name__ == "__main__":
    main()
