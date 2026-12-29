const assert = require('assert');
const T = require('../js/core-trace.js');
const P = require('../js/core-paint.js');
let n = 0;
const test = (name, fn) => { try { fn(); n++; } catch (e) { console.error('FAIL', name, '\n  ', e.message); process.exitCode = 1; } };
const near = (a, b, eps, m) => assert.ok(Math.abs(a - b) <= eps, (m || '') + ' ' + a + ' vs ' + b);
const P_ = (name) => P.PAINTS.find((p) => p.name === name);

// ---- Overlay ----
test('gesture pan', () => {
  const t = T.applyGesture(T.newTransform(), { cx: 100, cy: 100, panX: 50, panY: -30, zoom: 1, rotDeg: 0, vw: 400, vh: 800 });
  near(t.offsetX, 50 / 400, 1e-9); near(t.offsetY, -30 / 400, 1e-9); assert.strictEqual(t.scale, 1);
});
test('zoom clamps and keeps centre on screen', () => {
  let t = T.newTransform();
  for (let i = 0; i < 50; i++) t = T.applyGesture(t, { cx: 0, cy: 0, panX: 500, panY: 500, zoom: 2, rotDeg: 0, vw: 400, vh: 800 });
  assert.ok(t.scale <= T.MAX_SCALE); assert.ok(t.offsetX * 400 + 200 <= 400 + 1e-6);
});
test('zoom about a point keeps that point fixed', () => {
  const t = T.applyGesture(T.newTransform(), { cx: 300, cy: 500, panX: 0, panY: 0, zoom: 2, rotDeg: 0, vw: 400, vh: 800 });
  // image centre (200,400) moves away from the pinch point (300,500) by 2x: (100,100)->(-100,-100)
  near(t.offsetX * 400 + 200, 100, 1e-6); near(t.offsetY * 400 + 400, 300, 1e-6);
});
test('rotation normalises', () => { near(T.normalizeDegrees(190), -170, 1e-9); near(T.normalizeDegrees(-180), 180, 1e-9); });

// ---- Guides ----
test('guide defaults and handles', () => {
  const g = T.newGuides(); assert.deepStrictEqual(T.activeHandles(g), []);
  g.mode = 'twoPoint'; assert.deepStrictEqual(T.activeHandles(g), ['horizon', 'vp1', 'vp2']);
});
test('drag moves horizon vertically and clamps', () => {
  const g = Object.assign(T.newGuides(), { mode: 'onePoint' });
  const d = T.dragged(g, 'horizon', 0, 100, 400, 800); near(d.horizonY, 0.45 + 0.125, 1e-9);
  assert.strictEqual(T.dragged(g, 'vp1', 1e6, 0, 400, 800).onePointX, 3);
});
test('hit test finds nearest point, horizon band otherwise', () => {
  const g = Object.assign(T.newGuides(), { mode: 'onePoint' });
  assert.strictEqual(T.hitTest(g, { px: 200, py: 360, w: 400, h: 800, handleRadius: 40, horizonBand: 28, markerInset: null }), 'vp1');
  assert.strictEqual(T.hitTest(g, { px: 50, py: 365, w: 400, h: 800, handleRadius: 40, horizonBand: 28, markerInset: null }), 'horizon');
  assert.strictEqual(T.hitTest(g, { px: 50, py: 600, w: 400, h: 800, handleRadius: 40, horizonBand: 28, markerInset: null }), null);
});
test('off-screen point shows as edge marker with gain', () => {
  const g = Object.assign(T.newGuides(), { mode: 'twoPoint' });
  assert.ok(T.showsAsMarker(g, 'vp1', 400, 800, 0));
  const m = T.markerPos(g, 'vp1', 400, 800, 22, 0); assert.ok(m.x >= 0 && m.x <= 400);
  assert.ok(T.dragGain(g, 'vp1', 400, 800, 22, 0) > 1);
});
test('point from edge', () => {
  const g = Object.assign(T.newGuides(), { mode: 'twoPoint' });
  const s = T.pointFromEdge(g, 'vp1', 100, 500, 200, 400, 400, 800); // slope -1, horizon y=360: x=100+(360-500)*(100)/(-100)=240
  near(s.leftX, 240 / 400, 1e-9);
  assert.strictEqual(T.pointFromEdge(g, 'vp1', 0, 400, 300, 401, 400, 800), null);
  assert.strictEqual(T.pointFromEdge(g, 'vp3', 100, 500, 200, 400, 400, 800), null);
});
test('third point from two edges', () => {
  const g = Object.assign(T.newGuides(), { mode: 'threePoint' });
  const s = T.thirdPointFromEdges(g, { ax: 100, ay: 700, bx: 150, by: 400 }, { ax: 300, ay: 700, bx: 250, by: 400 }, 400, 800);
  near(s.thirdX, 0.5, 1e-9); near(s.thirdY, 100 / 800, 1e-9);
  assert.strictEqual(T.thirdPointFromEdges(g, { ax: 100, ay: 700, bx: 100, by: 400 }, { ax: 300, ay: 700, bx: 300, by: 400 }, 400, 800), null);
});
test('rays: inside = even circle; outside = cone covering the screen', () => {
  const a = T.rayAngles(200, 400, 400, 800, 4); near(a[1], Math.PI / 2, 1e-9);
  const b = T.rayAngles(-300, 400, 400, 800, 7); assert.strictEqual(b.length, 7);
  assert.ok(b[0] < b[6]);
});

