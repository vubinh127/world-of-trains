import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { nightify } from './night.js';
import { smooth, beam, toNonIndexed } from './track.js';

/*
 * Rolling stock models. Car space: +z forward, +x right, y up, rail top at y = 0.6.
 * Every part has a palette colour key and a render group; a car is merged into one
 * mesh per group with vertex colours, so a car costs ~5 draw calls.
 */
export const RAIL = 0.6;
export const FLOOR = 1.85; // interior floor
const W = 3.0;
const HW = W / 2;
// faces meeting at less than this angle are shaded smooth (curved roofs, noses, wheels),
// sharper edges (box corners) stay crisp
const CREASE = 0.62;

const BASE = {
  dark: 0x2a2c30,
  frame: 0x33363b,
  metal: 0x80868e,
  wheel: 0x3a3c40,
  roof: 0x8e949b,
  roofeq: 0x6c7279,
  interior: 0xe8e2d4,
  ceiling: 0xf4f2ec,
  floor: 0x5b5047,
  seat: 0x2f5aa8,
  dash: 0x394049,
  red: 0xb3261e,
  brass: 0xc9a13b,
  white: 0xf1f1f1,
  wood: 0x7a4a2a,
  coal: 0x161616,
  lampW: 0xfff6dc,
  lampR: 0xff2a1a,
  lampY: 0xffa62b,
  screen: 0x3fb08e,
  door: 0x9aa3ab,
  black: 0x18191b,
  frameW: 0x2b2f36,
  body: 0x888888,
  body2: 0xdddddd,
  stripe: 0xffcc33,
  cargo: 0x8b4a2b,
  cargo2: 0x6d3a22,
  glass: 0x223140,
};

/* ---------- materials (shared by every car) ---------- */
export const carMats = {
  paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 }),
  window: nightify(new THREE.MeshStandardMaterial({ color: 0x223140, roughness: 0.12, metalness: 0.6 }), 0xffcf88, 1.0),
  glass: new THREE.MeshStandardMaterial({ color: 0x1c2a36, roughness: 0.08, metalness: 0.7 }),
  interior: nightify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }), 0xffe6bf, 0.28),
  lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
};

/* ---------- geometry helpers ---------- */
function qb(p0, p1, p2, n = 8) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    out.push([a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]]);
  }
  return out;
}

function shapeOf(pts) {
  return new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b)));
}

/** Thin shell lying on a profile curve (for windscreens), points in polygon order (CCW). */
function sliver(curve, out = 0.025, inn = 0.07) {
  const N = curve.length;
  const normals = curve.map((p, i) => {
    const a = curve[Math.max(0, i - 1)];
    const b = curve[Math.min(N - 1, i + 1)];
    const dz = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dz, dy) || 1;
    return [dy / l, -dz / l];
  });
  const outer = curve.map((p, i) => [p[0] + normals[i][0] * out, p[1] + normals[i][1] * out]);
  const inner = curve.map((p, i) => [p[0] - normals[i][0] * inn, p[1] - normals[i][1] * inn]).reverse();
  return outer.concat(inner);
}

export class Parts {
  constructor() {
    this.items = [];
  }
  add(geo, color, group = 'paint') {
    this.items.push({ geo: geo.index ? geo.toNonIndexed() : geo, color, group });
    return geo;
  }
  box(color, w, h, d, x, y, z, group) {
    return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, group);
  }
  /** Box with rounded edges and corners (radius r). */
  rbox(color, w, h, d, x, y, z, r = 0.1, group) {
    const rr = Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
    return this.add(new RoundedBoxGeometry(w, h, d, 3, rr).translate(x, y, z), color, group);
  }
  sphere(color, r, x, y, z, { sx = 1, sy = 1, sz = 1, seg = 14 } = {}, group) {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)).scale(sx, sy, sz).translate(x, y, z), color, group);
  }
  cyl(color, r1, r2, h, seg, axis, x, y, z, group) {
    const g = new THREE.CylinderGeometry(r1, r2, h, seg);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    else if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    return this.add(g, color, group);
  }
  beam(color, a, b, t, group) {
    return this.add(beam(new THREE.Vector3(...a), new THREE.Vector3(...b), t), color, group);
  }
  /** Side profile [[z, y], ...] extruded across the width, optional plan taper / rounded shoulders. */
  side(color, pts, width, { x0 = 0, xform = null, group } = {}) {
    const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: width, bevelEnabled: false, curveSegments: 1 });
    g.rotateY(-Math.PI / 2);
    g.translate(width / 2 + x0, 0, 0);
    if (xform) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const f = xform(p.getZ(i), p.getY(i));
        p.setX(i, x0 + (p.getX(i) - x0) * f);
      }
    }
    return this.add(g, color, group);
  }
  /** Like side(), but the profile is extruded in `steps` slices so xform can round it in plan too. */
  sideSteps(color, pts, width, steps, { xform, group } = {}) {
    const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: width, steps, bevelEnabled: false, curveSegments: 1 });
    g.rotateY(-Math.PI / 2);
    g.translate(width / 2, 0, 0);
    if (xform) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * xform(p.getZ(i), p.getY(i), p.getX(i) / (width / 2)));
    }
    return this.add(g, color, group);
  }
  /** Cross-section [[x, y], ...] extruded along z. */
  section(color, pts, length, z0 = 0, group) {
    const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: length, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, z0 - length / 2);
    return this.add(g, color, group);
  }
  /** Merge into one geometry per render group with vertex colours from the palette. */
  build(palette) {
    const pal = { ...BASE, ...palette };
    const groups = {};
    const col = new THREE.Color();
    for (const it of this.items) {
      const g = toCreasedNormals(it.geo.clone(), CREASE, 1e-3);
      col.set(pal[it.color] ?? it.color);
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      (groups[it.group] ||= []).push(g);
    }
    const out = {};
    for (const [k, list] of Object.entries(groups)) out[k] = mergeGeometries(toNonIndexed(list));
    return out;
  }
}

/* ---------- shared sub-assemblies ---------- */
function bogie(P, z, { r = 0.45, wb = 2.5, frame = 'dark' } = {}) {
  const cy = RAIL + r;
  for (const dz of [-wb / 2, wb / 2]) {
    for (const sx of [-0.72, 0.72]) P.cyl('wheel', r, r, 0.13, 18, 'x', sx, cy, z + dz);
    P.cyl('metal', 0.08, 0.08, 1.62, 8, 'x', 0, cy, z + dz);
    for (const sx of [-1.0, 1.0]) P.box('dark', 0.26, 0.3, 0.36, sx, cy, z + dz);
  }
  for (const sx of [-1.0, 1.0]) {
    P.box(frame, 0.16, 0.36, wb + 1.1, sx, cy + 0.06, z);
    for (const dz of [-wb / 4, wb / 4]) P.cyl('metal', 0.11, 0.11, 0.34, 8, 'y', sx, cy + 0.4, z + dz);
  }
  P.box(frame, 2.2, 0.24, 0.7, 0, cy + 0.18, z);
}

