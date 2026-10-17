const assert = require('assert');
const F = require('../js/core-3d.js');
const M = require('../js/core-model.js');
let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.stack.split('\n').slice(0, 3).join('\n')); process.exitCode = 1; } };
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, a + ' vs ' + b);
const enc = (s) => new TextEncoder().encode(s);
const radius = (m) => { let r = 0; for (let i = 0; i < m.positions.length; i += 3) r = Math.max(r, Math.hypot(m.positions[i], m.positions[i + 1], m.positions[i + 2])); return r; };
const fails = (fn, contains) => { try { fn(); assert.fail('expected ModelError'); } catch (e) { assert.ok(e instanceof F.ModelError, e.stack); assert.ok(e.message.length > 0); if (contains) assert.ok(e.message.includes(contains), e.message); } };

// ---- OBJ ----
test('quad -> 2 triangles', () => assert.strictEqual(M.parseModel(enc('v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nf 1 2 3 4\n'), 'x.obj').triangleCount, 2));
test('negative indices and slashes', () => {
  const m = M.parseModel(enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nf -3//1 -2//1 -1//1\n'), 'model.OBJ');
  assert.strictEqual(m.triangleCount, 1); near(m.normals[2], 1, 1e-4);
});
test('missing point', () => fails(() => M.parseModel(enc('v 0 0 0\nf 1 2 3\n'), 'x.obj')));
test('obj centred and unit ball', () => {
  const m = M.parseModel(enc('v 10 10 10\nv 14 10 10\nv 10 16 10\nf 1 2 3\n'), 'x.obj');
  near(radius(m), 1, 1e-4);
  const xs = [m.positions[0], m.positions[3], m.positions[6]]; near(Math.min(...xs) + Math.max(...xs), 0, 1e-4);
});
// ---- STL ----
function binaryStl(tris) {
  const b = new ArrayBuffer(84 + 50 * tris.length), d = new DataView(b); d.setUint32(80, tris.length, true);
  let o = 84; for (const t of tris) { d.setFloat32(o, 0, true); d.setFloat32(o + 4, 0, true); d.setFloat32(o + 8, 1, true); o += 12; for (const v of t) { d.setFloat32(o, v, true); o += 4; } o += 2; }
  return new Uint8Array(b);
}
test('binary STL without a name', () => { const m = M.parseModel(binaryStl([[0, 0, 0, 1, 0, 0, 0, 1, 0]]), null); assert.strictEqual(m.triangleCount, 1); });
test('ascii STL', () => assert.strictEqual(M.parseModel(enc('solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n'), 'a.stl').triangleCount, 1));
// ---- GLB ----
function glb(json, bin) {
  let jb = enc(json); const pad = (4 - jb.length % 4) % 4; const j2 = new Uint8Array(jb.length + pad).fill(0x20); j2.set(jb);
  const bp = new Uint8Array(bin.length + (4 - bin.length % 4) % 4); bp.set(bin);
  const total = 12 + 8 + j2.length + 8 + bp.length, out = new Uint8Array(total), d = new DataView(out.buffer);
  d.setUint32(0, 0x46546C67, true); d.setUint32(4, 2, true); d.setUint32(8, total, true);
  d.setUint32(12, j2.length, true); d.setUint32(16, 0x4E4F534A, true); out.set(j2, 20);
  const o = 20 + j2.length; d.setUint32(o, bp.length, true); d.setUint32(o + 4, 0x004E4942, true); out.set(bp, o + 8);
  return out;
}
function triangleBin() { const b = new ArrayBuffer(42), d = new DataView(b); [0, 0, 0, 2, 0, 0, 0, 2, 0].forEach((f, i) => d.setFloat32(i * 4, f, true)); d.setUint16(36, 0, true); d.setUint16(38, 1, true); d.setUint16(40, 2, true); return new Uint8Array(b); }
const triJson = '{"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0,"translation":[10,0,0],"scale":[3,3,3]}],' +
  '"meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1}]}],"accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"},{"bufferView":1,"componentType":5123,"count":3,"type":"SCALAR"}],' +
  '"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36},{"buffer":0,"byteOffset":36,"byteLength":6}],"buffers":[{"byteLength":42}]}';
test('GLB triangle with node transform', () => {
  const m = M.parseModel(glb(triJson, triangleBin()), 't.glb'); assert.strictEqual(m.triangleCount, 1); near(radius(m), 1, 1e-4);
  near(Math.abs(m.positions[3] - m.positions[0]), Math.abs(m.positions[7] - m.positions[1]), 1e-4);
});
test('GLB recognised by contents', () => assert.strictEqual(M.parseModel(glb(triJson, triangleBin()), 'mystery.bin').triangleCount, 1));
test('draco refused', () => fails(() => M.parseModel(glb(triJson.replace('"asset"', '"extensionsRequired":["KHR_draco_mesh_compression"],"asset"'), triangleBin()), 't.glb'), 'compress'));
test('gltf with outside files refused', () => fails(() => M.parseModel(enc(triJson.replace('"buffers":[{"byteLength":42}]', '"buffers":[{"byteLength":42,"uri":"data.bin"}]')), 't.gltf')));
test('gltf with embedded data', () => {
  const b64 = Buffer.from(triangleBin()).toString('base64');
  assert.strictEqual(M.parseModel(enc(triJson.replace('"buffers":[{"byteLength":42}]', '"buffers":[{"byteLength":42,"uri":"data:application/octet-stream;base64,' + b64 + '"}]')), 't.gltf').triangleCount, 1);
});
test('garbage refused politely', () => {
  fails(() => M.parseModel(new Uint8Array(0), 'a.obj')); fails(() => M.parseModel(enc('hello world'), 'a.txt')); fails(() => M.parseModel(enc('v a b c\nf 1 2 3\n'), 'a.obj'));
});
test('too many triangles refused', () => fails(() => F.buildMesh(Float32Array.from({ length: (F.MAX_TRIANGLES + 1) * 9 }, (_, i) => i % 7), null)));
test('smooth normals on a sphere face outward', () => {
  const s = F.sampleByName('Sphere'), r = F.buildMesh(s.positions, null); let worst = 1;
  for (let i = 0; i < r.positions.length; i += 3) {
    const dot = r.positions[i] * r.normals[i] + r.positions[i + 1] * r.normals[i + 1] + r.positions[i + 2] * r.normals[i + 2], len = Math.hypot(r.positions[i], r.positions[i + 1], r.positions[i + 2]);
    if (len > 0.05) worst = Math.min(worst, dot / len);
  }
  assert.ok(worst > 0.95, 'worst=' + worst);
});
test('samples well-formed', () => {
  for (const name of F.SAMPLE_NAMES) {
    const m = F.sampleByName(name); assert.ok(m.triangleCount > 4, name); near(radius(m), 1, 1e-3);
    for (let i = 0; i < m.normals.length; i += 3) near(Math.hypot(m.normals[i], m.normals[i + 1], m.normals[i + 2]), 1, 1e-3);
  }
});
test('cone wide at bottom, pointed at top', () => {
  const m = F.sampleByName('Cone'); let maxY = -9, minY = 9; for (let i = 0; i < m.positions.length; i += 3) { maxY = Math.max(maxY, m.positions[i + 1]); minY = Math.min(minY, m.positions[i + 1]); }
  let top = 0, bottom = 0; for (let i = 0; i < m.positions.length; i += 3) { const w = Math.abs(m.positions[i]); if (Math.abs(m.positions[i + 1] - maxY) < 1e-4) top = Math.max(top, w); if (Math.abs(m.positions[i + 1] - minY) < 1e-4) bottom = Math.max(bottom, w); }
  assert.ok(top < 0.01 && bottom > 0.5);
});

// ---- Forms / projection ----
test('rotation keeps length; yaw quarter turn moves front to side', () => {
  const p = F.V(1, 2, 3), q = F.orient(p, 37, 21); near(Math.hypot(q.x, q.y, q.z), Math.hypot(1, 2, 3), 1e-9);
  const f = F.orient(F.V(0, 0, 1), 90, 0); near(Math.abs(f.x), 1, 1e-9); near(f.z, 0, 1e-9);
});
test('box has 12 edges', () => { const b = F.box(1, 1, 1); assert.strictEqual(b.reduce((s, l) => s + (l.closed ? l.points.length : l.points.length - 1), 0), 12); });
test('sphere points on sphere', () => { for (const l of F.sphere(2)) for (const p of l.points) near(Math.hypot(p.x, p.y, p.z), 2, 1e-9); });
test('projection', () => {
  const c = F.project(F.V(0, 0, 0), 5, 100, 50, 60); near(c.x, 50, 1e-9); near(c.y, 60, 1e-9);
  assert.ok(F.project(F.V(1, 0, 2), 5, 100, 0, 0).x > F.project(F.V(1, 0, 0), 5, 100, 0, 0).x);
  assert.strictEqual(F.project(F.V(0, 0, 5), 5, 100, 0, 0), null);
  assert.ok(F.project(F.V(0, 1, 0), 5, 100, 0, 0).y < 0);
});
test('Loomis head layers, ball unit sphere', () => {
  const h = F.loomisHead(); for (let i = 0; i < 5; i++) assert.ok(h.some((l) => l.layer === i), 'layer ' + i);
  for (const l of h.filter((l) => l.layer === F.Loomis.ball)) for (const p of l.points) near(Math.hypot(p.x, p.y, p.z), 1, 1e-9);
});
test('figure: ~8 heads tall, stands on floor, symmetric, lean opposes, all layers', () => {
  const fig = F.figure(false, 0, 0); let minY = 1e9, maxY = -1e9;
  for (const l of fig) for (const p of l.points) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  near(minY, 0, 0.2); assert.ok(maxY > 7.5 && maxY < 8.6, 'maxY ' + maxY);
  for (let i = 0; i < 5; i++) assert.ok(fig.some((l) => l.layer === i));
  const sums = (f, layer) => f.filter((l) => l.layer === layer).flatMap((l) => l.points).reduce((s, p) => s + p.x, 0);
  assert.ok(Math.abs(sums(fig, F.Figure.torso)) < 1e-6);
  const lean = F.figure(false, 10, 0); const topX = (f) => Math.max(...f.filter((l) => l.layer === F.Figure.torso).flatMap((l) => l.points).filter((p) => p.y > 6).map((p) => p.x));
  assert.notStrictEqual(Math.round(topX(lean) * 100), Math.round(topX(fig) * 100));
});
console.log(n + ' model/form tests passed');