// ---- Tilt ----
test('tilt flat', () => {
  near(T.tiltRead('flat', 0, 0, 9.81).degrees, 0, 1e-9);
  const r = T.tiltRead('flat', 0.5, 0, 9.8); assert.ok(r.degrees > 2 && r.hint === 'Raise the left edge');
  assert.strictEqual(T.tiltRead('off', 0, 0, 9.8), null); assert.strictEqual(T.tiltRead('flat', 0, 0, 0.1), null);
});
test('tilt upright', () => {
  near(T.tiltRead('upright', 0, 9.81, 0).degrees, 0, 1e-9);
  assert.ok(T.tiltRead('upright', 0, 9.8, 1.5).hint.includes('down'));
});

// ---- Measure ----
test('measure angles', () => {
  near(T.measureRead(0, 100, 100, 0).degrees, 45, 1e-9);
  near(T.measureRead(100, 0, 0, 100).degrees, 45, 1e-9);
  near(T.measureRead(0, 0, 100, 100).degrees, -45, 1e-9);
  assert.strictEqual(T.measureRead(0, 0, 3, 3), null);
  const a = T.measureRead(0, 100, 100, 100), b = T.measureRead(0, 100, 100, 0);
  near(T.angleBetween(a, b), 45, 1e-9); near(T.lengthRatio(a, b), Math.SQRT2, 1e-9);
  assert.strictEqual(T.describeLine(a), 'level (0°)');
});

// ---- Outline ----
test('outline finds a square edge, flat picture gives nothing', () => {
  const w = 60, h = 60, px = new Uint32Array(w * h).fill(0xFFFFFFFF);
  for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) px[y * w + x] = 0xFF000000;
  const out = T.outline(px, w, h, 0.5);
  assert.ok(out.some((v) => v === 0xFF111111)); assert.strictEqual(out[30 * w + 30], 0); assert.strictEqual(out[2 * w + 2], 0);
  assert.ok(T.outline(new Uint32Array(w * h).fill(0xFF808080), w, h, 1).every((v) => v === 0));
});

// ---- Colour ----
test('white/black lab', () => { near(P.toLab(P.rgb(255, 255, 255)).l, 100, 0.01); near(P.toLab(P.rgb(0, 0, 0)).l, 0, 0.01); });
test('identical colours compare as identical', () => {
  const r = P.compare(P.rgb(120, 60, 40), P.rgb(120, 60, 40)); assert.strictEqual(r.verdict, 'Practically identical'); assert.strictEqual(r.advice.length, 0);
});
test('compare advises lighter / hue', () => {
  const r = P.compare(P.rgb(80, 40, 30), P.rgb(200, 120, 100)); assert.ok(r.advice.some((a) => a.includes('lighter')));
});
test('white gain neutralises a warm cast', () => {
  const k = P.whiteGainFrom(P.rgb(250, 230, 200)), w = P.applyWhiteGain(P.rgb(250, 230, 200), k);
  assert.ok(Math.abs(w.r - w.b) <= 2);
});

