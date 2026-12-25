import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Parts } from './rollingstock.js';
import { sweep, smooth, mulberry32 } from './track.js';

/* ------------------------------------------------------------------ */
/* Road surface                                                        */
/* ------------------------------------------------------------------ */
function roadTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8a8478';
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = '#45474b';
  g.fillRect(24, 0, 208, 512);
  const rng = mulberry32(5);
  for (let i = 0; i < 2600; i++) {
    const v = 50 + rng() * 40;
    g.fillStyle = `rgba(${v},${v},${v + 4},0.35)`;
    g.fillRect(24 + rng() * 208, rng() * 512, 2, 2);
  }
  // edge lines and dashed centre line
  g.fillStyle = '#e8e6df';
  g.fillRect(34, 0, 5, 512);
  g.fillRect(217, 0, 5, 512);
  g.fillRect(125, 0, 6, 190);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/* ------------------------------------------------------------------ */
/* Vehicles (local +z forward, ground at y = 0)                        */
/* ------------------------------------------------------------------ */
function wheels(P, track, base, r = 0.33, w = 0.24) {
  for (const z of base) for (const sx of [-1, 1]) P.cyl(0x1d1d1f, r, r, w, 14, 'x', sx * track, r, z);
}

function buildCar(taxi = false) {
  const P = new Parts();
  P.box('white', 1.8, 0.62, 4.4, 0, 0.66, 0, 'body');
  P.side('white', [[-2.0, 0.97], [1.25, 0.97], [0.55, 1.45], [-1.45, 1.45], [-1.95, 1.0]], 1.66, { group: 'body' });
  P.side(0x1a222a, [[-1.9, 1.0], [1.15, 1.0], [0.53, 1.4], [-1.42, 1.4], [-1.85, 1.02]], 1.7, { group: 'glass' });
  P.box(0x2a2a2a, 1.84, 0.22, 0.2, 0, 0.42, 2.2);
  P.box(0x2a2a2a, 1.84, 0.22, 0.2, 0, 0.42, -2.2);
  for (const sx of [-0.65, 0.65]) {
    P.box(0xfff6d8, 0.36, 0.14, 0.04, sx, 0.78, 2.21, 'lamp');
    P.box(0xff2a1a, 0.34, 0.12, 0.04, sx, 0.82, -2.21, 'lamp');
  }
  wheels(P, 0.8, [-1.35, 1.35]);
  if (taxi) {
    P.box(0xffffff, 0.7, 0.24, 0.32, 0, 1.58, -0.3);
    P.box(0x0a6c69, 0.72, 0.1, 0.34, 0, 1.5, -0.3);
    P.box(0x0a6c69, 1.82, 0.08, 3.0, 0, 0.9, 0);
  }
  return { L: 4.4, parts: P };
}

function buildBus() {
  const P = new Parts();
  P.box('white', 2.5, 2.7, 11, 0, 1.75, 0, 'body');
  P.box(0xf2f2f2, 2.42, 0.18, 10.6, 0, 3.18, 0);
  for (const s of [-1, 1]) {
    P.box(0x18212a, 0.03, 1.0, 9.2, s * 1.255, 2.35, -0.4, 'glass');
    P.box(0xf4f4f4, 0.03, 0.18, 10.9, s * 1.258, 1.55, 0);
  }
  P.box(0x18212a, 2.3, 1.3, 0.04, 0, 2.2, 5.51, 'glass');
  P.box(0x18212a, 2.2, 0.8, 0.04, 0, 2.5, -5.51, 'glass');
  P.box(0x202020, 2.0, 0.3, 0.05, 0, 3.0, 5.52, 'lamp');
  for (const sx of [-0.95, 0.95]) {
    P.box(0xfff6d8, 0.3, 0.18, 0.04, sx, 0.75, 5.52, 'lamp');
    P.box(0xff2a1a, 0.2, 0.4, 0.04, sx, 1.0, -5.52, 'lamp');
  }
  wheels(P, 1.0, [-3.4, 3.6], 0.5, 0.3);
  return { L: 11, parts: P };
}

function buildTruck() {
  const P = new Parts();
  P.box('white', 2.4, 2.1, 2.2, 0, 1.55, 2.9, 'body');
  P.box(0x18212a, 2.2, 0.8, 0.04, 0, 2.05, 4.01, 'glass');
  for (const s of [-1, 1]) P.box(0x18212a, 0.03, 0.7, 1.0, s * 1.205, 2.05, 3.2, 'glass');
  P.box(0x2b2b2b, 2.3, 0.35, 8, 0, 0.7, 0);
  P.box(0xd9d4c8, 2.5, 2.6, 5.6, 0, 2.2, -1.1);
  P.box(0xb8b2a6, 2.52, 0.1, 5.6, 0, 3.5, -1.1);
  for (const sx of [-0.9, 0.9]) {
    P.box(0xfff6d8, 0.3, 0.16, 0.04, sx, 0.95, 4.02, 'lamp');
    P.box(0xff2a1a, 0.2, 0.3, 0.04, sx, 1.0, -3.92, 'lamp');
  }
  wheels(P, 0.95, [-2.6, -1.4, 2.8], 0.48, 0.3);
  return { L: 8, parts: P };
}

