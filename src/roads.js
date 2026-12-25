import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Parts } from './rollingstock.js';
import { sweep, smooth, mulberry32, PathField, toNonIndexed } from './track.js';

const LANE_W = 3.6;

/* ------------------------------------------------------------------ */
/* Road surface                                                        */
/* ------------------------------------------------------------------ */
function roadTexture(lanes = 1) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8a8478';
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = lanes > 1 ? '#3d3f43' : '#45474b';
  g.fillRect(24, 0, 208, 512);
  const rng = mulberry32(5 + lanes);
  for (let i = 0; i < 2600; i++) {
    const v = 50 + rng() * 40;
    g.fillStyle = `rgba(${v},${v},${v + 4},0.35)`;
    g.fillRect(24 + rng() * 208, rng() * 512, 2, 2);
  }
  // tyre tracks: slightly darker bands in the middle of every lane
  for (let k = 0; k < lanes * 2; k++) {
    const x0 = 24 + (208 / (lanes * 2)) * (k + 0.5);
    for (const dx of [-14, 14]) {
      g.fillStyle = 'rgba(20,20,24,0.12)';
      g.fillRect(x0 + dx - 5, 0, 10, 512);
    }
  }
  g.fillStyle = '#e8e6df';
  g.fillRect(34, 0, 5, 512);
  g.fillRect(217, 0, 5, 512);
  if (lanes > 1) {
    // dashed lane lines, solid yellow pair at the median
    for (const f of [0.25, 0.75]) g.fillRect(24 + 208 * f - 2, 0, 5, 170);
    g.fillStyle = '#e8c23a';
    g.fillRect(122, 0, 4, 512);
    g.fillRect(130, 0, 4, 512);
  } else g.fillRect(125, 0, 6, 190);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/* ------------------------------------------------------------------ */
