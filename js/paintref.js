/* PaintRef web app: reference tools for painting and drawing. */
(function () {
  'use strict';
  const T = Trace, P = Paint, F3 = Forms3D, U = UI, { h } = U;
  const clamp = T.clamp;
  const app = document.getElementById('app');
  U.blockPageZoom(); U.registerServiceWorker();
  const probe = h('div', { style: 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top,0px)' }); document.body.appendChild(probe);
  const safeTop = () => parseFloat(getComputedStyle(probe).paddingTop) || 0;
  const one = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const rnd = (v) => Math.floor(v + 0.5);
  const cssRgb = (c) => 'rgb(' + c.r + ',' + c.g + ',' + c.b + ')';

  // ---------- Shared state: the reference picture (memory only) and the measured paints ----------
  const ref = { canvas: null };
  const PAINT_KEY = 'pr.paints.v1';
  function paints() {
    const saved = U.Store.get(PAINT_KEY, {});
    return P.PAINTS.map((p) => { const s = saved[p.id]; return s && Number.isFinite(s.r) ? Object.assign({}, p, { rgb: P.rgb(s.r, s.g, s.b) }) : p; });
  }
  function savePaint(p, c) { const s = U.Store.get(PAINT_KEY, {}); s[p.id] = { r: clamp(c.r, 0, 255), g: clamp(c.g, 0, 255), b: clamp(c.b, 0, 255) }; U.Store.set(PAINT_KEY, s); }
  function resetPaint(p) { const s = U.Store.get(PAINT_KEY, {}); delete s[p.id]; U.Store.set(PAINT_KEY, s); }
  const isMeasured = (p) => { const o = P.PAINTS.find((q) => q.id === p.id); return o.rgb.r !== p.rgb.r || o.rgb.g !== p.rgb.g || o.rgb.b !== p.rgb.b; };

  // The reference picture is shared with TraceView and kept between visits.
  function chooseImage(done) {
    U.pickFile('image/*', async (f) => {
      const sp = h('div', { class: 'spinner' }); document.body.appendChild(sp);
      const r = await U.loadImageFile(f); sp.remove();
      if (r.error) U.toast(r.error); else { ref.canvas = r.canvas; U.RefImage.save(r.canvas, f.type); }
      if (done) done();
    });
  }
  U.RefImage.load().then((c) => { if (c && !ref.canvas) { ref.canvas = c; if (current && current.onRefLoaded) current.onRefLoaded(); } }).catch(() => {});

  // Small per-tool settings that are kept between visits.
  const prefs = (key, defaults) => Object.assign({}, defaults, U.Store.get('pr.' + key, {}));
  const savePrefs = (key, obj) => U.Store.set('pr.' + key, obj);

  // ---------- Tool frame ----------
  let current = null;
  function closeTool() { if (current) { current.cleanups.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } }); current = null; } }
  function openTool(title, build) {
    closeTool();
    const screen = h('div', { class: 'screen' }), right = h('div', { style: 'display:flex;gap:4px' });
    const top = h('div', { class: 'topbar' }, h('button', { class: 'iconbtn', 'aria-label': 'Back to all tools', onclick: home }, U.icon('back')), h('div', { class: 'title', text: title }), right, U.helpButton());
    const panel = h('div', { class: 'panel' });
    const t = {
      screen, panel, cleanups: [], alive: true,
      addLayer(el) { screen.insertBefore(el, top); return el; },
      setPanel(...nodes) { const y = panel.scrollTop; panel.replaceChildren(handle, ...nodes.flat(Infinity).filter(Boolean)); panel.scrollTop = y; },
      setTop(...nodes) { right.replaceChildren(...nodes.flat(Infinity).filter(Boolean)); },
      hidePanel(on) { panel.style.display = on ? 'none' : ''; },
      // The part of the screen between the top bar and the panel, where a tool should put its picture.
      free() {
        const sh = screen.clientHeight, tb = top.offsetHeight, pb = panel.style.display === 'none' ? sh : panel.offsetTop;
        return { top: tb, bottom: Math.max(tb + 120, Math.min(sh, pb)) };
      }
    };
    const handle = U.panelHandle(panel);
    t.cleanups.push(() => { t.alive = false; });
    screen.append(top, panel); app.replaceChildren(screen); current = t;
    const onResize = () => t.onResize && t.onResize();
    window.addEventListener('resize', onResize); t.cleanups.push(() => window.removeEventListener('resize', onResize));
    const ro = new ResizeObserver(onResize); ro.observe(panel); t.cleanups.push(() => ro.disconnect());
    t.cleanups.push(U.navPush(() => home())); // the back gesture returns to the list of tools
    build(t);
  }
  const pillBtn = (text, onclick) => h('button', { class: 'pillbtn', text, onclick });
  const row = (...kids) => h('div', { class: 'hrow' }, kids);
  const hint = (text) => text ? h('div', { class: 'hint', text }) : null;
  const msg = (text) => h('div', { class: 'msg', text });
  const errTxt = (text) => text ? U.note(text, true) : null;
  const heading = (text) => h('div', { style: 'font-weight:500;font-size:15px', text });

  // A camera filling the screen. The permission page is shown until the camera is running.
  function cameraLayer(t, why, onChange) {
    const video = h('video', { class: 'fill', playsinline: '', autoplay: '' }); video.muted = true;
    const cam = new U.Camera(video); t.addLayer(video); t.cleanups.push(() => cam.stop());
    const gate = h('div', { style: 'position:absolute;inset:0;z-index:5;pointer-events:none' }); t.addLayer(gate);
    cam.gateVisible = true;
    cam.onChange = () => { updateGate(); if (onChange) onChange(); };
    function updateGate() {
      if (cam.wanted && !cam.granted && cam.gateVisible) { gate.style.pointerEvents = 'auto'; gate.replaceChildren(U.permissionPane(cam, why, () => cam.start())); }
      else { gate.style.pointerEvents = 'none'; gate.replaceChildren(); }
    }
    cam.wanted = true; cam.updateGate = updateGate; cam.video = video;
    cam.show = (on) => { video.style.display = on ? '' : 'none'; };
    return cam;
  }
  async function toggleExposure(cam, st, render) {
    if (!st.lock) {
      const ok = await cam.setLockExposure(true);
      if (!ok) { cam.exposureLocked = false; U.toast("This browser can't lock the camera's exposure. Chrome on Android usually can."); return; }
      st.lock = true;
    } else { await cam.setLockExposure(false); st.lock = false; }
    render();
  }
  function swatchBox(label, rgb, outline) {
    return h('div', { style: 'display:flex;flex-direction:column;align-items:center;gap:2px' },
      h('div', { class: 'sw', style: 'border-color:' + outline + ';background:' + (rgb ? cssRgb(rgb) : 'transparent') }),
      h('div', { class: 'swcap', text: label }), h('div', { class: 'swcap', style: 'color:var(--text2)', text: rgb ? P.toHex(rgb) : '—' }));
  }
  function drawFit(ctx, src, w, hh, tr, alpha) {
    const unit = Math.min(w, hh), base = Math.min(w / src.width, hh / src.height);
    ctx.save(); ctx.globalAlpha = alpha; ctx.translate(w / 2 + tr.offsetX * unit, hh / 2 + tr.offsetY * unit); ctx.rotate(tr.rotationDeg * Math.PI / 180); ctx.scale(base * tr.scale, base * tr.scale);
    ctx.drawImage(src, -src.width / 2, -src.height / 2); ctx.restore();
  }
  function ring(ctx, fx, fy, w, hh, colour) {
    const x = fx * w, y = fy * hh; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.6)'; U.circlePath(ctx, x, y, 13); ctx.stroke();
    ctx.lineWidth = 2.5; ctx.strokeStyle = colour; U.circlePath(ctx, x, y, 13); ctx.stroke();
  }
  // The inverse of how drawFit places the image: which image pixel is under screen point (sx, sy).
  function screenToImage(sx, sy, vw, vh, iw, ih, tr) {
    const pp = Math.min(vw / iw, vh / ih) * tr.scale; if (pp <= 0) return null;
    const unit = Math.min(vw, vh), dx = sx - (vw / 2 + tr.offsetX * unit), dy = sy - (vh / 2 + tr.offsetY * unit), th = -tr.rotationDeg * Math.PI / 180;
    const c = Math.cos(th), s = Math.sin(th), ix = iw / 2 + (dx * c - dy * s) / pp, iy = ih / 2 + (dx * s + dy * c) / pp;
    if (ix < 0 || iy < 0 || ix >= iw || iy >= ih) return null;
    return { x: ix, y: iy, pp };
  }
  const sizeOf = (el) => ({ w: el.clientWidth, h: el.clientHeight });

  // ---------- Home ----------
  const TOOLS = [
    { group: 'For painting', key: 'colour', icon: 'drop', title: 'Colour match', text: 'Compare a colour on your canvas with your reference and get mixing tips.', run: toolColour },
    { group: 'For painting', key: 'values', icon: 'values', title: 'Values view', text: 'See a picture or the camera in a few flat tones of light and dark.', run: toolValues },
    { group: 'For painting', key: 'palette', icon: 'palette', title: 'Paint palette', text: 'Measure your own paints so the mixing tips fit your tubes.', run: toolPalette },
    { group: 'For drawing', key: 'model', icon: 'cube', title: '3D model viewer', short: '3D models', text: 'Turn a 3D model and move the light, for form and shadow.', run: toolModel },
    { group: 'For drawing', key: 'forms', icon: 'head', title: 'Construction forms', text: 'Wire heads, figures and solids to build drawings from.', run: toolForms },
    { group: 'For drawing', key: 'shapes', icon: 'box', title: 'Box and circle in perspective', short: 'Box and circle', text: 'Place a box or circle on perspective guides to check a drawing.', run: toolShapes },
    { group: 'Practice', key: 'ellipses', icon: 'ellipse', title: 'Ellipse practice', text: 'See how open a circle looks at any angle, and practise it.', run: toolEllipse },
    { group: 'Practice', key: 'valueScale', icon: 'scale', title: 'Value scale', text: 'A grey scale. Point the camera at paint to find its value.', run: toolValueScale }
  ];
  function home() {
    closeTool();
    const kids = [h('h1', { text: 'PaintRef' }), U.note('Reference tools for painting and drawing. Pick one; they work on their own.')];
    let group = '';
    for (const tool of TOOLS) {
      if (tool.group !== group) { group = tool.group; kids.push(h('h3', { text: group })); }
      kids.push(h('button', { class: 'card withicon', 'aria-label': 'Open ' + tool.title, onclick: () => openTool(tool.short || tool.title, tool.run) },
        h('span', { class: 'cic' }, U.icon(tool.icon, 24)), h('span', { class: 'ctext' }, h('b', { text: tool.title }), h('span', { text: tool.text }))));
    }
    kids.push(U.note('Works offline once opened. The camera is used only inside the tools that show it, and nothing is recorded or uploaded.'));
    const el = h('div', { class: 'home' }, kids); app.replaceChildren(el);
  }

  // ---------- Colour match ----------
  function toolColour(t) {
    const st = { transform: T.newTransform(), opacity: T.Opacity.def, mode: 'move', target: 'reference', linked: false, mine: null, reference: null, gain: null, lock: false, hint: null, recipe: null, token: 0 };
    const cam = cameraLayer(t, 'Colour match looks at your canvas or palette through the camera.', () => render());
    const stage = t.addLayer(h('canvas', { class: 'stage' })), touch = t.addLayer(h('div', { class: 'touch' }));
    const list = paints();
    function draw() {
      const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh);
      if (!cam.granted) return;
      if (ref.canvas) drawFit(ctx, ref.canvas, w, hh, st.transform, st.opacity);
      if (st.reference) ring(ctx, st.reference.fx, st.reference.fy, w, hh, '#FF9100');
      if (st.mine) ring(ctx, st.mine.fx, st.mine.fy, w, hh, '#4DD0C4');
    }
    t.onResize = draw;
    function readCamera(fx, fy) {
      const a = sizeOf(touch), snap = cam.snapshot(a.w, a.h, 1280); if (!snap) return null;
      return U.averageAround(snap, fx * snap.width, fy * snap.height, Math.max(3, rnd(snap.width / 100)));
    }
    function readReference(fx, fy) {
      if (!ref.canvas) return null;
      const a = sizeOf(touch), m = screenToImage(fx * a.w, fy * a.h, a.w, a.h, ref.canvas.width, ref.canvas.height, st.transform); if (!m) return null;
      return U.averageAround(ref.canvas, Math.floor(m.x), Math.floor(m.y), clamp(Math.floor(6 / m.pp), 1, 60));
    }
    function wantRecipe() {
      st.recipe = null; const token = ++st.token; if (!st.reference) return;
      const target = st.reference.rgb;
      setTimeout(() => { if (!t.alive || token !== st.token) return; const r = P.recipe(target, list); if (t.alive && token === st.token) { st.recipe = r || null; render(); } }, 30);
    }
    U.touchSurface(touch, {
      transformEnabled: () => st.mode === 'move',
      onTransform: (g) => { st.transform = T.applyGesture(st.transform, g); if (st.reference) { st.reference = null; st.token++; st.recipe = null; render(); } draw(); },
      onTap: (p) => {
        if (st.mode === 'move') return;
        const a = sizeOf(touch); if (a.w <= 0 || a.h <= 0) return;
        const fx = p.x / a.w, fy = p.y / a.h;
        if (st.mode === 'calibrate') {
          const white = readCamera(fx, fy);
          if (white) { st.gain = P.whiteGainFrom(white); st.mode = 'pick'; st.hint = 'Calibrated. Colours from the camera are now corrected for this light.'; } else st.hint = "The camera picture isn't ready yet. Try again in a moment.";
        } else {
          st.hint = null;
          const readMine = st.target === 'mine' || st.linked, readRef = st.target === 'reference' || st.linked;
          if (readMine) { const c = readCamera(fx, fy); if (c) st.mine = { fx, fy, rgb: c }; else st.hint = "The camera picture isn't ready yet. Try again in a moment."; }
          if (readRef) { const c = readReference(fx, fy); if (c) { st.reference = { fx, fy, rgb: c }; wantRecipe(); } else st.hint = 'That spot is outside the reference image. Tap on the picture.'; }
          if (!st.linked && st.target === 'reference' && st.reference) st.target = 'mine';
        }
        render(); draw();
      }
    });
    const corrected = () => (st.mine ? (st.gain ? P.applyWhiteGain(st.mine.rgb, st.gain) : st.mine.rgb) : null);
    t.onRefLoaded = () => { render(); draw(); };
    // How close two colours are, in words and as a bar (the number is ΔE, shown only with the explanations).
    const closeness = (de) => de < 2 ? 'practically identical' : de < 5 ? 'very close' : de < 10 ? 'close' : de < 20 ? 'clearly different' : 'very different';
    const meter = (de) => h('div', { style: 'height:6px;border-radius:3px;background:var(--surface-var);margin-top:6px;overflow:hidden', 'aria-hidden': 'true' },
      h('div', { style: 'height:100%;border-radius:3px;background:' + (de < 5 ? '#69F0AE' : de < 20 ? '#FFD740' : '#FF5252') + ';width:' + clamp(100 - de * 2.5, 4, 100) + '%' }));
    function render() {
      t.setTop(pillBtn(ref.canvas ? 'Replace image' : 'Choose image', () => chooseImage(() => { st.reference = null; st.recipe = null; st.token++; render(); draw(); })));
      if (!cam.granted) { t.hidePanel(true); return; }
      t.hidePanel(false);
      const c = corrected(), res = c && st.reference ? P.compare(c, st.reference.rgb) : null;
      const adds = c && st.reference ? P.suggestAdditions(c, st.reference.rgb, list, 3) : [];
      const out = [];
      if (!ref.canvas) out.push(msg('Choose a reference image (top right). Then line it up over your canvas and tap a colour in each.'));
      out.push(U.chipRow([{ key: 'move', label: 'Move image' }, { key: 'pick', label: 'Pick colours' }], st.mode === 'move' ? 'move' : 'pick', (k) => { st.mode = k; st.hint = null; render(); }));
      if (st.mode !== 'move') {
        if (!st.linked) out.push(U.chipRow([{ key: 'reference', label: 'Tap reference' }, { key: 'mine', label: 'Tap my canvas' }], st.target, (k) => { st.target = k; render(); }));
        out.push(U.toggleRow({ title: 'Same spot for both', subtitle: 'One tap reads both, when the reference is lined up over your canvas.', on: st.linked, onToggle: () => { st.linked = !st.linked; render(); } }));
      }
      out.push(h('div', { class: 'hrow', style: 'align-items:flex-start;gap:12px' }, swatchBox('Reference', st.reference && st.reference.rgb, '#FF9100'), swatchBox(st.gain ? 'Mine (corrected)' : 'Mine', c, '#4DD0C4'),
        h('div', { style: 'flex:1' }, res ? [h('div', { style: 'font-weight:600', text: res.verdict }), meter(res.deltaE), U.help('Difference ' + one(res.deltaE) + ' (ΔE; 0 is identical, under 5 is hard to tell apart).')] : U.note('Pick a colour in the reference and one on your canvas.'))));
      if (res) {
        if (!res.advice.length) out.push(msg('Nothing to change.')); else res.advice.forEach((a) => out.push(msg('• ' + a)));
        out.push(U.help('Colours seen through a camera shift with the light. Calibrate on white paper, and use the exposure lock, for a fairer comparison.'));
        out.push(U.btn('Read my canvas again', 'secondary', () => { if (st.mine) { const n = readCamera(st.mine.fx, st.mine.fy); if (n) st.mine = { fx: st.mine.fx, fy: st.mine.fy, rgb: n }; render(); } }));
      }
      if (st.reference) {
        out.push(heading('Paint suggestions'));
        if (st.recipe) {
          out.push(row(h('div', { class: 'sw', style: 'width:36px;height:36px;border-radius:8px;border-color:#666;background:' + cssRgb(st.recipe.result) }),
            h('div', { style: 'flex:1' }, msg('Mix from scratch: ' + st.recipe.parts.map((q) => q.count + (q.count === 1 ? ' part ' : ' parts ') + q.paint.name).join(' + ')), U.note('Expected result: ' + closeness(st.recipe.deltaE) + '.'))));
        } else out.push(U.note('Working out a recipe…'));
        if (c) {
          if (!adds.length) out.push(msg('Nothing in your palette would bring your mix closer. Try the recipe above instead.'));
          else {
            out.push(msg('Or add to your mix:'));
            adds.forEach((a) => { const w = P.amountWords(a.fraction); out.push(row(h('div', { class: 'sw', style: 'width:28px;height:28px;border-radius:6px;border-color:#666;background:' + cssRgb(a.paint.rgb) }), h('div', { style: 'flex:1;font-size:15px' }, h('div', { text: w[0].toUpperCase() + w.slice(1) + ' of ' + a.paint.name }), h('div', { class: 'note', text: 'Gets you to: ' + closeness(a.deltaE) })))); });
            out.push(U.help('Add it, stir well, then tap Read my canvas again and repeat. Small steps work best.'));
          }
        }
        out.push(U.help('These are predictions from a simple paint-mixing model and your paint colours (set them in Paint palette). Real paint will differ, so treat them as a good first guess.'));
      }
      out.push(errTxt(cam.problem));
      if (st.hint) out.unshift(hint(st.hint));
      out.push(row(U.btn(st.mode === 'calibrate' ? 'Tap white paper…' : 'Calibrate on white', 'secondary', () => { st.mode = 'calibrate'; st.hint = 'Tap a patch of plain white paper in the camera view.'; render(); }),
        st.gain ? U.btn('Clear', 'secondary', () => { st.gain = null; st.hint = null; render(); }) : null));
      out.push(U.toggleRow({ title: 'Lock exposure', subtitle: "Keeps the camera's brightness and colour balance steady.", on: st.lock, onToggle: () => toggleExposure(cam, st, render) }));
      out.push(U.sliderRow({ label: 'Opacity', value: st.opacity, min: T.Opacity.min, max: 1, format: U.pct, onInput: (v) => { st.opacity = v; draw(); } }));
      if (st.mode === 'move' && ref.canvas) out.push(U.help('Drag the image to move it, pinch to resize and turn. Moving it clears the reference colour.'));
      t.setPanel(out);
    }
    render(); draw(); cam.start();
  }

  // ---------- Values view ----------
  function toolValues(t) {
    const pf = prefs('values', { levels: 3 });
    const st = { source: 'reference', levels: clamp(pf.levels, P.VMIN, P.VMAX), original: false, still: null, flat: null, flatFor: null, liveFlat: null, working: false, note: null, token: 0 };
    const cam = cameraLayer(t, 'Values view shows what the camera sees in a few flat tones.', () => render());
    cam.wanted = false;
    const stage = t.addLayer(h('canvas', { class: 'stage' })), spin = t.addLayer(h('div', { class: 'spinner', style: 'display:none' }));
    const empty = t.addLayer(h('div', { class: 'empty', style: 'display:none' }, h('div', { class: 'bigicon' }, U.icon('values', 44)),
      h('h2', { style: 'margin:0;font-size:18px', text: 'See a picture in flat tones' }), U.note('Choose a reference image, or switch to the camera.'),
      U.btn('Choose image', 'primary', () => chooseImage(() => { render(); refreshFlat(); }))));
    const base = () => (st.source === 'reference' ? ref.canvas : st.still);
    const live = () => st.source === 'camera' && !st.still;
    // Fits a picture into the area above the panel.
    function fitFree(ctx, pic, w) { const fr = t.free(), fh = fr.bottom - fr.top, k = Math.min(w / pic.width, fh / pic.height); ctx.drawImage(pic, (w - pic.width * k) / 2, fr.top + (fh - pic.height * k) / 2, pic.width * k, pic.height * k); }
    function draw() {
      const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh);
      empty.style.display = st.source === 'reference' && !ref.canvas ? '' : 'none';
      if (live()) {
        cam.show(st.original || !st.liveFlat);
        if (!st.original && st.liveFlat) ctx.drawImage(st.liveFlat, 0, 0, w, hh); // same crop as the camera view
        return;
      }
      cam.show(false);
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, hh);
      const b = base(); if (!b) return;
      const pic = st.original ? b : (st.flatFor === b ? st.flat : null); if (!pic) return;
      fitFree(ctx, pic, w);
    }
    t.onResize = draw; t.onRefLoaded = () => { render(); refreshFlat(); };
    function refreshFlat() {
      const b = base(), token = ++st.token; if (!b) { st.flat = null; st.flatFor = null; st.working = false; spin.style.display = 'none'; draw(); return; }
      st.working = true; spin.style.display = '';
      setTimeout(() => {
        if (!t.alive || token !== st.token) return;
        const k = Math.min(1, 1200 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, rnd(b.width * k)); c.height = Math.max(1, rnd(b.height * k));
        c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
        st.flat = U.pixelsToCanvas(P.posterize(U.canvasPixels(c), st.levels), c.width, c.height); st.flatFor = b; st.working = false; spin.style.display = 'none'; draw();
      }, 120);
    }
    // Live flat tones: a small frame from the camera a few times a second.
    const liveTimer = setInterval(() => {
      if (!t.alive || !live() || !cam.granted || st.original || document.hidden) return;
      const a = sizeOf(stage), snap = cam.snapshot(a.w, a.h, 480); if (!snap) return;
      st.liveFlat = U.pixelsToCanvas(P.posterize(U.canvasPixels(snap), st.levels), snap.width, snap.height); draw();
    }, 250);
    t.cleanups.push(() => clearInterval(liveTimer));
    function setSource(s) {
      st.source = s; st.original = false; st.liveFlat = null; cam.wanted = s === 'camera' && !st.still;
      if (s === 'camera' && !st.still) cam.start(); else cam.stop();
      cam.updateGate(); render(); refreshFlat();
    }
    function render() {
      t.setTop(st.source === 'reference' ? pillBtn(ref.canvas ? 'Replace image' : 'Choose image', () => chooseImage(() => { render(); refreshFlat(); })) : null);
      const out = [U.chipRow([{ key: 'reference', label: 'Reference image' }, { key: 'camera', label: 'Camera' }], st.source, setSource),
        U.sliderRow({ label: 'Tones', value: st.levels, min: P.VMIN, max: P.VMAX, step: 1, format: String, onInput: (v) => { st.levels = Math.round(v); savePrefs('values', { levels: st.levels }); clearTimeout(st.deb); st.deb = setTimeout(refreshFlat, 60); } })];
      if (st.source === 'camera') {
        if (!st.still) out.push(U.btn('Freeze this view', 'primary', () => {
          const a = sizeOf(stage), snap = cam.snapshot(a.w, a.h, 1280);
          if (snap) { st.still = snap; st.note = null; cam.wanted = false; cam.stop(); cam.updateGate(); render(); refreshFlat(); } else { st.note = "The camera picture isn't ready yet. Try again in a moment."; render(); }
        }, !cam.granted));
        else out.push(U.btn('Back to live camera', 'secondary', () => { st.still = null; st.original = false; st.liveFlat = null; cam.wanted = true; cam.start(); cam.updateGate(); render(); refreshFlat(); }));
      }
      if (base() || live()) out.push(U.btn(st.original ? 'Show flat tones' : 'Show original', 'secondary', () => { st.original = !st.original; render(); draw(); }));
      out.push(hint(st.note)); if (live()) out.push(errTxt(cam.problem));
      out.push(U.help('2 tones is light and dark only. 3 adds a middle tone, which is a good start for any painting; 5 to 7 give finer steps. The tones are spread to fit the picture, so a pale picture still shows its darkest parts.'));
      t.setPanel(out); draw();
    }
    cam.show(false); render(); refreshFlat();
  }

  // ---------- Paint palette ----------
  function toolPalette(t) {
    const st = { measuring: null, calibrating: false, gain: null, lock: false, hint: null };
    // Instructions show as a toast and stay pinned at the top of the panel, so they are seen even when the list is scrolled.
    const setHint = (text) => { st.hint = text; if (text) U.toast(text, 3000); render(); };
    const cam = cameraLayer(t, 'Paint palette measures your real paints by looking at a patch of each through the camera.', () => render());
    const touch = t.addLayer(h('div', { class: 'touch' }));
    cam.wanted = true;
    U.touchSurface(touch, {
      onTap: (p) => {
        if (!cam.granted) return;
        const a = sizeOf(touch), snap = cam.snapshot(a.w, a.h, 1280);
        if (!snap) { st.hint = "The camera picture isn't ready yet. Try again in a moment."; render(); return; }
        const rgb = U.averageAround(snap, p.x / a.w * snap.width, p.y / a.h * snap.height, Math.max(4, rnd(snap.width / 80)));
        if (!rgb) { st.hint = "Couldn't read the camera there."; render(); return; }
        if (st.calibrating) { st.gain = P.whiteGainFrom(rgb); st.calibrating = false; setHint('Calibrated on white paper.'); }
        else if (!st.measuring) setHint('Tap Measure next to a paint first, then tap its patch.');
        else { const c = st.gain ? P.applyWhiteGain(rgb, st.gain) : rgb, name = st.measuring.name; savePaint(st.measuring, c); st.measuring = null; setHint('Saved ' + name + ': ' + P.toHex(c) + '.'); }
      }
    });
    function render() {
      const out = [hint(st.hint), cam.granted ? errTxt(cam.problem) : null];
      if (cam.granted) {
        out.push(U.btn(st.calibrating ? 'Tap white paper…' : (st.gain ? 'Calibrated (redo)' : 'Calibrate on white'), 'secondary', () => { st.calibrating = true; setHint('Tap a patch of plain white paper in the camera view.'); }));
        out.push(U.toggleRow({ title: 'Lock exposure', subtitle: "Keeps the camera's brightness and colour steady between paints.", on: st.lock, onToggle: () => toggleExposure(cam, st, render) }));
        out.push(U.help('Measure each paint in the same light, on the same white paper, spread thickly (not thin).'));
      }
      for (const p of paints()) {
        const meas = isMeasured(p), sel = st.measuring && st.measuring.id === p.id;
        out.push(h('div', { class: 'paintrow' }, h('div', { class: 'sw', style: 'width:40px;height:40px;border-radius:10px;border:' + (sel ? '3px solid var(--primary)' : '1px solid rgba(255,255,255,.4)') + ';background:' + cssRgb(p.rgb) }),
          h('div', { class: 'p' }, h('div', { text: p.name }), h('small', { text: p.code + '  ·  ' + P.toHex(p.rgb) + '  ·  ' + (meas ? 'measured' : 'estimated') })),
          meas ? h('button', { class: 'pbtn', text: 'Reset', 'aria-label': 'Reset ' + p.name + ' to the built-in colour', onclick: () => {
            const keep = p.rgb; resetPaint(p); render();
            U.undoToast(p.name + ' set back to the built-in colour.', () => { savePaint(p, keep); render(); });
          } }) : null,
          cam.granted ? h('button', { class: 'pbtn', text: sel ? 'Cancel' : 'Measure', 'aria-label': (sel ? 'Stop measuring ' : 'Measure ') + p.name, onclick: () => {
            if (sel) { st.measuring = null; setHint(null); return; }
            st.measuring = p; st.calibrating = false; setHint('Tap the ' + p.name + ' patch in the camera view.');
          } }) : null));
      }
      out.push(U.help('Titanium white is not pure white on paper, and earth colours look different thick and thin. That is why measuring your own tubes gives better suggestions than the built-in guesses.'));
      t.setPanel(out);
    }
    t.panel.style.maxHeight = '62%';
    render(); cam.start();
  }

  // ---------- Value scale ----------
  function toolValueScale(t) {
    const st = { count: clamp(prefs('valueScale', { count: 7 }).count, P.VS.minSteps, P.VS.maxSteps), reading: null, gain: null, calibrating: false, lock: false, note: null };
    const cam = cameraLayer(t, 'Value scale reads the grey of a paint swatch through the camera. The strip itself works without it.', () => render());
    const stage = t.addLayer(h('canvas', { class: 'stage' })), touch = t.addLayer(h('div', { class: 'touch' }));
    function draw() { const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh); if (cam.granted && st.reading) ring(ctx, st.reading.fx, st.reading.fy, w, hh, '#4DD0C4'); }
    t.onResize = draw;
    U.touchSurface(touch, {
      onTap: (p) => {
        if (!cam.granted) return;
        const a = sizeOf(touch), snap = cam.snapshot(a.w, a.h, 1280);
        if (!snap) { st.note = "The camera picture isn't ready yet. Try again in a moment."; render(); return; }
        const fx = p.x / a.w, fy = p.y / a.h, rgb = U.averageAround(snap, fx * snap.width, fy * snap.height, Math.max(3, rnd(snap.width / 100)));
        if (!rgb) { st.note = "Couldn't read the camera there. Try another spot."; render(); return; }
        if (st.calibrating) { st.gain = P.whiteGainFrom(rgb); st.calibrating = false; st.note = 'Calibrated on white paper. Now tap the colour you want to read.'; }
        else { const c = st.gain ? P.applyWhiteGain(rgb, st.gain) : rgb; st.reading = { fx, fy, lightness: P.toLab(c).l }; st.note = null; }
        render();
      }
    });
    const stripBox = h('div'), readBox = h('div');
    function updateStrip() {
      const steps = P.valueSteps(st.count), nearest = st.reading ? P.nearestStep(st.reading.lightness, st.count) : null;
      stripBox.replaceChildren(h('div', { class: 'strip' }, steps.map((s) => h('div', { class: s.number === nearest ? 'near' : '', style: 'background:rgb(' + s.grey + ',' + s.grey + ',' + s.grey + ');color:' + (s.lightness > 50 ? '#000' : '#fff'), text: String(s.number) }))), h('div', { class: 'note', style: 'margin-top:6px', text: '1 is white, ' + st.count + ' is black.' }));
      readBox.replaceChildren(st.reading ? h('div', { style: 'font-weight:600', text: 'Closest to step ' + nearest + ' of ' + st.count + ' (lightness ' + rnd(st.reading.lightness) + ' out of 100).' })
        : cam.granted ? msg('Tap a paint swatch in the camera view to read its tone.') : null);
    }
    function render() {
      const out = [stripBox, readBox];
      updateStrip();
      out.push(hint(st.note)); if (cam.granted) out.push(errTxt(cam.problem));
      out.push(U.sliderRow({ label: 'Steps', value: st.count, min: P.VS.minSteps, max: P.VS.maxSteps, step: 1, format: String, onInput: (v) => { st.count = Math.round(v); savePrefs('valueScale', { count: st.count }); updateStrip(); } }));
      if (cam.granted) {
        out.push(row(U.btn(st.calibrating ? 'Tap white paper…' : 'Calibrate on white', 'secondary', () => { st.calibrating = true; st.note = 'Tap a patch of plain white paper in the camera view.'; render(); }),
          st.gain ? U.btn('Clear', 'secondary', () => { st.gain = null; st.note = null; render(); }) : null));
        out.push(U.toggleRow({ title: 'Lock exposure', subtitle: "Keeps the camera's brightness steady while you compare.", on: st.lock, onToggle: () => toggleExposure(cam, st, render) }));
        out.push(U.help("A camera adjusts its brightness to the scene, so a reading is a guide, not a measurement. Lock the exposure and calibrate on white paper in the same light for steadier results."));
      }
      t.setPanel(out); draw();
    }
    render(); cam.start();
  }

  // ---------- 3D model viewer (WebGL) ----------
  const VS = 'attribute vec3 aPos;attribute vec3 aNor;uniform mat3 uRot;uniform float uZoom;uniform vec2 uSlide;uniform vec2 uScale;varying vec3 vN;' +
    'void main(){vec3 p=uRot*aPos*uZoom;p.xy+=uSlide;float depth=3.5-p.z;vN=uRot*aNor;float zn=(depth-0.1)/29.9*2.0-1.0;gl_Position=vec4(p.x*uScale.x,p.y*uScale.y,zn*depth,depth);}';
  const FS = 'precision mediump float;varying vec3 vN;uniform vec3 uLight;uniform vec3 uColor;uniform float uAmbient;uniform float uBands;' +
    'void main(){vec3 n=normalize(vN);if(n.z<0.0)n=-n;float d=max(dot(n,normalize(uLight)),0.0);float lum=uAmbient+(1.0-uAmbient)*d;' +
    'if(uBands>1.5){lum=floor(min(lum,0.9999)*uBands)/(uBands-1.0);}gl_FragColor=vec4(uColor*lum,1.0);}';
  const HALF = 1.15, CAMD = 3.5, TANH = HALF / CAMD;
  function makeRenderer(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true }) || canvas.getContext('experimental-webgl');
    if (!gl) return null;
    const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const loc = (n) => gl.getUniformLocation(prog, n), aPos = gl.getAttribLocation(prog, 'aPos'), aNor = gl.getAttribLocation(prog, 'aNor');
    const U_ = { rot: loc('uRot'), zoom: loc('uZoom'), slide: loc('uSlide'), scale: loc('uScale'), light: loc('uLight'), color: loc('uColor'), amb: loc('uAmbient'), bands: loc('uBands') };
    const pb = gl.createBuffer(), nb = gl.createBuffer(); let count = 0;
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    return {
      setMesh(m) { gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.bufferData(gl.ARRAY_BUFFER, m.positions, gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, m.normals, gl.STATIC_DRAW); count = m.positions.length / 3; },
      draw(p, w, hh) {
        gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(p.background, p.background, p.background, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        if (!count) return;
        const R = F3.mul(F3.aboutX(p.pitch), F3.aboutY(p.yaw)), short = Math.min(w, hh), unitsPerShort = 2 * TANH * CAMD;
        gl.uniformMatrix3fv(U_.rot, false, new Float32Array([R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]));
        gl.uniform1f(U_.zoom, p.zoom); gl.uniform2f(U_.slide, p.slideX * unitsPerShort, -p.slideY * unitsPerShort); gl.uniform2f(U_.scale, short / w / TANH, short / hh / TANH);
        const az = p.lightAzimuth * Math.PI / 180, el = p.lightElevation * Math.PI / 180;
        gl.uniform3f(U_.light, Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)); gl.uniform3f(U_.color, 0.92, 0.9, 0.86);
        gl.uniform1f(U_.amb, p.ambient); gl.uniform1f(U_.bands, p.bands);
        gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.enableVertexAttribArray(aNor); gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, count);
      }
    };
  }
  function toolModel(t) {
    const pf = prefs('model', { tones: 1, ambient: 0.15, background: 0.12 });
    const st = { mesh: F3.sampleByName('Sphere'), title: 'Sphere', error: null, loading: false, dragTarget: 'model', tones: clamp(pf.tones, 1, 7) };
    const prm = { yaw: -30, pitch: 15, zoom: 1, slideX: 0, slideY: 0, lightAzimuth: 40, lightElevation: 40, ambient: clamp(pf.ambient, 0, 0.6), bands: 0, background: pf.background };
    const keep = () => savePrefs('model', { tones: st.tones, ambient: prm.ambient, background: prm.background });
    const canvas = t.addLayer(h('canvas', { class: 'stage', style: 'pointer-events:none' })), touch = t.addLayer(h('div', { class: 'touch' }));
    let gl = null;
    try { gl = makeRenderer(canvas); if (gl) gl.setMesh(st.mesh); } catch (e) { gl = null; }
    function draw() {
      if (!gl) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3), w = canvas.clientWidth, hh = canvas.clientHeight;
      if (canvas.width !== rnd(w * dpr) || canvas.height !== rnd(hh * dpr)) { canvas.width = rnd(w * dpr); canvas.height = rnd(hh * dpr); }
      prm.bands = st.tones <= 1 ? 0 : st.tones;
      // Centre the model in the space above the panel, and keep it small enough to fit there.
      const fr = t.free(), short = Math.max(Math.min(w, hh), 1), fit = Math.min(1, 0.9 * (fr.bottom - fr.top) / short), centre = (fr.top + fr.bottom) / 2;
      gl.draw(Object.assign({}, prm, { zoom: prm.zoom * fit, slideY: prm.slideY - (hh / 2 - centre) / short }), w, hh);
    }
    t.onResize = draw; t.debugParams = prm;
    U.touchSurface(touch, {
      transformEnabled: () => true,
      onTransform: (g) => {
        if (g.touchCount >= 2) { prm.zoom = clamp(prm.zoom * g.zoom, 0.3, 6); const unit = Math.max(Math.min(g.vw, g.vh), 1); prm.slideX += g.panX / unit; prm.slideY += g.panY / unit; }
        else if (st.dragTarget === 'model') { prm.yaw += g.panX * 0.5; prm.pitch = clamp(prm.pitch + g.panY * 0.5, -89, 89); }
        else { prm.lightAzimuth = clamp(prm.lightAzimuth + g.panX * 0.5, -180, 180); prm.lightElevation = clamp(prm.lightElevation - g.panY * 0.5, -30, 90); }
        draw();
      }
    });
    const resetView = () => { prm.yaw = -30; prm.pitch = 15; prm.zoom = 1; prm.slideX = 0; prm.slideY = 0; };
    function select(mesh, name) { st.mesh = mesh; st.title = name; st.error = null; if (gl) gl.setMesh(mesh); render(); draw(); }
    function openModel() {
      U.pickFile('', async (file) => {
        st.loading = true; st.error = null; spin.style.display = ''; 
        try {
          if (file.size > ModelLoader.MAX_BYTES) throw new F3.ModelError('That file is over 80 MB, which is too large for this phone. Try a smaller one.');
          const bytes = new Uint8Array(await file.arrayBuffer()); await new Promise((r) => setTimeout(r, 30));
          const mesh = ModelLoader.parseModel(bytes, file.name); st.loading = false; spin.style.display = 'none'; select(mesh, file.name); resetView(); draw();
        } catch (e) {
          st.loading = false; spin.style.display = 'none'; st.error = e instanceof F3.ModelError ? e.message : "Couldn't open that file."; render();
        }
      });
    }
    const spin = t.addLayer(h('div', { class: 'spinner', style: 'display:none' }));
    function render() {
      t.setTop(pillBtn('Open model', openModel));
      const out = [h('div', { style: 'font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', text: st.title + '  ·  ' + st.mesh.triangleCount + ' triangles' }), errTxt(st.error),
        !gl ? errTxt("This browser can't draw 3D (WebGL is unavailable).") : null,
        heading('Built-in forms'),
        h('div', { class: 'chips', style: 'flex-wrap:wrap' }, F3.SAMPLE_NAMES.map((n) => h('button', { class: 'chip' + (st.title === n ? ' sel' : ''), style: 'flex:1 1 30%', text: n, onclick: () => select(F3.sampleByName(n), n) }))),
        heading('One finger moves'),
        U.chipRow([{ key: 'model', label: 'The model' }, { key: 'light', label: 'The light' }], st.dragTarget, (k) => { st.dragTarget = k; render(); }),
        U.sliderRow({ label: 'Tones', value: st.tones, min: 1, max: 7, step: 1, format: (v) => (v <= 1 ? 'Off' : String(v)), onInput: (v) => { st.tones = Math.round(v); keep(); draw(); } }),
        U.sliderRow({ label: 'Fill light', value: prm.ambient, min: 0, max: 0.6, format: U.pct, onInput: (v) => { prm.ambient = v; keep(); draw(); } }),
        heading('Background'),
        U.chipRow([{ key: 0.12, label: 'Dark' }, { key: 0.5, label: 'Grey' }, { key: 0.95, label: 'Light' }], prm.background, (k) => { prm.background = k; keep(); render(); draw(); }),
        U.btn('Reset view and light', 'secondary', () => { resetView(); prm.lightAzimuth = 40; prm.lightElevation = 40; draw(); }),
        U.help('One finger turns the model (or moves the light). Two fingers pinch to zoom and drag to slide. Tones 2 to 7 show the shading as that many flat steps, which helps you see the big light and dark shapes. Surfaces are shown plain; colours and textures in the file are not shown.')];
      t.setPanel(out);
    }
    render(); draw();
  }

  // ---------- Construction forms ----------
  const FORM_KINDS = [{ key: 'head', label: 'Loomis head' }, { key: 'figure', label: 'Block figure' }, { key: 'box', label: 'Box' }, { key: 'sphere', label: 'Ball' }, { key: 'cylinder', label: 'Cylinder' }, { key: 'cone', label: 'Cone' }];
  const FORM_TEXT = {
    head: "A ball with the sides cut flat. The brow line runs round the ball's middle; the face is then divided into thirds: hairline to brow, brow to the base of the nose, nose to chin. The ears sit between the brow and nose lines.",
    figure: 'The body as blocks: a chest block and a pelvis block that can tilt and twist against each other, with limbs hung from them. About 8 heads tall. Try the lean and twist sliders to see how the blocks relate.',
    box: 'Change the three sliders to see boxes of different proportions from any angle.', sphere: 'A ball is the basis of every rounded form. The rings show its roundness from every side.',
    cylinder: 'Notice how the rings at each end open and close as you turn it.', cone: 'A cone is a circle drawn to a point.'
  };
  const LAYER_COLOURS = ['#E0E0E0', '#FF9100', '#69F0AE', '#40C4FF', '#FF5252'];
  function fitModel(lines) {
    const pts = lines.flatMap((l) => l.points); if (!pts.length) return lines;
    const mn = { x: Infinity, y: Infinity, z: Infinity }, mx = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const p of pts) for (const a of ['x', 'y', 'z']) { mn[a] = Math.min(mn[a], p[a]); mx[a] = Math.max(mx[a], p[a]); }
    const c = { x: (mn.x + mx.x) / 2, y: (mn.y + mx.y) / 2, z: (mn.z + mx.z) / 2 };
    let r = 0; for (const p of pts) r = Math.max(r, Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z)); if (r <= 0) r = 1;
    return lines.map((l) => F3.poly(l.points.map((p) => F3.V((p.x - c.x) / r, (p.y - c.y) / r, (p.z - c.z) / r)), l.closed, l.layer));
  }
  function toolForms(t) {
    const pf = prefs('forms', { kind: 'head', distance: 6 });
    const st = { kind: FORM_KINDS.some((k) => k.key === pf.kind) ? pf.kind : 'head', hidden: new Set(), yaw: -30, pitch: 12, zoom: 1, sx: 0, sy: 0, distance: clamp(pf.distance, 2.5, 16), round: false, lean: 0, twist: 0, bw: 1.4, bh: 1, bd: 1, behind: false };
    const keep = () => savePrefs('forms', { kind: st.kind, distance: st.distance });
    const cam = cameraLayer(t, 'Construction forms can show the camera behind the model, so you can draw along on paper.', () => { draw(); render(); });
    cam.wanted = false; cam.show(false);
    const stage = t.addLayer(h('canvas', { class: 'stage', style: 'background:#15201E' })), touch = t.addLayer(h('div', { class: 'touch' }));
    const build = () => {
      switch (st.kind) {
        case 'head': return { lines: fitModel(F3.loomisHead()), names: F3.Loomis.layerNames };
        case 'figure': return { lines: fitModel(F3.figure(st.round, st.lean, st.twist)), names: F3.Figure.layerNames };
        case 'box': return { lines: fitModel(F3.box(st.bw, st.bh, st.bd)), names: ['Box'] };
        case 'sphere': return { lines: fitModel(F3.sphere(1, 6, 2)), names: ['Ball'] };
        case 'cylinder': return { lines: fitModel(F3.cylinder(0.6, 2)), names: ['Cylinder'] };
        default: return { lines: fitModel(F3.cone(0.8, 2)), names: ['Cone'] };
      }
    };
    let model = build();
    function draw() {
      const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh);
      stage.style.background = st.behind ? 'transparent' : '#15201E'; cam.show(st.behind && cam.granted);
      if (st.behind && !cam.granted) return;
      const fr = t.free(), scale = Math.min(w, fr.bottom - fr.top) * 0.42 * st.zoom, cx = w / 2 + st.sx, cy = (fr.top + fr.bottom) / 2 + st.sy; ctx.lineCap = 'round';
      for (const l of model.lines) {
        if (st.hidden.has(l.layer)) continue;
        const col = LAYER_COLOURS[l.layer % LAYER_COLOURS.length], pr = l.points.map((p) => F3.project(F3.orient(p, st.yaw, st.pitch), st.distance, scale, cx, cy));
        const n = l.closed ? pr.length : pr.length - 1;
        for (let i = 0; i < n; i++) {
          const a = pr[i], b = pr[(i + 1) % pr.length]; if (!a || !b) continue;
          const tt = clamp(((a.depth + b.depth) / 2 - (st.distance - 1)) / 2, 0, 1);
          ctx.globalAlpha = 1 - 0.75 * tt; ctx.strokeStyle = col; ctx.lineWidth = 1.8 * (1 - 0.35 * tt); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    }
    t.onResize = draw; t.debugState = st;
    U.touchSurface(touch, {
      transformEnabled: () => !(st.behind && !cam.granted),
      onTransform: (g) => {
        if (g.touchCount >= 2) { st.zoom = clamp(st.zoom * g.zoom, 0.3, 6); st.sx += g.panX; st.sy += g.panY; }
        else { st.yaw += g.panX * 0.5; st.pitch = clamp(st.pitch + g.panY * 0.5, -89, 89); }
        draw();
      }
    });
    const rebuild = () => { model = build(); draw(); };
    function render() {
      const out = [];
      for (let i = 0; i < FORM_KINDS.length; i += 3) out.push(U.chipRow(FORM_KINDS.slice(i, i + 3), st.kind, (k) => { st.kind = k; st.hidden = new Set(); keep(); model = build(); render(); draw(); }));
      out.push(U.help(FORM_TEXT[st.kind]));
      if (model.names.length > 1) {
        out.push(heading('Show'));
        out.push(h('div', { class: 'chips', style: 'flex-wrap:wrap' }, model.names.map((n, i) => U.toggleChip(n, !st.hidden.has(i), () => { if (st.hidden.has(i)) st.hidden.delete(i); else st.hidden.add(i); render(); draw(); }, 'flex:1 1 30%'))));
      }
      if (st.kind === 'figure') {
        out.push(U.toggleRow({ title: 'Round limbs', subtitle: 'Tubes instead of blocks.', on: st.round, onToggle: () => { st.round = !st.round; rebuild(); render(); } }));
        out.push(U.sliderRow({ label: 'Lean', value: st.lean, min: -25, max: 25, format: (v) => rnd(v) + '°', onInput: (v) => { st.lean = v; rebuild(); } }));
        out.push(U.sliderRow({ label: 'Twist', value: st.twist, min: -60, max: 60, format: (v) => rnd(v) + '°', onInput: (v) => { st.twist = v; rebuild(); } }));
      }
      if (st.kind === 'box') for (const [k, label] of [['bw', 'Width'], ['bh', 'Height'], ['bd', 'Depth']]) out.push(U.sliderRow({ label, value: st[k], min: 0.3, max: 2.5, format: one, onInput: (v) => { st[k] = v; rebuild(); } }));
      out.push(U.sliderRow({ label: 'Distance', value: st.distance, min: 2.5, max: 16, format: (v) => String(rnd(v)), onInput: (v) => { st.distance = v; keep(); draw(); } }));
      out.push(U.help('Close up gives strong perspective, far away gives flatter, more even forms.'));
      out.push(row(U.btn('Front', 'secondary', () => { st.yaw = 0; st.pitch = 0; st.zoom = 1; st.sx = 0; st.sy = 0; draw(); }), U.btn('Side', 'secondary', () => { st.yaw = -90; st.pitch = 0; draw(); }),
        U.btn('¾ view', 'secondary', () => { st.yaw = -30; st.pitch = 12; st.zoom = 1; st.sx = 0; st.sy = 0; draw(); })));
      out.push(behindToggle(cam, st, render, draw));
      if (st.behind && cam.granted) out.push(errTxt(cam.problem));
      out.push(U.help('One finger turns the model. Two fingers pinch to zoom and drag to slide.'));
      t.setPanel(out);
    }
    render(); draw();
  }
  function behindToggle(cam, st, render, draw) {
    return U.toggleRow({ title: 'Camera behind', subtitle: 'See your paper through the screen while you draw along.', on: st.behind, onToggle: () => {
      st.behind = !st.behind; cam.wanted = st.behind; if (st.behind) cam.start(); else cam.stop(); cam.updateGate(); render(); draw();
    } });
  }

  // ---------- Ellipse practice ----------
  function toolEllipse(t) {
    const pf = prefs('ellipses', { mode: 'single', degrees: 35, rotation: 0, axes: true, square: true, distance: 1 });
    const st = { mode: pf.mode === 'cylinder' ? 'cylinder' : 'single', cx: 0.5, cy: 0.5, size: 0.3, degrees: clamp(pf.degrees, P.ELL.minDegrees, P.ELL.maxDegrees), rotation: clamp(pf.rotation, -90, 90), axes: !!pf.axes, square: !!pf.square, horizon: 0.45, distance: clamp(pf.distance, 0.3, 3), behind: false };
    const keep = () => savePrefs('ellipses', { mode: st.mode, degrees: st.degrees, rotation: st.rotation, axes: st.axes, square: st.square, distance: st.distance });
    const cam = cameraLayer(t, 'Ellipse practice can show the camera behind the ellipse.', () => { draw(); render(); });
    cam.wanted = false; cam.show(false);
    const stage = t.addLayer(h('canvas', { class: 'stage' })), touch = t.addLayer(h('div', { class: 'touch' }));
    const seg = (ctx, a, b) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
    function strokeEll(ctx, pts, colour, width) {
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
      ctx.lineWidth = width + 3; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.stroke(); ctx.lineWidth = width; ctx.strokeStyle = colour; ctx.stroke();
    }
    function draw() {
      const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh);
      stage.style.background = st.behind ? 'transparent' : '#1B2220'; cam.show(st.behind && cam.granted);
      if (st.behind && !cam.granted) return;
      // Everything is placed in the space above the panel (fr.top..fr.bottom).
      const fr = t.free(), fh = fr.bottom - fr.top, radius = st.size * Math.min(w, fh);
      if (st.mode === 'single') {
        const c = { x: st.cx * w, y: fr.top + st.cy * fh }, th = st.rotation * Math.PI / 180, co = Math.cos(th), si = Math.sin(th), minorR = radius * P.ratioForDegrees(st.degrees);
        const at = (a, b) => ({ x: c.x + co * a - si * b, y: c.y + si * a + co * b });
        if (st.square) {
          const q = [at(radius, radius), at(-radius, radius), at(-radius, -radius), at(radius, -radius)]; ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.2; ctx.setLineDash([10, 8]);
          for (let i = 0; i < 4; i++) seg(ctx, q[i], q[(i + 1) % 4]); ctx.setLineDash([]);
        }
        if (st.axes) { ctx.strokeStyle = '#4DD0C4'; ctx.lineWidth = 1.5; seg(ctx, at(-radius * 1.15, 0), at(radius * 1.15, 0)); const reach = minorR + radius * 0.25; seg(ctx, at(0, -reach), at(0, reach)); }
        strokeEll(ctx, P.ellipseOutline(c.x, c.y, radius, st.degrees, st.rotation), '#FF4081', 2.5);
      } else {
        const x = st.cx * w, hor = fr.top + st.horizon * fh, top = fr.top + fh * 0.12, bottom = fr.top + fh * 0.88;
        ctx.strokeStyle = '#FFD740'; ctx.lineWidth = 1.5; ctx.setLineDash([14, 8]); seg(ctx, { x: 0, y: hor }, { x: w, y: hor }); ctx.setLineDash([]);
        ctx.fillStyle = '#FFD740'; ctx.font = '13px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('Eye level', 8, hor - 12);
        ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1.5; seg(ctx, { x: x - radius, y: top }, { x: x - radius, y: bottom }); seg(ctx, { x: x + radius, y: top }, { x: x + radius, y: bottom });
        for (let i = 0; i < 6; i++) {
          const y = top + (bottom - top) * i / 5, d = Math.max(P.ELL.minDegrees, P.degreesAtHeight((y - hor) / hh, st.distance));
          strokeEll(ctx, P.ellipseOutline(x, y, radius, d, 0), '#FF4081', 2); ctx.fillStyle = '#fff'; ctx.fillText(rnd(d) + '°', x + radius + 10, y);
        }
      }
    }
    t.onResize = draw; t.debugState = st;
    U.touchSurface(touch, {
      transformEnabled: () => !(st.behind && !cam.granted),
      onTransform: (g) => {
        if (g.vw <= 0 || g.vh <= 0) return;
        const fr = t.free(), fh = Math.max(fr.bottom - fr.top, 1);
        st.cx = clamp(st.cx + g.panX / g.vw, 0.05, 0.95);
        if (st.mode === 'single') st.cy = clamp(st.cy + g.panY / fh, 0.05, 0.95); else st.horizon = clamp(st.horizon + g.panY / fh, 0.02, 0.98);
        st.size = clamp(st.size * g.zoom, 0.05, 0.6); draw();
      }
    });
    function render() {
      const out = [U.chipRow([{ key: 'single', label: 'One ellipse' }, { key: 'cylinder', label: 'Cylinder of rings' }], st.mode, (k) => { st.mode = k; keep(); render(); draw(); })];
      if (st.mode === 'single') {
        const info = h('div', { style: 'font-weight:600' }), upd = () => { info.textContent = 'Degree ' + rnd(st.degrees) + '°: the short axis is ' + rnd(P.ratioForDegrees(st.degrees) * 100) + '% of the long axis.'; };
        upd(); out.push(info);
        const degRow = U.sliderRow({ label: 'Degree', value: st.degrees, min: P.ELL.minDegrees, max: P.ELL.maxDegrees, format: (v) => rnd(v) + '°', onInput: (v) => { st.degrees = v; keep(); upd(); draw(); } });
        out.push(degRow);
        out.push(h('div', { class: 'chips' }, [10, 25, 45, 65, 90].map((d) => h('button', { class: 'chip', text: d + '°', onclick: () => { st.degrees = d; keep(); degRow.setValue(d); upd(); draw(); } }))));
        out.push(U.sliderRow({ label: 'Tilt', value: st.rotation, min: -90, max: 90, format: (v) => rnd(v) + '°', onInput: (v) => { st.rotation = v; keep(); draw(); } }));
        out.push(U.toggleRow({ title: 'Show the two axes', subtitle: "The short axis points along the cylinder's centre line.", on: st.axes, onToggle: () => { st.axes = !st.axes; keep(); render(); draw(); } }));
        out.push(U.toggleRow({ title: 'Show the box around it', subtitle: 'Every ellipse touches its box in the middle of each side.', on: st.square, onToggle: () => { st.square = !st.square; keep(); render(); draw(); } }));
        out.push(U.help('Drag to move, pinch to resize. 90° is a full circle (you look straight at it); a small degree is a thin ellipse (you look along its surface). Try drawing it on paper, then check.'));
      } else {
        out.push(U.sliderRow({ label: 'Distance', value: st.distance, min: 0.3, max: 3, format: one, onInput: (v) => { st.distance = v; keep(); draw(); } }));
        out.push(U.help('The yellow line is your eye level. A ring on it is seen edge-on (a line). The farther a ring is above or below it, the more it opens. Moving farther away (a bigger distance) flattens every ring. Drag to move, pinch to resize; vertical drag moves the eye level.'));
      }
      out.push(U.toggleRow({ title: 'Camera behind', subtitle: 'Draw along with the guide on your own paper.', on: st.behind, onToggle: () => { st.behind = !st.behind; cam.wanted = st.behind; if (st.behind) cam.start(); else cam.stop(); cam.updateGate(); render(); draw(); } }));
      if (st.behind && cam.granted) out.push(errTxt(cam.problem));
      t.setPanel(out);
    }
    render(); draw();
  }

  // ---------- Box and circle in perspective ----------
  // The control panel covers the lower part of the screen, so the shape starts higher up than the core default.
  const liftShape = (s) => Object.assign(s, { y: 0.56 });
  function toolShapes(t) {
    const st = { backdrop: 'plain', guides: Object.assign(T.newGuides(), { mode: 'twoPoint' }), shape: liftShape(Shapes.defaultShape('twoPoint')), target: 'shape', wide: false, transform: T.newTransform(), wideBtn: null };
    const widePos = { x: 0.88, y: 0.28 };
    const cam = cameraLayer(t, 'Box and circle can sit over the live camera view.', () => { draw(); render(); });
    cam.wanted = false; cam.show(false);
    const stage = t.addLayer(h('canvas', { class: 'stage' })), touch = t.addLayer(h('div', { class: 'touch' }));
    const usable = () => st.guides.mode === 'onePoint' || st.guides.mode === 'twoPoint' || st.guides.mode === 'curved';
    const problem = () => { const a = sizeOf(touch); if (a.w > 0 && a.h > 0 && usable()) { const r = Shapes.compute(st.shape, st.guides, a.w, a.h); if (!r.ok) return r.problem; } return null; };
    function setMode(m) {
      st.guides = Object.assign({}, st.guides, { mode: m });
      // The panel covers the bottom of the screen, so curved guides start higher here (unless already moved).
      if (m === 'curved' && st.guides.curveY === T.newGuides().curveY) st.guides = Object.assign({}, st.guides, { curveY: 0.36, horizonY: 0.36 });
      if (m === 'onePoint' || m === 'twoPoint') { const f = liftShape(Shapes.defaultShape(m)); f.kind = st.shape.kind; f.plane = st.shape.plane; f.circlesOnFaces = st.shape.circlesOnFaces; f.showHidden = st.shape.showHidden; st.shape = f; }
      if (m === 'off') st.wide = false;
      updateWideBtn(); render(); draw();
    }
    function updateWideBtn() {
      if (st.wideBtn) { st.wideBtn.remove(); st.wideBtn = null; }
      if (st.target === 'guides' && st.guides.mode !== 'off' && !st.guides.locked) { st.wideBtn = U.movableButton(t.screen, { pos: widePos, icon: 'wide', label: 'Wide view of guides. Drag to move this button.', onTap: () => { st.wide = !st.wide; st.wideBtn.setActive(st.wide); draw(); } }); st.wideBtn.setActive(st.wide); }
    }
    // A straight edge, or (in curved guides) the curve it becomes.
    const seg = (ctx, a, b, pts) => { ctx.beginPath(); if (pts) { ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); } else { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); } ctx.stroke(); };
    function draw() {
      const { ctx, w, h: hh } = U.fitCanvas(stage); ctx.clearRect(0, 0, w, hh);
      stage.style.background = st.backdrop === 'plain' ? '#262B2A' : 'transparent'; cam.show(st.backdrop === 'camera' && cam.granted);
      if (st.backdrop === 'camera' && !cam.granted) return;
      if (st.backdrop === 'image') { if (ref.canvas) drawFit(ctx, ref.canvas, w, hh, st.transform, 0.85); else { ctx.fillStyle = '#fff'; ctx.font = '16px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Choose a reference image (button in the panel) to draw over it.', w / 2, hh * 0.2, w - 48); } }
      U.drawGuides(ctx, w, hh, st.guides, { wide: st.wide, showHandles: st.target === 'guides' && !st.guides.locked, topReserve: safeTop() + U.TOP_RESERVE_BASE });
      if (!usable() || st.wide) return;
      const r = Shapes.compute(st.shape, st.guides, w, hh); if (!r.ok) return;
      const g = r.geometry; ctx.lineCap = 'round';
      if (st.shape.kind === 'box' && st.shape.showHidden) { ctx.strokeStyle = 'rgba(255,145,0,.55)'; ctx.lineWidth = 1.4; ctx.setLineDash([10, 8]); for (const e of g.edges) if (!e.visible) seg(ctx, e.from, e.to, e.pts); ctx.setLineDash([]); }
      for (const e of g.edges) if (e.visible) { ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 5; seg(ctx, e.from, e.to, e.pts); ctx.strokeStyle = '#FF9100'; ctx.lineWidth = 2; seg(ctx, e.from, e.to, e.pts); }
      for (const o of g.ellipses) { ctx.beginPath(); o.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = '#FF4081'; ctx.lineWidth = 2; ctx.stroke(); }
      for (const c of g.centres) for (const [w0, col] of [[4, 'rgba(0,0,0,.5)'], [1.6, '#FF4081']]) { ctx.strokeStyle = col; ctx.lineWidth = w0; seg(ctx, { x: c.x - 7, y: c.y }, { x: c.x + 7, y: c.y }); seg(ctx, { x: c.x, y: c.y - 7 }, { x: c.x, y: c.y + 7 }); }
      if (st.target === 'shape') {
        for (const k of Object.keys(g.handles)) {
          const c = g.handles[k]; ctx.fillStyle = 'rgba(0,0,0,.55)'; U.circlePath(ctx, c.x, c.y, k === 'move' ? 19 : 15); ctx.fill();
          if (k === 'move') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; U.circlePath(ctx, c.x, c.y, 16); ctx.stroke(); ctx.lineWidth = 2; seg(ctx, { x: c.x - 10, y: c.y }, { x: c.x + 10, y: c.y }); seg(ctx, { x: c.x, y: c.y - 10 }, { x: c.x, y: c.y + 10 }); }
          else { ctx.fillStyle = '#FF9100'; U.circlePath(ctx, c.x, c.y, 12); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke(); }
        }
      }
    }
    t.onResize = draw; t.debugState = st; t.onRefLoaded = () => draw();
    const live = () => ({ guides: st.guides, editable: st.target === 'guides' && !st.guides.locked, wide: st.wide, topReserve: safeTop() + U.TOP_RESERVE_BASE });
    U.touchSurface(touch, {
      transformEnabled: () => !(st.backdrop === 'camera' && !cam.granted) && st.backdrop === 'image',
      onTransform: (g) => { st.transform = T.applyGesture(st.transform, g); draw(); },
      beginDrag: (p, size) => {
        if (st.target === 'guides') return U.claimGuide(p, size, live, (hd, dx, dy, sz) => { if (!st.guides.locked) { st.guides = T.dragged(st.guides, hd, dx, dy, sz.w, sz.h); draw(); } });
        if (!usable() || st.wide) return null;
        const swallow = () => {}, r = Shapes.compute(st.shape, st.guides, size.w, size.h); if (!r.ok) return swallow;
        const hd = Shapes.hitTest(r.geometry, p.x, p.y, 44); if (!hd) return swallow;
        const a = r.geometry.handles[hd], gx = a.x - p.x, gy = a.y - p.y;
        return (pt) => { st.shape = Shapes.dragged(st.shape, st.guides, hd, pt.x + gx, pt.y + gy, size.w, size.h); draw(); syncSizes(); };
      }
    });
    function guideSheet() {
      const G = (patch) => { st.guides = Object.assign({}, st.guides, patch); draw(); };
      U.openSheet((sh) => U.guideSheetBody(sh, {
        guides: () => st.guides, wide: () => st.wide,
        onMode: setMode, onLineCount: (n) => G({ lineCount: clamp(n, T.PERSP.minLines, T.PERSP.maxLines) }), onOpacity: (v) => G({ opacity: clamp(v, T.PERSP.minOpacity, 1) }),
        onCyclePalette: () => G({ paletteIndex: (st.guides.paletteIndex + 1) % T.PERSP.paletteCount }), onToggleParallels: () => G({ showParallels: !st.guides.showParallels }),
        onChange: (p) => G(p),
        onToggleWideView: () => { st.wide = !st.wide; if (st.wideBtn) st.wideBtn.setActive(st.wide); draw(); }, onToggleLock: () => { st.guides = Object.assign({}, st.guides, { locked: !st.guides.locked }); st.wide = false; updateWideBtn(); draw(); },
        onReset: () => {
          const before = st.guides, f = T.newGuides(); G({ horizonY: f.horizonY, onePointX: f.onePointX, leftX: f.leftX, rightX: f.rightX, thirdX: f.thirdX, thirdY: f.thirdY, curveX: f.curveX, curveY: f.curveY, turn: f.turn });
          U.undoToast('Guide positions reset.', () => { st.guides = before; draw(); });
        }
      }), null, { light: true });
    }
    function setBackdrop(b) { st.backdrop = b; cam.wanted = b === 'camera'; if (b === 'camera') cam.start(); else cam.stop(); cam.updateGate(); render(); draw(); }
    // Width, depth and height of the box in curved guides, in metres (eye level is Shapes.CB.eyeM above the floor).
    function curvedSizes() {
      const cv = st.shape.cv || Shapes.newCurvedBox(), M = Shapes.CB.eyeM, four = st.guides.curve === 'four';
      const names = four ? ['Left', 'Right', 'Height'] : ['Width', 'Depth', 'Height'];
      const set = (k, m) => { st.shape = Object.assign({}, st.shape, { cv: Object.assign({}, st.shape.cv || Shapes.newCurvedBox(), { ['s' + k]: clamp(m / M, Shapes.CB.minSize, Shapes.CB.maxSize) }) }); draw(); };
      const rows = [1, 2, 3].filter((k) => st.shape.kind === 'box' || Shapes.shapeHandles(st.shape).includes('edge' + k)).map((k) =>
        U.sliderRow({ label: names[k - 1], value: Math.min(cv['s' + k] * M, 12), min: 0.1, max: 12, step: 0.1, format: (v) => v.toFixed(1) + ' m', onInput: (v) => set(k, v) }));
      st.sizeRows = rows; return rows;
    }
    // Keep the sliders in step when the box is resized by dragging its dots.
    function syncSizes() {
      if (!st.sizeRows || st.guides.mode !== 'curved') return;
      const cv = st.shape.cv; if (!cv) return;
      const ks = [1, 2, 3].filter((k) => st.shape.kind === 'box' || Shapes.shapeHandles(st.shape).includes('edge' + k));
      st.sizeRows.forEach((r, i) => { if (r.setValue) r.setValue(Math.min(cv['s' + ks[i]] * Shapes.CB.eyeM, 12)); });
    }
    function setTarget(k) { st.target = k; if (k === 'shape') st.wide = false; updateWideBtn(); render(); draw(); }
    function render() {
      const sh = st.shape, out = [];
      // One switch decides what a drag moves; the controls below follow it.
      out.push(U.chipRow([{ key: 'shape', label: 'Move the shape' }, { key: 'guides', label: 'Move the guides' }], st.target, setTarget));
      if (st.target === 'shape') {
        out.push(U.chipRow([{ key: 'box', label: 'Box' }, { key: 'circle', label: 'Circle' }], sh.kind, (k) => { st.shape = Object.assign({}, sh, { kind: k }); render(); draw(); }));
        if (sh.kind === 'circle') { out.push(heading('Which surface is the circle on?')); out.push(U.chipRow(['floor', 'wallA', 'wallB'].map((p) => ({ key: p, label: Shapes.planeName(p, st.guides.mode, st.guides.curve) })), sh.plane, (k) => { st.shape = Object.assign({}, sh, { plane: k }); render(); draw(); })); }
        if (sh.kind === 'box') {
          out.push(U.toggleRow({ title: 'Circles on the faces', subtitle: 'The true circle inside each face you can see.', on: sh.circlesOnFaces, onToggle: () => { st.shape = Object.assign({}, sh, { circlesOnFaces: !sh.circlesOnFaces }); render(); draw(); } }));
          out.push(U.toggleRow({ title: 'Show hidden edges', subtitle: 'The back edges, as faint dashed lines.', on: sh.showHidden, onToggle: () => { st.shape = Object.assign({}, sh, { showHidden: !sh.showHidden }); render(); draw(); } }));
        }
        if (st.guides.mode === 'curved') out.push(curvedSizes());
        out.push(errTxt(problem() || (!usable() ? 'Shapes need 1 point, 2 point or curved guides. Choose one below.' : null)));
        if (st.guides.mode === 'curved') out.push(U.help('In curved guides the box stands on the floor, and the guides\' eye level is ' + Shapes.CB.eyeM + ' m above it. Drag the ring to slide it across the floor (nearer or farther), and the orange dots, or the sliders, to change its size. Its edges bend just like the guide lines.'));
        else out.push(U.help('Drag the ring to move the shape. Drag the dots to change its length, width and height. Switch to Move the guides to adjust the vanishing points; the shape follows them. You decide how deep it is, so a box is not necessarily a cube.'));
        out.push(U.btn('Reset the shape', 'secondary', () => {
          const before = st.shape, f = liftShape(Shapes.defaultShape(st.guides.mode)); f.kind = st.shape.kind; st.shape = f; render(); draw();
          U.undoToast('Shape reset.', () => { st.shape = before; render(); draw(); });
        }));
      } else {
        out.push(U.note('Drag the tab on the left to move the horizon, and the dots to move the points.'));
        if (!usable()) out.push(U.note('Shapes need 1-point or 2-point guides.', true));
      }
      out.push(heading('Guides'));
      const modeChips = U.chipRow([{ key: 'onePoint', label: '1 point' }, { key: 'twoPoint', label: '2 point' }, { key: 'curved', label: 'Curved' }], st.guides.mode, setMode); modeChips.style.flex = '3'; modeChips.classList.add('tight');
      if (st.guides.mode === 'curved') out.push(U.chipRow([{ key: 'five', label: '5 point (wall)' }, { key: 'four', label: '4 point (corner)' }], st.guides.curve === 'four' ? 'four' : 'five', (k) => { st.guides = Object.assign({}, st.guides, { curve: k }); render(); draw(); }));
      out.push(row(modeChips, U.btn('More…', 'secondary', guideSheet)));
      out.push(heading('Background'));
      out.push(U.chipRow([{ key: 'camera', label: 'Camera' }, { key: 'image', label: 'Image' }, { key: 'plain', label: 'Plain' }], st.backdrop, setBackdrop));
      if (st.backdrop === 'image') out.push(U.btn(ref.canvas ? 'Replace image' : 'Choose image', 'secondary', () => chooseImage(() => { render(); draw(); })));
      if (st.backdrop === 'camera' && cam.granted) out.push(errTxt(cam.problem));
      t.setPanel(out);
    }
    t.panel.style.maxHeight = '42%'; updateWideBtn(); render(); draw();
  }

  home();
  window.PaintRefDebug = { open: (key) => { const tool = TOOLS.find((x) => x.key === key); openTool(tool.short || tool.title, tool.run); return current; }, home, get current() { return current; }, ref };
})();
