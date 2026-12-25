import * as THREE from 'three';
import { nightify } from './night.js';
import { mulberry32 } from './track.js';

/*
 * Buildings: everything is merged into a handful of meshes.
 * Walls use a tiled facade texture (1 tile = 1 window bay x 1 floor, 4x4 tiles per texture)
 * tinted by vertex colours, with an emissive map so windows light up at night.
 */
export const BAY = 3.6;
export const FLOOR_H = 3.3;

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function facadeTextures(kind, seed) {
  const rng = mulberry32(seed);
  const S = 512;
  const T = 128;
  const c = canvas(S);
  const e = canvas(S);
  const g = c.getContext('2d');
  const ge = e.getContext('2d');
  g.fillStyle = '#f3f0e8';
  g.fillRect(0, 0, S, S);
  ge.fillStyle = '#000';
  ge.fillRect(0, 0, S, S);
  const lit = (x, y, w, h, arch = 0) => {
    if (rng() > 0.55) return;
    const k = 0.55 + rng() * 0.45;
    const warm = rng() < 0.8;
    ge.fillStyle = warm ? `rgb(${(255 * k) | 0},${(196 * k) | 0},${(118 * k) | 0})` : `rgb(${(200 * k) | 0},${(225 * k) | 0},${(255 * k) | 0})`;
    ge.beginPath();
    if (arch) {
      ge.moveTo(x, y + h);
      ge.lineTo(x, y + arch);
      ge.arc(x + w / 2, y + arch, w / 2, Math.PI, 0);
      ge.lineTo(x + w, y + h);
    } else ge.rect(x, y, w, h);
    ge.fill();
    if (rng() < 0.45) {
      ge.fillStyle = 'rgba(0,0,0,0.55)';
      ge.fillRect(x + (rng() < 0.5 ? 0 : w * 0.6), y, w * 0.4, h);
    }
  };
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const x0 = tx * T;
      const y0 = ty * T;
      // weathering + floor slab line
      g.fillStyle = `rgba(90,80,60,${0.03 + rng() * 0.05})`;
      g.fillRect(x0, y0, T, T);
      g.fillStyle = 'rgba(0,0,0,0.10)';
      g.fillRect(x0, y0 + T - 7, T, 7);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x0, y0 + T - 9, T, 2);
      if (kind === 'modern') {
        const wide = rng() < 0.35;
        const ww = wide ? 92 : 64;
        const wh = 62;
        const wx = x0 + (T - ww) / 2;
        const wy = y0 + 26;
        g.fillStyle = '#d8d4cc';
        g.fillRect(wx - 5, wy - 5, ww + 10, wh + 13);
        const grad = g.createLinearGradient(0, wy, 0, wy + wh);
        grad.addColorStop(0, '#46566a');
        grad.addColorStop(1, '#1e2730');
        g.fillStyle = grad;
        g.fillRect(wx, wy, ww, wh);
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.fillRect(wx + 4, wy + 4, ww * 0.4, 7);
        g.fillStyle = '#cfcac0';
        g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        if (rng() < 0.4) {
          // window grille, very common on Vietnamese houses
          g.fillStyle = 'rgba(40,40,40,0.55)';
          for (let k = 1; k < 6; k++) g.fillRect(wx + (k * ww) / 6 - 1, wy, 2, wh);
        }
        if (rng() < 0.25) {
          // air conditioner unit
          g.fillStyle = '#e9e9e9';
          g.fillRect(wx + ww + 2, wy + wh - 20, 18, 16);
          g.fillStyle = '#9a9a9a';
          g.fillRect(wx + ww + 5, wy + wh - 17, 12, 2);
        }
        lit(wx, wy, ww, wh);
      } else {
        // colonial: tall arched windows with green shutters, pilasters, cornice
        g.fillStyle = 'rgba(255,255,255,0.55)';
        g.fillRect(x0, y0, 9, T);
        g.fillRect(x0, y0, T, 8);
        const ww = 46;
        const wh = 88;
        const wx = x0 + (T - ww) / 2;
        const wy = y0 + 20;
        const r = ww / 2;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.moveTo(wx - 5, wy + wh + 4);
        g.lineTo(wx - 5, wy + r);
        g.arc(wx + r, wy + r, r + 5, Math.PI, 0);
        g.lineTo(wx + ww + 5, wy + wh + 4);
        g.fill();
        g.fillStyle = '#26303a';
        g.beginPath();
        g.moveTo(wx, wy + wh);
        g.lineTo(wx, wy + r);
        g.arc(wx + r, wy + r, r, Math.PI, 0);
        g.lineTo(wx + ww, wy + wh);
        g.fill();
        g.fillStyle = '#e8e2d2';
        g.fillRect(wx + r - 1.5, wy + 4, 3, wh - 4);
        g.fillRect(wx, wy + r + 6, ww, 3);
        if (rng() < 0.75) {
          g.fillStyle = '#3e7a4c';
          g.fillRect(wx - 22, wy + r - 4, 16, wh - r + 4);
          g.fillRect(wx + ww + 6, wy + r - 4, 16, wh - r + 4);
          g.fillStyle = 'rgba(0,0,0,0.25)';
          for (let k = 0; k < 8; k++) {
            g.fillRect(wx - 22, wy + r + k * 7, 16, 1.5);
            g.fillRect(wx + ww + 6, wy + r + k * 7, 16, 1.5);
          }
        }
        lit(wx, wy, ww, wh, r);
      }
    }
  }
  return { map: tex(c), emissiveMap: tex(e) };
}

