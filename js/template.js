// Full-size printable templates as a PDF, written by hand (no libraries).
// All geometry is in millimetres. Boards wider than the paper are split into overlapping parts,
// each with a ruler so the parts can be lined up and the print scale checked.
(function () {
  'use strict';
  const PT = 72 / 25.4;                    // points per mm
  const PAPER = {a4: [210, 297], letter: [215.9, 279.4]};
  const M = 10, OV = 20, TITLE = 11, RULER = 12, GAP = 6;
  const ascii = s => String(s).replace(/″/g, ' in').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/·/g, '-').replace(/[^\x20-\x7e]/g, '');
  const esc = s => ascii(s).replace(/([\\()])/g, '\\$1');
  const n = v => String(Math.round(v * 1000) / 1000);

  // Where a horizontal line at depth z crosses the polygons: list of [x0, x1] inside them.
  function intervals(polys, z) {
    const out = [];
    for (const P of polys) {
      const xs = [];
      P.forEach((p, i) => { const q = P[(i + 1) % P.length]; if ((p[1] <= z) !== (q[1] <= z)) xs.push(p[0] + (z - p[1]) / (q[1] - p[1]) * (q[0] - p[0])); });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
    }
    return out;
  }

  // A page that takes drawing commands in mm, y measured down from the top.
  function page(W, H) {
    const c = [];
    const X = x => n(x * PT), Y = y => n((H - y) * PT);
    const path = (pts, close) => pts.map((p, i) => `${X(p[0])} ${Y(p[1])} ${i ? 'l' : 'm'}`).join(' ') + (close ? ' h' : '');
    return {
      W, H, c,
      stroke(pts, {close = false, w = 0.3, gray = 0, dash = null} = {}) {
        c.push(`q ${gray} G ${n(w * PT)} w [${dash ? dash.map(d => n(d * PT)).join(' ') : ''}] 0 d 1 J ${path(pts, close)} S Q`);
      },
      fill(pts, gray) { c.push(`q ${gray} g ${path(pts, true)} f Q`); },
      text(x, y, size, s, {align = 'left', bold = false, gray = 0} = {}) {
        const wid = ascii(s).length * size * 0.5 / PT;
        const x0 = align === 'center' ? x - wid / 2 : align === 'right' ? x - wid : x;
        c.push(`q ${gray} g BT /${bold ? 'F2' : 'F1'} ${size} Tf ${X(x0)} ${Y(y)} Td (${esc(s)}) Tj ET Q`);
      },
      clip(x, y, w, h) { c.push(`q ${X(x)} ${Y(y + h)} ${n(w * PT)} ${n(h * PT)} re W n`); },
      unclip() { c.push('Q'); },
    };
  }

  function pdfFile(pages) {
    const objs = [null, '<< /Type /Catalog /Pages 2 0 R >>', null,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    const kids = [];
    for (const p of pages) {
      const body = p.c.join('\n');
      objs.push(`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
      objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.W * PT)} ${n(p.H * PT)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${objs.length - 1} 0 R >>`);
      kids.push(objs.length - 1);
    }
    objs[2] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const off = [];
    for (let i = 1; i < objs.length; i++) { off[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const x = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
         + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return out;
  }

  // The templates for one joint. g draws in template coordinates: x from the board's left edge, y down from the template's top.
  function templates(G) {
    const {w, d, tt, lap, D, pt, pp, blind} = G, list = [];
    const edges = (g, h) => { g.stroke([[0, 0], [0, h]], {w: 0.35}); g.stroke([[w, 0], [w, h]], {w: 0.35}); };
    const base = (g, y, label) => {
      g.stroke([[-4, y], [w + 4, y]], {w: 0.3, dash: [2, 1.2]});
      g.text(w, y - 1.2, 7, label, {align: 'right'});
    };
    // Tail board face: the end of the board at the top.
    const hA = pt + D + 16;
    list.push({title: 'Tail board, face', note: 'Top edge on the end of the board, side edges on its edges. Grey is waste.', h: hA, draw(g) {
      const T = pl => pl.map(([x, y]) => [x, y + pt]);
      g.fill([[0, 0], [w, 0], [w, pt + D], [0, pt + D]], 0.82);
      for (const pl of G.tails) g.fill(T(pl), 1);
      for (const pl of G.tails) g.stroke(T(pl), {close: true, w: 0.35});
      edges(g, hA);
      g.stroke([[0, 0], [w, 0]], {w: 0.35});
      if (pt) { g.stroke([[0, pt], [w, pt]], {w: 0.2, dash: [0.6, 0.8], gray: 0.3}); g.text(w - 2, pt + 2.6, 6, 'pin board face', {gray: 0.3, align: 'right'}); }
      base(g, pt + D, 'baseline');
    }});
    // Pin board end grain: outside face at the top.
    list.push({title: 'Pin board, end grain', note: 'Top edge on the outside face. Grey is waste' + (blind ? '; the lap stays solid.' : '.'), h: d, draw(g) {
      const R = [[0, 0], [w, 0], [w, d], [0, d]];
      for (const pl of G.sockets) g.fill(pl, 0.82);
      for (const pl of G.sockets) g.stroke(pl, {close: true, w: 0.35});
      g.stroke(R, {close: true, w: 0.35});
      if (lap) { g.stroke([[0, lap], [w, lap]], {w: 0.2, dash: [0.6, 0.8], gray: 0.3}); }
    }});
    // Pin board faces: where the sockets cross each face, from the end down to the baseline.
    const hF = pp + tt + 10;
    const face = (title, z, note) => list.push({title, note, h: hF, draw(g) {
      for (const [a, b] of intervals(G.sockets, z)) {
        g.fill([[a, 0], [b, 0], [b, pp + tt], [a, pp + tt]], 0.82);
        g.stroke([[a, 0], [a, pp + tt]], {w: 0.35}); g.stroke([[b, 0], [b, pp + tt]], {w: 0.35});
      }
      edges(g, hF);
      g.stroke([[0, 0], [w, 0]], {w: 0.35});
      if (pp) { g.stroke([[0, pp], [w, pp]], {w: 0.2, dash: [0.6, 0.8], gray: 0.3}); g.text(w - 2, pp + 2.6, 6, 'tail board face', {gray: 0.3, align: 'right'}); }
      base(g, pp + tt, 'baseline');
    }});
    if (!blind) face('Pin board, outside face', 0.001, 'Top edge on the end of the board. Saw on the waste side of each line.');
    face('Pin board, inside face', d - 0.001, 'Top edge on the end of the board. Saw on the waste side of each line.');
    return list;
  }

  function ruler(g, x0, x1, y, unit) {
    const step = unit === 'in' ? 25.4 / 8 : 1, every = unit === 'in' ? 8 : 10, label = unit === 'in' ? 8 : 50;
    g.stroke([[Math.max(x0, 0), y], [x1, y]], {w: 0.25});
    for (let i = 0; i * step <= x1 + 1e-6; i++) {
      const x = i * step;
      if (x < x0 - 1e-6) continue;
      const big = i % label === 0, mid = i % every === 0 || (unit === 'in' && i % 4 === 0);
      if (unit !== 'in' && !mid && !big && i % 5) continue;
      g.stroke([[x, y], [x, y + (big ? 3.5 : mid ? 2.5 : 1.5)]], {w: 0.2});
      if (big) g.text(x, y + 7, 6.5, unit === 'in' ? (i / 8) + ' in' : x + ' mm', {align: 'center'});
    }
  }

  function build(G) {
    const [pw, ph] = PAPER[G.paper] || PAPER.a4;
    const list = templates(G), xa = -6, xb = G.w + 6, CW = xb - xa;
    const tiles = W => { const PW = W - 2 * M; return CW <= PW ? 1 : Math.ceil((CW - OV) / (PW - OV)); };
    // Portrait unless that takes two or more pages; then landscape.
    const portrait = layout(pw, ph);
    return pdfFile(portrait.length >= 2 ? layout(ph, pw) : portrait);

  function layout(W, H) {
    const PW = W - 2 * M, nt = tiles(W);
    // One piece per template per tile, packed down the pages.
    const pieces = [];
    list.forEach((t, ti) => { for (let i = 0; i < nt; i++) pieces.push({t, ti, i, x0: nt === 1 ? xa - (PW - CW) / 2 : xa + i * (PW - OV)}); });
    const pages = [];
    let pg = null, y = 0;
    const header = 20;
    for (const pc of pieces) {
      const h = TITLE + pc.t.h + RULER;
      if (!pg || y + h > H - M) { pg = page(W, H); pages.push(pg); y = M + header; }
      const g0 = pg, ox = M - pc.x0, oy = y + TITLE;
      const g = {
        stroke: (pts, o) => g0.stroke(pts.map(([a, b]) => [a + ox, b + oy]), o),
        fill: (pts, c) => g0.fill(pts.map(([a, b]) => [a + ox, b + oy]), c),
        text: (a, b, s, str, o) => g0.text(a + ox, b + oy, s, str, o),
      };
      g0.text(M, y + 4, 9.5, `${pc.ti + 1}. ${pc.t.title}` + (nt > 1 ? ` (part ${pc.i + 1} of ${nt})` : ''), {bold: true});
      g0.text(M, y + 8.5, 7, pc.t.note + (nt > 1 ? ' Overlap the parts so the rulers line up.' : ''), {gray: 0.25});
      g0.clip(M, oy - 1, PW, pc.t.h + RULER);
      pc.t.draw(g);
      ruler(g, pc.x0, Math.min(pc.x0 + PW, G.w), pc.t.h + 2, G.unit);
      g0.unclip();
      y += h + GAP;
    }
    pages.forEach((p, i) => {
      p.text(M, M + 4, 11, 'Dovetail template, full size', {bold: true});
      p.text(W - M, M + 4, 8, `Page ${i + 1} of ${pages.length}`, {align: 'right'});
      p.text(M, M + 9, 7.5, G.summary);
      p.text(M, M + 13.5, 7.5, 'Print at 100% (Actual size), not Fit to page. Check a ruler: the marks must match a real one.', {bold: true});
    });
    return pages;
  }
  }

  window.DoveTemplate = {build, intervals};
})();