/** Open electric tourist buggy ("xe điện"). */
function buildBuggy() {
  const P = new Parts();
  P.box('white', 1.4, 0.5, 4.2, 0, 0.6, 0, 'body');
  P.box('white', 1.42, 0.12, 4.3, 0, 2.15, -0.1, 'body');
  for (const z of [-1.95, 1.0]) for (const sx of [-0.64, 0.64]) P.box(0xdddddd, 0.06, 1.3, 0.06, sx, 1.5, z);
  P.box(0x18212a, 1.3, 0.75, 0.04, 0, 1.45, 1.4, 'glass');
  for (const z of [-1.4, -0.4, 0.6]) {
    P.box(0x6b4a2f, 1.2, 0.12, 0.5, 0, 0.98, z);
    P.box(0x6b4a2f, 1.2, 0.45, 0.08, 0, 1.25, z - 0.25);
  }
  for (const sx of [-0.5, 0.5]) {
    P.box(0xfff6d8, 0.2, 0.12, 0.04, sx, 0.75, 2.11, 'lamp');
    P.box(0xff2a1a, 0.18, 0.1, 0.04, sx, 0.75, -2.11, 'lamp');
  }
  wheels(P, 0.62, [-1.4, 1.4], 0.26, 0.18);
  return { L: 4.2, parts: P };
}

const TYPES = {
  car: { build: () => buildCar(false), vmax: [12, 16], colors: [0xf4f4f4, 0x1b1d22, 0xb8bcc2, 0x9e1b1b, 0x1f4f8f, 0x6a6f75, 0xe9e3d6] },
  taxi: { build: () => buildCar(true), vmax: [13, 16], colors: [0x22b8b0] },
  bus: { build: buildBus, vmax: [10, 12], colors: [0x1f8a4c, 0xf2b705, 0xe8e8e8, 0x2c6fbf] },
  truck: { build: buildTruck, vmax: [9, 12], colors: [0x2c6fbf, 0xd9d9d9, 0xc0392b, 0x2e8b57] },
  buggy: { build: buildBuggy, vmax: [6, 8], colors: [0xf4f4f4, 0x2e9b5b] },
};
const MIX = [['car', 0.36], ['taxi', 0.22], ['bus', 0.12], ['truck', 0.14], ['buggy', 0.16]];

const vehMats = {
  body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.45 }),
  paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0.6 }),
  lamp: new THREE.MeshBasicMaterial({ vertexColors: true }),
};

/* ------------------------------------------------------------------ */
export class Roads {
  constructor(scene, world) {
    this.world = world;
    this.time = 0;
    const rng = mulberry32(777);
    const tex = roadTexture();
    const roadMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

    for (const road of world.roads) {
      const hw = road.half;
      const geo = sweep(road.path, { closed: road.closed, step: 2, uvLength: 12 }, (s) => {
        const y = road.y(s);
        return [[-hw - 1.2, y - 0.7], [-hw, y], [hw, y], [hw + 1.2, y - 0.7]];
      });
      // remap u so the skirts use the gravel border of the texture
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        uv.setX(i, u < 0.01 ? 0 : u > 0.99 ? 1 : 0.094 + (u - 0.107) * (0.812 / 0.786));
      }
      const mesh = new THREE.Mesh(geo, roadMat);
      mesh.receiveShadow = true;
      mesh.name = 'road';
      scene.add(mesh);
    }

    this.crossings = world.crossings;
    this.buildCrossings(scene);

    /* vehicles */
    this.vehicles = [];
    const byType = {};
    for (const road of world.roads) {
      if (!road.traffic) continue;
      const n = Math.round(road.path.length / 120);
      for (let i = 0; i < n; i++) {
        let r = rng();
        let type = 'car';
        for (const [k, p] of MIX) {
          if (r < p) {
            type = k;
            break;
          }
          r -= p;
        }
        const T = TYPES[type];
        (byType[type] ||= []).push(this.vehicles.length);
        const dir = i % 2 === 0 ? 1 : -1;
        this.vehicles.push({
          type,
          road,
          dir,
          s: (i / n) * road.path.length + rng() * 20,
          v: 0,
          vmax: T.vmax[0] + rng() * (T.vmax[1] - T.vmax[0]),
          color: T.colors[Math.floor(rng() * T.colors.length)],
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
    this._e = new THREE.Euler();
    this._v = new THREE.Vector3();
    this._one = new THREE.Vector3(1, 1, 1);
    this.update(0, []);
  }

  buildCrossings(scene) {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
    const armMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
    const signMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5 });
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
        if (t.line !== c.line) continue;
        const d = t.distAhead(c.sLine);
        if ((d >= 0 && d < Math.max(450, t.v * 22) && (t.v > 1 || d < 60)) || t.covers(c.sLine, 6)) {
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
      const k = v.road.name + v.dir;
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
      const o = -v.dir * 1.85;
      const x = p.x + t.z * o;
      const z = p.z - t.x * o;
      const yaw = Math.atan2(t.x * v.dir, t.z * v.dir);
      this._q.setFromEuler(this._e.set(0, yaw, 0));
      this._m.compose(this._v.set(x, v.road.y(sc), z), this._q, this._one);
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
