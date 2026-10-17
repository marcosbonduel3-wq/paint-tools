/* TraceView web app: live camera with a reference image, perspective guides and drawing aids over it. */
(function () {
  'use strict';
  const T = Trace, U = UI, { h } = U;
  const SETTINGS_KEY = 'tv.settings.v1', DB = 'traceview', LINE_COLOURS = ['#40C4FF', '#FFD740'], LINE_NAMES = ['A', 'B'];
  const app = document.getElementById('app'), video = document.getElementById('cam'), stage = document.getElementById('stage'), ui = document.getElementById('ui');
  U.blockPageZoom(); U.registerServiceWorker();

  // ---------- State ----------
  const saved = U.Store.get(SETTINGS_KEY, {});
  const S = {
    image: null, opacity: T.Opacity.clamp(saved.opacity === undefined ? T.Opacity.def : saved.opacity), locked: !!saved.locked, imageVisible: saved.imageVisible !== false,
    showGrid: !!saved.showGrid, keepScreenOn: !!saved.keepScreenOn, flipTilt: !!saved.flipTilt,
    transform: Object.assign(T.newTransform(), saved.transform || {}), guides: Object.assign(T.newGuides(), saved.guides || {}),
    minimal: false, wide: false, tiltMode: 'off', exposureLocked: false, edgeTool: null, edgeDrag: null, measure: null,
    studyView: 'off', detail: 0.5, studyWorking: false, filteredImage: null, frozen: null, filteredScene: null, busy: false, cameraProblem: null
  };
  S.transform.scale = T.clamp(S.transform.scale, T.MIN_SCALE, T.MAX_SCALE);
  S.guides.lineCount = T.clamp(S.guides.lineCount, T.PERSP.minLines, T.PERSP.maxLines);
  S.guides.opacity = T.clamp(S.guides.opacity, T.PERSP.minOpacity, 1);
  if (!T.PERSP.modes.includes(S.guides.mode)) S.guides.mode = 'off';
  let saveTimer = null;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }
  function saveNow() {
    U.Store.set(SETTINGS_KEY, { opacity: S.opacity, locked: S.locked, imageVisible: S.imageVisible, showGrid: S.showGrid, keepScreenOn: S.keepScreenOn, flipTilt: S.flipTilt, transform: S.transform, guides: S.guides });
  }
  const camera = new U.Camera(video);
  const probe = h('div', { style: 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top,0px)' }); document.body.appendChild(probe);
  const safeTop = () => parseFloat(getComputedStyle(probe).paddingTop) || 0;
  const hasGuides = () => S.guides.mode !== 'off', guidesEditable = () => hasGuides() && !S.guides.locked, toolOpen = () => !!(S.edgeTool || S.measure);
  const area = () => ({ w: stage.clientWidth, h: stage.clientHeight });

  // ---------- Drawing ----------
  let drawQueued = false;
  function requestDraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; draw(); }); }
  function shownImage() { return !S.image ? null : S.studyView === 'off' ? S.image : S.filteredImage; }
  function drawFit(ctx, src, w, hh, tr, alpha) {
    const unit = Math.min(w, hh), base = Math.min(w / src.width, hh / src.height);
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(w / 2 + tr.offsetX * unit, hh / 2 + tr.offsetY * unit); ctx.rotate(tr.rotationDeg * Math.PI / 180); ctx.scale(base * tr.scale, base * tr.scale);
    ctx.drawImage(src, -src.width / 2, -src.height / 2); ctx.restore();
  }
  function lineReadings(w, hh) { return (S.measure || []).map((l) => T.measureRead(l.ax * w, l.ay * hh, l.bx * w, l.by * hh)); }
  function shortAngle(r) {
    const d = r.degrees, m = Math.round(Math.abs(d));
    if (Math.abs(d) < 0.5 || Math.abs(d) > 89.5) return m + '°';
    return m + (d > 0 ? '° ↗' : '° ↘');
  }
  function draw() {
    if (!camera.granted) return;
    const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh);
    const scene = S.frozen ? (S.studyView === 'off' ? S.frozen : (S.filteredScene || S.frozen)) : null;
    if (scene) {
      ctx.fillStyle = S.studyView === 'outline' ? '#fff' : '#000'; ctx.fillRect(0, 0, w, hh);
      const k = Math.min(w / scene.width, hh / scene.height); ctx.drawImage(scene, (w - scene.width * k) / 2, (hh - scene.height * k) / 2, scene.width * k, scene.height * k);
    }
    const img = shownImage();
    if (img && S.imageVisible) drawFit(ctx, img, w, hh, S.transform, S.opacity);
    U.drawGuides(ctx, w, hh, S.guides, { wide: S.wide, showHandles: guidesEditable(), topReserve: safeTop() + U.TOP_RESERVE_BASE });
    if (S.showGrid) drawGrid(ctx, w, hh);
    if (S.edgeTool) drawEdgeTool(ctx, w, hh);
    if (S.measure) drawMeasure(ctx, w, hh);
  }
  function drawGrid(ctx, w, hh) {
    const v = (x, c, lw) => { ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = lw + 1; ctx.beginPath(); ctx.moveTo(x + 1, 0); ctx.lineTo(x + 1, hh); ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, hh); ctx.stroke(); };
    const hz = (y, c, lw) => { ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = lw + 1; ctx.beginPath(); ctx.moveTo(0, y + 1); ctx.lineTo(w, y + 1); ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); };
    const soft = 'rgba(255,255,255,.4)', strong = 'rgba(77,208,196,.85)';
    v(w / 3, soft, 1); v(w * 2 / 3, soft, 1); hz(hh / 3, soft, 1); hz(hh * 2 / 3, soft, 1); v(w / 2, strong, 1.5); hz(hh / 2, strong, 1.5);
  }
  function extended(ctx, a, b, color, width, reach) {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy); if (len < 1) return;
    const ux = dx / len, uy = dy / len;
    for (const [c, lw] of [['rgba(0,0,0,.55)', width + 3], [color, width]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(a.x - ux * reach, a.y - uy * reach); ctx.lineTo(a.x + ux * reach, a.y + uy * reach); ctx.stroke(); }
  }
  function drawEdgeTool(ctx, w, hh) {
    const reach = w + hh, f = S.edgeTool.firstEdge;
    if (f) extended(ctx, { x: f.ax, y: f.ay }, { x: f.bx, y: f.by }, 'rgba(255,64,129,.55)', 2, reach);
    const d = S.edgeDrag;
    if (d) { extended(ctx, d.a, d.b, '#FF4081', 2.5, reach); ctx.fillStyle = '#FF4081'; U.circlePath(ctx, d.a.x, d.a.y, 6); ctx.fill(); U.circlePath(ctx, d.b.x, d.b.y, 6); ctx.fill(); }
  }
  function drawMeasure(ctx, w, hh) {
    S.measure.forEach((l, i) => {
      const col = LINE_COLOURS[i % 2], a = { x: l.ax * w, y: l.ay * hh }, b = { x: l.bx * w, y: l.by * hh };
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      for (const e of [a, b]) { ctx.fillStyle = 'rgba(0,0,0,.55)'; U.circlePath(ctx, e.x, e.y, 11); ctx.fill(); ctx.fillStyle = col; U.circlePath(ctx, e.x, e.y, 9); ctx.fill(); ctx.fillStyle = '#fff'; U.circlePath(ctx, e.x, e.y, 3); ctx.fill(); }
    });
    const reads = lineReadings(w, hh);
    S.measure.forEach((l, i) => {
      const r = reads[i], text = (LINE_NAMES[i % 2] + '  ' + (r ? shortAngle(r) : '')).trim();
      ctx.font = '600 15px -apple-system, Roboto, sans-serif'; const tw = ctx.measureText(text).width + 12, x = (l.ax + l.bx) / 2 * w + 10, y = (l.ay + l.by) / 2 * hh - 28;
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, tw, 24, 8) : ctx.rect(x, y, tw, 24); ctx.fill();
      ctx.fillStyle = LINE_COLOURS[i % 2]; ctx.textBaseline = 'middle'; ctx.fillText(text, x + 6, y + 12);
    });
  }

  // ---------- Actions ----------
  function setGuides(g) { S.guides = g; save(); requestDraw(); }
  const act = {
    toggleLock() { S.locked = !S.locked; if (navigator.vibrate) navigator.vibrate(15); save(); renderBottom(); renderTop(); },
    toggleVisible() { S.imageVisible = !S.imageVisible; save(); requestDraw(); renderBottom(); renderTop(); },
    center() { S.transform = Object.assign({}, S.transform, { offsetX: 0, offsetY: 0 }); save(); requestDraw(); },
    reset() { S.transform = T.newTransform(); save(); requestDraw(); },
    guideMode(m) { S.guides = Object.assign({}, S.guides, { mode: m }); if (m === 'off') { S.wide = false; } save(); requestDraw(); renderOverlays(); renderBottom(); },
    guideLines(n) { S.guides = Object.assign({}, S.guides, { lineCount: T.clamp(n, T.PERSP.minLines, T.PERSP.maxLines) }); save(); requestDraw(); },
    guideOpacity(v) { S.guides = Object.assign({}, S.guides, { opacity: T.clamp(v, T.PERSP.minOpacity, 1) }); save(); requestDraw(); },
    cyclePalette() { S.guides = Object.assign({}, S.guides, { paletteIndex: (S.guides.paletteIndex + 1) % T.PERSP.paletteCount }); save(); requestDraw(); },
    toggleParallels() { S.guides = Object.assign({}, S.guides, { showParallels: !S.guides.showParallels }); save(); requestDraw(); },
    toggleWide() { S.wide = !S.wide; requestDraw(); renderOverlays(); },
    toggleGuideLock() { S.guides = Object.assign({}, S.guides, { locked: !S.guides.locked }); S.wide = false; save(); requestDraw(); renderOverlays(); },
    resetGuides() { const g = S.guides, f = T.newGuides(); setGuides(Object.assign(f, { mode: g.mode, lineCount: g.lineCount, opacity: g.opacity, paletteIndex: g.paletteIndex, showParallels: g.showParallels })); },
    startEdge(handle) {
      if (S.guides.locked) { U.toast('Unlock the guides first (Guides > Lock guides).'); return; }
      S.edgeTool = { target: handle, firstEdge: null }; S.measure = null; S.wide = false; renderAll();
    },
    stopTools() { S.edgeTool = null; S.measure = null; S.edgeDrag = null; renderAll(); },
    startMeasure() { S.measure = []; S.edgeTool = null; S.wide = false; renderAll(); }
  };
  function onEdgeDrawn(a, b, w, hh) {
    const tool = S.edgeTool; if (!tool) return;
    if (tool.target === 'vp3') {
      if (!tool.firstEdge) { tool.firstEdge = { ax: a.x, ay: a.y, bx: b.x, by: b.y }; U.toast('Good. Now drag along a second edge that leads to the same point.'); }
      else {
        const u = T.thirdPointFromEdges(S.guides, tool.firstEdge, { ax: a.x, ay: a.y, bx: b.x, by: b.y }, w, hh); tool.firstEdge = null;
        if (!u) U.toast('Those two edges are almost parallel. Try two edges that clearly lean toward each other.'); else { setGuides(u); U.toast('Point set. Draw two more edges to refine it, or tap Done.'); }
      }
    } else {
      const u = T.pointFromEdge(S.guides, tool.target, a.x, a.y, b.x, b.y, w, hh);
      if (!u) U.toast('That edge is too level to find a point. Try a more slanted edge.'); else { setGuides(u); U.toast('Point set. Draw another edge to refine it, or tap Done.'); }
    }
    renderBottom(); requestDraw();
  }

  // ---------- Tool layers (take every touch while open) ----------
  const toolLayer = h('div', { class: 'fill', style: 'z-index:7;touch-action:none' });
  function setupToolLayer() {
    let st = null;
    const pos = (e) => { const r = toolLayer.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; };
    toolLayer.addEventListener('pointerdown', (e) => {
      if (!toolOpen()) return; e.preventDefault(); toolLayer.setPointerCapture(e.pointerId); const p = pos(e);
      st = { id: e.pointerId, start: p, began: false, line: -1, end: 1, working: null };
      if (S.edgeTool) { S.edgeDrag = { a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y } }; requestDraw(); }
    });
    toolLayer.addEventListener('pointermove', (e) => {
      if (!st || e.pointerId !== st.id) return; const p = pos(e);
      if (S.edgeTool) { if (S.edgeDrag) { S.edgeDrag.b = { x: p.x, y: p.y }; requestDraw(); } return; }
      if (!S.measure) return;
      if (!st.began) { if (Math.hypot(p.x - st.start.x, p.y - st.start.y) < 6) return; st.began = true; beginMeasure(st, p); }
      moveMeasure(st, p);
    });
    const end = (e, cancel) => {
      if (!st || e.pointerId !== st.id) return; const p = pos(e);
      if (S.edgeTool) {
        const d = S.edgeDrag; S.edgeDrag = null;
        if (d && !cancel && Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) >= 48) onEdgeDrawn(d.a, d.b, p.w, p.h); else requestDraw();
      } else if (S.measure && st.began) {
        const l = st.working && st.working[st.line];
        if (l && Math.hypot((l.bx - l.ax) * p.w, (l.by - l.ay) * p.h) < 20) { st.working.splice(st.line, 1); S.measure = st.working; }
        renderBottom(); requestDraw();
      }
      st = null;
    };
    toolLayer.addEventListener('pointerup', (e) => end(e, false)); toolLayer.addEventListener('pointercancel', (e) => end(e, true));
  }
  function beginMeasure(st, p) {
    const s = st.start, lines = S.measure.map((l) => Object.assign({}, l)); let bi = -1, be = 0, bd = 36;
    lines.forEach((l, i) => {
      const toA = Math.hypot(s.x - l.ax * s.w, s.y - l.ay * s.h); if (toA <= bd) { bi = i; be = 0; bd = toA; }
      const toB = Math.hypot(s.x - l.bx * s.w, s.y - l.by * s.h); if (toB <= bd) { bi = i; be = 1; bd = toB; }
    });
    if (bi >= 0) { st.working = lines; st.line = bi; st.end = be; }
    else { const fx = s.x / s.w, fy = s.y / s.h, fresh = { ax: fx, ay: fy, bx: fx, by: fy }; st.working = lines.length >= 2 ? [fresh] : lines.concat([fresh]); st.line = st.working.length - 1; st.end = 1; S.measure = st.working; }
  }
  function moveMeasure(st, p) {
    if (!st.working || st.line < 0 || st.line >= st.working.length) return;
    const fx = T.clamp(p.x / p.w, 0, 1), fy = T.clamp(p.y / p.h, 0, 1), l = st.working[st.line];
    if (st.end === 0) { l.ax = fx; l.ay = fy; } else { l.bx = fx; l.by = fy; }
    S.measure = st.working; renderBottomLive(); requestDraw();
  }

  // ---------- Stage touches (image + guides) ----------
  U.touchSurface(stage, {
    transformEnabled: () => !!(S.image && S.imageVisible && !S.locked && !toolOpen()),
    onTransform: (g) => { S.transform = T.applyGesture(S.transform, g); save(); requestDraw(); },
    beginDrag: (p, size) => toolOpen() ? null : U.claimGuide(p, size, () => ({ guides: S.guides, editable: guidesEditable(), wide: S.wide, topReserve: safeTop() + U.TOP_RESERVE_BASE }),
      (hd, dx, dy, sz) => { if (!S.guides.locked) setGuides(T.dragged(S.guides, hd, dx, dy, sz.w, sz.h)); })
  });
  setupToolLayer();

  // ---------- Tilt sensor ----------
  const tilt = { g: null, on: false, el: null };
  function onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x === null || a.x === undefined) return;
    // Spec: flat, screen up = (0,0,+9.8). iPhone browsers report the opposite sign.
    let k = /iPhone|iPad|iPod/.test(navigator.userAgent) ? -1 : 1; if (S.flipTilt) k = -k;
    const raw = { x: k * a.x, y: k * a.y, z: k * a.z };
    if (!tilt.g) tilt.g = raw; else { const s = 0.15; tilt.g = { x: tilt.g.x + s * (raw.x - tilt.g.x), y: tilt.g.y + s * (raw.y - tilt.g.y), z: tilt.g.z + s * (raw.z - tilt.g.z) }; }
    updateTiltView();
  }
  async function startTilt() {
    if (tilt.on) return true;
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') { U.toast('Motion access was not allowed, so the level cannot work. Reload the page to be asked again.'); return false; }
      }
    } catch (e) { U.toast('Motion access could not be requested.'); return false; }
    window.addEventListener('devicemotion', onMotion); tilt.on = true; return true;
  }
  function stopTilt() { window.removeEventListener('devicemotion', onMotion); tilt.on = false; tilt.g = null; }
  function updateTiltView() {
    if (!tilt.el || S.tiltMode === 'off') return;
    const r = tilt.g ? T.tiltRead(S.tiltMode, tilt.g.x, tilt.g.y, tilt.g.z) : null;
    const col = !r ? '#fff' : r.degrees <= T.TILT.good ? '#69F0AE' : r.degrees <= T.TILT.ok ? '#FFD740' : '#FF5252';
    const cv = tilt.el.querySelector('canvas'), c = cv.getContext('2d'), R = 22;
    c.clearRect(0, 0, 44, 44); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; U.circlePath(c, 22, 22, R - 1); c.stroke(); c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, 22); c.lineTo(44, 22); c.moveTo(22, 0); c.lineTo(22, 44); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1.5; U.circlePath(c, 22, 22, R * 0.22); c.stroke();
    if (r) { c.fillStyle = col; U.circlePath(c, 22 + r.bubbleX * R * 0.72, 22 + r.bubbleY * R * 0.72, R * 0.22); c.fill(); }
    const t1 = tilt.el.querySelector('.t1'), t2 = tilt.el.querySelector('.t2');
    t1.textContent = r ? r.degrees.toFixed(1) + '°' : 'Level'; t1.style.color = col; t2.textContent = r ? r.hint : 'Waiting for the tilt sensor…';
  }
  async function setTiltMode(m) {
    if (m !== 'off') { const ok = await startTilt(); if (!ok) return; } else stopTilt();
    S.tiltMode = m; renderChips(); renderBottom(); updateTiltView();
  }

  // ---------- Image import ----------
  async function importFile(file) {
    S.busy = true; renderOverlays();
    const r = await U.loadImageFile(file);
    S.busy = false;
    if (r.error) { U.toast(r.error); renderOverlays(); return; }
    S.image = r.canvas; S.imageVisible = true; S.transform = T.newTransform(); S.filteredImage = null;
    U.canvasToBlob(r.canvas, file.type === 'image/png' ? 'image/png' : 'image/jpeg').then((b) => b && U.Store.putBlob(DB, 'last', b));
    save(); refreshStudy(); renderAll(); requestDraw(); showPreview();
  }
  async function restoreImage() {
    const blob = await U.Store.getBlob(DB, 'last'); if (!blob) return;
    const c = await U.canvasFromBlob(blob);
    if (!c) { U.toast("Your last image couldn't be restored. Please choose it again."); return; }
    if (!S.image) { S.image = c; refreshStudy(); renderAll(); requestDraw(); }
  }
  const chooseImage = () => U.pickFile('image/*', importFile);
  function showPreview() {
    const url = S.image.toDataURL('image/jpeg', 0.8);
    U.openSheet((sh) => [
      h('h2', { text: 'Your reference image' }), U.note('Check that this is the right picture. You can move, resize and rotate it on the next screen.'),
      h('img', { class: 'preview', src: url, alt: 'Preview of the selected image' }),
      U.btn('Start tracing', 'primary', sh.close), U.btn('Choose another', 'secondary', () => { sh.close(); chooseImage(); })
    ]);
  }

  // ---------- Outline view and frozen scene ----------
  let studyToken = 0, studyTimer = null;
  function outlineOf(canvas, detail) {
    const k = Math.min(1, 1600 / Math.max(canvas.width, canvas.height));
    let src = canvas; if (k < 1) { src = document.createElement('canvas'); src.width = Math.round(canvas.width * k); src.height = Math.round(canvas.height * k); src.getContext('2d').drawImage(canvas, 0, 0, src.width, src.height); }
    return U.pixelsToCanvas(T.outline(U.canvasPixels(src), src.width, src.height, detail), src.width, src.height);
  }
  function refreshStudy(delay) {
    clearTimeout(studyTimer); const token = ++studyToken;
    if (S.studyView === 'off') { S.filteredImage = null; S.filteredScene = null; S.studyWorking = false; renderOverlays(); requestDraw(); return; }
    const img = S.image, scene = S.frozen, detail = S.detail;
    if (!img && !scene) { S.filteredImage = null; S.filteredScene = null; S.studyWorking = false; renderOverlays(); requestDraw(); return; }
    S.studyWorking = true; renderOverlays();
    studyTimer = setTimeout(() => {
      try {
        const fi = img ? outlineOf(img, detail) : null, fs = scene ? outlineOf(scene, detail) : null;
        if (token === studyToken && S.image === img && S.frozen === scene) { S.filteredImage = fi; S.filteredScene = fs; S.studyWorking = false; }
      } catch (e) { S.studyView = 'off'; S.studyWorking = false; U.toast('Not enough memory for that view. Try a smaller reference image.'); }
      renderOverlays(); requestDraw();
    }, (delay || 0) + 30);
  }
  function freeze() {
    const a = area(), c = camera.snapshot(a.w, a.h, 1400);
    if (!c) { U.toast("Couldn't capture the camera view. Wait for the picture to appear, then try again."); return; }
    S.frozen = c; S.filteredScene = null; refreshStudy(); renderChips(); requestDraw();
  }
  function unfreeze(msg) { S.frozen = null; S.filteredScene = null; if (msg) U.toast(msg); refreshStudy(); renderChips(); requestDraw(); }

  // ---------- Rendering of controls ----------
  const topEl = h('div'), chipsEl = h('div', { class: 'chipcol' }), bottomEl = h('div'), overEl = h('div'), permEl = h('div');
  ui.append(topEl, chipsEl, overEl, bottomEl, permEl); app.insertBefore(toolLayer, ui);
  let wideBtn = null; const widePos = { x: 0.93, y: 0.5 };

  function renderTop() {
    topEl.replaceChildren();
    if (!camera.granted) return;
    if (S.minimal) {
      topEl.appendChild(h('div', { style: 'position:absolute;z-index:11;right:calc(12px + var(--sar));top:calc(12px + var(--sat));display:flex;background:rgba(0,0,0,.45);border-radius:28px' },
        h('button', { class: 'iconbtn', 'aria-label': S.imageVisible ? 'Hide image' : 'Show image', text: S.imageVisible ? '👁' : '🚫', onclick: act.toggleVisible }),
        h('button', { class: 'iconbtn', 'aria-label': S.locked ? 'Unlock image' : 'Lock image', text: S.locked ? '🔒' : '🔓', onclick: act.toggleLock }),
        h('button', { class: 'iconbtn', 'aria-label': 'Leave tracing mode', text: '⤡', onclick: () => { S.minimal = false; renderAll(); } })));
      return;
    }
    topEl.appendChild(h('div', { class: 'topbar' }, h('div', { class: 'title', text: 'TraceView' }),
      h('button', { class: 'pillbtn', text: '🖼 ' + (S.image ? 'Replace image' : 'Choose image'), onclick: chooseImage }),
      h('button', { class: 'iconbtn', 'aria-label': 'More options', text: '⋯', onclick: showOptions })));
  }
  function renderChips() {
    chipsEl.replaceChildren(); tilt.el = null;
    if (!camera.granted) return;
    chipsEl.style.top = 'calc(' + (S.minimal ? 8 : 72) + 'px + var(--sat))';
    if (S.tiltMode !== 'off') {
      tilt.el = h('div', { class: 'badge', style: 'padding:8px;border-radius:16px' }, h('canvas', { width: 44, height: 44, style: 'width:44px;height:44px' }),
        h('div', {}, h('div', { class: 't1', style: 'font-weight:700;font-size:15px' }), h('div', { class: 't2', style: 'font-size:12px;max-width:190px' })));
      chipsEl.appendChild(tilt.el); updateTiltView();
    }
    if (S.exposureLocked) chipsEl.appendChild(h('button', { class: 'badge', text: '🔒 Exposure locked', 'aria-label': 'Exposure and white balance locked. Tap to unlock.', onclick: () => toggleExposure() }));
    if (S.frozen) chipsEl.appendChild(h('button', { class: 'badge', text: '📷 Frozen · tap for live', 'aria-label': 'Scene frozen. Tap to go back to the live camera.', onclick: () => unfreeze() }));
  }
  function toolBtn(icon, label, onclick, o) {
    o = o || {}; return h('button', { class: 'toolbtn' + (o.hl ? ' hl' : ''), disabled: o.disabled, onclick }, h('span', { class: 'ic', text: icon }), h('span', { text: label }));
  }
  let measureCardEl = null;
  function renderBottom() {
    bottomEl.replaceChildren(); measureCardEl = null;
    if (!camera.granted || S.minimal) return;
    const hasImg = !!S.image;
    if (S.edgeTool) {
      const t = S.edgeTool, name = U.edgeTargetLabel(t.target, S.guides.mode).toLowerCase(), two = t.target === 'vp3';
      const text = two && !t.firstEdge ? 'Drag a finger along a real edge that leads to this point (for example a building corner). You need two edges.'
        : two ? 'Now drag along a second edge that leads to the same point.' : 'Drag a finger along a real edge in the scene (a roofline, a kerb). The point moves to where that edge meets the horizon.';
      bottomEl.appendChild(h('div', { class: 'panel' }, h('div', { style: 'display:flex;align-items:flex-start;gap:8px' }, h('div', { style: 'flex:1' }, h('h2', { text: 'Setting the ' + name }), U.note(text)), h('button', { class: 'textbtn', text: 'Done', onclick: act.stopTools }))));
      return;
    }
    if (S.measure) { measureCardEl = h('div', { class: 'panel' }); bottomEl.appendChild(measureCardEl); renderBottomLive(); return; }
    const slider = U.sliderRow({ label: 'Opacity', value: S.opacity, min: T.Opacity.min, max: T.Opacity.max, format: U.pct, onInput: (v) => { S.opacity = T.Opacity.clamp(v); save(); requestDraw(); } });
    bottomEl.appendChild(h('div', { class: 'panel' }, slider, h('div', { class: 'toolrow' },
      toolBtn(S.locked ? '🔒' : '🔓', S.locked ? 'Unlock' : 'Lock', act.toggleLock, { disabled: !hasImg, hl: S.locked }),
      toolBtn(S.imageVisible ? '👁' : '🚫', S.imageVisible ? 'Hide' : 'Show', act.toggleVisible, { disabled: !hasImg, hl: !S.imageVisible }),
      toolBtn('◎', 'Center', act.center, { disabled: !hasImg || S.locked }),
      toolBtn('↺', 'Reset', act.reset, { disabled: !hasImg || S.locked }),
      toolBtn('📐', 'Guides', showGuides, { hl: hasGuides() }),
      toolBtn('🛠', 'Tools', showTools, { hl: S.tiltMode !== 'off' || S.exposureLocked }),
      toolBtn('⤢', 'Trace', () => { S.minimal = true; renderAll(); U.toast('Tracing mode on. Use the buttons at the top right to leave.'); }))));
  }
  function renderBottomLive() {
    if (!measureCardEl) return;
    const a = area(), reads = lineReadings(a.w, a.h), A = reads[0], B = reads[1], kids = [];
    kids.push(h('div', { style: 'display:flex;align-items:center' }, h('h2', { style: 'flex:1', text: 'Angle and proportion' }),
      S.measure.length ? h('button', { class: 'textbtn', text: 'Clear', onclick: () => { S.measure = []; renderBottom(); requestDraw(); } }) : null, h('button', { class: 'textbtn', text: 'Done', onclick: act.stopTools })));
    if (!S.measure.length) kids.push(U.note('Drag a finger along something you want to measure, such as a roofline or the edge of a table. Draw a second line to compare it with the first. Drag a dot to adjust a line.'));
    reads.forEach((r, i) => kids.push(h('div', { style: 'display:flex;gap:8px' }, h('b', { style: 'width:64px;color:' + LINE_COLOURS[i], text: 'Line ' + LINE_NAMES[i] }), h('span', { text: r ? T.describeLine(r) : 'too short to measure' }))));
    if (A && B) {
      const sharp = T.angleBetween(A, B); kids.push(h('div', { text: 'Angle between them: ' + Math.round(sharp) + '° (' + Math.round(180 - sharp) + '° the other way)' }));
      const ratio = T.lengthRatio(A, B); if (ratio !== null) kids.push(h('div', { text: 'Length: B is ' + ratio.toFixed(2) + ' times as long as A' }));
    }
    if (S.measure.length === 2) kids.push(U.note('Drawing another line starts over with A.'));
    kids.push(U.note('Measured on the screen, so a phone held at a slant changes the numbers a little. Hold it square to the scene for the truest angles.'));
    measureCardEl.replaceChildren(...kids);
  }
  function renderOverlays() {
    overEl.replaceChildren(); wideBtn = null;
    if (!camera.granted) return;
    if (!S.image && !S.busy && !hasGuides() && !toolOpen()) {
      overEl.appendChild(h('div', { class: 'empty' }, h('div', { style: 'font-size:44px', text: '🖼' }), h('h2', { style: 'margin:0;font-size:18px', text: 'Choose a picture to trace' }),
        U.note('Point your camera at your paper, then pick the image from your photos.'), U.btn('Choose image', 'primary', chooseImage), U.btn('Perspective guides', 'secondary', showGuides)));
    }
    if (guidesEditable() && !toolOpen()) { wideBtn = U.movableButton(overEl, { pos: widePos, icon: '⤢', label: 'Wide view of guides. Drag to move this button.', onTap: act.toggleWide }); wideBtn.setActive(S.wide); wideBtn.style.zIndex = 9; }
    if (camera.problem) overEl.appendChild(h('div', { class: 'banner', text: '⚠ ' + camera.problem }));
    if (S.busy || S.studyWorking) overEl.appendChild(h('div', { class: 'spinner' }));
  }
  function renderPermission() {
    permEl.replaceChildren();
    if (camera.granted) return;
    permEl.appendChild(U.permissionPane(camera, 'TraceView shows what your rear camera sees, so you can line your reference image up with your paper and trace it.', startCamera));
  }
  function renderAll() { renderPermission(); renderTop(); renderChips(); renderOverlays(); renderBottom(); toolLayer.style.display = toolOpen() ? 'block' : 'none'; requestDraw(); }

  // ---------- Sheets ----------
  function showGuides() {
    U.openSheet((sh) => U.guideSheetBody(sh, {
      guides: () => S.guides, wide: () => S.wide,
      onMode: act.guideMode, onLineCount: act.guideLines, onOpacity: act.guideOpacity, onCyclePalette: act.cyclePalette, onToggleParallels: act.toggleParallels,
      onToggleWideView: act.toggleWide, onToggleLock: act.toggleGuideLock, onReset: act.resetGuides, onEdgeTarget: (hd) => { sh.close(); act.startEdge(hd); }
    }));
  }
  async function toggleExposure() {
    const lock = !S.exposureLocked;
    if (lock) {
      const ok = await camera.setLockExposure(true);
      if (!ok) { camera.exposureLocked = false; U.toast("This browser can't lock the camera's exposure. (Chrome on Android can; iPhone Safari can't.)"); return; }
    } else await camera.setLockExposure(false);
    S.exposureLocked = lock; renderChips(); renderBottom();
  }
  function showTools() {
    U.openSheet((sh) => {
      const out = [U.sheetHead('Tools', sh)];
      out.push(h('h3', { text: 'Outline view' }), U.note('See the reference image, or a frozen still of the real scene, as lines only. It changes what you see, not the file.'));
      out.push(U.chipRow([{ key: 'off', label: 'Normal' }, { key: 'outline', label: 'Outline' }], S.studyView, (v) => { S.studyView = v; refreshStudy(); sh.refresh(); }));
      if (S.studyView === 'outline') {
        out.push(U.sliderRow({ label: 'Detail', value: S.detail, min: 0, max: 1, format: () => '', onInput: (v) => { S.detail = v; refreshStudy(150); } }), U.note('Low shows only the main shapes; high adds the small ones.'));
      }
      if (S.studyView !== 'off' && !S.image && !S.frozen) out.push(U.note('Load a reference image, or freeze the scene below, to use this.', true));
      out.push(U.btn(S.frozen ? 'Back to live camera' : 'Freeze the scene', 'secondary', () => { sh.close(); S.frozen ? unfreeze() : freeze(); }));
      out.push(U.note('Freezing keeps a still of what the camera sees, so changing light or moving clouds cannot confuse your study. Turning the phone releases it.'));
      out.push(h('h3', { text: 'Angle and proportion' }), U.note('Draw a line on the screen to read its angle, or draw two to compare their angle and length. It works on the live camera, with or without a reference image.'));
      out.push(U.btn('Measure angles', 'secondary', () => { sh.close(); act.startMeasure(); }));
      out.push(h('h3', { text: 'Level' }), U.note('Shows whether the phone is parallel to your paper, which avoids a stretched or slanted view. Choose how your paper is placed.'));
      out.push(U.chipRow(T.TILT.modes.map((m) => ({ key: m, label: T.TILT.labels[m] })), S.tiltMode, async (m) => { await setTiltMode(m); sh.refresh(); }));
      if (S.tiltMode === 'upright') out.push(U.note('For paper on a wall or easel. This checks up and down tilt only; it cannot tell whether you are square to the paper left to right.'));
      if (S.tiltMode !== 'off') out.push(U.toggleRow({ title: 'Level reads the wrong way?', subtitle: 'Switch this on if the bubble moves opposite to how the phone tips, or “Paper flat” is not about 0° when the phone lies flat, screen up.', on: S.flipTilt, onToggle: () => { S.flipTilt = !S.flipTilt; tilt.g = null; save(); sh.refresh(); } }));
      out.push(U.toggleRow({ title: 'Lock exposure and white balance', subtitle: 'Stops the camera from changing brightness and colour on its own, so the view stays steady while you draw. Unlock when the light changes. Many browsers (including iPhone Safari) cannot do this.', on: S.exposureLocked, onToggle: async () => { await toggleExposure(); sh.refresh(); } }));
      return out;
    });
  }
  function showOptions() {
    U.openSheet((sh) => [U.sheetHead('Options', sh),
      U.toggleRow({ title: 'Alignment grid', subtitle: 'Centre lines and thirds, to help you line things up', on: S.showGrid, onToggle: () => { S.showGrid = !S.showGrid; save(); requestDraw(); sh.refresh(); } }),
      U.toggleRow({ title: 'Keep screen on', subtitle: 'Stops the screen from sleeping while you trace (needs iOS 16.4+ or a recent Android browser)', on: S.keepScreenOn, onToggle: () => { S.keepScreenOn = !S.keepScreenOn; U.keepAwake(S.keepScreenOn); save(); sh.refresh(); } }),
      h('h3', { text: 'Brightness tip' }), U.note('Turn the screen brightness up so your paper and the image are easy to see. A steady light on your drawing surface also helps the camera.'),
      h('h3', { text: 'Gestures' }), U.note("One finger moves the image. Pinch to resize. Twist two fingers to rotate. Lock the image once it lines up, so it can't slip while you draw."),
      U.btn('Choose a different image', 'secondary', () => { sh.close(); chooseImage(); })]);
  }

  // ---------- Camera lifecycle ----------
  async function startCamera() { await camera.start(); renderAll(); }
  camera.onChange = () => renderAll();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { if (camera.status === 'idle' || camera.status === 'granted') camera.start(); if (S.keepScreenOn) U.keepAwake(true); }
    else saveNow();
  });
  window.addEventListener('pagehide', saveNow);
  let lastLandscape = null;
  new ResizeObserver(() => {
    const a = area(), land = a.w > a.h;
    if (lastLandscape !== null && land !== lastLandscape && S.frozen) unfreeze('Frozen scene released because the phone was turned.');
    lastLandscape = land; renderBottomLive(); requestDraw();
  }).observe(stage);

  // ---------- Go ----------
  renderAll(); restoreImage();
  if (S.keepScreenOn) U.keepAwake(true);
  camera.permissionState().then((s) => { if (s === 'granted') startCamera(); });
  window.TraceViewDebug = { S, camera, draw, act, importFile };
})();