/* Vehicles (local +z forward, ground at y = 0)                        */
/* Bodies are extruded side profiles, tapered towards the roof and the */
/* ends, with wheel arches cut out; normals are smoothed in Parts.     */
/* ------------------------------------------------------------------ */
function qb(p0, p1, p2, n = 4) {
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

/** Bottom edge of a body from rear to front with semicircular arches over the wheels. */
function sillWithArches(zr, zf, y, axles, R) {
  const out = [[zr, y]];
  for (const c of axles) {
    for (let i = 0; i <= 8; i++) {
      const a = Math.PI - (i / 8) * Math.PI;
      out.push([c + Math.cos(a) * R, Math.max(y, 0.04 + R * 0.86 + Math.sin(a) * R) - (i === 0 || i === 8 ? Math.max(0, 0.04 + R * 0.86 - y) : 0)]);
    }
  }
  out.push([zf, y]);
  return out;
}

function wheels(P, track, base, r = 0.33, w = 0.22) {
  for (const z of base) {
    for (const sx of [-1, 1]) {
      P.cyl(0x1b1b1d, r, r, w, 20, 'x', sx * track, r, z);
      P.cyl(0xb4b9bf, r * 0.6, r * 0.6, w + 0.02, 16, 'x', sx * track, r, z);
      P.cyl(0x4a4d52, r * 0.2, r * 0.2, w + 0.04, 10, 'x', sx * track, r, z);
    }
  }
}

const CAR_KINDS = {
  //       length width sill  belt  roof  hood  wind-base roof-front roof-back rear-glass-base trunk
  sedan: { L: 4.5, W: 1.78, sill: 0.3, belt: 0.93, roof: 1.43, hood: 0.8, ws: 0.95, rf: 0.28, rb: -0.82, rg: -1.45, trunk: true, r: 0.32 },
  hatch: { L: 3.9, W: 1.7, sill: 0.3, belt: 0.92, roof: 1.47, hood: 0.82, ws: 0.82, rf: 0.18, rb: -1.5, rg: -1.84, trunk: false, r: 0.3 },
  suv: { L: 4.65, W: 1.88, sill: 0.42, belt: 1.1, roof: 1.76, hood: 1.02, ws: 1.02, rf: 0.42, rb: -2.0, rg: -2.17, trunk: false, r: 0.37 },
};

function buildCar(kind = 'sedan', taxi = false) {
  const K = CAR_KINDS[kind];
  const P = new Parts();
  const H = K.L / 2;
  const hw = K.W / 2;
  const ax = [-H + 0.82, H - 0.88].map((z) => z * (kind === 'hatch' ? 0.96 : 1));
  const taper = (z, y) => (1 - 0.17 * smooth(K.belt - 0.05, K.roof, y)) * (1 - 0.09 * smooth(H - 0.45, H + 0.05, Math.abs(z))) * (1 - 0.04 * smooth(K.sill + 0.15, K.sill - 0.02, y));
  const lower = [
    ...sillWithArches(-H + 0.18, H - 0.22, K.sill, ax, K.r + 0.07),
    ...qb([H - 0.22, K.sill], [H + 0.03, K.sill + 0.02], [H, K.sill + 0.26]),
    ...qb([H, K.sill + 0.26], [H - 0.01, K.hood - 0.04], [H - 0.32, K.hood]),
    [K.ws, K.belt],
    [K.rg, K.belt + 0.02],
  ];
  if (K.trunk) lower.push([-H + 0.2, K.belt - 0.03], ...qb([-H + 0.2, K.belt - 0.03], [-H - 0.03, K.belt - 0.05], [-H, K.belt - 0.32]));
  else lower.push(...qb([K.rg, K.belt + 0.02], [-H - 0.02, K.belt], [-H, K.belt - 0.3]));
  lower.push(...qb([-H, K.sill + 0.25], [-H + 0.02, K.sill], [-H + 0.18, K.sill]).slice(0, -1));
  P.side('white', lower, K.W, { xform: taper, group: 'body' });
  // greenhouse (glass) and roof panel
  const gh = [[K.ws, K.belt - 0.01], [K.rf, K.roof - 0.06], [K.rb, K.roof - 0.05], [K.rg, K.belt + 0.01]];
  P.side(0x1a222a, gh, K.W - 0.06, { xform: taper, group: 'glass' });
  const cap = [[K.rf + 0.08, K.roof - 0.1], [K.rf - 0.04, K.roof], [K.rb + 0.06, K.roof + 0.005], [K.rb - 0.03, K.roof - 0.1]];
  P.side('white', cap, K.W - 0.02, { xform: taper, group: 'body' });
  // pillars
  for (const s of [-1, 1]) {
    const xb = s * hw * taper(0, K.belt) * 0.985;
    const xt = s * hw * taper(0, K.roof - 0.05) * 0.985;
    P.beam('white', [xb, K.belt, K.ws], [xt, K.roof - 0.05, K.rf], 0.07, 'body');
    P.beam('white', [xb, K.belt, K.rg], [xt, K.roof - 0.05, K.rb], kind === 'sedan' ? 0.09 : 0.14, 'body');
    const zb = kind === 'hatch' ? -0.45 : (K.ws + K.rg) / 2 - 0.05;
    P.box('white', 0.06, K.roof - K.belt - 0.06, 0.11, s * hw * taper(0, (K.roof + K.belt) / 2) * 0.99, (K.roof + K.belt) / 2, zb, 'body');
    // mirrors, door seams, black sill trim
    P.rbox('white', 0.1, 0.11, 0.2, s * (hw + 0.06), K.belt + 0.06, K.ws - 0.12, 0.04, 'body');
    P.box(0x141618, 0.01, K.belt - K.sill - 0.15, 0.012, s * hw * 0.995, (K.belt + K.sill) / 2 + 0.05, zb);
    P.box(0x222428, 0.03, 0.1, ax[1] - ax[0] - 1.0, s * hw * 0.955, K.sill + 0.04, (ax[0] + ax[1]) / 2);
    P.box(0x8a8f96, 0.02, 0.025, 0.16, s * hw * 0.99, K.belt - 0.12, zb + 0.35);
  }
  // front: grille, lamps, plate; rear: lamps, plate
  P.rbox(0x16181b, K.W * 0.42, 0.13, 0.06, 0, K.sill + 0.26, H - 0.01, 0.04);
  P.box(0xf2f2f2, 0.46, 0.12, 0.02, 0, K.sill + 0.1, H + 0.0);
  P.box(0xf2f2f2, 0.46, 0.12, 0.02, 0, K.sill + 0.34, -H - 0.0);
  for (const sx of [-1, 1]) {
    P.rbox(0xfff6d8, 0.34, 0.11, 0.08, sx * hw * 0.68, K.hood - 0.1, H - 0.06, 0.04, 'lamp');
    P.rbox(0xff2a1a, 0.3, 0.12, 0.08, sx * hw * 0.72, K.belt - 0.12, -H + 0.04, 0.04, 'lamp');
  }
  wheels(P, hw - 0.12, ax, K.r, 0.22);
  if (taxi) {
    P.rbox(0xffffff, 0.68, 0.22, 0.3, 0, K.roof + 0.11, (K.rf + K.rb) / 2, 0.06);
    P.box(0x0a6c69, 0.7, 0.08, 0.32, 0, K.roof + 0.05, (K.rf + K.rb) / 2);
    for (const s of [-1, 1]) P.box(0x0a6c69, 0.012, 0.1, K.L * 0.6, s * hw * 1.0, K.belt - 0.2, 0);
  }
  if (kind === 'suv') for (const s of [-1, 1]) P.box(0x2a2c30, 0.05, 0.05, 1.8, s * hw * 0.7, K.roof + 0.05, (K.rf + K.rb) / 2);
  return { L: K.L, parts: P };
}

function buildBus() {
  const P = new Parts();
  const H = 5.5;
  const ax = [-3.3, 3.5];
  const prof = [
    ...sillWithArches(-H + 0.15, H - 0.15, 0.38, ax, 0.62),
    ...qb([H - 0.15, 0.38], [H + 0.05, 0.4], [H + 0.04, 0.75]),
    [H + 0.02, 1.35],
    [H - 0.12, 2.85],
    ...qb([H - 0.12, 2.85], [H - 0.2, 3.2], [H - 0.6, 3.22], 5),
    [-H + 0.5, 3.22],
    ...qb([-H + 0.5, 3.22], [-H + 0.02, 3.2], [-H, 2.8], 5),
    [-H, 0.6],
    ...qb([-H, 0.6], [-H + 0.02, 0.38], [-H + 0.15, 0.38]).slice(0, -1),
  ];
  const taper = (z, y) => (1 - 0.07 * smooth(2.75, 3.22, y)) * (1 - 0.06 * smooth(H - 0.55, H + 0.05, Math.abs(z)));
  P.side('white', prof, 2.5, { xform: taper, group: 'body' });
  for (const s of [-1, 1]) {
    // window band with dark pillars, a white skirt line
    P.box(0x18212a, 0.03, 1.05, 8.9, s * 1.252, 2.32, -0.55, 'glass');
    for (let z = -4.8; z <= 3.8; z += 1.45) P.box(0x101418, 0.035, 1.05, 0.08, s * 1.256, 2.32, z);
    P.box(0xf4f4f4, 0.02, 0.16, 10.4, s * 1.256, 1.6, 0);
    P.rbox(0x222428, 0.06, 0.5, 0.06, s * 1.38, 2.75, H - 0.3, 0.02);
    P.beam(0x222428, [s * 1.25, 3.05, H - 0.4], [s * 1.38, 3.0, H - 0.3], 0.04);
  }
  P.box(0x16202a, 0.03, 2.05, 1.1, 1.253, 1.5, H - 1.2, 'glass'); // front door
  P.box(0x16202a, 0.03, 2.05, 1.1, 1.253, 1.5, 0.4, 'glass'); // middle door
  const rake = Math.atan2(0.14, 1.5);
  P.add(new THREE.BoxGeometry(2.28, 1.45, 0.03).rotateX(-rake).translate(0, 2.12, H - 0.02), 0x18212a, 'glass');
  P.box(0x18212a, 2.2, 0.85, 0.03, 0, 2.4, -H - 0.005, 'glass');
  P.box(0x111111, 1.9, 0.26, 0.04, 0, 3.0, H - 0.1);
  P.box(0xffa62b, 1.7, 0.16, 0.02, 0, 3.0, H - 0.07, 'lamp');
  P.rbox(0xe6e6e6, 1.6, 0.32, 2.6, 0, 3.32, -1.0, 0.1);
  for (const sx of [-0.92, 0.92]) {
    P.rbox(0xfff6d8, 0.3, 0.16, 0.06, sx, 0.78, H + 0.02, 0.04, 'lamp');
    P.rbox(0xff2a1a, 0.2, 0.4, 0.06, sx, 1.05, -H - 0.02, 0.04, 'lamp');
  }
  P.rbox(0x222428, 2.45, 0.28, 0.12, 0, 0.5, H + 0.02, 0.05);
  P.rbox(0x222428, 2.45, 0.28, 0.12, 0, 0.5, -H - 0.02, 0.05);
  wheels(P, 1.0, ax, 0.5, 0.3);
  return { L: 11, parts: P };
}

function buildTruck() {
  const P = new Parts();
  // cab: rounded profile from z = 1.8 to 4.0
  const cab = [[1.8, 0.75], [3.95, 0.75], ...qb([3.95, 0.75], [4.08, 0.8], [4.05, 1.3]), [3.98, 1.65], [3.78, 2.55], ...qb([3.78, 2.55], [3.72, 2.82], [3.45, 2.84]), [1.8, 2.84]];
  const taper = (z, y) => (1 - 0.08 * smooth(2.3, 2.84, y)) * (1 - 0.05 * smooth(3.6, 4.08, z));
  P.side('white', cab, 2.4, { xform: taper, group: 'body' });
  const rake = Math.atan2(0.2, 0.9);
  P.add(new THREE.BoxGeometry(2.1, 0.86, 0.03).rotateX(-rake).translate(0, 2.1, 3.9), 0x18212a, 'glass');
  for (const s of [-1, 1]) {
    P.box(0x18212a, 0.03, 0.72, 1.0, s * 1.19, 2.05, 3.0, 'glass');
    P.rbox(0x222428, 0.06, 0.45, 0.06, s * 1.32, 2.2, 3.6, 0.02);
    P.box(0x2b2b2b, 0.5, 0.06, 0.8, s * 1.0, 0.98, 2.95); // step
    P.cyl(0xb4b9bf, 0.26, 0.26, 0.9, 14, 'z', s * 0.95, 0.85, 0.6); // fuel tank
    for (const z of [-2.6, -1.4, 2.8]) P.rbox(0x1a1a1a, 0.34, 0.08, 1.0, s * 1.02, 1.05, z, 0.03); // mud guards
  }
  P.rbox(0x16181b, 1.5, 0.35, 0.05, 0, 1.15, 4.06, 0.05);
  for (const sx of [-0.9, 0.9]) {
    P.rbox(0xfff6d8, 0.3, 0.16, 0.06, sx, 1.0, 4.05, 0.04, 'lamp');
    P.rbox(0xff2a1a, 0.2, 0.3, 0.05, sx, 1.0, -3.95, 0.03, 'lamp');
  }
  P.box(0x2b2b2b, 1.9, 0.3, 8, 0, 0.7, 0);
  // cargo box with rounded edges and ribs
  P.rbox(0xdcd7cc, 2.5, 2.6, 5.7, 0, 2.25, -1.05, 0.08);
  for (const s of [-1, 1]) for (let z = -3.6; z <= 1.6; z += 0.75) P.box(0xbdb7ab, 0.03, 2.5, 0.06, s * 1.255, 2.25, z);
  P.box(0x9e988c, 2.3, 2.4, 0.02, 0, 2.25, -3.91);
  wheels(P, 0.95, [-2.6, -1.4, 2.8], 0.48, 0.3);
  return { L: 8, parts: P };
}

/** Open electric tourist buggy ("xe điện"). */
function buildBuggy() {
  const P = new Parts();
  P.rbox('white', 1.4, 0.5, 4.2, 0, 0.62, 0, 0.12, 'body');
  P.rbox('white', 1.46, 0.1, 4.3, 0, 2.15, -0.1, 0.05, 'body');
  for (const z of [-1.95, 1.0]) for (const sx of [-0.64, 0.64]) P.cyl(0xdddddd, 0.035, 0.035, 1.3, 8, 'y', sx, 1.5, z);
  P.add(new THREE.BoxGeometry(1.3, 0.75, 0.03).rotateX(-0.25).translate(0, 1.45, 1.38), 0x18212a, 'glass');
  for (const z of [-1.4, -0.4, 0.6]) {
    P.rbox(0x6b4a2f, 1.2, 0.12, 0.5, 0, 0.98, z, 0.04);
    P.rbox(0x6b4a2f, 1.2, 0.45, 0.08, 0, 1.25, z - 0.25, 0.03);
  }
  for (const sx of [-0.5, 0.5]) {
    P.rbox(0xfff6d8, 0.2, 0.12, 0.05, sx, 0.75, 2.11, 0.03, 'lamp');
    P.rbox(0xff2a1a, 0.18, 0.1, 0.05, sx, 0.75, -2.11, 0.03, 'lamp');
  }
  wheels(P, 0.62, [-1.4, 1.4], 0.26, 0.18);
  return { L: 4.2, parts: P };
}

/** Scooter with its rider (the most common vehicle on a Vietnamese street). */
function buildMoto(shirt, helmet, trousers) {
  const P = new Parts();
  for (const z of [-0.62, 0.66]) {
    P.cyl(0x1b1b1d, 0.27, 0.27, 0.1, 18, 'x', 0, 0.27, z);
    P.cyl(0xb4b9bf, 0.15, 0.15, 0.11, 12, 'x', 0, 0.27, z);
  }
  // body: floorboard, rear cowl, front shield, steering column
  P.rbox('white', 0.34, 0.12, 0.6, 0, 0.4, 0.05, 0.05, 'body');
  P.add(new THREE.SphereGeometry(0.3, 14, 10).scale(0.62, 0.85, 1.55).translate(0, 0.62, -0.38), 'white', 'body');
  P.add(new THREE.BoxGeometry(0.4, 0.75, 0.12).rotateX(-0.25).translate(0, 0.8, 0.5), 'white', 'body');
  P.rbox('white', 0.2, 0.18, 0.5, 0, 0.42, 0.62, 0.06, 'body');
  P.rbox(0x1b1b1d, 0.3, 0.1, 0.62, 0, 0.88, -0.28, 0.05);
  P.cyl(0x2b2b2b, 0.03, 0.03, 0.62, 8, 'x', 0, 1.13, 0.48);
  P.rbox('white', 0.3, 0.14, 0.14, 0, 1.12, 0.5, 0.05, 'body');
  P.rbox(0xfff6d8, 0.13, 0.08, 0.04, 0, 1.12, 0.58, 0.02, 'lamp');
  P.rbox(0xff2a1a, 0.12, 0.06, 0.04, 0, 0.74, -0.73, 0.02, 'lamp');
  for (const s of [-1, 1]) P.beam(0x2b2b2b, [s * 0.18, 1.14, 0.5], [s * 0.21, 1.32, 0.42], 0.02);
  // rider
  for (const s of [-1, 1]) {
    P.beam(trousers, [s * 0.13, 0.98, -0.3], [s * 0.15, 0.95, 0.08], 0.14);
    P.beam(trousers, [s * 0.15, 0.95, 0.08], [s * 0.14, 0.5, 0.18], 0.11);
    P.rbox(0x2a2a2a, 0.1, 0.07, 0.22, s * 0.14, 0.48, 0.24, 0.03);
    P.beam(shirt, [s * 0.2, 1.48, -0.18], [s * 0.22, 1.24, 0.14], 0.085);
    P.beam(shirt, [s * 0.22, 1.24, 0.14], [s * 0.26, 1.15, 0.42], 0.075);
  }
  P.add(new THREE.CapsuleGeometry(0.17, 0.32, 4, 10).scale(1.1, 1, 0.75).rotateX(0.3).translate(0, 1.3, -0.2), shirt);
  P.sphere(0xd7a57e, 0.1, 0, 1.6, -0.12, { seg: 12 });
  P.sphere(helmet, 0.135, 0, 1.68, -0.15, { sx: 1, sy: 0.9, sz: 1.1, seg: 14 });
  P.box(0x1a1a1a, 0.18, 0.05, 0.02, 0, 1.64, -0.01);
  return { L: 1.9, parts: P };
}

const TYPES = {
  car: { build: () => buildCar('sedan'), vmax: [12, 16], colors: [0xf4f4f4, 0x1b1d22, 0xb8bcc2, 0x9e1b1b, 0x1f4f8f, 0x6a6f75, 0xe9e3d6] },
  hatch: { build: () => buildCar('hatch'), vmax: [11, 15], colors: [0xd23c2c, 0xf4f4f4, 0x3a7bd5, 0xf2c14e, 0x7d8a96] },
  suv: { build: () => buildCar('suv'), vmax: [12, 16], colors: [0x1b1d22, 0xf4f4f4, 0x5c6b73, 0x7a2e2e, 0x3d5a40] },
  taxi: { build: () => buildCar('sedan', true), vmax: [13, 16], colors: [0x22b8b0] },
  bus: { build: buildBus, vmax: [10, 12], colors: [0x1f8a4c, 0xf2b705, 0xe8e8e8, 0x2c6fbf] },
  truck: { build: buildTruck, vmax: [9, 12], colors: [0x2c6fbf, 0xd9d9d9, 0xc0392b, 0x2e8b57] },
  buggy: { build: buildBuggy, vmax: [6, 8], colors: [0xf4f4f4, 0x2e9b5b] },
  moto: { build: () => buildMoto(0xf2f2f2, 0xc0392b, 0x2b3a55), vmax: [9, 12], colors: [0xc0392b, 0x1b1d22, 0xf4f4f4, 0x2c6fbf, 0x8e8e8e], edge: 0.9 },
  moto2: { build: () => buildMoto(0x3b6fb6, 0xf2c14e, 0x3a3a3a), vmax: [9, 12], colors: [0xe9e3d6, 0x9e1b1b, 0x1f4f8f, 0x2e8b57], edge: 0.9 },
};
const MIX_STREET = [['car', 0.2], ['hatch', 0.1], ['suv', 0.08], ['taxi', 0.12], ['bus', 0.07], ['truck', 0.07], ['buggy', 0.06], ['moto', 0.15], ['moto2', 0.15]];
const MIX_EXPRESS = [['car', 0.3], ['hatch', 0.08], ['suv', 0.16], ['taxi', 0.1], ['bus', 0.12], ['truck', 0.24]];

const vehMats = {
  body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.5 }),
  paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.7 }),
  lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
