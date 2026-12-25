import * as THREE from 'three';

export const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* A spline resampled every ~1 m for fast lookups (closed or open).   */
/* ------------------------------------------------------------------ */
export class TrackPath {
  constructor(name, controlPoints, closed = true) {
    this.name = name;
    this.closed = closed;
    const pts3 = controlPoints.map((p) => (p.isVector3 ? p : new THREE.Vector3(p[0], 0, p[1])));
    const curve = new THREE.CatmullRomCurve3(pts3, closed, 'centripetal');
    curve.arcLengthDivisions = 10000;
    this.length = curve.getLength();
    const n = Math.ceil(this.length);
    const pts = curve.getSpacedPoints(n);
    this.n = n;
    this.count = closed ? n : n + 1;
    this.step = this.length / n;
    this.xs = new Float64Array(this.count);
    this.zs = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      this.xs[i] = pts[i].x;
      this.zs[i] = pts[i].z;
    }
  }

  wrap(s) {
    const L = this.length;
    if (!this.closed) return Math.min(L, Math.max(0, s));
    return ((s % L) + L) % L;
  }

  /** Signed distance travelled from a to b along the path (closed: always forward, 0..L). */
  ahead(from, to) {
    return this.closed ? this.wrap(to - from) : to - from;
  }

  sample(s, out) {
    const f = this.wrap(s) / this.step;
    const i = Math.floor(f);
    const t = f - i;
    let i0, i1;
    if (this.closed) {
      i0 = i % this.n;
      i1 = (i + 1) % this.n;
    } else {
      i0 = Math.min(i, this.count - 1);
      i1 = Math.min(i + 1, this.count - 1);
    }
    out.x = this.xs[i0] + (this.xs[i1] - this.xs[i0]) * t;
    out.z = this.zs[i0] + (this.zs[i1] - this.zs[i0]) * t;
    return out;
  }

  tangent(s, out) {
    const a = this.sample(s - 1, { x: 0, z: 0 });
    const b = this.sample(s + 1, { x: 0, z: 0 });
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    out.x = dx / l;
    out.z = dz / l;
    return out;
  }

  /** Nearest arc length to a world point (brute force, for setup only). */
  project(x, z) {
    let best = Infinity;
    let bs = 0;
    for (let i = 0; i < this.count; i++) {
      const d = (this.xs[i] - x) ** 2 + (this.zs[i] - z) ** 2;
      if (d < best) {
        best = d;
        bs = i * this.step;
      }
    }
    return bs;
  }
}

/**
 * A passing-loop / station zone on a line: between s0 and s1 extra parallel tracks
 * ("lanes", lateral offsets in metres) branch off the main track through S-curves.
 */
export class Zone {
  constructor(line, s0, s1, lanes, ramp = 48) {
    this.line = line;
    this.s0 = s0;
    this.s1 = s1;
    this.len = line.path.closed ? line.path.wrap(s1 - s0) : s1 - s0;
    this.lanes = lanes; // e.g. [-5, 5]
    this.ramp = ramp;
    this.reserved = new Map(); // lane -> train
    this.exitLock = null;
  }
  /** Local coordinate inside the zone, or -1 if outside. */
  local(s) {
    const u = this.line.path.closed ? this.line.path.wrap(s - this.s0) : s - this.s0;
    return u >= 0 && u <= this.len ? u : -1;
  }
  /** 0..1 how far a lane has diverged at arc length s. */
  factor(s) {
    const u = this.local(s);
    if (u < 0) return 0;
    return smooth(0, this.ramp, u) * smooth(this.len, this.len - this.ramp, u);
  }
}

/** Geometry helper: the track of one lane of a zone, usable by sweep(). */
export class LanePath {
  constructor(base, zone, lane) {
    this.base = base;
    this.zone = zone;
    this.lane = lane;
    this.length = zone.len;
    this.closed = false;
    this._p = { x: 0, z: 0 };
    this._t = { x: 0, z: 0 };
  }
  wrap(s) {
    return Math.min(this.length, Math.max(0, s));
  }
  sample(t, out) {
    const s = this.zone.s0 + this.wrap(t);
    this.base.sample(s, out);
    this.base.tangent(s, this._t);
    const o = this.lane * this.zone.factor(s);
    out.x += this._t.z * o;
    out.z -= this._t.x * o;
    return out;
  }
  tangent(t, out) {
    const a = this.sample(t - 1, { x: 0, z: 0 });
    const b = this.sample(t + 1, { x: 0, z: 0 });
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    out.x = dx / l;
    out.z = dz / l;
    return out;
  }
}

/* Spatial hash of path samples: nearest path point (distance, path index, arc length). */
export class PathField {
  constructor(paths, cell = 150, step = 4) {
    this.cell = cell;
    this.grid = new Map();
    this._n = { d: 0, path: -1, s: 0 };
    paths.forEach((p, pi) => {
      for (let s = 0; s <= p.length; s += step) {
        const q = p.sample(s, { x: 0, z: 0 });
        const key = this.key(Math.floor(q.x / cell), Math.floor(q.z / cell));
        let arr = this.grid.get(key);
        if (!arr) this.grid.set(key, (arr = []));
        arr.push(q.x, q.z, pi, s);
      }
    });
  }
  key(ix, iz) {
    return ix * 100000 + iz;
  }
  nearest(x, z, out = this._n) {
    const ix = Math.floor(x / this.cell);
    const iz = Math.floor(z / this.cell);
    let best = this.cell * this.cell;
    let bp = -1;
    let bs = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const arr = this.grid.get(this.key(ix + dx, iz + dz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i += 4) {
          const ddx = arr[i] - x;
          const ddz = arr[i + 1] - z;
          const d = ddx * ddx + ddz * ddz;
          if (d < best) {
            best = d;
            bp = arr[i + 2];
            bs = arr[i + 3];
          }
        }
      }
    }
    out.d = Math.sqrt(best);
    out.path = bp;
    out.s = bs;
    return out;
  }
  dist(x, z) {
    return this.nearest(x, z).d;
  }
}

