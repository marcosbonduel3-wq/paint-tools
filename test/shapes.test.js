const assert = require('assert');
const T = require('../js/core-trace.js'), S = require('../js/core-shapes.js');
let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.stack.split('\n').slice(0, 3).join('\n')); process.exitCode = 1; } };
const two = Object.assign(T.newGuides(), { mode: 'twoPoint' }), one = Object.assign(T.newGuides(), { mode: 'onePoint' });
test('2-point box computes 8 corners, 12 edges, handles', () => {
  const r = S.compute(S.newShape(), two, 400, 800); assert.ok(r.ok, r.problem);
  assert.strictEqual(r.geometry.corners.length, 8); assert.strictEqual(r.geometry.edges.length, 12);
  assert.deepStrictEqual(Object.keys(r.geometry.handles).sort(), ['edge1', 'edge2', 'edge3', 'move']);
});
test('1-point box works', () => { const r = S.compute(S.defaultShape('onePoint'), one, 400, 800); assert.ok(r.ok, r.problem); });
test('3-point or off refused', () => {
  assert.ok(!S.compute(S.newShape(), T.newGuides(), 400, 800).ok); assert.ok(!S.compute(S.newShape(), Object.assign(T.newGuides(), { mode: 'threePoint' }), 400, 800).ok);
});
test('corner on the horizon is reported as a problem, not a crash', () => {
  const s = S.newShape(); s.y = two.horizonY; const r = S.compute(s, two, 400, 800); assert.ok(!r.ok); assert.ok(r.problem.length > 0);
});
test('box edges converge on the vanishing points (2-point)', () => {
  const r = S.compute(S.newShape(), two, 400, 800), g = r.geometry, vp1 = T.handlePos(two, 'vp1', 400, 800);
  // corner0->corner1 lies on the line to vp1
  const a = g.corners[0], b = g.corners[1], cr = (b.x - a.x) * (vp1.y - a.y) - (b.y - a.y) * (vp1.x - a.x);
  assert.ok(Math.abs(cr) < 1e-6 * 400 * 800);
  // verticals stay vertical
  assert.ok(Math.abs(g.corners[4].x - g.corners[0].x) < 1e-9);
});
test('circle on floor makes one ellipse with a centre', () => {
  const s = Object.assign(S.newShape(), { kind: 'circle' }), r = S.compute(s, two, 400, 800);
  assert.ok(r.ok); assert.strictEqual(r.geometry.ellipses.length, 1); assert.strictEqual(r.geometry.ellipses[0].length, 72); assert.strictEqual(r.geometry.centres.length, 1);
});
test('square maps to itself', () => {
  const m = S.squareToQuad([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]); const c = S.quadCentre([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
  assert.ok(m); assert.ok(Math.abs(c.x - 5) < 1e-9 && Math.abs(c.y - 5) < 1e-9);
});
test('dragging: move, edge sizes, clamps', () => {
  const s = S.newShape();
  const m = S.dragged(s, two, 'move', 100, 600, 400, 800); assert.strictEqual(m.x, 0.25); assert.strictEqual(m.y, 0.75);
  const e = S.dragged(s, two, 'edge3', s.x * 400, s.y * 800 - 80, 400, 800); assert.ok(Math.abs(e.size3 - 0.1) < 1e-9);
  const f = S.dragged(s, two, 'edge1', 1e6, s.y * 800, 400, 800); assert.ok(f.size1 <= S.S.maxT);
});
test('hit test', () => {
  const r = S.compute(S.newShape(), two, 400, 800), c0 = r.geometry.corners[0];
  assert.strictEqual(S.hitTest(r.geometry, c0.x + 3, c0.y - 2, 30), 'move'); assert.strictEqual(S.hitTest(r.geometry, -500, -500, 30), null);
});
console.log(n + ' shape tests passed');
