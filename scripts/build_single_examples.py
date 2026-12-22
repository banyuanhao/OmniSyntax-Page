#!/usr/bin/env python3
"""Export curated Single-Modality qualitative examples (Image, Table, 3D Scan, Audio, Video)
for the OmniSyntax project page from finished OmniRead runs (zero model calls).

Writes:
  assets/examples/data/{img,tbl,scan,aud,vid}.js
  assets/examples/{img,tbl,scan,scan3d,aud,vid}/*

Covers all nine single-modality benchmarks across all four encoders and four decoders:
  - Image (I):  GQA (c1), TextVQA (muradin bundle), MMBench (muradin bundle)
  - Table (T):  WTQ (c1), TabFact (muradin bundle), HiTab (muradin bundle)
  - 3D (3D):    ScanQA (c1, fixed projections + interactive Blender replay .glb; zero raw scan data)
  - Audio (A):  MMAU (c1, sound / music / speech; shared-axis log-mel spectrograms + .m4a audio)
  - Video (V):  MVBench (c1, temporal subtasks; silent clips + 4DCode Blender .mp4 replays)
"""
from __future__ import annotations

import json
import math
import os
import re
import shutil
import subprocess
import unicodedata
import wave
from pathlib import Path

import numpy as np
from PIL import Image

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

PAGE = Path(__file__).resolve().parents[1]
OMNI = Path("/data/data/banyuanhao/OmniSyntax")
_RUNTIME_FFMPEG_DIR = OMNI / "resources/runtime/c1/usr_local_bin_claude_icq"
if _RUNTIME_FFMPEG_DIR.is_dir():
    os.environ["PATH"] = f"{_RUNTIME_FFMPEG_DIR}:{os.environ.get('PATH', '')}"
MURADIN_CACHE = PAGE / ".cache" / "muradin_sm5x"
DATA_OUT = PAGE / "assets" / "examples" / "data"
EX_OUT = PAGE / "assets" / "examples"

MODELS = ("astra", "fable", "opus", "argon")
SOLVER_ORDER = ("opus", "astra", "argon", "fable")  # matches Tab. 6 row order
COL_ORDER = ("orig", "opus", "astra", "argon", "fable")  # matches Tab. 6 column order
DISPLAY = {
    "opus": "Claude Opus 5.5",
    "astra": "GPT-6-Astra",
    "argon": "Gemini 4 Argon",
    "fable": "Claude Fable 5.2",
}
ANS_COLS = [
    "Original input",
    "Claude Opus 5.5 code",
    "GPT-6-Astra code",
    "Gemini 4 Argon code",
    "Claude Fable 5.2 code",
]


def save_webp(src_path: Path, dst_path: Path, max_dim: int = 1280, quality: int = 86) -> tuple[int, int]:
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src_path) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        if max(w, h) > max_dim:
            scale = max_dim / max(w, h)
            w, h = max(1, round(w * scale)), max(1, round(h * scale))
            rgb = rgb.resize((w, h), Image.LANCZOS)
        rgb.save(dst_path, "WEBP", quality=quality, method=6)
    return w, h


def encode_audio_m4a(src_wav: Path, dst_m4a: Path) -> None:
    dst_m4a.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", str(src_wav),
            "-map_metadata", "-1", "-ac", "1", "-ar", "24000",
            "-c:a", "aac", "-b:a", "96k", str(dst_m4a),
        ],
        check=True,
    )


def encode_video_mp4_and_poster(src_mp4: Path, dst_mp4: Path, dst_poster: Path, max_w: int = 640) -> tuple[int, int]:
    dst_mp4.parent.mkdir(parents=True, exist_ok=True)
    vf = f"scale='min({max_w},iw)':-2"
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-i", str(src_mp4),
            "-map_metadata", "-1", "-an", "-vf", vf,
            "-c:v", "libx264", "-preset", "medium", "-crf", "24",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst_mp4),
        ],
        check=True,
    )
    tmp_png = PAGE / ".cache" / f"_poster_{dst_poster.stem}.png"
    tmp_png.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg", "-y", "-loglevel", "error", "-ss", "0.5", "-i", str(dst_mp4),
            "-frames:v", "1", str(tmp_png),
        ],
        check=True,
    )
    if not tmp_png.is_file():
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(dst_mp4), "-frames:v", "1", str(tmp_png)],
            check=True,
        )
    w, h = save_webp(tmp_png, dst_poster, max_dim=max_w, quality=86)
    tmp_png.unlink(missing_ok=True)
    return w, h


