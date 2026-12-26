import * as THREE from 'three';
import { buildCoach, buildElectricLoco, buildDieselLoco, buildHighSpeedPower, buildSteamLoco, buildTender, buildDMU, buildWagon, buildMetroCar, makeCarMesh, carMats } from './rollingstock.js';

export { carMats };

const ACCEL = 0.55; // m/s²
const DECEL = 0.75; // m/s² service braking
const GAP = 0.9; // between car bodies
const DWELL = { big: 20, pass: 12, terminus: 25, halt: 9 };

/* ---------- headlight glow sprites ---------- */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,240,200,0.8)');
  g.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
export const headlightMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff2cc, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });

/* ---------- car designs (built once, shared) ---------- */
let D = null;
function defs() {
  if (D) return D;
  D = {
    eloco: buildElectricLoco(),
    dloco: buildDieselLoco(),
    hs: buildHighSpeedPower(),
    steam: buildSteamLoco(),
    tender: buildTender(),
    coach: buildCoach({ style: 'modern', L: 20 }),
    heritage: buildCoach({ style: 'heritage', L: 16 }),
    hsCoach: buildCoach({ style: 'hs', L: 20 }),
    dmuCab: buildDMU({ cab: true }),
    box: buildWagon('box'),
    tank: buildWagon('tank'),
    cont: buildWagon('container'),
    metroCab: buildMetroCar({ cab: true }),
    metroMid: buildMetroCar({ cab: false }),
    emuCab: buildMetroCar({ cab: true, panto: true }),
    emuMid: buildMetroCar({ cab: false, panto: true }),
  };
  return D;
}

const PAL = {
  express: { body: 0x2659a8, body2: 0xe8e8e8, stripe: 0xffd23f, roof: 0x8e949b, seat: 0x9b2d30 },
  expressCoach: { body: 0x2a5ea9, stripe: 0xf3f3f3, body2: 0xe8e8e8, door: 0xb7c3cf, seat: 0x9b2d30 },
  hs: { body: 0xf6f6f6, body2: 0x7f8a94, stripe: 0xd62a2a, roof: 0xd7dbe0, seat: 0x3b4f7a },
  freight: { body: 0xe0702a, stripe: 0xf6e04a, roof: 0x55595e },
  steam: { body: 0x1f3d30, roof: 0x222222, stripe: 0xc9a13b, red: 0xa1261c },
  heritage: { body: 0x6b2b22, stripe: 0xc9a13b, roof: 0x55524e, seat: 0x7a4a2a },
  dmuA: { body: 0xeeeeee, body2: 0x2b9a5a, stripe: 0x2b9a5a, seat: 0x2b6b4a },
  dmuB: { body: 0xeeeeee, body2: 0x2b7bd9, stripe: 0x2b7bd9, seat: 0x2b4f8a },
  box: { cargo: 0x8b4a2b, cargo2: 0x6d3a22 },
  tank: { cargo: 0x2d2f33, cargo2: 0x8a8f96 },
  contBlue: { cargo: 0x1f6fb2, cargo2: 0x185a92 },
  contRed: { cargo: 0xb8382c, cargo2: 0x962c22 },
  contGreen: { cargo: 0x2e8b57, cargo2: 0x226b43 },
  se3: { body: 0xb3261e, body2: 0xf1ead8, stripe: 0xf1ead8, roof: 0x7d8288, seat: 0x2f5aa8 },
  se3Coach: { body: 0xf1ead8, stripe: 0xb3261e, body2: 0xe8e8e8, door: 0xc9c3b4, seat: 0x2f5aa8 },
  freight2: { body: 0x2f6b4f, stripe: 0xf2c230, roof: 0x4b4f54 },
  contYellow: { cargo: 0xe0a92a, cargo2: 0xb8871c },
  emu: { body: 0xf3f3f0, body2: 0xd0d4d8, stripe: 0xe07b1f, roofeq: 0x9aa0a6, seat: 0xc8661c },
  metroA: { body: 0xf4f4f6, body2: 0xc9ced4, stripe: 0x8e44ad, roofeq: 0xb6bbc1, seat: 0x6a3d8f },
  metroB: { body: 0xf4f4f6, body2: 0xc9ced4, stripe: 0x1d9bd1, roofeq: 0xb6bbc1, seat: 0x23617f },
  bullet: { body: 0xf7f7f5, body2: 0x23272e, stripe: 0xd4a017, roof: 0xdfe3e8, seat: 0x37474f },
  pass: { body: 0x8d3b24, body2: 0xe9dfc6, stripe: 0xe9dfc6, roof: 0x5d6066, seat: 0x6b4a2a },
  passCoach: { body: 0x8d3b24, stripe: 0xe9dfc6, body2: 0xe8e8e8, door: 0xb39d84, seat: 0x6b4a2a },
};

const STOPS = {
  big: (st) => st.kind === 'big',
  all: () => true,
  none: () => false,
};

