// Dovetail 3D viewer and STL export. Plain WebGL, no libraries, works from file://.
// Input: a list of prisms, each a convex polygon in the model's (x, z) plane extruded along y.
// Model axes: x across the board width, z into the pin board's thickness, y along the pin board's length.
(function () {
  'use strict';
  const COL = {tail: [0.89, 0.75, 0.54], pin: [0.68, 0.47, 0.27]};
  const FOV = 35 * Math.PI / 180;
  let gl, cv, prog, triBuf, lineBuf, nTri = 0, nLine = 0, tri = new Float32Array(0);
  let prisms = [], sep = 0, slide = 40;
  let yaw = -0.65, pitch = 0.5, zoom = 1, center = [0, 0, 0], radius = 100;

  // Model (x, y, z) -> view world: turned 180° about x so the joint sits on top and the pin board hangs down.
  const W = (x, y, z) => [x, -y, -z];

  function prism(poly, y0, y1, col, T, Lns) {
    let P = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
    if (P.length < 3 || y1 - y0 < 1e-9) return;
    let s = 0;
    for (let i = 1; i < P.length - 1; i++) {
      const u = [P[i][0] - P[0][0], P[i][1] - P[0][1]], v = [P[i + 1][0] - P[0][0], P[i + 1][1] - P[0][1]];
      s += u[1] * v[0] - u[0] * v[1];
    }
    if (Math.abs(s) < 1e-9) return;
    if (s < 0) P = P.slice().reverse();
    const B = P.map(([x, z]) => W(x, y0, z)), U = P.map(([x, z]) => W(x, y1, z)), n = P.length;
    const t = (a, b, c) => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
      const l = Math.hypot(nx, ny, nz); if (l < 1e-12) return;
      for (const p of [a, b, c]) T.push(p[0], p[1], p[2], nx / l, ny / l, nz / l, col[0], col[1], col[2]);
    };
    for (let i = 1; i < n - 1; i++) { t(U[0], U[i], U[i + 1]); t(B[0], B[i + 1], B[i]); }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      t(B[i], B[j], U[j]); t(B[i], U[j], U[i]);
      Lns.push(...U[i], ...U[j], ...B[i], ...B[j], ...B[i], ...U[i]);
    }
  }

  function build() {
    const T = [], L = [];
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of prisms) {
      const dy = p.part === 'tail' ? -sep * slide : 0;
      prism(p.poly, p.y0 + dy, p.y1 + dy, COL[p.part], T, L);
    }
    for (let i = 0; i < T.length; i += 9) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], T[i + k]); hi[k] = Math.max(hi[k], T[i + k]); }
    tri = new Float32Array(T); nTri = T.length / 9; nLine = L.length / 3;
    if (nTri) { center = lo.map((v, k) => (v + hi[k]) / 2); radius = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2; }
    if (!gl) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, triBuf); gl.bufferData(gl.ARRAY_BUFFER, tri, gl.STATIC_DRAW);
    const LV = new Float32Array(nLine * 9);
    for (let i = 0; i < nLine; i++) LV.set([L[i * 3], L[i * 3 + 1], L[i * 3 + 2], 0, 0, 1, 0, 0, 0], i * 9);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuf); gl.bufferData(gl.ARRAY_BUFFER, LV, gl.STATIC_DRAW);
  }

  // 4x4 matrices, column-major.
  const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const tr = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const rx = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
  const ry = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
  const persp = (f, asp, n, fa) => { const t = 1 / Math.tan(f / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0]; };

  function draw() {
    if (!gl) return;
    const w = cv.width, h = cv.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!nTri) return;
    const dist = radius / Math.sin(FOV / 2) * 1.05 * zoom;
    const rot = mul(rx(pitch), ry(yaw));
    const view = mul(tr(0, 0, -dist), mul(rot, tr(-center[0], -center[1], -center[2])));
    const M = mul(persp(FOV, w / h, Math.max(dist - radius * 2, dist * 0.01), dist + radius * 2), view);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(prog.M, false, new Float32Array(M));
    gl.uniformMatrix3fv(prog.R, false, new Float32Array([rot[0], rot[1], rot[2], rot[4], rot[5], rot[6], rot[8], rot[9], rot[10]]));
    const bind = b => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.vertexAttribPointer(prog.p, 3, gl.FLOAT, false, 36, 0);
      gl.vertexAttribPointer(prog.n, 3, gl.FLOAT, false, 36, 12);
      gl.vertexAttribPointer(prog.c, 3, gl.FLOAT, false, 36, 24);
    };
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
    gl.uniform1f(prog.L, 0); bind(triBuf); gl.drawArrays(gl.TRIANGLES, 0, nTri);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.uniform1f(prog.L, 1); bind(lineBuf); gl.drawArrays(gl.LINES, 0, nLine);
  }

  function initGL() {
    gl = cv.getContext('webgl', {antialias: true, alpha: true});
    if (!gl) return false;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, `
      attribute vec3 p; attribute vec3 n; attribute vec3 c;
      uniform mat4 M; uniform mat3 R; uniform float L; varying vec3 v;
      void main() {
        gl_Position = M * vec4(p, 1.0);
        vec3 nn = normalize(R * n);
        float k = max(dot(nn, normalize(vec3(0.4, 0.7, 0.6))), 0.0);
        float f = max(dot(nn, normalize(vec3(-0.6, -0.2, 0.5))), 0.0);
        v = L > 0.5 ? vec3(0.2, 0.13, 0.08) : c * (0.38 + 0.55 * k + 0.17 * f);
      }`));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec3 v; void main() { gl_FragColor = vec4(v, 1.0); }`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return false; }
    for (const a of ['p', 'n', 'c']) { prog[a] = gl.getAttribLocation(prog, a); gl.enableVertexAttribArray(prog[a]); }
    for (const u of ['M', 'R', 'L']) prog[u] = gl.getUniformLocation(prog, u);
    triBuf = gl.createBuffer(); lineBuf = gl.createBuffer();
    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  function resize() {
    const d = window.devicePixelRatio || 1, w = Math.round(cv.clientWidth * d), h = Math.round(cv.clientHeight * d);
    if (w && h && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; }
    draw();
  }

  function bindInput() {
    const pts = new Map(); let pinch = 0;
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
    cv.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      const [px, py] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) {
        yaw += (e.clientX - px) * 0.01;
        pitch = Math.max(-1.55, Math.min(1.55, pitch + (e.clientY - py) * 0.01));
      } else if (pts.size === 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoom = Math.max(0.2, Math.min(5, zoom * pinch / d));
        pinch = d;
      }
      draw();
    });
    const up = e => { pts.delete(e.pointerId); pinch = 0; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(0.2, Math.min(5, zoom * Math.exp(e.deltaY * 0.0015))); draw(); }, {passive: false});
    cv.addEventListener('keydown', e => {
      const k = {ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1]}[e.key];
      if (k) { yaw += k[0]; pitch = Math.max(-1.55, Math.min(1.55, pitch + k[1])); }
      else if (e.key === '+' || e.key === '=') zoom = Math.max(0.2, zoom / 1.15);
      else if (e.key === '-') zoom = Math.min(5, zoom * 1.15);
      else return;
      e.preventDefault(); draw();
    });
  }

  // Binary STL in millimetres, Z up.
  function stl() {
    const n = nTri / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
    const head = 'Dovetail joint, units mm';
    for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
    dv.setUint32(80, n, true);
    let o = 84;
    const put = (x, y, z) => { dv.setFloat32(o, x, true); dv.setFloat32(o + 4, -z, true); dv.setFloat32(o + 8, y, true); o += 12; };
    for (let t = 0; t < n; t++) {
      const b = t * 27;
      put(tri[b + 3], tri[b + 4], tri[b + 5]);
      for (let v = 0; v < 3; v++) put(tri[b + v * 9], tri[b + v * 9 + 1], tri[b + v * 9 + 2]);
      dv.setUint16(o, 0, true); o += 2;
    }
    return buf;
  }

  window.Dove3D = {
    mount(canvas) {
      cv = canvas;
      const ok = initGL();
      bindInput();
      const ro = new ResizeObserver(resize); ro.observe(cv);
      return ok;
    },
    update(list, opts) { prisms = list; slide = opts.slide; build(); draw(); },
    separate(v) { sep = v; build(); draw(); },
    resetView() { yaw = -0.65; pitch = 0.5; zoom = 1; draw(); },
    stl,
    triangles: () => nTri / 3,
  };
})();