def render_logmel_webp(wav_path: Path, dst_webp: Path, title: str) -> tuple[int, int]:
    """Render a compact, readable log-mel-like spectrogram PNG -> WebP using numpy + matplotlib."""
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw == 2:
        x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    elif sw == 4:
        x = np.frombuffer(raw, dtype=np.int32).astype(np.float32) / 2147483648.0
    else:
        x = np.frombuffer(raw, dtype=np.uint8).astype(np.float32) / 128.0 - 1.0
    if nch > 1:
        x = x.reshape(-1, nch).mean(axis=1)
    dur = len(x) / max(sr, 1)

    # STFT -> 64 mel bands (40 Hz .. min(8000, sr/2))
    n_fft = 1024 if sr >= 20000 else 512
    hop = n_fft // 4
    if len(x) < n_fft:
        x = np.pad(x, (0, n_fft - len(x)))
    win = np.hanning(n_fft).astype(np.float32)
    frames = np.lib.stride_tricks.sliding_window_view(x, n_fft)[::hop] * win
    spec = np.abs(np.fft.rfft(frames, axis=1)) ** 2  # [T, F]
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)

    def hz_to_mel(f):
        return 2595.0 * np.log10(1.0 + f / 700.0)

    def mel_to_hz(m):
        return 700.0 * (10.0 ** (m / 2595.0) - 1.0)

    n_mels = 64
    fmax = min(8000.0, sr / 2.0)
    m_pts = np.linspace(hz_to_mel(40.0), hz_to_mel(fmax), n_mels + 2)
    h_pts = mel_to_hz(m_pts)
    fb = np.zeros((n_mels, len(freqs)), dtype=np.float32)
    for m in range(n_mels):
        f_l, f_c, f_r = h_pts[m], h_pts[m + 1], h_pts[m + 2]
        up = (freqs - f_l) / max(f_c - f_l, 1e-6)
        dn = (f_r - freqs) / max(f_r - f_c, 1e-6)
        fb[m] = np.maximum(0.0, np.minimum(up, dn))
    mel = np.maximum(spec @ fb.T, 1e-10)
    db = 10.0 * np.log10(mel).T  # [n_mels, T]
    hi = float(np.percentile(db, 99.5))
    db = np.clip(db, hi - 65.0, hi)

    fig = plt.figure(figsize=(5.6, 1.75), dpi=160)
    ax = fig.add_axes([0.09, 0.22, 0.89, 0.66])
    ax.imshow(db, origin="lower", aspect="auto", cmap="magma", extent=[0, dur, 0, n_mels])
    ax.set_yticks([0, n_mels // 2, n_mels - 1], ["40 Hz", "1.2 kHz", f"{int(fmax/1000)} kHz"], fontsize=7, color="#475569")
    ax.tick_params(axis="x", labelsize=7, colors="#475569", pad=2)
    ax.tick_params(axis="y", length=0, pad=2)
    ax.set_xlabel("Time (s)", fontsize=7, color="#475569", labelpad=1.5)
    ax.set_title(title, fontsize=7.5, color="#1e293b", fontweight="bold", pad=3)
    for sp in ("top", "right"):
        ax.spines[sp].set_visible(False)
    tmp_png = PAGE / ".cache" / f"_spec_{dst_webp.stem}.png"
    tmp_png.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(tmp_png, dpi=160)
    plt.close(fig)
    w, h = save_webp(tmp_png, dst_webp, max_dim=960, quality=88)
    tmp_png.unlink(missing_ok=True)
    return w, h


def excerpt_text(text: str, max_lines: int = 70, max_col: int = 124) -> tuple[str, str]:
    raw_lines = text.splitlines()
    stats = f"{len(raw_lines)} lines, {len(text):,} chars"
    kept = []
    for ln in raw_lines[:max_lines]:
        if len(ln) > max_col:
            kept.append(ln[: max_col - 2] + " …")
        else:
            kept.append(ln)
    if len(raw_lines) > max_lines:
        kept.append("…")
    return "\n".join(kept), stats


def canvas_excerpt(program_json_path: Path, kind_label: str) -> dict:
    pj = json.loads(program_json_path.read_text(encoding="utf-8"))
    chunks = []
    total_chars = 0
    total_lines = 0
    for pg in pj.get("pages", []):
        pno = pg.get("page", 0)
        w, h = pg.get("width", 0), pg.get("height", 0)
        srcs = pg.get("sources", [])
        for si, src in enumerate(srcs):
            code = src if isinstance(src, str) else src.get("code", "")
            total_chars += len(code)
            total_lines += len(code.splitlines())
            chunks.append(f"// ---- page {pno} ({w}x{h}), draft {si + 1}/{len(srcs)}\n{code}")
    joined = "\n".join(chunks)
    ex, _ = excerpt_text(joined, max_lines=64, max_col=124)
    return {
        "name": f"{kind_label} (Canvas JS)",
        "stats": f"{max(1, total_lines)} lines, {total_chars:,} chars",
        "text": ex,
    }


def make_answers_matrix(cell_lookup, has_orig: bool = True) -> dict:
    rows = []
    for s in SOLVER_ORDER:
        cells = []
        for inp in COL_ORDER:
            if inp == "orig" and not has_orig:
                cells.append({"ok": None, "a": "N/A", "m": ""})
                continue
            c = cell_lookup(s, inp)
            if c is None:
                cells.append({"ok": False, "a": "", "m": "missing"})
            else:
                cells.append({"ok": bool(c["ok"]), "a": str(c.get("a", "")), "m": str(c.get("m", ""))})
        rows.append({"solver": DISPLAY[s], "cells": cells})
    return {"cols": ANS_COLS, "rows": rows}


def table_rows_from_json(tj: dict, max_rows: int = 24) -> tuple[list, str]:
    rows_out = []
    if "headers" in tj and "rows" in tj:
        hdrs = [str(x) for x in tj["headers"]]
        rows_out.append([["th", h] for h in hdrs])
        all_rows = tj["rows"]
        for r in all_rows[:max_rows]:
            rows_out.append([["td", str(c)] for c in r])
        cap = f"original table ({len(all_rows)} rows)"
        if tj.get("caption"):
            cap = f"{tj['caption']} ({len(all_rows)} rows)"
        return rows_out, cap
    if "cells" in tj:
        cells = tj["cells"]
        nh = int(tj.get("top_header_rows_num", 1) or 1)
        for ri, r in enumerate(cells[: max_rows + nh]):
            tag = "th" if ri < nh else "td"
            rows_out.append([[tag, str(c)] for c in r])
        title = tj.get("title", "hierarchical table")
        return rows_out, f"{title} ({max(0, len(cells) - nh)} data rows)"
    return rows_out, "original table"


# ==============================================================================
# 1. IMAGE (GQA from c1 + TextVQA & MMBench from muradin bundle)
# ==============================================================================
def gqa_norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", str(s)).lower().strip()
    s = re.sub(r"\s+", " ", s)
    s = s.strip(" .,!?;:\"'`()[]")
    s = re.sub(r"^(a|an|the)\s+", "", s)
    return s.strip(" .,!?;:\"'`()[]")


def build_image_examples() -> list[dict]:
    out_dir = EX_OUT / "img"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    examples = []
    idx_counter = 0

    # --- A. GQA (3 items from local c1) ---
    gqa_data = OMNI / "data/sm5_v1/gqa"
    gqa_runs = OMNI / "resources/runs/fable52_matrix_v1/sm5/gqa"
    items = {x["id"]: x for x in map(json.loads, (gqa_data / "items.jsonl").read_text().splitlines())}
    golds = {x["id"]: x for x in map(json.loads, (gqa_data / "gold.jsonl").read_text().splitlines())}

    enc_dirs = {
        "argon": [gqa_runs / "encode_argon_cho"],
        "opus": [gqa_runs / "encode_opus_justin"],
        "astra": [gqa_runs / "encode_astra_s0of2_justin", gqa_runs / "encode_astra_s1of2_justin"],
        "fable": [gqa_runs / "encode_fable_s0of2_cho", gqa_runs / "encode_fable_s1of2_cho"],
    }
    enc_map = {m: {} for m in MODELS}
    for m, dlist in enc_dirs.items():
        for d in dlist:
            if not (d / "work").is_dir():
                continue
            for ca_sub in (d / "work").iterdir():
                w = ca_sub / "items"
                if not w.is_dir():
                    continue
                for adir in w.iterdir():
                    cf = adir / "canvas_feedback"
                    pj = cf / "program.json"
                    pngs = sorted((cf / "final_replay/page_000").glob("*.png")) if (cf / "final_replay/page_000").is_dir() else []
                    if pj.is_file() and pngs:
                        enc_map[m][adir.name] = (pj, pngs[-1])

    sol_map = {(s, inp): {} for s in SOLVER_ORDER for inp in COL_ORDER}
    for sdir in sorted(gqa_runs.glob("solve_*")):
        if "dry" in sdir.name or "pilot" in sdir.name or not (sdir / "solve").is_dir():
            continue
        for udir in (sdir / "solve").iterdir():
            rj = udir / "result.json"
            if not rj.is_file():
                continue
            r = json.loads(rj.read_text())
            iid, s, inp = r.get("item"), r.get("ra"), r.get("repr")
            if iid in items and (s, inp) in sol_map:
                ans = r.get("answer") or ""
                ok = r.get("status") == "completed" and gqa_norm(ans) == gqa_norm(golds[iid]["answer"])
                sol_map[(s, inp)][iid] = {"ok": ok, "a": ans, "m": ""}

    # Pick 2 code-wins (prefer open-ended query questions!) + 1 loss
    complete = [iid for iid, it in items.items() if all(it["asset_id"] in enc_map[m] for m in MODELS)]
    wins, losses = [], []
    for iid in complete:
        is_query = items[iid].get("types", {}).get("structural") == "query"
        orig_oks = sum(1 for s in SOLVER_ORDER if sol_map[(s, "orig")].get(iid, {}).get("ok"))
        code_oks = sum(1 for s in SOLVER_ORDER for e in MODELS if sol_map[(s, e)].get(iid, {}).get("ok"))
        wp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if sol_map[(s, e)].get(iid, {}).get("ok") and not sol_map[(s, "orig")].get(iid, {}).get("ok")]
        lp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if not sol_map[(s, e)].get(iid, {}).get("ok") and sol_map[(s, "orig")].get(iid, {}).get("ok")]
        if wp and code_oks >= 10:
            wins.append((1 if is_query else 0, code_oks - 4 * orig_oks, code_oks, iid, wp[0]))
        if lp and orig_oks >= 3 and 2 <= code_oks <= 10:
            losses.append((1 if is_query else 0, 4 * orig_oks - code_oks, iid, lp[0]))
    wins.sort(reverse=True)
    losses.sort(reverse=True)
    gqa_picks = [(wins[0][3], "Code right, original wrong", wins[0][4]),
                 (wins[1][3], "Code right, original wrong", wins[1][4]),
                 (losses[0][2], "Original right, code wrong", losses[0][3])]

    for iid, tag, (hi_s, hi_e) in gqa_picks:
        idx_counter += 1
        it, gd = items[iid], golds[iid]
        aid = it["asset_id"]
        orig_dst = out_dir / f"img-{idx_counter:03d}-orig.webp"
        ow, oh = save_webp(gqa_data / "media" / it["inputs"]["image"], orig_dst)
        replays, codes = [], []
        for m in MODELS:
            pj, rpng = enc_map[m][aid]
            rdst = out_dir / f"img-{idx_counter:03d}-{m}.webp"
            rw, rh = save_webp(rpng, rdst)
            replays.append({"by": DISPLAY[m], "media": [{"t": "img", "src": f"assets/examples/img/{rdst.name}", "w": rw, "h": rh, "cap": f"Canvas replay ({DISPLAY[m]})"}]})
            codes.append({"by": DISPLAY[m], "files": [canvas_excerpt(pj, "image program")]})
        examples.append({
            "label": f"GQA · item {iid}",
            "tag": tag,
            "solver": DISPLAY[hi_s],
            "recon": DISPLAY[hi_e],
            "q": [{"k": "Benchmark", "v": "GQA (compositional visual QA, normalized exact match)"},
                  {"k": "Q", "v": it["question"]}],
            "choices": [],
            "gold": gd["answer"],
            "orig": [{"t": "img", "src": f"assets/examples/img/{orig_dst.name}", "w": ow, "h": oh, "cap": "original photograph"}],
            "replays": replays,
            "episodes": [],
            "answers": make_answers_matrix(lambda s, inp: sol_map[(s, inp)].get(iid)),
            "code": codes,
        })

    # --- B. TextVQA & MMBench (from muradin bundle) ---
    manifest = json.loads((MURADIN_CACHE / "manifest.json").read_text())
    for bench, btitle in [("textvqa", "TextVQA (scene-text VQA accuracy)"),
                          ("mmbench", "MMBench (multiple-choice visual understanding)")]:
        for rec in manifest[bench]:
            idx_counter += 1
            iid = rec["id"]
            it, gd = rec["item"], rec["gold"]
            orig_dst = out_dir / f"img-{idx_counter:03d}-orig.webp"
            ow, oh = save_webp(MURADIN_CACHE / rec["orig_file"], orig_dst)
            replays, codes = [], []
            for m in MODELS:
                if m not in rec["encoders"]:
                    continue
                ed = rec["encoders"][m]
                rpng = MURADIN_CACHE / ed["replays"][0]
                rdst = out_dir / f"img-{idx_counter:03d}-{m}.webp"
                rw, rh = save_webp(rpng, rdst)
                replays.append({"by": DISPLAY[m], "media": [{"t": "img", "src": f"assets/examples/img/{rdst.name}", "w": rw, "h": rh, "cap": f"Canvas replay ({DISPLAY[m]})"}]})
                codes.append({"by": DISPLAY[m], "files": [canvas_excerpt(MURADIN_CACHE / ed["program"], "image program")]})

            choices = []
            qtext = it["question"]
            if bench == "mmbench":
                # options may be in it["options"] or embedded in question
                if isinstance(it.get("options"), list):
                    choices = [str(c) for c in it["options"]]
                elif isinstance(it.get("choices"), list):
                    choices = [str(c) for c in it["choices"]]
                gold_str = str(gd["answer"])
                if choices and len(gold_str) == 1 and "A" <= gold_str <= "Z":
                    ci = ord(gold_str) - 65
                    if 0 <= ci < len(choices):
                        gold_str = f"{gold_str}. {choices[ci]}"
            else:
                # TextVQA has 10 human answers; show consensus answer
                cnt = {}
                for a in gd["answers"]:
                    cnt[a] = cnt.get(a, 0) + 1
                top_a = sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]
                gold_str = f"{top_a} (10 human references)"

            def lookup(s, inp, _rec=rec, _bench=bench):
                c = _rec["answers"].get(f"{s}|{inp}")
                if not c:
                    return None
                m_note = f"VQA {c['score']:.2f}" if _bench == "textvqa" else ""
                return {"ok": c["ok"], "a": str(c["ans"])[:90], "m": m_note}

            examples.append({
                "label": f"{bench.upper() if bench=='mmbench' else 'TextVQA'} · {iid}",
                "tag": rec["tag"],
                "solver": DISPLAY[rec["solver"]],
                "recon": DISPLAY[rec["recon"]],
                "q": [{"k": "Benchmark", "v": btitle}, {"k": "Q", "v": qtext}],
                "choices": choices,
                "gold": gold_str,
                "orig": [{"t": "img", "src": f"assets/examples/img/{orig_dst.name}", "w": ow, "h": oh, "cap": "original image"}],
                "replays": replays,
                "episodes": [],
                "answers": make_answers_matrix(lookup),
                "code": codes,
            })
    return examples