function couplers(P, L, y = 1.5) {
  for (const s of [-1, 1]) P.box('dark', 0.32, 0.3, 0.5, 0, y, s * (L / 2 + 0.2));
}

function buffers(P, L, y = 1.75, beamColor = 'red') {
  for (const s of [-1, 1]) {
    P.box(beamColor, 2.8, 0.42, 0.18, 0, y, s * (L / 2 + 0.05));
    for (const sx of [-0.9, 0.9]) P.cyl('metal', 0.17, 0.17, 0.42, 10, 'z', sx, y, s * (L / 2 + 0.3));
    P.box('dark', 0.3, 0.28, 0.5, 0, y - 0.1, s * (L / 2 + 0.3));
  }
}

function pantograph(P, z0) {
  P.box('dark', 1.3, 0.14, 1.5, 0, 4.47, z0);
  for (const sx of [-0.28, 0.28]) {
    P.beam('metal', [sx, 4.55, z0 - 0.6], [sx * 0.5, 5.25, z0 + 0.75], 0.06);
    P.beam('metal', [sx * 0.5, 5.25, z0 + 0.75], [sx * 0.2, 5.86, z0 - 0.05], 0.05);
  }
  P.box('metal', 1.8, 0.06, 0.28, 0, 5.9, z0 - 0.05);
  for (const sx of [-0.5, 0.5]) P.cyl('white', 0.08, 0.08, 0.3, 8, 'y', sx, 4.4, z0 + 0.9);
}

/** Passenger interior: lining, floor, ceiling, seats. Returns seat camera spots. */
function interior(P, L, { windows, winW, sillY = 2.75, topY = 3.6, ceilY = 4.1, zMin = -L / 2 + 0.4, zMax = L / 2 - 0.4, wall = 1.42, seatPitch = 1.0, bench = false }) {
  const len = zMax - zMin;
  const zc = (zMin + zMax) / 2;
  P.box('floor', 2.86, 0.04, len, 0, FLOOR, zc, 'interior');
  P.box('ceiling', 2.86, 0.03, len, 0, ceilY, zc, 'interior');
  for (const s of [-1, 1]) {
    P.box('interior', 0.04, sillY - FLOOR, len, s * wall, (FLOOR + sillY) / 2, zc, 'interior');
    P.box('interior', 0.04, ceilY - topY, len, s * wall, (topY + ceilY) / 2, zc, 'interior');
    // pillars between the windows
    const edges = [zMin];
    for (const w of windows) edges.push(w - winW / 2, w + winW / 2);
    edges.push(zMax);
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i];
      const b = edges[i + 1];
      if (b - a > 0.01) P.box('interior', 0.04, topY - sillY, b - a, s * wall, (sillY + topY) / 2, (a + b) / 2, 'interior');
    }
    P.box('metal', 0.38, 0.03, len - 1, s * 1.16, 3.78, zc, 'interior');
    P.box('dark', 0.16, 0.05, len, s * (wall - 0.08), sillY - 0.02, zc, 'interior');
  }
  for (const s of [-1, 1]) P.box('interior', 2.86, ceilY - FLOOR, 0.05, 0, (FLOOR + ceilY) / 2, s > 0 ? zMax : zMin, 'interior');
  for (const sx of [-0.55, 0.55]) P.box('lampW', 0.22, 0.02, len - 1.2, sx, ceilY - 0.02, zc, 'lamp');

  const seats = [];
  const seatColor = bench ? 'wood' : 'seat';
  const rows = [];
  if (bench) for (const w of windows) rows.push(w - 0.3);
  else for (let z = zMin + 1.0; z < zMax - 0.6; z += seatPitch) rows.push(z);
  for (const z of rows) {
    for (const s of [-1, 1]) {
      const sx = s * 0.93;
      P.box(seatColor, 0.95, 0.14, 0.46, sx, 2.3, z + 0.05, 'interior');
      P.box(seatColor, 0.95, bench ? 0.55 : 0.72, 0.1, sx, bench ? 2.65 : 2.72, z - 0.22, 'interior');
      if (!bench) P.box(seatColor, 0.95, 0.14, 0.14, sx, 3.12, z - 0.22, 'interior');
      P.box('dark', 0.7, 0.42, 0.36, sx, 2.02, z + 0.05, 'interior');
      // a window seat if the row faces a window squarely (not a pillar). The eye sits over the
      // inner half of the seat, as a passenger leaning back does, so the window frame, the
      // seat in front and a strip of the carriage are in view as well as the landscape.
      const near = windows.find((w) => Math.abs(w - z) < winW / 2 - 0.05);
      if (near !== undefined) {
        seats.push({
          index: seats.length,
          side: s,
          local: new THREE.Vector3(s * (wall - 0.68), Math.min(3.02, sillY + 0.32), z + 0.04),
          baseYaw: s > 0 ? -Math.PI / 2 - 0.22 : Math.PI / 2 + 0.22,
        });
      }
    }
  }
  return seats;
}

function windowRow(P, L, { count, winW, gap, y = 3.17, h = 0.85, x = HW, frame = 'frameW', z0 = 0, at = null }) {
  const total = count * winW + (count - 1) * gap;
  const centers = at ? at.slice() : [];
  if (!at) for (let i = 0; i < count; i++) centers.push(z0 - total / 2 + winW / 2 + i * (winW + gap));
  for (const s of [-1, 1]) {
    for (const zc of centers) {
      // a frame around the opening (not a plate: from inside we look through it)
      for (const dy of [-1, 1]) P.box(frame, 0.016, 0.06, winW + 0.1, s * (x + 0.006), y + dy * (h / 2 + 0.02), zc);
      for (const dz of [-1, 1]) P.box(frame, 0.016, h + 0.1, 0.06, s * (x + 0.006), y, zc + dz * (winW / 2 + 0.02));
      P.box('glass', 0.02, h, winW, s * (x + 0.014), y, zc, 'window');
    }
  }
  return centers;
}

function doorPair(P, z, { y0 = 1.62, h = 2.02, w = 0.95, x = HW, color = 'door' } = {}) {
  for (const s of [-1, 1]) {
    P.box(color, 0.018, h, w, s * (x + 0.008), y0 + h / 2, z);
    P.box('glass', 0.022, 0.62, w * 0.55, s * (x + 0.015), y0 + h - 0.55, z, 'window');
    P.box('dark', 0.03, 0.06, w * 0.2, s * (x + 0.02), y0 + h * 0.5, z + w * 0.3);
  }
}

/* ================================================================== */
/* Passenger coaches                                                  */
/* ================================================================== */
function coachSection(bottom = 1.5, eave = 3.9, crown = 4.56, shoulder = [1.22, 4.36]) {
  const right = [[HW, bottom], [HW, eave], ...qb([HW, eave], [HW, eave + 0.32], shoulder, 6), ...qb(shoulder, [0.75, crown], [0, crown], 6)];
  const left = right.slice().reverse().map(([x, y]) => [-x, y]).slice(1);
  return [[-HW, bottom], ...right, ...left.slice(0, -1)];
}

