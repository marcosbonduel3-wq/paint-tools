/* Wire-frame forms (Bridgman figure, Loomis head, basic shapes), projection, and mesh helpers. Pure maths. */
(function (root) {
  'use strict';
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const TAU = 2 * Math.PI, DEG = Math.PI / 180;
  const V = (x, y, z) => ({ x, y, z });
  const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z);
  const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
  const ZERO = V(0, 0, 0);

  // ---- Rotations (3x3 row-major). mul(a,b) applies b first, then a. ----
  const applyRot = (m, p) => V(m[0] * p.x + m[1] * p.y + m[2] * p.z, m[3] * p.x + m[4] * p.y + m[5] * p.z, m[6] * p.x + m[7] * p.y + m[8] * p.z);
  function mul(a, b) {
    const r = new Array(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += a[i * 3 + k] * b[k * 3 + j]; r[i * 3 + j] = s; }
    return r;
  }
  const aboutX = (d) => { const a = d * DEG, c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
  const aboutY = (d) => { const a = d * DEG, c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
  const aboutZ = (d) => { const a = d * DEG, c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
  const poly = (points, closed, layer) => ({ points, closed, layer });
  const moved = (pl, m) => poly(pl.points.map((p) => add(p, m)), pl.closed, pl.layer);
  const orient = (p, yaw, pitch) => applyRot(mul(aboutX(pitch), aboutY(yaw)), p);
  function project(p, distance, scale, cx, cy) {
    const depth = distance - p.z;
    if (depth < 0.05) return null;
    const k = scale * distance / depth;
    return { x: cx + p.x * k, y: cy - p.y * k, depth };
  }

  // ---- Forms ----
  function ring(c, rx, rz, layer, steps) {
    steps = steps || 36;
    const pts = [];
    for (let i = 0; i < steps; i++) { const t = TAU * i / steps; pts.push(V(c.x + rx * Math.cos(t), c.y, c.z + rz * Math.sin(t))); }
    return poly(pts, true, layer);
  }
  function frustum(o) {
    const { bottom, height, rx0, rz0, rx1, rz1, rect, layer } = o, rings = o.rings || 0, sides = o.sides || 20, out = [];
    if (rect) {
      const corners = (y, rx, rz) => [V(bottom.x - rx, y, bottom.z - rz), V(bottom.x + rx, y, bottom.z - rz), V(bottom.x + rx, y, bottom.z + rz), V(bottom.x - rx, y, bottom.z + rz)];
      const low = corners(bottom.y, rx0, rz0), high = corners(bottom.y + height, rx1, rz1);
      out.push(poly(low, true, layer), poly(high, true, layer));
      for (let i = 0; i < 4; i++) out.push(poly([low[i], high[i]], false, layer));
    } else {
      out.push(ring(bottom, rx0, rz0, layer, sides), ring(V(bottom.x, bottom.y + height, bottom.z), rx1, rz1, layer, sides));
      for (let k = 1; k <= rings; k++) {
        const f = k / (rings + 1);
        out.push(ring(V(bottom.x, bottom.y + height * f, bottom.z), rx0 + (rx1 - rx0) * f, rz0 + (rz1 - rz0) * f, layer, sides));
      }
      for (let i = 0; i < 4; i++) {
        const t = TAU * i / 4;
        out.push(poly([V(bottom.x + rx0 * Math.cos(t), bottom.y, bottom.z + rz0 * Math.sin(t)), V(bottom.x + rx1 * Math.cos(t), bottom.y + height, bottom.z + rz1 * Math.sin(t))], false, layer));
      }
    }
    return out;
  }
  const box = (w, h, d, layer) => frustum({ bottom: V(0, -h / 2, 0), height: h, rx0: w / 2, rz0: d / 2, rx1: w / 2, rz1: d / 2, rect: true, layer: layer || 0 });
  function sphere(r, meridians, latitudes, layer) {
    meridians = meridians === undefined ? 6 : meridians; latitudes = latitudes === undefined ? 2 : latitudes; layer = layer || 0;
    const out = [ring(ZERO, r, r, layer, 48)];
    for (let k = 1; k <= latitudes; k++) {
      const y = r * k / (latitudes + 1), rr = Math.sqrt(r * r - y * y);
      out.push(ring(V(0, y, 0), rr, rr, layer, 40), ring(V(0, -y, 0), rr, rr, layer, 40));
    }
    for (let i = 0; i < meridians; i++) {
      const a = Math.PI * i / meridians, pts = [];
      for (let j = 0; j < 48; j++) { const t = TAU * j / 48; pts.push(V(r * Math.cos(t) * Math.cos(a), r * Math.sin(t), r * Math.cos(t) * Math.sin(a))); }
      out.push(poly(pts, true, layer));
    }
    return out;
  }
  const cylinder = (r, h, layer) => frustum({ bottom: V(0, -h / 2, 0), height: h, rx0: r, rz0: r, rx1: r, rz1: r, rect: false, layer: layer || 0, rings: 1, sides: 36 });
  function cone(r, h, layer) {
    layer = layer || 0;
    const out = [ring(V(0, -h / 2, 0), r, r, layer, 36)], tip = V(0, h / 2, 0);
    for (let i = 0; i < 4; i++) { const t = TAU * i / 4; out.push(poly([V(r * Math.cos(t), -h / 2, r * Math.sin(t)), tip], false, layer)); }
    return out;
  }

  // ---- Loomis head ----
  const L = { ball: 0, sidePlanes: 1, faceLines: 2, jaw: 3, ear: 4, layerNames: ['Ball', 'Side planes', 'Face lines', 'Jaw', 'Ear'], third: 0.78, sideCut: 0.6 };
  function loomisSlice(y) {
    const yy = clamp(y, -1, 1);
    if (y >= -L.third) { const r = Math.sqrt(1 - yy * yy); return { rx: r, rz: r, shift: 0 }; }
    const f = clamp((-L.third - y) / L.third, 0, 1), r0 = Math.sqrt(1 - L.third * L.third);
    return { rx: r0 + (0.28 - r0) * f, rz: r0 + (0.42 - r0) * f, shift: 0.14 * f };
  }
  function faceArc(y, layer) {
    const s = loomisSlice(y), limit = s.rx <= L.sideCut ? s.rx : L.sideCut, maxA = Math.asin(clamp(limit / s.rx, 0, 1)), steps = 14, pts = [];
    for (let i = 0; i <= steps; i++) { const t = -maxA + 2 * maxA * i / steps; pts.push(V(s.rx * Math.sin(t), y, s.shift + s.rz * Math.cos(t))); }
    return poly(pts, false, layer);
  }
  function loomisHead() {
    const out = [ring(ZERO, 1, 1, L.ball, 48)];
    for (const angle of [0, 90]) {
      const a = angle * DEG, pts = [];
      for (let j = 0; j < 48; j++) { const t = TAU * j / 48; pts.push(V(Math.cos(t) * Math.cos(a), Math.sin(t), Math.cos(t) * Math.sin(a))); }
      out.push(poly(pts, true, L.ball));
    }
    const cutR = Math.sqrt(1 - L.sideCut * L.sideCut);
    for (const side of [-1, 1]) {
      const pts = [];
      for (let j = 0; j < 36; j++) { const t = TAU * j / 36; pts.push(V(side * L.sideCut, cutR * Math.sin(t), cutR * Math.cos(t))); }
      out.push(poly(pts, true, L.sidePlanes));
    }
    for (const y of [L.third, 0, -L.third, -2 * L.third]) out.push(faceArc(y, L.faceLines));
    const centre = [];
    for (let y = 0.98; y >= -2 * L.third - 0.001; y -= 0.08) { const s = loomisSlice(y); centre.push(V(0, y, s.shift + s.rz)); }
    const chin = loomisSlice(-2 * L.third);
    centre.push(V(0, -2 * L.third, chin.shift + chin.rz));
    out.push(poly(centre, false, L.faceLines));
    for (const side of [-1, 1]) {
      out.push(poly([V(side * L.sideCut, 0, -0.15), V(side * 0.56, -L.third, -0.1), V(side * 0.40, -1.2, 0.25), V(side * 0.20, -2 * L.third + 0.02, 0.5), V(0, -2 * L.third, 0.56)], false, L.jaw));
    }
    for (const side of [-1, 1]) {
      const x = side * (L.sideCut + 0.02);
      out.push(poly([V(x, 0, -0.2), V(x, 0, -0.55), V(x, -L.third, -0.5), V(x, -L.third, -0.22)], true, L.ear));
    }
    return out;
  }

  // ---- Bridgman block figure ----
  const F = { torso: 0, limbs: 1, head: 2, joints: 3, guides: 4, layerNames: ['Torso blocks', 'Limbs', 'Head', 'Joints', 'Guide lines'], height: 8 };
  function figure(round, lean, twist) {
    const out = [], pelvisPivot = V(0, 4.55, 0), spinePivot = V(0, 5.1, 0);
    const pelvisTurn = aboutZ(-lean / 2), chestTurn = mul(aboutY(twist), aboutZ(lean / 2));
    const pelvisPoint = (p) => add(applyRot(pelvisTurn, sub(p, pelvisPivot)), pelvisPivot);
    const chestPoint = (p) => add(applyRot(chestTurn, sub(p, spinePivot)), spinePivot);
    const place = (p, which) => (which === 0 ? chestPoint(p) : which === 1 ? pelvisPoint(p) : p);
    const addLines = (lines, which) => { for (const l of lines) out.push(poly(l.points.map((p) => place(p, which)), l.closed, l.layer)); };
    const f = (bottom, height, rx0, rz0, rx1, rz1, rect, layer) => frustum({ bottom, height, rx0, rz0, rx1, rz1, rect, layer });
    addLines(f(V(0, 4.0, 0), 1.1, 0.62, 0.42, 0.7, 0.45, true, F.torso), 1);
    addLines(f(V(0, 5.1, 0), 1.5, 0.62, 0.42, 0.95, 0.5, true, F.torso), 0);
    addLines(f(V(0, 6.6, 0), 0.45, 0.2, 0.2, 0.2, 0.2, false, F.limbs), 0);
    addLines(f(V(0, 7.0, 0.02), 1.0, 0.3, 0.4, 0.45, 0.55, true, F.head), 0);
    const limb = (top, length, rTop, rBottom, which) =>
      addLines(frustum({ bottom: V(top.x, top.y - length, top.z), height: length, rx0: rBottom, rz0: rBottom * 0.9, rx1: rTop, rz1: rTop * 0.9, rect: !round, layer: F.limbs, rings: 0, sides: 16 }), which);
    for (const side of [-1, 1]) {
      const shoulder = V(side * 1.1, 6.4, 0), elbow = V(side * 1.15, 5.0, 0), wrist = V(side * 1.18, 3.9, 0);
      limb(shoulder, 1.4, 0.28, 0.22, 0); limb(elbow, 1.1, 0.22, 0.15, 0);
      addLines(f(V(wrist.x, 3.1, 0), 0.8, 0.14, 0.08, 0.16, 0.1, true, F.limbs), 0);
      const hip = V(side * 0.42, 4.1, 0), knee = V(side * 0.42, 2.1, 0), ankle = V(side * 0.42, 0.3, 0);
      limb(hip, 2.0, 0.34, 0.24, 1); limb(knee, 1.8, 0.24, 0.16, 2);
      addLines(f(V(ankle.x, 0, 0.3), 0.3, 0.16, 0.55, 0.14, 0.45, true, F.limbs), 2);
      for (const [joint, which] of [[shoulder, 0], [elbow, 0], [wrist, 0], [hip, 1], [knee, 2], [ankle, 2]]) {
        const c = place(joint, which);
        for (const l of sphere(0.14, 2, 0, F.joints)) out.push(moved(l, c));
      }
    }
    out.push(poly([pelvisPoint(V(0, 4.0, 0.5)), chestPoint(V(0, 6.6, 0.52)), chestPoint(V(0, 8.0, 0.55))], false, F.guides));
    out.push(poly([chestPoint(V(-1.35, 6.4, 0)), chestPoint(V(1.35, 6.4, 0))], false, F.guides));
    out.push(poly([pelvisPoint(V(-0.95, 4.1, 0)), pelvisPoint(V(0.95, 4.1, 0))], false, F.guides));
    return out;
  }

  // ---- Meshes (flat Float32Arrays of triangle positions/normals) ----
  class ModelError extends Error {}
  const MAX_TRIANGLES = 600000;
  function unitize(src) {
    const out = Float32Array.from(src);
    for (let i = 0; i < out.length; i += 3) {
      const l = Math.sqrt(out[i] ** 2 + out[i + 1] ** 2 + out[i + 2] ** 2);
      if (l > 1e-12) { out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; } else { out[i] = 0; out[i + 1] = 1; out[i + 2] = 0; }
    }
    return out;
  }
  function smoothNormals(pos) {
    const tris = pos.length / 9, sums = new Map(), rk = (v) => Math.floor(v * 1e4 + 0.5);
    const key = (i) => rk(pos[i]) + ',' + rk(pos[i + 1]) + ',' + rk(pos[i + 2]);
    for (let t = 0; t < tris; t++) {
      const b = t * 9;
      const ux = pos[b + 3] - pos[b], uy = pos[b + 4] - pos[b + 1], uz = pos[b + 5] - pos[b + 2];
      const vx = pos[b + 6] - pos[b], vy = pos[b + 7] - pos[b + 1], vz = pos[b + 8] - pos[b + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (let c = 0; c < 3; c++) {
        const k = key(b + c * 3); let s = sums.get(k);
        if (!s) { s = [0, 0, 0]; sums.set(k, s); }
        s[0] += nx; s[1] += ny; s[2] += nz;
      }
    }
    const out = new Float32Array(pos.length);
    for (let t = 0; t < tris; t++) for (let c = 0; c < 3; c++) {
      const i = t * 9 + c * 3, s = sums.get(key(i)) || [0, 1, 0];
      out[i] = s[0]; out[i + 1] = s[1]; out[i + 2] = s[2];
    }
    return unitize(out);
  }
  // Centres the mesh, scales it to fit in a unit ball, and adds smooth normals if none are given.
  function buildMesh(positions, normals) {
    if (positions.length < 9) throw new ModelError('That file has no surfaces to draw.');
    if (positions.length % 9 !== 0) throw new ModelError("That file's triangles are incomplete.");
    if (positions.length / 9 > MAX_TRIANGLES) throw new ModelError('That model has ' + positions.length / 9 + ' triangles, which is too many for this phone. Reduce it to under ' + MAX_TRIANGLES + ' (a 3D program\'s Decimate or Simplify tool does this) and try again.');
    for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) throw new ModelError('That file contains broken numbers.');
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < positions.length; i += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], positions[i + a]); mx[a] = Math.max(mx[a], positions[i + a]); }
    const c = [0, 1, 2].map((a) => (mn[a] + mx[a]) / 2);
    let radius = 0;
    for (let i = 0; i < positions.length; i += 3) radius = Math.max(radius, Math.hypot(positions[i] - c[0], positions[i + 1] - c[1], positions[i + 2] - c[2]));
    if (radius <= 0) throw new ModelError('That model has no size.');
    const out = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) for (let a = 0; a < 3; a++) out[i + a] = (positions[i + a] - c[a]) / radius;
    const n = normals && normals.length === positions.length ? unitize(normals) : smoothNormals(out);
    return { positions: out, normals: n, triangleCount: out.length / 9 };
  }

  // ---- Sample meshes ----
  const SAMPLE_NAMES = ['Sphere', 'Cube', 'Cylinder', 'Cone', 'Egg'];
  function Builder() { const p = [], n = []; return { vertex(x, y, z, nx, ny, nz) { p.push(x, y, z); n.push(nx, ny, nz); }, build: () => buildMesh(p, n) }; }
  function grid(b, uS, vS, point, normal) {
    for (let i = 0; i < uS; i++) for (let j = 0; j < vS; j++) {
      const u0 = i / uS, u1 = (i + 1) / uS, v0 = j / vS, v1 = (j + 1) / vS;
      for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]]) { const q = point(u, v), m = normal(u, v); b.vertex(q[0], q[1], q[2], m[0], m[1], m[2]); }
    }
  }
  const sphPt = (u, v) => { const a = TAU * u, t = Math.PI * v; return [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)]; };
  function sampleSphere() { const b = Builder(); grid(b, 48, 24, sphPt, sphPt); return b.build(); }
  function sampleEgg() {
    const b = Builder();
    grid(b, 48, 24, (u, v) => { const a = TAU * u, t = Math.PI * v, nar = 1 + 0.09 * (1 - Math.cos(t)); return [0.8 * Math.sin(t) * Math.cos(a) * nar, Math.cos(t) * 1.1, 0.8 * Math.sin(t) * Math.sin(a) * nar]; },
      (u, v) => { const a = TAU * u, t = Math.PI * v; return [Math.sin(t) * Math.cos(a), Math.cos(t) * 0.7, Math.sin(t) * Math.sin(a)]; });
    return b.build();
  }
  function sampleCube() {
    const b = Builder();
    for (const f of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) {
      const u = [f[0] !== 0 ? 0 : 1, f[0] !== 0 ? 1 : 0, 0];
      const v = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        b.vertex(f[0] + u[0] * s + v[0] * t, f[1] + u[1] * s + v[1] * t, f[2] + u[2] * s + v[2] * t, f[0], f[1], f[2]);
      }
    }
    return b.build();
  }
  function capDisc(b, y, r, up) {
    const n = 48, ny = up ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const a0 = TAU * i / n, a1 = TAU * (i + 1) / n;
      b.vertex(0, y, 0, 0, ny, 0);
      if (up) { b.vertex(r * Math.cos(a1), y, r * Math.sin(a1), 0, ny, 0); b.vertex(r * Math.cos(a0), y, r * Math.sin(a0), 0, ny, 0); }
      else { b.vertex(r * Math.cos(a0), y, r * Math.sin(a0), 0, ny, 0); b.vertex(r * Math.cos(a1), y, r * Math.sin(a1), 0, ny, 0); }
    }
  }
  function sampleCylinder() {
    const b = Builder();
    grid(b, 48, 1, (u, v) => { const a = TAU * u; return [0.6 * Math.cos(a), 1 - 2 * v, 0.6 * Math.sin(a)]; }, (u) => { const a = TAU * u; return [Math.cos(a), 0, Math.sin(a)]; });
    capDisc(b, 1, 0.6, true); capDisc(b, -1, 0.6, false);
    return b.build();
  }
  function sampleCone() {
    const b = Builder(), slope = 0.4;
    grid(b, 48, 1, (u, v) => { const a = TAU * u, r = 0.8 * v; return [r * Math.cos(a), 1 - 2 * v, r * Math.sin(a)]; },
      (u) => { const a = TAU * u, l = Math.sqrt(1 + slope * slope); return [Math.cos(a) / l, slope / l, Math.sin(a) / l]; });
    capDisc(b, -1, 0.8, false);
    return b.build();
  }
  const sampleByName = (name) => ({ Cube: sampleCube, Cylinder: sampleCylinder, Cone: sampleCone, Egg: sampleEgg }[name] || sampleSphere)();

  const api = {
    V, add, sub, applyRot, mul, aboutX, aboutY, aboutZ, poly, moved, orient, project,
    ring, frustum, box, sphere, cylinder, cone, Loomis: L, loomisHead, Figure: F, figure,
    ModelError, MAX_TRIANGLES, buildMesh, smoothNormals, SAMPLE_NAMES, sampleByName
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Forms3D = api;
})(typeof self !== 'undefined' ? self : this);