# ==============================================================================
# 2. TABLE (WTQ from c1 + TabFact & HiTab from muradin bundle)
# ==============================================================================
def build_table_examples() -> list[dict]:
    out_dir = EX_OUT / "tbl"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    examples = []
    idx_counter = 0

    # --- A. WTQ (3 items from local c1) ---
    wtq_pack = OMNI / "data/sm5_v1/wtq/pack/wtq"
    wtq_runs = OMNI / "resources/runs/fable52_matrix_v1/sm5/wtq"
    items = {x["id"]: x for x in map(json.loads, (wtq_pack / "items.jsonl").read_text().splitlines())}
    golds = {x["id"]: x for x in map(json.loads, (wtq_pack / "gold.jsonl").read_text().splitlines())}
    scores = json.loads((wtq_runs / "scores.json").read_text())["cells"]

    enc_dirs = {
        "argon": [wtq_runs / "encode_argon_cho"],
        "opus": [wtq_runs / "encode_opus_justin", wtq_runs / "encode_opus_s1of2_justin", wtq_runs / "encode_opus_s2of2_cho"],
        "astra": [wtq_runs / "encode_astra_s1of2_justin", wtq_runs / "encode_astra_s2of2_cho"],
        "fable": [wtq_runs / "encode_fable_s1of2_justin", wtq_runs / "encode_fable_s2of2_cho"],
    }
    enc_map = {m: {} for m in MODELS}
    for m, dlist in enc_dirs.items():
        for d in dlist:
            if not (d / "work").is_dir():
                continue
            for ca_sub in (d / "work").iterdir():
                w = ca_sub / "items"
                if not w.is_dir():
                    continue
                for adir in w.iterdir():
                    cf = adir / "canvas_feedback"
                    pj = cf / "program.json"
                    fr = cf / "final_replay"
                    if not pj.is_file() or not fr.is_dir():
                        continue
                    pngs = []
                    for pdir in sorted(fr.glob("page_*")):
                        cand = sorted(pdir.glob("*.png"))
                        if cand:
                            pngs.append(cand[-1])
                    if pngs:
                        enc_map[m][adir.name] = (pj, pngs)

    complete = [iid for iid, it in items.items() if all(it["asset_id"] in enc_map[m] for m in MODELS)]
    wins, losses = [], []
    for iid in complete:
        orig_oks = sum(1 for s in SOLVER_ORDER if scores[f"{s}_on_orig"]["per_item"].get(iid, {}).get("correct"))
        code_oks = sum(1 for s in SOLVER_ORDER for e in MODELS if scores[f"{s}_on_{e}"]["per_item"].get(iid, {}).get("correct"))
        wp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if scores[f"{s}_on_{e}"]["per_item"].get(iid, {}).get("correct")
              and not scores[f"{s}_on_orig"]["per_item"].get(iid, {}).get("correct")]
        lp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if not scores[f"{s}_on_{e}"]["per_item"].get(iid, {}).get("correct")
              and scores[f"{s}_on_orig"]["per_item"].get(iid, {}).get("correct")]
        if wp and code_oks >= 10:
            wins.append((code_oks - 4 * orig_oks, code_oks, iid, wp[0]))
        if lp and orig_oks >= 3:
            losses.append((4 * orig_oks - code_oks, iid, lp[0]))
    wins.sort(reverse=True)
    losses.sort(reverse=True)
    wtq_picks = []
    for w in wins[:2]:
        wtq_picks.append((w[2], "Code right, original wrong", w[3]))
    if losses:
        wtq_picks.append((losses[0][1], "Original right, code wrong", losses[0][2]))
    elif len(wins) > 2:
        wtq_picks.append((wins[2][2], "Code right, original wrong", wins[2][3]))

    for iid, tag, (hi_s, hi_e) in wtq_picks:
        idx_counter += 1
        it, gd = items[iid], golds[iid]
        aid = it["asset_id"]
        tj = json.loads((wtq_pack / "media/encoder_inputs" / aid / "table.json").read_text())
        trows, tcap = table_rows_from_json(tj)
        replays, codes = [], []
        for m in MODELS:
            if aid not in enc_map[m]:
                continue
            pj, pngs = enc_map[m][aid]
            rmedia = []
            for pi, rp in enumerate(pngs[:2]):
                rdst = out_dir / f"tbl-{idx_counter:03d}-{m}-p{pi}.webp"
                rw, rh = save_webp(rp, rdst)
                rmedia.append({"t": "img", "src": f"assets/examples/tbl/{rdst.name}", "w": rw, "h": rh,
                               "cap": f"Canvas table replay (page {pi + 1})"})
            replays.append({"by": DISPLAY[m], "media": rmedia})
            codes.append({"by": DISPLAY[m], "files": [canvas_excerpt(pj, "table program")]})

        def wtq_lookup(s, inp, _iid=iid):
            c = scores[f"{s}_on_{inp}"]["per_item"].get(_iid)
            if not c:
                return None
            ans = c.get("answer")
            astr = ", ".join(str(x) for x in ans) if isinstance(ans, list) else str(ans or "")
            return {"ok": bool(c.get("correct")), "a": astr[:90], "m": ""}

        examples.append({
            "label": f"WTQ · {iid}",
            "tag": tag,
            "solver": DISPLAY[hi_s],
            "recon": DISPLAY[hi_e],
            "q": [{"k": "Benchmark", "v": "WikiTableQuestions (WTQ, denotation accuracy)"},
                  {"k": "Q", "v": it["question"]}],
            "choices": [],
            "gold": ", ".join(str(x) for x in gd["target_value"]),
            "orig": [{"t": "table", "rows": trows, "cap": tcap}],
            "replays": replays,
            "episodes": [],
            "answers": make_answers_matrix(wtq_lookup),
            "code": codes,
        })

    # --- B. TabFact & HiTab (from muradin bundle) ---
    manifest = json.loads((MURADIN_CACHE / "manifest.json").read_text())
    for bench, btitle in [("tabfact", "TabFact (table-based fact verification, binary accuracy)"),
                          ("hitab", "HiTab (hierarchical table QA, exact match with numeric tolerance)")]:
        for rec in manifest[bench]:
            idx_counter += 1
            iid = rec["id"]
            it, gd = rec["item"], rec["gold"]
            tj = json.loads((MURADIN_CACHE / rec["orig_file"]).read_text())
            trows, tcap = table_rows_from_json(tj)
            replays, codes = [], []
            for m in MODELS:
                if m not in rec["encoders"]:
                    continue
                ed = rec["encoders"][m]
                rmedia = []
                for pi, rrel in enumerate(ed["replays"][:2]):
                    rdst = out_dir / f"tbl-{idx_counter:03d}-{m}-p{pi}.webp"
                    rw, rh = save_webp(MURADIN_CACHE / rrel, rdst)
                    rmedia.append({"t": "img", "src": f"assets/examples/tbl/{rdst.name}", "w": rw, "h": rh,
                                   "cap": f"Canvas table replay (page {pi + 1})"})
                replays.append({"by": DISPLAY[m], "media": rmedia})
                codes.append({"by": DISPLAY[m], "files": [canvas_excerpt(MURADIN_CACHE / ed["program"], "table program")]})

            gold_str = str(gd["answer"]) if not isinstance(gd["answer"], list) else ", ".join(str(x) for x in gd["answer"])

            def lookup(s, inp, _rec=rec):
                c = _rec["answers"].get(f"{s}|{inp}")
                if not c:
                    return None
                ans = c["ans"]
                astr = ", ".join(str(x) for x in ans) if isinstance(ans, list) else str(ans or "")
                return {"ok": c["ok"], "a": astr[:90], "m": ""}

            examples.append({
                "label": f"{'TabFact' if bench=='tabfact' else 'HiTab'} · {iid}",
                "tag": rec["tag"],
                "solver": DISPLAY[rec["solver"]],
                "recon": DISPLAY[rec["recon"]],
                "q": [{"k": "Benchmark", "v": btitle},
                      {"k": "Statement" if bench == "tabfact" else "Q", "v": it["question"]}],
                "choices": [],
                "gold": gold_str,
                "orig": [{"t": "table", "rows": trows, "cap": tcap}],
                "replays": replays,
                "episodes": [],
                "answers": make_answers_matrix(lookup),
                "code": codes,
            })
    return examples