function roofCap(section, minY) {
  const top = section.filter(([, y]) => y >= minY);
  const outer = top.map(([x, y]) => [x * 1.006, y + 0.012]);
  const inner = top.map(([x, y]) => [x * 0.99, y - 0.05]).reverse();
  return outer.concat(inner);
}

export function buildCoach({ style = 'modern', L = 20 } = {}) {
  const P = new Parts();
  const heritage = style === 'heritage';
  const hs = style === 'hs';
  const bodyL = heritage ? L - 1.8 : L - 0.3;
  const sec = hs ? coachSection(1.2, 3.55, 4.38, [1.3, 4.12]) : heritage ? coachSection(1.5, 3.95, 4.22, [1.35, 4.12]) : coachSection();
  P.section('body', sec, bodyL);
  P.section('roof', roofCap(sec, hs ? 4.0 : heritage ? 4.0 : 4.22), bodyL - 0.1);
  if (heritage) {
    // clerestory roof
    P.box('roof', 1.35, 0.34, bodyL - 2, 0, 4.36, 0);
    P.box('glass', 1.37, 0.14, bodyL - 2.6, 0, 4.34, 0, 'window');
    // open end platforms with railings
    for (const s of [-1, 1]) {
      const zc = s * (L / 2 - 0.45);
      P.box('dark', 2.9, 0.12, 0.95, 0, 1.6, zc);
      for (const sx of [-1.38, 1.38]) {
        P.box('brass', 0.05, 1.0, 0.05, sx, 2.15, s * (L / 2 - 0.05));
        P.box('brass', 0.05, 0.05, 0.9, sx, 2.65, zc);
      }
      P.box('brass', 2.8, 0.05, 0.05, 0, 2.65, s * (L / 2 - 0.05));
      P.box('dark', 0.9, 2.05, 0.04, 0, 2.65, s * (bodyL / 2 + 0.01));
    }
  } else {
    for (const s of [-1, 1]) {
      P.box('dark', 1.4, 2.45, 0.42, 0, 2.95, s * (L / 2 + 0.12));
      P.box('roofeq', 1.6, 0.34, 2.4, 0, (hs ? 4.36 : 4.56) + 0.16, s * 5);
    }
  }
  // windows, doors, stripes
  let windows;
  let winW;
  if (heritage) {
    winW = 0.75;
    windows = windowRow(P, L, { count: 9, winW, gap: 0.55, y: 3.2, h: 0.82, frame: 'wood' });
    for (const s of [-1, 1]) {
      P.box('stripe', 0.014, 0.05, bodyL, s * (HW + 0.006), 2.62, 0);
      P.box('stripe', 0.014, 0.05, bodyL, s * (HW + 0.006), 3.72, 0);
    }
  } else if (hs) {
    winW = 0.95;
    windows = windowRow(P, L, { count: 11, winW, gap: 0.55, y: 3.0, h: 0.6, frame: 'black' });
    doorPair(P, L / 2 - 1.3, { color: 'body2' });
    doorPair(P, -L / 2 + 1.3, { color: 'body2' });
    for (const s of [-1, 1]) {
      P.box('stripe', 0.014, 0.16, L - 0.4, s * (HW + 0.007), 2.45, 0);
      P.box('body2', 0.014, 0.05, L - 0.4, s * (HW + 0.007), 2.62, 0);
    }
  } else {
    winW = 1.4;
    windows = windowRow(P, L, { count: 7, winW, gap: 0.75 });
    doorPair(P, L / 2 - 1.3);
    doorPair(P, -L / 2 + 1.3);
    for (const s of [-1, 1]) {
      P.box('stripe', 0.014, 0.22, L - 0.4, s * (HW + 0.007), 2.42, 0);
      P.box('stripe', 0.014, 0.06, L - 0.4, s * (HW + 0.007), 3.78, 0);
    }
  }
  // underframe
  P.box('frame', 2.7, 0.3, bodyL - 6.8, 0, 1.35, 0);
  for (const z of [-2.2, 2.2]) P.box('dark', 1.3, 0.5, 2.0, 0.3, 1.2, z);
  couplers(P, L);
  const bo = L / 2 - 3.0;
  bogie(P, -bo);
  bogie(P, bo);
  const seats = interior(P, L, {
    windows,
    winW,
    zMin: heritage ? -bodyL / 2 + 0.15 : -L / 2 + 2.0,
    zMax: heritage ? bodyL / 2 - 0.15 : L / 2 - 2.0,
    sillY: hs ? 2.7 : 2.75,
    topY: hs ? 3.3 : 3.6,
    ceilY: hs ? 3.95 : 4.1,
    bench: heritage,
    seatPitch: heritage ? 1.3 : 1.0,
  });
  return { kind: 'coach', L, bogie: bo, parts: P, seats };
}

/* ================================================================== */
/* Locomotives                                                        */
/* ================================================================== */
function cabInterior(P, { zBack, zFront, dashZ, dashTop = 2.85, wall = 1.36, ceil = 4.12, seatZ, seatX = 0.55 }) {
  const len = zFront - zBack;
  const zc = (zBack + zFront) / 2;
  P.box('floor', 2.6, 0.04, len, 0, FLOOR, zc, 'interior');
  for (const s of [-1, 1]) P.box('interior', 0.04, dashTop - FLOOR + 0.1, len, s * wall, (FLOOR + dashTop + 0.1) / 2, zc, 'interior');
  P.box('ceiling', 2.6, 0.03, len - 0.6, 0, ceil, zc - 0.3, 'interior');
  P.box('interior', 2.7, ceil - FLOOR, 0.06, 0, (FLOOR + ceil) / 2, zBack, 'interior');
  P.box('dash', 2.5, dashTop - FLOOR, 0.75, 0, (FLOOR + dashTop) / 2, dashZ, 'interior');
  P.box('dash', 2.5, 0.06, 0.5, 0, dashTop + 0.02, dashZ - 0.5, 'interior');
  for (const sx of [-0.62, 0.62]) {
    const g = new THREE.BoxGeometry(0.4, 0.25, 0.03).rotateX(1.0).translate(sx, dashTop + 0.12, dashZ - 0.25);
    P.add(g, 'dark', 'interior');
    const sc = new THREE.BoxGeometry(0.34, 0.2, 0.01).rotateX(1.0).translate(sx, dashTop + 0.135, dashZ - 0.262);
    P.add(sc, 'screen', 'lamp');
  }
  // driver's desk: throttle and brake handles either side of the seat, a sun visor above
  const hx = seatX;
  P.box('metal', 0.05, 0.28, 0.05, hx + 0.3, dashTop + 0.14, dashZ - 0.42, 'interior');
  P.box('red', 0.08, 0.08, 0.08, hx + 0.3, dashTop + 0.3, dashZ - 0.42, 'interior');
  P.box('metal', 0.05, 0.22, 0.05, hx - 0.32, dashTop + 0.11, dashZ - 0.42, 'interior');
  P.box('dark', 0.12, 0.06, 0.06, hx - 0.32, dashTop + 0.24, dashZ - 0.42, 'interior');
  P.box('dark', 0.7, 0.02, 0.32, hx, ceil - 0.08, dashZ - 0.05, 'interior');
  P.box('seat', 0.6, 0.14, 0.6, seatX, 2.3, seatZ, 'interior');
  P.box('seat', 0.6, 0.85, 0.12, seatX, 2.8, seatZ - 0.32, 'interior');
  P.box('dark', 0.25, 0.45, 0.25, seatX, 2.05, seatZ, 'interior');
  P.box('lampW', 0.3, 0.02, 0.8, 0, ceil - 0.02, zc - 0.4, 'lamp');
}

