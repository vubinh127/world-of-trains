import * as THREE from 'three';
import { buildCoach, buildElectricLoco, buildDieselLoco, buildHighSpeedPower, buildSteamLoco, buildTender, buildDMU, buildWagon, makeCarMesh, carMats } from './rollingstock.js';

export { carMats };

const ACCEL = 0.55; // m/s²
const DECEL = 0.75; // m/s² service braking
const SAFE = 70; // metres kept behind the tail of the train ahead
const FOUL_MARGIN = 8; // metres kept before a fouling point
const SWITCH_V = 15; // m/s through turnouts into a loop
const GAP = 0.9; // between car bodies
const DWELL = { big: 20, pass: 12, terminus: 25 };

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
    line: 'main',
    vmax: 30,
    stops: 'big',
    horn: 'electric',
    color: '#2659a8',
    start: { station: 'Ga Trung Tâm', dwell: 6 },
    cars: [['eloco', PAL.express], ...Array(6).fill(['coach', PAL.expressCoach])],
  },
  {
    name: 'Sao Băng',
    kind: 'Tàu cao tốc',
    line: 'main',
    vmax: 40,
    stops: 'big',
    horn: 'hs',
    color: '#d62a2a',
    start: { at: 0.27 },
    cars: [['hs', PAL.hs], ...Array(5).fill(['hsCoach', PAL.hs]), ['hs', PAL.hs, true]],
  },
  {
    name: 'Tàu hàng H12',
    kind: 'Tàu hàng · đầu máy diesel',
    line: 'main',
    vmax: 18,
    stops: 'none',
    yields: true,
    horn: 'diesel',
    color: '#e0702a',
    start: { at: 0.5 },
    cars: [['dloco', PAL.freight], ['cont', PAL.contBlue], ['box', PAL.box], ['tank', PAL.tank], ['cont', PAL.contRed], ['tank', PAL.tank], ['box', PAL.box], ['cont', PAL.contGreen], ['cont', PAL.contBlue]],
  },
  {
    name: 'Di Sản',
    kind: 'Tàu hơi nước du lịch',
    line: 'main',
    vmax: 15,
    stops: 'all',
    yields: true,
    horn: 'steam',
    color: '#1f3d30',
    start: { station: 'Ga Mây Trắng', dwell: 4 },
    cars: [['steam', PAL.steam], ['tender', PAL.steam], ['heritage', PAL.heritage], ['heritage', PAL.heritage], ['heritage', PAL.heritage]],
  },
  {
    name: 'Mây Ngàn 1',
    kind: 'Tàu tự hành diesel · tuyến núi',
    line: 'mountain',
    vmax: 20,
    stops: 'all',
    horn: 'dmu',
    color: '#2b9a5a',
    start: { station: 'Ga Trung Tâm', dir: 1, dwell: 8 },
    cars: [['dmuCab', PAL.dmuA], ['coach', PAL.dmuA], ['dmuCab', PAL.dmuA, true]],
  },
  {
    name: 'Mây Ngàn 2',
    kind: 'Tàu tự hành diesel · tuyến núi',
    line: 'mountain',
    vmax: 20,
    stops: 'all',
    horn: 'dmu',
    color: '#2b7bd9',
    start: { station: 'Ga Thung Lũng Mây', dir: -1, dwell: 18 },
    cars: [['dmuCab', PAL.dmuB], ['coach', PAL.dmuB], ['dmuCab', PAL.dmuB, true]],
  },
];