# ==============================================================================
# 3. 3D SCAN (ScanQA from c1 + interactive WebGL Blender replay GLBs)
# ==============================================================================
def default_view_from_contract(contract: dict) -> dict:
    iso = contract["views"]["isometric"]
    back = [-x for x in iso["forward"]]
    return {
        "target": [round(x, 4) for x in contract["center"]],
        "az": round(math.atan2(back[1], back[0]), 4),
        "el": round(math.asin(back[2]), 4),
        "height": round(iso["ortho_scale"], 4),
    }


def build_scan_examples() -> list[dict]:
    out_dir = EX_OUT / "scan"
    glb_dir = EX_OUT / "scan3d"
    for d in (out_dir, glb_dir):
        if d.exists():
            shutil.rmtree(d)
        d.mkdir(parents=True, exist_ok=True)

    sq_pack = OMNI / "data/sm5_v1/scanqa/pack/scanqa"
    sq_runs = OMNI / "resources/runs/fable52_matrix_v1/sm5/scanqa"
    items = {x["id"]: x for x in map(json.loads, (sq_pack / "items.jsonl").read_text().splitlines())}
    golds = {x["id"]: x for x in map(json.loads, (sq_pack / "gold.jsonl").read_text().splitlines())}

    # Locate source-free replay dirs (renders/{front,side,top,isometric}.png + scene.glb) per model & scene
    def find_replay_dir(m: str, scene: str) -> Path | None:
        if m == "astra":
            for cand in [
                OMNI / "resources/runs/c1_msqa_replay_check/pair47_v1" / scene / "final_replay",
                OMNI / "resources/runs/c1_msqa_replay_check/pair47_v1" / scene / "checkpoint",
                OMNI / "resources/runs/c1_msqa_replay_check/page3d_astra_v1" / scene / "checkpoint",
            ]:
                if (cand / "scene.glb").is_file() and (cand / "renders").is_dir():
                    return cand
        elif m == "opus":
            cand = OMNI / "resources/runs/ca_opus_msqa/recon" / scene / "session/final_replay"
            if (cand / "scene.glb").is_file():
                return cand
        elif m == "argon":
            cand = OMNI / "resources/runs/ca_argon_msqa/recon" / scene / "session/final_replay"
            if (cand / "scene.glb").is_file():
                return cand
        elif m == "fable":
            for sub in ("i3d_recon_justin", "i3d_recon_cho"):
                cand = OMNI / "resources/runs/fable52_matrix_v1/stage2" / sub / "recon" / scene / "session/final_replay"
                if (cand / "scene.glb").is_file():
                    return cand
        return None

    # Load all 20 solve cells
    sol_map = {(s, inp): {} for s in SOLVER_ORDER for inp in COL_ORDER}
    for s in SOLVER_ORDER:
        for inp in COL_ORDER:
            cands = sorted(sq_runs.glob(f"solve_{s}_on_{inp}_*"))
            cands = [c for c in cands if "dry" not in c.name and "pilot" not in c.name and (c / "scores.json").is_file()]
            if not cands:
                continue
            sc = json.loads((cands[0] / "scores.json").read_text())["scores"]["per_item"]
            rows = next(iter(sc.values()))
            for r in rows:
                iid = r["item_id"]
                em = bool(r.get("strict_correct"))
                rel = bool(r.get("relaxed_correct"))
                note = "EM ✓" if em else ("relaxed ✓" if rel else "")
                sol_map[(s, inp)][iid] = {"ok": rel, "a": str(r.get("prediction") or ""), "m": note}

    # Pick 8 diverse scenes (prefer scenes where all 4 encoders have GLB replays)
    complete_iids = [
        iid for iid, it in items.items()
        if all(find_replay_dir(m, it["scene_asset_id"]) is not None for m in MODELS)
    ]
    wins, strong, losses = [], [], []
    for iid in complete_iids:
        orig_oks = sum(1 for s in SOLVER_ORDER if sol_map[(s, "orig")].get(iid, {}).get("ok"))
        code_oks = sum(1 for s in SOLVER_ORDER for e in MODELS if sol_map[(s, e)].get(iid, {}).get("ok"))
        wp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if sol_map[(s, e)].get(iid, {}).get("ok") and not sol_map[(s, "orig")].get(iid, {}).get("ok")]
        lp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if not sol_map[(s, e)].get(iid, {}).get("ok") and sol_map[(s, "orig")].get(iid, {}).get("ok")]
        if wp and code_oks >= 8:
            wins.append((code_oks - 4 * orig_oks, code_oks, iid, wp[0]))
        elif code_oks >= 14 and orig_oks == 4:
            strong.append((code_oks, iid, ("argon", "fable")))
        if lp and orig_oks >= 3 and 2 <= code_oks <= 10:
            losses.append((4 * orig_oks - code_oks, iid, lp[0]))
    wins.sort(reverse=True)
    strong.sort(reverse=True)
    losses.sort(reverse=True)

    used_scenes = set()
    picks = []
    for _, _, iid, pair in wins:
        sc_id = items[iid]["scene_asset_id"]
        if sc_id not in used_scenes and len(picks) < 5:
            used_scenes.add(sc_id)
            picks.append((iid, "Code right, original wrong", pair))
    for _, iid, pair in strong:
        sc_id = items[iid]["scene_asset_id"]
        if sc_id not in used_scenes and len(picks) < 6:
            used_scenes.add(sc_id)
            picks.append((iid, "All right", pair))
    for _, iid, pair in losses:
        sc_id = items[iid]["scene_asset_id"]
        if sc_id not in used_scenes and len(picks) < 8:
            used_scenes.add(sc_id)
            picks.append((iid, "Original right, code wrong", pair))

    views_order = ("front", "side", "top", "isometric")
    examples = []
    for k, (iid, tag, (hi_s, hi_e)) in enumerate(picks, 1):
        it, gd = items[iid], golds[iid]
        scene = it["scene_asset_id"]
        stag = scene.split("_")[-1]
        enc_in = sq_pack / "media/encoder_inputs" / scene

        # Read bounds only (never export scan data!)
        with np.load(enc_in / "observation.npz", allow_pickle=False) as z:
            pts = np.asarray(z["points"], np.float32)
        lo, hi = pts.min(0), pts.max(0)
        contract = json.loads((enc_in / "camera_contract.json").read_text())
        view3d = {
            "bounds": [[round(float(x), 5) for x in lo], [round(float(x), 5) for x in hi]],
            "view": default_view_from_contract(contract),
        }

        orig_media = []
        for vn in views_order:
            vdst = out_dir / f"scan-{stag}-orig-{vn}.webp"
            if not vdst.is_file():
                save_webp(enc_in / "views" / f"{vn}.png", vdst, max_dim=640)
            with Image.open(vdst) as im:
                ow, oh = im.size
            orig_media.append({"t": "img", "src": f"assets/examples/scan/{vdst.name}", "w": ow, "h": oh,
                               "cap": f"point-cloud projection: {vn}"})

        replays, codes = [], []
        for m in MODELS:
            rdir = find_replay_dir(m, scene)
            if rdir is None:
                continue
            glb_dst = glb_dir / f"rep-{stag}-{m}.glb"
            if not glb_dst.is_file():
                shutil.copyfile(rdir / "scene.glb", glb_dst)
            rmedia = []
            for vn in views_order:
                rdst = out_dir / f"scan-{stag}-{m}-{vn}.webp"
                if not rdst.is_file():
                    save_webp(rdir / "renders" / f"{vn}.png", rdst, max_dim=640)
                with Image.open(rdst) as im:
                    rw, rh = im.size
                rmedia.append({"t": "img", "src": f"assets/examples/scan/{rdst.name}", "w": rw, "h": rh,
                               "cap": f"Blender replay: {vn}", "v3d": True})
            replays.append({
                "by": DISPLAY[m],
                "glb": f"assets/examples/scan3d/{glb_dst.name}",
                "media": rmedia,
            })
            spy = sq_runs / f"programs_{m}/recon/{scene}/program/final_replay/solution/scene.py"
            if not spy.is_file():
                spy = rdir / "solution/scene.py"
            if spy.is_file():
                ex_txt, st = excerpt_text(spy.read_text(encoding="utf-8", errors="replace"), max_lines=68)
                codes.append({"by": DISPLAY[m], "files": [{"name": "3D scene program (Blender Python): scene.py", "stats": st, "text": ex_txt}]})

        uniq_refs = []
        for a in gd["answers"]:
            if a not in uniq_refs:
                uniq_refs.append(a)
        examples.append({
            "label": f"ScanQA · {iid} ({it['scene_id']})",
            "tag": tag,
            "solver": DISPLAY[hi_s],
            "recon": DISPLAY[hi_e],
            "q": [{"k": "Benchmark", "v": "ScanQA (3D indoor spatial reasoning, relaxed match / EM)"},
                  {"k": "Q", "v": it["question"]}],
            "choices": [],
            "gold": " / ".join(uniq_refs),
            "view3d": view3d,
            "orig": orig_media,
            "replays": replays,
            "episodes": [],
            "answers": make_answers_matrix(lambda s, inp, _iid=iid: sol_map[(s, inp)].get(_iid)),
            "code": codes,
        })
    return examples


