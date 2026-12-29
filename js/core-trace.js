/* Pure maths for TraceView (no DOM). Ported from the Swift/Kotlin versions. Works in browsers and Node. */
(function (root) {
  'use strict';
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const hyp = (a, b) => Math.sqrt(a * a + b * b);
  const DEG = Math.PI / 180;

  // ---------- Overlay transform ----------
  const Opacity = { def: 0.45, min: 0.05, max: 1, clamp: (v) => clamp(v, 0.05, 1) };
  const MIN_SCALE = 0.05, MAX_SCALE = 20;

  function newTransform() { return { offsetX: 0, offsetY: 0, scale: 1, rotationDeg: 0 }; }
  function normalizeDegrees(d) {
    let r = d % 360;
    if (r > 180) r -= 360;
    if (r <= -180) r += 360;
    return r;
  }
  // Zoom and rotation happen around the fingers' midpoint (centroid, px of the tracing area).
  function applyGesture(t, g) {
    const { cx, cy, panX, panY, zoom, rotDeg, vw, vh } = g;
    if (vw <= 0 || vh <= 0) return t;
    const unit = Math.min(vw, vh);
    const newScale = clamp(t.scale * zoom, MIN_SCALE, MAX_SCALE);
    const eff = newScale / t.scale;
    const th = rotDeg * DEG, c = Math.cos(th), s = Math.sin(th);
    const centerX = vw / 2 + t.offsetX * unit;
    const centerY = vh / 2 + t.offsetY * unit;
    const vx = centerX - cx, vy = centerY - cy;
    const rx = (vx * c - vy * s) * eff, ry = (vx * s + vy * c) * eff;
    const ncx = clamp(cx + rx + panX, 0, vw), ncy = clamp(cy + ry + panY, 0, vh);
    return {
      offsetX: (ncx - vw / 2) / unit, offsetY: (ncy - vh / 2) / unit,
      scale: newScale, rotationDeg: normalizeDegrees(t.rotationDeg + rotDeg)
    };
  }

  // ---------- Perspective guides ----------
  const PERSP = {
    maxDragGain: 25, minEdgeSlope: 0.05, minEdgeConvergence: 0.02,
    minCoord: -2, maxCoord: 3, wideViewScale: 0.2,
    minLines: 4, maxLines: 40, minOpacity: 0.1, paletteCount: 4,
    modes: ['off', 'onePoint', 'twoPoint', 'threePoint', 'curved'],
    labels: { off: 'Off', onePoint: '1 point', twoPoint: '2 point', threePoint: '3 point', curved: 'Curved' },
    clampCoord: (v) => clamp(v, -2, 3)
  };
  function newGuides() {
    return {
      mode: 'off', horizonY: 0.45, onePointX: 0.5, leftX: -0.5, rightX: 1.5, thirdX: 0.5, thirdY: -1.5,
      lineCount: 12, opacity: 0.7, paletteIndex: 0, locked: false, showParallels: false,
      // Curved (fisheye) guides: 'five' faces a wall, 'four' faces a corner. fov = degrees across the screen width.
      curve: 'five', fov: 180, turn: 45, curveX: 0.5, curveY: 0.45
    };
  }
  function activeHandles(g) {
    switch (g.mode) {
      case 'onePoint': return ['horizon', 'vp1'];
      case 'twoPoint': return ['horizon', 'vp1', 'vp2'];
      case 'threePoint': return ['horizon', 'vp1', 'vp2', 'vp3'];
      case 'curved': return g.curve === 'four' ? ['horizon', 'vp1', 'vp2'] : ['horizon', 'vp1'];
      default: return [];
    }
  }
  function handlePos(g, h, w, ht) {
    if (g.mode === 'curved') {
      if (h === 'vp1') return { x: g.curveX * w, y: g.curveY * ht };
      if (h === 'vp2') { const c = curveSetup(g, w, ht), q = c.project(c.dirs.a); return { x: q.x, y: q.y }; }
      return { x: w / 2, y: g.horizonY * ht };
    }
    switch (h) {
      case 'horizon': return { x: w / 2, y: g.horizonY * ht };
      case 'vp1': return { x: (g.mode === 'onePoint' ? g.onePointX : g.leftX) * w, y: g.horizonY * ht };
      case 'vp2': return { x: g.rightX * w, y: g.horizonY * ht };
      default: return { x: g.thirdX * w, y: g.thirdY * ht };
    }
  }
  function showsAsMarker(g, h, w, ht, topReserve) {
    if (h === 'horizon') return false;
    const p = handlePos(g, h, w, ht);
    return p.x < 0 || p.x > w || p.y < Math.max(0, topReserve || 0) || p.y > ht;
  }
  function markerPos(g, h, w, ht, inset, topReserve) {
    const p = handlePos(g, h, w, ht);
    if (!showsAsMarker(g, h, w, ht, topReserve)) return p;
    const cx = w / 2, cy = ht / 2, dx = p.x - cx, dy = p.y - cy;
    const top = Math.min(Math.max(inset, topReserve || 0), cy * 0.9);
    const tx = Math.abs(dx) < 1e-3 ? Infinity : (cx - inset) / Math.abs(dx);
    const limitY = dy < 0 ? cy - top : cy - inset;
    const ty = Math.abs(dy) < 1e-3 ? Infinity : limitY / Math.abs(dy);
    const t = Math.min(1, Math.min(tx, ty));
    return { x: cx + dx * t, y: cy + dy * t };
  }
  // markerInset: null = grab at the real position (wide view).
  function hitTest(g, o) {
    const { px, py, w, h, handleRadius, horizonBand, markerInset, markerTopReserve } = o;
    let best = null, bestD = handleRadius;
    for (const hd of activeHandles(g)) {
      if (hd === 'horizon') continue;
      const p = (markerInset != null && markerInset !== undefined)
        ? markerPos(g, hd, w, h, markerInset, markerTopReserve || 0) : handlePos(g, hd, w, h);
      const d = hyp(px - p.x, py - p.y);
      if (d <= bestD) { best = hd; bestD = d; }
    }
    if (best) return best;
    if (g.mode === 'curved') { const y = curveHorizonY(g, w, h, px); return y !== null && Math.abs(py - y) <= horizonBand ? 'horizon' : null; }
    if (g.mode !== 'off' && Math.abs(py - g.horizonY * h) <= horizonBand) return 'horizon';
    return null;
  }
  function dragged(g, h, dxPx, dyPx, w, ht) {
    if (w <= 0 || ht <= 0) return g;
    const dx = dxPx / w, dy = dyPx / ht, s = Object.assign({}, g), cc = PERSP.clampCoord;
    if (g.mode === 'curved') {
      const c = curveSetup(g, w, ht), lim = CURVE.maxTiltDeg * Math.PI / 180 * c.f / ht;
      if (h === 'horizon') s.horizonY = clamp(g.horizonY + dy, g.curveY - lim, g.curveY + lim);
      else if (h === 'vp1') { s.curveX = clamp(g.curveX + dx, -0.5, 1.5); s.curveY = clamp(g.curveY + dy, -0.5, 1.5); s.horizonY = g.horizonY + (s.curveY - g.curveY); }
      else if (h === 'vp2') s.turn = clamp((g.turn === undefined ? 45 : g.turn) - dxPx / c.f * 180 / Math.PI, CURVE.minTurn, CURVE.maxTurn);
      return s;
    }
    if (h === 'horizon') s.horizonY = cc(g.horizonY + dy);
    else if (h === 'vp1') { if (g.mode === 'onePoint') s.onePointX = cc(g.onePointX + dx); else s.leftX = cc(g.leftX + dx); }
    else if (h === 'vp2') s.rightX = cc(g.rightX + dx);
    else { s.thirdX = cc(g.thirdX + dx); s.thirdY = cc(g.thirdY + dy); }
    return s;
  }
  function dragGain(g, h, w, ht, inset, topReserve) {
    if (!showsAsMarker(g, h, w, ht, topReserve)) return 1;
    const real = handlePos(g, h, w, ht), shown = markerPos(g, h, w, ht, inset, topReserve);
    const rd = hyp(real.x - w / 2, real.y - ht / 2);
    const sd = Math.max(hyp(shown.x - w / 2, shown.y - ht / 2), 1);
    return clamp(rd / sd, 1, PERSP.maxDragGain);
  }
  // Sets a horizon vanishing point from a real edge through (ax,ay)-(bx,by). null if the edge is too level.
  function pointFromEdge(g, h, ax, ay, bx, by, w, ht) {
    if (w <= 0 || ht <= 0) return null;
    if (h !== 'vp1' && h !== 'vp2') return null;
    if (g.mode === 'curved' || !activeHandles(g).includes(h)) return null;
    const dy = by - ay, len = hyp(bx - ax, dy);
    if (len < 1 || Math.abs(dy) < PERSP.minEdgeSlope * len) return null;
    const x = ax + (g.horizonY * ht - ay) * (bx - ax) / dy;
    const f = PERSP.clampCoord(x / w), s = Object.assign({}, g);
    if (h === 'vp1') { if (g.mode === 'onePoint') s.onePointX = f; else s.leftX = f; } else s.rightX = f;
    return s;
  }
  function thirdPointFromEdges(g, e1, e2, w, ht) {
    if (g.mode !== 'threePoint' || w <= 0 || ht <= 0) return null;
    const d1x = e1.bx - e1.ax, d1y = e1.by - e1.ay, d2x = e2.bx - e2.ax, d2y = e2.by - e2.ay;
    const l1 = hyp(d1x, d1y), l2 = hyp(d2x, d2y);
    if (l1 < 1 || l2 < 1) return null;
    const cross = d1x * d2y - d1y * d2x;
    if (Math.abs(cross) < PERSP.minEdgeConvergence * l1 * l2) return null;
    const t = ((e2.ax - e1.ax) * d2y - (e2.ay - e1.ay) * d2x) / cross;
    const s = Object.assign({}, g);
    s.thirdX = PERSP.clampCoord((e1.ax + t * d1x) / w);
    s.thirdY = PERSP.clampCoord((e1.ay + t * d1y) / ht);
    return s;
  }
  // ---------- Paper lying flat, seen at a slant ----------
  // The sheet's four corners on screen give the perspective; its real proportions come from the paper size.
  const PAPER = {
    sizes: { a4: [210, 297], a3: [297, 420], a5: [148, 210], letter: [216, 279], square: [1, 1] },
    labels: { a4: 'A4', a3: 'A3', a5: 'A5', letter: 'Letter', square: 'Square' },
    start: [{ x: 0.25, y: 0.3 }, { x: 0.75, y: 0.3 }, { x: 0.9, y: 0.58 }, { x: 0.1, y: 0.58 }]
  };
  // Width / height of the drawing on the sheet.
  function paperAspect(size, landscape) { const s = PAPER.sizes[size] || PAPER.sizes.a4; return landscape ? s[1] / s[0] : s[0] / s[1]; }
  // 3x3 matrices are row by row: [a b c d e f g h i].
  function applyH(m, x, y) { const w = m[6] * x + m[7] * y + m[8]; return w > 1e-9 ? { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w } : null; }
  function invert3(m) {
    const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
  }
  // Same turning direction at every corner, and no corner nearly flat.
  function isConvexQuad(q) {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy); if (lu < 8 || lv < 8) return false;
      const s = (ux * vy - uy * vx) / (lu * lv); if (Math.abs(s) < 0.03) return false;
      if (sign && Math.sign(s) !== sign) return false; sign = Math.sign(s);
    }
    return true;
  }
  // Clockwise on screen, starting at the top left.
  function orderCorners(pts) {
    const cx = pts.reduce((s, p) => s + p.x, 0) / 4, cy = pts.reduce((s, p) => s + p.y, 0) / 4;
    const s = pts.slice().sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
    let k = 0; for (let i = 1; i < 4; i++) if (s[i].x + s[i].y < s[k].x + s[k].y) k = i;
    return [0, 1, 2, 3].map((i) => s[(i + k) % 4]);
  }
  // corners: screen px, clockwise from the top left. turn: quarter turns of the drawing on the sheet.
  // Returns { toScreen, toPaper }, where the sheet runs 0..1 across and down the drawing; null if the corners don't form a sheet.
  function paperMatrix(corners, turn) {
    if (!isConvexQuad(corners)) return null;
    const k = (((turn || 0) % 4) + 4) % 4, [p0, p1, p2, p3] = [0, 1, 2, 3].map((i) => corners[(i + k) % 4]);
    const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
    const det = dx1 * dy2 - dx2 * dy1; if (Math.abs(det) < 1e-9) return null;
    const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
    const toScreen = [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h, 1];
    let toPaper = invert3(toScreen); if (!toPaper) return null;
    // Keep the divisor positive on the sheet, so points beyond the paper's vanishing line can be told apart.
    const mx = (p0.x + p1.x + p2.x + p3.x) / 4, my = (p0.y + p1.y + p2.y + p3.y) / 4;
    if (toPaper[6] * mx + toPaper[7] * my + toPaper[8] < 0) toPaper = toPaper.map((v) => -v);
    return { toScreen, toPaper };
  }
  // A finger gesture on screen, as the same gesture made on the sheet (pw x ph units). Null if it is off the paper's plane.
  function paperGesture(g, m, pw, ph) {
    const a = applyH(m.toPaper, g.cx, g.cy), b = applyH(m.toPaper, g.cx + g.panX, g.cy + g.panY); if (!a || !b) return null;
    return { cx: a.x * pw, cy: a.y * ph, panX: (b.x - a.x) * pw, panY: (b.y - a.y) * ph, zoom: g.zoom, rotDeg: g.rotDeg, vw: pw, vh: ph };
  }
  // Looks for a light sheet on a darker table in a small RGBA picture. Returns 4 ordered corners (px), or null.
  function findPaper(data, w, h) {
    const n = w * h, lum = new Uint8Array(n), hist = new Float64Array(256);
    for (let i = 0; i < n; i++) { const v = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]); lum[i] = v; hist[v]++; } // min: white scores high, coloured surfaces low
    let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v];
    let wB = 0, sB = 0, best = -1, lo = 0, hi = 0, mLo = 0, mHi = 0;
    for (let v = 0; v < 255; v++) {
      wB += hist[v]; sB += v * hist[v]; if (!wB) continue; const wF = n - wB; if (!wF) break;
      const mB = sB / wB, mF = (sum - sB) / wF, score = wB * wF * (mB - mF) * (mB - mF);
      if (score > best * (1 + 1e-9)) { best = score; lo = hi = v; mLo = mB; mHi = mF; } else if (score >= best * (1 - 1e-9)) hi = v;
    }
    if (mHi - mLo < 25) return null; // paper and table look alike
    const cut = (lo + hi) / 2, seen = new Uint8Array(n), stack = new Int32Array(n); let big = null;
    for (let i = 0; i < n; i++) {
      if (seen[i] || lum[i] <= cut) continue;
      let top = 0, area = 0; const left = new Int32Array(h).fill(w), right = new Int32Array(h).fill(-1); stack[top++] = i; seen[i] = 1;
      while (top) {
        const p = stack[--top], x = p % w, y = (p - x) / w; area++; if (x < left[y]) left[y] = x; if (x > right[y]) right[y] = x;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (q >= 0 && !seen[q] && lum[q] > cut) { seen[q] = 1; stack[top++] = q; }
      }
      if (!big || area > big.area) big = { area, left, right };
    }
    if (!big || big.area < n * 0.03) return null;
    const pts = [];
    for (let y = 0; y < h; y++) if (big.right[y] >= 0) { pts.push({ x: big.left[y], y }, { x: big.left[y], y: y + 1 }, { x: big.right[y] + 1, y }, { x: big.right[y] + 1, y: y + 1 }); }
    pts.sort((a, b) => a.x - b.x || a.y - b.y);
    const turnOf = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = (list) => { const s = []; for (const p of list) { while (s.length > 1 && turnOf(s[s.length - 2], s[s.length - 1], p) <= 0) s.pop(); s.push(p); } s.pop(); return s; };
    const hull = half(pts).concat(half(pts.slice().reverse()));
    if (hull.some((p) => p.x <= 1 || p.y <= 1 || p.x >= w - 1 || p.y >= h - 1)) return null; // the sheet runs out of the picture
    // Remove the side that matters least by extending its neighbours until they meet, until four sides are left.
    while (hull.length > 4) {
      const c = hull.length; let bi = -1, ba = Infinity, bx = null;
      for (let i = 0; i < c; i++) {
        const a = hull[(i + c - 1) % c], b = hull[i], d = hull[(i + 1) % c], e = hull[(i + 2) % c];
        const ux = b.x - a.x, uy = b.y - a.y, vx = d.x - e.x, vy = d.y - e.y, den = ux * vy - uy * vx; if (Math.abs(den) < 1e-9) continue;
        const t = ((d.x - b.x) * vy - (d.y - b.y) * vx) / den, r = ((d.x - b.x) * uy - (d.y - b.y) * ux) / den; if (t < 0 || r < 0) continue;
        const x = { x: b.x + ux * t, y: b.y + uy * t }, added = Math.abs(turnOf(b, x, d));
        if (added < ba) { ba = added; bi = i; bx = x; }
      }
      if (bi < 0) return null;
      const next = (bi + 1) % c; hull[bi] = bx; hull.splice(next, 1);
    }
    if (hull.length < 4 || !isConvexQuad(hull)) return null;
    let quad = 0; for (let i = 0; i < 4; i++) { const a = hull[i], b = hull[(i + 1) % 4]; quad += a.x * b.y - b.x * a.y; }
    const fill = big.area / (Math.abs(quad) / 2); if (fill < 0.8 || fill > 1.15) return null; // not sheet-shaped
    return orderCorners(hull);
  }

  // ---------- Curved (fisheye / curvilinear) guides ----------
  // A fisheye view: a direction at angle θ from the centre of view lands at distance f·θ from the centre on screen
  // (equidistant projection), so straight edges in the scene become curves. Each family of parallel edges is a set
  // of great circles through its pair of vanishing points; drawing those gives the curved grid.
  const CURVE = { minFov: 120, maxFov: 240, minTurn: 5, maxTurn: 85, maxTiltDeg: 75, maxTheta: 110 * Math.PI / 180 }; // curves stop 20° past the circle of vision, so nothing behind you is drawn
  const vNorm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function curveSetup(g, w, ht) {
    const fov = clamp(g.fov || 180, CURVE.minFov, CURVE.maxFov) * Math.PI / 180;
    const f = (w / 2) / (fov / 2), cx = g.curveX * w, cy = g.curveY * ht;
    const maxTilt = CURVE.maxTiltDeg * Math.PI / 180, pitch = clamp((g.horizonY * ht - cy) / f, -maxTilt, maxTilt);
    const turn = (g.curve === 'four' ? clamp(g.turn === undefined ? 45 : g.turn, CURVE.minTurn, CURVE.maxTurn) : 0) * Math.PI / 180;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    // World: x right, y up, z ahead (level). Looking up by `pitch` (positive when the horizon is below the centre).
    function project(p) {
      const l = Math.hypot(p[0], p[1], p[2]) || 1; p = [p[0] / l, p[1] / l, p[2] / l];
      const xc = p[0], yc = p[1] * cp - p[2] * sp, zc = p[1] * sp + p[2] * cp;
      const theta = Math.acos(clamp(zc, -1, 1)), rho = Math.hypot(xc, yc);
      if (rho < 1e-9) return { x: cx, y: cy, theta };
      return { x: cx + f * theta * xc / rho, y: cy - f * theta * yc / rho, theta };
    }
    // a: edges going to the left point (straight ahead in 5-point), b: edges at right angles to them, c: verticals.
    const dirs = { a: [-Math.sin(turn), 0, Math.cos(turn)], b: [Math.cos(turn), 0, Math.sin(turn)], c: [0, 1, 0] };
    // Screen point back to a world direction (unit vector).
    function unproject(x, y) {
      const dx = x - cx, dy = y - cy, r = Math.hypot(dx, dy), theta = r / f;
      const st = Math.sin(theta), xc = r < 1e-9 ? 0 : st * dx / r, yc = r < 1e-9 ? 0 : -st * dy / r, zc = Math.cos(theta);
      return [xc, yc * cp + zc * sp, -yc * sp + zc * cp];
    }
    return { f, cx, cy, pitch, turn, fov, project, unproject, dirs };
  }
  // `count` curves through the vanishing points of direction d, as screen polylines split where they run behind the viewer.
  function curveFamily(c, d, count, steps) {
    steps = steps || 240;
    let a = [0, 0, 1]; if (Math.abs(vDot(a, d)) > 0.95) a = [0, 1, 0];
    const k = vDot(a, d); a = vNorm([a[0] - k * d[0], a[1] - k * d[1], a[2] - k * d[2]]);
    const b = vCross(d, a), out = [];
    for (let i = 0; i < count; i++) {
      const psi = Math.PI * i / count, cs = Math.cos(psi), sn = Math.sin(psi);
      const e = [a[0] * cs + b[0] * sn, a[1] * cs + b[1] * sn, a[2] * cs + b[2] * sn];
      out.push(...curvePolylines(c, (t) => [d[0] * Math.cos(t) + e[0] * Math.sin(t), d[1] * Math.cos(t) + e[1] * Math.sin(t), d[2] * Math.cos(t) + e[2] * Math.sin(t)], steps));
    }
    return out;
  }
  function curvePolylines(c, at, steps) {
    const lines = []; let cur = [];
    for (let k = 0; k <= steps; k++) {
      const q = c.project(at(2 * Math.PI * k / steps));
      if (q.theta > CURVE.maxTheta) { if (cur.length > 1) lines.push(cur); cur = []; continue; }
      cur.push(q);
    }
    if (cur.length > 1) lines.push(cur);
    return lines;
  }
  // The horizon: every level direction.
  function curveHorizon(c, steps) { return curvePolylines(c, (t) => [Math.sin(t), 0, Math.cos(t)], steps || 240); }
  // Vanishing points of the three edge directions (both ends), with the screen point of each.
  function curveVanishingPoints(c) {
    const out = [];
    for (const key of ['a', 'b', 'c']) for (const sgn of [1, -1]) {
      const d = c.dirs[key], q = c.project([d[0] * sgn, d[1] * sgn, d[2] * sgn]);
      if (q.theta <= CURVE.maxTheta) out.push({ family: key, x: q.x, y: q.y });
    }
    return out;
  }
  // Height of the curved horizon at screen x (null if it doesn't cross there).
  function curveHorizonY(g, w, ht, x) {
    const c = curveSetup(g, w, ht);
    let best = null, bestD = Infinity;
    for (const pl of curveHorizon(c, 360)) for (let i = 1; i < pl.length; i++) {
      const p = pl[i - 1], q = pl[i];
      if ((p.x - x) * (q.x - x) <= 0 && p.x !== q.x) {
        const y = p.y + (q.y - p.y) * (x - p.x) / (q.x - p.x), d = Math.abs(y - c.cy);
        if (d < bestD) { best = y; bestD = d; } // the crossing nearest the centre is the visible one
      }
    }
    return best;
  }

  // Directions (radians) of `count` lines radiating from a vanishing point over a w x h screen.
  function rayAngles(vx, vy, w, h, count) {
    if (count <= 0 || w <= 0 || h <= 0) return [];
    const inside = vx >= 0 && vx <= w && vy >= 0 && vy <= h;
    const out = [];
    if (inside) { for (let i = 0; i < count; i++) out.push(2 * Math.PI * i / count); return out; }
    const ref = Math.atan2(h / 2 - vy, w / 2 - vx);
    const cxs = [0, w, w, 0], cys = [0, 0, h, h];
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 4; i++) {
      let d = Math.atan2(cys[i] - vy, cxs[i] - vx) - ref;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d <= -Math.PI) d += 2 * Math.PI;
      lo = Math.min(lo, d); hi = Math.max(hi, d);
    }
    if (count === 1) return [ref + (lo + hi) / 2];
    for (let i = 0; i < count; i++) out.push(ref + lo + (hi - lo) * i / (count - 1));
    return out;
  }

  // ---------- Tilt ----------
  const TILT = { good: 1.5, ok: 4, modes: ['off', 'flat', 'upright'], labels: { off: 'Off', flat: 'Paper flat', upright: 'Paper upright' } };
  // Gravity vector in phone axes pointing UP (flat, screen up = (0,0,+g)), m/s^2.
  function tiltRead(mode, gx, gy, gz) {
    if (mode === 'off') return null;
    const len = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (len < 1) return null;
    const ux = gx / len, uy = gy / len, uz = clamp(gz / len, -1, 1);
    const scale = 1 / Math.sin(10 * DEG);
    if (mode === 'flat') {
      const degrees = Math.acos(uz) / DEG;
      let hint;
      if (uz < 0.2) hint = 'Hold the phone flat above the paper, screen up';
      else if (degrees <= TILT.good) hint = 'Parallel to the paper';
      else if (Math.abs(ux) >= Math.abs(uy)) hint = (-ux > 0) ? 'Raise the right edge' : 'Raise the left edge';
      else hint = (uy > 0) ? 'Raise the bottom edge' : 'Raise the top edge';
      return { degrees, bubbleX: clamp(ux * scale, -1, 1), bubbleY: clamp(-uy * scale, -1, 1), hint };
    }
    const pitch = Math.asin(uz) / DEG;
    let hint;
    if (Math.abs(pitch) <= TILT.good) hint = 'Level with the paper';
    else if (pitch > 0) hint = 'Camera points down: tilt the top toward you';
    else hint = 'Camera points up: tilt the top away from you';
    return { degrees: Math.abs(pitch), bubbleX: 0, bubbleY: clamp(uz * scale, -1, 1), hint };
  }

  // ---------- Measure ----------
  const MEASURE_MIN = 8, SNAP = 0.5;
  function measureRead(ax, ay, bx, by) {
    let dx = bx - ax, dy = ay - by;
    const len = hyp(dx, dy);
    if (len < MEASURE_MIN) return null;
    if (dx < 0 || (dx === 0 && dy < 0)) { dx = -dx; dy = -dy; }
    return { degrees: Math.atan2(dy, dx) / DEG, length: len };
  }
  function angleBetween(a, b) { const d = Math.abs(a.degrees - b.degrees); return d > 90 ? 180 - d : d; }
  function lengthRatio(a, b) { return a.length <= 0 ? null : b.length / a.length; }
  function describeLine(r) {
    const d = r.degrees;
    if (Math.abs(d) < SNAP) return 'level (0°)';
    if (Math.abs(d) > 90 - SNAP) return 'upright (90°)';
    return d > 0 ? Math.round(d) + '° rising to the right' : Math.round(Math.abs(d)) + '° falling to the right';
  }

  // ---------- Edge outline ----------
  const EDGE = { line: 0xFF111111, halo: 0xA0FFFFFF };
  function boxBlur(src, w, h, r) {
    const win = 2 * r + 1, across = new Float32Array(src.length), res = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const row = y * w; let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[row + clamp(k, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        across[row + x] = sum / win;
        sum += src[row + Math.min(x + r + 1, w - 1)] - src[row + Math.max(x - r, 0)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += across[clamp(k, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        res[y * w + x] = sum / win;
        sum += across[Math.min(y + r + 1, h - 1) * w + x] - across[Math.max(y - r, 0) * w + x];
      }
    }
    return res;
  }
  // pixels: Uint32Array of 0xAARRGGBB (non-premultiplied). Returns Uint32Array of the same size.
  function outline(pixels, w, h, detail) {
    const n = w * h, out = new Uint32Array(n);
    if (w < 3 || h < 3) return out;
    const br = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = pixels[i], a = ((p >>> 24) & 0xFF) / 255;
      const l = 0.299 * ((p >>> 16) & 0xFF) + 0.587 * ((p >>> 8) & 0xFF) + 0.114 * (p & 0xFF);
      br[i] = l * a + 255 * (1 - a);
    }
    const radius = clamp(Math.floor(Math.min(w, h) / 450), 1, 4);
    const soft = boxBlur(br, w, h, radius);
    const st = new Float32Array(n); let strongest = 0;
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const i = row + x;
        const tl = soft[i - w - 1], tc = soft[i - w], tr = soft[i - w + 1], ml = soft[i - 1], mr = soft[i + 1];
        const bl = soft[i + w - 1], bc = soft[i + w], bR = soft[i + w + 1];
        const gx = (tr + 2 * mr + bR) - (tl + 2 * ml + bl), gy = (bl + 2 * bc + bR) - (tl + 2 * tc + tr);
        const s = Math.sqrt(gx * gx + gy * gy);
        st[i] = s; if (s > strongest) strongest = s;
      }
    }
    if (strongest <= 0) return out;
    const BINS = 1024, hist = new Int32Array(BINS); let interior = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      hist[clamp(Math.floor(st[y * w + x] / strongest * (BINS - 1)), 0, BINS - 1)]++; interior++;
    }
    let running = 0, pbin = BINS - 1;
    for (let b = 0; b < BINS; b++) { running += hist[b]; if (running >= interior * 0.99) { pbin = b; break; } }
    const percentile = (pbin + 1) / BINS * strongest;
    const reference = Math.max(percentile, 40);
    const fraction = 0.45 - (0.45 - 0.05) * clamp(detail, 0, 1);
    const limit = Math.max(fraction * reference, 6);
    const isLine = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (st[y * w + x] >= limit) isLine[y * w + x] = 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (isLine[i]) out[i] = EDGE.line;
      else if ((x > 0 && isLine[i - 1]) || (x < w - 1 && isLine[i + 1]) || (y > 0 && isLine[i - w]) || (y < h - 1 && isLine[i + w])) out[i] = EDGE.halo;
    }
    return out;
  }

  const api = {
    clamp, hyp, Opacity, MIN_SCALE, MAX_SCALE, newTransform, normalizeDegrees, applyGesture,
    PAPER, paperAspect, applyH, invert3, isConvexQuad, orderCorners, paperMatrix, paperGesture, findPaper,
    PERSP, CURVE, curveSetup, curveFamily, curveHorizon, curveHorizonY, curveVanishingPoints, newGuides, activeHandles, handlePos, showsAsMarker, markerPos, hitTest, dragged, dragGain,
    pointFromEdge, thirdPointFromEdges, rayAngles, TILT, tiltRead,
    measureRead, angleBetween, lengthRatio, describeLine, boxBlur, outline
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Trace = api;
})(typeof self !== 'undefined' ? self : this);