/* ================================================================== */
export class Train {
  constructor(rail, cfg, id) {
    const d = defs();
    this.rail = rail;
    this.id = id;
    this.cfg = cfg;
    this.name = cfg.name;
    this.kind = cfg.kind;
    this.line = rail.world[cfg.line];
    this.path = this.line.path;
    this.closed = this.path.closed;
    this.vmax = cfg.vmax;
    this.horn = cfg.horn;
    this.color = cfg.color;
    this.stopsAt = STOPS[cfg.stops];
    this.yields = !!cfg.yields;
    this.dir = 1;
    this.s = 0;
    this.v = 0;
    this.boost = 0;
    this.input = 0;
    this.group = new THREE.Group();
    this.cars = cfg.cars.map(([key, pal, flip]) => {
      const def = d[key];
      const obj = makeCarMesh(def, pal, this);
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
    this.lanes = new Map();
    this.state = 'run';
    this.dwell = 0;
    this.holdT = 0;
    this.holdReason = null;
    this.atStation = null;
    this.lastStop = null;
    this.yieldInfo = null;
    this.pending = null;
    this.target = null;
    this.events = [];
    this.hornPrev = new Map();
    this._f = { x: 0, z: 0 };
    this._r = { x: 0, z: 0 };
    this._t = { x: 0, z: 0 };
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
  get tailS() {
    return this.s - this.dir * this.len;
  }
  /** Distance from a to b in the direction of travel (closed lines: always 0..L). */
  ahead(a, b) {
    if (this.closed) return this.path.wrap(this.dir * (b - a));
    return this.dir * (b - a);
  }
  distAhead(s) {
    return this.ahead(this.s, s);
  }
  /** Is arc length s under the train (with some padding)? */
  covers(s, pad = 0) {
    let d = this.ahead(s, this.s);
    if (this.closed && d > this.path.length - pad) d -= this.path.length;
    return d >= -pad && d <= this.len + pad;
  }
  laneIn(z) {
    const c = this.lanes.get(z);
    return c ? c.lane : 0;
  }
  zoneAt(s) {
    for (const z of this.line.zones) if (z.local(s) >= 0) return z;
    return null;
  }
  offsetAt(s) {
    for (const z of this.line.zones) {
      if (z.local(s) >= 0) {
        const c = this.lanes.get(z);
        return c ? c.lane * z.factor(s) : 0;
      }
    }
    return 0;
  }
  sampleTrack(s, out) {
    this.path.sample(s, out);
    const o = this.offsetAt(s);
    if (o) {
      this.path.tangent(s, this._t);
      out.x += this._t.z * o;
      out.z -= this._t.x * o;
    }
    return out;
  }

  placeCars() {
    const f = this._f;
    const r = this._r;
    for (const car of this.cars) {
      const b = car.def.bogie;
      const c = this.s - this.dir * car.center;
      this.sampleTrack(c + this.dir * b, f);
      this.sampleTrack(c - this.dir * b, r);
      car.obj.position.set((f.x + r.x) / 2, 0, (f.z + r.z) / 2);
      car.obj.rotation.y = Math.atan2(f.x - r.x, f.z - r.z) + (car.flip ? Math.PI : 0);
    }
  }

  /* ---------- lanes through stations and passing loops ---------- */
  fasterBehind() {
    let best = null;
    let bd = 2200;
    for (const t of this.rail.trains) {
      if (t === this || t.line !== this.line || t.vmax < this.vmax * 1.2) continue;
      const d = this.path.wrap(this.tailS - t.s);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  }

  mainBlocked(z) {
    return this.rail.trains.some((t) => t !== this && t.line === this.line && t.laneIn(z) === 0 && t.v < 1 && (z.local(t.s) >= 0 || z.local(t.tailS) >= 0));
  }

  chooseLane(z) {
    if (!this.closed) return this.dir > 0 ? 0 : z.lanes[0];
    const st = z.station;
    const free = (l) => !z.reserved.has(l) || z.reserved.get(l) === this;
    if (st && this.stopsAt(st)) {
      const opts = st.platformLanes.filter((l) => l !== 0 && free(l));
      if (opts.length) {
        const lane = opts[Math.floor(Math.random() * opts.length)];
        if (this.yields) {
          const f = this.fasterBehind();
          if (f) this.yieldInfo = { zone: z, train: f, greeted: false };
        }
        return lane;
      }
      return st.platformLanes.includes(0) ? 0 : null;
    }
    const loops = z.lanes.filter(free);
    if (this.yields && loops.length) {
      const f = this.fasterBehind();
      if (f) {
        this.yieldInfo = { zone: z, train: f, greeted: false };
        return loops[0];
      }
    }
    if (loops.length && this.mainBlocked(z)) return loops[0];
    return 0;
  }

  decideLanes() {
    this.pending = null;
    const dDec = Math.max(1300, (this.v * this.v) / (2 * DECEL) + 450);
    // only the next zone ahead, and only once every train in front of us has chosen its lane there
    let next = null;
    let nd = Infinity;
    for (const z of this.line.zones) {
      if (z.local(this.s) >= 0) continue;
      const d = this.distAhead(this.dir > 0 ? z.s0 : z.s1);
      if (d >= 0 && d < nd) {
        nd = d;
        next = z;
      }
    }
    for (const z of this.line.zones) {
      if (this.lanes.has(z) || z !== next) continue;
      const entry = this.dir > 0 ? z.s0 : z.s1;
      const d = nd;
      if (d > dDec) continue;
      if (this.closed && this.rail.trains.some((t) => t !== this && t.line === this.line && !t.lanes.has(z) && z.local(t.s) < 0 && t.distAhead(entry) < d)) {
        this.pending = d < 400 ? z : null;
        continue;
      }
      const lane = this.chooseLane(z);
      if (lane === null) {
        this.pending = z;
        continue;
      }
      this.lanes.set(z, { lane, entered: false });
      if (lane !== 0) z.reserved.set(lane, this);
    }
  }

  releaseLanes() {
    for (const [z, c] of this.lanes) {
      const hIn = z.local(this.s) >= 0;
      const tIn = z.local(this.tailS) >= 0;
      if (hIn) c.entered = true;
      if (z.exitLock === this) {
        const u = z.local(this.tailS);
        if (u < 0 || (this.dir > 0 ? u > z.len - z.foul : u < z.foul)) z.exitLock = null;
      }
      if (c.entered && !hIn && !tIn) {
        this.lanes.delete(z);
        if (z.reserved.get(c.lane) === this) z.reserved.delete(c.lane);
        if (z.exitLock === this) z.exitLock = null;
        if (this.yieldInfo && this.yieldInfo.zone === z) this.yieldInfo = null;
      }
    }
  }

  /* ---------- the train ahead on the same track (closed lines) ---------- */
  gapTo(B) {
    const P = this.path;
    const L = P.length;
    const headU = P.wrap(B.s - this.s);
    const tailU = headU - B.len;
    const lo = Math.max(tailU, 0);
    const hi = headU;
    if (hi < lo) return null;
    let a = Infinity;
    let b = -Infinity;
    for (const z of this.line.zones) {
      if (this.laneIn(z) === B.laneIn(z)) continue;
      if (z.local(B.s) < 0 && z.local(B.tailS) < 0) continue;
      a = P.wrap(z.s0 + z.foul - this.s);
      if (a > L - z.len) a -= L;
      b = a + z.len - 2 * z.foul;
      break;
    }
    if (lo <= a || lo >= b) return { d: lo, m: lo === tailU ? SAFE : 0 };
    if (hi >= b) return { d: b, m: FOUL_MARGIN };
    return null;
  }

  obstacle() {
    if (!this.closed) return null;
    let best = null;
    for (const t of this.rail.trains) {
      if (t === this || t.line !== this.line) continue;
      const g = this.gapTo(t);
      if (g && (!best || g.d - g.m < best.d - best.m)) best = g;
    }
    return best;
  }

  /* ---------- open (single track) line: sections ---------- */
  nextSection() {
    const secs = this.line.sections;
    const z = this.zoneAt(this.s);
    if (z) return this.dir > 0 ? secs.find((s) => s.from >= z.s1 - 1) : secs.find((s) => s.to <= z.s0 + 1);
    return secs.find((s) => this.s >= s.from - 1 && this.s <= s.to + 1);
  }

  releaseSections() {
    if (this.closed) return;
    const lo = Math.min(this.s, this.tailS);
    const hi = Math.max(this.s, this.tailS);
    for (const sec of this.line.sections) {
      if (sec.holder !== this) continue;
      const overlap = lo < sec.hi && hi > sec.lo;
      if (overlap) sec.entered = true;
      else if (sec.entered) {
        sec.holder = null;
        sec.entered = false;
      }
    }
  }

  /* ---------- where must we stop next? ---------- */
  nextTarget() {
    const L = this.path.length;
    let best = null;
    const consider = (d, kind, st) => {
      if (!best || d < best.d) best = { d, kind, st };
    };
    for (const st of this.line.stations) {
      if (!this.stopsAt(st)) continue;
      const sp = st.s + (this.dir * this.len) / 2;
      const d = this.distAhead(sp);
      if (st === this.lastStop && d < 5) continue;
      if (!this.closed && d < -0.5) continue;
      if (this.closed && d > L - 1) continue;
      consider(Math.max(0, d), 'stop', st);
    }
    if (this.pending) consider(this.distAhead(this.dir > 0 ? this.pending.s0 : this.pending.s1) - 15, 'wait', null);
    if (this.yieldInfo && this.laneIn(this.yieldInfo.zone) !== 0 && !this.yieldInfo.released) {
      const z = this.yieldInfo.zone;
      const st = z.station;
      if (!(st && this.stopsAt(st))) consider(this.distAhead(z.s1 - z.foul - FOUL_MARGIN), 'yield', st);
    }
    if (!this.closed) {
      for (const sec of this.line.sections) {
        if (sec.holder === this) continue;
        const w = sec.wait[this.dir];
        if (w === undefined) continue;
        const d = this.distAhead(w);
        if (d >= -1) consider(Math.max(0, d), 'wait', null);
      }
    }
    return best;
  }

  /* ---------- departure checks ---------- */
  yieldPassed() {
    const yi = this.yieldInfo;
    const z = yi.zone;
    const F = yi.train;
    const fx = z.s1 - z.foul;
    return this.path.wrap(F.tailS - fx) < this.path.length / 2 && F.laneIn(z) !== this.laneIn(z) && z.local(F.tailS) < 0;
  }

  gateClear(z) {
    const fx = z.s1 - z.foul;
    const L = this.path.length;
    for (const t of this.rail.trains) {
      if (t === this || t.line !== this.line || t.laneIn(z) !== 0) continue;
      // a train standing outside the zone (waiting for a platform) is no danger: it would see us first
      if (t.v < 0.5 && z.local(t.s) < 0) continue;
      const d = this.path.wrap(fx - t.s);
      if (d < L / 2 && d < 320 + ((t.v * t.v) / (2 * DECEL)) * 1.3) return false;
    }
    return true;
  }

  canDepart() {
    if (this.closed) {
      const z = this.zoneAt(this.s);
      const lane = z ? this.laneIn(z) : 0;
      if (this.yieldInfo && this.yieldInfo.zone === z && lane !== 0) {
        const passed = this.yieldPassed();
        if (passed && !this.yieldInfo.greeted) {
          this.yieldInfo.greeted = true;
          this.yieldInfo.train.events.push('greet');
        }
        if (!passed && this.holdT < 90) {
          this.holdReason = 'yield';
          return false;
        }
      }
      if (z && lane !== 0) {
        if ((z.exitLock && z.exitLock !== this) || !this.gateClear(z)) {
          this.holdReason = 'gate';
          return false;
        }
        z.exitLock = this;
      }
      if (this.yieldInfo) this.yieldInfo.released = true;
      return true;
    }
    const sec = this.nextSection();
    if (sec && sec.holder !== this) {
      if (sec.holder) {
        this.holdReason = 'section';
        return false;
      }
      sec.holder = this;
      sec.entered = false;
    }
    return true;
  }

  reverse() {
    this.s = this.tailS;
    this.dir = -this.dir;
    this.cars.reverse();
    for (const c of this.cars) c.flip = !c.flip;
    this.layout();
    this.hornPrev.clear();
    this.events.push('reverse');
  }

  /* ---------- per frame ---------- */
  update(dt) {
    if (dt > 0) this.move(dt);
    this.placeCars();
  }

  move(dt) {
    // user throttle: holds push the boost, letting go returns to the timetable speed
    if (this.input) this.boost = Math.max(-0.9, Math.min(0.9, this.boost + this.input * dt * 0.45));
    else this.boost += (0 - this.boost) * Math.min(1, dt * 0.35);
    if (Math.abs(this.boost) < 0.003 && !this.input) this.boost = 0;

    this.decideLanes();

    if (this.state === 'dwell') {
      this.v = 0;
      this.dwell -= dt;
      if (this.dwell > 0) return;
      this.dwell = 0;
      this.state = 'hold';
      this.holdT = 0;
      const st = this.atStation;
      if (st && st.kind === 'terminus' && (st.s < this.path.length / 2 ? this.dir < 0 : this.dir > 0)) this.reverse();
    }
    if (this.state === 'hold') {
      this.v = 0;
      this.holdT += dt;
      if (!this.canDepart()) return;
      this.state = 'run';
      this.holdReason = null;
      if (this.atStation) {
        this.lastStop = this.atStation;
        this.events.push('depart');
      }
      this.atStation = null;
    }

    const vcap = this.vmax * (1 + this.boost);
    const tg = (this.target = this.nextTarget());
    let vt = vcap;
    if (tg) vt = Math.min(vt, Math.sqrt(2 * DECEL * Math.max(0, tg.d)));
    const ob = this.obstacle();
    if (ob) vt = Math.min(vt, Math.sqrt(2 * DECEL * Math.max(0, ob.d - ob.m)));
    // turnout speed limit when running into / through a loop
    for (const z of this.line.zones) {
      const lane = this.laneIn(z);
      if (lane === 0) continue;
      const inside = z.local(this.s) >= 0 || z.local(this.tailS) >= 0;
      if (inside) vt = Math.min(vt, SWITCH_V);
      else {
        const d = this.distAhead(this.dir > 0 ? z.s0 : z.s1);
        if (d >= 0) vt = Math.min(vt, Math.sqrt(SWITCH_V * SWITCH_V + 2 * DECEL * d));
      }
    }
    const acc = ACCEL * (1 + Math.max(0, this.boost) * 0.8);
    if (this.v < vt) this.v = Math.min(vt, this.v + acc * dt);
    else this.v = Math.max(vt, this.v - DECEL * 2 * dt);

    let step = this.v * dt;
    if (ob) step = Math.min(step, Math.max(0, ob.d - ob.m * 0.5));
    if (tg && (step >= tg.d - 0.02 || (tg.d < 0.3 && this.v < 0.5))) {
      step = Math.max(0, Math.min(step, tg.d));
      if (tg.kind === 'stop') {
        this.v = 0;
        this.state = 'dwell';
        this.atStation = tg.st;
        this.dwell = DWELL[tg.st.kind] || 15;
        this.events.push('arrive');
      } else if (tg.kind === 'yield') {
        this.v = 0;
        this.state = 'hold';
        this.holdT = 0;
        this.holdReason = 'yield';
      } else this.v = 0;
    }
    const prevS = this.s;
    this.s += this.dir * step;
    this.s = this.closed ? this.path.wrap(this.s) : Math.min(this.path.length - 1, Math.max(1, this.s));
    this.releaseLanes();
    this.releaseSections();
    this.hornChecks(prevS);
  }

  hornChecks() {
    for (const hp of this.line.hornPoints) {
      if (hp.dir && this.closed && hp.dir < 0) continue;
      if (hp.dir && !this.closed && hp.dir !== this.dir) continue;
      const d = this.distAhead(hp.s);
      const prev = this.hornPrev.get(hp);
      const th = hp.kind === 'tunnel' ? 280 : 330;
      if (prev !== undefined && prev > th && d <= th && d > 0) this.events.push(hp.kind);
      this.hornPrev.set(hp, d);
    }
    const tg = this.target;
    if (tg && tg.kind === 'stop') {
      const prev = this.hornPrev.get('stop');
      if (prev !== undefined && prev > 650 && tg.d <= 650) this.events.push('approach');
      this.hornPrev.set('stop', tg.d);
    }
  }

  /** Is the point `offset` metres behind the head inside a tunnel? */
  inTunnel(offset = 0) {
    const s = this.s - this.dir * offset;
    const ss = this.closed ? this.path.wrap(s) : s;
    return this.line.tunnels.some((t) => ss >= t.sa && ss <= t.sb);
  }

  onBridge(bridges) {
    return bridges.some((b) => b.line === this.line && (this.covers(b.s0) || this.covers(b.s1) || this.covers((b.s0 + b.s1) / 2)));
  }

  status() {
    if (this.state === 'dwell') return { kind: 'dwell', name: this.atStation.name, t: Math.ceil(this.dwell) };
    if (this.state === 'hold') {
      return { kind: 'hold', reason: this.holdReason, name: this.atStation?.name, other: this.yieldInfo?.train.name };
    }
    const tg = this.target;
    if (tg && tg.kind === 'yield') return { kind: 'toyield', other: this.yieldInfo?.train.name };
    if (tg && tg.kind === 'stop') return { kind: tg.d < 900 ? 'near' : 'next', name: tg.st.name, d: tg.d };
    if (tg && tg.kind === 'wait' && tg.d < 400) return { kind: 'wait' };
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
    this.trains = [];
    // single-track sections of the mountain line: extended to the fouling points, with wait points
    for (const line of world.lines) {
      if (line.closed) continue;
      const z = line.stations.find((s) => s.zone).zone;
      z.foul = z.foul ?? z.ramp * 0.6;
      const [s0, s1] = line.sections;
      Object.assign(s0, { lo: -1e9, hi: z.s0 + z.foul, wait: { [-1]: z.s0 + z.foul + FOUL_MARGIN }, entered: false });
      Object.assign(s1, { lo: z.s1 - z.foul, hi: 1e9, wait: { 1: z.s1 - z.foul - FOUL_MARGIN }, entered: false });
    }
    TRAIN_DEFS.forEach((cfg, i) => {
      const t = new Train(this, cfg, i);
      this.trains.push(t);
      scene.add(t.group);
    });
    for (const t of this.trains) this.place(t);
    for (const t of this.trains) t.placeCars();
    this.smoke = new Smoke(scene);
    this._p = new THREE.Vector3();
    this.smokeAcc = 0;
  }

  place(t) {
    const st0 = t.cfg.start;
    const P = t.path;
    if (st0.station) {
      const st = t.line.stations.find((s) => s.name === st0.station);
      t.dir = st0.dir || 1;
      t.s = st.s + (t.dir * t.len) / 2;
      if (st.zone) {
        const lane = st.platformLanes.find((l) => l !== 0 && !st.zone.reserved.has(l)) ?? 0;
        t.lanes.set(st.zone, { lane, entered: true });
        if (lane) st.zone.reserved.set(lane, t);
      }
      t.state = 'dwell';
      t.dwell = st0.dwell;
      t.atStation = st;
      if (!t.closed) {
        const sec = t.line.sections.find((s) => t.s >= s.from - 1 && t.s <= s.to + 1);
        sec.holder = t;
        sec.entered = true;
      }
    } else {
      let s = st0.at * P.length;
      // never start inside a station zone
      for (let k = 0; k < 10; k++) {
        const z = t.line.zones.find((z) => z.local(s) >= 0 || z.local(s - t.len) >= 0);
        if (!z) break;
        s = z.s1 + t.len + 30;
      }
      t.s = P.wrap(s);
      t.v = t.vmax * 0.8;
    }
  }

  update(dt, night) {
    for (const t of this.trains) t.update(dt);
    // steam puffs from the chimney: faster beats when running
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