// ---- Paint mixing ----
test('single paint mixes to itself', () => {
  const o = P_('Yellow Ochre'), m = P.mixPaints([[o, 3]]);
  assert.ok(Math.abs(m.r - o.rgb.r) <= 1 && Math.abs(m.g - o.rgb.g) <= 1 && Math.abs(m.b - o.rgb.b) <= 1);
});
test('white lightens, black darkens, yellow+blue -> green, order independent', () => {
  const red = P_('Cadmium Red'), L = (c) => P.toLab(c).l;
  assert.ok(L(P.mixPaints([[red, 1], [P_('Titanium White'), 1]])) > L(red.rgb) + 10);
  assert.ok(L(P.mixPaints([[red, 1], [P_('Ivory Black'), 1]])) < L(red.rgb));
  assert.ok(P.toLab(P.mixPaints([[P_('Cadmium Yellow Light'), 1], [P_('Ultramarine Blue'), 1]])).a < 0);
  assert.deepStrictEqual(P.mixPaints([[red, 1], [P_('Yellow Ochre'), 2]]), P.mixPaints([[P_('Yellow Ochre'), 2], [red, 1]]));
});
test('recipe finds a known mix and a single paint', () => {
  const target = P.mixPaints([[P_('Ultramarine Blue'), 2], [P_('Titanium White'), 1]]);
  const r = P.recipe(target, P.PAINTS); assert.ok(r.deltaE < 1); assert.ok(r.parts.every((p) => p.count >= 1));
  assert.ok(P.recipe(P_('Burnt Sienna').rgb, P.PAINTS).deltaE < 1);
});
test('suggestions', () => {
  const cur = P_('Burnt Sienna').rgb, tgt = P.mixPaints([[P_('Burnt Sienna'), 9], [P_('Titanium White'), 1]]);
  const s = P.suggestAdditions(cur, tgt, P.PAINTS); assert.ok(s.length > 0); assert.strictEqual(s[0].paint.name, 'Titanium White');
  assert.strictEqual(P.suggestAdditions(cur, cur, P.PAINTS).length, 0);
  for (let i = 1; i < s.length; i++) assert.ok(s[i - 1].deltaE <= s[i].deltaE);
  assert.strictEqual(P.amountWords(0.02), 'a tiny touch'); assert.strictEqual(P.amountWords(0.4), 'a good amount');
});

// ---- Values / ellipse ----
test('posterize gives only the requested greys', () => {
  const px = new Uint32Array(256); for (let i = 0; i < 256; i++) px[i] = (0xFF000000 | (i << 16) | (i << 8) | i) >>> 0;
  for (const lv of [2, 3, 5, 7]) { const set = new Set(P.posterize(px, lv)); assert.ok(set.size <= lv && set.size >= 2); }
  assert.strictEqual(P.posterize(px, 99).length, 256);
});
test('ellipse', () => {
  near(P.ratioForDegrees(30), 0.5, 1e-9); near(P.degreesForRatio(0.5), 30, 1e-9);
  const o = P.ellipseOutline(0, 0, 10, 90, 0, 8); near(Math.hypot(o[1].x, o[1].y), 10, 1e-9);
  near(P.degreesAtHeight(1, 1), 45, 1e-9);
});
test('value scale', () => {
  const s = P.valueSteps(5); assert.strictEqual(s.length, 5); near(s[0].lightness, 100, 1e-9); assert.strictEqual(s[4].grey, 0);
  assert.strictEqual(P.nearestStep(100, 5), 1); assert.strictEqual(P.nearestStep(0, 5), 5);
});