export const TRAIN_DEFS = [
  {
    name: 'Thống Nhất SE1',
    kind: 'Tàu khách nhanh · đầu máy điện',
    vmax: 30,
    stops: 'big',
    horn: 'electric',
    color: '#2659a8',
    start: { line: 'main', station: 'Ga Trung Tâm', dwell: 6 },
    cars: [['eloco', PAL.express], ...Array(6).fill(['coach', PAL.expressCoach])],
  },
  {
    name: 'Sao Băng',
    kind: 'Tàu cao tốc',
    vmax: 40,
    stops: 'big',
    horn: 'hs',
    color: '#d62a2a',
    start: { line: 'main', at: 0.27 },
    cars: [['hs', PAL.hs], ...Array(5).fill(['hsCoach', PAL.hs]), ['hs', PAL.hs, true]],
  },
  {
    name: 'Tàu hàng H12',
    kind: 'Tàu hàng · đầu máy diesel',
    vmax: 18,
    stops: 'none',
    yields: true,
    horn: 'diesel',
    color: '#e0702a',
    start: { line: 'main', at: 0.5 },
    cars: [['dloco', PAL.freight], ['cont', PAL.contBlue], ['box', PAL.box], ['tank', PAL.tank], ['cont', PAL.contRed], ['tank', PAL.tank], ['box', PAL.box], ['cont', PAL.contGreen], ['cont', PAL.contBlue]],
  },
  {
    name: 'Di Sản',
    kind: 'Tàu hơi nước du lịch',
    vmax: 15,
    stops: 'all',
    yields: true,
    mountain: true,
    horn: 'steam',
    color: '#1f3d30',
    start: { line: 'main', station: 'Ga Mây Trắng', dwell: 4 },
    cars: [['steam', PAL.steam], ['tender', PAL.steam], ['heritage', PAL.heritage], ['heritage', PAL.heritage], ['heritage', PAL.heritage]],
  },
  {
    name: 'Mây Ngàn 1',
    kind: 'Tàu tự hành diesel (DMU)',
    vmax: 20,
    stops: 'all',
    mountain: true,
    horn: 'dmu',
    color: '#2b9a5a',
    start: { line: 'mountain', station: 'Ga Thung Lũng Mây', dwell: 14 },
    cars: [['dmuCab', PAL.dmuA], ['coach', PAL.dmuA], ['dmuCab', PAL.dmuA, true]],
  },
  {
    name: 'Mây Ngàn 2',
    kind: 'Tàu tự hành diesel (DMU)',
    vmax: 20,
    stops: 'all',
    mountain: true,
    horn: 'dmu',
    color: '#2b7bd9',
    start: { line: 'mountain', station: 'Ga Đèo Gió', dwell: 10 },
    cars: [['dmuCab', PAL.dmuB], ['coach', PAL.dmuB], ['dmuCab', PAL.dmuB, true]],
  },
  {
    name: 'Thống Nhất SE3',
    kind: 'Tàu khách nhanh · đầu máy điện',
    vmax: 28,
    stops: 'big',
    horn: 'electric',
    color: '#b3261e',
    start: { line: 'main', station: 'Ga Tây Sơn', dwell: 14 },
    cars: [['eloco', PAL.se3], ...Array(5).fill(['coach', PAL.se3Coach])],
  },
  {
    name: 'Tàu hàng H14',
    kind: 'Tàu hàng · hai đầu máy diesel',
    vmax: 17,
    stops: 'none',
    yields: true,
    horn: 'diesel',
    color: '#2f6b4f',
    start: { line: 'main', at: 0.68 },
    cars: [['dloco', PAL.freight2], ['dloco', PAL.freight2], ['cont', PAL.contYellow], ['cont', PAL.contRed], ['box', PAL.box], ['box', PAL.box], ['tank', PAL.tank], ['cont', PAL.contBlue], ['cont', PAL.contYellow]],
  },
  {
    name: 'Tàu ngoại ô LP2',
    kind: 'Tàu điện ngoại ô (EMU)',
    vmax: 24,
    stops: 'all',
    yields: true,
    horn: 'metro',
    color: '#e07b1f',
    start: { line: 'main', station: 'Ga Hoa Sen', dwell: 6 },
    cars: [['emuCab', PAL.emu], ['emuMid', PAL.emu], ['emuMid', PAL.emu], ['emuCab', PAL.emu, true]],
  },
  {
    name: 'Metro M1-01',
    kind: 'Metro trên cao · chiều thuận',
    vmax: 22,
    stops: 'all',
    horn: 'metro',
    color: '#8e44ad',
    start: { line: 'metroA', at: 0.05 },
    cars: [['metroCab', PAL.metroA], ['metroMid', PAL.metroA], ['metroCab', PAL.metroA, true]],
  },
  {
    name: 'Metro M1-02',
    kind: 'Metro trên cao · chiều ngược',
    vmax: 22,
    stops: 'all',
    horn: 'metro',
    color: '#1d9bd1',
    start: { line: 'metroB', at: 0.55 },
    cars: [['metroCab', PAL.metroB], ['metroMid', PAL.metroB], ['metroCab', PAL.metroB, true]],
  },
  {
    name: 'Đèo Mây D9',
    kind: 'Tàu khách địa phương · đầu máy diesel · hay leo đèo',
    vmax: 20,
    stops: 'all',
    yields: true,
    horn: 'diesel',
    prefer: 'pass',
    climb: 11,
    color: '#8d3b24',
    start: { line: 'pass', station: 'Ga Đỉnh Đèo', dwell: 8 },
    cars: [['dloco', PAL.pass], ['coach', PAL.passCoach], ['coach', PAL.passCoach], ['coach', PAL.passCoach]],
  },
  {
    name: 'Tia Chớp 400',
    kind: 'Tàu siêu tốc 400 km/h · chạy xuyên núi',
    vmax: 400 / 3.6,
    fixed: true,
    stops: 'none',
    horn: 'hs',
    color: '#f2c94c',
    start: { line: 'hsr', at: 0.02 },
    cars: [['hs', PAL.bullet], ...Array(6).fill(['hsCoach', PAL.bullet]), ['hs', PAL.bullet, true]],
  },
];