export const vehicleMaterials = vehMats;

/* ------------------------------------------------------------------ */
export class Roads {
  constructor(scene, world) {
    this.world = world;
    this.time = 0;
    const rng = mulberry32(777);
    const texs = {};
    const concrete = new THREE.MeshStandardMaterial({ color: 0xb3aea4, roughness: 0.9, side: THREE.DoubleSide });
    const structGeos = [];
    const pierGeos = [];

    for (const road of world.roads) {
      const hw = road.half;
      const tex = (texs[road.lanes] ||= roadTexture(road.lanes));
      const roadMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const geo = sweep(road.path, { closed: road.closed, step: 2, uvLength: 12 }, (s) => {
        const y = road.y(s);
        return [[-hw - 1.2, y - 0.7], [-hw, y], [hw, y], [hw + 1.2, y - 0.7]];
      });
      // remap u so the skirts use the gravel border of the texture
      const u0 = 1.2 / (2 * hw + 2.4);
      const uw = (2 * hw) / (2 * hw + 2.4);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        uv.setX(i, u < 0.01 ? 0 : u > 0.99 ? 1 : 0.094 + ((u - u0) / uw) * 0.812);
      }
      const mesh = new THREE.Mesh(geo, roadMat);
      mesh.receiveShadow = true;
      mesh.name = 'road';
      scene.add(mesh);
      this.buildStructure(road, structGeos, pierGeos);
    }
    for (const [geos, cast] of [[structGeos, true], [pierGeos, true]]) {
      if (!geos.length) continue;
      const m = new THREE.Mesh(mergeGeometries(toNonIndexed(geos)), concrete);
      m.castShadow = cast;
      m.receiveShadow = true;
      scene.add(m);
    }

