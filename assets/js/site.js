// OmniSyntax project page: hero showcase, scroll reveal, count-up,
// tabs, example viewer and BibTeX copy. Vanilla JS; no dependencies.
(function () {
  "use strict";
  var root = document.documentElement;
  var state = {}; // example viewer state per component, used by the tab code below
  var loading = {}; // example data files being loaded, per component
  root.classList.remove("no-js");
  root.classList.add("js");

  var reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var motion = !reduce;
  var hasIO = "IntersectionObserver" in window;
  if (motion) root.classList.add("motion");

  var raf = window.requestAnimationFrame
    ? function (f) { return window.requestAnimationFrame(f); }
    : function (f) { return setTimeout(function () { f(Date.now()); }, 16); };
  var caf = window.cancelAnimationFrame
    ? function (id) { window.cancelAnimationFrame(id); }
    : function (id) { clearTimeout(id); };

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $$(sel, ctx) { return [].slice.call((ctx || document).querySelectorAll(sel)); }
  function isVideo(n) { return !!n && n.tagName.toLowerCase() === "video"; }
  function play(v) {
    try { var p = v.play(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* autoplay refused */ }
  }

  // Images wider than about 900 px also come as an 800 px variant (m.s); the full file is the zoom target.
  function srcset(m) { return m.s ? m.s + " 800w, " + m.src + " " + m.w + "w" : null; }

  /* ---------- small DOM helper ---------- */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "text") n.textContent = v;
      else if (k === "cls") n.className = v;
      else n.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }

  /* ---------- scroll progress ---------- */
  var bar = $(".scroll-progress");
  var ticking = false;
  function onScroll() {
    ticking = false;
    var max = root.scrollHeight - innerHeight;
    if (bar) bar.style.transform = "scaleX(" + (max > 0 ? Math.min(1, scrollY / max) : 0) + ")";
  }
  addEventListener("scroll", function () { if (!ticking) { ticking = true; raf(onScroll); } }, { passive: true });
  onScroll();

  /* ---------- active chapter link ---------- */
  var links = $$(".chapter-links a");
  if (hasIO && links.length) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var chapterIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var a = byId[e.target.id];
        if (!a) return;
        links.forEach(function (l) { l.removeAttribute("aria-current"); });
        a.setAttribute("aria-current", "true");
        var box = a.parentNode;
        if (a.offsetLeft < box.scrollLeft || a.offsetLeft + a.offsetWidth > box.scrollLeft + box.clientWidth) {
          box.scrollTo({ left: a.offsetLeft - 16, behavior: motion ? "smooth" : "auto" });
        }
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    Object.keys(byId).forEach(function (id) {
      var t = document.getElementById(id);
      if (t) chapterIO.observe(t);
    });
  }

  /* ---------- scroll reveal ---------- */
  if (motion && hasIO) {
    var revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add("is-in");
        revealIO.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0 });
    $$(".section-head, .contribution, .four-card, .paper-intro .shell, .pipeline, .figure, .equation, .card, h3.sub, " +
       ".table-wrap, .task, .table-note, .tablist, .finding, .ablation, .citation-code").forEach(function (n) {
      if (n.closest(".hero, .tabpanel, .num-fold, .reveal")) return;
      var p = n.parentNode;
      var k = p._reveals = (p._reveals || 0) + 1;
      if (k > 1) n.style.setProperty("--d", Math.min(k - 1, 5) * 90 + "ms");
      n.classList.add("reveal");
      revealIO.observe(n);
    });
  }

  /* ---------- count-up numbers ---------- */
  function decimals(s) { return (s.split(".")[1] || "").length; }
  function countUp(n) {
    var target = n.getAttribute("data-to");
    var to = parseFloat(target), dec = decimals(target);
    var t0 = Date.now(), dur = 1400;
    (function frame() {
      var k = Math.min(1, (Date.now() - t0) / dur);
      n.textContent = k < 1 ? (to * (1 - Math.pow(1 - k, 3))).toFixed(dec) : target;
      if (k < 1) raf(frame);
    })();
  }
  if (motion && hasIO) {
    var countIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        countIO.unobserve(e.target);
        setTimeout(function () { countUp(e.target); }, 250);
      });
    }, { rootMargin: "0px 0px -12% 0px" });
    $$(".count[data-to]").forEach(function (n) {
      n.textContent = (0).toFixed(decimals(n.getAttribute("data-to")));
      countIO.observe(n);
    });
  }

  /* ---------- off-screen media ---------- */
  // Example videos pause when they leave the viewport; the hero showcase manages its own clips.
  var mediaIO = hasIO ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (!e.isIntersecting && !e.target.paused) e.target.pause(); });
  }) : null;

  /* ---------- hero showcase: original -> program -> replay ---------- */
  (function showcase() {
    var box = document.getElementById("showcase");
    var data = document.getElementById("showcase-data");
    if (!box || !data) return;
    var scenes;
    try { scenes = JSON.parse(data.textContent); } catch (e) { return; }
    if (!scenes || !scenes.length) return;

    var label = $(".sc-label", box), nav = $(".sc-nav", box), toggle = $(".sc-toggle", box);
    var origMedia = $(".sc-orig .sc-media", box);
    var repPane = $(".sc-rep", box), repLayer = $(".sc-rep .layer", box);
    var lang = $(".sc-code .sc-lang", box), pre = $(".sc-pre", box), codeEl = $(".sc-pre code", box);
    var progress = $(".sc-progress span", box);
    var backdrops = $$(".hero-backdrop .bd");
    if (!label || !nav || !origMedia || !repPane || !repLayer || !codeEl) return;

    var T_INTRO = 800, T_TYPE = 2600, T_EXEC = 650, T_HOLD = 3800;
    var T_REVEAL = T_INTRO + T_TYPE + T_EXEC, TOTAL = T_REVEAL + T_HOLD;
    var cur = -1, elapsed = 0, last = 0, timer = null, pending = null;
    var paused = !motion, visible = true, revealed = true, repNode = null;
    var lines = [], typed = -1, total = 0, bd = 0;

    function mediaNode(m, alt) {
      if (m.t === "video") {
        var v = el("video", { src: m.src, poster: m.poster, width: m.w, height: m.h, muted: true, loop: true, playsinline: true,
          preload: motion ? "auto" : "none", controls: !motion, "aria-label": alt });
        v.muted = true; // the property, not only the attribute, allows muted autoplay
        return v;
      }
      return el("img", { src: m.src, srcset: srcset(m), sizes: m.s ? "(max-width: 720px) 90vw, 400px" : null, // as the first scene in index.html
        width: m.w, height: m.h, alt: alt, decoding: "async" });
    }
    function running() { return !paused && visible && !document.hidden; }
    function syncVideos() { $$("video", box).forEach(function (v) { if (running()) play(v); else v.pause(); }); }

    function swapOriginal(node) {
      var old = $$(".layer", origMedia);
      var layer = el("div", { cls: "layer out" }, [node]);
      origMedia.appendChild(layer);
      raf(function () { raf(function () {
        layer.classList.remove("out");
        old.forEach(function (o) { o.classList.add("out"); });
      }); });
      setTimeout(function () {
        old.forEach(function (o) {
          $$("video", o).forEach(function (v) { v.pause(); });
          if (o.parentNode) o.parentNode.removeChild(o);
        });
      }, 750);
      if (running() && isVideo(node)) play(node);
    }

    function setBackdrop(s) {
      if (backdrops.length < 2) return;
      bd = 1 - bd;
      backdrops[bd].style.backgroundImage = "url(\"" + (s.orig.poster || s.orig.s || s.orig.src) + "\")";
      backdrops[bd].classList.add("on");
      backdrops[1 - bd].classList.remove("on");
    }

    function buildCode(s, full) {
      lines = s.code.map(function (t) {
        return el("span", { cls: /^\s*(\/\/|#)/.test(t) ? "ln cmt" : "ln", text: full ? t : "" });
      });
      total = s.code.reduce(function (n, t) { return n + t.length; }, 0);
      typed = full ? total : 0;
      codeEl.replaceChildren.apply(codeEl, lines);
      codeEl.classList.remove("out");
      if (pre) pre.scrollTop = 0;
      if (pre) pre.setAttribute("aria-label", s.file + " (excerpt)");
    }

    function typeTo(frac) {
      var code = scenes[cur].code;
      var want = Math.min(total, Math.round(frac * total));
      if (want === typed) return;
      typed = want;
      var left = want, caretPlaced = false;
      code.forEach(function (t, i) {
        var n = Math.max(0, Math.min(t.length, left));
        left -= t.length;
        if (lines[i].textContent.length !== n) lines[i].textContent = t.slice(0, n);
        var caret = !caretPlaced && n < t.length;
        if (caret) { caretPlaced = true; follow(i); }
        lines[i].classList.toggle("typing", caret);
      });
    }

    // Keep the line being typed in view when the code pane is shorter than the excerpt (narrow screens).
    function follow(i) {
      if (!pre) return;
      var h = lines[0].offsetHeight || 0, room = pre.clientHeight || 0;
      if (!h || !room) return;
      var want = Math.max(0, (i + 2) * h - room + 24);
      if (want > pre.scrollTop) pre.scrollTop = want;
    }

    function reveal() {
      revealed = true;
      if (repNode && repLayer.firstChild !== repNode) repLayer.replaceChildren(repNode);
      if (isVideo(repNode) && running()) play(repNode);
      raf(function () {
        repPane.classList.add("revealed");
        repPane.classList.remove("scanning");
        if (motion) raf(function () { repPane.classList.add("scanning"); });
      });
    }

    function setProgress() {
      if (progress) progress.style.transform = "scaleX(" + Math.min(1, elapsed / TOTAL).toFixed(4) + ")";
    }

    function cancelPending() { if (pending) { clearTimeout(pending); pending = null; } }

    function show(i, full) {
      var s = scenes[i], first = cur === -1;
      cur = i;
      cancelPending();
      label.textContent = s.mod + " · " + s.task + " · " + s.by;
      if (lang) lang.textContent = s.lang;
      dots.forEach(function (d, k) { if (k === i) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current"); });
      var img = $("img", origMedia);
      if (!(first && img && img.getAttribute("src") === s.orig.src)) swapOriginal(mediaNode(s.orig, "Original input: " + s.task));
      setBackdrop(s);
      repNode = mediaNode(s.rep, "Replay rendered from the program without the source: " + s.task);
      if (full) {
        elapsed = T_REVEAL;
        buildCode(s, true);
        reveal();
      } else {
        elapsed = 0;
        revealed = false;
        lines = []; total = 0; typed = -1;
        repPane.classList.remove("revealed");
        repPane.classList.remove("scanning");
        codeEl.classList.add("out");
        pending = setTimeout(function () { pending = null; buildCode(s, false); }, 300);
      }
      setProgress();
    }

    function step() {
      if (elapsed >= TOTAL) { show((cur + 1) % scenes.length, false); return; }
      if (elapsed >= T_INTRO && lines.length) typeTo(Math.min(1, (elapsed - T_INTRO) / T_TYPE));
      if (elapsed >= T_REVEAL && !revealed) { typeTo(1); reveal(); }
      setProgress();
    }

    function tick() {
      timer = null;
      var now = Date.now();
      elapsed += Math.min(now - last, 250);
      last = now;
      step();
      if (running()) timer = setTimeout(tick, 40);
    }
    function refresh() {
      syncVideos();
      if (running() && !timer) { last = Date.now(); timer = setTimeout(tick, 40); }
      else if (!running() && timer) { clearTimeout(timer); timer = null; }
    }

    var dots = scenes.map(function (s, k) {
      var b = el("button", { type: "button", "aria-label": "Show example " + (k + 1) + ": " + s.mod + ", " + s.task });
      b.addEventListener("click", function () { show(k, paused); refresh(); });
      nav.appendChild(b);
      return b;
    });

    function setPaused(p) {
      paused = p;
      if (toggle) {
        toggle.classList.toggle("paused", p);
        toggle.setAttribute("aria-label", p ? "Play animation" : "Pause animation");
      }
      label.setAttribute("aria-live", p ? "polite" : "off");
      if (p && cur >= 0 && !revealed) {
        // A paused showcase is never left half-typed.
        cancelPending();
        buildCode(scenes[cur], true);
        reveal();
        elapsed = T_REVEAL;
        setProgress();
      }
      refresh();
    }

    if (motion) {
      if (toggle) {
        toggle.hidden = false;
        toggle.addEventListener("click", function () { setPaused(!paused); });
      }
      label.setAttribute("aria-live", "off");
      show(0, false);
    } else {
      show(0, true);
    }

    if (hasIO) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { visible = e.isIntersecting; });
        refresh();
      }, { threshold: 0.15 }).observe(box);
    }
    document.addEventListener("visibilitychange", refresh);
    refresh();
  })();

  /* ---------- tabs ---------- */
  var tabSelectors = {};
  $$("[role=tablist]").forEach(function (list) {
    var tabs = $$("[role=tab]", list);
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        if (!on && !panel.hidden) $$("video, audio", panel).forEach(function (m) { m.pause(); });
        panel.hidden = !on;
        var exp = panel.classList.contains("ex-panel") ? panel : $(".ex-panel", panel);
        if (on && exp) renderPanel(exp);
      });
      if (focus) tab.focus();
    }
    tabs.forEach(function (t, i) {
      t.addEventListener("click", function () { select(t, false); });
      t.addEventListener("keydown", function (e) {
        var j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
        if (j === null) return;
        e.preventDefault();
        select(tabs[(j + tabs.length) % tabs.length], true);
      });
      if (t.dataset.comp) tabSelectors[t.dataset.comp] = function () { select(t, false); };
    });
    select(tabs[0], false);
  });

  // Links such as the finding cards can open a given example tab.
  $$("a[data-tab]").forEach(function (a) {
    a.addEventListener("click", function () {
      var f = tabSelectors[a.dataset.tab];
      if (f) f();
    });
  });

  /* ---------- example viewer ---------- */
  var codeIO = motion && hasIO ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      e.target.classList.add("is-in");
      codeIO.unobserve(e.target);
    });
  }, { rootMargin: "0px 0px -6% 0px" }) : null;

  // Code excerpts are built line by line so they can be revealed with a short stagger.
  function codeBlock(text) {
    var spans = text.split("\n").map(function (t, k) {
      var s = el("span", { cls: /^\s*(\/\/|#)/.test(t) ? "cl cmt" : "cl", text: t });
      if (k) s.style.setProperty("--k", String(Math.min(k, 40)));
      return s;
    });
    var pre = el("pre", { tabindex: "0" }, [el("code", null, spans)]);
    if (codeIO) codeIO.observe(pre); else pre.classList.add("is-in");
    return pre;
  }

  // Media items are packed compactly; clicking any image still opens the full-resolution file via zoom.js.
  function mediaNode(m) {
    var isWide = m.t === "table" || m.t === "pre";
    var fig = el("figure", { cls: isWide ? "wide" : ("m-" + m.t) });
    if (m.t === "img") {
      var im = el("img", { src: m.src, width: m.w, height: m.h, loading: "lazy", decoding: "async", alt: m.cap || "example image" });
      fig.appendChild(el("a", { href: m.src }, [im]));
    } else if (m.t === "video") {
      var v = el("video", { src: m.src, poster: m.poster, width: m.w, height: m.h, controls: true, preload: "none", playsinline: true, "aria-label": m.cap || "example video" });
      if (mediaIO) mediaIO.observe(v);
      fig.appendChild(v);
    } else if (m.t === "audio") {
      fig.appendChild(el("audio", { src: m.src, controls: true, preload: "none", "aria-label": m.cap || "example audio" }));
    } else if (m.t === "table") {
      var tb = el("table");
      m.rows.forEach(function (r) {
        tb.appendChild(el("tr", null, r.map(function (c) { return el(c[0] === "th" ? "th" : "td", { text: c[1] }); })));
      });
      fig.appendChild(el("div", { cls: "ex-tbl", tabindex: "0", role: "region", "aria-label": m.cap || "table" }, [tb]));
    } else if (m.t === "pre") {
      fig.appendChild(el("pre", { cls: "ex-pre", tabindex: "0", text: m.text }));
    }
    if (m.cap) fig.appendChild(el("figcaption", { text: m.cap }));
    return fig;
  }

  // Compact media packing: pair query image beside video/audio (AVI), stack spectrogram/video+audio tightly (AV, Audio),
  // and use 4- or 5-column thumbnail strips for multi-image sets (I3D, ScanQA, IT, IR) instead of one giant item per row.
  function mediaGrid(list, comp) {
    var imgs = list.filter(function (m) { return m.t === "img"; });
    var avs = list.filter(function (m) { return m.t === "video" || m.t === "audio"; });
    var hasVid = list.some(function (m) { return m.t === "video"; });
    var rest = list.filter(function (m) { return m.t !== "img" && m.t !== "video" && m.t !== "audio"; });
    if (imgs.length === 1 && hasVid && !rest.length) {
      return el("div", { cls: "ex-media pair-iv" }, [
        mediaNode(imgs[0]),
        el("div", { cls: "ex-av-stack" }, avs.map(mediaNode))
      ]);
    }
    if (imgs.length <= 1 && avs.length >= 1 && !hasVid && !rest.length) {
      return el("div", { cls: "ex-media av-only" }, list.map(mediaNode));
    }
    if (imgs.length === 0 && avs.length >= 1 && !rest.length) {
      return el("div", { cls: "ex-media av-only" }, avs.map(mediaNode));
    }
    var n = imgs.length;
    var cols = n <= 1 ? 1 : n === 2 ? 2 : n === 3 ? 3 : (n === 5 && comp === "ir") ? 5 : 4;
    var cls = "ex-media c" + cols + (n >= 6 ? " dense" : "");
    return el("div", { cls: cls }, list.map(mediaNode));
  }

  function pauseIn(node) {
    $$("video, audio", node).forEach(function (m) { m.pause(); if (mediaIO && isVideo(m)) mediaIO.unobserve(m); });
  }

  // Pill buttons that switch what one slot shows (reconstructor of the replay, or episode recording).
  function switcher(label, names, onPick, start) {
    var btns = names.map(function (n, k) {
      var b = el("button", { type: "button", "aria-pressed": k === start ? "true" : "false", text: n });
      b.addEventListener("click", function () {
        btns.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        onPick(k);
      });
      return b;
    });
    return el("div", { cls: "ex-by", role: "group", "aria-label": label }, [el("span", { cls: "ex-by-l", text: label })].concat(btns));
  }

  function answersTable(ans) {
    var head = el("tr", null, [el("th", { scope: "col", text: "Decoder ↓ / input →" })].concat(ans.cols.map(function (c) { return el("th", { scope: "col", text: c }); })));
    var body = ans.rows.map(function (r) {
      return el("tr", null, [el("th", { scope: "row", text: r.solver })].concat(r.cells.map(function (c) {
        if (c.ok === null || c.ok === undefined) {
          return el("td", { cls: "na", text: c.a === "N/A" ? "N/A (no raw audio)" : "—" });
        }
        return el("td", { cls: c.ok ? "ok" : "bad" }, [
          el("span", { cls: "mk", "aria-label": c.ok ? "correct" : "wrong", text: c.ok ? "✓" : "✗" }),
          c.a || (c.ok ? "" : "(no answer)"),
          c.m ? el("span", { cls: "met", text: c.m }) : null
        ]);
      })));
    });
    return el("div", { cls: "table-wrap", role: "region", tabindex: "0", "aria-label": "Answers" }, [el("table", null, [el("thead", null, [head]), el("tbody", null, body)])]);
  }

  /* ---------- I3D: interactive 3D views ---------- */
  // Items with `view3d` show each reconstructor's Blender replay (the GLB its replayed scene program exports) as a
  // draggable WebGL view (assets/js/scene3d.js, loaded on first use). The original input stays as fixed images. The
  // fixed replay projections it replaces (media marked `v3d`) come back whenever WebGL, the script or a file is
  // unavailable.
  var webgl = null;
  function hasWebGL() {
    if (webgl === null) {
      webgl = false;
      try {
        var c = document.createElement("canvas");
        var g = c.getContext && (c.getContext("webgl") || c.getContext("experimental-webgl"));
        if (g) {
          webgl = true;
          var x = g.getExtension("WEBGL_lose_context");
          if (x) x.loseContext(); // the probe gives its context back at once
        }
      } catch (e) { webgl = false; }
    }
    return webgl && typeof window.fetch === "function";
  }
  var scene3dWaiting = null;
  function withScene3d(cb) {
    if (window.OmniScene3D) { cb(window.OmniScene3D); return; }
    if (scene3dWaiting) { scene3dWaiting.push(cb); return; }
    scene3dWaiting = [cb];
    var s = document.createElement("script");
    s.src = "assets/js/scene3d.js?v=20261222b";
    s.async = true;
    var finish = function () {
      var cbs = scene3dWaiting;
      scene3dWaiting = null;
      cbs.forEach(function (f) { f(window.OmniScene3D || null); });
    };
    s.onload = finish;
    s.onerror = finish;
    document.head.appendChild(s);
  }
  function isV3d(m) { return !!m.v3d; }
  function notV3d(m) { return !m.v3d; }

  // One interactive view and, hidden behind it, the fixed images it stands for.
  function slot3d(label, caption) {
    var host = el("div", { cls: "v3d-stage" });
    var fig = el("figure", { cls: "v3d" }, [host, el("figcaption", { text: caption })]);
    var still = el("div", { cls: "v3d-still", hidden: true });
    return {
      node: el("div", { cls: "v3d-slot" }, [fig, still]), host: host, label: label, view: null, src: null,
      setStill: function (list) { still.replaceChildren(mediaGrid(list)); },
      live: function (on) { fig.hidden = !on; still.hidden = on; }
    };
  }

  // The 3D views of one example card: they share a camera, which is kept when the reconstructor changes.
  function scene3dCard(frame) {
    var c = { group: null, dead: false };
    c.show = function (slot, src) {
      slot.src = src;
      if (!src) { slot.live(false); return; }
      slot.live(true);
      withScene3d(function (lib) {
        if (c.dead || slot.src !== src) return;
        if (!lib) { slot.live(false); return; }
        if (!c.group) c.group = lib.group(frame);
        if (!slot.view) slot.view = c.group.view(slot.host, slot.label);
        slot.view.show(src, function () { if (slot.src === src) slot.live(false); });
      });
    };
    c.dispose = function () { c.dead = true; if (c.group) c.group.dispose(); };
    return c;
  }

  function renderExample(panel, comp, i, dir) {
    var items = window.OMNI_EXAMPLES[comp];
    var ex = items[i];
    var st = state[comp];
    st.i = i;
    st.count.textContent = "Example " + (i + 1) + " of " + items.length;
    st.dots.forEach(function (d, k) { if (k === i) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current"); });

    var tagCls = /^(Code right|Non-audio decoders right)/.test(ex.tag) ? "chip win" : /^(Original right|Challenging)/.test(ex.tag) ? "chip loss" : "chip";
    var head = el("div", { cls: "ex-head" }, [
      el("h3", { text: ex.label ? ex.label.charAt(0).toUpperCase() + ex.label.slice(1) : "Example " + (i + 1) }),
      ex.paper ? el("span", { cls: "chip paper", text: "From the paper" }) : null,
      ex.tag ? el("span", { cls: tagCls, text: ex.tag }) : null,
      ex.solver ? el("span", { cls: "ex-pair" }, ["Decoder ", el("b", { text: ex.solver }), " · code by ", el("b", { text: ex.recon })])
        : el("span", { cls: "ex-pair", text: "All evaluated encoders and decoders" })
    ]);

    var q = el("div", { cls: "ex-q" });
    ex.q.forEach(function (p) { q.appendChild(el("p", null, [p.k ? el("b", { text: p.k + ": " }) : null, p.v])); });
    if (ex.choices && ex.choices.length) q.appendChild(el("ol", { type: "A" }, ex.choices.map(function (c) { return el("li", { text: c }); })));
    q.appendChild(el("p", { cls: "ex-gold" }, [el("b", { text: "Gold: " }), ex.gold]));

    var card = el("article", { cls: "ex-card" + (dir ? (dir < 0 ? " enter back" : " enter") : ""), "aria-label": "Example " + (i + 1) },
      [head, el("p", { cls: "ex-task", text: panel.dataset.task }), q]);

    var reps = ex.replays || [];
    var codeBy = {};
    (ex.code || []).forEach(function (c) { if (c.files && c.files.length) codeBy[c.by] = c; });
    var start = 0;
    reps.forEach(function (r, k) { if (r.by === ex.recon) start = k; });

    var s3 = ex.view3d && hasWebGL() ? scene3dCard(ex.view3d) : null;
    if ((ex.orig && ex.orig.length) || reps.length) {
      var origImgs = (ex.orig || []).filter(function (m) { return m.t === "img"; }).length;
      var stackCompare = comp === "ir" && origImgs >= 5;
      var origNode = ex.orig && ex.orig.length ? mediaGrid(ex.orig, comp) : el("p", { cls: "ex-note", text: "Not included in this export." });
      var origSec = el("section", { cls: "ex-sec ex-pane" }, [
        el("h4", null, ["Original input", el("span", { cls: "in", text: "media" })]),
        origNode
      ]);
      var repSec = el("section", { cls: "ex-sec ex-pane rep" }, [
        el("h4", null, ["Program replay", el("span", { cls: "in", text: "rendered from code" })])
      ]);
      var repSlot = el("div", { cls: "ex-slot-rep" });
      var repFlat = el("div", { cls: "ex-rep-flat" });
      var meshSlot = s3 && reps.some(function (r) { return r.glb; }) ? slot3d("Interactive Blender replay",
        "Interactive Blender replay mesh (decoders read the program text, not this render).") : null;
      if (meshSlot) repSlot.appendChild(meshSlot.node);
      repSlot.appendChild(repFlat);

      var toolbar = null;
      if (reps.length) {
        var codeSlot = el("div", { cls: "ex-code" });
        var showRep = function (k) {
          pauseIn(repSlot);
          if (meshSlot) {
            var flat = reps[k].media.filter(notV3d);
            repFlat.replaceChildren.apply(repFlat, flat.length ? [mediaGrid(flat, comp)] : []);
            meshSlot.setStill(reps[k].media.filter(isV3d));
            s3.show(meshSlot, reps[k].glb ? { kind: "mesh", url: reps[k].glb } : null);
          } else repFlat.replaceChildren(mediaGrid(reps[k].media, comp));
          var c = codeBy[reps[k].by];
          var nodes = [];
          if (c) c.files.forEach(function (f) {
            nodes.push(el("p", { cls: "fname" }, [f.name + " ", el("span", { text: f.stats ? "(" + f.stats + ", excerpt)" : "(excerpt)" })]));
            nodes.push(codeBlock(f.text));
          });
          else nodes.push(el("p", { cls: "ex-note", text: "No program excerpt included for this encoder." }));
          codeSlot.replaceChildren.apply(codeSlot, nodes);
          codeHead.textContent = "Program excerpt · by " + reps[k].by;
        };
        var codeHead = el("summary", { text: "Program excerpt" });
        var swNode = reps.length > 1
          ? switcher("Program by", reps.map(function (r) { return r.by; }), showRep, start)
          : el("p", { cls: "ex-by-one", text: "Program by " + reps[0].by });
        toolbar = el("div", { cls: "ex-toolbar" }, [
          swNode,
          el("span", { cls: "ex-toolbar-note", text: "Decoders read program text only; replays are shown for visual check." })
        ]);
        repSec.appendChild(repSlot);
        showRep(start);
        var codeWrap = el("details", { cls: "ex-code-wrap", open: true }, [codeHead, codeSlot]);
      } else {
        repSec.appendChild(el("p", { cls: "ex-note", text: "No replay render included in this export." }));
      }
      if (toolbar) card.appendChild(toolbar);
      card.appendChild(el("div", { cls: "ex-compare" + (stackCompare ? " stacked" : "") }, [origSec, repSec]));
    }

    if (ex.episodes && ex.episodes.length) {
      var epSec = el("section", { cls: "ex-sec ex-episodes" }, [el("h4", { text: "Episode recordings (simulator cameras)" })]);
      if (ex.episodes.length > 2) {
        var epSlot = el("div");
        var showEp = function (k) { pauseIn(epSlot); epSlot.replaceChildren(mediaGrid([ex.episodes[k]])); };
        epSec.appendChild(switcher("Episode", ex.episodes.map(function (m) { return m.cap || "episode"; }), showEp, 0));
        epSec.appendChild(epSlot);
        showEp(0);
      } else {
        epSec.appendChild(mediaGrid(ex.episodes));
      }
      card.appendChild(epSec);
    }

    var hasGap = ex.answers.rows.some(function (r) { return r.cells.some(function (c) { return (c.ok === null || c.ok === undefined) && c.a !== "N/A"; }); });
    card.appendChild(el("div", { cls: "ex-answers" }, [el("h4", { text: "Answers" }), answersTable(ex.answers),
      ex.answers_note ? el("p", { cls: "ex-note", text: ex.answers_note }) : null,
      hasGap ? el("p", { cls: "ex-note", text: "— : the per-item answer for this cell is not included in this export." }) : null]));

    if (codeWrap) card.appendChild(codeWrap);
    else {
      var files = (ex.code || []).filter(function (c) { return c.files && c.files.length; });
      if (files.length) {
        var box = el("div", { cls: "ex-code" });
        files.forEach(function (c) {
          box.appendChild(el("h5", { text: "Program by " + c.by }));
          c.files.forEach(function (f) {
            box.appendChild(el("p", { cls: "fname" }, [f.name + " ", el("span", { text: f.stats ? "(" + f.stats + ", excerpt)" : "(excerpt)" })]));
            box.appendChild(codeBlock(f.text));
          });
        });
        card.appendChild(el("details", { cls: "ex-code-wrap", open: true }, [el("summary", { text: "Program excerpts" }), box]));
      }
    }

    var old = st.slot.firstChild;
    if (old) {
      $$("video, audio", old).forEach(function (m) { m.pause(); if (mediaIO && isVideo(m)) mediaIO.unobserve(m); });
      if (codeIO) $$("pre", old).forEach(function (p) { codeIO.unobserve(p); });
      if (old.scene3d) old.scene3d.dispose(); // releases the WebGL contexts of the previous example
    }
    card.scene3d = s3;
    st.slot.replaceChildren(card);
  }

  // Each component's examples live in assets/examples/data/<comp>.js and load when its tab first opens
  // (a plain script tag, so the page also works when opened from disk).
  function loadExamples(comp, done) {
    if (window.OMNI_EXAMPLES && window.OMNI_EXAMPLES[comp]) { done(true); return; }
    if (loading[comp]) { loading[comp].push(done); return; }
    loading[comp] = [done];
    var s = document.createElement("script");
    s.src = "assets/examples/data/" + comp + ".js?v=20261222b";
    s.async = true;
    var finish = function (ok) { var cbs = loading[comp]; loading[comp] = null; cbs.forEach(function (cb) { cb(ok); }); };
    s.onload = function () { finish(!!(window.OMNI_EXAMPLES && window.OMNI_EXAMPLES[comp])); };
    s.onerror = function () { finish(false); };
    document.head.appendChild(s);
  }

  function renderPanel(panel) {
    var comp = panel.dataset.comp;
    if (state[comp]) return;
    if (!window.OMNI_EXAMPLES || !window.OMNI_EXAMPLES[comp]) {
      if (!panel.firstChild) panel.appendChild(el("p", { cls: "ex-loading", text: "Loading examples\u2026" }));
      loadExamples(comp, function (ok) {
        if (ok) { if (!state[comp]) { panel.replaceChildren(); renderPanel(panel); } }
        else if (!state[comp]) panel.replaceChildren(el("p", { cls: "ex-loading", text: "The examples could not be loaded." }));
      });
      return;
    }
    var items = window.OMNI_EXAMPLES[comp];
    var st = state[comp] = { i: 0 };
    var go = function (k, dir) { if (k !== st.i) renderExample(panel, comp, k, dir); };
    var prev = el("button", { type: "button", cls: "nav-btn", "aria-label": "Previous example", text: "← Prev" });
    var next = el("button", { type: "button", cls: "nav-btn", "aria-label": "Next example", text: "Next →" });
    st.count = el("span", { cls: "ex-count", "aria-live": "polite" });
    st.dots = items.map(function (ex, k) {
      var kind = /^(Code right|Non-audio decoders right)/.test(ex.tag) ? "win" : /^(Original right|Challenging)/.test(ex.tag) ? "loss" : "";
      var b = el("button", { type: "button", cls: kind, "aria-label": "Example " + (k + 1) + (ex.tag ? ": " + ex.tag : ""), title: ex.tag || "", text: String(k + 1) });
      b.addEventListener("click", function () { go(k, k < st.i ? -1 : 1); });
      return b;
    });
    prev.addEventListener("click", function () { go((st.i - 1 + items.length) % items.length, -1); });
    next.addEventListener("click", function () { go((st.i + 1) % items.length, 1); });
    var legend = el("span", { cls: "ex-legend" }, [el("i"), "code right, original wrong", el("i", { cls: "l" }), "original right, code wrong"]);
    st.slot = el("div", { cls: "ex-slot" });
    panel.replaceChildren(el("div", { cls: "ex-pager" }, [prev, next, st.count, el("div", { cls: "ex-dots" }, st.dots), legend]), st.slot);
    renderExample(panel, comp, 0, 0);
  }

  $$(".ex-tab:not([hidden]) .ex-panel, .ex-panel.tabpanel:not([hidden])").forEach(renderPanel);

  /* ---------- copy BibTeX ---------- */
  var copy = $(".copy-button");
  var code = document.getElementById("bibtex");
  if (copy && code) {
    var label = copy.textContent;
    var done = function (msg, ok) {
      copy.textContent = msg;
      copy.classList.toggle("done", !!ok);
      setTimeout(function () { copy.textContent = label; copy.classList.remove("done"); }, 2000);
    };
    var selectText = function () {
      var range = document.createRange();
      range.selectNodeContents(code);
      var sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      done(ok ? "Copied" : "Selected: press Ctrl+C", ok);
    };
    copy.addEventListener("click", function () {
      var text = code.textContent;
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { done("Copied", true); }, selectText);
      } else {
        selectText();
      }
    });
  }
})();
