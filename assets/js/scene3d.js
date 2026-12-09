// OmniSyntax project page: interactive 3D views for the I3D examples. The original scan is drawn as a point
// cloud and the Blender replay as a mesh; the views of one example share an orbit camera. Plain WebGL 1, no
// dependencies. Loaded by site.js the first time an example needs it; site.js keeps the fixed projection images
// as the fallback when WebGL, a file or this script is unavailable.
(function () {
  "use strict";
  var FOV = 30 * Math.PI / 180;          // vertical field of view; narrow, so the default view stays close to the isometric image
  var TAN = Math.tan(FOV / 2);
  var LIGHT = norm([0.3, -0.4, 0.87]);   // display shading of the replay mesh (world space, Z up)
  var EL_MIN = -1.45, EL_MAX = 1.565, ZOOM_MIN = 0.12, ZOOM_MAX = 4;

  function norm(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }

  /* ---------- assets (decoded once and kept for a few examples, so switching reconstructors is instant) ---------- */
  function fetchBytes(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.arrayBuffer();
    });
  }
  var decoded = {}, recent = [];
  function sourceKey(src) { return src.kind === "points" ? src.points : src.url; }
  function loadSource(src) {
    var key = sourceKey(src);
    if (!decoded[key]) {
      decoded[key] = src.kind === "points"
        ? Promise.all([fetchBytes(src.points), fetchBytes(src.colors)]).then(function (b) { return decodePoints(src, b[0], b[1]); })
        : fetchBytes(src.url).then(decodeGLB);
      decoded[key].catch(function () { delete decoded[key]; });
    }
    recent = recent.filter(function (k) { return k !== key; }).concat(key);
    while (recent.length > 8) delete decoded[recent.shift()];
    return decoded[key];
  }

  // Scan sample: uint16 x, y, z scaled into the sample's bounds, and uint8 r, g, b.
  function decodePoints(src, xyz, rgb) {
    if (xyz.byteLength !== src.n * 6 || rgb.byteLength !== src.n * 3) throw new Error("point file size");
    var lo = src.bounds[0], hi = src.bounds[1];
    return { kind: "points", count: src.n, pos: new Uint16Array(xyz), col: new Uint8Array(rgb),
      lo: lo, ext: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
  }

  // Blender GLB export -> flat-shaded triangles in the scan's frame. Node transforms are flattened and glTF's
  // Y-up is undone ((x, y, z) -> (x, -z, y)). Color is each material's base color with simple display shading.
  function decodeGLB(buf) {
    var dv = new DataView(buf), json = null, bin = -1, binLen = 0;
    if (buf.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new Error("not a GLB file");
    for (var off = 12; off + 8 <= buf.byteLength;) {
      var len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      if (off + 8 + len > buf.byteLength) throw new Error("truncated GLB");
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
      else if (type === 0x004e4942) { bin = off + 8; binLen = len; }
      off += 8 + len;
    }
    if (!json || bin < 0 || (json.extensionsRequired || []).length) throw new Error("unsupported GLB");
    var SIZE = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }, WIDTH = { SCALAR: 1, VEC3: 3 };
    function accessor(i) {
      var a = json.accessors[i], view = a && json.bufferViews[a.bufferView];
      var size = a && SIZE[a.componentType], width = a && WIDTH[a.type];
      if (!view || !size || !width || a.sparse || (view.buffer || 0) !== 0) throw new Error("unsupported accessor");
      var stride = view.byteStride || size * width, start = bin + (view.byteOffset || 0) + (a.byteOffset || 0);
      if (a.count && start - bin + (a.count - 1) * stride + size * width > binLen) throw new Error("accessor outside buffer");
      var get = a.componentType === 5126 ? function (o) { return dv.getFloat32(o, true); }
        : size === 4 ? function (o) { return dv.getUint32(o, true); }
        : size === 2 ? function (o) { return dv.getUint16(o, true); } : function (o) { return dv.getUint8(o); };
      return { count: a.count, get: function (k, c) { return get(start + k * stride + c * size); } };
    }
    function local(n) {
      if (n.matrix) return n.matrix.slice();
      var q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
      var x = q[0], y = q[1], z = q[2], w = q[3];
      return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
        2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
        2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
    }
    function mul(a, b) {
      var o = new Array(16);
      for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    }
    // Collect primitives with their world matrices first, so the output arrays are allocated once.
    var prims = [], tris = 0, guard = 0;
    (function walk(ids, parent, depth) {
      ids.forEach(function (id) {
        var n = json.nodes[id];
        if (!n || depth > 64 || ++guard > 20000) throw new Error("invalid scene graph");
        var m = mul(parent, local(n));
        if (n.mesh !== undefined) json.meshes[n.mesh].primitives.forEach(function (p) {
          if ((p.mode === undefined ? 4 : p.mode) !== 4) return; // lines and points are not drawn
          var pos = accessor(p.attributes.POSITION), idx = p.indices === undefined ? null : accessor(p.indices);
          var count = idx ? idx.count : pos.count;
          if (count % 3) throw new Error("invalid triangle list");
          var mat = json.materials && p.material !== undefined ? json.materials[p.material] : null;
          var base = mat ? ((mat.pbrMetallicRoughness || {}).baseColorFactor || [1, 1, 1, 1]) : [0.8, 0.8, 0.8, 1];
          prims.push({ m: m, pos: pos, idx: idx, count: count, base: base });
          tris += count / 3;
        });
        walk(n.children || [], m, depth + 1);
      });
    })(json.scenes[json.scene || 0].nodes, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
    if (!tris || tris > 1500000) throw new Error("no displayable triangles");
    var out = new Float32Array(tris * 9), col = new Uint8Array(tris * 9), v = 0;
    function srgb(c) { c = clamp(c, 0, 1); return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
    prims.forEach(function (p) {
      var m = p.m, tri = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (var i = 0; i < p.count; i += 3) {
        for (var j = 0; j < 3; j++) {
          var k = p.idx ? p.idx.get(i + j, 0) : i + j;
          if (k >= p.pos.count) throw new Error("index out of range");
          var x = p.pos.get(k, 0), y = p.pos.get(k, 1), z = p.pos.get(k, 2);
          var wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          tri[j][0] = wx; tri[j][1] = -wz; tri[j][2] = wy;
        }
        var a = [tri[1][0] - tri[0][0], tri[1][1] - tri[0][1], tri[1][2] - tri[0][2]];
        var b = [tri[2][0] - tri[0][0], tri[2][1] - tri[0][1], tri[2][2] - tri[0][2]];
        var shade = 0.62 + 0.38 * Math.abs(dot(norm(cross(a, b)), LIGHT));
        var rgb = [srgb(p.base[0] * shade), srgb(p.base[1] * shade), srgb(p.base[2] * shade)];
        for (j = 0; j < 3; j++, v += 3) {
          if (!(isFinite(tri[j][0]) && isFinite(tri[j][1]) && isFinite(tri[j][2]))) throw new Error("nonfinite vertex");
          out[v] = tri[j][0]; out[v + 1] = tri[j][1]; out[v + 2] = tri[j][2];
          col[v] = rgb[0]; col[v + 1] = rgb[1]; col[v + 2] = rgb[2];
        }
      }
    });
    return { kind: "mesh", count: tris * 3, triangles: tris, pos: out, col: col, lo: [0, 0, 0], ext: [1, 1, 1] };
  }

  /* ---------- shared orbit camera ---------- */
  // home: { target, az, el, height } where height is the scene height visible at the target (the isometric
  // projection's vertical extent), so the default view frames the scene like the fixed isometric image.
  function Group(scan) {
    var h = scan.view, b = scan.bounds;
    this.home = { az: h.az, el: h.el, zoom: 1 };
    this.cam = { az: h.az, el: h.el, zoom: 1 };
    this.target = h.target;
    this.dist = h.height / 2 / TAN;
    this.radius = Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]) / 2 || 1;
    // world diameter of a drawn point, from the sample's density over a room-like surface
    this.spot = 2 * Math.sqrt(2.2 * (b[1][0] - b[0][0]) * (b[1][1] - b[0][1]) / Math.max(1, scan.n));
    this.views = [];
    this.frame = 0;
  }
  Group.prototype.redraw = function () {
    var g = this;
    if (g.frame) return;
    g.frame = requestAnimationFrame(function () {
      g.frame = 0;
      g.views.forEach(function (v) { v.render(); });
    });
  };
  Group.prototype.orbit = function (daz, del) {
    this.cam.az += daz;
    this.cam.el = clamp(this.cam.el + del, EL_MIN, EL_MAX);
    this.redraw();
  };
  Group.prototype.zoomBy = function (f) {
    this.cam.zoom = clamp(this.cam.zoom * f, ZOOM_MIN, ZOOM_MAX);
    this.redraw();
  };
  Group.prototype.reset = function () {
    this.cam.az = this.home.az; this.cam.el = this.home.el; this.cam.zoom = 1;
    this.redraw();
  };
  Group.prototype.view = function (host, label) {
    var v = new View(this, host, label);
    this.views.push(v);
    return v;
  };
  Group.prototype.dispose = function () {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.views.forEach(function (v) { v.dispose(); });
    this.views = [];
  };
  // Column-major view-projection matrix for a canvas of the given aspect ratio.
  Group.prototype.matrix = function (aspect) {
    var c = this.cam, t = this.target, d = this.dist * c.zoom, ce = Math.cos(c.el);
    var back = [ce * Math.cos(c.az), ce * Math.sin(c.az), Math.sin(c.el)];
    var eye = [t[0] + back[0] * d, t[1] + back[1] * d, t[2] + back[2] * d];
    var f = [-back[0], -back[1], -back[2]], r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
    var near = Math.max(0.01, d * 0.05), far = d + this.radius * 3;
    var sy = 1 / TAN, sx = sy / aspect, A = (far + near) / (near - far), B = 2 * far * near / (near - far);
    var tx = -dot(r, eye), ty = -dot(u, eye), tz = dot(f, eye);
    return new Float32Array([
      sx * r[0], sy * u[0], -A * f[0], f[0],
      sx * r[1], sy * u[1], -A * f[1], f[1],
      sx * r[2], sy * u[2], -A * f[2], f[2],
      sx * tx, sy * ty, A * tz + B, -tz]);
  };

  /* ---------- one canvas ---------- */
  var VERT = "attribute vec3 a_pos;attribute vec3 a_col;uniform mat4 u_mvp;uniform vec3 u_lo,u_ext;uniform float u_size,u_max;" +
    "varying vec3 v_col;void main(){gl_Position=u_mvp*vec4(u_lo+a_pos*u_ext,1.0);" +
    "gl_PointSize=clamp(u_size/max(gl_Position.w,1e-3),1.0,u_max);v_col=a_col;}";
  var FRAG = "precision mediump float;varying vec3 v_col;uniform float u_round;void main(){" +
    "if(u_round>0.5){vec2 d=gl_PointCoord-vec2(0.5);if(dot(d,d)>0.25)discard;}gl_FragColor=vec4(v_col,1.0);}";

  function View(group, host, label) {
    var v = this;
    v.group = group;
    v.label = label;
    v.data = null; v.src = null; v.want = null; v.loading = null; v.token = 0; v.gl = null; v.dead = false;
    v.canvas = document.createElement("canvas");
    v.canvas.className = "v3d-canvas";
    v.canvas.tabIndex = 0;
    v.canvas.setAttribute("role", "img");
    v.canvas.setAttribute("aria-label", label + ". Drag to orbit, scroll or pinch to zoom; arrow keys rotate, + and - zoom.");
    v.status = document.createElement("p");
    v.status.className = "v3d-status";
    v.status.setAttribute("aria-live", "polite");
    v.status.textContent = "Loading the 3D view…";
    var bar = document.createElement("div");
    bar.className = "v3d-bar";
    var hint = document.createElement("span");
    hint.className = "v3d-hint";
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    hint.textContent = coarse ? "Drag to orbit · pinch to zoom" : "Drag to orbit · scroll to zoom";
    var reset = document.createElement("button");
    reset.type = "button";
    reset.className = "v3d-reset";
    reset.textContent = "Reset";
    reset.setAttribute("aria-label", "Reset the 3D view");
    reset.addEventListener("click", function () { group.reset(); });
    bar.appendChild(hint);
    bar.appendChild(reset);
    host.appendChild(v.canvas);
    host.appendChild(v.status);
    host.appendChild(bar);
    v.bind();
    if ("IntersectionObserver" in window) {
      v.io = new IntersectionObserver(function (es) {
        if (!es.some(function (e) { return e.isIntersecting; })) return;
        v.io.disconnect(); // loads once, when first near the viewport
        v.near = true;
        v.start();
      }, { rootMargin: "300px 0px" });
      v.io.observe(v.canvas);
    } else v.near = true;
    if ("ResizeObserver" in window) {
      v.ro = new ResizeObserver(function () { v.group.redraw(); });
      v.ro.observe(v.canvas);
    } else {
      v.onresize = function () { v.group.redraw(); };
      window.addEventListener("resize", v.onresize);
    }
  }

  // Show a source ({kind: "points", ...scan3d} or {kind: "mesh", url}); the camera is kept. onfail(error) runs
  // when it cannot be shown, so the caller can put the fixed images back.
  View.prototype.show = function (src, onfail) {
    var key = sourceKey(src);
    this.src = src;
    this.onfail = onfail;
    if (key !== this.want) { this.want = key; this.token++; } // a newer source makes pending loads stale
    this.start();
  };

  View.prototype.start = function () {
    var v = this, token = v.token, src = v.src;
    if (v.dead || !v.near || !src) return;
    var ok = !!v.gl;
    if (!ok) { try { ok = v.init(); } catch (e) { ok = false; } }
    if (!ok) { v.fail(new Error("WebGL is unavailable"), token); return; }
    var key = sourceKey(src);
    if ((v.data && v.data.key === key) || v.loading === key) return;
    v.loading = key;
    v.status.hidden = false;
    v.status.textContent = "Loading the 3D view…";
    loadSource(src).then(function (d) {
      if (v.dead || token !== v.token) return;
      v.loading = null;
      v.data = { key: key, d: d };
      v.upload();
      v.status.hidden = true;
      v.canvas.setAttribute("data-state", "ready");
      v.group.redraw();
    }, function (e) { v.fail(e, token); });
  };

  View.prototype.fail = function (e, token) {
    if (this.dead || token !== this.token) return;
    this.loading = null;
    this.canvas.setAttribute("data-state", "failed");
    this.status.textContent = "The 3D view could not be loaded.";
    if (this.onfail) this.onfail(e);
  };

  View.prototype.init = function () {
    var v = this, c = v.canvas, gl = null;
    try { gl = c.getContext && (c.getContext("webgl", { antialias: true }) || c.getContext("experimental-webgl")); } catch (e) { gl = null; }
    if (!gl) return false;
    function shader(kind, text) {
      var s = gl.createShader(kind);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    v.gl = gl;
    v.prog = p;
    v.loc = {};
    ["u_mvp", "u_lo", "u_ext", "u_size", "u_max", "u_round"].forEach(function (n) { v.loc[n] = gl.getUniformLocation(p, n); });
    v.aPos = gl.getAttribLocation(p, "a_pos");
    v.aCol = gl.getAttribLocation(p, "a_col");
    v.lose = gl.getExtension("WEBGL_lose_context");
    v.bufs = null;
    return true;
  };

  View.prototype.upload = function () {
    var gl = this.gl, d = this.data && this.data.d;
    if (!gl || !d || gl.isContextLost()) return;
    if (this.bufs) { gl.deleteBuffer(this.bufs[0]); gl.deleteBuffer(this.bufs[1]); }
    var pos = gl.createBuffer(), col = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pos);
    gl.bufferData(gl.ARRAY_BUFFER, d.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, col);
    gl.bufferData(gl.ARRAY_BUFFER, d.col, gl.STATIC_DRAW);
    this.bufs = [pos, col];
  };

  View.prototype.render = function () {
    var v = this, gl = v.gl, d = v.data && v.data.d, c = v.canvas;
    if (v.dead || !gl || !d || !v.bufs || gl.isContextLost()) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (!w || !h) return; // hidden tab: drawn again when it is shown
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.961, 0.961, 0.961, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(v.prog);
    var pts = d.kind === "points";
    gl.uniformMatrix4fv(v.loc.u_mvp, false, v.group.matrix(w / h));
    gl.uniform3fv(v.loc.u_lo, d.lo);
    gl.uniform3fv(v.loc.u_ext, d.ext);
    gl.uniform1f(v.loc.u_size, v.group.spot * h / (2 * TAN));
    gl.uniform1f(v.loc.u_max, 10 * dpr);
    gl.uniform1f(v.loc.u_round, pts ? 1 : 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, v.bufs[0]);
    gl.enableVertexAttribArray(v.aPos);
    gl.vertexAttribPointer(v.aPos, 3, pts ? gl.UNSIGNED_SHORT : gl.FLOAT, pts, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, v.bufs[1]);
    gl.enableVertexAttribArray(v.aCol);
    gl.vertexAttribPointer(v.aCol, 3, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.drawArrays(pts ? gl.POINTS : gl.TRIANGLES, 0, d.count);
  };

  View.prototype.bind = function () {
    var v = this, c = v.canvas, g = v.group, ptrs = {}, n = 0, pinch = 0;
    function spread() {
      var k = Object.keys(ptrs);
      return k.length < 2 ? 0 : Math.hypot(ptrs[k[0]][0] - ptrs[k[1]][0], ptrs[k[0]][1] - ptrs[k[1]][1]);
    }
    c.addEventListener("pointerdown", function (e) {
      if (e.button !== undefined && e.button > 0) return;
      try { c.setPointerCapture(e.pointerId); } catch (x) { /* capture is optional */ }
      if (!ptrs[e.pointerId]) n++;
      ptrs[e.pointerId] = [e.clientX, e.clientY];
      pinch = spread();
      try { c.focus({ preventScroll: true }); } catch (x) { c.focus(); }
      c.classList.add("grabbing");
    });
    c.addEventListener("pointermove", function (e) {
      var p = ptrs[e.pointerId];
      if (!p) return;
      var dx = e.clientX - p[0], dy = e.clientY - p[1];
      ptrs[e.pointerId] = [e.clientX, e.clientY];
      if (n === 1) {
        var k = 4.5 / Math.max(240, c.clientWidth); // about a turn across the canvas width
        g.orbit(-dx * k, dy * k);
      } else {
        var s = spread();
        if (pinch && s) g.zoomBy(pinch / s);
        pinch = s;
      }
    });
    function up(e) {
      if (!ptrs[e.pointerId]) return;
      delete ptrs[e.pointerId];
      n--;
      pinch = spread();
      if (!n) c.classList.remove("grabbing");
    }
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    // The wheel zooms once the view is in use (focused by a click, a drag or the keyboard) or with Ctrl/Cmd,
    // so scrolling the page past the view is never captured.
    c.addEventListener("wheel", function (e) {
      if (document.activeElement !== c && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      var dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
      g.zoomBy(Math.exp(clamp(dy, -200, 200) * 0.0015));
    }, { passive: false });
    c.addEventListener("keydown", function (e) {
      var step = 0.12, act = {
        ArrowLeft: function () { g.orbit(step, 0); }, ArrowRight: function () { g.orbit(-step, 0); },
        ArrowUp: function () { g.orbit(0, step); }, ArrowDown: function () { g.orbit(0, -step); },
        "+": function () { g.zoomBy(0.88); }, "=": function () { g.zoomBy(0.88); }, "-": function () { g.zoomBy(1 / 0.88); }
      }[e.key];
      if (act) { e.preventDefault(); act(); }
    });
    c.addEventListener("webglcontextlost", function (e) { e.preventDefault(); v.bufs = null; });
    c.addEventListener("webglcontextrestored", function () {
      if (v.dead) return;
      v.gl = null;
      try { if (!v.init()) return; } catch (e) { return; }
      v.upload();
      g.redraw();
    });
  };

  View.prototype.dispose = function () {
    this.dead = true;
    if (this.io) this.io.disconnect();
    if (this.ro) this.ro.disconnect();
    if (this.onresize) window.removeEventListener("resize", this.onresize);
    if (this.lose && this.gl && !this.gl.isContextLost()) this.lose.loseContext();
    this.gl = null; this.bufs = null; this.data = null;
  };

  window.OmniScene3D = {
    group: function (scan) { return new Group(scan); },
    decodeGLB: decodeGLB
  };
})();
