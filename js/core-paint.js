/* Pure maths for PaintRef (colour match, paint mixing, values, ellipses). Ported from the Swift/Kotlin versions. */
(function (root) {
  'use strict';
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const rnd = (v) => Math.floor(v + 0.5);
  const hyp = (a, b) => Math.sqrt(a * a + b * b);
  const DEG = Math.PI / 180;

  // ---------- Colour ----------
  const rgb = (r, g, b) => ({ r, g, b });
  const toHex = (c) => '#' + [c.r, c.g, c.b].map((v) => clamp(v, 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  const xn = 0.95047, yn = 1.0, zn = 1.08883, EPS = 216 / 24389, KAPPA = 24389 / 27;
  const srgbToLinear = (v) => { const c = clamp(v, 0, 255) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const linearToSrgb = (lin) => { const c = clamp(lin, 0, 1); const s = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return clamp(rnd(s * 255), 0, 255); };
  const labF = (t) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
  function toLab(c) {
    const r = srgbToLinear(c.r), g = srgbToLinear(c.g), b = srgbToLinear(c.b);
    const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
    const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
    const z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b;
    const fx = labF(x / xn), fy = labF(y / yn), fz = labF(z / zn);
    return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
  }
  const chroma = (lab) => hyp(lab.a, lab.b);
  const hueDeg = (lab) => { const h = Math.atan2(lab.b, lab.a) / DEG; return h < 0 ? h + 360 : h; };
  const deltaE = (a, b) => Math.sqrt((a.l - b.l) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2);
  function whiteGainFrom(w) { const g = (c) => 1 / clamp(srgbToLinear(c), 0.02, 1); return { r: g(w.r), g: g(w.g), b: g(w.b) }; }
  function applyWhiteGain(c, k) {
    return rgb(linearToSrgb(srgbToLinear(c.r) * k.r), linearToSrgb(srgbToLinear(c.g) * k.g), linearToSrgb(srgbToLinear(c.b) * k.b));
  }
  function hueName(d) {
    let h = d % 360; h = (h + 360) % 360;
    if (h < 20) return 'pinkish red'; if (h < 55) return 'red'; if (h < 85) return 'orange'; if (h < 115) return 'yellow';
    if (h < 165) return 'green'; if (h < 215) return 'teal'; if (h < 265) return 'blue'; if (h < 305) return 'violet';
    if (h < 340) return 'purple'; return 'pinkish red';
  }
  function compare(sketch, reference) {
    const s = toLab(sketch), r = toLab(reference), de = deltaE(s, r);
    const verdict = de < 2 ? 'Practically identical' : de < 5 ? 'Very close' : de < 10 ? 'Close, but slightly different'
      : de < 20 ? 'Clearly different' : 'Very different';
    const advice = [];
    const dl = r.l - s.l;
    if (Math.abs(dl) >= 3) {
      const amt = Math.abs(dl) < 6 ? 'a touch ' : Math.abs(dl) < 15 ? '' : 'much ';
      advice.push(dl > 0 ? 'Make it ' + amt + 'lighter' : 'Make it ' + amt + 'darker');
    }
    const dc = chroma(r) - chroma(s);
    if (Math.abs(dc) >= 4) {
      const amt = Math.abs(dc) < 10 ? 'a little ' : '';
      advice.push(dc > 0 ? 'Make it ' + amt + 'more colourful (more saturated)' : 'Make it ' + amt + 'less colourful (greyer)');
    }
    if (Math.max(chroma(s), chroma(r)) >= 8 && Math.min(s.l, r.l) >= 12) {
      let dh = hueDeg(r) - hueDeg(s);
      while (dh > 180) dh -= 360;
      while (dh <= -180) dh += 360;
      if (Math.abs(dh) >= 8) {
        const from = hueName(hueDeg(s)), to = hueName(hueDeg(r));
        advice.push(from !== to ? 'Shift the hue from ' + from + ' toward ' + to
          : 'Nudge the tint slightly; both read as ' + to + ' but not quite the same');
      }
    }
    return { deltaE: de, verdict, advice };
  }

  // ---------- Paint mixing (Kubelka-Munk style, per channel) ----------
  const PAINTS = [
    { id: 1, name: 'Titanium White', code: 'PW6', rgb: rgb(244, 243, 238), scatter: 12.0 },
    { id: 2, name: 'Yellow Ochre', code: 'PY43', rgb: rgb(196, 146, 62), scatter: 2.0 },
    { id: 3, name: 'Burnt Sienna', code: 'PBr7', rgb: rgb(138, 59, 32), scatter: 1.5 },
    { id: 4, name: 'Raw Umber', code: 'PBr7', rgb: rgb(94, 76, 52), scatter: 1.2 },
    { id: 5, name: 'Burnt Umber', code: 'PBr7', rgb: rgb(74, 45, 31), scatter: 1.2 },
    { id: 6, name: 'Ultramarine Blue', code: 'PB29', rgb: rgb(44, 52, 130), scatter: 1.0 },
    { id: 7, name: 'Cadmium Red', code: 'PR108', rgb: rgb(190, 30, 35), scatter: 3.0 },
    { id: 8, name: 'Cadmium Yellow Light', code: 'PY35', rgb: rgb(250, 215, 20), scatter: 3.0 },
    { id: 9, name: 'Ivory Black', code: 'PBk9', rgb: rgb(30, 28, 26), scatter: 0.8 }
  ];
  const ks = (R) => { const r = clamp(R, 0.005, 0.995); return (1 - r) * (1 - r) / (2 * r); };
  const reflFromKs = (v) => 1 + v - Math.sqrt(v * v + 2 * v);
  const CURRENT_SCATTER = 3.0;
  // parts: [{rgb, amount, scatter}]
  function mix(parts) {
    const wsum = parts.reduce((a, p) => a + p.amount * (p.scatter === undefined ? 1 : p.scatter), 0);
    if (!parts.length || wsum <= 0) return rgb(0, 0, 0);
    const ch = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (const p of parts) {
        const v = c === 0 ? p.rgb.r : c === 1 ? p.rgb.g : p.rgb.b;
        sum += p.amount * (p.scatter === undefined ? 1 : p.scatter) * ks(srgbToLinear(v));
      }
      ch[c] = linearToSrgb(reflFromKs(sum / wsum));
    }
    return rgb(ch[0], ch[1], ch[2]);
  }
  const mixPaints = (list) => mix(list.map(([p, a]) => ({ rgb: p.rgb, amount: a, scatter: p.scatter })));
  const dist = (a, b) => deltaE(toLab(a), toLab(b));
  const FRACTIONS = [0.02, 0.04, 0.07, 0.10, 0.15, 0.20, 0.30, 0.40];
  function suggestAdditions(current, target, paints, limit) {
    limit = limit === undefined ? 3 : limit;
    const start = dist(current, target), best = [];
    for (const paint of paints) {
      let bp = null;
      for (const f of FRACTIONS) {
        const result = mix([{ rgb: current, amount: 1 - f, scatter: CURRENT_SCATTER }, { rgb: paint.rgb, amount: f, scatter: paint.scatter }]);
        const d = dist(result, target);
        if (!bp || d < bp.deltaE) bp = { paint, fraction: f, result, deltaE: d };
      }
      if (bp && bp.deltaE < start - 0.5) best.push(bp);
    }
    best.sort((a, b) => a.deltaE - b.deltaE);
    return best.slice(0, limit);
  }
  const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
  function recipe(target, paints, maxPaints, maxParts) {
    maxPaints = maxPaints || 3; maxParts = maxParts || 12;
    if (!paints.length) return null;
    let best = null;
    function consider(chosen, parts) {
      const result = mixPaints(chosen.map((p, i) => [p, parts[i]]));
      const d = dist(result, target);
      if (!best || d < best.deltaE - 1e-9) {
        const div = Math.max(parts.reduce((a, b) => gcd(a, b), 0), 1);
        best = { parts: chosen.map((p, i) => ({ paint: p, count: parts[i] / div })), result, deltaE: d };
      }
    }
    function compositions(count, total, action) {
      const parts = new Array(count).fill(0);
      (function rec(index, left) {
        if (index === count - 1) { parts[index] = left; if (left >= 1) action(parts.slice()); return; }
        for (let p = 1; p <= left - (count - index - 1); p++) { parts[index] = p; rec(index + 1, left - p); }
      })(0, total);
    }
    const n = paints.length;
    for (let size = 1; size <= Math.min(maxPaints, n); size++) {
      const idx = Array.from({ length: size }, (_, i) => i);
      for (;;) {
        const chosen = idx.map((i) => paints[i]);
        for (let total = size; total <= maxParts; total++) compositions(size, total, (p) => consider(chosen, p));
        let i = size - 1;
        while (i >= 0 && idx[i] === n - size + i) i--;
        if (i < 0) break;
        idx[i]++;
        for (let j = i + 1; j < size; j++) idx[j] = idx[j - 1] + 1;
      }
    }
    return best;
  }
  function amountWords(f) {
    if (f < 0.04) return 'a tiny touch'; if (f < 0.08) return 'a small touch'; if (f < 0.15) return 'a little';
    if (f < 0.25) return 'a fair amount'; return 'a good amount';
  }

  // ---------- Values ----------
  const VMIN = 2, VMAX = 7, LIN = Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  function lightness(r, g, b) {
    const y = 0.2126 * LIN[r & 255] + 0.7152 * LIN[g & 255] + 0.0722 * LIN[b & 255];
    return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
  }
  function greyByte(L) {
    const l = clamp(L, 0, 100);
    const y = l > 8 ? Math.pow((l + 16) / 116, 3) : l / 903.3;
    const e = y <= 0.0031308 ? 12.92 * y : 1.055 * Math.pow(y, 1 / 2.4) - 0.055;
    return clamp(rnd(e * 255), 0, 255);
  }
  // pixels: Uint32Array 0xAARRGGBB. Returns Uint32Array.
  function posterize(pixels, levels, stretch) {
    stretch = stretch === undefined ? true : stretch;
    const count = clamp(levels, VMIN, VMAX), n = pixels.length, BINS = 256;
    const lum = new Float32Array(n), hist = new Int32Array(BINS); let counted = 0;
    for (let i = 0; i < n; i++) {
      const p = pixels[i], l = lightness((p >>> 16) & 255, (p >>> 8) & 255, p & 255);
      lum[i] = l;
      if (((p >>> 24) & 255) >= 16) { hist[clamp(rnd((l / 100) * (BINS - 1)), 0, BINS - 1)]++; counted++; }
    }
    let low = 0, high = 100;
    if (stretch && counted > 0) {
      const lt = counted * 0.01, ht = counted * 0.99; let run = 0, lb = 0, hb = BINS - 1, found = false;
      for (let b = 0; b < BINS; b++) {
        run += hist[b];
        if (!found && run >= lt) { lb = b; found = true; }
        if (run >= ht) { hb = b; break; }
      }
      const cl = lb * 100 / (BINS - 1), ch = hb * 100 / (BINS - 1);
      if (ch - cl >= 8) { low = cl; high = ch; }
    }
    const greys = Array.from({ length: count }, (_, band) => { const g = greyByte(band * 100 / (count - 1)); return ((g << 16) | (g << 8) | g) >>> 0; });
    const bw = 100 / (count - 1), out = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const s = clamp((lum[i] - low) / (high - low) * 100, 0, 100);
      const band = Math.min(Math.floor(s / bw + 0.5), count - 1);
      out[i] = (((pixels[i] & 0xFF000000) | greys[band]) >>> 0);
    }
    return out;
  }

  // ---------- Ellipses and value scale ----------
  const ELL = { minDegrees: 3, maxDegrees: 90 };
  const ratioForDegrees = (d) => Math.sin(clamp(d, 0, 90) * DEG);
  const degreesForRatio = (r) => Math.asin(clamp(r, 0, 1)) / DEG;
  function ellipseOutline(cx, cy, major, degrees, rotDeg, segments) {
    segments = segments || 96;
    const minor = major * ratioForDegrees(degrees), th = rotDeg * DEG, c = Math.cos(th), s = Math.sin(th), pts = [];
    for (let i = 0; i < segments; i++) {
      const t = 2 * Math.PI * i / segments, x = major * Math.cos(t), y = minor * Math.sin(t);
      pts.push({ x: cx + x * c - y * s, y: cy + x * s + y * c });
    }
    return pts;
  }
  const degreesAtHeight = (h, d) => (d <= 0 ? 90 : Math.atan2(Math.abs(h), d) / DEG);
  const VS = { minSteps: 3, maxSteps: 11 };
  function valueSteps(count) {
    const n = clamp(count, 3, 11);
    return Array.from({ length: n }, (_, i) => { const L = 100 - 100 * i / (n - 1); return { number: i + 1, lightness: L, grey: greyByte(L) }; });
  }
  function nearestStep(L, count) {
    const n = clamp(count, 3, 11), pos = (100 - clamp(L, 0, 100)) / 100 * (n - 1);
    return clamp(Math.floor(pos + 0.5), 0, n - 1) + 1;
  }

  const api = {
    rgb, toHex, srgbToLinear, linearToSrgb, toLab, chroma, hueDeg, deltaE, whiteGainFrom, applyWhiteGain, hueName, compare,
    PAINTS, mix, mixPaints, suggestAdditions, recipe, amountWords,
    VMIN, VMAX, lightness, greyByte, posterize, ELL, ratioForDegrees, degreesForRatio, ellipseOutline, degreesAtHeight,
    VS, valueSteps, nearestStep
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Paint = api;
})(typeof self !== 'undefined' ? self : this);
