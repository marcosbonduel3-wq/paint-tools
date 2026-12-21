/* Shared browser UI helpers for both pages: DOM helper, sheets, toast, camera, touch surface, guide drawing, images, storage. */
(function (root) {
  'use strict';
  const T = root.Trace;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

  // ---------- DOM ----------
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const k in (props || {})) {
      const v = props[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style') { if (typeof v === 'string') e.style.cssText = v; else Object.assign(e.style, v); }
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      e.appendChild(typeof kid === 'string' || typeof kid === 'number' ? document.createTextNode(String(kid)) : kid);
    }
    return e;
  }
  const $ = (sel, scope) => (scope || document).querySelector(sel);

  // ---------- Icons (inline SVG, drawn with the current text colour) ----------
  const ICONS = {
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5.5-5.5L5 19"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/>',
    center: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    reset: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.5h4.5"/>',
    guides: '<path d="M2 9h20M12 9L3 21M12 9l9 12M12 9L8.5 21M12 9l3.5 12"/>',
    measure: '<path d="M4 20L19 5M4 20h11"/><path d="M9.5 20a6 6 0 0 0-1.8-4.3"/>',
    tools: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    trace: '<path d="M4 20l4.2-1L19 8.2 15.8 5 5 15.8z"/><path d="M14 6.8l3.2 3.2"/>',
    record: '<circle cx="12" cy="12" r="7" fill="currentColor" stroke="none"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none"/>',
    more: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    wide: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    camera: '<path d="M3 8a2 2 0 0 1 2-2h2.5L9 4h6l1.5 2H19a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3.5"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    share: '<path d="M12 3v12M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    drop: '<path d="M12 3s6 7 6 11.5a6 6 0 0 1-12 0C6 10 12 3 12 3z"/>',
    values: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 3l18 18M12 12V3h9"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.9 0-1-.9-1.4-.9-2.4 0-1.2 1-2 2.3-2H18a3 3 0 0 0 3-3C21 6.7 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor"/>',
    cube: '<path d="M12 2.5l8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z"/><path d="M12 12l8.5-4.7M12 12v9.5M12 12L3.5 7.3"/>',
    head: '<circle cx="12" cy="10" r="7"/><path d="M5 10h14M12 3v14M9 16.5l3 4.5 3-4.5"/>',
    box: '<path d="M3 8l9-4 9 4-9 4z"/><path d="M3 8v8l9 4 9-4V8M12 12v8"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="4.5"/><path d="M12 5v14M2 12h20" opacity=".5"/>',
    scale: '<rect x="3" y="8" width="18" height="8" rx="1"/><path d="M7.5 8v8M12 8v8M16.5 8v8"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>'
  };
  function icon(name, size) {
    const s = document.createElement('span'); s.className = 'ico'; s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" width="' + (size || 22) + '" height="' + (size || 22) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>';
    return s;
  }

  // ---------- Toast (optionally with one action, such as Undo) ----------
  let toastTimer = null, toastEl = null;
  function toast(msg, ms, action, o) {
    if (toastEl) toastEl.remove();
    const el = h('div', { class: 'toast' + (action ? ' withact' : '') + (o && o.low ? ' low' : ''), role: 'status', onclick: () => el.remove() }, h('span', { text: msg }),
      action ? h('button', { class: 'toast-act', text: action.label, onclick: (e) => { e.stopPropagation(); el.remove(); action.fn(); } }) : null);
    toastEl = el; document.body.appendChild(el);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.remove(); if (toastEl === el) toastEl = null; }, ms || (action ? 6000 : 3500));
  }
  const undoToast = (msg, restore) => toast(msg, 6000, { label: 'Undo', fn: restore });

  // ---------- Back gesture ----------
  // Screens and sheets that the Android back gesture (or browser Back) should close register here.
  // One spare history entry is kept while any of them is open; Back closes the newest one instead of leaving the app.
  const navLayers = []; let navArmed = false, navIgnore = 0;
  function navArm() { if (!navArmed) { try { history.pushState({ ptNav: Date.now() }, ''); navArmed = true; } catch (e) { /* ignore */ } } }
  function navPush(onBack) {
    const entry = { onBack }; navLayers.push(entry); navArm();
    return function done() {
      const i = navLayers.indexOf(entry); if (i < 0) return;
      navLayers.splice(i, 1);
      if (!navLayers.length && navArmed) { navArmed = false; navIgnore++; history.back(); }
    };
  }
  window.addEventListener('popstate', () => {
    navArmed = false;
    if (navIgnore) { navIgnore--; if (navLayers.length) navArm(); return; }
    const e = navLayers.pop(); if (e) e.onBack();
    if (navLayers.length) navArm();
  });

  // A bottom sheet. build(api) returns the nodes to show; api.refresh() rebuilds, api.close() closes.
  // o.light: no dimming and a shorter sheet, so the screen above stays visible while you adjust things.
  function openSheet(build, onClose, o) {
    o = o || {};
    const backdrop = h('div', { class: 'backdrop' + (o.light ? ' clear' : '') });
    const sheet = h('div', { class: 'sheet' + (o.light ? ' short' : ''), role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
    let open = true, navDone = null;
    const api = {
      close() { if (!open) return; open = false; backdrop.remove(); sheet.remove(); document.removeEventListener('keydown', onKey); if (navDone) navDone(); if (onClose) onClose(); },
      refresh() {
        if (!open) return;
        const top = sheet.scrollTop;
        sheet.replaceChildren(...[].concat(build(api)).flat(Infinity).filter(Boolean));
        sheet.scrollTop = top;
      }
    };
    const onKey = (e) => { if (e.key === 'Escape') api.close(); };
    backdrop.addEventListener('click', api.close);
    document.addEventListener('keydown', onKey);
    document.body.append(backdrop, sheet);
    api.refresh();
    navDone = navPush(() => api.close());
    try { sheet.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return api;
  }
  const sheetHead = (title, api) => h('div', { class: 'row-head' }, h('h2', { text: title }), h('button', { class: 'textbtn', text: 'Done', onclick: api.close }));

  // ---------- Help text: hidden until the ⓘ button in the top bar is switched on ----------
  const HELP_KEY = 'pt.showHelp';
  function applyHelp() { document.documentElement.classList.toggle('show-help', !!Store.get(HELP_KEY, false)); }
  const help = (text) => h('div', { class: 'note help', text });
  function helpButton() {
    const on = () => !!Store.get(HELP_KEY, false);
    const b = h('button', { class: 'iconbtn helpbtn', 'aria-label': 'Show explanations', 'aria-pressed': String(on()) }, icon('info'));
    b.classList.toggle('on', on());
    b.addEventListener('click', () => {
      const v = !on(); Store.set(HELP_KEY, v); applyHelp(); b.classList.toggle('on', v); b.setAttribute('aria-pressed', String(v));
      toast(v ? 'Explanations shown in the panels.' : 'Explanations hidden. Tap ⓘ to show them again.', 2500);
    });
    return b;
  }

  // ---------- Collapsible bottom panel ----------
  // Adds a grab bar to a .panel: tap it or swipe down to tuck the panel away, tap or swipe up to bring it back.
  function panelHandle(panel, onChange) {
    const label = h('span', { class: 'phl', text: 'Show controls' });
    const bar = h('button', { class: 'phandle', 'aria-label': 'Hide controls', 'aria-expanded': 'true' }, h('span', { class: 'pill' }), label);
    const set = (c) => { panel.classList.toggle('collapsed', c); bar.setAttribute('aria-label', c ? 'Show controls' : 'Hide controls'); bar.setAttribute('aria-expanded', String(!c)); if (onChange) onChange(c); };
    let y0 = null;
    bar.addEventListener('pointerdown', (e) => { y0 = e.clientY; });
    bar.addEventListener('pointerup', (e) => {
      if (y0 === null) return; const dy = e.clientY - y0; y0 = null;
      if (dy > 24) set(true); else if (dy < -24) set(false); else set(!panel.classList.contains('collapsed'));
    });
    bar.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set(!panel.classList.contains('collapsed')); } });
    bar.set = set; return bar;
  }

  // ---------- Controls ----------
  function sliderRow(o) {
    const val = h('span', { class: 'val', text: o.format ? o.format(o.value) : String(o.value) });
    const input = h('input', { type: 'range', min: o.min, max: o.max, step: o.step === undefined ? 'any' : o.step, 'aria-label': o.label });
    input.value = o.value;
    input.addEventListener('input', () => { const v = parseFloat(input.value); val.textContent = o.format ? o.format(v) : String(v); o.onInput(v); });
    const row = h('div', { class: 'slider-row' }, h('span', { class: 'lbl', text: o.label }), input, val);
    row.setValue = (v) => { input.value = v; val.textContent = o.format ? o.format(v) : String(v); };
    return row;
  }
  function toggleRow(o) {
    return h('div', { class: 'toggle-row', role: 'switch', 'aria-checked': String(!!o.on), tabindex: 0, onclick: o.onToggle,
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onToggle(); } } },
      h('div', { class: 't' }, h('b', { text: o.title }), o.subtitle ? h('span', { text: o.subtitle }) : null),
      h('div', { class: 'switch' + (o.on ? ' on' : '') }));
  }
  function chipRow(items, selected, onPick) {
    return h('div', { class: 'chips', role: 'radiogroup' }, items.map((it) => h('button', { class: 'chip' + (it.key === selected ? ' sel' : ''), role: 'radio', 'aria-checked': String(it.key === selected), disabled: it.disabled, text: it.label, onclick: () => onPick(it.key) })));
  }
  // On/off chips (several can be on at once). They look different from pick-one chips: outlined, with a tick.
  function toggleChip(label, on, onclick, style) {
    return h('button', { class: 'chip tog' + (on ? ' on' : ''), role: 'checkbox', 'aria-checked': String(!!on), style, onclick }, on ? icon('check', 16) : null, h('span', { text: label }));
  }
  const note = (text, err) => h('div', { class: 'note' + (err ? ' err' : ''), text });
  const btn = (text, kind, onclick, disabled) => h('button', { class: 'btn ' + (kind || 'secondary'), text, onclick, disabled });
  const pct = (f) => Math.round(f * 100) + '%';

  // ---------- Camera ----------
  class Camera {
    constructor(video) { this.video = video; this.stream = null; this.status = 'idle'; this.problem = null; this.exposureLocked = false; this.onChange = () => {}; }
    get granted() { return this.status === 'granted'; }
    async permissionState() {
      try { const r = await navigator.permissions.query({ name: 'camera' }); return r.state; } catch (e) { return 'unknown'; }
    }
    async start() {
      if (this.stream) return true;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        this.status = 'error'; this.problem = 'This browser cannot open the camera. Open the page in Safari (iPhone) or Chrome (Android), over https.'; this.onChange(); return false;
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        this.video.srcObject = this.stream;
        await this.video.play().catch(() => {});
        this.status = 'granted'; this.problem = null;
        this.stream.getVideoTracks().forEach((t) => t.addEventListener('ended', () => { this.stream = null; this.status = 'error'; this.problem = 'The camera stopped. Reopen the page.'; this.onChange(); }));
        if (this.exposureLocked) this.setLockExposure(true);
        this.onChange(); return true;
      } catch (e) {
        this.stream = null;
        if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) { this.status = 'denied'; this.problem = null; }
        else { this.status = 'error'; this.problem = (e && e.name === 'NotFoundError') ? 'No camera was found on this device.' : 'The camera could not be started. Close other apps that use it and try again.'; }
        this.onChange(); return false;
      }
    }
    stop() { if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; } this.video.srcObject = null; if (this.status === 'granted') this.status = 'idle'; }
    // Best effort: many browsers (including iPhone Safari) cannot lock exposure. Returns false if unsupported.
    async setLockExposure(lock) {
      this.exposureLocked = lock;
      const track = this.stream && this.stream.getVideoTracks()[0];
      if (!track || !track.getCapabilities) return false;
      const caps = track.getCapabilities(), adv = {}; let any = false;
      if (caps.exposureMode && caps.exposureMode.includes(lock ? 'manual' : 'continuous')) { adv.exposureMode = lock ? 'manual' : 'continuous'; any = true; }
      if (caps.whiteBalanceMode && caps.whiteBalanceMode.includes(lock ? 'manual' : 'continuous')) { adv.whiteBalanceMode = lock ? 'manual' : 'continuous'; any = true; }
      if (!any) return false;
      try { await track.applyConstraints({ advanced: [adv] }); return true; } catch (e) { return false; }
    }
    // The part of the picture the screen shows (object-fit: cover), as a canvas no larger than maxSide.
    snapshot(areaW, areaH, maxSide) {
      const v = this.video; if (!v.videoWidth || !v.videoHeight || areaW <= 0 || areaH <= 0) return null;
      const target = areaW / areaH, vw = v.videoWidth, vh = v.videoHeight;
      let sw = vw, sh = vh, sx = 0, sy = 0;
      if (vw / vh > target) { sw = vh * target; sx = (vw - sw) / 2; } else { sh = vw / target; sy = (vh - sh) / 2; }
      const k = Math.min(1, (maxSide || 1280) / Math.max(sw, sh));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
      c.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c;
    }
  }
  // Explains camera permission and offers a button (a tap helps iOS show its prompt).
  function permissionPane(camera, why, retry) {
    const denied = camera.status === 'denied';
    return h('div', { class: 'permission' },
      h('div', { class: 'bigicon' }, icon('camera', 48)),
      h('h1', { text: 'This tool needs your camera' }),
      h('p', { text: why + ' The camera view stays on your phone. Nothing is recorded or uploaded.' }),
      camera.problem ? h('p', { style: 'color:var(--error)', text: camera.problem }) : null,
      denied ? h('p', { style: 'color:var(--text)', text: 'Camera access was blocked. In Chrome on Android: tap the icon left of the address (or ⋮ ▸ Settings ▸ Site settings ▸ Camera), allow the camera for this site, then reload. On iPhone: Settings ▸ Safari ▸ Camera.' }) : null,
      h('button', { class: 'btn primary', text: denied ? 'Try again' : 'Allow camera', onclick: retry }));
  }

  // ---------- Touch surface (pointer events) ----------
  // o.beginDrag(point, size) -> mover(point, delta) | null claims a touch first; unclaimed touches move/zoom/turn the picture.
  function touchSurface(el, o) {
    const ptrs = new Map(); let claimedId = null, mover = null, tap = null;
    const local = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const size = () => { const r = el.getBoundingClientRect(); return { w: r.width, h: r.height }; };
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      const p = local(e); e.preventDefault();
      if (claimedId === null && o.beginDrag) {
        const m = o.beginDrag(p, size());
        if (m) { claimedId = e.pointerId; mover = m; ptrs.set(e.pointerId, { x: p.x, y: p.y, claimed: true }); tap = null; return; }
      }
      ptrs.set(e.pointerId, { x: p.x, y: p.y, px: p.x, py: p.y, claimed: false });
      const free = [...ptrs.values()].filter((q) => !q.claimed);
      tap = (ptrs.size === 1 && free.length === 1) ? { id: e.pointerId, x: p.x, y: p.y, t: e.timeStamp, valid: true } : null;
    });
    el.addEventListener('pointermove', (e) => {
      const q = ptrs.get(e.pointerId); if (!q) return;
      e.preventDefault();
      const p = local(e);
      if (q.claimed) { const dx = p.x - q.x, dy = p.y - q.y; q.x = p.x; q.y = p.y; if ((dx || dy) && mover) mover(p, { x: dx, y: dy }); return; }
      q.x = p.x; q.y = p.y;
      if (tap && tap.valid && tap.id === e.pointerId && Math.hypot(p.x - tap.x, p.y - tap.y) > 12) tap.valid = false;
      const free = [...ptrs.values()].filter((v) => !v.claimed);
      const cur = free.map((v) => ({ x: v.x, y: v.y })), before = free.map((v) => ({ x: v.px, y: v.py }));
      for (const v of free) { v.px = v.x; v.py = v.y; }
      if (!o.transformEnabled || !o.transformEnabled() || !o.onTransform || !cur.length) return;
      const n = cur.length, avg = (a, k) => a.reduce((s, v) => s + v[k], 0) / n;
      const c1 = { x: avg(cur, 'x'), y: avg(cur, 'y') }, c0 = { x: avg(before, 'x'), y: avg(before, 'y') };
      const pan = { x: c1.x - c0.x, y: c1.y - c0.y };
      let zoom = 1, rot = 0;
      if (n >= 2) {
        const d1 = cur.reduce((s, v) => s + Math.hypot(v.x - c1.x, v.y - c1.y), 0) / n, d0 = before.reduce((s, v) => s + Math.hypot(v.x - c0.x, v.y - c0.y), 0) / n;
        if (d0 > 1 && d1 > 0) zoom = d1 / d0;
        const a1 = Math.atan2(cur[1].y - cur[0].y, cur[1].x - cur[0].x), a0 = Math.atan2(before[1].y - before[0].y, before[1].x - before[0].x);
        let diff = a1 - a0; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
        rot = diff * 180 / Math.PI;
      }
      if (pan.x === 0 && pan.y === 0 && zoom === 1 && rot === 0) return;
      const s = size();
      o.onTransform({ cx: c0.x, cy: c0.y, panX: pan.x, panY: pan.y, zoom, rotDeg: rot, vw: s.w, vh: s.h, touchCount: n });
    });
    const up = (e, cancelled) => {
      const q = ptrs.get(e.pointerId); if (!q) return;
      if (e.pointerId === claimedId) { claimedId = null; mover = null; if (o.endDrag) o.endDrag(); }
      if (tap && tap.valid && tap.id === e.pointerId && !cancelled) {
        const p = local(e);
        if (e.timeStamp - tap.t < 600 && Math.hypot(p.x - tap.x, p.y - tap.y) <= 12 && o.onTap) o.onTap(p);
      }
      if (tap && tap.id === e.pointerId) tap = null;
      ptrs.delete(e.pointerId);
    };
    el.addEventListener('pointerup', (e) => up(e, false));
    el.addEventListener('pointercancel', (e) => up(e, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- Canvas helpers ----------
  function fitCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3), w = canvas.clientWidth, hgt = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); }
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h: hgt };
  }
  const circlePath = (ctx, x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };

  // ---------- Perspective guides drawing ----------
  const HANDLE_R = 14, MARKER_INSET = HANDLE_R * 1.6, TOP_RESERVE_BASE = 80;
  const PALETTES = [
    { name: 'Classic', horizon: '#FFD740', vp1: '#FF5252', vp2: '#40C4FF', vp3: '#69F0AE' },
    { name: 'Teal', horizon: '#FFFFFF', vp1: '#4DD0C4', vp2: '#4DD0C4', vp3: '#4DD0C4' },
    { name: 'Light', horizon: '#FFFFFF', vp1: '#FFFFFF', vp2: '#FFFFFF', vp3: '#FFFFFF' },
    { name: 'Dark', horizon: '#111111', vp1: '#111111', vp2: '#111111', vp3: '#111111' }
  ];
  const palette = (g) => PALETTES[clamp(g.paletteIndex, 0, PALETTES.length - 1)];
  function withAlpha(hex, a) { const n = parseInt(hex.slice(1), 16); return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function line(ctx, x0, y0, x1, y1) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }

  function drawGuides(ctx, w, hh, g, o) {
    if (g.mode === 'off') return;
    const pal = palette(g), vs = o.wide ? T.PERSP.wideViewScale : 1, lw = 1.2 / vs, alpha = g.opacity;
    ctx.save();
    ctx.translate(w / 2, hh / 2); ctx.scale(vs, vs); ctx.translate(-w / 2, -hh / 2);
    if (o.wide) { ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2 / vs; ctx.strokeRect(0, 0, w, hh); }
    if (g.mode === 'curved') {
      drawCurved(ctx, w, hh, g, pal, lw, alpha, vs);
      if (o.showHandles) drawHandles(ctx, w, hh, g, o, pal, vs);
      ctx.restore(); return;
    }
    if (g.showParallels && g.mode !== 'threePoint') {
      const n = Math.max(Math.floor(g.lineCount / 2), 3); ctx.strokeStyle = withAlpha(pal.horizon, alpha * 0.5); ctx.lineWidth = lw;
      for (let i = 1; i <= n; i++) { const x = w * i / (n + 1); line(ctx, x, -3 * hh, x, 4 * hh); }
      if (g.mode === 'onePoint') for (let i = 1; i <= n; i++) { const y = hh * i / (n + 1); line(ctx, -3 * w, y, 4 * w, y); }
    }
    for (const hd of T.activeHandles(g)) {
      if (hd === 'horizon') continue;
      const vp = T.handlePos(g, hd, w, hh), base = hd === 'vp1' ? pal.vp1 : hd === 'vp2' ? pal.vp2 : pal.vp3;
      const reach = Math.hypot(vp.x - w / 2, vp.y - hh / 2) + Math.hypot(w, hh) / vs;
      ctx.strokeStyle = withAlpha(base, alpha); ctx.lineWidth = lw; ctx.beginPath();
      for (const a of T.rayAngles(vp.x, vp.y, w, hh, g.lineCount)) { ctx.moveTo(vp.x, vp.y); ctx.lineTo(vp.x + Math.cos(a) * reach, vp.y + Math.sin(a) * reach); }
      ctx.stroke();
    }
    ctx.strokeStyle = withAlpha(pal.horizon, Math.min(1, alpha + 0.15)); ctx.lineWidth = lw * 1.6; ctx.setLineDash([14 / vs, 8 / vs]);
    line(ctx, -4 * w, g.horizonY * hh, 5 * w, g.horizonY * hh); ctx.setLineDash([]);
    if (o.showHandles) drawHandles(ctx, w, hh, g, o, pal, vs);
    ctx.restore();
  }
  // Curved (fisheye) guides: three families of curves, the curved horizon, the circle of vision and the vanishing points.
  function drawCurved(ctx, w, hh, g, pal, lw, alpha, vs) {
    const c = T.curveSetup(g, w, hh);
    const stroke = (lines) => { ctx.beginPath(); for (const pl of lines) { ctx.moveTo(pl[0].x, pl[0].y); for (let i = 1; i < pl.length; i++) ctx.lineTo(pl[i].x, pl[i].y); } ctx.stroke(); };
    // The circle of vision: everything up to 90° from the centre. The side and top/bottom points sit on it.
    ctx.strokeStyle = 'rgba(255,255,255,' + (alpha * 0.35) + ')'; ctx.lineWidth = lw; ctx.setLineDash([4 / vs, 6 / vs]);
    circlePath(ctx, c.cx, c.cy, c.f * Math.PI / 2); ctx.stroke(); ctx.setLineDash([]);
    const n = g.lineCount;
    ctx.lineWidth = lw;
    ctx.strokeStyle = withAlpha(pal.vp3, alpha); stroke(T.curveFamily(c, c.dirs.c, n));
    ctx.strokeStyle = withAlpha(pal.vp2, alpha); stroke(T.curveFamily(c, c.dirs.b, n));
    ctx.strokeStyle = withAlpha(pal.vp1, alpha); stroke(T.curveFamily(c, c.dirs.a, n));
    ctx.strokeStyle = withAlpha(pal.horizon, Math.min(1, alpha + 0.15)); ctx.lineWidth = lw * 1.6; ctx.setLineDash([14 / vs, 8 / vs]);
    stroke(T.curveHorizon(c)); ctx.setLineDash([]);
    const col = { a: pal.vp1, b: pal.vp2, c: pal.vp3 };
    for (const v of T.curveVanishingPoints(c)) {
      circlePath(ctx, v.x, v.y, 6 / vs); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fill();
      circlePath(ctx, v.x, v.y, 4 / vs); ctx.fillStyle = col[v.family]; ctx.fill();
    }
  }
  function drawHandles(ctx, w, hh, g, o, pal, vs) {
    const r = HANDLE_R / vs, ring = 2.5 / vs, outline = 'rgba(0,0,0,.55)', tw = 44 / vs, th = 22 / vs, tx = 4 / vs;
    // In curved mode the horizon bends, so the tab sits where the curve meets the left edge.
    const curvedY = g.mode === 'curved' ? T.curveHorizonY(g, w, hh, tx + tw / 2) : null;
    const hy = curvedY !== null ? curvedY : g.horizonY * hh;
    const rr = (x, y, ww, hhh, rad, fill) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, ww, hhh, rad) : ctx.rect(x, y, ww, hhh); ctx.fillStyle = fill; ctx.fill(); };
    rr(tx - 1, hy - th / 2 - 1, tw + 2, th + 2, th / 2, outline); rr(tx, hy - th / 2, tw, th, th / 2, pal.horizon);
    for (const hd of T.activeHandles(g)) {
      if (hd === 'horizon') continue;
      const col = g.mode === 'curved' ? (hd === 'vp1' ? '#FFFFFF' : pal.vp1) : hd === 'vp1' ? pal.vp1 : hd === 'vp2' ? pal.vp2 : pal.vp3, vp = T.handlePos(g, hd, w, hh);
      if (T.showsAsMarker(g, hd, w, hh, o.topReserve || 0) && !o.wide) {
        const e = T.markerPos(g, hd, w, hh, r * 1.6, o.topReserve || 0);
        circlePath(ctx, e.x, e.y, r + ring); ctx.fillStyle = outline; ctx.fill();
        circlePath(ctx, e.x, e.y, r); ctx.strokeStyle = col; ctx.lineWidth = ring; ctx.stroke();
        circlePath(ctx, e.x, e.y, r * 0.35); ctx.fillStyle = col; ctx.fill();
      } else {
        circlePath(ctx, vp.x, vp.y, r + ring); ctx.fillStyle = outline; ctx.fill();
        circlePath(ctx, vp.x, vp.y, r); ctx.fillStyle = col; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = ring; ctx.stroke();
      }
    }
  }
  // Does a touch at `p` grab a guide handle? Returns a mover or null. live() gives {guides, editable, wide, topReserve}.
  function claimGuide(p, size, live, onDrag) {
    const L = live(), g = L.guides;
    if (!L.editable || g.mode === 'off') return null;
    const w = size.w, hh = size.h; if (w <= 0 || hh <= 0) return null;
    const scale = L.wide ? T.PERSP.wideViewScale : 1;
    const px = w / 2 + (p.x - w / 2) / scale, py = hh / 2 + (p.y - hh / 2) / scale;
    const inset = L.wide ? null : MARKER_INSET, reserve = L.topReserve || 0;
    const handle = T.hitTest(g, { px, py, w, h: hh, handleRadius: 40 / scale, horizonBand: 28 / scale, markerInset: inset, markerTopReserve: reserve });
    if (!handle) return null;
    return (_pt, d) => {
      let gain = 1; if (inset !== null) gain = T.dragGain(live().guides, handle, w, hh, inset, reserve);
      onDrag(handle, d.x / scale * gain, d.y / scale * gain, size);
    };
  }
  function edgeTargetLabel(handle, mode) {
    if (mode === 'curved') return handle === 'vp1' ? 'Centre' : handle === 'vp2' ? 'Left point' : 'Horizon';
    return handle === 'vp1' ? (mode === 'onePoint' ? 'Point' : 'Left point') : handle === 'vp2' ? 'Right point' : handle === 'vp3' ? 'Vertical point' : 'Horizon';
  }

  // The body of the "Perspective guides" sheet. a = { guides, wide, onMode, onLineCount, onOpacity, onCyclePalette, onToggleParallels, onToggleWideView, onToggleLock, onReset, onEdgeTarget? }
  const MODE_TEXT = {
    off: 'Choose a type to draw guide lines over the camera. No reference image is needed.',
    onePoint: 'All lines meet at one point on the horizon. Good for looking straight down a road, corridor or railway.',
    twoPoint: 'Two points on the horizon. Good for a building or street seen from a corner.',
    threePoint: 'Adds a third point above or below, for tall buildings seen from close up (looking up or down).',
    curved: 'Wide-angle, fisheye-style perspective: straight edges bow into curves so a whole room or street fits on the page, as in curvilinear urban sketching. Lines run to points around a circle of vision.'
  };
  function guideSheetBody(sheet, a) {
    const g = a.guides(), pal = palette(g), out = [sheetHead('Perspective guides', sheet)];
    const modes = chipRow(T.PERSP.modes.map((m) => ({ key: m, label: T.PERSP.labels[m] })), g.mode, (m) => { a.onMode(m); sheet.refresh(); });
    modes.classList.add('tight'); out.push(modes);
    out.push(g.mode === 'off' ? note(MODE_TEXT[g.mode]) : help(MODE_TEXT[g.mode]));
    if (g.mode === 'off') return out;
    const curved = g.mode === 'curved';
    if (curved) {
      out.push(chipRow([{ key: 'five', label: '5 point (wall)' }, { key: 'four', label: '4 point (corner)' }], g.curve === 'four' ? 'four' : 'five', (k) => { if (a.onChange) a.onChange({ curve: k }); sheet.refresh(); }));
      out.push(note(g.curve === 'four' ? 'Drag the white dot to move the view, the tab to tilt it up or down, and the coloured dot to turn the corner.' : 'Drag the white dot to move the view, and the tab to tilt it up or down.'));
      out.push(sliderRow({ label: 'Lens', value: g.fov || 180, min: T.CURVE.minFov, max: T.CURVE.maxFov, step: 5, format: (v) => Math.round(v) + '°', onInput: (v) => { if (a.onChange) a.onChange({ fov: v }); } }));
      out.push(help('Lens is how much of the scene fits across the screen. Around 180° puts the side points at the edges of the page; more bends the lines further. Tilting moves the horizon off the centre so it curves too: below the centre when you look up, above it when you look down.'));
    } else {
      out.push(note('Drag the tab on the left to move the horizon, and the dots to move the points.'));
    }
    out.push(help('A hollow dot at the screen edge is a point that lies off-screen: use Wide view to reach it.'));
    out.push(sliderRow({ label: 'Lines', value: g.lineCount, min: T.PERSP.minLines, max: T.PERSP.maxLines, step: 1, format: String, onInput: (v) => a.onLineCount(Math.round(v)) }));
    out.push(sliderRow({ label: 'Opacity', value: g.opacity, min: T.PERSP.minOpacity, max: 1, format: pct, onInput: a.onOpacity }));
    out.push(h('div', { style: 'display:flex;align-items:center;gap:8px;min-height:44px' },
      h('span', { style: 'width:70px;font-weight:500', text: 'Colours' }),
      [pal.horizon, pal.vp1, pal.vp2, pal.vp3].map((c) => h('span', { class: 'swatch', style: 'background:' + c })),
      h('span', { style: 'flex:1' }),
      h('button', { class: 'chip', style: 'flex:none;color:var(--primary)', text: 'Style: ' + pal.name, onclick: () => { a.onCyclePalette(); sheet.refresh(); } })));
    if (!curved) out.push(toggleRow({ title: 'Parallel helper lines', subtitle: 'Adds straight lines for verticals (and horizontals in 1-point)', on: g.showParallels, onToggle: () => { a.onToggleParallels(); sheet.refresh(); } }));
    out.push(toggleRow({ title: 'Wide view', subtitle: 'Zooms the guides out so far-away points can be dragged into reach', on: a.wide(), onToggle: () => { a.onToggleWideView(); sheet.refresh(); } }));
    out.push(toggleRow({ title: 'Lock guides', subtitle: 'Hides the dots so nothing moves while you draw. The guides keep their place on the screen, so you can point the camera at your paper and keep using them.', on: g.locked, onToggle: () => { a.onToggleLock(); sheet.refresh(); } }));
    if (a.onEdgeTarget && !curved) {
      out.push(h('h3', { text: 'Set a point from a real edge' }));
      out.push(note('Pick a point, then drag a finger along a matching edge in the scene.'));
      out.push(help('Use a roofline, a kerb or a building corner. The point moves to where that edge meets the horizon, so you never need to hunt for it off-screen. The vertical point needs two edges.'));
      out.push(h('div', { class: 'chips' }, T.activeHandles(g).filter((x) => x !== 'horizon').map((x) => h('button', { class: 'chip', style: 'color:var(--primary);min-height:48px', text: edgeTargetLabel(x, g.mode), onclick: () => a.onEdgeTarget(x) }))));
    }
    out.push(btn('Reset guide positions', 'secondary', () => { a.onReset(); sheet.refresh(); }));
    return out;
  }

  // A draggable round button. pos = {x,y} as fractions of the container; calls onMove / onTap.
  function movableButton(container, o) {
    const b = h('div', { class: 'wide-btn', role: 'button', tabindex: 0, 'aria-label': o.label }, icon(o.icon || 'wide'));
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onTap(); } });
    let start = null, moved = false;
    const place = () => { b.style.left = (o.pos.x * container.clientWidth) + 'px'; b.style.top = (o.pos.y * container.clientHeight) + 'px'; };
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); start = { x: e.clientX, y: e.clientY }; moved = false; e.preventDefault(); e.stopPropagation(); });
    b.addEventListener('pointermove', (e) => {
      if (!start) return; const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 6) return; moved = true; start = { x: e.clientX, y: e.clientY };
      const w = container.clientWidth, hh = container.clientHeight, mx = 24 / w, my = 24 / hh;
      o.pos.x = clamp(o.pos.x + dx / w, mx, 1 - mx); o.pos.y = clamp(o.pos.y + dy / hh, my, 1 - my); place();
    });
    b.addEventListener('pointerup', () => { if (start && !moved) o.onTap(); start = null; });
    b.addEventListener('pointercancel', () => { start = null; });
    container.appendChild(b); place();
    b.place = place; b.setActive = (on) => b.classList.toggle('on', on);
    window.addEventListener('resize', place);
    return b;
  }

  // ---------- Images ----------
  const MAX_DIM = 2048, MAX_FILE = 100 * 1024 * 1024;
  // Decodes a picked file (photo rotation applied by the browser) and scales it to at most 2048 px. Returns { canvas, blob, error }.
  async function loadImageFile(file) {
    if (!file) return { error: "Couldn't open that image. Please pick another one." };
    if (file.size > MAX_FILE) return { error: 'That file is too large (over 100 MB). Please pick a smaller image.' };
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.decoding = 'async'; img.src = url;
      try { await img.decode(); } catch (e) { await new Promise((res, rej) => { img.onload = res; img.onerror = rej; }); }
      const nw = img.naturalWidth, nh = img.naturalHeight;
      if (!nw || !nh) return { error: "That file isn't an image this browser can read. Try a JPEG or PNG." };
      const k = Math.min(1, MAX_DIM / Math.max(nw, nh)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(nw * k)); c.height = Math.max(1, Math.round(nh * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { canvas: c };
    } catch (e) {
      return { error: "That file isn't an image this browser can read. Try a JPEG or PNG." };
    } finally { URL.revokeObjectURL(url); }
  }
  function canvasToBlob(canvas, type) { return new Promise((res) => canvas.toBlob(res, type || 'image/jpeg', 0.92)); }
  async function canvasFromBlob(blob) { const r = await loadImageFile(blob); return r.canvas || null; }
  // 0xAARRGGBB, non-premultiplied, from a canvas.
  function canvasPixels(canvas) {
    const w = canvas.width, hh = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, w, hh).data, out = new Uint32Array(w * hh);
    for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = ((d[j + 3] << 24) | (d[j] << 16) | (d[j + 1] << 8) | d[j + 2]) >>> 0;
    return out;
  }
  function pixelsToCanvas(px, w, hh) {
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const ctx = c.getContext('2d'), id = ctx.createImageData(w, hh), d = id.data;
    for (let i = 0, j = 0; i < px.length; i++, j += 4) { const p = px[i]; d[j] = (p >>> 16) & 255; d[j + 1] = (p >>> 8) & 255; d[j + 2] = p & 255; d[j + 3] = (p >>> 24) & 255; }
    ctx.putImageData(id, 0, 0); return c;
  }
  // Average colour of a small square patch of a canvas (ignores almost-transparent pixels). Returns {r,g,b} or null.
  function averageAround(canvas, cx, cy, radius) {
    const w = canvas.width, hh = canvas.height, x0 = clamp(Math.round(cx) - radius, 0, w - 1), x1 = clamp(Math.round(cx) + radius, 0, w - 1);
    const y0 = clamp(Math.round(cy) - radius, 0, hh - 1), y1 = clamp(Math.round(cy) + radius, 0, hh - 1);
    const d = canvas.getContext('2d').getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data; let r = 0, g = 0, b = 0, ws = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 16) continue; const wt = d[i + 3] / 255; r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; ws += wt; }
    return ws > 0 ? { r: Math.floor(r / ws + 0.5), g: Math.floor(g / ws + 0.5), b: Math.floor(b / ws + 0.5) } : null;
  }
  function pickFile(accept, cb) {
    const input = h('input', { type: 'file', accept, style: 'position:fixed;left:-9999px' });
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.remove(); if (f) cb(f); });
    document.body.appendChild(input); input.click();
  }

  // ---------- Storage ----------
  const Store = {
    get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked */ } },
    remove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } },
    _db(name) {
      return new Promise((res) => {
        try { const rq = indexedDB.open(name, 1); rq.onupgradeneeded = () => rq.result.createObjectStore('kv'); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); } catch (e) { res(null); }
      });
    },
    async putBlob(name, key, blob) {
      const db = await Store._db(name); if (!db) return false;
      return new Promise((res) => { try { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(blob, key); tx.oncomplete = () => res(true); tx.onerror = () => res(false); tx.onabort = () => res(false); } catch (e) { res(false); } });
    },
    async getBlob(name, key) {
      const db = await Store._db(name); if (!db) return null;
      return new Promise((res) => { try { const rq = db.transaction('kv').objectStore('kv').get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = () => res(null); } catch (e) { res(null); } });
    },
    async deleteBlob(name, key) {
      const db = await Store._db(name); if (!db) return false;
      return new Promise((res) => { try { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(key); tx.oncomplete = () => res(true); tx.onerror = () => res(false); } catch (e) { res(false); } });
    }
  };

  // The reference picture, shared by TraceView and PaintRef and kept between visits (same site, same storage).
  const RefImage = {
    async save(canvas, type) { const b = await canvasToBlob(canvas, type === 'image/png' ? 'image/png' : 'image/jpeg'); if (b) await Store.putBlob('traceview', 'last', b); },
    async load() { const blob = await Store.getBlob('traceview', 'last'); return blob ? canvasFromBlob(blob) : null; }
  };

  // ---------- Video recording of a camera stream (video only, no sound) ----------
  class VideoRecorder {
    static supported() { return typeof MediaRecorder !== 'undefined'; }
    static pickType() {
      const list = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      for (const m of list) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* ignore */ } }
      return '';
    }
    constructor(stream, bitsPerSecond) {
      this.type = VideoRecorder.pickType(); this.chunks = []; this.bytes = 0; this.startedAt = 0; this.elapsed = 0; this.onData = null; this.onError = null;
      const opts = { videoBitsPerSecond: bitsPerSecond }; if (this.type) opts.mimeType = this.type;
      this.rec = new MediaRecorder(new MediaStream(stream.getVideoTracks()), opts);
      this.rec.ondataavailable = (e) => { if (e.data && e.data.size) { this.chunks.push(e.data); this.bytes += e.data.size; if (this.onData) this.onData(); } };
      this.rec.onerror = (e) => { if (this.onError) this.onError(e); };
    }
    start() { this.rec.start(1000); this.startedAt = performance.now(); }
    get seconds() { return this.rec.state === 'inactive' ? this.elapsed : (performance.now() - this.startedAt) / 1000; }
    get recording() { return this.rec.state !== 'inactive'; }
    stop() {
      return new Promise((res) => {
        const finish = () => { this.elapsed = (performance.now() - this.startedAt) / 1000; res(this.result()); };
        if (this.rec.state === 'inactive') { res(this.result()); return; }
        this.rec.onstop = finish;
        try { this.rec.stop(); } catch (e) { finish(); }
      });
    }
    result() {
      if (!this.chunks.length) return null;
      const type = (this.rec.mimeType || this.type || 'video/webm').split(';')[0];
      return { blob: new Blob(this.chunks, { type }), type, ext: type.includes('mp4') ? 'mp4' : 'webm', seconds: this.elapsed };
    }
  }
  const clock = (s) => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60), hr = Math.floor(m / 60); const two = (n) => String(n).padStart(2, '0'); return (hr ? hr + ':' + two(m % 60) : m) + ':' + two(s % 60); };
  const megabytes = (b) => (b < 1e6 ? (b / 1e6).toFixed(1) : String(Math.round(b / 1e6))) + ' MB';
  // Saves a file to the device's Downloads (Chrome on Android shows it in Files and usually in the gallery).
  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name, style: 'display:none' });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function shareBlob(blob, name) {
    const file = new File([blob], name, { type: blob.type });
    if (!navigator.canShare || !navigator.canShare({ files: [file] })) return 'unsupported';
    try { await navigator.share({ files: [file], title: name }); return 'shared'; } catch (e) { return e && e.name === 'AbortError' ? 'cancelled' : 'failed'; }
  }
  const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'x.mp4', { type: 'video/mp4' })] })); } catch (e) { return false; } };

  // ---------- Misc ----------
  let wakeLock = null;
  async function keepAwake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
      else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { wakeLock = null; }
  }
  function blockPageZoom() {
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault());
    document.addEventListener('dblclick', (e) => e.preventDefault());
  }
  function registerServiceWorker() { if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {}); }

  applyHelp();

  root.UI = {
    h, $, icon, toast, undoToast, navPush, openSheet, sheetHead, help, helpButton, panelHandle, sliderRow, toggleRow, chipRow, toggleChip, note, btn, pct, Camera, permissionPane, touchSurface,
    fitCanvas, circlePath, PALETTES, palette, drawGuides, claimGuide, edgeTargetLabel, guideSheetBody, movableButton, TOP_RESERVE_BASE, MARKER_INSET,
    loadImageFile, canvasToBlob, canvasFromBlob, canvasPixels, pixelsToCanvas, averageAround, pickFile, Store, RefImage, keepAwake, blockPageZoom, registerServiceWorker,
    VideoRecorder, clock, megabytes, downloadBlob, shareBlob, canShareFiles
  };
})(window);