# ==============================================================================
# 4. AUDIO (MMAU from c1 — sound, music, speech)
# ==============================================================================
def build_audio_examples() -> list[dict]:
    out_dir = EX_OUT / "aud"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    mmau_data = OMNI / "data/sm5_v1/mmau"
    mmau_runs = OMNI / "resources/runs/fable52_matrix_v1/sm5/mmau"
    items = {x["id"]: x for x in map(json.loads, (mmau_data / "items.jsonl").read_text().splitlines())}
    golds = {x["id"]: x for x in map(json.loads, (mmau_data / "gold.jsonl").read_text().splitlines())}

    enc_dirs = {
        "argon": [mmau_runs / "encode_argon_cho"],
        "opus": [mmau_runs / "encode_opus_justin"],
        "astra": [mmau_runs / "encode_astra_sA_cho", mmau_runs / "encode_astra_sB_justin"],
        "fable": [mmau_runs / "encode_fable_sA_cho", mmau_runs / "encode_fable_sB_justin"],
    }
    enc_map = {m: {} for m in MODELS}
    for m, dlist in enc_dirs.items():
        for d in dlist:
            rc = d / "recon"
            if not rc.is_dir():
                continue
            for udir in rc.iterdir():
                rj = udir / "result.json"
                if not rj.is_file():
                    continue
                r = json.loads(rj.read_text())
                if r.get("replay") != "confirmed" or not r.get("program"):
                    continue
                prog_py = Path(r["program"])
                rwav = prog_py.parent.parent / "render" / "reconstruction.wav"
                if prog_py.is_file() and rwav.is_file():
                    enc_map[m][r["item"]] = (prog_py, rwav)

    sol_map = {(s, inp): {} for s in SOLVER_ORDER for inp in MODELS}
    for s in SOLVER_ORDER:
        for inp in MODELS:
            cands = [c for c in sorted(mmau_runs.glob(f"solve_{s}_on_{inp}_*"))
                     if "dry" not in c.name and "pilot" not in c.name and "mock" not in c.name and (c / "qa").is_dir()]
            for c in cands:
                for udir in (c / "qa").iterdir():
                    rj = udir / "result.json"
                    if not rj.is_file():
                        continue
                    r = json.loads(rj.read_text())
                    iid = r.get("item")
                    if iid not in items:
                        continue
                    ai = r.get("answer_index")
                    chs = items[iid]["choices"]
                    astr = f"{chr(65 + ai)}. {chs[ai]}" if isinstance(ai, int) and 0 <= ai < len(chs) else ""
                    sol_map[(s, inp)][iid] = {"ok": bool(r.get("correct")), "a": astr, "m": ""}

    # Pick 3 sound + 3 music + 3 speech (2 strong/win + 1 hard failure per category)
    picks = []
    for cat in ("sound", "music", "speech"):
        cands = [iid for iid, gd in golds.items()
                 if gd.get("task") == cat and all(iid in enc_map[m] for m in MODELS)]
        scored = []
        for iid in cands:
            oks = sum(1 for s in SOLVER_ORDER for e in MODELS if sol_map[(s, e)].get(iid, {}).get("ok"))
            non_native = sum(1 for s in ("opus", "astra", "fable") for e in ("opus", "astra", "fable")
                             if sol_map[(s, e)].get(iid, {}).get("ok"))
            scored.append((non_native, oks, iid))
        scored.sort(reverse=True)
        for _, oks, iid in scored[:2]:
            picks.append((iid, f"Non-audio decoders right ({oks}/16 pairs)", ("fable", "opus")))
        low = [x for x in reversed(scored) if 2 <= x[1] <= 7]
        if low:
            picks.append((low[0][2], f"Challenging clip ({low[0][1]}/16 pairs)", ("argon", "fable")))
        elif len(scored) > 2:
            picks.append((scored[2][2], f"Non-audio decoders right ({scored[2][1]}/16 pairs)", ("astra", "opus")))

    examples = []
    for k, (iid, tag, (hi_s, hi_e)) in enumerate(picks, 1):
        it, gd = items[iid], golds[iid]
        tid = it["task_id"]
        src_wav = mmau_data / "audio" / f"{tid}.wav"
        orig_m4a = out_dir / f"aud-{k:03d}-orig.m4a"
        orig_spec = out_dir / f"aud-{k:03d}-orig-spec.webp"
        encode_audio_m4a(src_wav, orig_m4a)
        sw, sh = render_logmel_webp(src_wav, orig_spec, f"Original log-mel spectrogram ({gd['task']})")

        replays, codes = [], []
        for m in MODELS:
            prog_py, rwav = enc_map[m][iid]
            rm4a = out_dir / f"aud-{k:03d}-{m}.m4a"
            rspec = out_dir / f"aud-{k:03d}-{m}-spec.webp"
            encode_audio_m4a(rwav, rm4a)
            rw, rh = render_logmel_webp(rwav, rspec, f"Replayed synthesis spectrogram ({DISPLAY[m]})")
            replays.append({
                "by": DISPLAY[m],
                "media": [
                    {"t": "img", "src": f"assets/examples/aud/{rspec.name}", "w": rw, "h": rh,
                     "cap": f"source-free replay spectrogram ({DISPLAY[m]})"},
                    {"t": "audio", "src": f"assets/examples/aud/{rm4a.name}",
                     "cap": f"synthesized audio replay ({DISPLAY[m]})"},
                ],
            })
            ex_txt, st = excerpt_text(prog_py.read_text(encoding="utf-8", errors="replace"), max_lines=68)
            codes.append({"by": DISPLAY[m], "files": [{"name": "audio synthesis program (Python DSP + Qwen-TTS): audio.py", "stats": st, "text": ex_txt}]})

        ai = gd["answer_index"]
        gold_str = f"{chr(65 + ai)}. {it['choices'][ai]}"
        examples.append({
            "label": f"MMAU ({gd['task']}) · {tid}",
            "tag": tag,
            "solver": DISPLAY[hi_s],
            "recon": DISPLAY[hi_e],
            "q": [{"k": "Benchmark", "v": f"MMAU ({gd['task']} · {gd.get('sub_category', gd.get('category', ''))}, {gd.get('difficulty', '')})"},
                  {"k": "Q", "v": it["question"]}],
            "choices": [str(c) for c in it["choices"]],
            "gold": gold_str,
            "orig": [
                {"t": "img", "src": f"assets/examples/aud/{orig_spec.name}", "w": sw, "h": sh,
                 "cap": "original waveform log-mel spectrogram"},
                {"t": "audio", "src": f"assets/examples/aud/{orig_m4a.name}", "cap": "original audio clip"},
            ],
            "replays": replays,
            "episodes": [],
            "answers": make_answers_matrix(lambda s, inp, _iid=iid: sol_map.get((s, inp), {}).get(_iid), has_orig=False),
            "answers_note": "No raw-audio baseline was run on MMAU; Astra, Opus, and Fable cannot accept raw audio natively.",
            "code": codes,
        })
    return examples