/** Modern electric locomotive with a cab at each end and raked windscreens. */
export function buildElectricLoco() {
  const P = new Parts();
  const L = 19;
  const H = L / 2;
  const pts = [[-H, 1.5], [H, 1.5], [H, 2.95], [H - 0.62, 3.92], ...qb([H - 0.62, 3.92], [H - 0.72, 4.32], [H - 1.15, 4.36], 4), ...qb([-H + 1.15, 4.36], [-H + 0.72, 4.32], [-H + 0.62, 3.92], 4), [-H, 2.95]];
  const xform = (z, y) => (1 - 0.07 * smooth(H - 1.6, H, Math.abs(z))) * (1 - 0.2 * smooth(3.75, 4.36, y));
  P.side('body', pts, W, { xform });
  // windscreens on the raked ends
  for (const s of [-1, 1]) {
    const theta = Math.atan2(0.62, 0.97);
    const g = new THREE.BoxGeometry(2.45, 0.98, 0.03).rotateX(-s * theta).translate(0, 3.44, s * (H - 0.29 + 0.025));
    P.add(g, 'glass', 'glass');
    P.box('body', 0.08, 1.0, 0.05, 0, 3.44, s * (H - 0.27));
    P.box('stripe', 2.82, 0.32, 0.02, 0, 2.35, s * (H + 0.012));
    for (const sx of [-0.92, 0.92]) P.box(s > 0 ? 'lampW' : 'lampR', 0.42, 0.18, 0.03, sx, 2.62, s * (H + 0.02), 'lamp');
    P.box('lampW', 0.36, 0.12, 0.03, 0, 4.12, s * (H - 0.85), 'lamp');
    P.box('dark', 2.6, 0.38, 0.3, 0, 1.12, s * (H - 0.05));
  }
  buffers(P, L, 1.78, 'black');
  for (const s of [-1, 1]) {
    P.box('stripe', 0.014, 0.3, L - 1.6, s * (HW + 0.004), 2.35, 0);
    for (let k = 0; k < 6; k++) P.box('dark', 0.016, 0.85, 1.2, s * (HW + 0.004), 3.3, -5.6 + k * 2.25);
    for (const zz of [-1, 1]) {
      // cab door + side window at each end
      P.box('door', 0.016, 1.9, 0.75, s * (HW + 0.004), 2.65, zz * (H - 2.0));
      P.box('glass', 0.02, 0.5, 0.45, s * (HW + 0.01), 3.25, zz * (H - 2.0), 'glass');
      P.box('glass', 0.02, 0.72, 0.9, s * (HW * 0.97 + 0.01), 3.45, zz * (H - 1.0), 'glass');
      P.box('metal', 0.04, 1.2, 0.04, s * (HW + 0.05), 2.6, zz * (H - 2.5));
    }
  }
  P.box('frame', 2.9, 0.28, L - 0.4, 0, 1.38, 0);
  P.box('dark', 2.2, 0.7, 5.5, 0, 1.15, 0);
  pantograph(P, -5.6);
  pantograph(P, 5.6);
  P.box('roofeq', 1.2, 0.45, 3.4, 0, 4.55, 0);
  P.beam('metal', [0, 4.62, -4.6], [0, 4.62, 4.6], 0.05);
  const bo = H - 4.2;
  bogie(P, -bo, { r: 0.55, wb: 2.7 });
  bogie(P, bo, { r: 0.55, wb: 2.7 });
  cabInterior(P, { zBack: H - 2.5, zFront: H - 0.4, dashZ: H - 0.75, dashTop: 2.85, seatZ: H - 1.75 });
  return {
    kind: 'loco',
    L,
    bogie: bo,
    parts: P,
    eye: new THREE.Vector3(0.55, 3.4, H - 1.95),
    lights: [new THREE.Vector3(-0.92, 2.62, H + 0.15), new THREE.Vector3(0.92, 2.62, H + 0.15), new THREE.Vector3(0, 4.12, H - 0.8)],
  };
}