// ---- Curved (fisheye) guides ----
const curved = (patch) => Object.assign(T.newGuides(), { mode: 'curved', horizonY: 0.45, curveY: 0.45 }, patch || {});
test('curved: handles for 5 and 4 point', () => {
  assert.ok(T.PERSP.modes.includes('curved'));
  assert.deepStrictEqual(T.activeHandles(curved()), ['horizon', 'vp1']);
  assert.deepStrictEqual(T.activeHandles(curved({ curve: 'four' })), ['horizon', 'vp1', 'vp2']);
});
test('curved 5-point: straight ahead is the centre, side points on the circle of vision', () => {
  const c = T.curveSetup(curved(), 400, 800);
  const ahead = c.project([0, 0, 1]); near(ahead.x, 200, 1e-6); near(ahead.y, 360, 1e-6);
  const right = c.project([1, 0, 0]); near(right.x, 200 + c.f * Math.PI / 2, 1e-6); near(right.y, 360, 1e-6);
  near(right.x, 400, 1e-6, 'at 180° lens the side point sits on the screen edge');
  const up = c.project([0, 1, 0]); near(up.x, 200, 1e-6); near(up.y, 360 - c.f * Math.PI / 2, 1e-6);
});
test('curved: level view has a straight horizon through the centre', () => {
  const g = curved();
  near(T.curveHorizonY(g, 400, 800, 200), 360, 1e-3); near(T.curveHorizonY(g, 400, 800, 30), 360, 1e-3);
});
test('curved: looking up puts the horizon below the centre and bends it (lower in the middle)', () => {
  const g = curved({ horizonY: 0.55 }), c = T.curveSetup(g, 400, 800);
  assert.ok(c.pitch > 0);
  const mid = T.curveHorizonY(g, 400, 800, 200), side = T.curveHorizonY(g, 400, 800, 30);
  near(mid, 440, 1e-3); assert.ok(side < mid - 5, 'side ' + side + ' mid ' + mid);
});
test('curved: one vertical runs straight through the centre', () => {
  const c = T.curveSetup(curved(), 400, 800);
  const verticals = T.curveFamily(c, c.dirs.c, 12);
  const straight = verticals.find((pl) => pl.every((q) => Math.abs(q.x - 200) < 1e-6));
  assert.ok(straight, 'a straight vertical at the centre');
});
test('curved: every curve of a family passes through its vanishing point', () => {
  const c = T.curveSetup(curved({ curve: 'four', horizonY: 0.5 }), 400, 800), vp = c.project(c.dirs.a);
  const fam = T.curveFamily(c, c.dirs.a, 8);
  // each great circle starts at its vanishing point (t = 0)
  const starts = fam.filter((pl) => Math.hypot(pl[0].x - vp.x, pl[0].y - vp.y) < 1e-6);
  assert.strictEqual(starts.length, 8);
});
test('curved: moving the centre carries the horizon with it', () => {
  const g = curved({ horizonY: 0.5 }), m = T.dragged(g, 'vp1', 40, 80, 400, 800);
  near(m.curveX, 0.6, 1e-9); near(m.curveY, 0.55, 1e-9); near(m.horizonY, 0.6, 1e-9);
});
test('curved 4-point: left point is left of centre on a level horizon; dragging it right narrows the turn', () => {
  const g = curved({ curve: 'four' }), p = T.handlePos(g, 'vp2', 400, 800);
  assert.ok(p.x < 200); near(p.y, 360, 1e-6);
  const m = T.dragged(g, 'vp2', 20, 0, 400, 800); assert.ok(m.turn < 45);
  assert.ok(T.dragged(g, 'vp2', -5000, 0, 400, 800).turn <= T.CURVE.maxTurn);
});
test('curved: the horizon can be grabbed on the curve, and tilt is limited', () => {
  const g = curved({ horizonY: 0.55 }), y = T.curveHorizonY(g, 400, 800, 30);
  assert.strictEqual(T.hitTest(g, { px: 30, py: y + 5, w: 400, h: 800, handleRadius: 40, horizonBand: 28 }), 'horizon');
  const far = T.dragged(g, 'horizon', 0, 100000, 400, 800), c = T.curveSetup(far, 400, 800);
  assert.ok(c.pitch <= T.CURVE.maxTiltDeg * Math.PI / 180 + 1e-9);
});
test('curved: edge tool does not apply', () => { assert.strictEqual(T.pointFromEdge(curved(), 'vp1', 0, 0, 100, 100, 400, 800), null); });