const ELECTRIC = new Set(['electric', 'hs', 'metro']);
const LOOK = 520; // metres reserved beyond the braking distance
const REGION_CAP = { mountain: 2 }; // never more than 2 trains on the mountain branch: it can't jam
const mod = (a, n) => ((a % n) + n) % n;

/* ================================================================== */
export class Train {
  constructor(rail, cfg, id) {
    const d = defs();
    this.rail = rail;
    this.id = id;
    this.cfg = cfg;
    this.name = cfg.name;
    this.kind = cfg.kind;
    this.vmax = cfg.vmax;
    this.horn = cfg.horn;
    this.color = cfg.color;
    this.stopsAt = STOPS[cfg.stops];
    this.yields = !!cfg.yields;
    this.electric = ELECTRIC.has(cfg.horn);
    // how hard a gradient is for this train: freight and steam slow down most on the climb
    this.climb = cfg.climb ?? (cfg.stops === 'none' ? 15 : cfg.horn === 'steam' ? 13 : this.electric ? 5 : 9);
    this.grade = 0;
    this.load = 0;
    this.v = 0;
    this.boost = 0;
    this.input = 0;
    this.group = new THREE.Group();
    this.cars = cfg.cars.map(([key, pal, flip]) => {
      const def = d[key];
      const obj = makeCarMesh(def, pal, this);
      obj.rotation.order = 'YXZ';
      this.group.add(obj);
      const car = { def, obj, L: def.L, flip: !!flip, center: 0, sprites: [] };
      if (def.lights) {
        for (const p of def.lights) {
          const sp = new THREE.Sprite(headlightMat);
          sp.position.copy(p);
          sp.scale.setScalar(p.y > 3.5 ? 1.5 : 2.1);
          obj.add(sp);
          car.sprites.push(sp);
        }
      }
      if (def.smoke) car.smoke = def.smoke;
      return car;
    });
    this.layout();
    this.steps = []; // edges under the train, head first: { edge, dir, node (passed to enter it) }
    this.s = 0; // head position on steps[0].edge
    this.ahead = []; // reserved edges beyond the head edge
    this.lateNodes = [];
    this.odo = 0;
    this.time = 0;
    this.state = 'run';
    this.dwell = 0;
    this.holdT = 0;
    this.holdReason = null;
    this.waitReason = null;
    this.atStation = null;
    this.lastStop = null;
    this.lastStopOdo = -1e9;
    this.yieldInfo = null;
    this.choice = null;
    this.target = null;
    this.events = [];
    this.recent = [];
    this.hornPrev = new Map();
    this._a = { x: 0, z: 0 };
    this._b = { x: 0, z: 0 };
  }

  layout() {
    let off = 0;
    for (const c of this.cars) {
      c.center = off + c.L / 2;
      off += c.L + GAP;
    }
    this.len = off - GAP;
    this.cars.forEach((c, i) => c.sprites.forEach((sp) => (sp.visible = i === 0 && !c.flip)));
  }

  get head() {
    return this.cars[0];
  }
  get loco() {
    return this.cars[0].obj;
  }
  get speed() {
    return this.v;
  }
  get line() {
    return this.steps[0].edge.line;
  }

  /* ---------- positions along the train ---------- */
  headLeft() {
    const st = this.steps[0];
    return st.dir > 0 ? st.edge.len - this.s : this.s;
  }
  /** Where is the point d metres behind the head (negative: ahead, on the reserved route)? */
  posAt(d) {
    const st0 = this.steps[0];
    if (d < 0) {
      let rem = -d;
      const left = this.headLeft();
      if (rem <= left || !this.ahead.length) return { edge: st0.edge, t: st0.edge.path.wrap(this.s + st0.dir * rem), i: 0 };
      rem -= left;
      for (const a of this.ahead) {
        if (rem <= a.edge.len) return { edge: a.edge, t: a.dir > 0 ? rem : a.edge.len - rem, i: 0 };
        rem -= a.edge.len;
      }
      const a = this.ahead[this.ahead.length - 1];
      return { edge: a.edge, t: a.dir > 0 ? a.edge.len : 0, i: 0 };
    }
    const avail = st0.dir > 0 ? this.s : st0.edge.len - this.s;
    if (d <= avail || this.steps.length === 1) return { edge: st0.edge, t: st0.edge.path.wrap(this.s - st0.dir * d), i: 0 };
    let rem = d - avail;
    for (let i = 1; i < this.steps.length; i++) {
      const st = this.steps[i];
      if (rem <= st.edge.len || i === this.steps.length - 1) {
        const r = Math.min(rem, st.edge.len);
        return { edge: st.edge, t: st.dir > 0 ? st.edge.len - r : r, i };
      }
      rem -= st.edge.len;
    }
    return { edge: st0.edge, t: this.s, i: 0 };
  }
  samplePoint(d, out) {
    const p = this.posAt(d);
    p.edge.path.sample(p.t, out);
    out.y = p.edge.line.yAt(p.edge.path.baseS(p.t));
    return out;
  }
  tangentAt(d, out) {
    const p = this.posAt(d);
    p.edge.path.tangent(p.t, out);
    const st = this.steps[p.i] || this.steps[0];
    out.x *= st.dir;
    out.z *= st.dir;
    return out;
  }
  curvature() {
    this.tangentAt(0, this._a);
    this.tangentAt(30, this._b);
    return Math.acos(Math.min(1, this._a.x * this._b.x + this._a.z * this._b.z)) / 30;
  }
  /** Gradient in the direction of travel at d metres behind the head (+ = uphill). */
  gradeAt(d) {
    const p = this.posAt(d);
    const ln = p.edge.line;
    if (!ln.gradeAt) return 0;
    const st = this.steps[p.i] || this.steps[0];
    return ln.gradeAt(p.edge.path.baseS(p.t)) * st.dir;
  }
  hiddenAt(p) {
    const s = p.edge.path.baseS(p.t);
    return p.edge.line.tunnels.some((t) => t.hidden && s > t.sa + 6 && s < t.sb - 6);
  }