/** Diesel road-switcher: narrow long hood, full-width cab, short nose, walkways and handrails. */
export function buildDieselLoco() {
  const P = new Parts();
  const L = 18;
  const H = L / 2;
  P.box('frame', 3.0, 0.3, L, 0, 1.7, 0);
  for (const s of [-1, 1]) P.box('stripe', 3.0, 0.36, 0.16, 0, 1.62, s * (H + 0.02));
  const hood = (top) => [[-1.05, 1.85], [1.05, 1.85], [1.05, top - 0.25], ...qb([1.05, top - 0.25], [1.05, top], [0.8, top], 3), ...qb([-0.8, top], [-1.05, top], [-1.05, top - 0.25], 3)];
  const cabR = H - 6.2;
  const cabF = H - 3.6;
  P.section('body', hood(4.02), cabR - (-H + 0.5), (cabR + (-H + 0.5)) / 2);
  P.section('body', hood(3.45), H - 0.5 - cabF, (cabF + H - 0.5) / 2);
  P.box('body', 3.0, 2.5, cabF - cabR, 0, 3.1, (cabR + cabF) / 2);
  P.box('roof', 3.12, 0.12, cabF - cabR + 0.3, 0, 4.41, (cabR + cabF) / 2);
  // cab windows
  for (const sx of [-0.65, 0.65]) P.box('glass', 0.88, 0.72, 0.02, sx, 3.86, cabF + 0.012, 'glass');
  for (const s of [-1, 1]) {
    for (const zz of [cabR + 0.7, cabR + 1.75]) P.box('glass', 0.02, 0.78, 0.8, s * (HW + 0.012), 3.62, zz, 'glass');
    // hood doors, stripes
    for (let z = -H + 1.2; z < cabR - 0.3; z += 1.15) P.box('dark', 0.012, 1.6, 0.03, s * 1.056, 2.85, z);
    P.box('stripe', 0.012, 0.26, cabR + H - 0.6, s * 1.058, 2.3, (cabR - H + 0.5) / 2);
    P.box('stripe', 0.012, 0.26, H - 0.5 - cabF, s * 1.058, 2.3, (cabF + H - 0.5) / 2);
    // handrails along the walkways
    const rails = [[-H + 0.3, cabR - 0.1], [cabF + 0.1, H - 0.3]];
    for (const [a, b] of rails) {
      P.box('stripe', 0.05, 0.05, b - a, s * 1.42, 2.85, (a + b) / 2);
      for (let z = a; z <= b + 0.01; z += (b - a) / Math.max(1, Math.round((b - a) / 1.6))) P.box('stripe', 0.05, 1.0, 0.05, s * 1.42, 2.35, z);
    }
    for (const zz of [-1, 1]) P.box('stripe', 0.5, 0.6, 0.12, s * 1.25, 1.25, zz * (H - 0.5));
  }
  P.cyl('dark', 0.46, 0.46, 0.06, 16, 'y', 0, 4.04, -H + 1.8);
  P.cyl('dark', 0.46, 0.46, 0.06, 16, 'y', 0, 4.04, -H + 3.0);
  P.box('dark', 0.35, 0.4, 0.6, 0, 4.2, -1.2);
  P.box('roofeq', 0.9, 0.12, 2.0, 0, 4.05, -4.2);
  P.cyl('metal', 0.06, 0.09, 0.4, 8, 'z', 0.4, 4.55, (cabR + cabF) / 2);
  P.box('dark', 2.4, 0.95, 5.0, 0, 1.1, -0.4);
  P.box('lampW', 0.5, 0.2, 0.03, 0, 3.22, H - 0.48, 'lamp');
  P.box('lampR', 0.5, 0.2, 0.03, 0, 3.8, -H + 0.48, 'lamp');
  couplers(P, L, 1.5);
  const bo = H - 3.4;
  bogie(P, -bo, { r: 0.5, wb: 2.8 });
  bogie(P, bo, { r: 0.5, wb: 2.8 });
  // cab interior (driver sits on the right, looks over the short hood)
  P.box('floor', 2.8, 0.04, cabF - cabR, 0, FLOOR, (cabR + cabF) / 2, 'interior');
  for (const s of [-1, 1]) P.box('interior', 0.04, 1.4, cabF - cabR - 0.1, s * 1.42, 2.55, (cabR + cabF) / 2, 'interior');
  P.box('interior', 2.84, 1.62, 0.05, 0, FLOOR + 0.81, cabF - 0.08, 'interior');
  P.box('interior', 0.22, 0.8, 0.05, 0, 3.85, cabF - 0.08, 'interior');
  P.box('interior', 2.84, 0.15, 0.05, 0, 4.3, cabF - 0.08, 'interior');
  P.box('ceiling', 2.84, 0.03, cabF - cabR - 0.1, 0, 4.3, (cabR + cabF) / 2, 'interior');
  P.box('interior', 2.84, 2.45, 0.05, 0, 3.07, cabR + 0.06, 'interior');
  P.box('dash', 0.9, 0.8, 0.6, 0.75, 2.4, cabF - 0.45, 'interior');
  P.box('metal', 0.05, 0.25, 0.05, 0.5, 2.9, cabF - 0.6, 'interior');
  // tall driver's chair: the driver looks out over the nose through the high front windows
  P.box('dark', 0.2, 0.6, 0.2, 0.75, 2.15, cabR + 1.0, 'interior');
  P.box('seat', 0.55, 0.14, 0.55, 0.75, 2.52, cabR + 1.0, 'interior');
  P.box('seat', 0.55, 0.8, 0.12, 0.75, 2.97, cabR + 0.7, 'interior');
  P.box('lampW', 0.3, 0.02, 0.6, 0, 4.28, (cabR + cabF) / 2, 'lamp');
  return {
    kind: 'loco',
    L,
    bogie: bo,
    parts: P,
    eye: new THREE.Vector3(0.68, 3.84, cabR + 1.2),
    lights: [new THREE.Vector3(0, 3.22, H - 0.3)],
  };
}

/** Streamlined high-speed power car (long tapered nose). */
export function buildHighSpeedPower() {
  const P = new Parts();
  const L = 22;
  const H = L / 2;
  const nose = [[H - 6, 1.2], ...qb([H - 6, 1.2], [H - 1.4, 1.12], [H, 1.78], 6), ...qb([H, 1.78], [H + 0.1, 2.25], [H - 0.85, 2.6], 5)];
  const shield = [...qb([H - 0.85, 2.6], [H - 2.5, 3.12], [H - 4.0, 3.58], 7), ...qb([H - 4.0, 3.58], [H - 5.4, 4.1], [H - 7.0, 4.3], 6)];
  const pts = [[-H, 1.2], ...nose, ...shield, [-H, 4.3]];
  const taper = (z, y) => {
    let f = 1;
    if (z > H - 7) f *= 1 - 0.52 * Math.pow((z - (H - 7)) / 7, 1.6);
    f *= 1 - 0.22 * smooth(3.4, 4.3, y);
    f *= 1 - 0.05 * smooth(1.6, 1.2, y);
    return f;
  };
  P.side('body', pts, W, { xform: taper });
  // windscreen shell over part of the nose top
  const ws = shield.filter(([z]) => z < H - 2.3 && z > H - 5.6);
  P.side('glass', sliver(ws, 0.02, 0.06), W, { xform: taper, group: 'glass' });
  for (const s of [-1, 1]) {
    P.box('stripe', 0.014, 0.2, H + 4.5, s * (HW + 0.004), 2.42, (-H + H - 5.5) / 2);
    P.box('body2', 0.014, 0.06, H + 4.5, s * (HW + 0.004), 2.6, (-H + H - 5.5) / 2);
    for (let k = 0; k < 5; k++) P.box('dark', 0.016, 0.8, 1.4, s * (HW + 0.004), 3.15, -H + 2 + k * 2.0);
    P.box('glass', 0.02, 0.7, 1.1, s * (HW * 0.95 + 0.01), 3.35, H - 6.6, 'glass');
    P.box('body2', 0.016, 1.95, 0.8, s * (HW + 0.004), 2.6, H - 8.0);
  }
  for (const sx of [-0.45, 0.45]) P.box('lampW', 0.34, 0.12, 0.05, sx, 2.12, H - 0.35, 'lamp');
  P.box('dark', 1.4, 2.4, 0.42, 0, 2.85, -H - 0.12);
  pantograph(P, -6.5);
  P.box('roofeq', 1.3, 0.35, 3.0, 0, 4.38, -2.5);
  couplers(P, L, 1.45);
  const bo = H - 3.6;
  bogie(P, -bo, { r: 0.46, wb: 2.6 });
  bogie(P, bo, { r: 0.46, wb: 2.6 });
  cabInterior(P, { zBack: H - 7.6, zFront: H - 4.2, dashZ: H - 4.9, dashTop: 3.0, wall: 1.3, ceil: 3.95, seatZ: H - 6.5, seatX: 0 });
  return {
    kind: 'loco',
    L,
    bogie: bo,
    parts: P,
    eye: new THREE.Vector3(0, 3.55, H - 6.7),
    lights: [new THREE.Vector3(-0.45, 2.12, H - 0.15), new THREE.Vector3(0.45, 2.12, H - 0.15)],
  };
}

