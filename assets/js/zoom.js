// OmniSyntax project page: click/tap-to-zoom viewer.
// Image links in the figures, the animated-figure panels and the example viewer open their
// full-resolution file in an overlay instead of leaving the page. Without JavaScript, and for
// modified clicks (new tab, download), the links still lead to the image file itself.
// Close with Esc, the close button, a click on the backdrop or a downward swipe; keyboard focus
// stays inside the overlay while it is open and returns to the link afterwards.
(function () {
  "use strict";
  var LINKS = ".figure a[href], .ex-media a[href]";
  var IMG_URL = /\.(?:webp|png|jpe?g|gif|svg)(?:[?#].*)?$/i;
  var raf = window.requestAnimationFrame
    ? function (f) { window.requestAnimationFrame(f); }
    : function (f) { setTimeout(f, 16); };
  var box = null, stage, pic, cap, sizeBtn, closeBtn;
  var opener = null, zoomed = false, touch = null, fitW = 0, zoomW = 0;

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "text") n.textContent = v;
      else if (k === "cls") n.className = v;
      else n.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function zoomLink(t) {
    var a = t && t.closest ? t.closest(LINKS) : null;
    if (!a || !a.querySelector("img") || !IMG_URL.test(a.getAttribute("href") || "")) return null;
    return a;
  }

  // Cycling frame stacks overlay their frames; open the one that is on screen.
  function shown(a) {
    var stack = a.closest(".mc-stack.k-frames.multi");
    if (!stack || !window.getComputedStyle || !document.documentElement.classList.contains("motion")) return a;
    var opacity = function (l) { return parseFloat(window.getComputedStyle(l.parentNode).opacity) || 0; };
    var best = a, top = opacity(a);
    [].forEach.call(stack.querySelectorAll("a[href]"), function (l) {
      var o = opacity(l);
      if (o > top + 0.01) { best = l; top = o; }
    });
    return best;
  }

  function build() {
    pic = el("img", { cls: "lb-img", alt: "", decoding: "async" });
    stage = el("div", { cls: "lb-stage" }, [pic]);
    cap = el("p", { cls: "lb-cap", id: "lb-cap" });
    sizeBtn = el("button", { type: "button", cls: "lb-btn lb-size", "aria-pressed": "false", text: "Zoom in" });
    closeBtn = el("button", { type: "button", cls: "lb-btn lb-close", "aria-label": "Close enlarged image" },
      [el("span", { "aria-hidden": "true", text: "×" })]);
    box = el("div", { cls: "lb", role: "dialog", "aria-modal": "true", "aria-label": "Enlarged image", "aria-describedby": "lb-cap", hidden: true },
      [el("div", { cls: "lb-bar" }, [sizeBtn, closeBtn]), stage, cap]);
    document.body.appendChild(box);

    closeBtn.addEventListener("click", close);
    sizeBtn.addEventListener("click", function () { setZoom(!zoomed); });
    pic.addEventListener("click", function (e) {
      if (zoomW > fitW * 1.15) setZoom(!zoomed, e);
    });
    pic.addEventListener("load", layout);
    // A click on the backdrop, outside the picture and the buttons, closes the viewer.
    box.addEventListener("click", function (e) { if (e.target === box || e.target === stage) close(); });

    stage.addEventListener("touchstart", function (e) {
      touch = !zoomed && e.touches.length === 1 ? { y: e.touches[0].clientY, dy: 0 } : null;
    }, { passive: true });
    stage.addEventListener("touchmove", function (e) {
      if (!touch) return;
      if (e.touches.length !== 1) { settle(); return; } // a pinch is left to the browser
      touch.dy = Math.max(0, e.touches[0].clientY - touch.y);
      pic.style.transform = "translateY(" + touch.dy + "px)";
      box.style.setProperty("--lb-fade", String(Math.max(0.3, 1 - touch.dy / 400).toFixed(3)));
      e.preventDefault();
    }, { passive: false });
    stage.addEventListener("touchend", function () {
      if (touch && touch.dy > 90) { touch = null; close(); } else settle();
    });
    stage.addEventListener("touchcancel", settle);

    window.addEventListener("resize", function () { if (!box.hidden) layout(); });
    document.addEventListener("keydown", function (e) {
      if (box.hidden) return;
      if (e.key === "Escape" || e.key === "Esc") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      var f = [zoomed ? stage : null, sizeBtn.hidden ? null : sizeBtn, closeBtn].filter(Boolean);
      var i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i < 0 ? 0 : i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    }, true);
    // Focus that wanders outside the open viewer is brought back.
    document.addEventListener("focusin", function (e) {
      if (!box.hidden && !box.contains(e.target)) closeBtn.focus();
    });
  }

  function settle() {
    touch = null;
    if (!pic) return;
    pic.style.transform = "";
    box.style.removeProperty("--lb-fade");
  }

  // Fit the picture in the stage (at most 2x its file size); "Zoom in" shows it wider, up to one
  // CSS pixel per file pixel, and the stage scrolls.
  function layout(e, at) {
    var w = +pic.getAttribute("width") || pic.naturalWidth || 1;
    var h = +pic.getAttribute("height") || pic.naturalHeight || 1;
    var sw = Math.max(1, (stage.clientWidth || 0) - 24), sh = Math.max(1, (stage.clientHeight || 0) - 16);
    fitW = w * Math.min(sw / w, sh / h, 2);
    zoomW = Math.min(w, Math.max(sw, fitW * 2));
    var canZoom = zoomW > fitW * 1.15;
    if (!canZoom && zoomed) { zoomed = false; box.classList.remove("zoomed"); stage.removeAttribute("tabindex"); }
    sizeBtn.hidden = !canZoom;
    sizeBtn.setAttribute("aria-pressed", zoomed ? "true" : "false");
    sizeBtn.textContent = zoomed ? "Fit to screen" : "Zoom in";
    var cw = zoomed ? zoomW : fitW;
    pic.style.width = Math.round(cw) + "px";
    pic.style.height = Math.round(cw * h / w) + "px";
    if (zoomed && at) {
      stage.scrollLeft = Math.max(0, at.x * cw - sw / 2);
      stage.scrollTop = Math.max(0, at.y * cw * h / w - sh / 2);
    }
  }

  function setZoom(on, e) {
    var at = null;
    if (on && e && pic.getBoundingClientRect) {
      var r = pic.getBoundingClientRect();
      if (r.width && r.height) at = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    }
    zoomed = !!on;
    box.classList.toggle("zoomed", zoomed);
    if (zoomed) stage.setAttribute("tabindex", "0"); else stage.removeAttribute("tabindex");
    layout(null, at || { x: 0.5, y: 0 });
  }

  function open(a) {
    if (!box) build();
    var thumb = a.querySelector("img");
    opener = a;
    zoomed = false;
    box.classList.remove("zoomed");
    stage.removeAttribute("tabindex");
    settle();
    // The small image already on the page shows until the full file has loaded.
    pic.style.backgroundImage = "url(\"" + (thumb.currentSrc || thumb.getAttribute("src")) + "\")";
    ["width", "height"].forEach(function (k) {
      var v = thumb.getAttribute(k);
      if (v) pic.setAttribute(k, v); else pic.removeAttribute(k);
    });
    var alt = thumb.getAttribute("alt") || "";
    pic.setAttribute("alt", alt);
    pic.setAttribute("src", a.getAttribute("href"));
    cap.textContent = alt;
    cap.hidden = !alt;
    box.hidden = false;
    document.documentElement.classList.add("lb-open");
    layout();
    raf(function () { box.classList.add("on"); });
    closeBtn.focus();
  }

  function close() {
    if (!box || box.hidden) return;
    box.hidden = true;
    box.classList.remove("on", "zoomed");
    document.documentElement.classList.remove("lb-open");
    settle();
    pic.removeAttribute("src");
    pic.style.backgroundImage = "";
    var o = opener;
    opener = null;
    if (o && o.isConnected !== false) o.focus();
  }

  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = zoomLink(e.target);
    if (!a) return;
    e.preventDefault();
    open(shown(a));
  });
})();