  placeCars() {
    const f = { x: 0, z: 0, y: 0 };
    const r = { x: 0, z: 0, y: 0 };
    for (const car of this.cars) {
      const b = car.def.bogie;
      this.samplePoint(car.center - b, f);
      this.samplePoint(car.center + b, r);
      car.obj.position.set((f.x + r.x) / 2, (f.y + r.y) / 2, (f.z + r.z) / 2);
      car.obj.rotation.y = Math.atan2(f.x - r.x, f.z - r.z) + (car.flip ? Math.PI : 0);
      const pitch = Math.atan2(f.y - r.y, Math.hypot(f.x - r.x, f.z - r.z) || 1);
      car.obj.rotation.x = car.flip ? pitch : -pitch;
      if (this.cfg.fixed) car.obj.visible = !this.hiddenAt(this.posAt(car.center));
    }
  }

  /* ---------- reservation ---------- */
  free(e) {
    return e.owner === null || e.owner === this;
  }
  allowEdge(e) {
    if (e.region && !this.cfg.mountain) return false;
    if (this.electric && !e.electric) return false;
    return true;
  }
  inRegion(region) {
    return this.steps.some((s) => s.edge.region === region) || this.ahead.some((a) => a.edge.region === region);
  }
  regionOK(e) {
    if (!e.region || this.inRegion(e.region)) return true;
    let n = 0;
    for (const t of this.rail.trains) if (t !== this && t.inRegion(e.region)) n++;
    return n < (REGION_CAP[e.region] ?? 99);
  }
  usesEdge(e) {
    return this.steps.some((s) => s.edge === e) || this.ahead.some((a) => a.edge === e);
  }
  frontier() {
    let dist = this.headLeft();
    let last = this.steps[0];
    for (const a of this.ahead) {
      dist += a.edge.len;
      last = a;
    }
    return { dist, last };
  }
  /** Distance from the head to the point where the train must stop (end of its reservation). */
  authorityDist() {
    if (this.cfg.fixed) return 1e9;
    const { dist, last } = this.frontier();
    const nx = last.edge.next[last.dir];
    if (!nx.length) return dist - 3; // buffer stop
    const node = nx[0].node;
    return dist - (node.owner === this ? 0 : node.foul + 6);
  }

  fasterBehind() {
    const tail = this.cars[this.cars.length - 1].obj.position;
    let best = null;
    let bd = 1500;
    for (const t of this.rail.trains) {
      if (t === this || t.cfg.fixed || t.vmax < this.vmax * 1.2) continue;
      if (t.steps[0].edge.line.metro !== this.steps[0].edge.line.metro) continue;
      const h = t.loco.position;
      const d = Math.hypot(h.x - tail.x, h.z - tail.z);
      if (d > bd) continue;
      t.tangentAt(0, this._a);
      if (this._a.x * (tail.x - h.x) + this._a.z * (tail.z - h.z) <= 0) continue;
      bd = d;
      best = t;
    }
    return best;
  }