/** Classic steam locomotive (smoke comes out of `smoke`). */
export function buildSteamLoco() {
  const P = new Parts();
  const L = 13;
  P.box('dark', 1.2, 0.6, 12, 0, 1.45, 0.2);
  P.box('dark', 2.7, 0.14, 11.2, 0, 1.98, 0.3);
  P.cyl('body', 0.82, 0.82, 7.6, 24, 'z', 0, 3.0, 0.8);
  for (const z of [-2.0, 0.0, 2.0, 4.0]) P.cyl('brass', 0.84, 0.84, 0.06, 24, 'z', 0, 3.0, z);
  P.cyl('dark', 0.87, 0.87, 1.2, 24, 'z', 0, 3.0, 5.2);
  P.cyl('dark', 0.78, 0.78, 0.08, 24, 'z', 0, 3.0, 5.84);
  P.cyl('brass', 0.08, 0.08, 0.1, 8, 'z', 0, 3.0, 5.92);
  P.cyl('dark', 0.25, 0.3, 0.85, 14, 'y', 0, 4.2, 5.25);
  P.cyl('dark', 0.37, 0.33, 0.14, 14, 'y', 0, 4.66, 5.25);
  P.cyl('brass', 0.36, 0.4, 0.42, 14, 'y', 0, 3.98, 1.8);
  P.add(new THREE.SphereGeometry(0.36, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 4.19, 1.8), 'brass');
  P.cyl('body', 0.34, 0.38, 0.32, 14, 'y', 0, 3.92, -0.6);
  P.add(new THREE.SphereGeometry(0.34, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 4.08, -0.6), 'body');
  P.box('body', 2.0, 1.6, 1.6, 0, 2.75, -3.6);
  // cab
  P.box('body', 2.9, 2.5, 2.4, 0, 3.1, -4.9);
  P.box('roof', 3.1, 0.12, 2.9, 0, 4.42, -4.85);
  for (const s of [-1, 1]) {
    P.box('glass', 0.02, 0.7, 0.8, s * 1.462, 3.62, -4.6, 'glass');
    P.box('stripe', 0.014, 0.06, 2.3, s * 1.458, 2.3, -4.9);
  }
  for (const sx of [-0.8, 0.8]) P.box('glass', 0.42, 0.42, 0.02, sx, 3.95, -3.69, 'glass');
  // wheels and motion
  for (const z of [-2.2, -0.4, 1.4]) {
    for (const sx of [-1.05, 1.05]) {
      P.cyl('red', 0.78, 0.78, 0.14, 24, 'x', sx, RAIL + 0.78, z);
      P.cyl('dark', 0.2, 0.2, 0.2, 10, 'x', sx * 1.03, RAIL + 0.78, z);
    }
  }
  for (const sx of [-1.16, 1.16]) {
    P.box('metal', 0.06, 0.12, 3.9, sx, RAIL + 0.78, -0.4);
    P.cyl('dark', 0.36, 0.36, 1.2, 14, 'z', sx * 1.04, 1.62, 3.7);
    P.box('metal', 0.05, 0.06, 2.1, sx * 1.04, 1.55, 2.3);
  }
  for (const z of [4.4, 5.3]) for (const sx of [-0.95, 0.95]) P.cyl('dark', 0.4, 0.4, 0.12, 14, 'x', sx, RAIL + 0.4, z);
  P.side('red', [[5.9, 0.72], [6.95, 0.72], [5.95, 1.62]], 2.4);
  P.box('red', 2.8, 0.42, 0.2, 0, 1.75, 6.0);
  for (const sx of [-0.9, 0.9]) P.cyl('metal', 0.16, 0.16, 0.4, 10, 'z', sx, 1.75, 6.25);
  P.box('dark', 0.42, 0.4, 0.35, 0, 3.95, 5.75);
  P.box('lampW', 0.28, 0.24, 0.03, 0, 3.95, 5.94, 'lamp');
  P.box('brass', 0.1, 0.3, 0.1, 0, 4.0, -3.4);
  couplers(P, L, 1.55);
  // cab interior: firebox backhead, gauges, front wall with spectacle openings
  const zf = -3.74;
  P.box('floor', 2.7, 0.04, 2.2, 0, FLOOR, -4.9, 'interior');
  for (const s of [-1, 1]) P.box('wood', 0.04, 1.3, 2.3, s * 1.38, 2.5, -4.9, 'interior');
  P.box('wood', 2.8, 1.45, 0.05, 0, FLOOR + 0.72, zf, 'interior');
  for (const [x, w] of [[0, 0.7], [1.3, 0.2], [-1.3, 0.2]]) P.box('wood', w, 0.65, 0.05, x, 3.62, zf, 'interior');
  P.box('wood', 2.8, 0.4, 0.05, 0, 4.15, zf, 'interior');
  P.box('ceiling', 2.8, 0.03, 2.3, 0, 4.32, -4.9, 'interior');
  P.box('dark', 1.6, 1.3, 0.12, 0, 2.6, zf - 0.08, 'interior');
  P.box('lampR', 0.5, 0.3, 0.03, 0, 2.3, zf - 0.15, 'lamp');
  for (const sx of [-0.35, 0.35]) P.cyl('brass', 0.12, 0.12, 0.05, 12, 'z', sx, 3.2, zf - 0.15, 'interior');
  P.box('wood', 0.5, 0.12, 0.5, 0.85, 2.4, -5.3, 'interior');
  const bo = L / 2 - 3;
  return {
    kind: 'loco',
    L,
    bogie: bo,
    parts: P,
    eye: new THREE.Vector3(0.88, 3.62, -4.6),
    lights: [new THREE.Vector3(0, 3.95, 6.05)],
    smoke: new THREE.Vector3(0, 4.8, 5.25),
  };
}

export function buildTender() {
  const P = new Parts();
  const L = 8;
  P.box('dark', 2.6, 0.3, 7.6, 0, 1.55, 0);
  P.box('body', 2.8, 1.6, 7.3, 0, 2.55, 0);
  P.box('body', 2.8, 0.32, 4.2, 0, 3.5, 1.2);
  for (const s of [-1, 1]) P.box('stripe', 0.014, 0.06, 7.0, s * 1.408, 2.3, 0);
  for (let i = 0; i < 5; i++) {
    const g = new THREE.DodecahedronGeometry(0.75, 0).scale(1.2, 0.45, 1.1).translate((i % 2) * 0.6 - 0.3, 3.55, -0.2 + i * 0.6);
    P.add(g, 'coal');
  }
  P.box('lampR', 0.25, 0.2, 0.03, 0.9, 2.9, -L / 2 + 0.33, 'lamp');
  couplers(P, L, 1.55);
  const bo = 2.5;
  bogie(P, -bo, { r: 0.42, wb: 1.8 });
  bogie(P, bo, { r: 0.42, wb: 1.8 });
  return { kind: 'tender', L, bogie: bo, parts: P };
}