/* ------------------------------------------------------------------ */
/* Sweep a 2D cross-section along a path.                             */
/* profile: [[offset, y], ...] or fn(s, p, nx, nz) returning one.     */
/* opts.uvLength: if set, adds UVs (u across 0..1, v = s / uvLength). */
/* opts.flat: hard edges between profile segments (crisp concrete).   */
/* ------------------------------------------------------------------ */
export function sweep(path, { s0 = 0, s1 = path.length, step = 2, closed = false, uvLength = 0, flat = false } = {}, profile) {
  if (flat) {
    // duplicate every inner profile point so neighbouring faces don't share normals
    const dup = (prof) => {
      const out = [prof[0]];
      for (let i = 1; i < prof.length - 1; i++) out.push(prof[i], prof[i]);
      out.push(prof[prof.length - 1]);
      return out;
    };
    const inner = profile;
    profile = typeof inner === 'function' ? (s, p, nx, nz) => dup(inner(s, p, nx, nz)) : dup(inner);
  }
  const isFn = typeof profile === 'function';
  const count = closed ? Math.round(path.length / step) : Math.max(2, Math.round((s1 - s0) / step) + 1);
  const realStep = closed ? path.length / count : (s1 - s0) / (count - 1);
  const pos = [];
  const uv = [];
  const p = { x: 0, z: 0 };
  const t = { x: 0, z: 0 };
  let P = 0;
  const ringCount = closed ? count + 1 : count; // duplicate the seam when UVs are needed
  const rings = uvLength ? ringCount : count;
  for (let i = 0; i < rings; i++) {
    const s = s0 + i * realStep;
    path.sample(s, p);
    path.tangent(s, t);
    const nx = t.z;
    const nz = -t.x;
    const prof = isFn ? profile(s, p, nx, nz) : profile;
    P = prof.length;
    const o0 = prof[0][0];
    const o1 = prof[P - 1][0];
    for (const [o, y] of prof) {
      pos.push(p.x + nx * o, y, p.z + nz * o);
      if (uvLength) uv.push((o - o0) / (o1 - o0 || 1), (i * realStep) / uvLength);
    }
  }
  const idx = [];
  const segs = closed && !uvLength ? count : rings - 1;
  for (let i = 0; i < segs; i++) {
    const i1 = (i + 1) % rings;
    for (let j = 0; j < P - 1; j++) {
      if (flat && j % 2 === 1) continue;
      const a = i * P + j;
      const b = i * P + j + 1;
      const c = i1 * P + j;
      const d = i1 * P + j + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uvLength) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function frameAt(path, s) {
  const p = path.sample(s, { x: 0, z: 0 });
  const t = path.tangent(s, { x: 0, z: 0 });
  return { p, t, n: { x: t.z, z: -t.x } };
}

/** Matrix mapping local (x = across the track, y = up, z = along the track) to world. */
export function trackMatrix(path, s, offset = 0, y = 0) {
  const { p, t, n } = frameAt(path, s);
  return new THREE.Matrix4()
    .makeBasis(new THREE.Vector3(n.x, 0, n.z), new THREE.Vector3(0, 1, 0), new THREE.Vector3(t.x, 0, t.z))
    .setPosition(p.x + n.x * offset, y, p.z + n.z * offset);
}

export function beam(a, b, thick) {
  const len = a.distanceTo(b);
  const g = new THREE.BoxGeometry(thick, thick, len);
  const dir = new THREE.Vector3().subVectors(b, a).normalize();
  const up = Math.abs(dir.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4().lookAt(a, b, up);
  m.setPosition(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5));
  g.applyMatrix4(m);
  return g;
}

/** Intersections of two polyline paths (sampled), returned as arc lengths on both. */
export function intersectPaths(a, b, step = 4) {
  const out = [];
  const segA = [];
  for (let s = 0; s < a.length; s += step) segA.push([s, a.sample(s, { x: 0, z: 0 }), a.sample(Math.min(s + step, a.closed ? s + step : a.length), { x: 0, z: 0 })]);
  for (let s = 0; s < b.length; s += step) {
    const q0 = b.sample(s, { x: 0, z: 0 });
    const q1 = b.sample(Math.min(s + step, b.closed ? s + step : b.length), { x: 0, z: 0 });
    for (const [sa, p0, p1] of segA) {
      const d1x = p1.x - p0.x;
      const d1z = p1.z - p0.z;
      const d2x = q1.x - q0.x;
      const d2z = q1.z - q0.z;
      const den = d1x * d2z - d1z * d2x;
      if (Math.abs(den) < 1e-9) continue;
      const ex = q0.x - p0.x;
      const ez = q0.z - p0.z;
      const u = (ex * d2z - ez * d2x) / den;
      const v = (ex * d1z - ez * d1x) / den;
      if (u >= 0 && u < 1 && v >= 0 && v < 1) {
        const sinA = Math.abs(den) / (Math.hypot(d1x, d1z) * Math.hypot(d2x, d2z));
        out.push({ sa: sa + u * step, sb: s + v * step, x: p0.x + d1x * u, z: p0.z + d1z * u, sin: sinA });
      }
    }
  }
  return out;
}

/** Merge geometries of mixed kinds (indexed / non-indexed). */
export function toNonIndexed(list) {
  return list.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k);
    n.clearGroups();
    return n;
  });
}
