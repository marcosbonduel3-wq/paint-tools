/* Model file readers: OBJ, STL (ascii + binary), glTF / GLB. Pure code; needs core-3d.js. */
(function (root) {
  'use strict';
  const F3 = (typeof require !== 'undefined' && typeof module !== 'undefined') ? require('./core-3d.js') : root.Forms3D;
  const { ModelError, buildMesh } = F3;
  const damaged = () => new ModelError("Couldn't read that model. The file may be damaged or in an unusual format.");
  const missing = () => new ModelError("That model file refers to data that isn't there.");
  const MAX_BYTES = 80 * 1024 * 1024;

  const dec = new TextDecoder('utf-8');
  const utf8 = (b, from, to) => dec.decode(b.subarray(from, to));
  const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const num = (s) => { const f = Number(s); if (!Number.isFinite(f) || s === '') throw damaged(); return f; };

  // ---- OBJ ----
  function parseObj(text) {
    const v = [], vn = [], tri = [], triN = []; let haveNormals = true;
    const idx = (s, count) => { if (!/^[+-]?\d+$/.test(s)) return -1; const i = parseInt(s, 10); return i > 0 ? i - 1 : count + i; };
    for (const raw of text.split(/\r\n|\r|\n/)) {
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      const p = line.split(/\s+/);
      if (p[0] === 'v' && p.length >= 4) v.push(num(p[1]), num(p[2]), num(p[3]));
      else if (p[0] === 'vn' && p.length >= 4) vn.push(num(p[1]), num(p[2]), num(p[3]));
      else if (p[0] === 'f') {
        const corners = p.slice(1).map((c) => { const f = c.split('/'); return [idx(f[0], v.length / 3), (f.length >= 3 && f[2] !== '') ? idx(f[2], vn.length / 3) : -1]; });
        if (corners.length < 3) continue;
        for (let k = 1; k < corners.length - 1; k++) for (const [vi, ni] of [corners[0], corners[k], corners[k + 1]]) {
          if (vi < 0 || vi >= v.length / 3) throw new ModelError("That OBJ file refers to a point that doesn't exist.");
          tri.push(v[vi * 3], v[vi * 3 + 1], v[vi * 3 + 2]);
          if (ni >= 0 && ni < vn.length / 3) triN.push(vn[ni * 3], vn[ni * 3 + 1], vn[ni * 3 + 2]); else haveNormals = false;
        }
      }
    }
    return buildMesh(tri, haveNormals && triN.length === tri.length ? triN : null);
  }

  // ---- STL ----
  function parseStl(b) {
    let binary = false;
    if (b.length >= 84) { const count = dv(b).getInt32(80, true); binary = 84 + 50 * count === b.length; }
    if (binary) {
      const d = dv(b), count = d.getInt32(80, true); if (count < 0) throw damaged();
      const pos = new Float32Array(count * 9); let off = 84;
      for (let t = 0; t < count; t++) { off += 12; for (let k = 0; k < 9; k++) pos[t * 9 + k] = d.getFloat32(off + k * 4, true); off += 38; }
      return buildMesh(pos, null);
    }
    const out = [];
    for (const raw of utf8(b, 0, b.length).split(/\r\n|\r|\n/)) {
      const line = raw.trim();
      if (line.startsWith('vertex')) { const p = line.split(/\s+/); if (p.length >= 4) out.push(num(p[1]), num(p[2]), num(p[3])); }
    }
    return buildMesh(out, null);
  }

  // ---- glTF ----
  const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function mat4mul(a, b) {
    const r = new Array(16).fill(0);
    for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[col * 4 + k]; r[col * 4 + row] = s; }
    return r;
  }
  const arr = (x, n, fb) => { if (!Array.isArray(x)) return fb; if (x.length < n) throw damaged(); return x.map((v) => { if (typeof v !== 'number') throw damaged(); return v; }); };
  function localMatrix(node) {
    if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.map((v) => { if (typeof v !== 'number') throw damaged(); return v; });
    const t = arr(node.translation, 3, [0, 0, 0]), q = arr(node.rotation, 4, [0, 0, 0, 1]), s = arr(node.scale, 3, [1, 1, 1]);
    const [x, y, z, w] = q, m = ident();
    m[0] = (1 - 2 * (y * y + z * z)) * s[0]; m[1] = (2 * (x * y + z * w)) * s[0]; m[2] = (2 * (x * z - y * w)) * s[0];
    m[4] = (2 * (x * y - z * w)) * s[1]; m[5] = (1 - 2 * (x * x + z * z)) * s[1]; m[6] = (2 * (y * z + x * w)) * s[1];
    m[8] = (2 * (x * z + y * w)) * s[2]; m[9] = (2 * (y * z - x * w)) * s[2]; m[10] = (1 - 2 * (x * x + y * y)) * s[2];
    m[12] = t[0]; m[13] = t[1]; m[14] = t[2];
    return m;
  }
  function readAccessor(accessors, views, buffers, index) {
    if (!Number.isInteger(index) || index < 0 || index >= accessors.length) throw missing();
    const a = accessors[index], count = a.count;
    if (!Number.isInteger(count) || count < 0 || count > 50000000) throw damaged();
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    if (!components) throw new ModelError("That model file uses a data type PaintRef doesn't know.");
    const ct = a.componentType, normalized = a.normalized === true;
    const size = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[ct];
    if (!size) throw new ModelError("That model file uses a number type PaintRef doesn't know.");
    const out = new Float32Array(count * components);
    if (!Number.isInteger(a.bufferView)) return out;
    if (a.bufferView < 0 || a.bufferView >= views.length) throw missing();
    const view = views[a.bufferView];
    if (!Number.isInteger(view.buffer) || view.buffer < 0 || view.buffer >= buffers.length) throw missing();
    const data = buffers[view.buffer], d = dv(data);
    const vo = view.byteOffset || 0, ao = a.byteOffset || 0;
    let stride = size * components; if (view.byteStride > 0) stride = view.byteStride;
    if (stride > (1 << 20) || vo < 0 || ao < 0) throw damaged();
    for (let i = 0; i < count; i++) for (let c = 0; c < components; c++) {
      const at = vo + ao + i * stride + c * size;
      if (at < 0 || at + size > data.length) throw new ModelError('That model file is cut short.');
      let value;
      switch (ct) {
        case 5126: value = d.getFloat32(at, true); break;
        case 5125: value = d.getUint32(at, true); break;
        case 5123: value = d.getUint16(at, true); if (normalized) value /= 65535; break;
        case 5122: value = d.getInt16(at, true); if (normalized) value = Math.max(value / 32767, -1); break;
        case 5121: value = d.getUint8(at); if (normalized) value /= 255; break;
        default: value = d.getInt8(at); if (normalized) value = Math.max(value / 127, -1);
      }
      out[i * components + c] = value;
    }
    return out;
  }
  function b64decode(s) {
    if (typeof atob === 'function') { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
    return new Uint8Array(Buffer.from(s, 'base64'));
  }
  function readGltf(jsonText, glbBin) {
    let rootObj;
    try { rootObj = JSON.parse(jsonText); } catch (e) { throw new ModelError("That model file's description is damaged."); }
    if (!rootObj || typeof rootObj !== 'object' || Array.isArray(rootObj)) throw new ModelError("That model file's description is damaged.");
    for (const item of rootObj.extensionsRequired || []) {
      const name = String(item).toLowerCase();
      if (name.includes('draco') || name.includes('meshopt')) throw new ModelError("That model is compressed (Draco or Meshopt), which PaintRef can't read. Export it again without compression.");
    }
    const buffers = [];
    (rootObj.buffers || []).forEach((bf, i) => {
      if (!bf || typeof bf !== 'object') throw damaged();
      const uri = bf.uri;
      if (uri === undefined && i === 0 && glbBin) buffers.push(glbBin);
      else if (typeof uri === 'string' && uri.startsWith('data:')) {
        const k = uri.indexOf('base64,'); let enc = k >= 0 ? uri.slice(k + 7) : uri;
        try { buffers.push(b64decode(enc)); } catch (e) { throw damaged(); }
      } else throw new ModelError('That model needs other files next to it. Use a single-file .glb instead.');
    });
    const objs = (key) => (rootObj[key] || []).map((o) => { if (!o || typeof o !== 'object') throw damaged(); return o; });
    const views = objs('bufferViews'), accessors = objs('accessors'), meshes = objs('meshes'), nodes = objs('nodes');
    const positions = [], normals = []; let allHaveNormals = true;

    function emitMesh(mi, m) {
      if (!Number.isInteger(mi) || mi < 0 || mi >= meshes.length) return;
      for (const prim of meshes[mi].primitives || []) {
        if (!prim || typeof prim !== 'object') throw damaged();
        const mode = Number.isInteger(prim.mode) ? prim.mode : 4;
        if (mode !== 4) continue;
        const attrs = prim.attributes; if (!attrs || !Number.isInteger(attrs.POSITION)) continue;
        const pos = readAccessor(accessors, views, buffers, attrs.POSITION);
        const nor = Number.isInteger(attrs.NORMAL) ? readAccessor(accessors, views, buffers, attrs.NORMAL) : null;
        let indices;
        if (Number.isInteger(prim.indices)) indices = Array.from(readAccessor(accessors, views, buffers, prim.indices), (f) => (Number.isFinite(f) && Math.abs(f) < 1e9 ? Math.trunc(f) : -1));
        else indices = Array.from({ length: pos.length / 3 }, (_, i) => i);
        if (indices.length % 3 !== 0) continue;
        if (!nor || nor.length !== pos.length) allHaveNormals = false;
        for (const corner of indices) {
          if (corner < 0 || corner * 3 + 2 >= pos.length) throw new ModelError("That model file refers to a point that doesn't exist.");
          const x = pos[corner * 3], y = pos[corner * 3 + 1], z = pos[corner * 3 + 2];
          positions.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
          if (nor && nor.length === pos.length) {
            const nx = nor[corner * 3], ny = nor[corner * 3 + 1], nz = nor[corner * 3 + 2];
            normals.push(m[0] * nx + m[4] * ny + m[8] * nz, m[1] * nx + m[5] * ny + m[9] * nz, m[2] * nx + m[6] * ny + m[10] * nz);
          }
        }
      }
    }
    function visit(ni, parent, depth) {
      if (depth > 64) throw new ModelError('That model file is nested too deeply.');
      if (!Number.isInteger(ni) || ni < 0 || ni >= nodes.length) return;
      const node = nodes[ni], world = mat4mul(parent, localMatrix(node));
      if (Number.isInteger(node.mesh)) emitMesh(node.mesh, world);
      for (const c of node.children || []) if (Number.isInteger(c)) visit(c, world, depth + 1);
    }
    if (!nodes.length) meshes.forEach((_, i) => emitMesh(i, ident()));
    else {
      const scenes = rootObj.scenes || [], si = Number.isInteger(rootObj.scene) ? rootObj.scene : 0;
      const roots = (si >= 0 && si < scenes.length && scenes[si] && Array.isArray(scenes[si].nodes)) ? scenes[si].nodes : null;
      if (roots) { for (const n of roots) if (Number.isInteger(n)) visit(n, ident(), 0); }
      else {
        const children = new Set(); for (const n of nodes) for (const c of n.children || []) if (Number.isInteger(c)) children.add(c);
        nodes.forEach((_, i) => { if (!children.has(i)) visit(i, ident(), 0); });
      }
    }
    if (!positions.length) throw new ModelError("That model has no triangle surfaces PaintRef can draw. (Lines, points and compressed meshes aren't supported.)");
    return buildMesh(positions, allHaveNormals && normals.length === positions.length ? normals : null);
  }
  function parseGlb(b) {
    const d = dv(b); let json = null, bin = null, off = 12;
    while (off + 8 <= b.length) {
      const length = d.getInt32(off, true), type = d.getUint32(off + 4, true), start = off + 8;
      if (length < 0 || start + length > b.length) throw new ModelError('That GLB file is cut short.');
      if (type === 0x4E4F534A) json = utf8(b, start, start + length);
      if (type === 0x004E4942 && !bin) bin = b.slice(start, start + length);
      off = start + ((length + 3) & ~3);
    }
    if (json === null) throw new ModelError('That GLB file has no model description.');
    return readGltf(json, bin);
  }

  // ---- Entry point: bytes is a Uint8Array ----
  function looksLikeStl(b) {
    const head = utf8(b, 0, Math.min(5, b.length));
    if (head === 'solid' && utf8(b, 0, Math.min(300, b.length)).includes('facet')) return true;
    if (b.length < 84) return false;
    const count = dv(b).getInt32(80, true);
    return count >= 0 && 84 + 50 * count === b.length;
  }
  function looksLikeObj(b) { const s = utf8(b, 0, Math.min(2000, b.length)); return s.includes('\nf ') && (s.startsWith('v ') || s.includes('\nv ')); }
  function parseModel(bytes, fileName) {
    try {
      if (!bytes.length) throw new ModelError('That file is empty.');
      let ext = ''; if (fileName && fileName.lastIndexOf('.') >= 0) ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
      if (bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6C && bytes[2] === 0x54 && bytes[3] === 0x46) return parseGlb(bytes);
      if (ext === 'gltf') return readGltf(utf8(bytes, 0, bytes.length), null);
      if (ext === 'obj') return parseObj(utf8(bytes, 0, bytes.length));
      if (ext === 'stl') return parseStl(bytes);
      if (looksLikeStl(bytes)) return parseStl(bytes);
      if (looksLikeObj(bytes)) return parseObj(utf8(bytes, 0, bytes.length));
      throw new ModelError("PaintRef can open .glb, .gltf, .obj and .stl models. That file isn't one of those.");
    } catch (e) {
      if (e instanceof ModelError) throw e;
      throw damaged();
    }
  }

  const api = { MAX_BYTES, parseModel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ModelLoader = api;
})(typeof self !== 'undefined' ? self : this);