/** Diesel multiple unit: cab car (cab at +z) or middle car. */
export function buildDMU({ cab = true } = {}) {
  if (!cab) {
    const c = buildCoach({ style: 'modern', L: 20 });
    return c;
  }
  const P = new Parts();
  const L = 20;
  const H = L / 2;
  const front = [[H, 1.45], [H, 2.5], ...qb([H, 2.5], [H + 0.35, 3.05], [H - 0.25, 3.62], 5)];
  const shield = qb([H - 0.25, 3.62], [H - 0.62, 4.32], [H - 1.4, 4.42], 7);
  const pts = [[-H, 1.45], ...front, ...shield, [-H, 4.42]];
  const xform = (z, y) => (1 - 0.1 * smooth(H - 1.8, H + 0.3, z)) * (1 - 0.2 * smooth(3.85, 4.42, y));
  P.side('body', pts, W, { xform });
  P.side('glass', sliver(shield.slice(0, 6), 0.02, 0.06), W, { xform, group: 'glass' });
  const windows = windowRow(P, L, { count: 6, winW: 1.4, gap: 0.8, z0: -1.4 });
  doorPair(P, H - 3.4, { color: 'body2' });
  doorPair(P, -H + 1.4, { color: 'body2' });
  for (const s of [-1, 1]) {
    P.box('stripe', 0.014, 0.3, L - 1.2, s * (HW + 0.004), 2.38, -0.4);
    P.box('glass', 0.02, 0.65, 0.8, s * (HW * 0.96 + 0.01), 3.35, H - 1.4, 'glass');
  }
  for (const sx of [-0.85, 0.85]) {
    P.box('lampW', 0.32, 0.16, 0.04, sx, 2.32, H + 0.06, 'lamp');
    P.box('lampR', 0.16, 0.12, 0.04, sx * 1.15, 2.62, H + 0.03, 'lamp');
  }
  P.box('stripe', W - 0.2, 0.3, 0.02, 0, 2.05, H + 0.02);
  P.box('dark', 2.5, 0.3, 0.4, 0, 1.35, H - 0.05);
  P.box('dark', 1.4, 2.45, 0.42, 0, 2.95, -H - 0.12);
  P.box('roofeq', 1.6, 0.34, 2.6, 0, 4.58, -3);
  P.box('dark', 0.3, 0.5, 0.3, 0.7, 4.65, 1.5);
  P.box('frame', 2.7, 0.3, L - 7, 0, 1.33, 0);
  P.box('dark', 2.0, 0.65, 3.4, 0, 1.15, 0.5);
  P.box('dark', 1.2, 0.5, 1.6, -0.5, 1.2, -3.2);
  couplers(P, L);
  const bo = H - 3;
  bogie(P, -bo);
  bogie(P, bo);
  const seats = interior(P, L, { windows, winW: 1.4, zMin: -H + 2.2, zMax: H - 4.2 });
  cabInterior(P, { zBack: H - 2.4, zFront: H - 0.2, dashZ: H - 0.55, dashTop: 2.9, seatZ: H - 1.6 });
  return {
    kind: 'cab',
    L,
    bogie: bo,
    parts: P,
    seats,
    eye: new THREE.Vector3(0.55, 3.36, H - 1.72),
    lights: [new THREE.Vector3(-0.85, 2.32, H + 0.2), new THREE.Vector3(0.85, 2.32, H + 0.2)],
  };
}

/* ================================================================== */
/* Metro / electric multiple unit                                     */
/* ================================================================== */
/**
 * Light metro car (third rail) or suburban EMU car (pantograph on the cab cars).
 * cab: true -> driving car with a rounded nose at +z.
 */
export function buildMetroCar({ cab = true, panto = false } = {}) {
  const P = new Parts();
  const L = 19.5;
  const H = L / 2;
  const bottom = 1.3;
  const crown = 4.12;
  // plan and roof rounding: narrower towards the roof, nose tapers in plan
  const roofRound = (y) => 1 - 0.2 * smooth(3.55, crown, y);
  if (cab) {
    const nose = [[H, bottom], [H + 0.05, 2.3], ...qb([H + 0.05, 2.3], [H + 0.28, 2.9], [H - 0.15, 3.5], 6)];
    const shield = qb([H - 0.15, 3.5], [H - 0.5, 4.08], [H - 1.5, crown], 7);
    const pts = [[-H, bottom], ...nose, ...shield, [-H, crown]];
    const xform = (z, y, u) => {
      let f = roofRound(y) * (1 - 0.1 * smooth(H - 1.8, H + 0.3, z));
      // round off the front corners in plan
      const k = smooth(H - 0.9, H + 0.3, z);
      f *= 1 - 0.07 * k * Math.abs(u) ** 6;
      return f;
    };
    P.sideSteps('body', pts, W - 0.1, 1, { xform });
    P.sideSteps('glass', sliver(shield.slice(0, 6), 0.02, 0.06), W - 0.1, 1, { xform: (z, y, u) => xform(z, y, u) * 0.985, group: 'glass' });
    // destination display above the windscreen, lights, coupler fairing
    P.box('black', 1.5, 0.26, 0.04, 0, 3.86, H - 0.66, 'paint');
    P.box('lampY', 1.3, 0.16, 0.02, 0, 3.86, H - 0.63, 'lamp');
    for (const sx of [-0.92, 0.92]) {
      P.rbox('lampW', 0.36, 0.16, 0.06, sx, 2.28, H + 0.04, 0.05, 'lamp');
      P.rbox('lampR', 0.2, 0.12, 0.06, sx * 1.12, 2.55, H + 0.0, 0.04, 'lamp');
    }
    P.box('stripe', W - 0.3, 0.26, 0.02, 0, 1.95, H + 0.06);
    P.rbox('dark', 2.3, 0.4, 0.5, 0, 1.35, H - 0.1, 0.12);
    for (const s of [-1, 1]) P.box('glass', 0.02, 0.62, 0.7, s * (HW - 0.05 + 0.01), 3.18, H - 1.5, 'glass');
  } else {
    const sec = coachSection(bottom, 3.55, crown, [1.24, 3.9]).map(([x, y]) => [x * (W - 0.1) / W, y]);
    P.section('body', sec, L - 0.3);
    P.box('dark', 1.4, 2.45, 0.42, 0, 2.9, H + 0.12);
  }
  P.box('dark', 1.4, 2.45, 0.42, 0, 2.9, -H - 0.12);
  // doors: three double-leaf doors per side, windows between them
  const doors = cab ? [-H + 2.2, -1.2, H - 4.4] : [-H + 2.6, 0, H - 2.6];
  for (const z of doors) {
    for (const s of [-1, 1]) {
      const x = s * (HW - 0.05);
      P.box('body2', 0.02, 2.0, 1.5, x + s * 0.004, 2.42, z);
      for (const dz of [-0.36, 0.36]) P.box('glass', 0.024, 0.95, 0.5, x + s * 0.012, 2.95, z + dz, 'window');
      P.box('dark', 0.026, 2.0, 0.03, x + s * 0.014, 2.42, z);
    }
  }
  const zMin = cab ? -H + 0.6 : -H + 0.6;
  const zMax = cab ? H - 2.6 : H - 0.6;
  const win = [];
  const edges = [zMin, ...doors.flatMap((z) => [z - 0.95, z + 0.95]), zMax].sort((a, b) => a - b);
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i];
    const b = edges[i + 1];
    const n = Math.max(0, Math.round((b - a) / 2.0));
    for (let k = 0; k < n; k++) win.push(a + ((k + 0.5) * (b - a)) / n);
  }
  const winW = 1.55;
  windowRow(P, L, { count: win.length, winW, gap: 0, y: 2.98, h: 0.95, x: HW - 0.05, frame: 'black', at: win });
  for (const s of [-1, 1]) {
    P.box('stripe', 0.014, 0.18, L - 0.6, s * (HW - 0.05 + 0.007), 2.2, 0);
    P.box('stripe', 0.014, 0.06, L - 0.6, s * (HW - 0.05 + 0.007), 3.62, 0);
  }
  // roof: air conditioners, pantograph (EMU)
  for (const z of [-H / 2, H / 2]) P.rbox('roofeq', 1.7, 0.32, 2.6, 0, crown + 0.06, cab ? z - 1 : z, 0.12);
  if (panto && cab) pantograph(P, -H + 4.5);
  // underframe, skirts, bogies, third-rail shoes
  P.box('frame', 2.6, 0.28, L - 6.5, 0, 1.26, 0);
  for (const z of [-3, 3]) P.rbox('dark', 2.2, 0.55, 2.4, 0, 1.12, z, 0.08);
  for (const s of [-1, 1]) P.box('body2', 0.03, 0.32, L - 7, s * 1.36, 1.2, 0);
  const bo = H - 3.1;
  bogie(P, -bo, { r: 0.42, wb: 2.2 });
  bogie(P, bo, { r: 0.42, wb: 2.2 });
  if (!panto) for (const z of [-bo, bo]) P.box('dark', 0.5, 0.08, 0.35, 1.35, RAIL + 0.08, z);
  const seats = interior(P, L, { windows: win, winW, zMin, zMax, sillY: 2.5, topY: 3.46, ceilY: 3.9, wall: 1.36, seatPitch: 1.15 });
  const out = { kind: cab ? 'cab' : 'coach', L, bogie: bo, parts: P, seats };
  if (cab) {
    cabInterior(P, { zBack: H - 2.4, zFront: H - 0.25, dashZ: H - 0.6, dashTop: 2.85, wall: 1.3, ceil: 3.95, seatZ: H - 1.6, seatX: 0.5 });
    out.eye = new THREE.Vector3(0.5, 3.3, H - 1.72);
    out.lights = [new THREE.Vector3(-0.92, 2.28, H + 0.2), new THREE.Vector3(0.92, 2.28, H + 0.2)];
  }
  return out;
}