# ==============================================================================
# 5. VIDEO (MVBench from c1)
# ==============================================================================
def build_video_examples() -> list[dict]:
    out_dir = EX_OUT / "vid"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    mvb_data = OMNI / "data/sm5_v1/mvbench10"
    mvb_runs = OMNI / "resources/runs/fable52_matrix_v1/sm5/mvbench10"
    items = {x["id"]: x for x in map(json.loads, (mvb_data / "items.jsonl").read_text().splitlines())}
    golds = {x["id"]: x for x in map(json.loads, (mvb_data / "gold.jsonl").read_text().splitlines())}

    enc_dirs = {
        "argon": [mvb_runs / "encode_argon_cho"],
        "opus": [mvb_runs / "encode_opus_justin"],
        "fable": [mvb_runs / "encode_fable_justin"],
        "astra": [
            mvb_runs / "encode_astra_cho", mvb_runs / "encode_astra_justin",
            mvb_runs / "encode_astra_r2_cho", mvb_runs / "encode_astra_r2_justin",
            mvb_runs / "encode_astra_r3_cho", mvb_runs / "encode_astra_r3_justin",
        ],
    }
    enc_map = {m: {} for m in MODELS}
    for m, dlist in enc_dirs.items():
        for d in dlist:
            rc = d / "recon"
            if not rc.is_dir():
                continue
            for udir in rc.iterdir():
                rj = udir / "result.json"
                rmp4 = udir / "final_replay/world/render.mp4"
                sol_dir = udir / "frozen/solution"
                if not rj.is_file() or not rmp4.is_file() or not sol_dir.is_dir():
                    continue
                r = json.loads(rj.read_text())
                if r.get("status") == "completed":
                    pys = sorted(sol_dir.glob("*.py"))
                    if pys:
                        enc_map[m][r["item"]] = (rmp4, pys)

    sol_map = {(s, inp): {} for s in SOLVER_ORDER for inp in COL_ORDER}
    for sdir in sorted(mvb_runs.glob("solve_*")):
        if "dry" in sdir.name or "pilot" in sdir.name or not (sdir / "qa").is_dir():
            continue
        for udir in (sdir / "qa").iterdir():
            rj = udir / "result.json"
            if not rj.is_file():
                continue
            r = json.loads(rj.read_text())
            iid, s, inp = r.get("item"), r.get("ra"), r.get("input")
            if iid not in items or (s, inp) not in sol_map:
                continue
            ai = r.get("answer_index")
            chs = items[iid]["choices"]
            ok = r.get("status") == "completed" and ai == golds[iid]["answer_index"]
            astr = f"{chr(65 + ai)}. {chs[ai]}" if isinstance(ai, int) and 0 <= ai < len(chs) else ""
            # Completed row wins over incomplete shard
            prev = sol_map[(s, inp)].get(iid)
            if prev is None or (r.get("status") == "completed" and not prev.get("_done")):
                sol_map[(s, inp)][iid] = {"ok": ok, "a": astr, "m": "", "_done": r.get("status") == "completed"}

    complete = [iid for iid in sorted(items) if all(iid in enc_map[m] for m in MODELS)]
    wins, strong, losses = [], [], []
    for iid in complete:
        orig_oks = sum(1 for s in SOLVER_ORDER if sol_map[(s, "orig")].get(iid, {}).get("ok"))
        code_oks = sum(1 for s in SOLVER_ORDER for e in MODELS if sol_map[(s, e)].get(iid, {}).get("ok"))
        wp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if sol_map[(s, e)].get(iid, {}).get("ok") and not sol_map[(s, "orig")].get(iid, {}).get("ok")]
        lp = [(s, e) for s in SOLVER_ORDER for e in MODELS
              if not sol_map[(s, e)].get(iid, {}).get("ok") and sol_map[(s, "orig")].get(iid, {}).get("ok")]
        if wp and code_oks >= 10:
            wins.append((code_oks - 4 * orig_oks, code_oks, iid, wp[0]))
        elif code_oks >= 15 and orig_oks == 4:
            strong.append((code_oks, iid, ("opus", "astra")))
        if lp and orig_oks >= 3 and 2 <= code_oks <= 11:
            losses.append((4 * orig_oks - code_oks, iid, lp[0]))
    wins.sort(reverse=True)
    losses.sort(reverse=True)

    picks = []
    used_ids = set()
    for _, _, iid, pair in wins[:5]:
        used_ids.add(iid)
        picks.append((iid, "Code right, original wrong", pair))
    for _, iid, pair in strong:
        if iid not in used_ids and len(picks) < 6:
            used_ids.add(iid)
            picks.append((iid, "All right", pair))
    for _, iid, pair in losses:
        if iid not in used_ids and len(picks) < 8:
            used_ids.add(iid)
            picks.append((iid, "Original right, code wrong", pair))
    for _, iid, pair in strong:
        if iid not in used_ids and len(picks) < 8:
            used_ids.add(iid)
            picks.append((iid, "All right", pair))

    examples = []
    for k, (iid, tag, (hi_s, hi_e)) in enumerate(picks, 1):
        it, gd = items[iid], golds[iid]
        src_mp4 = mvb_data / it["inputs"]["original"]
        omp4 = out_dir / f"vid-{k:03d}-orig.mp4"
        opost = out_dir / f"vid-{k:03d}-orig-poster.webp"
        ow, oh = encode_video_mp4_and_poster(src_mp4, omp4, opost, max_w=640)

        replays, codes = [], []
        for m in MODELS:
            if iid not in enc_map[m]:
                continue
            rmp4_src, pys = enc_map[m][iid]
            rmp4 = out_dir / f"vid-{k:03d}-{m}.mp4"
            rpost = out_dir / f"vid-{k:03d}-{m}-poster.webp"
            rw, rh = encode_video_mp4_and_poster(rmp4_src, rmp4, rpost, max_w=480)
            replays.append({
                "by": DISPLAY[m],
                "media": [{
                    "t": "video",
                    "src": f"assets/examples/vid/{rmp4.name}",
                    "poster": f"assets/examples/vid/{rpost.name}",
                    "w": rw, "h": rh,
                    "cap": f"4DCode Blender replay ({DISPLAY[m]})",
                }],
            })
            # Prefer scene.py first
            pys_sorted = sorted(pys, key=lambda p: (0 if p.name == "scene.py" else 1, p.name))
            files = []
            for pf in pys_sorted[:2]:
                ex_txt, st = excerpt_text(pf.read_text(encoding="utf-8", errors="replace"), max_lines=60)
                files.append({"name": f"4D video program (Blender Python): {pf.name}", "stats": st, "text": ex_txt})
            codes.append({"by": DISPLAY[m], "files": files})

        ai = gd["answer_index"]
        gold_str = f"{chr(65 + ai)}. {it['choices'][ai]}"
        tname = it["task"].replace("_", " ")
        examples.append({
            "label": f"MVBench ({tname}) · {iid}",
            "tag": tag,
            "solver": DISPLAY[hi_s],
            "recon": DISPLAY[hi_e],
            "q": [{"k": "Benchmark", "v": f"MVBench ({tname}, 16 sampled frames for original input vs. 4D Blender program)"},
                  {"k": "Q", "v": it["question"]}],
            "choices": [str(c) for c in it["choices"]],
            "gold": gold_str,
            "orig": [{
                "t": "video",
                "src": f"assets/examples/vid/{omp4.name}",
                "poster": f"assets/examples/vid/{opost.name}",
                "w": ow, "h": oh,
                "cap": "original silent clip",
            }],
            "replays": replays,
            "episodes": [],
            "answers": make_answers_matrix(lambda s, inp, _iid=iid: sol_map[(s, inp)].get(_iid)),
            "code": codes,
        })
    return examples


def write_payload(comp: str, items: list[dict]) -> None:
    DATA_OUT.mkdir(parents=True, exist_ok=True)
    dst = DATA_OUT / f"{comp}.js"
    prefix = f"(window.OMNI_EXAMPLES = window.OMNI_EXAMPLES || {{}}).{comp} = "
    body = prefix + json.dumps(items, ensure_ascii=False, separators=(",", ":")) + ";\n"
    dst.write_text(body, encoding="utf-8")
    rel = str(dst.relative_to(PAGE))
    print(f"wrote {rel:32s}  {len(items):2d} items  {len(body)/1024:6.1f} KB")


def main() -> None:
    write_payload("img", build_image_examples())
    write_payload("tbl", build_table_examples())
    write_payload("scan", build_scan_examples())
    write_payload("aud", build_audio_examples())
    write_payload("vid", build_video_examples())


if __name__ == "__main__":
    main()
