// OmniSyntax project page: scroll progress, active chapter, tabs, example viewer, BibTeX copy.
(function () {
  "use strict";
  var root = document.documentElement;
  var state = {}; // example viewer state per component, used by the tab code below
  root.classList.remove("no-js");
  root.classList.add("js");

  /* ---------- scroll progress ---------- */
  var bar = document.querySelector(".scroll-progress");
  function onScroll() {
    var max = root.scrollHeight - innerHeight;
    if (bar) bar.style.transform = "scaleX(" + (max > 0 ? scrollY / max : 0) + ")";
  }
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------- active chapter link ---------- */
  var links = [].slice.call(document.querySelectorAll(".chapter-links a"));
  if ("IntersectionObserver" in window && links.length) {
    var byId = {};
    links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var a = byId[e.target.id];
        if (!a) return;
        links.forEach(function (l) { l.removeAttribute("aria-current"); });
        a.setAttribute("aria-current", "true");
        var box = a.parentNode;
        if (a.offsetLeft < box.scrollLeft || a.offsetLeft + a.offsetWidth > box.scrollLeft + box.clientWidth) {
          box.scrollTo({ left: a.offsetLeft - 16, behavior: "smooth" });
        }
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    Object.keys(byId).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) io.observe(el);
    });
  }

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

  /* ---------- tabs ---------- */
  var tabSelectors = {};
  document.querySelectorAll("[role=tablist]").forEach(function (list) {
    var tabs = [].slice.call(list.querySelectorAll("[role=tab]"));
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", on ? "true" : "false");
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        panel.hidden = !on;
        if (on && panel.classList.contains("ex-panel")) renderPanel(panel);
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
  document.querySelectorAll("a[data-tab]").forEach(function (a) {
    a.addEventListener("click", function () {
      var f = tabSelectors[a.dataset.tab];
      if (f) f();
    });
  });

  /* ---------- example viewer ---------- */

  function mediaNode(m) {
    var fig = el("figure", { cls: m.t === "video" || m.t === "audio" || m.t === "table" || m.t === "pre" ? "wide" : "" });
    if (m.t === "img") {
      fig.appendChild(el("a", { href: m.src }, [el("img", { src: m.src, width: m.w, height: m.h, loading: "lazy", decoding: "async", alt: m.cap || "example image" })]));
    } else if (m.t === "video") {
      fig.appendChild(el("video", { src: m.src, poster: m.poster, width: m.w, height: m.h, controls: true, preload: "none", playsinline: true, "aria-label": m.cap || "example video" }));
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

  function mediaGrid(list) {
    return el("div", { cls: "ex-media" }, list.map(mediaNode));
  }

  function answersTable(ans) {
    var head = el("tr", null, [el("th", { scope: "col", text: "Solver ↓ / input →" })].concat(ans.cols.map(function (c) { return el("th", { scope: "col", text: c }); })));
    var body = ans.rows.map(function (r) {
      return el("tr", null, [el("th", { scope: "row", text: r.solver })].concat(r.cells.map(function (c) {
        if (c.ok === null || c.ok === undefined) {
          return el("td", { cls: "na", text: c.a === "N/A" ? "N/A (cannot take the audio)" : "—" });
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

  function renderExample(panel, comp, i) {
    var items = window.OMNI_EXAMPLES[comp];
    var ex = items[i];
    var st = state[comp];
    st.i = i;
    st.count.textContent = "Example " + (i + 1) + " of " + items.length;
    st.dots.forEach(function (d, k) { if (k === i) d.setAttribute("aria-current", "true"); else d.removeAttribute("aria-current"); });

    var tagCls = /^Code right/.test(ex.tag) ? "chip win" : /^Original right/.test(ex.tag) ? "chip loss" : "chip";
    var head = el("div", { cls: "ex-head" }, [
      el("h3", { text: ex.label ? ex.label.charAt(0).toUpperCase() + ex.label.slice(1) : "Example " + (i + 1) }),
      ex.tag ? el("span", { cls: tagCls, text: ex.tag }) : null,
      ex.solver ? el("span", { cls: "ex-pair" }, ["Solver ", el("b", { text: ex.solver }), " · code by ", el("b", { text: ex.recon })])
        : el("span", { cls: "ex-pair", text: "All three reconstructors and solvers" })
    ]);

    var q = el("div", { cls: "ex-q" });
    ex.q.forEach(function (p) { q.appendChild(el("p", null, [p.k ? el("b", { text: p.k + ": " }) : null, p.v])); });
    if (ex.choices && ex.choices.length) q.appendChild(el("ol", { type: "A" }, ex.choices.map(function (c) { return el("li", { text: c }); })));
    q.appendChild(el("p", { cls: "ex-gold" }, [el("b", { text: "Gold: " }), ex.gold]));

    var card = el("article", { cls: "ex-card", "aria-label": "Example " + (i + 1) }, [head, el("p", { cls: "ex-task", text: panel.dataset.task }), q]);

    if ((ex.orig && ex.orig.length) || (ex.replays && ex.replays.length)) {
      var orig = el("div", { cls: "ex-col" }, [el("h4", null, ["Original input", el("span", { cls: "in", text: "media" })])]);
      orig.appendChild(ex.orig.length ? mediaGrid(ex.orig) : el("p", { cls: "ex-note", text: "Not included in this export." }));
      var rep = el("div", { cls: "ex-col rep" }, [el("h4", null, ["Program replay", el("span", { cls: "in", text: "rendered from code" })]),
        el("p", { cls: "ex-note", text: "Rendered from the program without the source. Solvers read the code, not this render." })]);
      if (ex.replays.length) {
        ex.replays.forEach(function (r) {
          if (ex.replays.length > 1 || !ex.solver) rep.appendChild(el("h5", { text: "Program by " + r.by }));
          rep.appendChild(mediaGrid(r.media));
        });
      } else {
        rep.appendChild(el("p", { cls: "ex-note", text: "No replay render included in this export." }));
      }
      card.appendChild(el("div", { cls: "ex-cols" }, [orig, rep]));
    }

    if (ex.episodes && ex.episodes.length) {
      card.appendChild(el("div", { cls: "ex-episodes" }, [el("h4", { text: "Episode recordings (simulator cameras)" }), mediaGrid(ex.episodes)]));
    }

    var hasGap = ex.answers.rows.some(function (r) { return r.cells.some(function (c) { return (c.ok === null || c.ok === undefined) && c.a !== "N/A"; }); });
    card.appendChild(el("div", { cls: "ex-answers" }, [el("h4", { text: "Answers" }), answersTable(ex.answers),
      hasGap ? el("p", { cls: "ex-note", text: "— : the per-item answer for this cell is not included in this export." }) : null]));

    var files = (ex.code || []).filter(function (c) { return c.files && c.files.length; });
    if (files.length) {
      var box = el("div", { cls: "ex-code" });
      files.forEach(function (c) {
        if (files.length > 1 || !ex.solver) box.appendChild(el("h5", { text: "Program by " + c.by }));
        c.files.forEach(function (f) {
          box.appendChild(el("p", { cls: "fname" }, [f.name + " ", el("span", { text: f.stats ? "(" + f.stats + ", excerpt)" : "(excerpt)" })]));
          box.appendChild(el("pre", { tabindex: "0" }, [el("code", { text: f.text })]));
        });
      });
      card.appendChild(el("details", { cls: "ex-code-wrap" }, [el("summary", { text: "Show program excerpts" }), box]));
    }

    var old = st.slot.firstChild;
    if (old) old.querySelectorAll("video, audio").forEach(function (m) { m.pause(); });
    st.slot.replaceChildren(card);
  }

  function renderPanel(panel) {
    var comp = panel.dataset.comp;
    if (state[comp] || !window.OMNI_EXAMPLES || !window.OMNI_EXAMPLES[comp]) return;
    var items = window.OMNI_EXAMPLES[comp];
    var st = state[comp] = { i: 0 };
    var prev = el("button", { type: "button", cls: "nav-btn", "aria-label": "Previous example", text: "← Prev" });
    var next = el("button", { type: "button", cls: "nav-btn", "aria-label": "Next example", text: "Next →" });
    st.count = el("span", { cls: "ex-count", "aria-live": "polite" });
    st.dots = items.map(function (ex, k) {
      var kind = /^Code right/.test(ex.tag) ? "win" : /^Original right/.test(ex.tag) ? "loss" : "";
      var b = el("button", { type: "button", cls: kind, "aria-label": "Example " + (k + 1) + (ex.tag ? ": " + ex.tag : ""), title: ex.tag || "", text: String(k + 1) });
      b.addEventListener("click", function () { renderExample(panel, comp, k); });
      return b;
    });
    prev.addEventListener("click", function () { renderExample(panel, comp, (st.i - 1 + items.length) % items.length); });
    next.addEventListener("click", function () { renderExample(panel, comp, (st.i + 1) % items.length); });
    var legend = el("span", { cls: "ex-legend" }, [el("i"), "code right, original wrong", el("i", { cls: "l" }), "original right, code wrong"]);
    st.slot = el("div");
    panel.replaceChildren(el("div", { cls: "ex-pager" }, [prev, next, st.count, el("div", { cls: "ex-dots" }, st.dots), legend]), st.slot);
    renderExample(panel, comp, 0);
  }

  // examples.js loads before this script (both deferred), but render again in case of late data.
  document.querySelectorAll(".ex-panel:not([hidden])").forEach(renderPanel);

  /* ---------- copy BibTeX ---------- */
  var copy = document.querySelector(".copy-button");
  var code = document.getElementById("bibtex");
  if (copy && code) {
    var label = copy.textContent;
    var done = function (msg) {
      copy.textContent = msg;
      setTimeout(function () { copy.textContent = label; }, 2000);
    };
    var selectText = function () {
      var range = document.createRange();
      range.selectNodeContents(code);
      var sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      done(ok ? "Copied" : "Selected: press Ctrl+C");
    };
    copy.addEventListener("click", function () {
      var text = code.textContent;
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { done("Copied"); }, selectText);
      } else {
        selectText();
      }
    });
  }
})();
