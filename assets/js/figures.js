// OmniSyntax project page: animated versions of the paper's figures.
// Data comes from assets/figs/figs.js (generated from the figure PDFs by scripts/extract_figures.py).
// Each <figure data-anim> keeps its static image: it is shown without JavaScript, by default under
// prefers-reduced-motion, and whenever the reader presses "Static figure".
(function () {
  "use strict";
  var D = window.OMNI_FIGS;
  var reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var motion = !reduce;
  var hasIO = "IntersectionObserver" in window;

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return [].slice.call((ctx || document).querySelectorAll(sel)); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "text") n.textContent = v;
      else if (k === "cls") n.className = v;
      else if (k === "style") Object.keys(v).forEach(function (p) { n.style.setProperty(p, v[p]); });
      else n.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  // Panels wider than about 900 px also come as an 800 px variant (m.s), which is all a panel needs on
  // screen; the full file opens in the zoom viewer.
  function img(m, alt) {
    return el("img", { src: m.src, srcset: m.s ? m.s + " 800w, " + m.src + " " + m.w + "w" : null,
      sizes: m.s ? "(max-width: 720px) 50vw, 360px" : null,
      width: m.w, height: m.h, alt: alt || "", loading: "lazy", decoding: "async" });
  }
  function empty(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  /* ---------- timeline player shared by all figures ---------- */
  // steps: [{dur}], onStep(i) when a step starts, onEnd() after the last one.
  // It runs only while the figure is on screen, the tab is visible, the reader has not paused it
  // and the static figure is not selected.
  function Player(o) {
    this.o = o; this.steps = [{ dur: 1000 }]; this.i = 0; this.elapsed = 0; this.timer = null; this.last = 0;
    this.paused = !motion; this.vis = !hasIO; this.off = false; this.done = false;
  }
  Player.prototype.running = function () { return !this.paused && !this.done && this.vis && !this.off && !document.hidden; };
  Player.prototype.load = function (steps, at) {
    this.steps = steps; this.i = at || 0; this.elapsed = 0; this.done = false;
    this.o.onStep(this.i);
    this.refresh();
  };
  Player.prototype.tick = function () {
    this.timer = null;
    var now = Date.now();
    this.elapsed += Math.min(now - this.last, 250);
    this.last = now;
    while (!this.done && this.elapsed >= this.steps[this.i].dur) {
      this.elapsed -= this.steps[this.i].dur;
      if (this.i + 1 < this.steps.length) { this.i++; this.o.onStep(this.i); }
      else { this.elapsed = 0; this.o.onEnd(); break; }
    }
    this.refresh();
  };
  Player.prototype.refresh = function () {
    var self = this;
    if (self.running() && !self.timer) { self.last = Date.now(); self.timer = setTimeout(function () { self.tick(); }, 60); }
    else if (!self.running() && self.timer) { clearTimeout(self.timer); self.timer = null; }
    if (self.onState) self.onState(self);
  };

  /* ---------- figure wrapper: controls, static fallback, visibility ---------- */
  function enhance(fig, build) {
    var statics = [].slice.call(fig.children).filter(function (c) { return c.tagName.toLowerCase() === "a"; });
    var staticBox = el("div", { cls: "af-static" });
    var cap = [].slice.call(fig.children).filter(function (c) { return c.tagName.toLowerCase() === "figcaption"; })[0];
    fig.insertBefore(staticBox, statics[0] || cap || null);
    statics.forEach(function (a) { staticBox.appendChild(a); });

    var playBtn = el("button", { type: "button", cls: "af-btn af-play", "aria-label": "Pause animation" }, [el("span", { "aria-hidden": "true" })]);
    var staticBtn = el("button", { type: "button", cls: "af-btn af-toggle", "aria-pressed": "false" }, ["Static figure"]);
    var lead = el("div", { cls: "af-lead" }, [el("span", { cls: "af-kicker", text: "Animated figure" })]);
    var bar = el("div", { cls: "af-bar" }, [lead, el("div", { cls: "af-ctrl" }, [playBtn, staticBtn])]);
    var stage = el("div", { cls: "af-stage" });
    var box = el("div", { cls: "af-root" }, [bar, stage]);
    fig.insertBefore(box, staticBox);

    var comp = build(stage, lead, fig);
    var player = comp.player;
    if (!motion || comp.noPlay) playBtn.hidden = true;
    // Opening a panel in the zoom viewer pauses the figure, so it is unchanged afterwards.
    stage.addEventListener("click", function (e) {
      if (e.target && e.target.closest && e.target.closest("a[href]")) pauseFor(player);
    }, true);
    fig.classList.add("is-enhanced");

    function stopMedia() {
      $$("video, audio", box).forEach(function (m) { if (!m.paused) m.pause(); });
    }
    function setStatic(on) {
      if (on) stopMedia();
      staticBtn.setAttribute("aria-pressed", on ? "true" : "false");
      fig.classList.toggle("show-static", on);
      player.off = on;
      player.refresh();
    }
    staticBtn.addEventListener("click", function () { setStatic(staticBtn.getAttribute("aria-pressed") !== "true"); });
    playBtn.addEventListener("click", function () {
      player.paused = !player.paused;
      if (!player.paused && comp.resume) comp.resume();
      player.refresh();
    });
    player.onState = function (p) {
      var playing = !p.paused;
      playBtn.classList.toggle("paused", !playing);
      playBtn.setAttribute("aria-label", playing ? "Pause animation" : "Play animation");
      box.classList.toggle("is-paused", !p.running());
      if (comp.onState) comp.onState(p);
    };
    if (hasIO) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { player.vis = e.isIntersecting; });
        if (!player.vis) stopMedia();
        player.refresh();
      }, { rootMargin: "80px 0px", threshold: 0.05 }).observe(box);
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden) stopMedia(); player.refresh(); });
    setStatic(reduce);
    return comp;
  }

  // Manual navigation pauses the animation so the reader can look.
  function pauseFor(player) { player.paused = true; player.refresh(); }

  /* ---------- code with light syntax colouring and CSS typing (text stays intact) ---------- */
  var KW = /^(?:def|for|in|if|else|elif|return|import|from|as|while|continue|break|not|and|or|let|const|var|function|new|of|lambda|with|True|False|None)$/;
  var TOK = /(#.*$|\/\/.*$)|('(?:[^'\\]|\\.)*'?|"(?:[^"\\]|\\.)*"?)|(\b\d+(?:\.\d+)?\b|\.\d+\b)|([A-Za-z_][A-Za-z_0-9]*)/g;
  function colour(line) {
    var out = [], last = 0, m;
    TOK.lastIndex = 0;
    while ((m = TOK.exec(line))) {
      if (m.index > last) out.push(line.slice(last, m.index));
      if (m[1]) out.push(el("span", { cls: "t-c", text: m[1] }));
      else if (m[2]) out.push(el("span", { cls: "t-s", text: m[2] }));
      else if (m[3]) out.push(el("span", { cls: "t-n", text: m[3] }));
      else if (KW.test(m[4])) out.push(el("span", { cls: "t-k", text: m[4] }));
      else out.push(m[4]);
      last = TOK.lastIndex;
      if (m[0] === "") TOK.lastIndex++;
    }
    if (last < line.length) out.push(line.slice(last));
    return out;
  }
  function codeBlock(lines, cls) {
    var total = 0;
    var spans = lines.map(function (t) {
      var s = el("span", { cls: "ln" }, t ? colour(t) : [" "]);
      s._n = Math.max(1, t.length); total += s._n;
      return s;
    });
    var pre = el("pre", { cls: "af-code" + (cls ? " " + cls : ""), tabindex: "0" }, [el("code", null, spans)]);
    pre._dur = Math.max(1200, Math.min(3200, total * 11));
    var per = pre._dur / total, acc = 0;
    spans.forEach(function (s) {
      s.style.setProperty("--d", Math.round(acc * per) + "ms");
      s.style.setProperty("--t", Math.max(60, Math.round(s._n * per)) + "ms");
      s.style.setProperty("--n", String(s._n));
      acc += s._n;
    });
    return pre;
  }
  function typing(pre, on) {
    pre.classList.remove("typing");
    if (on) { void pre.offsetWidth; pre.classList.add("typing"); }
  }

  /* ---------- stage gating: elements with data-from="k" are shown from stage k on ---------- */
  function setStage(root, k, full) {
    root.classList.toggle("full", !!full);
    $$("[data-from]", root).forEach(function (n) {
      var f = parseInt(n.getAttribute("data-from"), 10);
      n.classList.toggle("on", !!full || k >= f);
      n.classList.toggle("now", !full && k === f);
    });
  }

  /* =====================================================================================
     Overview (method figure): HTML recreation of the 5-stage hourglass Figure 1
     ===================================================================================== */
  function buildOverview(stage, lead, fig) {
    var tpl = $("template.af-tpl", fig);
    if (!tpl || !tpl.content) throw new Error("overview template missing");
    stage.appendChild(tpl.content.cloneNode(true));
    var ov = $(".ov", stage);
    var cap = el("p", { cls: "af-caption" });
    stage.appendChild(cap);
    var CAPS = [
      "1. Raw Modalities: task-blind observations xₘ across audio, video, image or table, 3D scan, and robot scene.",
      "2. Encoder Eₘ: a coding agent equipped with modality-specific tools Tₘ in a sandbox.",
      "Iterative revision loop (step 1): Eₘ writes a code draft pₜ,",
      "Iterative revision loop (step 2): deterministic executor Rₘ renders x̂ₜ = Rₘ(pₜ),",
      "Iterative revision loop (step 3): Eₘ compares source xₘ against x̂ₜ,",
      "and revises pₜ across iterations until it accepts the draft or exhausts its budget.",
      "3. Code-as-a-Representation: frozen program pₘ* is verified by source-free replay and tokenized to z ∈ V* (inspectable, unified, universal).",
      "4. Decoder D: reads program tokens z together with query q to compute y = D(z, q) without raw media or renders.",
      "5. Tasks: outputs answers, temporal intervals, or closed-loop robot actions y.",
      "Overview of OmniSyntax: Raw Modalities → Encoder Eₘ → Code pₘ* (Inspectable · Unified · Universal) → Decoder D → Tasks."
    ];
    var DUR = [1700, 1600, 1100, 1100, 1100, 1500, 2400, 2200, 2000, 3800];
    var steps = DUR.map(function (d) { return { dur: d }; });
    var acts = $$("[data-s]", ov), dims = $$("[data-from]", ov);
    function show(i, full) {
      ov.classList.toggle("full", !!full);
      acts.forEach(function (n) {
        n.classList.toggle("is-act", !full && (" " + n.getAttribute("data-s") + " ").indexOf(" " + i + " ") >= 0);
      });
      dims.forEach(function (n) { n.classList.toggle("is-dim", !full && i < parseInt(n.getAttribute("data-from"), 10)); });
      cap.textContent = full ? CAPS[CAPS.length - 1] : CAPS[i];
    }
    var player = new Player({
      onStep: function (i) { show(i, false); },
      onEnd: function () { player.load(steps, 0); }
    });
    if (motion) player.load(steps, 0); else show(0, true);
    return { player: player };
  }

  /* =====================================================================================
     Modalities: one row per modality, source -> program -> replay
     ===================================================================================== */
  function stack(list, kind, label) {
    var cls = "mc-stack k-" + kind + (list.length > 1 ? " multi n" + list.length : "");
    var box = el("div", { cls: cls, style: { "--ar": (list[0].w / list[0].h).toFixed(4) } });
    list.forEach(function (m, k) {
      var f = el("figure", { cls: "mc-layer", style: { "--k": String(k), "--ar": (m.w / m.h).toFixed(4) } },
        [el("a", { href: m.src, tabindex: "-1" }, [img(m, label + (m.cap ? " (" + m.cap + ")" : ""))])]);
      if (m.cap) f.appendChild(el("figcaption", { text: m.cap }));
      box.appendChild(f);
    });
    if (kind === "spec") box.appendChild(el("span", { cls: "ph", "aria-hidden": "true" }));
    return box;
  }

  function buildModalities(stage, lead) {
    var items = D.modalities;
    var cur = 0;
    var head = el("div", { cls: "mods-head mods-head-3", "aria-hidden": "true" }, [
      el("span", { text: "Source" }),
      el("span", { text: "Code (excerpt)" }),
      el("span", { text: "Replay (no source)" })
    ]);
    var slot = el("div", { cls: "mods-slot" });
    var box = el("div", { cls: "mods mods-compact" }, [head, slot]);
    stage.appendChild(box);

    var articles = [], codes = [];
    items.forEach(function (m) {
      var code = codeBlock(m.code, "mc-code");
      codes.push(code);
      var art = el("article", { cls: "mr mr-single k-" + m.kind, "aria-label": m.name }, [
        el("div", { cls: "mr-pane orig", "data-from": "1" }, [stack(m.orig, m.kind, m.name + " source")]),
        el("div", { cls: "mr-pane prog", "data-from": "2" }, [
          el("p", { cls: "mr-lang" }, [m.lang, el("b", { text: m.size })]), code]),
        el("div", { cls: "mr-pane rep", "data-from": "3" }, [stack(m.rep, m.kind, m.name + " replay rendered from code without the source")])
      ]);
      articles.push(art);
    });

    var player = new Player({
      onStep: function (i) {
        setStage(box, i, i === 4);
        typing(codes[cur], i === 2);
      },
      onEnd: function () { show((cur + 1) % items.length, false); }
    });

    var tabBtns = items.map(function (m, idx) {
      var b = el("button", { type: "button", cls: "mods-tab", text: m.name });
      b.addEventListener("click", function () { pauseFor(player); show(idx, true); });
      return b;
    });
    lead.appendChild(el("div", { cls: "mods-tabs", role: "group", "aria-label": "Modality" }, tabBtns));

    function stepsFor(idx) {
      return [{ dur: 350 }, { dur: 950 }, { dur: codes[idx]._dur + 350 }, { dur: 1200 }, { dur: 3800 }];
    }
    function show(idx, manual) {
      cur = idx;
      tabBtns.forEach(function (b, j) {
        if (j === idx) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
      });
      empty(slot);
      slot.appendChild(articles[idx]);
      if (manual) {
        typing(codes[idx], false);
        setStage(box, 4, true);
      } else {
        player.load(stepsFor(idx), 0);
      }
    }
    if (motion) show(0, false); else show(0, true);
    return {
      player: player,
      resume: function () { show(cur, false); }
    };
  }

  /* =====================================================================================
     OmniRead (Figure 3): 3-panel interactive 4x4 encoder-decoder heatmap + Orig. + Means
     ===================================================================================== */
  function buildOmniread(stage) {
    var O = D.omniread;
    var hint = "Hover, focus, or tap any cell to inspect the encoder–decoder pair score.";
    var readout = el("p", { cls: "omx-readout", "aria-live": "polite", text: hint });
    var panelsBox = el("div", { cls: "omx-panels" });

    var symNode = function (sym) {
      if (sym === "S_single") return el("span", null, [el("i", { text: "S" }), el("sub", { text: "single" })]);
      if (sym === "S_fusion") return el("span", null, [el("i", { text: "S" }), el("sub", { text: "fusion" })]);
      return el("span", null, ["OmniRead ", el("i", { text: "S" })]);
    };

    O.panels.forEach(function (P, pIdx) {
      var hasOrig = !!P.orig;
      var vals = [];
      P.cells.forEach(function (r) { r.forEach(function (v) { vals.push(v); }); });
      if (hasOrig) P.orig.forEach(function (v) { if (v !== null) vals.push(v); });
      var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);

      var cols = (hasOrig ? ["Orig."] : []).concat(O.short).concat(["Mean"]);
      var headCells = [el("th", { scope: "col", cls: "omx-corner" }, [
        el("span", { cls: "omx-enc-h", text: "Enc →" }),
        el("span", { cls: "omx-dec-h", text: "Dec ↓" })
      ])].concat(cols.map(function (c, ci) {
        var isOrig = hasOrig && ci === 0, isMean = ci === cols.length - 1;
        var full = isOrig ? "Original media" : isMean ? "Decoder mean across encoders" : O.models[ci - (hasOrig ? 1 : 0)];
        return el("th", { scope: "col", cls: isOrig ? "is-orig" : isMean ? "is-mean" : null, title: full, text: c });
      }));

      var bodyRows = [];
      for (var r = 0; r < 5; r++) {
        var isMeanRow = r === 4;
        var rName = isMeanRow ? "Mean" : O.short[r];
        var rFull = isMeanRow ? "Encoder mean across decoders" : O.models[r];
        var tds = [el("th", { scope: "row", cls: isMeanRow ? "is-mean" : null, title: rFull, text: rName })];
        var best = isMeanRow ? Math.max.apply(null, P.col_means) : Math.max.apply(null, P.cells[r]);

        if (hasOrig) {
          if (isMeanRow) {
            tds.push(el("td", { cls: "is-orig is-empty" }));
          } else {
            var ov = P.orig[r];
            var oMsg = ov === null
              ? O.models[r] + " on original media (" + P.title.slice(4) + "): N/A — lacks native audio/video inputs for the full fusion track."
              : O.models[r] + " on original media (" + P.title.slice(4) + "): " + ov.toFixed(1) + " (only model able to ingest raw inputs across all five fusion benchmarks).";
            var ob = el("button", { type: "button", cls: "omx-cell" + (ov === null ? " na" : " orig"), "aria-label": oMsg,
              style: { "--k": String(pIdx * 6 + r) } },
              ov === null ? [el("span", { cls: "omx-num", text: "N/A" })]
                : [el("span", { cls: "omx-num", "data-v": ov.toFixed(1), text: ov.toFixed(1) })]);
            (function (m) {
              ["mouseenter", "focus", "click"].forEach(function (ev) { ob.addEventListener(ev, function () { readout.textContent = m; }); });
            })(oMsg);
            tds.push(el("td", { cls: "is-orig" }, [ob]));
          }
        }

        for (var c = 0; c < 4; c++) {
          var v = isMeanRow ? P.col_means[c] : P.cells[r][c];
          var isBest = Math.abs(v - best) < 1e-6;
          var t = (v - lo) / Math.max(hi - lo, 1e-6);
          var dark = !isMeanRow && t > 0.58;
          var msg = isMeanRow
            ? "Mean score of programs encoded by " + O.models[c] + " across all four decoders (" + P.title.slice(4) + "): " + v.toFixed(1) + "."
            : O.models[r] + " (decoder) reading programs encoded by " + O.models[c] + " (" + P.title.slice(4) + "): " + v.toFixed(1) + (isBest ? " — best encoder for this decoder." : ".");
          var btn = el("button", { type: "button",
            cls: "omx-cell" + (isMeanRow ? " mean" : "") + (isBest ? " best" : "") + (dark ? " dark" : ""),
            "aria-label": msg,
            style: isMeanRow ? { "--k": String(pIdx * 6 + r + c) }
              : { "--h": (0.12 + 0.78 * t).toFixed(3), "--k": String(pIdx * 6 + r + c) } },
            [el("span", { cls: "omx-num", "data-v": v.toFixed(1), text: v.toFixed(1) })]);
          (function (m) {
            ["mouseenter", "focus", "click"].forEach(function (ev) { btn.addEventListener(ev, function () { readout.textContent = m; }); });
          })(msg);
          tds.push(el("td", { cls: isMeanRow ? "is-mean" : null }, [btn]));
        }

        var mv = isMeanRow ? P.grand_mean : P.row_means[r];
        var mMsg = isMeanRow
          ? "Grand mean across all 16 encoder–decoder pairs (" + P.title.slice(4) + "): " + mv.toFixed(1) + "."
          : "Mean score of " + O.models[r] + " as decoder across all four encoders (" + P.title.slice(4) + "): " + mv.toFixed(1) + ".";
        var mBtn = el("button", { type: "button", cls: "omx-cell mean" + (isMeanRow ? " grand" : ""), "aria-label": mMsg,
          style: { "--k": String(pIdx * 6 + r + 5) } },
          [el("span", { cls: "omx-num", "data-v": mv.toFixed(1), text: mv.toFixed(1) })]);
        (function (m) {
          ["mouseenter", "focus", "click"].forEach(function (ev) { mBtn.addEventListener(ev, function () { readout.textContent = m; }); });
        })(mMsg);
        tds.push(el("td", { cls: "is-mean" }, [mBtn]));
        bodyRows.push(el("tr", { cls: isMeanRow ? "omx-mean-row" : null }, tds));
      }

      var card = el("section", { cls: "omx-card" + (P.key === "overall" ? " is-overall" : ""), "aria-label": P.title }, [
        el("h4", { cls: "omx-title" }, [P.title, " (", symNode(P.sym), ")"]),
        el("div", { cls: "omx-twrap" }, [
          el("table", { cls: "omx-table" }, [
            el("thead", null, [el("tr", null, headCells)]),
            el("tbody", null, bodyRows)
          ])
        ])
      ]);
      panelsBox.appendChild(card);
    });

    var wrap = el("div", { cls: "omx" }, [panelsBox, readout]);
    stage.appendChild(wrap);
    var nums = $$(".omx-num[data-v]", wrap);
    function settle() { nums.forEach(function (n) { n.textContent = n.getAttribute("data-v"); }); }
    function count() {
      var t0 = Date.now();
      (function frame() {
        var k = Math.min(1, (Date.now() - t0) / 1100), e = 1 - Math.pow(1 - k, 3);
        if (k >= 1) { settle(); return; }
        nums.forEach(function (n) { n.textContent = (parseFloat(n.getAttribute("data-v")) * e).toFixed(1); });
        setTimeout(frame, 30);
      })();
    }
    var player = new Player({
      onStep: function (i) { if (i === 1) { wrap.classList.add("on"); count(); } },
      onEnd: function () { player.done = true; }
    });
    if (motion) {
      nums.forEach(function (n) { n.textContent = "0.0"; });
      player.load([{ dur: 250 }, { dur: 1200 }], 0);
    } else {
      wrap.classList.add("on", "full");
      player.done = true;
    }
    return {
      player: player, noPlay: true,
      onState: function (p) {
        if (p.off && !p.done) { player.done = true; wrap.classList.add("on"); settle(); }
      }
    };
  }

  /* =====================================================================================
     Scores: heat grid whose bars grow in and numbers count up on first view
     ===================================================================================== */
  function buildScores(stage) {
    var S = D.scores;
    var vals = [];
    S.cells.forEach(function (r) { r.forEach(function (v) { if (v !== null) vals.push(v); }); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var hint = "Hover, focus or tap a cell to read its score.";
    var readout = el("p", { cls: "scx-readout", "aria-live": "polite", text: hint });
    var head = el("tr", null, [el("td", { cls: "scx-corner" })].concat(S.short.map(function (c, j) {
      return el("th", { scope: "col", cls: j === 3 ? "scx-orig" : null, title: S.cols[j], text: c });
    })));
    var body = S.cells.map(function (row, i) {
      var recon = row.slice(0, 3).filter(function (v) { return v !== null; });
      var best = Math.max.apply(null, recon);
      return el("tr", null, [el("th", { scope: "row", title: S.solvers[i], text: S.short[i] })].concat(row.map(function (v, j) {
        var msg, isBest = j < 3 && v === best;
        if (v === null) msg = S.solvers[i] + " on the original media: N/A, the solver cannot take the audio as input.";
        else if (j === 3) msg = S.solvers[i] + " on the original media: S = " + v.toFixed(1) + ".";
        else msg = S.solvers[i] + " reading programs written by " + S.cols[j] + ": S = " + v.toFixed(1) + (isBest ? ", the best reconstructor for this solver." : ".");
        var t = v === null ? 0 : (v - lo) / (hi - lo);
        var b = el("button", { type: "button", cls: "scx-cell" + (v === null ? " na" : "") + (isBest ? " best" : ""), "aria-label": msg,
          style: { "--v": v === null ? "0" : String(v), "--h": (0.1 + 0.55 * t).toFixed(3), "--k": String(i * 4 + j) } },
          v === null ? [el("span", { cls: "scx-num", text: "N/A" })]
            : [el("span", { cls: "scx-num", "data-v": v.toFixed(1), text: v.toFixed(1) }), el("span", { cls: "scx-bar", "aria-hidden": "true" })]);
        ["mouseenter", "focus", "click"].forEach(function (ev) { b.addEventListener(ev, function () { readout.textContent = msg; }); });
        return el("td", { cls: j === 3 ? "scx-orig" : null }, [b]);
      })));
    });
    var table = el("table", { cls: "scx-table" }, [
      el("caption", { cls: "sr-only", text: "OmniRead score S by solver (rows) and reconstructor (columns); Orig. is the same solver on the original media." }),
      el("thead", null, [head]), el("tbody", null, body)]);
    var wrap = el("div", { cls: "scx" }, [
      el("p", { cls: "scx-title" }, ["OmniRead score ", el("i", { text: "S" })]),
      el("div", { cls: "scx-grid" }, [el("span", { cls: "scx-ylab", "aria-hidden": "true", text: "Solver" }), table]),
      el("p", { cls: "scx-xlab", "aria-hidden": "true", text: "Reconstructor" }),
      readout]);
    stage.appendChild(wrap);
    var nums = $$(".scx-num[data-v]", wrap);
    function settle() { nums.forEach(function (n) { n.textContent = n.getAttribute("data-v"); }); }
    function count() {
      var t0 = Date.now();
      (function frame() {
        var k = Math.min(1, (Date.now() - t0) / 1300), e = 1 - Math.pow(1 - k, 3);
        if (k >= 1) { settle(); return; }
        nums.forEach(function (n) { n.textContent = (parseFloat(n.getAttribute("data-v")) * e).toFixed(1); });
        setTimeout(frame, 30);
      })();
    }
    var player = new Player({
      onStep: function (i) { if (i === 1) { wrap.classList.add("on"); count(); } },
      onEnd: function () { player.done = true; }
    });
    if (motion) {
      nums.forEach(function (n) { n.textContent = "0.0"; });
      player.load([{ dur: 350 }, { dur: 1500 }], 0);
    } else {
      wrap.classList.add("on", "full");
      player.done = true;
    }
    return {
      player: player, noPlay: true,
      onState: function (p) {
        // If the reader switches to the static figure mid-way, the animated grid is complete when they come back.
        if (p.off && !p.done) { player.done = true; wrap.classList.add("on"); settle(); }
      }
    };
  }

  /* =====================================================================================
     Benchmark example panels (AVI, AV, IT, I3D, IR and MMSI-Bench figures)
     ===================================================================================== */
  var STEP_NAMES = ["Question", "Original", "Program", "Replay", "Answers"];
  var CHUNK = { mmsi: 4, it: 8 };

  function chunks(list, n) {
    var out = [];
    for (var i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
    return out;
  }

  function mediaRow(label, cells, role, capsFrom, k0) {
    var strip = el("div", { cls: "bp-strip" });
    cells.forEach(function (c, k) {
      var cap = c.cap || (capsFrom && capsFrom[k] ? capsFrom[k].cap : "");
      var f = el("figure", { cls: "bp-cell" + (c.kind === "spec" ? " spec" : "") + (c.gold ? " gold" : ""),
        style: { "--ar": (c.w / c.h).toFixed(4), "--k": String(k0 + k) } },
        [el("a", { href: c.src, tabindex: "-1" }, [img(c, label + (cap ? ", " + cap : ""))])]);
      if (c.kind === "spec") f.appendChild(el("span", { cls: "ph", "aria-hidden": "true" }));
      if (cap) f.appendChild(el("figcaption", { text: cap }));
      strip.appendChild(f);
    });
    return el("div", { cls: "bp-row " + role, "data-from": role === "orig" ? "2" : "4" },
      [el("span", { cls: "bp-rlab", text: label }), strip]);
  }

  function qaBlock(it) {
    var box = el("div", { cls: "bp-q", "data-from": "1" }, [el("h5", { text: "Question" })]);
    it.qa.forEach(function (p) {
      box.appendChild(el("p", null, [p.k ? el("b", { text: p.k + ": " }) : null, p.v, p.note ? el("span", { cls: "bp-note", text: " (" + p.note + ")" }) : null]));
    });
    if (it.passages && it.passages.length) {
      var ps = el("div", { cls: "bp-passages", tabindex: "0", role: "region", "aria-label": "Text passages, given verbatim" });
      it.passages.forEach(function (p) { ps.appendChild(el("p", null, [el("b", { text: p.t + " " }), p.v])); });
      box.appendChild(el("h5", { text: "Text passages (" + it.passages.length + ", verbatim)" }));
      box.appendChild(ps);
    }
    return box;
  }

  function track(iv, tl, gold) {
    var t = el("span", { cls: "bp-tl", "aria-hidden": "true" });
    var pct = function (x) { return (x / tl.max * 100).toFixed(2) + "%"; };
    t.appendChild(el("i", { cls: "g", style: { left: pct(tl.gold[0]), width: pct(tl.gold[1] - tl.gold[0]) } }));
    if (iv && !gold) t.appendChild(el("i", { cls: "p", style: { left: pct(iv[0]), width: pct(iv[1] - iv[0]) } }));
    return t;
  }

  function answersBlock(it) {
    var A = it.answers, tl = A.timeline;
    var rows = A.rows.map(function (r, k) {
      var mark = r.ok === false ? "✗" : r.ok ? "✓" : "";
      var cells = [el("th", { scope: "row", text: r.label }), el("td", { cls: "bp-a" + (r.ok === false ? " bad" : "") }, [r.a])];
      if (tl) cells.push(el("td", { cls: "bp-tlc" }, [track(r.iv, tl, false)]));
      cells.push(el("td", { cls: "bp-mk" + (r.ok === false ? " bad" : " ok") }, [
        el("span", { "aria-hidden": "true", text: mark }), el("span", { cls: "sr-only", text: r.ok === false ? "wrong" : r.ok ? "correct" : "" })]));
      return el("tr", { cls: r.cls === "code" ? "is-code" : null, "data-from": "5", style: { "--k": String(k) } }, cells);
    });
    var g = [el("th", { scope: "row", text: "Gold" }), el("td", { cls: "bp-a" }, [A.gold])];
    if (tl) g.push(el("td", { cls: "bp-tlc" }, [track(null, tl, true)]));
    g.push(el("td"));
    rows.push(el("tr", { cls: "bp-gold", "data-from": "5", style: { "--k": String(A.rows.length) } }, g));
    return el("div", { cls: "bp-ans" }, [el("h5", { text: A.head }), el("table", null, [el("tbody", null, rows)]),
      tl ? el("p", { cls: "bp-legend", "aria-hidden": "true" }, [el("i", { cls: "p" }), "predicted moment ", el("i", { cls: "g" }), "gold moment, on the 0\u2013" + tl.max + " s timeline"]) : null]);
  }

  function tableBlock(it) {
    var T = it.table;
    var head = el("tr", null, T.head.map(function (h) { return el("th", { scope: "col", text: h }); }));
    var body = T.rows.map(function (r, i) {
      return el("tr", { cls: T.tint.indexOf(i) >= 0 ? "tint" : null }, r.map(function (c) { return el("td", { text: c }); }));
    });
    return el("div", { cls: "bp-tablepair" }, [
      el("div", { cls: "bp-tbl", "data-from": "2" }, [el("p", { cls: "bp-sub", text: "Table " + T.note }),
        el("div", { cls: "bp-tblscroll", tabindex: "0", role: "region", "aria-label": "Table cells" },
          [el("table", null, [el("thead", null, [head]), el("tbody", null, body)])])]),
      el("figure", { cls: "bp-tblrep", "data-from": "4" }, [el("p", { cls: "bp-sub", text: "Replay of the table program" }),
        el("a", { href: T.replay.src, tabindex: "-1" }, [img(T.replay, "Replay of the table program")])])
    ]);
  }

  // Playable media of the same item (original clip, replay renders, recordings); never autoplayed.
  function clipsBlock(clips) {
    return el("div", { cls: "bp-clips" }, clips.map(function (c) {
      var m = c.kind === "audio"
        ? el("audio", { controls: true, preload: "none", src: c.src })
        : el("video", { controls: true, preload: "none", playsinline: true, poster: c.poster, width: c.w, height: c.h, src: c.src });
      return el("figure", { cls: "bp-clip " + c.kind, "data-from": String(c.step), style: c.w ? { "--ar": (c.w / c.h).toFixed(4) } : null },
        [m, el("figcaption", { text: c.label })]);
    }));
  }

  function buildItem(key, it) {
    var p = el("div", { cls: "bp bp-" + key });
    if (it.head) p.appendChild(el("p", { cls: "bp-headline", text: it.head }));
    var media = el("div", { cls: "bp-media" });
    var orig = it.media[0].cells, rep = it.media[1] ? it.media[1].cells : [];
    var size = CHUNK[key] || orig.length;
    var rc = chunks(rep, size), k0 = 0;
    chunks(orig, size).forEach(function (c, i) {
      media.appendChild(mediaRow("Original", c, "orig", null, k0));
      if (rc[i]) media.appendChild(mediaRow("Replay", rc[i], "rep", c, k0));
      k0 += c.length;
    });
    p.appendChild(media);
    if (it.clips && it.clips.length) p.appendChild(clipsBlock(it.clips));
    if (it.titles) p.appendChild(el("p", { cls: "bp-sub bp-titles", "data-from": "2", text: "Image titles: " + it.titles }));
    if (it.table) p.appendChild(tableBlock(it));
    var code = codeBlock(it.program.lines);
    p.appendChild(el("div", { cls: "bp-cols" }, [
      qaBlock(it),
      el("div", { cls: "bp-code", "data-from": "3" }, [el("h5", null, [it.program.lang + " ", el("b", { text: it.program.size })]), code]),
      answersBlock(it)]));
    p._code = code;
    return p;
  }

  function buildBench(stage, lead, key) {
    var items = D.bench[key].items;
    var cur = 0, panel = null;
    var player = new Player({
      onStep: function (k) { stageTo(k, false); },
      onEnd: function () { show((cur + 1) % items.length, 0, false); }
    });
    var itemBtns = items.map(function (it, i) {
      var b = el("button", { type: "button", cls: "bp-item", text: String(i + 1), "aria-label": "Example " + (i + 1) + " of " + items.length });
      b.addEventListener("click", function () { pauseFor(player); show(i, 5, true); });
      return b;
    });
    var stepBtns = STEP_NAMES.map(function (name, k) {
      var b = el("button", { type: "button", cls: "bp-step", text: name });
      b.addEventListener("click", function () { pauseFor(player); stageTo(k + 1, true); });
      return b;
    });
    if (items.length > 1) lead.appendChild(el("span", { cls: "bp-items", role: "group", "aria-label": "Examples" }, [el("span", { cls: "bp-items-l", text: "Example" })].concat(itemBtns)));
    var slot = el("div", { cls: "bp-slot" });
    stage.appendChild(el("div", { cls: "bp-steps", role: "group", "aria-label": "Show the figure up to" }, stepBtns));
    stage.appendChild(slot);

    function durations() {
      return [{ dur: 300 }, { dur: 1700 }, { dur: 2400 }, { dur: panel._code._dur + 600 }, { dur: 2100 },
        { dur: 420 * (items[cur].answers.rows.length + 1) + 900 }, { dur: 4800 }];
    }
    function stageTo(k, manual) {
      setStage(panel, k, false);
      panel.classList.toggle("manual", !!manual);
      typing(panel._code, !manual && k === 3);
      stepBtns.forEach(function (b, j) {
        if (j === Math.min(k, 5) - 1) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      });
    }
    function show(i, k, manual) {
      cur = i;
      itemBtns.forEach(function (b, j) { if (j === i) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
      panel = buildItem(key, items[i]);
      empty(slot);
      slot.appendChild(panel);
      if (manual) stageTo(k, true);
      else player.load(durations(), k);
    }
    slot.addEventListener("play", function () { pauseFor(player); }, true);
    if (motion) show(0, 0, false); else show(0, 5, true);
    return {
      player: player,
      // Resuming after manual navigation restarts the shown example from its question.
      resume: function () { if (panel.classList.contains("manual")) show(cur, 0, false); }
    };
  }

  /* ---------- wire up ---------- */
  if (!D) return;
  $$("figure[data-anim]:not(.is-enhanced)").forEach(function (fig) {
    var kind = fig.getAttribute("data-anim");
    var build = null;
    if (kind === "overview") build = buildOverview;
    else if (kind === "modalities" && D.modalities) build = buildModalities;
    else if (kind === "omniread" && D.omniread) build = buildOmniread;
    else if (kind === "scores" && D.scores) build = buildScores;
    else if (kind.indexOf("bench:") === 0 && D.bench && D.bench[kind.slice(6)]) {
      build = function (s, l) { return buildBench(s, l, kind.slice(6)); };
    }
    if (!build) return;
    try { enhance(fig, build); }
    catch (err) {
      // Any failure leaves the static figure in place.
      fig.classList.remove("is-enhanced", "show-static");
      var r = $(".af-root", fig);
      if (r) r.parentNode.removeChild(r);
      if (window.console) console.error(err);
    }
  });
})();