// ---- Paper lying flat, seen at a slant ----
const sheet = [{ x: 120, y: 200 }, { x: 290, y: 210 }, { x: 370, y: 480 }, { x: 30, y: 460 }];
test('paper: the sheet corners land on the marked corners, and back', () => {
  const m = T.paperMatrix(sheet, 0);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
    const p = T.applyH(m.toScreen, u, v); near(p.x, sheet[i].x, 1e-6); near(p.y, sheet[i].y, 1e-6);
    const q = T.applyH(m.toPaper, sheet[i].x, sheet[i].y); near(q.x, u, 1e-9); near(q.y, v, 1e-9);
  });
});
test('paper: matches a real tilted camera, not just the corners', () => {
  // An A4 sheet on a table 1.5-3.5 units ahead, camera 2 above it looking down 40 degrees.
  const t = 40 * Math.PI / 180, cam = (X, Z) => { const y = -2, yc = y * Math.cos(t) + Z * Math.sin(t), zc = -y * Math.sin(t) + Z * Math.cos(t); return { x: 200 + 500 * X / zc, y: 400 - 500 * yc / zc }; };
  const W = 1.4, far = 3.5, near_ = 1.5, m = T.paperMatrix([cam(-W / 2, far), cam(W / 2, far), cam(W / 2, near_), cam(-W / 2, near_)], 0);
  for (const [u, v] of [[0.5, 0.5], [0.25, 0.1], [0.8, 0.7]]) {
    const want = cam(-W / 2 + u * W, far - v * (far - near_)), got = T.applyH(m.toScreen, u, v); near(got.x, want.x, 1e-6); near(got.y, want.y, 1e-6);
  }
  assert.ok(T.applyH(m.toScreen, 0.5, 0.5).y < (cam(0, far).y + cam(0, near_).y) / 2, 'the middle of the sheet sits nearer the far edge');
});
test('paper: turning moves the top of the drawing to the next edge', () => {
  const p = T.applyH(T.paperMatrix(sheet, 1).toScreen, 0, 0); near(p.x, sheet[1].x, 1e-6); near(p.y, sheet[1].y, 1e-6);
});
test('paper: crossed or flat corners are refused; corners are ordered', () => {
  assert.strictEqual(T.paperMatrix([sheet[0], sheet[2], sheet[1], sheet[3]], 0), null);
  assert.strictEqual(T.paperMatrix([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 50, y: 100 }], 0), null);
  assert.deepStrictEqual(T.orderCorners([sheet[2], sheet[0], sheet[3], sheet[1]]), sheet);
});
test('paper: a drag moves the image so it stays under the finger', () => {
  const m = T.paperMatrix(sheet, 0), pw = 700, ph = 990, g = { cx: 200, cy: 330, panX: 24, panY: -31, zoom: 1, rotDeg: 0, vw: 400, vh: 800 };
  const t = T.applyGesture(T.newTransform(), T.paperGesture(g, m, pw, ph)), a = T.applyH(m.toPaper, 200, 330);
  const moved = T.applyH(m.toScreen, a.x + t.offsetX * pw / pw, a.y + t.offsetY * pw / ph); near(moved.x, 224, 1e-6); near(moved.y, 299, 1e-6);
});
test('paper: proportions', () => { near(T.paperAspect('a4', false), 210 / 297, 1e-9); near(T.paperAspect('a4', true), 297 / 210, 1e-9); });
const scene = (quad, paper, table, w = 160, h = 320) => {
  const d = new Uint8ClampedArray(w * h * 4), m = quad && T.paperMatrix(quad, 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const q = m && T.applyH(m.toPaper, x + 0.5, y + 0.5), on = q && q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1, c = on ? paper : table, noise = ((x * 7 + y * 13) % 11) - 5, i = (y * w + x) * 4;
    d[i] = c[0] + noise; d[i + 1] = c[1] + noise; d[i + 2] = c[2] + noise; d[i + 3] = 255;
  }
  return T.findPaper(d, w, h);
};
test('paper: finds a white sheet on a wooden table, straight or turned', () => {
  for (const quad of [[{ x: 45, y: 90 }, { x: 118, y: 92 }, { x: 146, y: 200 }, { x: 12, y: 196 }], [{ x: 60, y: 70 }, { x: 140, y: 120 }, { x: 95, y: 220 }, { x: 14, y: 150 }]]) {
    const f = scene(quad, [225, 222, 215], [140, 95, 60]); assert.ok(f, 'found');
    const want = T.orderCorners(quad); f.forEach((p, i) => assert.ok(Math.hypot(p.x - want[i].x, p.y - want[i].y) < 4, i + ' ' + JSON.stringify(p)));
  }
});
test('paper: gives up when there is no sheet, or it runs off the picture', () => {
  assert.strictEqual(scene(null, [0, 0, 0], [140, 95, 60]), null);
  assert.strictEqual(scene([{ x: 45, y: 90 }, { x: 118, y: 92 }, { x: 190, y: 380 }, { x: -20, y: 380 }], [225, 222, 215], [140, 95, 60]), null);
});

console.log(n + ' tests passed');