  /** Pick the onward edge at a switch. */
  choose(node, opts) {
    if (opts.length === 1) return opts[0];
    const zone = opts.every((o) => o.edge.zone && o.edge.zone === opts[0].edge.zone) ? opts[0].edge.zone : null;
    const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];
    if (zone) {
      const st = zone.station;
      const stopping = st && this.stopsAt(st) && !(st === this.lastStop && this.odo - this.lastStopOdo < 600);
      const freeOpts = opts.filter((o) => this.free(o.edge));
      if (stopping) {
        const plat = opts.filter((o) => o.edge.stops.some((x) => x.st === st));
        const fp = plat.filter((o) => this.free(o.edge));
        if (fp.length) return rnd(fp);
        if (plat.length) return rnd(plat);
      }
      const main = opts.find((o) => o.edge.lane === 0);
      const loops = freeOpts.filter((o) => o.edge.lane !== 0);
      if (this.yields && loops.length && !this.yieldInfo) {
        const f = this.fasterBehind();
        if (f) {
          const pick = rnd(loops);
          this.yieldInfo = { train: f, node: pick.dir > 0 ? pick.edge.b : pick.edge.a, t0: this.time, greeted: false };
          return pick;
        }
      }
      if (main && this.free(main.edge)) return main;
      if (loops.length) return rnd(loops);
      return main || opts[0];
    }
    // a junction between lines: decide once, at random (re-roll if blocked for a long time)
    const c = this.choice;
    if (c && c.node === node && this.time - c.t < 25) {
      const keep = opts.find((o) => o.edge === c.edge);
      if (keep) return keep;
    }
    const w = opts.map((o) => {
      if (o.edge.line.pass) return this.cfg.prefer === 'pass' ? 6 : 1.3;
      if (o.edge.region) return this.regionOK(o.edge) ? 1.3 : 0;
      if (o.edge.line.branch) return 0.9;
      return 1;
    });
    let r = Math.random() * w.reduce((a, b) => a + b, 0);
    let pick = opts[0];
    for (let i = 0; i < opts.length; i++) {
      if (r < w[i]) {
        pick = opts[i];
        break;
      }
      r -= w[i];
    }
    this.choice = { node, edge: pick.edge, t: this.time };
    return pick;
  }

  /** A slow train waiting in a passing loop holds until the faster one has gone by. */
  yieldHold(node) {
    const yi = this.yieldInfo;
    if (!yi || yi.node !== node) return false;
    const F = yi.train;
    const passed = F.recent.some((r) => r.node === node && r.time > yi.t0);
    const h = F.loco.position;
    const me = this.loco.position;
    const far = Math.hypot(h.x - me.x, h.z - me.z) > 2600;
    if (!passed && !far && this.time - yi.t0 < 110) {
      this.waitReason = 'yield';
      return true;
    }
    if (passed && !yi.greeted) F.events.push('greet');
    this.yieldInfo = null;
    return false;
  }

  extend() {
    this.waitReason = null;
    for (let guard = 0; guard < 14; guard++) {
      const { dist, last } = this.frontier();
      if (dist > (this.v * this.v) / (2 * DECEL) + LOOK) break;
      const tg = this.nextStop();
      if (tg && tg.d <= dist) break;
      const all = last.edge.next[last.dir];
      if (!all.length) break;
      const node = all[0].node;
      const opts = all.filter((o) => this.allowEdge(o.edge));
      if (!opts.length) break;
      const pick = this.choose(node, opts);
      if (this.yieldHold(node)) break;
      if (!this.free(pick.edge) || !(node.owner === null || node.owner === this)) {
        this.waitReason = 'signal';
        break;
      }
      if (!this.regionOK(pick.edge)) {
        this.waitReason = 'region';
        break;
      }
      node.owner = this;
      pick.edge.owner = this;
      this.ahead.push({ edge: pick.edge, dir: pick.dir, node });
      this.choice = null;
    }
  }

  release() {
    const L = this.len;
    const st0 = this.steps[0];
    let e = st0.dir > 0 ? this.s : st0.edge.len - this.s; // head -> entry of steps[i]
    for (let i = 0; i < this.steps.length; i++) {
      const st = this.steps[i];
      if (st.node && st.node.owner === this && e - L > st.node.foul && !this.ahead.some((a) => a.node === st.node)) st.node.owner = null;
      if (e >= L && i + 1 < this.steps.length) {
        let e2 = e;
        for (const old of this.steps.splice(i + 1)) {
          e2 += old.edge.len;
          if (old.edge.owner === this && !this.usesEdge(old.edge)) old.edge.owner = null;
          if (old.node && old.node.owner === this) {
            const left = old.node.foul - (e2 - L);
            if (left <= 0) old.node.owner = null;
            else this.lateNodes.push({ node: old.node, odo: this.odo + left });
          }
        }
        break;
      }
      if (i + 1 < this.steps.length) e += this.steps[i + 1].edge.len;
    }
    if (this.lateNodes.length) {
      this.lateNodes = this.lateNodes.filter((n) => {
        if (this.odo < n.odo) return true;
        if (n.node.owner === this && !this.ahead.some((a) => a.node === n.node) && !this.steps.some((s) => s.node === n.node)) n.node.owner = null;
        return false;
      });
    }
  }

  /** Occupy the track under a train standing with its head at (edge, t, dir). */
  placeAt(edge, t, dir) {
    const steps = [{ edge, dir, node: dir > 0 ? edge.a : edge.b }];
    let need = this.len - (dir > 0 ? t : edge.len - t);
    let cur = steps[0];
    while (need > 0) {
      const pv = cur.edge.prev[cur.dir].filter((p) => this.allowEdge(p.edge) && p.edge.owner === null);
      if (!pv.length) break;
      const p = pv.find((q) => !q.edge.lane && !q.edge.line.branch) || pv[0];
      cur = { edge: p.edge, dir: p.dir, node: p.dir > 0 ? p.edge.a : p.edge.b };
      steps.push(cur);
      need -= p.edge.len;
    }
    if (steps.some((s) => s.edge.owner && s.edge.owner !== this)) return false;
    this.steps = steps;
    this.s = t;
    for (let i = 0; i < steps.length; i++) {
      steps[i].edge.owner = this;
      if (i < steps.length - 1 && steps[i].node) steps[i].node.owner = this;
    }
    return true;
  }

  reverse() {
    const tail = this.posAt(this.len);
    for (const a of this.ahead) {
      if (!this.steps.some((s) => s.edge === a.edge)) a.edge.owner = null;
      if (a.node.owner === this) a.node.owner = null;
    }
    this.ahead = [];
    const old = this.steps.slice(0, tail.i + 1);
    const ns = [];
    for (let k = old.length - 1; k >= 0; k--) ns.push({ edge: old[k].edge, dir: -old[k].dir, node: k > 0 ? old[k - 1].node : null });
    this.steps = ns;
    this.s = tail.t;
    this.cars.reverse();
    for (const c of this.cars) c.flip = !c.flip;
    this.layout();
    this.hornPrev.clear();
    this.choice = null;
    this.events.push('reverse');
  }

  /* ---------- route look-ups (stations, crossings, horn points) ---------- */
  routeItems(withSecondLap = false) {
    const st0 = this.steps[0];
    const items = [[st0.edge, st0.dir, this.s]];
    for (const a of this.ahead) items.push([a.edge, a.dir, a.dir > 0 ? 0 : a.edge.len]);
    if (withSecondLap) items.push([st0.edge, st0.dir, st0.dir > 0 ? 0 : st0.edge.len]);
    return items;
  }
  nextStop() {
    let acc = 0;
    let best = null;
    for (const [e, dir, from] of this.routeItems()) {
      for (const sp of e.stops) {
        const term = sp.st.kind === 'terminus';
        if (!this.stopsAt(sp.st) && !term) continue;
        let stopT = sp.t + (dir * this.len) / 2;
        if (term && e.deadB && dir > 0) stopT = Math.min(stopT, e.len - 4);
        const d = acc + (dir > 0 ? stopT - from : from - stopT);
        if (d < -0.5) continue;
        if (sp.st === this.lastStop && this.odo - this.lastStopOdo < this.len + 400) continue;
        if (!best || d < best.d) best = { d: Math.max(0, d), kind: 'stop', st: sp.st };
      }
      acc += dir > 0 ? e.len - from : from;
    }
    return best;
  }
  /** Distance ahead (on the reserved route) to arc length sBase of line, or null. */
  distTo(line, sBase, maxAhead = 600) {
    let acc = 0;
    for (const [e, dir, from] of this.routeItems(this.cfg.fixed)) {
      if (acc > maxAhead) break;
      if (e.line === line) {
        let t = sBase - e.path.s0;
        if (line.closed) t = mod(t, line.path.length);
        if (t >= 0 && t <= e.len) {
          const d = acc + (dir > 0 ? t - from : from - t);
          if (d >= -0.5 && d <= maxAhead) return { d, dir };
        }
      }
      acc += dir > 0 ? e.len - from : from;
    }
    return null;
  }
  /** Is arc length sBase of line under the train (with padding)? */
  coversBase(line, sBase, pad = 0) {
    let rem = this.len;
    for (let i = 0; i < this.steps.length && rem > 0; i++) {
      const st = this.steps[i];
      const e = st.edge;
      let a;
      let b;
      if (i === 0) {
        const take = Math.min(rem, st.dir > 0 ? this.s : e.len - this.s);
        [a, b] = st.dir > 0 ? [this.s - take, this.s] : [this.s, this.s + take];
        rem -= take;
      } else {
        const take = Math.min(rem, e.len);
        [a, b] = st.dir > 0 ? [e.len - take, e.len] : [0, take];
        rem -= take;
      }
      if (e.line !== line) continue;
      let t = sBase - e.path.s0;
      if (line.closed) t = mod(t, line.path.length);
      if (t >= a - pad && t <= b + pad) return true;
    }
    return false;
  }

  /* ---------- per frame ---------- */
  update(dt) {
    if (dt > 0) this.move(dt);
    this.placeCars();
  }

  move(dt) {
    this.time += dt;
    if (this.cfg.fixed) {
      this.v = this.vmax;
      this.advance(this.v * dt);
      this.hornChecks();
      return;
    }
    if (this.input) this.boost = Math.max(-0.9, Math.min(0.9, this.boost + this.input * dt * 0.45));
    else this.boost += (0 - this.boost) * Math.min(1, dt * 0.35);
    if (Math.abs(this.boost) < 0.003 && !this.input) this.boost = 0;
    if (this.state !== 'run') this.load *= Math.max(0, 1 - dt * 1.5);

    if (this.state === 'dwell') {
      this.v = 0;
      this.dwell -= dt;
      if (this.dwell > 0) return;
      this.dwell = 0;
      this.state = 'hold';
      this.holdT = 0;
      const st = this.atStation;
      this.lastStop = st;
      this.lastStopOdo = this.odo;
      const dead = !this.steps[0].edge.next[this.steps[0].dir].length && this.headLeft() < 30;
      if ((st && st.kind === 'terminus') || dead) this.reverse();
    }
    this.extend();
    if (this.state === 'hold') {
      this.v = 0;
      this.holdT += dt;
      if (this.authorityDist() < 25) {
        this.holdReason = this.waitReason || 'signal';
        return;
      }
      this.state = 'run';
      this.holdReason = null;
      if (this.atStation) this.events.push('depart');
      this.atStation = null;
    }

    const vcap = this.vmax * (1 + this.boost);
    const D = this.authorityDist();
    const tg = (this.target = this.nextStop());
    let vt = vcap;
    vt = Math.min(vt, Math.sqrt(2 * DECEL * Math.max(0, D)));
    if (tg) vt = Math.min(vt, Math.sqrt(2 * DECEL * Math.max(0, tg.d)));
    // speed limits: through turnouts, on branch lines
    for (const st of this.steps) vt = Math.min(vt, st.edge.vlim);
    let acc0 = this.headLeft();
    for (const a of this.ahead) {
      if (a.edge.vlim < vt) vt = Math.min(vt, Math.sqrt(a.edge.vlim * a.edge.vlim + 2 * DECEL * acc0));
      acc0 += a.edge.len;
    }
    // gradients: the whole train's weight pulls back on a climb, so the speed it can hold drops
    // (a heavy freight crawls up the pass); downhill the driver holds it back on the brakes
    const g = (this.gradeAt(0) + this.gradeAt(this.len / 2) + this.gradeAt(this.len)) / 3;
    this.grade = g;
    const up = Math.max(0, g);
    if (up > 0) vt = Math.min(vt, vcap * Math.max(0.3, 1 - this.climb * up));
    else if (g < 0) vt = Math.min(vt, vcap * Math.max(0.65, 1 + 7 * g));
    const acc = ACCEL * (1 + Math.max(0, this.boost) * 0.8) * Math.max(0.2, 1 - this.climb * 1.3 * up);
    const v0 = this.v;
    if (this.v < vt) this.v = Math.min(vt, this.v + acc * dt);
    else this.v = Math.max(vt, this.v - DECEL * 2 * dt);
    // how hard the engine works (0..1): accelerating, or holding speed up a gradient
    const work = Math.max(this.v > v0 + 1e-4 ? 0.75 : 0, Math.min(1, this.climb * up * 4)) * Math.min(1, 0.3 + this.v / 4);
    this.load += (work - this.load) * Math.min(1, dt * 1.5);

    let step = Math.min(this.v * dt, Math.max(0, D));
    if (tg && (step >= tg.d - 0.02 || (tg.d < 0.3 && this.v < 0.5))) {
      step = Math.max(0, Math.min(step, tg.d));
      this.v = 0;
      this.state = 'dwell';
      this.atStation = tg.st;
      this.dwell = DWELL[tg.st.kind] || 15;
      this.events.push('arrive');
    }
    this.advance(step);
    this.release();
    this.hornChecks();
  }

  advance(step) {
    this.odo += step;
    this.s += this.steps[0].dir * step;
    for (let guard = 0; guard < 8; guard++) {
      const st = this.steps[0];
      const over = st.dir > 0 ? this.s - st.edge.len : -this.s;
      if (over <= 0) break;
      let nx = this.ahead.shift();
      if (!nx && this.cfg.fixed) {
        const n = st.edge.next[st.dir][0];
        nx = n && { edge: n.edge, dir: n.dir, node: n.node };
      }
      if (!nx) {
        this.s = st.dir > 0 ? st.edge.len : 0;
        break;
      }
      this.steps.unshift({ edge: nx.edge, dir: nx.dir, node: nx.node });
      this.recent.push({ node: nx.node, time: this.time });
      if (this.recent.length > 40) this.recent.shift();
      this.s = nx.dir > 0 ? over : nx.edge.len - over;
    }
    if (this.cfg.fixed && this.steps.length > 3) this.steps.length = 3;
  }

  hornChecks() {
    for (const line of this.rail.hornLines) {
      for (const hp of line.hornPoints) {
        const r = this.distTo(line, hp.s, 420);
        let ok = !!r;
        if (ok && hp.dir) ok = line.bidir ? hp.dir === r.dir : hp.dir > 0;
        const d = ok ? r.d : 1e9;
        const prev = this.hornPrev.get(hp);
        const th = hp.kind === 'tunnel' ? 280 : 330;
        if (prev !== undefined && prev > th && d <= th) this.events.push(hp.kind);
        this.hornPrev.set(hp, d);
      }
    }
    const tg = this.target;
    if (tg && tg.kind === 'stop') {
      const prev = this.hornPrev.get('stop');
      if (prev !== undefined && prev > 650 && tg.d <= 650) this.events.push('approach');
      this.hornPrev.set('stop', tg.d);
    }
  }

  /** Is the point `offset` metres behind the head (negative: ahead) inside a tunnel? */
  inTunnel(offset = 0) {
    const p = this.posAt(offset);
    const s = p.edge.path.baseS(p.t);
    return p.edge.line.tunnels.some((t) => s >= t.sa && s <= t.sb);
  }

  onBridge(bridges) {
    return bridges.some((b) => this.coversBase(b.line, b.s0) || this.coversBase(b.line, b.s1) || this.coversBase(b.line, (b.s0 + b.s1) / 2));
  }

  status() {
    if (this.state === 'dwell') return { kind: 'dwell', name: this.atStation.name, t: Math.ceil(this.dwell) };
    if (this.state === 'hold') return { kind: 'hold', reason: this.holdReason, name: this.atStation?.name, other: this.yieldInfo?.train.name };
    if (this.yieldInfo && this.v < 0.5) return { kind: 'hold', reason: 'yield', other: this.yieldInfo.train.name };
    if (this.yieldInfo) return { kind: 'toyield', other: this.yieldInfo.train.name };
    const tg = this.target;
    if (tg && tg.kind === 'stop') return { kind: tg.d < 900 ? 'near' : 'next', name: tg.st.name, d: tg.d };
    if (this.v < 0.5 && this.authorityDist() < 40) return { kind: 'wait', reason: this.waitReason };
    const ln = this.line;
    if (ln.branch || ln.region) return { kind: 'branch', name: ln.name };
    return { kind: 'run' };
  }
}

