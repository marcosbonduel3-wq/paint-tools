/* TraceView web app: live camera with a reference image, perspective guides and drawing aids over it. */
(function () {
  'use strict';
  const T = Trace, U = UI, { h } = U;
  const SETTINGS_KEY = 'tv.settings.v1', DB = 'traceview', LINE_COLOURS = ['#40C4FF', '#FFD740'], LINE_NAMES = ['A', 'B'];
  const REC_META_KEY = 'tv.lastRecording', REC_RATES = { standard: 5000000, small: 1500000 };
  const app = document.getElementById('app'), video = document.getElementById('cam'), stage = document.getElementById('stage'), ui = document.getElementById('ui');
  U.blockPageZoom(); U.registerServiceWorker();

  // ---------- State ----------
  const saved = U.Store.get(SETTINGS_KEY, {});
  // The sheet on the table: corners as fractions of the screen, clockwise from the top left. While it is on, the image lies on the sheet.
  function readPaper(p) {
    const ok = p && Array.isArray(p.corners) && p.corners.length === 4 && p.corners.every((c) => c && Number.isFinite(c.x) && Number.isFinite(c.y));
    return { on: ok && !!p.on, corners: ok ? p.corners : null, size: p && T.PAPER.sizes[p.size] ? p.size : 'a4', landscape: !!(p && p.landscape), turn: p && Number.isInteger(p.turn) ? p.turn : 0 };
  }
  const S = {
    image: null, opacity: T.Opacity.clamp(saved.opacity === undefined ? T.Opacity.def : saved.opacity), locked: !!saved.locked, imageVisible: saved.imageVisible !== false,
    showGrid: !!saved.showGrid, keepScreenOn: !!saved.keepScreenOn, flipTilt: !!saved.flipTilt, recQuality: saved.recQuality === 'small' ? 'small' : 'standard',
    transform: Object.assign(T.newTransform(), saved.transform || {}), guides: Object.assign(T.newGuides(), saved.guides || {}),
    minimal: false, traceRestore: null, wide: false, tiltMode: 'off', exposureLocked: false, edgeTool: null, edgeDrag: null, measure: null,
    paper: readPaper(saved.paper), altTransform: Object.assign(T.newTransform(), saved.altTransform || {}), paperEdit: false, paperDrag: null,
    studyView: 'off', detail: 0.5, studyWorking: false, filteredImage: null, frozen: null, filteredScene: null, busy: false, cameraProblem: null,
    rec: null, lastRec: null
  };
  S.transform.scale = T.clamp(S.transform.scale, T.MIN_SCALE, T.MAX_SCALE);
  S.guides.lineCount = T.clamp(S.guides.lineCount, T.PERSP.minLines, T.PERSP.maxLines);
  S.guides.opacity = T.clamp(S.guides.opacity, T.PERSP.minOpacity, 1);
  if (!T.PERSP.modes.includes(S.guides.mode)) S.guides.mode = 'off';
  let saveTimer = null;
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }
  function saveNow() {
    // While tracing mode has locked things for you, save the locks as they were before, so the app reopens the way you left it.
    const r = S.traceRestore, locked = r ? r.image : S.locked, guides = r ? Object.assign({}, S.guides, { locked: r.guides }) : S.guides;
    U.Store.set(SETTINGS_KEY, { opacity: S.opacity, locked, imageVisible: S.imageVisible, showGrid: S.showGrid, keepScreenOn: S.keepScreenOn, flipTilt: S.flipTilt, recQuality: S.recQuality, transform: S.transform, altTransform: S.altTransform, paper: S.paper, guides });
  }
  const camera = new U.Camera(video);
  const probe = h('div', { style: 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top,0px)' }); document.body.appendChild(probe);
  const safeTop = () => parseFloat(getComputedStyle(probe).paddingTop) || 0;
  const hasGuides = () => S.guides.mode !== 'off', guidesEditable = () => hasGuides() && !S.guides.locked, toolOpen = () => !!(S.edgeTool || S.measure || S.paperEdit);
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
    const onPaper = S.paper.on || S.paperEdit, m = onPaper ? paperMatrixNow(w, hh) : null;
    if (img && S.imageVisible) { if (!onPaper) drawFit(ctx, img, w, hh, S.transform, S.opacity); else if (m) drawOnPaper(ctx, img, w, hh, m); }
    U.drawGuides(ctx, w, hh, S.guides, { wide: S.wide, showHandles: guidesEditable(), topReserve: safeTop() + U.TOP_RESERVE_BASE });
    if (S.showGrid) drawGrid(ctx, w, hh);
    if (S.edgeTool) drawEdgeTool(ctx, w, hh);
    if (S.measure) drawMeasure(ctx, w, hh);
    if (S.paperEdit) drawPaperEdit(ctx, w, hh, m); else if (S.paper.on && !S.minimal) paperOutline(ctx, w, hh, 'rgba(77,208,196,.8)', 1.5);
  }
  // ---------- Image on the sheet ----------
  const paperPx = (w, hh) => S.paper.corners.map((c) => ({ x: c.x * w, y: c.y * hh }));
  const paperMatrixNow = (w, hh) => (S.paper.corners ? T.paperMatrix(paperPx(w, hh), S.paper.turn) : null);
  // The sheet as a flat picture: 1600 px on its long side, in its real proportions.
  function sheetSize() { const a = T.paperAspect(S.paper.size, S.paper.landscape), L = 1600; return a >= 1 ? { w: L, h: Math.round(L / a) } : { w: Math.round(L * a), h: L }; }
  const sheet = document.createElement('canvas'); let sheetKey = null, sheetImg = null, warp;
  // Tilts the flat sheet into place on the graphics chip: each screen pixel looks up its own point on the paper.
  function makeWarp() {
    const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { antialias: false }); if (!gl) return null;
    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision highp float; uniform vec3 a, b, c; uniform vec2 res, css; uniform sampler2D t;' +
      'void main(){ vec3 q = vec3(gl_FragCoord.x / res.x * css.x, (1.0 - gl_FragCoord.y / res.y) * css.y, 1.0); float w = dot(c, q); if (w <= 0.0) discard;' +
      'vec2 uv = vec2(dot(a, q), dot(b, q)) / w; if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) discard; gl_FragColor = texture2D(t, uv); }'));
    gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const U3 = ['a', 'b', 'c'].map((n) => gl.getUniformLocation(pr, n)), uRes = gl.getUniformLocation(pr, 'res'), uCss = gl.getUniformLocation(pr, 'css');
    cv.addEventListener('webglcontextlost', () => { warp = undefined; sheetKey = null; requestDraw(); }); // rebuilt at the next draw
    return { cv, load(src) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); },
      draw(m, w, hh, pw, ph) {
        if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
        gl.viewport(0, 0, pw, ph); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        U3.forEach((u, i) => gl.uniform3f(u, m[i * 3], m[i * 3 + 1], m[i * 3 + 2])); gl.uniform2f(uRes, pw, ph); gl.uniform2f(uCss, w, hh); gl.drawArrays(gl.TRIANGLES, 0, 3);
      } };
  }
  function drawOnPaper(ctx, img, w, hh, m) {
    if (warp === undefined) { warp = makeWarp(); if (!warp) U.toast("This browser can't draw the image at a slant."); }
    if (!warp) return;
    const z = sheetSize(), t = S.transform, key = [z.w, z.h, t.offsetX, t.offsetY, t.scale, t.rotationDeg].join();
    if (key !== sheetKey || img !== sheetImg) {
      if (sheet.width !== z.w || sheet.height !== z.h) { sheet.width = z.w; sheet.height = z.h; }
      const c = sheet.getContext('2d'); c.clearRect(0, 0, z.w, z.h); drawFit(c, img, z.w, z.h, t, 1); warp.load(sheet); sheetKey = key; sheetImg = img;
    }
    warp.draw(m.toPaper, w, hh, stage.width, stage.height);
    ctx.save(); ctx.globalAlpha = S.opacity; ctx.drawImage(warp.cv, 0, 0, w, hh); ctx.restore();
  }
  function paperOutline(ctx, w, hh, color, lw) {
    if (!S.paper.corners) return;
    const q = paperPx(w, hh);
    for (const [c, k] of [['rgba(0,0,0,.45)', lw + 2], [color, lw]]) { ctx.strokeStyle = c; ctx.lineWidth = k; ctx.beginPath(); q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.stroke(); }
  }
  function drawPaperEdit(ctx, w, hh, m) {
    const q = paperPx(w, hh), good = !!m, col = good ? '#4DD0C4' : '#FF5252';
    if (good) {
      // A grid lying on the sheet, and the edge where the top of the drawing goes.
      const at = (u, v) => T.applyH(m.toScreen, u, v), line = (a, b) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
      ctx.strokeStyle = 'rgba(77,208,196,.55)'; ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) { line(at(i / 4, 0), at(i / 4, 1)); line(at(0, i / 4), at(1, i / 4)); }
      paperOutline(ctx, w, hh, col, 2);
      ctx.strokeStyle = '#FFD740'; ctx.lineWidth = 4; line(at(0, 0), at(1, 0));
      const c = at(0.5, 0), mid = at(0.5, 0.5), d = Math.hypot(c.x - mid.x, c.y - mid.y) || 1;
      ctx.font = '600 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const tx = c.x + (c.x - mid.x) / d * 20, ty = c.y + (c.y - mid.y) / d * 16; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText('Top', tx, ty); ctx.fillStyle = '#FFD740'; ctx.fillText('Top', tx, ty);
    } else paperOutline(ctx, w, hh, col, 2);
    q.forEach((p, i) => {
      if (S.paperDrag && S.paperDrag.i === i) return; // the magnifier shows this one
      ctx.fillStyle = 'rgba(0,0,0,.35)'; U.circlePath(ctx, p.x, p.y, 15); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = '#fff'; U.circlePath(ctx, p.x, p.y, 3); ctx.fill();
    });
    if (S.paperDrag) drawLoupe(ctx, w, hh, q[S.paperDrag.i], col);
  }
  // A round magnifier above the finger, with a cross on the exact corner.
  function drawLoupe(ctx, w, hh, p, col) {
    const R = 58, zoom = 3, cx = Math.min(Math.max(p.x, R + 8), w - R - 8), cy = p.y - R - 52 > safeTop() + 8 ? p.y - R - 52 : p.y + R + 52, half = R / zoom;
    ctx.save(); U.circlePath(ctx, cx, cy, R); ctx.fillStyle = '#000'; ctx.fill(); ctx.clip();
    const src = S.frozen || video, sw = S.frozen ? src.width : video.videoWidth, sh = S.frozen ? src.height : video.videoHeight;
    if (sw && sh) {
      const k = S.frozen ? Math.min(w / sw, hh / sh) : Math.max(w / sw, hh / sh), ox = (w - sw * k) / 2, oy = (hh - sh * k) / 2; // the frozen picture is fitted, the live one fills the screen
      ctx.translate(cx, cy); ctx.scale(zoom, zoom); ctx.translate(-p.x, -p.y); ctx.beginPath(); ctx.rect(p.x - half, p.y - half, half * 2, half * 2); ctx.clip(); ctx.drawImage(src, ox, oy, sw * k, sh * k);
    }
    ctx.restore();
    for (const [c, lw] of [['rgba(0,0,0,.6)', 3], [col, 1.5]]) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(cx - 16, cy); ctx.lineTo(cx + 16, cy); ctx.moveTo(cx, cy - 16); ctx.lineTo(cx, cy + 16); ctx.stroke(); }
    U.circlePath(ctx, cx, cy, R); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    U.circlePath(ctx, p.x, p.y, 4); ctx.fillStyle = col; ctx.fill();
  }
  // The flat view and the sheet each remember where the image was.
  function setPaperOn(on) {
    if (S.paper.on === on) return;
    const t = S.transform; S.transform = S.altTransform; S.altTransform = t; S.paper = Object.assign({}, S.paper, { on }); save();
  }
  function patchPaper(p) { S.paper = Object.assign({}, S.paper, p); save(); requestDraw(); }
  function findSheet(quiet) {
    const a = area(), pic = S.frozen || camera.snapshot(a.w, a.h, 360); let found = null;
    if (pic) {
      const k = Math.min(1, 360 / Math.max(pic.width, pic.height)), c = document.createElement('canvas'); c.width = Math.round(pic.width * k); c.height = Math.round(pic.height * k);
      const x = c.getContext('2d'); x.drawImage(pic, 0, 0, c.width, c.height); found = T.findPaper(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      if (found) found = found.map((q) => ({ x: q.x / c.width, y: q.y / c.height }));
    }
    if (found) { patchPaper({ corners: found }); U.toast('Found the paper. Check the corners and drag any that are off.', 3500); }
    else if (!quiet) U.toast("Couldn't find the paper. The whole sheet must be in view, on a darker surface. You can also drag the dots.", 5000);
    return !!found;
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
  let toolNav = null, traceNav = null, paperSizeOpen = false;
  function openToolNav() { if (!toolNav) toolNav = U.navPush(() => { toolNav = null; act.stopTools(); }); }
  const act = {
    toggleLock() { S.locked = !S.locked; if (navigator.vibrate) navigator.vibrate(15); save(); renderBottom(); renderTop(); U.toast(S.locked ? 'Image locked.' : 'Image unlocked: you can move it again.', 1600); },
    toggleVisible() { S.imageVisible = !S.imageVisible; save(); requestDraw(); renderBottom(); renderTop(); },
    center() {
      const before = S.transform; S.transform = Object.assign({}, S.transform, { offsetX: 0, offsetY: 0 }); save(); requestDraw();
      U.undoToast('Image moved to the centre.', () => { S.transform = before; save(); requestDraw(); });
    },
    reset() {
      const before = S.transform; S.transform = T.newTransform(); save(); requestDraw();
      U.undoToast('Image size, turn and position reset.', () => { S.transform = before; save(); requestDraw(); });
    },
    guideMode(m) { S.guides = Object.assign({}, S.guides, { mode: m }); if (m === 'off') { S.wide = false; } save(); requestDraw(); renderOverlays(); renderBottom(); },
    guideLines(n) { S.guides = Object.assign({}, S.guides, { lineCount: T.clamp(n, T.PERSP.minLines, T.PERSP.maxLines) }); save(); requestDraw(); },
    guideOpacity(v) { S.guides = Object.assign({}, S.guides, { opacity: T.clamp(v, T.PERSP.minOpacity, 1) }); save(); requestDraw(); },
    cyclePalette() { S.guides = Object.assign({}, S.guides, { paletteIndex: (S.guides.paletteIndex + 1) % T.PERSP.paletteCount }); save(); requestDraw(); },
    toggleParallels() { S.guides = Object.assign({}, S.guides, { showParallels: !S.guides.showParallels }); save(); requestDraw(); },
    toggleWide() { S.wide = !S.wide; requestDraw(); renderOverlays(); },
    toggleGuideLock() { S.guides = Object.assign({}, S.guides, { locked: !S.guides.locked }); S.wide = false; save(); requestDraw(); renderOverlays(); },
    resetGuides() {
      const g = S.guides, f = T.newGuides();
      setGuides(Object.assign(f, { mode: g.mode, lineCount: g.lineCount, opacity: g.opacity, paletteIndex: g.paletteIndex, showParallels: g.showParallels, locked: g.locked, curve: g.curve, fov: g.fov }));
      U.undoToast('Guide positions reset.', () => setGuides(g));
    },
    startEdge(handle) {
      if (S.guides.locked) { U.toast('Unlock the guides first (Guides ▸ Lock guides).'); return; }
      S.edgeTool = { target: handle, firstEdge: null }; S.measure = null; S.wide = false; openToolNav(); renderAll();
    },
    stopTools() { S.edgeTool = null; S.measure = null; S.edgeDrag = null; if (S.paperEdit) closePaper(); if (toolNav) { const d = toolNav; toolNav = null; d(); } renderAll(); },
    startPaper() {
      const first = !S.paper.corners;
      if (first) S.paper = Object.assign({}, S.paper, { corners: T.PAPER.start.map((c) => Object.assign({}, c)) });
      setPaperOn(true); S.paperEdit = true; S.paperDrag = null; S.edgeTool = null; S.measure = null; S.wide = false; openToolNav(); renderAll();
      if (first && !findSheet(true)) U.toast('Drag the four dots onto the corners of your paper.', 4000);
    },
    paperOff() { setPaperOn(false); if (S.paperEdit) act.stopTools(); else renderAll(); U.toast('The image is flat on the screen again.', 2500); },
    startMeasure() { S.measure = []; S.edgeTool = null; S.wide = false; openToolNav(); renderAll(); }
  };
  function closePaper() {
    S.paperEdit = false; S.paperDrag = null; paperSizeOpen = false; bottomEl.style.visibility = ''; const a = area();
    if (S.paper.on && !paperMatrixNow(a.w, a.h)) { setPaperOn(false); U.toast("Those corners don't make a sheet, so the image is flat on the screen again."); }
  }
  // Tracing mode hides the controls and locks the image and guides, so a hand resting on the screen can't move them.
  function enterTrace() {
    if (toolOpen()) act.stopTools();
    S.traceRestore = { image: S.locked, guides: S.guides.locked };
    if (S.image) S.locked = true;
    S.guides = Object.assign({}, S.guides, { locked: true }); S.wide = false; S.minimal = true;
    traceNav = U.navPush(() => { traceNav = null; exitTrace(); });
    save(); renderAll();
    U.toast('Tracing mode: image and guides are locked. Tap Exit (or go back) to leave.', 3500);
  }
  function exitTrace() {
    if (!S.minimal) return;
    S.minimal = false;
    const r = S.traceRestore; S.traceRestore = null;
    if (r) { S.locked = r.image; S.guides = Object.assign({}, S.guides, { locked: r.guides }); }
    if (traceNav) { const d = traceNav; traceNav = null; d(); }
    save(); renderAll();
  }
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
      if (S.paperEdit) {
        let bi = -1, bd = 64; S.paper.corners.forEach((c, i) => { const d = Math.hypot(c.x * p.w - p.x, c.y * p.h - p.y); if (d < bd) { bd = d; bi = i; } });
        if (bi < 0) { st = null; return; }
        const c = S.paper.corners[bi]; S.paperDrag = { i: bi, gx: c.x * p.w - p.x, gy: c.y * p.h - p.y };
        const note = document.querySelector('.toast'); if (note) note.remove(); // it would cover the magnifier
        bottomEl.style.visibility = 'hidden'; requestDraw(); return;
      }
      if (S.edgeTool) { S.edgeDrag = { a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y } }; requestDraw(); }
    });
    toolLayer.addEventListener('pointermove', (e) => {
      if (!st || e.pointerId !== st.id) return; const p = pos(e);
      if (S.paperEdit) {
        const d = S.paperDrag; if (!d) return;
        patchPaper({ corners: S.paper.corners.map((c, i) => (i === d.i ? { x: T.clamp((p.x + d.gx) / p.w, 0, 1), y: T.clamp((p.y + d.gy) / p.h, 0, 1) } : c)) }); return;
      }
      if (S.edgeTool) { if (S.edgeDrag) { S.edgeDrag.b = { x: p.x, y: p.y }; requestDraw(); } return; }
      if (!S.measure) return;
      if (!st.began) { if (Math.hypot(p.x - st.start.x, p.y - st.start.y) < 6) return; st.began = true; beginMeasure(st, p); }
      moveMeasure(st, p);
    });
    const end = (e, cancel) => {
      if (!st || e.pointerId !== st.id) return; const p = pos(e);
      if (S.paperEdit) { S.paperDrag = null; bottomEl.style.visibility = ''; requestDraw(); }
      else if (S.edgeTool) {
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
    onTransform: (g) => {
      if (S.paper.on) { const a = area(), m = paperMatrixNow(a.w, a.h), z = sheetSize(); g = m && T.paperGesture(g, m, z.w, z.h); if (!g) return; } // move it on the sheet, not on the screen
      S.transform = T.applyGesture(S.transform, g); save(); requestDraw();
    },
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
    S.image = r.canvas; S.imageVisible = true; S.transform = T.newTransform(); S.altTransform = T.newTransform(); S.filteredImage = null;
    U.RefImage.save(r.canvas, file.type);
    save(); refreshStudy(); renderAll(); requestDraw(); showPreview();
  }
  async function restoreImage() {
    const c = await U.RefImage.load().catch(() => null);
    if (!c) return;
    if (!S.image) { S.image = c; refreshStudy(); renderAll(); requestDraw(); }
  }
  const chooseImage = () => U.pickFile('image/*', importFile);
  function showPreview() {
    const url = S.image.toDataURL('image/jpeg', 0.8);
    U.openSheet((sh) => [
      h('h2', { text: 'Your reference image' }), U.note('Check that this is the right picture. You can move, resize and turn it on the next screen.'),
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

  // ---------- Recording (the camera only, without the overlay) ----------
  let recTimer = null, recBadge = null, pendingRecReason = null;
  const recording = () => !!(S.rec && S.rec.recording);
  function recFileName(r) {
    const d = r.when ? new Date(r.when) : new Date(), two = (n) => String(n).padStart(2, '0');
    return 'TraceView-' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + '.' + r.ext;
  }
  function toggleRecording() { if (recording()) stopRecording(); else startRecording(false); }
  function startRecording(replace) {
    if (!camera.stream) { U.toast("The camera isn't running yet. Wait for the picture, then try again."); return; }
    if (!U.VideoRecorder.supported()) { U.toast("This browser can't record video. Open the page in Chrome."); return; }
    if (!replace && S.lastRec && !S.lastRec.saved) { askBeforeReplacing(); return; }
    let r;
    try { r = new U.VideoRecorder(camera.stream, REC_RATES[S.recQuality]); r.start(); } catch (e) { U.toast("Recording couldn't start on this browser."); return; }
    S.rec = r; r.onData = updateRecBadge; r.onError = () => stopRecording('error');
    clearInterval(recTimer); recTimer = setInterval(updateRecBadge, 500);
    U.keepAwake(true);
    if (!U.Store.get('tv.recTipShown', false)) { U.toast('Recording the camera only: the reference image and guides are not in the video. Tap ■ to stop.', 5500, null, { low: true }); U.Store.set('tv.recTipShown', true); }
    else U.toast('Recording started.', 1500, null, { low: true });
    renderTop(); renderChips();
  }
  async function stopRecording(reason) {
    const r = S.rec; if (!r) return;
    S.rec = null; clearInterval(recTimer); recTimer = null;
    const res = await r.stop();
    U.keepAwake(S.keepScreenOn);
    renderTop(); renderChips();
    if (!res) { U.toast('Nothing was recorded.'); return; }
    if (S.lastRec && S.lastRec.url) URL.revokeObjectURL(S.lastRec.url);
    S.lastRec = Object.assign(res, { saved: false, when: Date.now() });
    U.Store.set(REC_META_KEY, { type: res.type, ext: res.ext, seconds: res.seconds, saved: false, when: S.lastRec.when });
    U.Store.putBlob(DB, 'recording', res.blob); // kept in case the app is closed before you save it
    if (document.visibilityState === 'hidden') pendingRecReason = reason || 'hidden';
    else showRecording(reason);
  }
  function markSaved() { if (!S.lastRec) return; S.lastRec.saved = true; const m = U.Store.get(REC_META_KEY, null); if (m) { m.saved = true; U.Store.set(REC_META_KEY, m); } }
  async function deleteRecording() {
    if (S.lastRec && S.lastRec.url) URL.revokeObjectURL(S.lastRec.url);
    S.lastRec = null; U.Store.remove(REC_META_KEY); await U.Store.deleteBlob(DB, 'recording');
  }
  async function restoreRecording() {
    const meta = U.Store.get(REC_META_KEY, null); if (!meta) return;
    const blob = await U.Store.getBlob(DB, 'recording');
    if (!blob) { U.Store.remove(REC_META_KEY); return; }
    S.lastRec = Object.assign({ blob }, meta);
    if (!meta.saved) U.toast('You have a recording you haven’t saved yet.', 7000, { label: 'Open', fn: () => showRecording() });
  }
  function updateRecBadge() {
    if (!recBadge || !S.rec) return;
    recBadge.querySelector('.rt').textContent = U.clock(S.rec.seconds) + '  ·  ' + U.megabytes(S.rec.bytes);
  }
  function askBeforeReplacing() {
    U.openSheet((sh) => [U.sheetHead('Unsaved recording', sh),
      U.note('Your last recording hasn’t been saved. A new recording replaces it.'),
      U.btn('Open the last recording', 'primary', () => { sh.close(); showRecording(); }),
      U.btn('Record a new one', 'secondary', () => { sh.close(); startRecording(true); })]);
  }
  function iconBtn(iconName, text, kind, onclick) { return h('button', { class: 'btn ' + kind, onclick }, U.icon(iconName, 20), h('span', { text })); }
  function showRecording(reason) {
    let confirmDelete = false;
    U.openSheet((sh) => {
      const r = S.lastRec;
      if (!r) return [U.sheetHead('Recording', sh), U.note('There is no recording.')];
      if (!r.url) r.url = URL.createObjectURL(r.blob);
      const name = recFileName(r), out = [U.sheetHead('Your recording', sh)];
      if (reason === 'hidden') out.push(U.note('Recording stopped when you left the app. Everything up to then is kept.'));
      if (reason === 'ended' || reason === 'error') out.push(U.note('The camera stopped, so the recording ended. Everything up to then is kept.', true));
      out.push(h('video', { class: 'recpreview', src: r.url, controls: '', playsinline: '', muted: '', preload: 'metadata' }));
      out.push(U.note(U.clock(r.seconds || 0) + '  ·  ' + U.megabytes(r.blob.size) + '  ·  ' + r.ext.toUpperCase() + (r.saved ? '  ·  saved' : '  ·  not saved yet')));
      out.push(iconBtn('download', 'Save to phone', 'primary', () => {
        U.downloadBlob(r.blob, name); markSaved(); sh.refresh();
        U.toast('Saved to Downloads as ' + name + '. Gallery and Files show it there.', 5000);
      }));
      if (U.canShareFiles()) out.push(iconBtn('share', 'Share…', 'secondary', async () => { const s = await U.shareBlob(r.blob, name); if (s === 'shared') { markSaved(); sh.refresh(); } else if (s === 'failed') U.toast("Couldn't share the video. Use Save to phone instead."); }));
      out.push(iconBtn('trash', confirmDelete ? 'Tap again to delete' : 'Delete', 'danger', async () => {
        if (!confirmDelete) { confirmDelete = true; sh.refresh(); return; }
        await deleteRecording(); sh.close(); U.toast('Recording deleted.');
      }));
      out.push(U.help('Closing this keeps the recording here until you record again or delete it. You can reopen it from ⋯ ▸ Last recording.'));
      return out;
    }, () => { confirmDelete = false; });
  }

  // ---------- Rendering of controls ----------
  const topEl = h('div'), chipsEl = h('div', { class: 'chipcol' }), bottomEl = h('div'), overEl = h('div'), permEl = h('div');
  ui.append(topEl, chipsEl, overEl, bottomEl, permEl); app.insertBefore(toolLayer, ui);
  let wideBtn = null; const widePos = { x: 0.9, y: 0.24 };

  function recButton() {
    const on = recording();
    return h('button', { class: 'iconbtn rec' + (on ? ' on' : ''), 'aria-label': on ? 'Stop recording' : 'Record video of the camera', onclick: toggleRecording }, U.icon(on ? 'stop' : 'record'));
  }
  function renderTop() {
    topEl.replaceChildren();
    if (!camera.granted) return;
    if (S.minimal) {
      topEl.appendChild(h('div', { style: 'position:absolute;z-index:11;right:calc(12px + var(--sar));top:calc(12px + var(--sat));display:flex;align-items:center;gap:2px;padding:0 4px;background:rgba(0,0,0,.5);border-radius:28px' },
        S.image ? h('button', { class: 'iconbtn', 'aria-label': S.imageVisible ? 'Hide image' : 'Show image', onclick: act.toggleVisible }, U.icon(S.imageVisible ? 'eye' : 'eyeOff')) : null,
        S.image ? h('button', { class: 'iconbtn', 'aria-label': S.locked ? 'Unlock image' : 'Lock image', style: S.locked ? '' : 'color:#FFD740', onclick: act.toggleLock }, U.icon(S.locked ? 'lock' : 'unlock')) : null,
        recButton(),
        h('button', { class: 'exitbtn', 'aria-label': 'Leave tracing mode', text: 'Exit', onclick: exitTrace })));
      return;
    }
    topEl.appendChild(h('div', { class: 'topbar' }, h('div', { class: 'title', text: 'TraceView' }),
      h('button', { class: 'pillbtn', 'aria-label': S.image ? 'Replace the reference image' : 'Choose a reference image', onclick: chooseImage }, U.icon('image', 20), h('span', { text: S.image ? 'Image' : 'Choose' })),
      recButton(), U.helpButton(),
      h('button', { class: 'iconbtn', 'aria-label': 'More options', onclick: showOptions }, U.icon('more'))));
  }
  function renderChips() {
    chipsEl.replaceChildren(); tilt.el = null; recBadge = null;
    if (!camera.granted) return;
    chipsEl.style.top = 'calc(' + (S.minimal ? 8 : 72) + 'px + var(--sat))';
    if (recording()) {
      recBadge = h('button', { class: 'badge recbadge', 'aria-label': 'Recording. Tap to stop.', onclick: () => stopRecording() }, h('span', { class: 'recdot' }), h('span', { class: 'rt' }));
      chipsEl.appendChild(recBadge); updateRecBadge();
    }
    if (S.tiltMode !== 'off') {
      tilt.el = h('div', { class: 'badge', style: 'padding:8px;border-radius:16px' }, h('canvas', { width: 44, height: 44, style: 'width:44px;height:44px' }),
        h('div', {}, h('div', { class: 't1', style: 'font-weight:700;font-size:15px' }), h('div', { class: 't2', style: 'font-size:12px;max-width:190px' })));
      chipsEl.appendChild(tilt.el); updateTiltView();
    }
    if (S.paper.on && !S.minimal && !S.paperEdit) chipsEl.appendChild(h('button', { class: 'badge', 'aria-label': 'The image lies on your paper. Tap to adjust the corners.', onclick: act.startPaper }, U.icon('guides', 18), h('span', { text: 'On paper · adjust' })));
    if (S.exposureLocked) chipsEl.appendChild(h('button', { class: 'badge', 'aria-label': 'Exposure and white balance locked. Tap to unlock.', onclick: () => toggleExposure() }, U.icon('lock', 18), h('span', { text: 'Exposure locked' })));
    if (S.frozen) chipsEl.appendChild(h('button', { class: 'badge', 'aria-label': 'Scene frozen. Tap to go back to the live camera.', onclick: () => unfreeze() }, U.icon('camera', 18), h('span', { text: 'Frozen · tap for live' })));
  }
  function toolBtn(iconName, label, onclick, o) {
    o = o || {}; return h('button', { class: 'toolbtn' + (o.hl ? ' hl' : ''), disabled: o.disabled, 'aria-pressed': o.pressed === undefined ? null : String(o.pressed), onclick }, h('span', { class: 'ic' }, U.icon(iconName)), h('span', { text: label }));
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
    if (S.paperEdit) {
      // Kept low, so the sheet's near corners stay reachable; the paper size opens on request.
      const P = S.paper, set = (p) => { patchPaper(p); renderBottom(); }, square = P.size === 'square', kids = [];
      kids.push(h('div', { style: 'display:flex;align-items:center' }, h('h2', { style: 'flex:1', text: 'Mark the paper' }),
        h('button', { class: 'textbtn', text: 'Turn off', onclick: act.paperOff }), h('button', { class: 'textbtn', text: 'Done', onclick: act.stopTools })));
      if (paperSizeOpen) {
        const sizes = U.chipRow(Object.keys(T.PAPER.sizes).map((k) => ({ key: k, label: T.PAPER.labels[k] })), P.size, (k) => set({ size: k })); sizes.classList.add('tight'); kids.push(sizes);
        if (!square) kids.push(U.chipRow([{ key: false, label: 'Upright' }, { key: true, label: 'Sideways' }], P.landscape, (k) => set({ landscape: k })));
        kids.push(U.note('If the picture looks stretched, check these two. Upright means the drawing is taller than it is wide.'));
      } else kids.push(U.note('Drag each dot onto a corner. Then keep phone and paper still.'));
      const row = h('div', { class: 'hrow' }, U.btn('Find paper', 'secondary', () => findSheet(false)),
        U.btn('Turn', 'secondary', () => set({ turn: (P.turn + 1) % 4, landscape: !P.landscape })), // the sheet stays put, so a quarter turn swaps upright and sideways
        U.btn(T.PAPER.labels[P.size] + (square ? '' : P.landscape ? ' sideways' : ' upright'), 'secondary', () => { paperSizeOpen = !paperSizeOpen; renderBottom(); }));
      row.lastChild.setAttribute('aria-expanded', String(paperSizeOpen)); row.classList.add('compact'); kids.push(row);
      kids.push(U.help('The yellow edge is the top of the drawing; Turn moves it to the next side. If a corner is off the screen, move the phone back, or mark a smaller rectangle on the paper and use that.'));
      const panel = h('div', { class: 'panel' }, kids);
      bottomEl.appendChild(panel); return;
    }
    if (S.measure) { measureCardEl = h('div', { class: 'panel' }); bottomEl.appendChild(measureCardEl); renderBottomLive(); return; }
    const kids = [];
    if (hasImg) {
      const slider = U.sliderRow({ label: 'Opacity', value: S.opacity, min: T.Opacity.min, max: T.Opacity.max, format: U.pct, onInput: (v) => { S.opacity = T.Opacity.clamp(v); save(); requestDraw(); } });
      slider.style.flex = '1';
      kids.push(h('div', { style: 'display:flex;align-items:center;gap:4px' },
        h('button', { class: 'iconbtn', 'aria-label': S.imageVisible ? 'Hide image' : 'Show image', 'aria-pressed': String(!S.imageVisible), style: S.imageVisible ? '' : 'color:var(--primary)', onclick: act.toggleVisible }, U.icon(S.imageVisible ? 'eye' : 'eyeOff')),
        slider));
    }
    kids.push(h('div', { class: 'toolrow' },
      hasImg ? toolBtn(S.locked ? 'lock' : 'unlock', S.locked ? 'Unlock' : 'Lock', act.toggleLock, { hl: S.locked, pressed: S.locked }) : null,
      hasImg ? toolBtn('center', 'Center', act.center, { disabled: S.locked }) : null,
      hasImg ? toolBtn('reset', 'Reset', act.reset, { disabled: S.locked }) : null,
      toolBtn('guides', 'Guides', showGuides, { hl: hasGuides() }),
      toolBtn('measure', 'Measure', act.startMeasure),
      toolBtn('tools', 'Tools', showTools, { hl: S.paper.on || S.tiltMode !== 'off' || S.exposureLocked || S.studyView !== 'off' || !!S.frozen }),
      toolBtn('trace', 'Trace', enterTrace)));
    bottomEl.appendChild(h('div', { class: 'panel' }, kids));
  }
  function renderBottomLive() {
    if (!measureCardEl) return;
    const a = area(), reads = lineReadings(a.w, a.h), A = reads[0], B = reads[1], kids = [];
    kids.push(h('div', { style: 'display:flex;align-items:center' }, h('h2', { style: 'flex:1', text: 'Angle and proportion' }),
      S.measure.length ? h('button', { class: 'textbtn', text: 'Clear', onclick: () => { S.measure = []; renderBottom(); requestDraw(); } }) : null, h('button', { class: 'textbtn', text: 'Done', onclick: act.stopTools })));
    if (!S.measure.length) kids.push(U.note('Drag a finger along something you want to measure, such as a roofline. Draw a second line to compare. Drag a dot to adjust a line.'));
    reads.forEach((r, i) => kids.push(h('div', { style: 'display:flex;gap:8px' }, h('b', { style: 'width:64px;color:' + LINE_COLOURS[i], text: 'Line ' + LINE_NAMES[i] }), h('span', { text: r ? T.describeLine(r) : 'too short to measure' }))));
    if (A && B) {
      const sharp = T.angleBetween(A, B); kids.push(h('div', { text: 'Angle between them: ' + Math.round(sharp) + '° (' + Math.round(180 - sharp) + '° the other way)' }));
      const ratio = T.lengthRatio(A, B); if (ratio !== null) kids.push(h('div', { text: 'Length: B is ' + ratio.toFixed(2) + ' times as long as A' }));
    }
    if (S.measure.length === 2) kids.push(U.note('Drawing another line starts over with A.'));
    kids.push(U.help('Measured on the screen, so a phone held at a slant changes the numbers a little. Hold it square to the scene for the truest angles.'));
    measureCardEl.replaceChildren(...kids);
  }
  function renderOverlays() {
    overEl.replaceChildren(); wideBtn = null;
    if (!camera.granted) return;
    if (!S.image && !S.busy && !hasGuides() && !toolOpen() && !S.minimal) {
      overEl.appendChild(h('div', { class: 'empty' }, h('div', { class: 'bigicon' }, U.icon('image', 44)), h('h2', { style: 'margin:0;font-size:18px', text: 'Choose a picture to trace' }),
        U.note('Point your camera at your paper, then pick the image from your photos.'), U.btn('Choose image', 'primary', chooseImage), U.btn('Perspective guides', 'secondary', showGuides)));
    }
    if (guidesEditable() && !toolOpen()) { wideBtn = U.movableButton(overEl, { pos: widePos, icon: 'wide', label: 'Wide view of guides. Drag to move this button.', onTap: act.toggleWide }); wideBtn.setActive(S.wide); wideBtn.style.zIndex = 9; }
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
      onToggleWideView: act.toggleWide, onToggleLock: act.toggleGuideLock, onReset: act.resetGuides, onChange: (p) => setGuides(Object.assign({}, S.guides, p)), onEdgeTarget: (hd) => { sh.close(); act.startEdge(hd); }
    }), null, { light: true });
  }
  async function toggleExposure() {
    const lock = !S.exposureLocked;
    if (lock) {
      const ok = await camera.setLockExposure(true);
      if (!ok) { camera.exposureLocked = false; U.toast("This browser can't lock the camera's exposure. Chrome on Android usually can."); return; }
    } else await camera.setLockExposure(false);
    S.exposureLocked = lock; renderChips(); renderBottom();
  }
  function showTools() {
    U.openSheet((sh) => {
      const out = [U.sheetHead('Tools', sh)];
      out.push(h('h3', { text: 'Paper flat on the table' }), U.note('Lean the phone against something instead of holding it overhead. Mark the corners of your paper and the image lies on it in perspective.'));
      out.push(U.btn(S.paper.on ? 'Adjust the paper corners' : 'Mark the paper corners', S.paper.on ? 'secondary' : 'primary', () => { sh.close(); act.startPaper(); }));
      if (S.paper.on) out.push(U.btn('Back to a flat image', 'secondary', () => { sh.close(); act.paperOff(); }));
      out.push(h('h3', { text: 'Outline view' }), U.help('See the reference image, or a frozen still of the real scene, as lines only. It changes what you see, not the file.'));
      out.push(U.chipRow([{ key: 'off', label: 'Normal' }, { key: 'outline', label: 'Outline' }], S.studyView, (v) => { S.studyView = v; refreshStudy(); sh.refresh(); }));
      if (S.studyView === 'outline') {
        out.push(U.sliderRow({ label: 'Detail', value: S.detail, min: 0, max: 1, format: () => '', onInput: (v) => { S.detail = v; refreshStudy(150); } }), U.help('Low shows only the main shapes; high adds the small ones.'));
      }
      if (S.studyView !== 'off' && !S.image && !S.frozen) out.push(U.note('Load a reference image, or freeze the scene below, to use this.', true));
      out.push(U.btn(S.frozen ? 'Back to live camera' : 'Freeze the scene', 'secondary', () => { sh.close(); S.frozen ? unfreeze() : freeze(); }));
      out.push(U.help('Freezing keeps a still of what the camera sees, so changing light or moving clouds cannot confuse your study. Turning the phone releases it.'));
      out.push(h('h3', { text: 'Level' }), U.help('Shows whether the phone is parallel to your paper, which avoids a stretched or slanted view. Choose how your paper is placed.'));
      out.push(U.chipRow(T.TILT.modes.map((m) => ({ key: m, label: T.TILT.labels[m] })), S.tiltMode, async (m) => { await setTiltMode(m); sh.refresh(); }));
      if (S.tiltMode === 'upright') out.push(U.help('For paper on a wall or easel. This checks up and down tilt only; it cannot tell whether you are square to the paper left to right.'));
      if (S.tiltMode !== 'off') out.push(U.toggleRow({ title: 'Level reads the wrong way?', subtitle: 'Switch on if the bubble moves opposite to how the phone tips.', on: S.flipTilt, onToggle: () => { S.flipTilt = !S.flipTilt; tilt.g = null; save(); sh.refresh(); } }));
      out.push(U.toggleRow({ title: 'Lock exposure and white balance', subtitle: 'Keeps brightness and colour steady while you draw (and in recordings). Unlock when the light changes.', on: S.exposureLocked, onToggle: async () => { await toggleExposure(); sh.refresh(); } }));
      return out;
    });
  }
  function showOptions() {
    U.openSheet((sh) => {
      const out = [U.sheetHead('Options', sh),
        U.toggleRow({ title: 'Alignment grid', subtitle: 'Centre lines and thirds, to help you line things up', on: S.showGrid, onToggle: () => { S.showGrid = !S.showGrid; save(); requestDraw(); sh.refresh(); } }),
        U.toggleRow({ title: 'Keep screen on', subtitle: 'Stops the screen from sleeping while you trace. It is always kept on while recording.', on: S.keepScreenOn, onToggle: () => { S.keepScreenOn = !S.keepScreenOn; U.keepAwake(S.keepScreenOn || recording()); save(); sh.refresh(); } }),
        h('h3', { text: 'Recording' }),
        U.chipRow([{ key: 'standard', label: 'Standard' }, { key: 'small', label: 'Smaller file' }], S.recQuality, (k) => { S.recQuality = k; save(); sh.refresh(); }),
        U.note(S.recQuality === 'standard' ? 'Sharp video, about 40 MB per minute.' : 'Softer video, about 11 MB per minute. Good for long sessions.'),
        U.help('The ● button records what the camera sees, without the reference image or guides. Keep the phone in one orientation while recording. Leaving the app stops the recording and keeps what was recorded.')];
      if (S.lastRec) out.push(U.btn('Last recording (' + U.clock(S.lastRec.seconds || 0) + (S.lastRec.saved ? ', saved)' : ', not saved)'), 'secondary', () => { sh.close(); showRecording(); }));
      out.push(h('h3', { text: 'Tips' }), U.note("One finger moves the image. Pinch to resize. Twist two fingers to turn it. Lock it once it lines up."),
        U.help('Turn the screen brightness up so your paper and the image are easy to see. A steady light on your drawing surface also helps the camera.'));
      return out;
    });
  }

  // ---------- Camera lifecycle ----------
  async function startCamera() { await camera.start(); renderAll(); }
  camera.onChange = () => { if (S.rec && !camera.stream) stopRecording('ended'); renderAll(); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (camera.status === 'idle' || camera.status === 'granted') camera.start();
      if (S.keepScreenOn) U.keepAwake(true);
      if (pendingRecReason) { const r = pendingRecReason; pendingRecReason = null; showRecording(r); }
    } else {
      saveNow();
      if (recording()) stopRecording('hidden');
    }
  });
  window.addEventListener('pagehide', saveNow);
  let lastLandscape = null;
  new ResizeObserver(() => {
    const a = area(), land = a.w > a.h;
    if (lastLandscape !== null && land !== lastLandscape && S.frozen) unfreeze('Frozen scene released because the phone was turned.');
    if (lastLandscape !== null && land !== lastLandscape && S.paper.on) { act.paperOff(); S.paper = Object.assign({}, S.paper, { corners: null }); save(); U.toast('The phone was turned, so the paper corners need marking again.', 6000, { label: 'Mark', fn: act.startPaper }); }
    lastLandscape = land; renderBottomLive(); requestDraw();
  }).observe(stage);

  // ---------- Go ----------
  renderAll(); restoreImage(); restoreRecording();
  if (S.keepScreenOn) U.keepAwake(true);
  camera.permissionState().then((s) => { if (s === 'granted') startCamera(); });
  window.TraceViewDebug = { S, camera, draw, act, importFile, startRecording, stopRecording, showRecording, enterTrace, exitTrace };
})();