/* ================================================================== */
/* Freight wagons                                                     */
/* ================================================================== */
export function buildWagon(type) {
  const P = new Parts();
  const L = 14;
  P.box('frame', 2.7, 0.3, L, 0, 1.55, 0);
  buffers(P, L, 1.62, 'dark');
  if (type === 'box') {
    P.box('cargo', 2.9, 2.6, L - 0.2, 0, 3.0, 0);
    P.section('roof', [[-1.5, 4.28], [1.5, 4.28], [1.2, 4.45], [0, 4.52], [-1.2, 4.45]], L - 0.1);
    for (const s of [-1, 1]) {
      for (let z = -L / 2 + 0.6; z < L / 2 - 0.4; z += 1.0) if (Math.abs(z) > 1.5) P.box('cargo2', 0.04, 2.5, 0.08, s * 1.47, 3.0, z);
      P.box('cargo2', 0.06, 2.35, 2.8, s * 1.48, 2.95, 0);
      P.box('dark', 0.08, 0.08, 6.2, s * 1.5, 4.18, 0);
    }
  } else if (type === 'tank') {
    P.cyl('cargo', 1.3, 1.3, L - 2.2, 24, 'z', 0, 3.05, 0);
    for (const s of [-1, 1]) {
      P.add(new THREE.SphereGeometry(1.3, 24, 12).scale(1, 1, 0.35).translate(0, 3.05, s * (L / 2 - 1.1)), 'cargo');
      P.box('dark', 2.2, 0.55, 0.5, 0, 1.95, s * (L / 2 - 2.6));
      P.box('dark', 0.25, 0.05, L - 2, s * 1.4, 2.0, 0);
      P.beam('metal', [s * 1.36, 2.85, -L / 2 + 1.5], [s * 1.36, 2.85, L / 2 - 1.5], 0.04);
    }
    P.cyl('cargo2', 0.42, 0.42, 0.45, 14, 'y', 0, 4.45, 0);
    P.box('dark', 1.6, 0.05, 1.4, 0, 4.36, 0);
    P.box('metal', 0.5, 2.6, 0.05, 1.3, 3.1, 0.9);
  } else {
    // flat wagon with a 40 ft container
    P.box('dark', 2.8, 0.2, L, 0, 1.8, 0);
    P.box('cargo', 2.6, 2.6, 12.2, 0, 3.2, 0);
    for (const s of [-1, 1]) {
      for (let z = -5.9; z <= 5.9; z += 0.4) P.box('cargo2', 0.04, 2.45, 0.12, s * 1.31, 3.2, z);
      P.box('cargo2', 2.5, 2.45, 0.05, 0, 3.2, s * 6.12);
      for (const sx of [-0.4, 0.4]) P.box('metal', 0.05, 2.4, 0.05, sx, 3.2, s * 6.16);
    }
  }
  couplers(P, L, 1.5);
  const bo = L / 2 - 2.4;
  bogie(P, -bo, { r: 0.42, wb: 1.8 });
  bogie(P, bo, { r: 0.42, wb: 1.8 });
  return { kind: 'wagon', L, bogie: bo, parts: P };
}

/* ---------- car object ---------- */
const geoCache = new WeakMap();
export function makeCarMesh(def, palette, train) {
  let byPal = geoCache.get(def);
  if (!byPal) geoCache.set(def, (byPal = new Map()));
  const key = JSON.stringify(palette);
  let geos = byPal.get(key);
  if (!geos) byPal.set(key, (geos = def.parts.build(palette)));
  const obj = new THREE.Group();
  for (const [group, geo] of Object.entries(geos)) {
    const mesh = new THREE.Mesh(geo, carMats[group]);
    mesh.castShadow = group === 'paint' || group === 'interior';
    mesh.receiveShadow = group !== 'lamp';
    mesh.userData.train = train;
    obj.add(mesh);
  }
  return obj;
}