/* ================================================================== */
/* Steam: soft round puffs rendered as one Points object.             */
/* ================================================================== */
export class Smoke {
  constructor(scene, max = 360) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max).fill(1e9);
    this.life = new Float32Array(max).fill(1);
    this.next = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    this.uniforms = { scale: { value: 800 }, color: { value: new THREE.Color(0xe6e4e0) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float size; attribute float alpha; varying float vA; uniform float scale;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(512.0, size * scale / max(0.5, -mv.z));
          vA = alpha;
        }`,
      fragmentShader: `
        uniform vec3 color; varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          float a = smoothstep(0.5, 0.05, r) * vA;
          gl_FragColor = vec4(color * (0.85 + 0.15 * (1.0 - r * 2.0)), a);
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }
  emit(p, vx, vz, strength) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.3;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.3;
    this.vel[i * 3] = vx * 0.15 + (Math.random() - 0.5) * 0.6;
    this.vel[i * 3 + 1] = 2.5 + strength * 2.5 + Math.random();
    this.vel[i * 3 + 2] = vz * 0.15 + (Math.random() - 0.5) * 0.6;
    this.age[i] = 0;
    this.life[i] = 3 + Math.random() * 2.5;
  }
  update(dt, night) {
    this.uniforms.color.value.setScalar(0.92 - night * 0.62);
    for (let i = 0; i < this.max; i++) {
      const a = (this.age[i] += dt);
      const t = a / this.life[i];
      if (t >= 1) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      const k = Math.exp(-dt * 0.6);
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 1] *= k;
      this.vel[i * 3 + 2] *= k;
      this.vel[i * 3] += dt * 0.5; // light breeze
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = 1.2 + t * 7;
      this.alpha[i] = 0.55 * (1 - t) * Math.min(1, a * 6);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.size.needsUpdate = true;
    this.points.geometry.attributes.alpha.needsUpdate = true;
  }
}