export function signTexture(text, { bg = '#1f4f8f', fg = '#ffffff', w = 512, h = 112 } = {}) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = fg;
  let size = 56;
  ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
  while (ctx.measureText(text).width > w - 50 && size > 20) {
    size -= 2;
    ctx.font = `bold ${size}px "Segoe UI", Arial, sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function clockTexture() {
  const c = canvas(256);
  const g = c.getContext('2d');
  g.fillStyle = '#3a2a1c';
  g.beginPath();
  g.arc(128, 128, 126, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fbf6e8';
  g.beginPath();
  g.arc(128, 128, 112, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#222';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.lineWidth = i % 3 === 0 ? 8 : 4;
    g.beginPath();
    g.moveTo(128 + Math.sin(a) * 92, 128 - Math.cos(a) * 92);
    g.lineTo(128 + Math.sin(a) * 106, 128 - Math.cos(a) * 106);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ */
const _v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

export class BuildingBatch {
  constructor() {
    this.lists = {};
    const modern = facadeTextures('modern', 11);
    const colonial = facadeTextures('colonial', 23);
    this.mats = {
      modern: nightify(new THREE.MeshStandardMaterial({ map: modern.map, emissiveMap: modern.emissiveMap, vertexColors: true, roughness: 0.88 }), 0xffffff, 1.15),
      colonial: nightify(new THREE.MeshStandardMaterial({ map: colonial.map, emissiveMap: colonial.emissiveMap, vertexColors: true, roughness: 0.85 }), 0xffffff, 1.15),
      plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.7 }),
      roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, flatShading: true }),
      glow: nightify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), 0xfff0c8, 1.6),
    };
    this.clockMat = new THREE.MeshBasicMaterial({ map: clockTexture() });
    this.extra = []; // ready-made meshes (signs, clocks)
  }

  list(k) {
    return (this.lists[k] ||= { pos: [], nor: [], uv: [], col: [] });
  }

  /** A quad p0..p3 (CCW seen from outside), optional uv [u0, v0, u1, v1]. */
  quad(k, p0, p1, p2, p3, color, uv) {
    const L = this.list(k);
    _a.subVectors(p1, p0);
    _b.subVectors(p2, p0);
    _n.crossVectors(_a, _b).normalize();
    _c.set(color);
    const tri = [p0, p1, p2, p0, p2, p3];
    const uvs = uv ? [uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[1], uv[2], uv[3], uv[0], uv[3]] : null;
    for (let i = 0; i < 6; i++) {
      L.pos.push(tri[i].x, tri[i].y, tri[i].z);
      L.nor.push(_n.x, _n.y, _n.z);
      L.col.push(_c.r, _c.g, _c.b);
      if (uvs) L.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
    }
  }

  /** Any geometry (no UVs), transformed by matrix. */
  geo(k, g, matrix, color) {
    const n = g.index ? g.toNonIndexed() : g;
    n.applyMatrix4(matrix);
    if (!n.attributes.normal) n.computeVertexNormals();
    const L = this.list(k);
    const p = n.attributes.position;
    const nr = n.attributes.normal;
    _c.set(color);
    for (let i = 0; i < p.count; i++) {
      L.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      L.nor.push(nr.getX(i), nr.getY(i), nr.getZ(i));
      L.col.push(_c.r, _c.g, _c.b);
    }
  }

  box(k, color, w, h, d, x, y, z, matrix) {
    this.geo(k, new THREE.BoxGeometry(w, h, d).translate(x, y, z), matrix, color);
  }

  /**
   * Textured walls of a box (bottom at y0, centred on x/z in local space) + a flat top.
   * opts: u0/v0 texture offsets (multiples of 0.25 vary the lit windows), top colour.
   */
  walls(kind, color, w, h, d, matrix, { x = 0, y0 = 0, z = 0, u0 = 0, v0 = 0, top = 0x8f8a82, topKind = 'plain', bays = null } = {}) {
    const hw = w / 2;
    const hd = d / 2;
    const y1 = y0 + h;
    const P = (px, py, pz, i) => _v[i].set(x + px, py, z + pz).applyMatrix4(matrix);
    const faces = [
      [[-hw, hd], [hw, hd], w],
      [[hw, hd], [hw, -hd], d],
      [[hw, -hd], [-hw, -hd], w],
      [[-hw, -hd], [-hw, hd], d],
    ];
    const v1 = v0 + h / (FLOOR_H * 4);
    for (const [[ax, az], [bx, bz], fw] of faces) {
      const nb = bays && fw === w ? bays : Math.max(1, Math.round(fw / BAY));
      const uv = [u0, v0, u0 + nb / 4, v1];
      // Vertex objects are reused, so copy before calling quad
      const p0 = P(ax, y0, az, 0).clone();
      const p1 = P(bx, y0, bz, 1).clone();
      const p2 = P(bx, y1, bz, 2).clone();
      const p3 = P(ax, y1, az, 3).clone();
      this.quad(kind, p0, p1, p2, p3, color, uv);
    }
    const t0 = P(-hw, y1, hd, 0).clone();
    const t1 = P(hw, y1, hd, 1).clone();
    const t2 = P(hw, y1, -hd, 2).clone();
    const t3 = P(-hw, y1, -hd, 3).clone();
    this.quad(topKind, t0, t1, t2, t3, top);
  }

  /** Hip roof (4-sided pyramid frustum) with eaves. */
  hipRoof(color, w, d, h, y, matrix, { x = 0, z = 0, ridge = 0.45 } = {}) {
    const hw = w / 2;
    const hd = d / 2;
    const rw = Math.max(0.01, (w - d * (1 - ridge)) / 2);
    const R = (px, py, pz) => new THREE.Vector3(x + px, py, z + pz).applyMatrix4(matrix);
    const a = R(-hw, y, hd);
    const b = R(hw, y, hd);
    const c = R(hw, y, -hd);
    const dd = R(-hw, y, -hd);
    const r0 = R(-rw, y + h, 0);
    const r1 = R(rw, y + h, 0);
    if (w >= d) {
      this.quad('roof', a, b, r1, r0, color);
      this.quad('roof', c, dd, r0, r1, color);
      this.tri('roof', b, c, r1, color);
      this.tri('roof', dd, a, r0, color);
    } else {
      const rd = Math.max(0.01, (d - w * (1 - ridge)) / 2);
      const q0 = R(0, y + h, rd);
      const q1 = R(0, y + h, -rd);
      this.quad('roof', b, c, q1, q0, color);
      this.quad('roof', dd, a, q0, q1, color);
      this.tri('roof', a, b, q0, color);
      this.tri('roof', c, dd, q1, color);
    }
    // soffit
    this.quad('plain', dd, c, b, a, 0x5a4a3a);
  }

  /** Gable roof, ridge along local x. */
  gableRoof(color, w, d, h, y, matrix, { x = 0, z = 0, wall = 0xf0e6d0 } = {}) {
    const hw = w / 2;
    const hd = d / 2;
    const R = (px, py, pz) => new THREE.Vector3(x + px, py, z + pz).applyMatrix4(matrix);
    const a = R(-hw, y, hd);
    const b = R(hw, y, hd);
    const c = R(hw, y, -hd);
    const dd = R(-hw, y, -hd);
    const r0 = R(-hw, y + h, 0);
    const r1 = R(hw, y + h, 0);
    this.quad('roof', a, b, r1, r0, color);
    this.quad('roof', c, dd, r0, r1, color);
    const g0 = R(-hw + 0.25, y, hd - 0.25);
    const g1 = R(-hw + 0.25, y, -hd + 0.25);
    const g2 = R(-hw + 0.25, y + h - 0.15, 0);
    this.tri('plain', g1, g0, g2, wall);
    const k0 = R(hw - 0.25, y, hd - 0.25);
    const k1 = R(hw - 0.25, y, -hd + 0.25);
    const k2 = R(hw - 0.25, y + h - 0.15, 0);
    this.tri('plain', k0, k1, k2, wall);
  }

  tri(k, p0, p1, p2, color) {
    const L = this.list(k);
    _a.subVectors(p1, p0);
    _b.subVectors(p2, p0);
    _n.crossVectors(_a, _b).normalize();
    _c.set(color);
    for (const p of [p0, p1, p2]) {
      L.pos.push(p.x, p.y, p.z);
      L.nor.push(_n.x, _n.y, _n.z);
      L.col.push(_c.r, _c.g, _c.b);
    }
  }

  finish(scene) {
    const out = [];
    for (const [k, L] of Object.entries(this.lists)) {
      if (!L.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(L.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(L.col, 3));
      if (L.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(L.uv, 2));
      const mesh = new THREE.Mesh(g, this.mats[k]);
      mesh.castShadow = k !== 'glow';
      mesh.receiveShadow = true;
      mesh.name = 'buildings-' + k;
      scene.add(mesh);
      out.push(mesh);
    }
    for (const m of this.extra) scene.add(m);
    this.lists = {};
    return out;
  }
}

export function placeMatrix(x, y, z, yaw) {
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
}

/* ------------------------------------------------------------------ */
/* House types. Local space: front faces +z, centred at the origin.     */
/* ------------------------------------------------------------------ */
const FACADE = [0xf2d16b, 0xf6b9a2, 0xc3e3cc, 0xaed0ea, 0xf7f2e6, 0xeaa9bd, 0xffffff, 0xdcc9a6, 0xefe39a, 0xd5e8a8, 0xf3c48f];
const AWNING = [0xc0392b, 0x2e86c1, 0x27ae60, 0xe67e22, 0x8e44ad, 0x16a085];
const TILE = [0xb5532f, 0x9c3f25, 0xa8482b, 0x8a3a2a, 0xc0662f];
const SHEET = [0x5f7d8c, 0x6b6f75, 0x7b8d6b, 0x8c5a48];
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const q4 = (rng) => Math.floor(rng() * 4) / 4;

/** Nhà ống: narrow, deep, tall, balconies, water tank on the roof. */
export function tubeHouse(B, rng, m, w, d, floors) {
  const h = floors * FLOOR_H;
  const color = pick(rng, FACADE);
  B.walls('modern', color, w, h, d, m, { u0: q4(rng), v0: q4(rng), bays: 1, top: 0x9a948a });
  // ground floor shop front: dark opening + roll-up door frame
  B.box('plain', 0x2b2d30, w - 0.8, 2.6, 0.06, 0, 1.3, d / 2 + 0.03, m);
  if (rng() < 0.6) B.box('glow', 0xd9cfae, w - 1.0, 2.2, 0.05, 0, 1.25, d / 2 + 0.07, m);
  // awning
  const aw = pick(rng, AWNING);
  const g = new THREE.BoxGeometry(w - 0.2, 0.08, 1.3).rotateX(0.25).translate(0, 3.0, d / 2 + 0.6);
  B.geo('plain', g, m, aw);
  // balconies
  for (let f = 1; f < floors; f++) {
    const y = f * FLOOR_H;
    B.box('plain', 0xd6d2c8, w - 0.3, 0.16, 1.1, 0, y, d / 2 + 0.55, m);
    B.box('plain', rng() < 0.5 ? 0x3a3a3a : 0xf0f0f0, w - 0.3, 0.95, 0.06, 0, y + 0.55, d / 2 + 1.08, m);
    if (rng() < 0.35) B.box('plain', 0x4f8a35, 0.5, 0.45, 0.4, (rng() - 0.5) * (w - 1.2), y + 0.3, d / 2 + 0.8, m); // potted plant
  }
  // parapet
  B.box('plain', color, w, 0.9, 0.18, 0, h + 0.45, d / 2 - 0.09, m);
  B.box('plain', color, 0.18, 0.9, d, -w / 2 + 0.09, h + 0.45, 0, m);
  B.box('plain', color, 0.18, 0.9, d, w / 2 - 0.09, h + 0.45, 0, m);
  // stair room with a small tile roof at the back, water tank
  if (rng() < 0.55) {
    const sd = Math.min(4, d * 0.3);
    B.walls('modern', color, w - 0.4, FLOOR_H, sd, m, { y0: h, z: -d / 2 + sd / 2 + 0.2, u0: q4(rng), v0: q4(rng), bays: 1, top: 0x9a948a });
    B.gableRoof(pick(rng, TILE), w, sd + 0.6, 1.2, h + FLOOR_H, m, { z: -d / 2 + sd / 2 + 0.2, wall: color });
  }
  const tx = (rng() - 0.5) * (w - 1.6);
  const tz = -d / 2 + 1.4 + rng() * 2;
  B.geo('metal', new THREE.CylinderGeometry(0.55, 0.55, 1.5, 14).rotateZ(Math.PI / 2).translate(tx, h + (rng() < 0.55 ? FLOOR_H : 0) + 1.1, tz), m, 0xc7ccd1);
}

/** Two storey villa with a hip roof. */
export function villa(B, rng, m, w, d) {
  const floors = 2;
  const h = floors * FLOOR_H;
  const color = pick(rng, FACADE);
  const kind = rng() < 0.3 ? 'colonial' : 'modern';
  B.walls(kind, color, w, h, d, m, { u0: q4(rng), v0: q4(rng) });
  B.box('plain', 0xffffff, w + 0.3, 0.25, d + 0.3, 0, h - 0.1, 0, m);
  B.hipRoof(pick(rng, TILE), w + 1.2, d + 1.2, 2.6 + rng(), h + 0.05, m);
  // porch
  B.box('plain', 0xe8e2d4, w * 0.45, 0.2, 2.2, 0, FLOOR_H, d / 2 + 1.1, m);
  for (const sx of [-1, 1]) B.box('plain', 0xffffff, 0.3, FLOOR_H, 0.3, sx * w * 0.2, FLOOR_H / 2, d / 2 + 2.0, m);
  // garden wall + gate
  for (const sx of [-1, 1]) B.box('plain', 0xe0d8c8, w * 0.38, 1.4, 0.25, sx * (w * 0.31 + 0.6), 0.7, d / 2 + 4.3, m);
}

/** Nhà cấp 4: single storey, gable roof (tiles or metal sheet). */
export function cap4(B, rng, m, w, d) {
  const h = FLOOR_H;
  const color = pick(rng, FACADE);
  B.walls('modern', color, w, h, d, m, { u0: q4(rng), v0: 0.75 });
  const sheet = rng() < 0.45;
  B.gableRoof(sheet ? pick(rng, SHEET) : pick(rng, TILE), w + 0.8, d + 1.0, 1.6 + rng() * 0.8, h, m, { wall: color });
  if (rng() < 0.5) {
    B.box('plain', 0x6b4a32, w * 0.7, 0.12, 2.2, 0, 2.7, d / 2 + 1.1, m);
    for (const sx of [-1, 1]) B.box('plain', 0x6b4a32, 0.15, 2.7, 0.15, sx * w * 0.33, 1.35, d / 2 + 2.1, m);
  }
}

/** Apartment block (chung cư). */
export function apartment(B, rng, m, w, d, floors) {
  const h = floors * FLOOR_H;
  const color = pick(rng, [0xf4f1ea, 0xe9e1cf, 0xd9dde2, 0xf1e3c6, 0xcfe0e8]);
  B.walls('modern', color, w, h, d, m, { u0: q4(rng), v0: q4(rng), top: 0x8f8a82 });
  // horizontal balcony bands on the long faces
  for (let f = 1; f < floors; f++) {
    for (const s of [-1, 1]) B.box('plain', 0xdedad2, w - 1, 0.18, 0.9, 0, f * FLOOR_H, s * (d / 2 + 0.45), m);
  }
  B.box('plain', color, w, 1.0, d, 0, h + 0.5, 0, m);
  B.walls('modern', color, 5, FLOOR_H, 4, m, { y0: h, x: w * 0.25, u0: 0.25, v0: 0.5 });
  for (let k = 0; k < 3; k++) B.geo('metal', new THREE.CylinderGeometry(0.7, 0.7, 1.8, 12).translate(-w * 0.3 + k * 1.8, h + 1.9, 0), m, 0xc7ccd1);
}

/** Vietnamese colonial-style station building (yellow, white trims, hip roof, clock tower on big stations). */
export function stationBuilding(B, m, st, big) {
  const yellow = 0xf0c95c;
  const trim = 0xffffff;
  const tile = 0x8f3b24;
  if (big) {
    const w = 30;
    const d = 13;
    const h = 3 * FLOOR_H;
    B.walls('colonial', yellow, w, h, d, m, { u0: 0, v0: 0 });
    B.box('plain', trim, w + 0.6, 0.5, d + 0.6, 0, h, 0, m);
    B.box('plain', trim, w + 0.2, 0.25, d + 0.2, 0, FLOOR_H, 0, m);
    B.hipRoof(tile, w + 1.4, d + 1.4, 4.2, h + 0.25, m);
    for (const sx of [-1, 1]) {
      const wx = sx * (w / 2 + 7);
      B.walls('colonial', yellow, 14, 2 * FLOOR_H, 11, m, { x: wx, u0: 0.5, v0: 0.25 });
      B.box('plain', trim, 14.5, 0.4, 11.5, wx, 2 * FLOOR_H, 0, m);
      B.hipRoof(tile, 15.2, 12.2, 3.2, 2 * FLOOR_H + 0.2, m, { x: wx });
    }
    // clock tower over the entrance (both faces get a clock)
    const th = 6 * FLOOR_H;
    B.walls('colonial', yellow, 7, th, 7, m, { u0: 0.25, v0: 0 });
    for (const yy of [h + 0.3, th]) B.box('plain', trim, 7.6, 0.5, 7.6, 0, yy, 0, m);
    B.hipRoof(0x5b2a1c, 8.4, 8.4, 6.5, th + 0.25, m, { ridge: 0 });
    B.geo('metal', new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6).translate(0, th + 7.6, 0), m, 0xc9a13b);
    for (const s of [-1, 1]) {
      const clock = new THREE.Mesh(new THREE.CircleGeometry(1.8, 32), B.clockMat);
      clock.applyMatrix4(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI).setPosition(0, th - 2.6, s * 3.53));
      clock.applyMatrix4(m);
      B.extra.push(clock);
    }
    // entrance canopy facing the street side (-z) and the platform side (+z)
    for (const s of [-1, 1]) {
      B.box('plain', trim, 10, 0.3, 3.2, 0, 4.2, s * (d / 2 + 1.6), m);
      for (const sx of [-1, 1]) B.box('plain', trim, 0.4, 4.2, 0.4, sx * 4.6, 2.1, s * (d / 2 + 3.0), m);
    }
    nameSign(B, m, st.name, 0, h - 1.4, d / 2 + 0.06, 9);
    nameSign(B, m, st.name, 0, h - 1.4, -d / 2 - 0.06, 9, true);
  } else {
    const w = 17;
    const d = 9;
    const h = 2 * FLOOR_H;
    B.walls('colonial', yellow, w, h, d, m, { u0: 0, v0: 0.25 });
    B.box('plain', trim, w + 0.5, 0.4, d + 0.5, 0, h, 0, m);
    B.hipRoof(tile, w + 1.6, d + 1.6, 3.4, h + 0.2, m);
    B.box('plain', trim, 6, 0.25, 2.4, 0, 3.4, d / 2 + 1.2, m);
    nameSign(B, m, st.name, 0, h - 1.2, d / 2 + 0.06, 7);
  }
}

function nameSign(B, m, text, x, y, z, w, back = false) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.2), new THREE.MeshBasicMaterial({ map: signTexture(text, { bg: '#7a2318', fg: '#fff3c4' }) }));
  mesh.applyMatrix4(new THREE.Matrix4().makeRotationY(back ? Math.PI : 0).setPosition(x, y, z));
  mesh.applyMatrix4(m);
  B.extra.push(mesh);
}

/* ------------------------------------------------------------------ */
/* Placement along roads, in towns and villages.                       */
/* ------------------------------------------------------------------ */
export class Occupancy {
  constructor(size, cell = 2) {
    this.cell = cell;
    this.half = size / 2;
    this.n = Math.ceil(size / cell);
    this.grid = new Uint8Array(this.n * this.n);
  }
  idx(x, z) {
    const i = Math.floor((x + this.half) / this.cell);
    const j = Math.floor((z + this.half) / this.cell);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return -1;
    return j * this.n + i;
  }
  has(x, z) {
    const k = this.idx(x, z);
    return k < 0 || this.grid[k] === 1;
  }
  /** Iterate over the footprint (local w x d rectangle around x,z rotated by yaw). */
  each(x, z, yaw, w, d, fn) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const st = this.cell * 0.7;
    for (let a = -w / 2; a <= w / 2 + 0.01; a += Math.min(st, w / 2)) {
      for (let b = -d / 2; b <= d / 2 + 0.01; b += Math.min(st, d / 2)) {
        // local x = a, local z = b -> world (rotation around y by yaw)
        if (fn(x + a * c + b * s, z - a * s + b * c) === false) return false;
      }
    }
    return true;
  }
  free(x, z, yaw, w, d) {
    return this.each(x, z, yaw, w, d, (px, pz) => !this.has(px, pz));
  }
  mark(x, z, yaw, w, d) {
    this.each(x, z, yaw, w, d, (px, pz) => {
      const k = this.idx(px, pz);
      if (k >= 0) this.grid[k] = 1;
    });
  }
}

/**
 * W: { ground, trackField, roads, roadField, isWater, towns, villages, stationSites, occ, batch, rng }
 */
export function buildTown(W) {
  const { ground, trackField, roadField, isWater, occ, batch: B, rng } = W;
  let count = 0;

  const footprintOk = (x, z, yaw, w, d, { track = 13, road = 5.6, slope = 3.2 } = {}) => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let lo = Infinity;
    let hi = -Infinity;
    for (const [a, b] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5], [0, 0], [0, 0.5], [0, -0.5], [0.5, 0], [-0.5, 0]]) {
      const px = x + a * w * c + b * d * s;
      const pz = z - a * w * s + b * d * c;
      if (trackField.dist(px, pz) < track) return null;
      if (roadField.dist(px, pz) < road) return null;
      if (isWater(px, pz)) return null;
      const h = ground(px, pz);
      if (h < 0.0 - 0.3) return null;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if (hi - lo > slope) return null;
    if (!occ.free(x, z, yaw, w + 1, d + 1)) return null;
    return lo;
  };
  const near = (x, z, list) => list.find((t) => Math.hypot(x - t.x, z - t.z) < t.r);
  const notStation = (x, z) => !W.stationSites.some((st) => Math.hypot(x - st.x, z - st.z) < st.keep);

  const place = (fn, x, z, yaw, w, d, opts) => {
    if (!notStation(x, z)) return false;
    const y = footprintOk(x, z, yaw, w, d, opts);
    if (y === null) return false;
    occ.mark(x, z, yaw, w + 1, d + 1);
    fn(placeMatrix(x, y - 0.25, z, yaw));
    count++;
    return true;
  };

  // Apartment blocks near the city centre
  for (const town of W.towns.filter((t) => t.apartments)) {
    let placed = 0;
    for (let k = 0; k < 160 && placed < town.apartments; k++) {
      const a = rng() * Math.PI * 2;
      const r = 50 + rng() * town.r * 0.75;
      const x = town.x + Math.cos(a) * r;
      const z = town.z + Math.sin(a) * r;
      const yaw = town.yaw + (rng() < 0.5 ? 0 : Math.PI / 2);
      const w = 22 + rng() * 10;
      const d = 13 + rng() * 3;
      const floors = 7 + Math.floor(rng() * 8);
      if (place((m) => apartment(B, rng, m, w, d, floors), x, z, yaw, w, d, { track: 26, road: 12, slope: 4 })) placed++;
    }
  }

  // Street fronts: rows of tube houses in towns, villas and cap-4 houses elsewhere
  for (const road of W.roads) {
    if (road.base) continue; // nobody lives along an elevated expressway
    const P = road.path;
    for (const side of [-1, 1]) {
      let s = rng() * 8;
      const end = P.length - 6;
      while (s < end) {
        const f = { x: 0, z: 0 };
        const t = { x: 0, z: 0 };
        if (road.y && road.y(s) > 1.2) {
          s += 6; // no shop fronts against the walls of a bridge ramp
          continue;
        }
        P.sample(s, f);
        const town = near(f.x, f.z, W.towns);
        let w;
        let d;
        let fn;
        let gap;
        if (town) {
          if (rng() < 0.08) {
            s += 3 + rng() * 6; // alley
            continue;
          }
          w = 4 + rng() * 1.8;
          d = 12 + rng() * 7;
          const floors = 2 + Math.floor(rng() * (town.apartments ? 4 : 3));
          fn = (m) => tubeHouse(B, rng, m, w, d, floors);
          gap = 0.15;
        } else {
          if (rng() > 0.28) {
            s += 10 + rng() * 25;
            continue;
          }
          const isVilla = rng() < 0.35;
          w = isVilla ? 9 + rng() * 3 : 7 + rng() * 3;
          d = isVilla ? 9 + rng() * 3 : 8 + rng() * 4;
          fn = isVilla ? (m) => villa(B, rng, m, w, d) : (m) => cap4(B, rng, m, w, d);
          gap = 8 + rng() * 30;
        }
        const sc = s + w / 2;
        P.sample(sc, f);
        P.tangent(sc, t);
        const nx = t.z;
        const nz = -t.x;
        const front = road.half + 2.4 + (town ? 0 : 3 + rng() * 5);
        const off = side * (front + d / 2);
        const x = f.x + nx * off;
        const z = f.z + nz * off;
        // face the road: local +z points to -side * n
        const yaw = Math.atan2(-side * nx, -side * nz);
        if (place(fn, x, z, yaw, w, d)) s += w + gap;
        else s += 2.5;
      }
    }
  }

  // Back streets in towns: houses facing random nearby directions
  for (const town of W.towns) {
    for (let k = 0; k < town.fill * 6; k++) {
      const a = rng() * Math.PI * 2;
      const r = rng() * town.r;
      const x = town.x + Math.cos(a) * r;
      const z = town.z + Math.sin(a) * r;
      const yaw = town.yaw + Math.floor(rng() * 4) * (Math.PI / 2);
      const w = 4.5 + rng() * 6;
      const d = 9 + rng() * 6;
      const roll = rng();
      const fn = roll < 0.5 ? (m) => tubeHouse(B, rng, m, Math.min(w, 6), d, 2 + Math.floor(rng() * 3)) : roll < 0.75 ? (m) => villa(B, rng, m, w + 3, d) : (m) => cap4(B, rng, m, w + 2, d);
      place(fn, x, z, yaw, roll < 0.5 ? Math.min(w, 6) : w + 3, d);
    }
  }

  // Villages around the small stations and scattered farms
  for (const v of W.villages) {
    let placed = 0;
    for (let k = 0; k < 120 && placed < v.n; k++) {
      const a = rng() * Math.PI * 2;
      const r = 55 + rng() * v.r;
      const x = v.x + Math.cos(a) * r;
      const z = v.z + Math.sin(a) * r;
      const yaw = Math.atan2(v.x - x, v.z - z) + (rng() - 0.5) * 0.6;
      const w = 7 + rng() * 4;
      const d = 8 + rng() * 4;
      const fn = rng() < 0.75 ? (m) => cap4(B, rng, m, w, d) : (m) => villa(B, rng, m, w, d);
      if (place(fn, x, z, yaw, w, d)) placed++;
    }
  }
  return count;
}
