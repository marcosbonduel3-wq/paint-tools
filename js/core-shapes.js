/* Box and circle in perspective, following the perspective guides. Pure maths; ported from the Swift/Kotlin versions. */
(function (root) {
  'use strict';
  const T = (typeof require !== 'undefined' && typeof module !== 'undefined') ? require('./core-trace.js') : root.Trace;
  const clamp = T.clamp, hyp = T.hyp;
  const S = { minT: 0.03, maxT: 0.92, minSize: 0.02, maxWidth: 1.5, maxHeight: 1.5, minPosition: -0.25, maxPosition: 1.25 };
  const SEGMENTS = 72, MIN_CROSSING = 1e-3, MAX_COORD = 1e6;

  function newShape() {
    return { kind: 'box', plane: 'floor', x: 0.5, y: 0.75, size1: 0.3, size2: 0.3, size3: 0.2, circlesOnFaces: false, showHidden: true, cv: newCurvedBox() };
  }
  // ---------- Box in curved (fisheye) guides ----------
  // A real 3D box standing on the floor. Units: your eye height = 1 (EYE_M metres), eye at the origin, floor at y = -1.
  // x, z: the front-bottom corner on the floor. s1, s2: along the two floor directions of the guides; s3: height.
  const CB = { eyeM: 1.6, minSize: 0.05, maxSize: 30, maxDistance: 60, edgeSteps: 40 };
  function newCurvedBox() { return { x: -0.8, z: 1.1, s1: 1.4, s2: 1.4, s3: 1.6 }; } // close by and taller than eye level, so the curves show
  const v3 = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };
  // dir1/dir2 follow the guides: in 5 point, dir1 runs sideways and dir2 away from you; in 4 point, dir1 to the left point and dir2 to the right one.
  function curvedAxes(c, guides) {
    const five = guides.curve !== 'four';
    return [five ? c.dirs.b : c.dirs.a, five ? c.dirs.a : c.dirs.b, [0, 1, 0]];
  }
  function curvedCorners(cv, axes) {
    const p0 = [cv.x, -1, cv.z], sz = [cv.s1, cv.s2, cv.s3], out = [];
    for (let i = 0; i < 8; i++) { let p = p0; for (let k = 0; k < 3; k++) if (i & (1 << k)) p = v3.add(p, v3.mul(axes[k], sz[k])); out.push(p); }
    return out;
  }
  function projectPath(c, pts) {
    const lines = []; let cur = [];
    for (const p of pts) { const q = c.project(p); if (q.theta > T.CURVE.maxTheta) { if (cur.length > 1) lines.push(cur); cur = []; } else cur.push({ x: q.x, y: q.y }); }
    if (cur.length > 1) lines.push(cur);
    return lines;
  }
  function segment3(a, b, n) { const out = []; for (let i = 0; i <= n; i++) { const t = i / n; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); } return out; }
  function computeCurved(shape, guides, width, height) {
    if (width <= 0 || height <= 0) return { ok: false, problem: 'No room to draw.' };
    const c = T.curveSetup(guides, width, height), axes = curvedAxes(c, guides), cv = shape.cv || newCurvedBox();
    const W = curvedCorners(cv, axes), sz = [cv.s1, cv.s2, cv.s3];
    const faceIdx = (axis, side) => {
      const j = (axis + 1) % 3, l = (axis + 2) % 3, lo = Math.min(j, l), hi = Math.max(j, l);
      return [side << axis, (side << axis) | (1 << lo), (side << axis) | (1 << lo) | (1 << hi), (side << axis) | (1 << hi)];
    };
    // A face is seen from its outside when the eye (the origin) is on the outer side of it.
    const faceVisible = (axis, side) => {
      const ids = faceIdx(axis, side), centre = v3.mul(ids.reduce((a, i) => v3.add(a, W[i]), [0, 0, 0]), 0.25);
      const n = v3.mul(axes[axis], side ? 1 : -1);
      return v3.dot(centre, n) < 0;
    };
    const circleFaceAxis = shape.plane === 'floor' ? 2 : shape.plane === 'wallA' ? 1 : 0;
    const edges = [], ellipses = [], centres = [];
    const addEdge = (a, b, visible) => { for (const pts of projectPath(c, segment3(W[a], W[b], CB.edgeSteps))) edges.push({ pts, from: pts[0], to: pts[pts.length - 1], visible }); };
    if (shape.kind === 'box') {
      for (let axis = 0; axis < 3; axis++) {
        const j = (axis + 1) % 3, l = (axis + 2) % 3;
        for (let bj = 0; bj < 2; bj++) for (let bl = 0; bl < 2; bl++) { const a = (bj << j) | (bl << l); addEdge(a, a | (1 << axis), faceVisible(j, bj) || faceVisible(l, bl)); }
      }
    } else { const q = faceIdx(circleFaceAxis, 0); for (let i = 0; i < 4; i++) addEdge(q[i], q[(i + 1) % 4], true); }
    // The circle that fits a face: its centre, plus half the face along each of the face's two directions.
    const addCircle = (axis, side) => {
      const j = (axis + 1) % 3, l = (axis + 2) % 3, ids = faceIdx(axis, side);
      const centre = v3.mul(ids.reduce((a, i) => v3.add(a, W[i]), [0, 0, 0]), 0.25), u = v3.mul(axes[j], sz[j] / 2), w = v3.mul(axes[l], sz[l] / 2), pts = [];
      for (let i = 0; i <= 72; i++) { const t = 2 * Math.PI * i / 72; pts.push(v3.add(centre, v3.add(v3.mul(u, Math.cos(t)), v3.mul(w, Math.sin(t))))); }
      const lines = projectPath(c, pts), q = c.project(centre);
      if (lines.length === 1) { ellipses.push(lines[0]); if (q.theta <= T.CURVE.maxTheta) centres.push({ x: q.x, y: q.y }); }
    };
    if (shape.kind === 'circle') addCircle(circleFaceAxis, 0);
    else if (shape.circlesOnFaces) for (let axis = 0; axis < 3; axis++) for (let side = 0; side < 2; side++) if (faceVisible(axis, side)) addCircle(axis, side);
    const corners = W.map((p) => { const q = c.project(p); return { x: q.x, y: q.y }; });
    const handles = {};
    for (const hd of shapeHandles(shape)) handles[hd] = hd === 'move' ? corners[0] : hd === 'edge1' ? corners[1] : hd === 'edge2' ? corners[2] : corners[4];
    return { ok: true, geometry: { corners, edges, ellipses, centres, handles, curved: true } };
  }
  function draggedCurved(shape, guides, handle, px, py, width, height) {
    const c = T.curveSetup(guides, width, height), axes = curvedAxes(c, guides), cv = Object.assign({}, shape.cv || newCurvedBox());
    if (handle === 'move') {
      // Where the finger's line of sight meets the floor. Above the horizon there is no floor, so it stays far away.
      const d = c.unproject(px, py);
      let k = d[1] < -1e-4 ? -1 / d[1] : CB.maxDistance;
      const flat = Math.hypot(d[0], d[2]); if (flat * k > CB.maxDistance) k = CB.maxDistance / Math.max(flat, 1e-6);
      cv.x = d[0] * k; cv.z = d[2] * k;
      return Object.assign({}, shape, { cv });
    }
    // Sizes: find the length along that edge whose end lands nearest the finger.
    const k = handle === 'edge1' ? 0 : handle === 'edge2' ? 1 : 2;
    const base = [cv.x, -1, cv.z];
    const dist = (sz) => { const q = c.project(v3.add(base, v3.mul(axes[k], sz))); return q.theta > T.CURVE.maxTheta ? Infinity : Math.hypot(q.x - px, q.y - py); };
    let best = null, bd = Infinity;
    const lo = Math.log(CB.minSize), hi = Math.log(CB.maxSize);
    for (let i = 0; i <= 400; i++) { const sz = Math.exp(lo + (hi - lo) * i / 400), d = dist(sz); if (d < bd) { bd = d; best = sz; } }
    if (best === null) return shape;
    let a = best / 1.02, b = best * 1.02;
    for (let i = 0; i < 40; i++) { const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3; if (dist(m1) < dist(m2)) b = m2; else a = m1; }
    cv['s' + (k + 1)] = clamp((a + b) / 2, CB.minSize, CB.maxSize);
    return Object.assign({}, shape, { cv });
  }
  function defaultShape(mode) {
    const s = newShape();
    if (mode === 'curved') return s;
    if (mode === 'onePoint') Object.assign(s, { x: 0.3, y: 0.72, size1: 0.25, size2: 0.3, size3: 0.2 });
    return s;
  }
  function shapeHandles(s) {
    if (s.kind === 'box') return ['move', 'edge1', 'edge2', 'edge3'];
    return s.plane === 'floor' ? ['move', 'edge1', 'edge2'] : s.plane === 'wallA' ? ['move', 'edge1', 'edge3'] : ['move', 'edge2', 'edge3'];
  }
  function planeName(plane, mode, curve) {
    if (mode === 'curved') mode = curve === 'four' ? 'twoPoint' : 'onePoint';
    if (plane === 'floor') return 'Floor';
    if (plane === 'wallA') return mode === 'onePoint' ? 'Front wall' : 'Left wall';
    return mode === 'onePoint' ? 'Side wall' : 'Right wall';
  }

  const dirDx = (d, from) => (d.vp ? d.vp.x - from.x : d.fx);
  const dirDy = (d, from) => (d.vp ? d.vp.y - from.y : d.fy);
  function cross(a, da, b, db) {
    const adx = dirDx(da, a), ady = dirDy(da, a), bdx = dirDx(db, b), bdy = dirDy(db, b);
    const la = hyp(adx, ady), lb = hyp(bdx, bdy);
    if (la < 1e-3 || lb < 1e-3) return null;
    const den = adx * bdy - ady * bdx;
    if (Math.abs(den) < MIN_CROSSING * la * lb) return null;
    const t = ((b.x - a.x) * bdy - (b.y - a.y) * bdx) / den;
    return { x: a.x + t * adx, y: a.y + t * ady };
  }
  const alongTo = (from, vp, t) => { const k = clamp(t, S.minT, S.maxT); return { x: from.x + (vp.x - from.x) * k, y: from.y + (vp.y - from.y) * k }; };
  const sideways = (size) => { const m = clamp(Math.abs(size), S.minSize, S.maxWidth); return size < 0 ? -m : m; };

  // Maps the unit square to a quad (projective). Returns [a,b,c,d,e,f,g,h] or null.
  function squareToQuad(q) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = [q[0].x, q[0].y, q[1].x, q[1].y, q[2].x, q[2].y, q[3].x, q[3].y];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let g = 0, h = 0;
    if (!(Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9)) {
      const det = dx1 * dy2 - dx2 * dy1;
      if (Math.abs(det) < 1e-12) return null;
      g = (dx3 * dy2 - dx2 * dy3) / det; h = (dx1 * dy3 - dx3 * dy1) / det;
    }
    return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
  }
  function mapUnit(m, u, v) {
    const w = m[6] * u + m[7] * v + 1;
    if (w <= 1e-6) return null;
    return { x: (m[0] * u + m[1] * v + m[2]) / w, y: (m[3] * u + m[4] * v + m[5]) / w };
  }
  function ellipseIn(quad) {
    const m = squareToQuad(quad); if (!m) return null;
    const pts = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const a = 2 * Math.PI * i / SEGMENTS, p = mapUnit(m, 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a));
      if (!p) return null; pts.push(p);
    }
    return pts;
  }
  function quadCentre(quad) { const m = squareToQuad(quad); return m ? mapUnit(m, 0.5, 0.5) : null; }

  // Returns { ok: true, geometry } or { ok: false, problem }.
  function compute(shape, guides, width, height) {
    const mode = guides.mode;
    if (mode === 'curved') return computeCurved(shape, guides, width, height);
    if (mode !== 'onePoint' && mode !== 'twoPoint') return { ok: false, problem: 'Shapes need 1 point, 2 point or curved guides.' };
    if (width <= 0 || height <= 0) return { ok: false, problem: 'No room to draw.' };
    const horizon = guides.horizonY * height, p = { x: shape.x * width, y: shape.y * height };
    const vp1 = T.handlePos(guides, 'vp1', width, height), vp2 = T.handlePos(guides, 'vp2', width, height), two = mode === 'twoPoint';
    let dir1, dir2, n1, n2;
    if (two) { dir1 = { vp: vp1 }; dir2 = { vp: vp2 }; n1 = alongTo(p, vp1, shape.size1); n2 = alongTo(p, vp2, shape.size2); }
    else { dir1 = { vp: null, fx: 1, fy: 0 }; dir2 = { vp: vp1 }; n1 = { x: p.x + sideways(shape.size1) * width, y: p.y }; n2 = alongTo(p, vp1, shape.size2); }
    const dir3 = { vp: null, fx: 0, fy: -1 };
    const n3 = { x: p.x, y: p.y - clamp(shape.size3, S.minSize, S.maxHeight) * height };
    const c = new Array(8).fill(null);
    c[0] = p; c[1] = n1; c[2] = n2; c[4] = n3;
    c[3] = cross(n1, dir2, n2, dir1); c[5] = cross(n1, dir3, n3, dir1); c[6] = cross(n2, dir3, n3, dir2);
    if (c[3] && c[5]) c[7] = cross(c[3], dir3, c[5], dir2);
    for (const q of c) if (!q) return { ok: false, problem: 'The shape is too flat to draw here. Move its corner away from the horizon line.' };
    for (const q of c) if (Math.abs(q.x) > MAX_COORD || Math.abs(q.y) > MAX_COORD || Number.isNaN(q.x) || Number.isNaN(q.y)) return { ok: false, problem: 'The shape is too stretched to draw. Make it smaller.' };
    const corners = c;
    const faceCorners = (axis, side) => {
      const j = (axis + 1) % 3, l = (axis + 2) % 3, lo = Math.min(j, l), hi = Math.max(j, l);
      return [corners[side << axis], corners[(side << axis) | (1 << lo)], corners[(side << axis) | (1 << lo) | (1 << hi)], corners[(side << axis) | (1 << hi)]];
    };
    const topBelowEye = corners[4].y > horizon, bottomAboveEye = p.y < horizon;
    const faceVisible = (axis, side) => {
      if (axis === 2) return side === 1 ? topBelowEye : bottomAboveEye;
      if (axis === 1) return side === 0;
      if (two) return side === 0;
      const wallX = corners[side].x, outward = ((side === 0) === (shape.size1 >= 0)) ? -1 : 1;
      return (vp1.x - wallX) * outward > 0;
    };
    const circleFaceAxis = shape.plane === 'floor' ? 2 : shape.plane === 'wallA' ? 1 : 0;
    const edges = [];
    if (shape.kind === 'box') {
      for (let axis = 0; axis < 3; axis++) {
        const j = (axis + 1) % 3, l = (axis + 2) % 3;
        for (let bj = 0; bj < 2; bj++) for (let bl = 0; bl < 2; bl++) {
          const a = (bj << j) | (bl << l), b = a | (1 << axis);
          edges.push({ from: corners[a], to: corners[b], visible: faceVisible(j, bj) || faceVisible(l, bl) });
        }
      }
    } else {
      const quad = faceCorners(circleFaceAxis, 0);
      for (let i = 0; i < 4; i++) edges.push({ from: quad[i], to: quad[(i + 1) % 4], visible: true });
    }
    const ellipses = [], centres = [];
    const addCircleIn = (quad) => { const o = ellipseIn(quad), ce = quadCentre(quad); if (o && ce) { ellipses.push(o); centres.push(ce); } };
    if (shape.kind === 'circle') addCircleIn(faceCorners(circleFaceAxis, 0));
    else if (shape.circlesOnFaces) for (let axis = 0; axis < 3; axis++) for (let side = 0; side < 2; side++) if (faceVisible(axis, side)) addCircleIn(faceCorners(axis, side));
    const handles = {};
    for (const h of shapeHandles(shape)) handles[h] = h === 'move' ? corners[0] : h === 'edge1' ? corners[1] : h === 'edge2' ? corners[2] : corners[4];
    return { ok: true, geometry: { corners, edges, ellipses, centres, handles } };
  }
  function hitTest(geometry, px, py, radius) {
    let best = null, bd = radius;
    for (const h of Object.keys(geometry.handles)) { const pt = geometry.handles[h], d = hyp(px - pt.x, py - pt.y); if (d <= bd) { best = h; bd = d; } }
    return best;
  }
  function dragged(shape, guides, handle, px, py, width, height) {
    if (width <= 0 || height <= 0) return shape;
    if (guides.mode === 'curved') return draggedCurved(shape, guides, handle, px, py, width, height);
    const cx = shape.x * width, cy = shape.y * height, two = guides.mode === 'twoPoint';
    const along = (vp) => { const dx = vp.x - cx, dy = vp.y - cy, ls = dx * dx + dy * dy; if (ls < 1) return null; return clamp(((px - cx) * dx + (py - cy) * dy) / ls, S.minT, S.maxT); };
    const s = Object.assign({}, shape);
    if (handle === 'move') { s.x = clamp(px / width, S.minPosition, S.maxPosition); s.y = clamp(py / height, S.minPosition, S.maxPosition); }
    else if (handle === 'edge1') {
      if (two) { const t = along(T.handlePos(guides, 'vp1', width, height)); if (t === null) return shape; s.size1 = t; }
      else { const raw = (px - cx) / width, m = clamp(Math.abs(raw), S.minSize, S.maxWidth); s.size1 = raw < 0 ? -m : m; }
    } else if (handle === 'edge2') {
      const t = along(T.handlePos(guides, two ? 'vp2' : 'vp1', width, height)); if (t === null) return shape; s.size2 = t;
    } else s.size3 = clamp((cy - py) / height, S.minSize, S.maxHeight);
    return s;
  }
  const api = { S, CB, newShape, newCurvedBox, defaultShape, shapeHandles, planeName, compute, hitTest, dragged, squareToQuad, ellipseIn, quadCentre };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Shapes = api;
})(typeof self !== 'undefined' ? self : this);