/* ================================================================== */
export class Railway {
  constructor(scene, world) {
    this.world = world;
    this.graph = world.graph;
    this.trains = [];
    this.hornLines = world.lines.filter((l) => l.hornPoints && l.hornPoints.length);
    TRAIN_DEFS.forEach((cfg, i) => {
      const t = new Train(this, cfg, i);
      this.trains.push(t);
      scene.add(t.group);
    });
    for (const t of this.trains) this.place(t);
    for (const t of this.trains) t.placeCars();
    this.smoke = new Smoke(scene);
    this._p = new THREE.Vector3();
  }

  place(t) {
    const st0 = t.cfg.start;
    const line = this.world[st0.line];
    const E = this.graph.edges.filter((e) => e.line === line);
    if (st0.station) {
      const st = line.stations.find((s) => s.name === st0.station);
      const dir = st0.dir || 1;
      const cands = E.filter((e) => e.stops.some((x) => x.st === st) && (dir > 0 || !e.oneway));
      for (const e of cands.sort((a, b) => (a.lane === 0) - (b.lane === 0))) {
        if (e.owner || !t.allowEdge(e)) continue;
        const sp = e.stops.find((x) => x.st === st);
        let ht = sp.t + (dir * t.len) / 2;
        if (st.kind === 'terminus' && e.deadB) ht = Math.min(ht, e.len - 4);
        ht = Math.min(e.len, Math.max(0, ht));
        if (t.placeAt(e, ht, dir)) {
          t.state = 'dwell';
          t.dwell = st0.dwell;
          t.atStation = st;
          return;
        }
      }
    }
    // somewhere on the line, not in a station zone, on a free block
    let s = (st0.at || 0) * line.path.length;
    for (let k = 0; k < 60; k++, s += 90) {
      const sb = line.closed ? line.path.wrap(s) : s;
      const e = E.find((q) => !q.zone && !q.lane && sb >= q.path.s0 && sb <= q.path.s0 + q.len);
      if (!e || e.owner) continue;
      const tt = sb - e.path.s0;
      if (tt < t.len * 0.3 && !line.solo) continue;
      if (t.placeAt(e, tt, 1)) {
        t.v = t.vmax * (t.cfg.fixed ? 1 : 0.6);
        return;
      }
    }
    console.warn('could not place', t.name);
  }

  update(dt, night) {
    for (const t of this.trains) t.update(dt);
    if (dt > 0) {
      for (const t of this.trains) {
        for (const car of t.cars) {
          if (!car.smoke) continue;
          if (t.inTunnel(car.center)) continue;
          car.acc = (car.acc || 0) + dt * (1.5 + t.v * 0.9);
          car.obj.updateMatrixWorld();
          while (car.acc > 1) {
            car.acc -= 1;
            this._p.copy(car.smoke).applyMatrix4(car.obj.matrixWorld);
            const ry = car.obj.rotation.y;
            const fw = car.flip ? -1 : 1;
            this.smoke.emit(this._p, -Math.sin(ry) * t.v * fw, -Math.cos(ry) * t.v * fw, Math.min(1, t.v / 10 + (t.state === 'run' ? 0.3 : 0)));
          }
        }
      }
    }
    this.smoke.update(dt, night);
  }
}
