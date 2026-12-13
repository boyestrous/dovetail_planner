// STEP (ISO 10303-21, AP214) export: one closed B-rep solid per board, each its own named product,
// so FreeCAD and other CAD programs import them as separate objects. No libraries.
//
// A board is a stack of layers along the model's y axis. Each layer is a set of non-overlapping convex
// or simple polygons in the (x, z) plane that together make its cross-section. `gaps[i]` lists the
// polygons covered by layer i+1 but not by layer i (the floor between them, facing -y).
(function () {
  'use strict';
  const EPS = 1e-6;

  const signedArea = P => { let s = 0; for (let i = 1; i < P.length - 1; i++) s += (P[i][1] - P[0][1]) * (P[i + 1][0] - P[0][0]) - (P[i][0] - P[0][0]) * (P[i + 1][1] - P[0][1]); return s; };
  function clean(poly) {
    let P = poly.filter((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > EPS; });
    if (P.length < 3 || Math.abs(signedArea(P)) < EPS) return null;
    return signedArea(P) < 0 ? P.reverse() : P;   // positive = cap facing +y
  }

  // Make every polygon carry every vertex that lies on its edges, so neighbouring faces share edges exactly.
  function conform(polys) {
    const pool = [];
    const snap = p => { for (let i = 0; i < pool.length; i++) if (Math.hypot(pool[i][0] - p[0], pool[i][1] - p[1]) < 1e-5) return i; pool.push(p); return pool.length - 1; };
    const ids = polys.map(P => P.map(snap));
    return {pool, polys: ids.map(I => {
      const out = [];
      I.forEach((a, k) => {
        const b = I[(k + 1) % I.length], p = pool[a], q = pool[b], dx = q[0] - p[0], dz = q[1] - p[1], L2 = dx * dx + dz * dz;
        out.push(a);
        const on = [];
        pool.forEach((r, i) => {
          if (i === a || i === b) return;
          const t = ((r[0] - p[0]) * dx + (r[1] - p[1]) * dz) / L2;
          if (t <= 1e-9 || t >= 1 - 1e-9) return;
          if (Math.abs((r[0] - p[0]) * dz - (r[1] - p[1]) * dx) / Math.sqrt(L2) < 1e-5) on.push([t, i]);
        });
        on.sort((u, v) => u[0] - v[0]).forEach(([, i]) => out.push(i));
      });
      return out;
    })};
  }

  // Faces of one board as loops of [poolIndex, y], counter-clockwise seen from outside.
  function boardFaces(board) {
    const all = [], tag = [];
    board.layers.forEach((L, li) => L.pieces.forEach(p => { const c = clean(p); if (c) { all.push(c); tag.push(['L', li]); } }));
    (board.gaps || []).forEach((G, gi) => G.forEach(p => { const c = clean(p); if (c) { all.push(c); tag.push(['G', gi]); } }));
    const {pool, polys} = conform(all);
    const faces = [], layerPolys = board.layers.map(() => []), gapPolys = board.layers.map(() => []);
    polys.forEach((P, i) => (tag[i][0] === 'L' ? layerPolys : gapPolys)[tag[i][1]].push(P));
    const last = board.layers.length - 1;
    board.layers.forEach((L, li) => {
      if (li === 0) for (const P of layerPolys[li]) faces.push(P.slice().reverse().map(v => [v, L.y0]));
      if (li === last) for (const P of layerPolys[li]) faces.push(P.map(v => [v, L.y1]));
      else for (const P of gapPolys[li]) faces.push(P.slice().reverse().map(v => [v, L.y1]));
      const edges = new Set();
      for (const P of layerPolys[li]) P.forEach((a, k) => edges.add(a + '>' + P[(k + 1) % P.length]));
      for (const e of edges) {
        const [a, b] = e.split('>');
        if (!edges.has(b + '>' + a)) faces.push([[+a, L.y0], [+b, L.y0], [+b, L.y1], [+a, L.y1]]);
      }
    });
    return {pool, faces};
  }

  function check(faces) {
    const use = new Map();
    for (const F of faces) F.forEach((v, k) => {
      const w = F[(k + 1) % F.length], a = v.join('@'), b = w.join('@');
      const key = a < b ? a + '|' + b : b + '|' + a;
      use.set(key, (use.get(key) || 0) + (a < b ? 1 : -1) * 1000 + 1);
    });
    for (const n of use.values()) if (n !== 2) return false;   // used twice, once each way
    return true;
  }

  const num = v => { let s = String(+(+v).toFixed(6)); if (s === '-0') s = '0'; return /[.eE]/.test(s) ? s : s + '.'; };
  const str = s => "'" + String(s).replace(/'/g, "''") + "'";

  function build(boards, fileName) {
    const out = [];
    let id = 0;
    const E = s => { out.push('#' + (++id) + '=' + s + ';'); return '#' + id; };
    const ctx = E("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
    E(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${ctx})`);
    const pctx = E(`PRODUCT_CONTEXT('',${ctx},'mechanical')`);
    const pdctx = E(`PRODUCT_DEFINITION_CONTEXT('part definition',${ctx},'design')`);
    const lu = E('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
    const au = E('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
    const su = E('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
    const unc = E(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),${lu},'distance_accuracy_value','confusion accuracy')`);
    const gctx = E(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${lu},${au},${su}))REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY'))`);
    const pt = p => E(`CARTESIAN_POINT('',(${p.map(num).join(',')}))`);
    const dir = d => E(`DIRECTION('',(${d.map(num).join(',')}))`);
    const origin = pt([0, 0, 0]), zA = dir([0, 0, 1]), xA = dir([1, 0, 0]);
    // Model (x, y, z) -> file (x, z, -y): z up, the joint at the top.
    const P3 = (pool, [i, y]) => [pool[i][0], pool[i][1], -y];

    for (const board of boards) {
      const {pool, faces} = boardFaces(board);
      if (!check(faces)) throw new Error('The ' + board.name.toLowerCase() + ' did not form a closed solid.');
      const vid = new Map(), eid = new Map();
      const vert = v => { const k = v.join('@'); if (!vid.has(k)) vid.set(k, E(`VERTEX_POINT('',${pt(P3(pool, v))})`)); return vid.get(k); };
      const faceIds = faces.map(F => {
        const Q = F.map(v => P3(pool, v));
        const n = [0, 0, 0];
        Q.forEach((p, k) => { const q = Q[(k + 1) % Q.length]; n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]); });
        const nl = Math.hypot(...n);
        const oe = F.map((v, k) => {
          const w = F[(k + 1) % F.length], a = v.join('@'), b = w.join('@'), fwd = a < b, key = fwd ? a + '|' + b : b + '|' + a;
          if (!eid.has(key)) {
            const [s, t] = fwd ? [v, w] : [w, v], ps = P3(pool, s), pe = P3(pool, t);
            const d = [pe[0] - ps[0], pe[1] - ps[1], pe[2] - ps[2]], L = Math.hypot(...d);
            const line = E(`LINE('',${pt(ps)},${E(`VECTOR('',${dir(d.map(c => c / L))},${num(L)})`)})`);
            eid.set(key, E(`EDGE_CURVE('',${vert(s)},${vert(t)},${line},.T.)`));
          }
          return E(`ORIENTED_EDGE('',*,*,${eid.get(key)},${fwd ? '.T.' : '.F.'})`);
        });
        const d0 = [Q[1][0] - Q[0][0], Q[1][1] - Q[0][1], Q[1][2] - Q[0][2]], l0 = Math.hypot(...d0);
        const plane = E(`PLANE('',${E(`AXIS2_PLACEMENT_3D('',${pt(Q[0])},${dir(n.map(c => c / nl))},${dir(d0.map(c => c / l0))})`)})`);
        const loop = E(`EDGE_LOOP('',(${oe.join(',')}))`);
        return E(`ADVANCED_FACE('',(${E(`FACE_OUTER_BOUND('',${loop},.T.)`)}),${plane},.T.)`);
      });
      const shell = E(`CLOSED_SHELL('',(${faceIds.join(',')}))`);
      const brep = E(`MANIFOLD_SOLID_BREP(${str(board.name)},${shell})`);
      const prod = E(`PRODUCT(${str(board.name)},${str(board.name)},'',(${pctx}))`);
      E(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${prod}))`);
      const pdf = E(`PRODUCT_DEFINITION_FORMATION('','',${prod})`);
      const pd = E(`PRODUCT_DEFINITION('design','',${pdf},${pdctx})`);
      const pds = E(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
      const rep = E(`ADVANCED_BREP_SHAPE_REPRESENTATION(${str(board.name)},(${E(`AXIS2_PLACEMENT_3D('',${origin},${zA},${xA})`)},${brep}),${gctx})`);
      E(`SHAPE_DEFINITION_REPRESENTATION(${pds},${rep})`);
    }
    const stamp = new Date().toISOString().slice(0, 19);
    return ['ISO-10303-21;', 'HEADER;',
      "FILE_DESCRIPTION(('Dovetail joint, units mm'),'2;1');",
      `FILE_NAME(${str(fileName)},'${stamp}',(''),(''),'Dovetail layout planner','','');`,
      "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", 'ENDSEC;', 'DATA;',
      ...out, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
  }

  // Signed volume of a board's closed faces, for checks.
  function volume(board) {
    const {pool, faces} = boardFaces(board);
    let V = 0;
    for (const F of faces) {
      const Q = F.map(v => [pool[v[0]][0], v[1], pool[v[0]][1]]);
      for (let k = 1; k < Q.length - 1; k++) {
        const [a, b, c] = [Q[0], Q[k], Q[k + 1]];
        V += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      }
    }
    return {V, closed: check(faces)};
  }

  window.DoveSTEP = {build, volume};
})();