    this.crossings = world.crossings;
    this.buildCrossings(scene);

    /* vehicles */
    this.vehicles = [];
    const byType = {};
    for (const road of world.roads) {
      if (!road.traffic) continue;
      const express = road.base > 0;
      const mix = express ? MIX_EXPRESS : MIX_STREET;
      const n = Math.round((road.path.length / (express ? 70 : 75)) * road.lanes);
      for (let i = 0; i < n; i++) {
        let r = rng();
        let type = 'car';
        for (const [k, p] of mix) {
          if (r < p) {
            type = k;
            break;
          }
          r -= p;
        }
        const T = TYPES[type];
        (byType[type] ||= []).push(this.vehicles.length);
        const dir = i % 2 === 0 ? 1 : -1;
        // heavy vehicles keep to the outer lane
        const lane = road.lanes > 1 ? (type === 'bus' || type === 'truck' ? 0 : Math.floor(rng() * road.lanes)) : 0;
        this.vehicles.push({
          type,
          road,
          dir,
          lane,
          s: (i / n) * road.path.length + rng() * 20,
          v: 0,
          vmax: (T.vmax[0] + rng() * (T.vmax[1] - T.vmax[0])) * (express ? 1.6 - lane * 0.08 : 1),
          color: T.colors[Math.floor(rng() * T.colors.length)],
          edge: T.edge || 0,
          L: 0,
          stopped: false,
        });
      }
    }
    this.meshes = [];
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    for (const [type, idxs] of Object.entries(byType)) {
      const def = TYPES[type].build();
      const geos = def.parts.build({});
      const list = [];
      for (const [group, geo] of Object.entries(geos)) {
        const im = new THREE.InstancedMesh(geo, vehMats[group], idxs.length);
        im.frustumCulled = false;
        im.castShadow = group === 'body' || group === 'paint';
        im.receiveShadow = group !== 'lamp';
        if (group === 'body') idxs.forEach((vi, k) => im.setColorAt(k, col.set(this.vehicles[vi].color)));
        idxs.forEach((vi, k) => im.setMatrixAt(k, m));
        scene.add(im);
        list.push(im);
      }
      idxs.forEach((vi, k) => {
        this.vehicles[vi].L = def.L;
        this.vehicles[vi].inst = k;
        this.vehicles[vi].meshes = list;
      });
      this.meshes.push(...list);
    }
    this._p = { x: 0, z: 0 };
    this._t = { x: 0, z: 0 };
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._v = new THREE.Vector3();
    this._one = new THREE.Vector3(1, 1, 1);
    this.update(0, []);
  }

  /**
   * Concrete for the raised parts of a road: parapets and box girder on piers where it is high,
   * solid retaining walls on the low part of a ramp, a median barrier on the expressway.
   */
  buildStructure(road, structGeos, pierGeos) {
    const W = this.world;
    const P = road.path;
    const L = P.length;
    const hw = road.half;
    const LOW = 0.6;
    const HIGH = 5;
    const others = new PathField(W.roads.filter((r) => r !== road && !r.base).map((r) => r.path), 120);
    // raised intervals of the road
    const step = 2;
    const n = Math.ceil(L / step);
    const up = [];
    for (let i = 0; i <= n; i++) up.push(road.y(Math.min(L, i * step)) > LOW);
    const spans = [];
    if (up.every(Boolean) && road.closed) spans.push({ s0: 0, s1: L, closed: true });
    else {
      let a = null;
      for (let i = 0; i <= n; i++) {
        if (up[i] && a === null) a = i * step;
        if ((!up[i] || i === n) && a !== null) {
          spans.push({ s0: a, s1: Math.min(L, i * step), closed: false });
          a = null;
        }
      }
    }
    const profile = (s) => {
      const y = road.y(s);
      const high = y >= HIGH;
      const yb = high ? y - 0.6 : -0.8;
      const yu = high ? y - 1.5 : -0.8;
      const pts = [
        [-hw, y], [-hw, y + 0.18], [-hw - 0.35, y + 0.18], [-hw - 0.35, y + 1.05], [-hw - 0.8, y + 1.05], [-hw - 0.8, yb],
        [-hw + 0.8, yu], [hw - 0.8, yu],
        [hw + 0.8, yb], [hw + 0.8, y + 1.05], [hw + 0.35, y + 1.05], [hw + 0.35, y + 0.18], [hw, y + 0.18], [hw, y],
      ];
      return pts;
    };
    for (const sp of spans) {
      structGeos.push(sweep(P, { s0: sp.s0, s1: sp.s1, closed: sp.closed, step: 2, flat: true }, profile));
      if (road.lanes > 1) {
        structGeos.push(sweep(P, { s0: sp.s0, s1: sp.s1, closed: sp.closed, step: 3, flat: true }, (s) => {
          const y = road.y(s);
          return [[-0.32, y], [-0.16, y + 0.3], [-0.1, y + 0.85], [0.1, y + 0.85], [0.16, y + 0.3], [0.32, y]];
        }));
      }
    }
    // piers
    const spacing = road.lanes > 1 ? 32 : 24;
    const p = { x: 0, z: 0 };
    const t = { x: 0, z: 0 };
    const tf = road.base ? W.field : W.groundTrackField;
    for (let s = spacing / 2; s < L; s += spacing) {
      const y = road.y(s);
      if (y < HIGH) continue;
      P.sample(s, p);
      P.tangent(s, t);
      if (tf.dist(p.x, p.z) < (road.base ? 7.5 : 6) || others.dist(p.x, p.z) < 6.5) continue;
      const g = W.height(p.x, p.z) - 0.6;
      const top = y - 1.5;
      const yaw = Math.atan2(t.x, t.z);
      const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(p.x, 0, p.z);
      if (road.lanes > 1) {
        // single oval column with a tapered hammerhead
        const h = top - 1.4 - g;
        pierGeos.push(new THREE.CylinderGeometry(1, 1.1, h, 24).scale(1.7, 1, 1).translate(0, g + h / 2, 0).applyMatrix4(M));
        pierGeos.push(new THREE.CylinderGeometry(1, 1, 1, 4, 1).rotateY(Math.PI / 4).scale((2 * hw + 0.6) / Math.SQRT2, 0.8, 2.2 / Math.SQRT2).translate(0, top - 0.4, 0).applyMatrix4(M));
        pierGeos.push(new THREE.CylinderGeometry(hw, 1.7, 1.0, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.3).translate(0, top - 1.3, 0).applyMatrix4(M));
      } else {
        const h = top - 0.3 - g;
        pierGeos.push(new THREE.CylinderGeometry(1, 1, h, 24).scale(hw - 0.6, 1, 0.55).translate(0, g + h / 2, 0).applyMatrix4(M));
        pierGeos.push(new THREE.BoxGeometry(2 * hw + 0.4, 0.5, 1.6).translate(0, top - 0.25, 0).applyMatrix4(M));
      }
    }
  }

  buildCrossings(scene) {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
    const armMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
    const signMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 });
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x55534f, roughness: 0.85 });
    // striped arm geometry: 4.6 m long along +x from the pivot
    const armParts = new Parts();
    for (let k = 0; k < 6; k++) armParts.box(k % 2 ? 0xffffff : 0xd0241b, 0.75, 0.12, 0.08, 0.4 + k * 0.75 + 0.375, 0, 0);
    const armGeo = armParts.build({}).paint;
    const post = new THREE.CylinderGeometry(0.08, 0.1, 1, 8).translate(0, 0.5, 0);
    for (const c of this.crossings) {
      const P = c.road.path;
      const t = P.tangent(c.sRoad, { x: 0, z: 0 });
      const n = { x: t.z, z: -t.x };
      c.lampOn = new THREE.MeshBasicMaterial({ color: 0x330000 });
      c.lampOn2 = new THREE.MeshBasicMaterial({ color: 0x330000 });
      c.arms = [];
      const along = Math.min(16, 7 / Math.max(0.35, c.sin));
      c.stopDist = along + 3.5;
      for (const dir of [1, -1]) {
        // equipment for traffic travelling in `dir`, on its right-hand side, before the track
        const sp = c.sRoad - dir * along;
        const p = P.sample(sp, { x: 0, z: 0 });
        const side = -dir; // right-hand side of the road for this direction
        const off = side * (c.road.half + 0.6);
        const base = new THREE.Vector3(p.x + n.x * off, c.road.y(sp) - 0.3, p.z + n.z * off);
        // barrier post + arm pivot
        const pm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, 0.45).translate(0, 0.55, 0), postMat);
        pm.position.copy(base);
        pm.castShadow = true;
        scene.add(pm);
        const yawGroup = new THREE.Group();
        yawGroup.position.copy(base).add(new THREE.Vector3(0, 1.0, 0));
        const toCenter = { x: -n.x * side, z: -n.z * side };
        yawGroup.rotation.y = Math.atan2(-toCenter.z, toCenter.x);
        const pivot = new THREE.Group();
        const arm = new THREE.Mesh(armGeo, armMat);
        arm.castShadow = true;
        pivot.add(arm);
        yawGroup.add(pivot);
        scene.add(yawGroup);
        c.arms.push(pivot);
        // signal mast with two flashing lamps and a crossbuck, a little further out
        const sp2 = c.sRoad - dir * (along - 1.6);
        const p2 = P.sample(sp2, { x: 0, z: 0 });
        const off2 = side * (c.road.half + 1.4);
        const mast = new THREE.Group();
        mast.position.set(p2.x + n.x * off2, c.road.y(sp2) - 0.3, p2.z + n.z * off2);
        mast.rotation.y = Math.atan2(-dir * t.x, -dir * t.z); // face oncoming traffic
        const pole = new THREE.Mesh(post, postMat);
        pole.scale.set(1, 4.2, 1);
        pole.castShadow = true;
        mast.add(pole);
        const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.5, 0.08), darkMat);
        board.position.set(0, 2.6, 0.1);
        mast.add(board);
        for (const [x, mat] of [[-0.42, c.lampOn], [0.42, c.lampOn2]]) {
          const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 16).rotateX(Math.PI / 2), mat);
          lamp.position.set(x, 2.6, 0.17);
          mast.add(lamp);
        }
        for (const a of [0.7, -0.7]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 0.04), signMat);
          bar.position.set(0, 3.6, 0.1);
          bar.rotation.z = a;
          mast.add(bar);
          const edge = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.06, 0.045), redMat);
          edge.position.set(0, 3.6, 0.1);
          edge.rotation.z = a;
          mast.add(edge);
        }
        scene.add(mast);
      }
      // crossing panels laid between and beside the rails (flangeway gaps around each rail),
      // flush with the rail heads, covering the whole width of the road
      {
        const LP = c.line.path;
        const len = Math.min(40, (2 * c.road.half + 3) / Math.max(0.35, c.sin));
        const opts = { s0: c.sLine - len / 2, s1: c.sLine + len / 2, step: 1, flat: true };
        const strip = (a, b) => [[a, 0.4], [a, 0.6], [b, 0.6], [b, 0.4]];
        const g = [strip(-2.0, -0.78), strip(-0.66, 0.66), strip(0.78, 2.0)].map((pr) => sweep(LP, opts, pr));
        const panels = new THREE.Mesh(mergeGeometries(g), panelMat);
        panels.receiveShadow = true;
        scene.add(panels);
      }
      // stop lines
      const lineGeos = [];
      for (const dir of [1, -1]) {
        const sp = c.sRoad - dir * c.stopDist;
        const p = P.sample(sp, { x: 0, z: 0 });
        const o = -dir * c.road.half * 0.5;
        const g = new THREE.BoxGeometry(c.road.half * 0.9, 0.02, 0.4);
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(t.x, t.z)).setPosition(p.x + n.x * o, c.road.y(sp) + 0.02, p.z + n.z * o));
        lineGeos.push(g);
      }
      scene.add(new THREE.Mesh(mergeGeometries(lineGeos), new THREE.MeshBasicMaterial({ color: 0xeeeeee })));
      c.barrier = 0; // 0 = up, 1 = down
      c.t = 0;
      c.active = false;
      c.lights = false;
    }
  }

  /** Crossing logic (lights, barriers) and traffic. Returns the closest ringing crossing. */
  update(dt, trains) {
    this.time += dt;
    const flash = Math.floor(this.time * 1.7) % 2 === 0;
    for (const c of this.crossings) {
      let near = false;
      for (const t of trains) {
        const r = t.distTo(c.line, c.sLine, 600);
        const d = r ? r.d : -1;
        if ((d >= 0 && d < Math.max(450, t.v * 22) && (t.v > 1 || d < 60)) || t.coversBase(c.line, c.sLine, 6)) {
          near = true;
          break;
        }
      }
      c.active = near;
      if (near) {
        c.t += dt;
        if (c.t > 2) c.barrier = Math.min(1, c.barrier + dt / 3.5);
      } else {
        c.t = 0;
        c.barrier = Math.max(0, c.barrier - dt / 4);
      }
      c.lights = near || c.barrier > 0.01;
      c.lampOn.color.setHex(c.lights && flash ? 0xff2a1a : 0x2a0505);
      c.lampOn2.color.setHex(c.lights && !flash ? 0xff2a1a : 0x2a0505);
      const a = (1 - smooth(0, 1, c.barrier)) * (Math.PI / 2) * 0.98;
      for (const arm of c.arms) arm.rotation.z = a;
    }
    if (dt > 0) this.moveVehicles(dt);
    this.placeVehicles();
  }

  moveVehicles(dt) {
    const groups = new Map();
    for (const v of this.vehicles) {
      const k = v.road.name + v.dir + ':' + v.lane;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(v);
    }
    for (const list of groups.values()) {
      const road = list[0].road;
      const L = road.path.length;
      const dir = list[0].dir;
      list.sort((a, b) => dir * (a.s - b.s));
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        const lead = list[(i + 1) % list.length];
        let gap = Infinity;
        if (lead !== v) {
          gap = (((dir * (lead.s - v.s)) % L) + L) % L;
          gap -= lead.L;
        }
        let vt = Math.min(v.vmax, Math.sqrt(2 * 2.5 * Math.max(0, gap - 3.5)));
        // stop line before an active level crossing
        v.stopped = false;
        for (const c of road.crossings) {
          if (!c.lights) continue;
          const stopS = c.sRoad - dir * c.stopDist;
          const d = (((dir * (stopS - v.s)) % L) + L) % L;
          if (d > 160) continue;
          // too close to stop safely -> carry on across
          if (d < (v.v * v.v) / (2 * 7) - 0.5 && c.barrier < 0.2) continue;
          vt = Math.min(vt, Math.sqrt(2 * 2.5 * Math.max(0, d - 0.5)));
          v.stopped = d < 25;
        }
        if (v.v < vt) v.v = Math.min(vt, v.v + 2.0 * dt);
        else v.v = Math.max(vt, v.v - 7 * dt);
        v.s = (((v.s + dir * v.v * dt) % L) + L) % L;
      }
    }
  }

  placeVehicles() {
    const p = this._p;
    const t = this._t;
    for (const v of this.vehicles) {
      const P = v.road.path;
      const sc = v.s - (v.dir * v.L) / 2;
      P.sample(sc, p);
      P.tangent(sc, t);
      const o = -v.dir * (LANE_W * (v.lane + 0.5) + v.edge);
      const x = p.x + t.z * o;
      const z = p.z - t.x * o;
      const yaw = Math.atan2(t.x * v.dir, t.z * v.dir);
      // pitch with the slope of the road (bridge ramps, crossing humps)
      const half = Math.max(0.8, v.L * 0.4);
      const yF = v.road.y(sc + v.dir * half);
      const yR = v.road.y(sc - v.dir * half);
      const pitch = -Math.atan2(yF - yR, 2 * half);
      this._q.setFromEuler(this._e.set(pitch, yaw, 0, 'YXZ'));
      this._m.compose(this._v.set(x, (yF + yR) / 2, z), this._q, this._one);
      for (const im of v.meshes) im.setMatrixAt(v.inst, this._m);
    }
    for (const im of this.meshes) im.instanceMatrix.needsUpdate = true;
  }

  /** Distance from a point to the nearest crossing whose lights are flashing. */
  nearestRinging(pos) {
    let best = Infinity;
    for (const c of this.crossings) {
      if (!c.lights) continue;
      best = Math.min(best, Math.hypot(pos.x - c.x, pos.z - c.z));
    }
    return best;
  }
}
