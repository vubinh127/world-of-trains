import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { nightify } from './night.js';
import { TrackPath, LanePath, PathField, sweep, frameAt, trackMatrix, beam, smooth, mulberry32, intersectPaths, toNonIndexed } from './track.js';
import { MAP_SIZE, HALF, LAKE, WATER_Y, RING, HILL, BASIN, PLATFORM_Y, EDGE, PLATFORM_W, RIVER_PTS, ROADS, OVERPASS_Y, HSR_Z, HSR_PORTAL, HSR_Y, PASS_PEAKS, buildNetwork, parallelRoads } from './layout.js';
import { buildGraph } from './network.js';
import { BuildingBatch, Occupancy, buildTown, stationBuilding, placeMatrix, signTexture } from './buildings.js';

export { MAP_SIZE, HALF, LAKE, WATER_Y };

const RIVER_BED = -4.6;
const LID_W = 46; // half-width of the hill "lid" laid over a tunnel
const TUNNEL_R = 3.9;
const TUNNEL_WALL = 4.3;
const ROAD_HALF = 4;
const FOUL = 0.6; // fraction of the ramp after which two lanes are clear of each other
const LANE_W = 3.6; // width of one traffic lane
const OVER_FLAT = 18; // level part of a road bridge over the railway (each side of the track)
const OVER_RAMP = 210; // length of each approach ramp

function archShape(r, wall, bottom) {
  const s = new THREE.Shape();
  s.moveTo(-r, bottom);
  s.lineTo(r, bottom);
  s.lineTo(r, wall);
  s.absarc(0, wall, r, 0, Math.PI, false);
  s.lineTo(-r, bottom);
  return s;
}

/**
 * Inner streets of a town: parallel streets ~56 m apart across the blocks between the main roads,
 * so the middle of the town is built up too (the houses line every street). Each street stops
 * short of the railway, the river, the lake and station forecourts, and a street that ends near a
 * main road is joined onto it (see the dead-end joining in buildWorld), so traffic flows through.
 */
const STREET_NAMES = ['Phố Hoa Sữa', 'Phố Bàng Lăng', 'Phố Phượng Vĩ', 'Phố Hàng Sấu', 'Phố Cây Gạo', 'Phố Hoa Ban', 'Phố Lộc Vừng', 'Phố Muồng Hoàng Yến', 'Phố Ngọc Lan', 'Phố Hoa Mai', 'Phố Bằng Lăng Tím', 'Phố Cơm Nguội', 'Phố Hoa Đào', 'Phố Trúc Xanh', 'Phố Hoa Sen', 'Phố Cây Me', 'Phố Hoa Giấy', 'Phố Tre Ngà', 'Phố Hoa Cúc', 'Phố Cây Đa', 'Phố Thông Reo', 'Phố Hoa Lan', 'Phố Cây Bàng', 'Phố Liễu Rủ'];
function townStreets(towns, defs, trackLines, lines) {
  const tracks = new PathField(trackLines.map((l) => l.path), 120);
  const existing = new PathField(defs.filter((d) => !d.base).map((d) => new TrackPath(d.name, d.pts, !!d.closed)), 120);
  const river = new PathField([new TrackPath('Sông', RIVER_PTS, false)], 120);
  const stops = lines.flatMap((l) => l.stations).filter((st) => !st.elevated);
  const SP = 56;
  const STEP = 4;
  const ok = (t, x, z) =>
    Math.hypot(x - t.x, z - t.z) < t.r * 0.92 &&
    tracks.dist(x, z) > 24 &&
    existing.dist(x, z) > 26 &&
    river.dist(x, z) > 45 &&
    Math.hypot(x - LAKE.x, z - LAKE.z) > LAKE.r + 40 &&
    !stops.some((st) => Math.hypot(x - st.x, z - st.z) < 80);
  const out = [];
  let n = 0;
  for (const t of towns) {
    // try both grid directions and keep the one that gives the longer streets
    let best = [];
    let bestLen = 0;
    for (const a of [t.yaw, t.yaw + Math.PI / 2]) {
      const ux = Math.sin(a);
      const uz = Math.cos(a);
      const runs = [];
      let total = 0;
      for (let k = -Math.floor(t.r / SP); k <= Math.floor(t.r / SP); k++) {
        const ox = t.x + uz * k * SP;
        const oz = t.z - ux * k * SP;
        let run = [];
        const flush = () => {
          if (run.length * STEP >= 70) {
            runs.push(run);
            total += run.length * STEP;
          }
          run = [];
        };
        for (let d = -t.r; d <= t.r; d += STEP) {
          const x = ox + ux * d;
          const z = oz + uz * d;
          if (ok(t, x, z)) run.push([x, z]);
          else flush();
        }
        flush();
      }
      if (total > bestLen) {
        bestLen = total;
        best = runs;
      }
    }
    for (const run of best) {
      const a = run[0];
      const b = run[run.length - 1];
      const m = run[run.length >> 1];
      const k = n++;
      const name = STREET_NAMES[k % STREET_NAMES.length] + (k >= STREET_NAMES.length ? ' ' + (Math.floor(k / STREET_NAMES.length) + 1) : '');
      out.push({ name, pts: [a, m, b], closed: false, traffic: true, inner: true });
    }
  }
  return out;
}

/**
 * No street may end in a field: a loose end with no road within joining distance gets a link
 * road straight to the nearest point of another street that it can reach without crossing the
 * railway or water (and without getting closer to the tracks than it already is). The dead-end
 * joining in buildWorld then makes it a proper junction.
 */
function connectEnds(defs, trackLines) {
  const tracks = new PathField(trackLines.map((l) => l.path), 120);
  const river = new PathField([new TrackPath('Sông', RIVER_PTS, false)], 120);
  const ground = defs.filter((d) => !d.base);
  const paths = new Map(ground.map((d) => [d, new TrackPath(d.name, d.pts, !!d.closed)]));
  const JOIN = 40;
  for (const d of ground) {
    if (d.closed) continue;
    for (const k of [0, 1]) {
      const E = k ? d.pts[d.pts.length - 1] : d.pts[0];
      const cands = [];
      for (const o of ground) {
        // an inner street links to a main road, so the town's streets can't form an island
        if (o === d || (d.inner && o.inner)) continue;
        const P = paths.get(o);
        const q = { x: 0, z: 0 };
        for (let s = 0; s <= P.length; s += 4) {
          P.sample(s, q);
          cands.push([Math.hypot(q.x - E[0], q.z - E[1]), q.x, q.z]);
        }
      }
      cands.sort((a, b) => a[0] - b[0]);
      if (!cands.length || cands[0][0] < JOIN) continue; // close enough: joined as it is
      const t0 = tracks.dist(E[0], E[1]);
      const clear = ([len, x, z]) => {
        for (let f = 6 / len; f <= 1; f += 4 / len) {
          const px = E[0] + (x - E[0]) * f;
          const pz = E[1] + (z - E[1]) * f;
          if (tracks.dist(px, pz) < Math.min(14, t0 - 0.5)) return false;
          if (river.dist(px, pz) < 30 || Math.hypot(px - LAKE.x, pz - LAKE.z) < LAKE.r + 25) return false;
        }
        return true;
      };
      // prefer a road ahead of (or beside) the street's end: a link doubling back is a hairpin
      const Bk = k ? d.pts[d.pts.length - 2] : d.pts[1];
      const ul0 = Math.hypot(E[0] - Bk[0], E[1] - Bk[1]) || 1;
      const ahead = ([len, x, z]) => ((E[0] - Bk[0]) * (x - E[0]) + (E[1] - Bk[1]) * (z - E[1])) / (ul0 * len) > 0.15;
      // a main street whose only way on doubles back (a station approach) keeps its dead end,
      // which gets a turning circle; an inner street must reach a main road at both ends
      const T = cands.find((c) => c[0] < 320 && ahead(c) && clear(c)) || (d.inner ? cands.find((c) => c[0] < 320 && clear(c)) : null);
      if (!T) continue;
      // stop just short of the other road's centre line: the joining step snaps the end onto it
      const f = (T[0] - 2) / T[0];
      const P2 = [E[0] + (T[1] - E[0]) * f, E[1] + (T[2] - E[1]) * f];
      // round the corner where the link leaves the street: drop the old end point and put a
      // point a little way along the link instead, so the spline makes a gentle bend
      const pts = k ? d.pts.slice() : d.pts.slice().reverse();
      const B = pts[pts.length - 2];
      const ul = Math.hypot(E[0] - B[0], E[1] - B[1]) || 1;
      const vl = Math.hypot(P2[0] - E[0], P2[1] - E[1]) || 1;
      const dot = ((E[0] - B[0]) * (P2[0] - E[0]) + (E[1] - B[1]) * (P2[1] - E[1])) / (ul * vl);
      if (dot < 0.77 && pts.length > 2) {
        pts.pop();
        const c = Math.min(10, vl / 3);
        pts.push([E[0] + ((P2[0] - E[0]) / vl) * c, E[1] + ((P2[1] - E[1]) / vl) * c]);
      }
      pts.push(P2);
      d.pts = k ? pts : pts.reverse();
      paths.set(d, new TrackPath(d.name, d.pts, false));
    }
  }
  return defs;
}

/* ------------------------------------------------------------------ */
export function buildWorld(scene) {
  const rng = mulberry32(20261225);
  const net = buildNetwork();
  const { lines, junctions, main, mountain, metroA, metroB, hsr } = net;
  const groundLines = lines.filter((l) => !l.elev && !l.hsr);
  const paths = lines.map((l) => l.path);
  for (const l of lines) for (const z of l.zones) z.foul = z.ramp * FOUL;

  const river = new TrackPath('Sông', RIVER_PTS, false);
  // round things a car can't drive through: viaduct piers and tree trunks ({ x, z, r })
  const obstacles = [];
  const TOWNS = [
    { name: 'Trung Tâm', x: 640, z: 20, r: 250, fill: 60, apartments: 7, yaw: 0.18 },
    { name: 'Tây Sơn', x: -470, z: 420, r: 190, fill: 45, apartments: 0, yaw: -0.4 },
  ];
  const mainRoads = [...ROADS, ...parallelRoads(net)];
  const roads = connectEnds([...mainRoads, ...townStreets(TOWNS, mainRoads, groundLines, lines)], groundLines).map((r) => ({ ...r, lanes: r.lanes || 1, base: r.base || 0, path: new TrackPath(r.name, r.pts, !!r.closed), half: (r.lanes || 1) * LANE_W + 0.4, crossings: [], overs: [], links: [], side: [] }));
  // Dead-end streets: join each loose end onto the centre line of a nearby ground-level road
  for (const r of roads) {
    if (r.closed) continue;
    const pts = r.pts.map((p) => p.slice());
    for (const k of [0, pts.length - 1]) {
      const [x, z] = pts[k];
      let best = 45;
      let bp = null;
      for (const o of roads) {
        if (o === r || o.base) continue;
        const q = { x: 0, z: 0 };
        for (let s = 0; s <= o.path.length; s += 1) {
          o.path.sample(s, q);
          const d = Math.hypot(q.x - x, q.z - z);
          if (d < best) {
            best = d;
            bp = [q.x, q.z];
            r._join = r._join || {};
            r._join[k ? 1 : 0] = { road: o, x: q.x, z: q.z };
          }
        }
      }
      if (bp) pts[k] = bp;
      else if (r._join) delete r._join[k ? 1 : 0];
    }
    r.pts = pts;
    r.path = new TrackPath(r.name, pts, false);
  }
  // junctions between streets: a vehicle reaching the joined end of a street drives on along the
  // other road, and one passing a side street may turn into it
  for (const r of roads) {
    if (!r._join) continue;
    for (const end of [0, 1]) {
      const j = r._join[end];
      if (!j) continue;
      const sj = j.road.path.project(j.x, j.z);
      r.links.push({ end, road: j.road, s: sj });
      j.road.side.push({ s: sj, road: r, end });
    }
    delete r._join;
  }
  const trackField = new PathField(paths);
  const riverField = new PathField([river], 120);
  const roadField = new PathField(roads.map((r) => r.path), 120);

  /* ---------- Station sites (building positions) ---------- */
  const stations = [];
  for (const line of lines) {
    for (const st of line.stations) {
      stations.push(st);
      if (st.shared) continue;
      if (st.elevated) {
        // stations on the viaduct: no building, just keep the ground around the stair towers clear
        if (!st.twin) st.site = { x: st.x, z: st.z, off: 0, depth: 8, keep: 34, r: 30 };
        continue;
      }
      const big = st.kind === 'big';
      const sg = st.buildingSide;
      let ext = 4;
      for (const p of st.platforms) {
        if (p.side !== sg) continue;
        const o1 = p.island ? p.island - EDGE : p.lane + p.side * (EDGE + PLATFORM_W);
        ext = Math.max(ext, Math.abs(o1));
      }
      const depth = big ? 13 : 9;
      const off = sg * (ext + 4 + depth / 2);
      const f = frameAt(line.path, st.s);
      st.site = { x: f.p.x + f.n.x * off, z: f.p.z + f.n.z * off, off, depth, keep: big ? 70 : 45, r: big ? 75 : 50 };
    }
  }
  const sites = stations.filter((s) => s.site).map((s) => ({ ...s.site, st: s }));

  const flats = [...sites.filter((s) => !s.st.line.profile).map((s) => ({ x: s.x, z: s.z, r: s.r })), ...TOWNS.map((t) => ({ x: t.x, z: t.z, r: t.r * 0.8 }))];

  /* ---------- Height functions ---------- */
  const noise = new ImprovedNoise();
  const raw = (x, z) => {
    const n1 = noise.noise(x * 0.0032, 0.5, z * 0.0032);
    const n2 = noise.noise(x * 0.011, 7.3, z * 0.011);
    const n3 = noise.noise(x * 0.03, 2.1, z * 0.03);
    let h = Math.max(0, n1 + 0.12) * 75 + n2 * 6 + n3 * 1.5;
    const r = Math.hypot(x, z * 1.1);
    h += smooth(RING[0], RING[1], r) * (210 + 110 * n2 + 80 * n1);
    const dh = Math.hypot(x - HILL.x, z - HILL.z);
    h += HILL.h * smooth(HILL.r, 25, dh) * (0.85 + 0.35 * n2);
    for (const pk of PASS_PEAKS) {
      const dp = Math.hypot(x - pk.x, z - pk.z);
      if (dp < pk.r * 2.2) h += pk.h * Math.exp(-2 * (dp / pk.r) ** 2) * (0.85 + 0.3 * n2);
    }
    const db = Math.hypot(x - BASIN.x, z - BASIN.z);
    h += (8 + n2 * 3 - h) * smooth(BASIN.r + 150, BASIN.r, db);
    return h;
  };

  /* ---------- Tunnels: where the land rises well above the track ---------- */
  const tunnels = [];
  const tunnelDefs = [
    { line: main, x: HILL.x, z: HILL.z, th: 15, name: 'Hầm Đồi Bắc' },
    { line: mountain, x: 1320, z: 350, th: 20, name: 'Hầm Núi Mây' },
  ];
  for (const def of tunnelDefs) {
    const P = def.line.path;
    const c = P.project(def.x, def.z);
    const q = { x: 0, z: 0 };
    const rawAt = (s) => (P.sample(s, q), raw(q.x, q.z));
    let sa = c;
    let sb = c;
    let lo = P.closed ? c - P.length / 2 : 40;
    let hi = P.closed ? c + P.length / 2 : P.length - 40;
    for (const z of def.line.zones) {
      // keep tunnels away from passing loops and stations
      const zc = P.closed ? c + ((((z.s0 + z.len / 2 - c) % P.length) + P.length * 1.5) % P.length) - P.length / 2 : z.s0 + z.len / 2;
      if (zc < c) lo = Math.max(lo, zc + z.len / 2 + 40);
      else hi = Math.min(hi, zc - z.len / 2 - 40);
    }
    while (sa - 2 > lo && rawAt(sa - 2) > def.th) sa -= 2;
    while (sb + 2 < hi && rawAt(sb + 2) > def.th) sb += 2;
    if (sb - sa < 40) continue;
    const t = { line: def.line, name: def.name, sa, sb };
    tunnels.push(t);
    def.line.tunnels.push(t);
  }

  // Terrain: flattened along tracks, roads and town plazas; lake and river carved in.
  const hn = { d: 0, path: -1, s: 0 };
  // lines at ground level flatten the land to 0; lines with a vertical profile (the pass) are
  // handled separately below: the land is cut and filled to their own rail level
  const flatLines = lines.filter((l) => !l.profile);
  const flatField = new PathField(flatLines.map((l) => l.path));
  const height0 = (x, z) => {
    flatField.nearest(x, z, hn);
    const d = hn.d;
    let mask = smooth(16, 110, d);
    if (hn.path >= 0) {
      const ln = flatLines[hn.path];
      const LL = ln.path.length;
      for (const t of ln.tunnels) {
        const inside = hn.s >= t.sa && hn.s <= t.sb;
        // deep inside a hidden tunnel (high-speed line in the mountains): leave the mountain alone
        if (t.hidden && inside && Math.min(hn.s - t.sa, t.sb - hn.s) > 60) {
          mask = 1;
          break;
        }
        // near a tunnel the track runs in a narrow cutting so the portal face stays small
        let ds = inside ? 0 : Math.min(Math.abs(hn.s - t.sa), Math.abs(hn.s - t.sb));
        if (ln.closed && !inside) ds = Math.min(ds, LL - Math.abs(hn.s - t.sa), LL - Math.abs(hn.s - t.sb));
        const k = smooth(260, 80, ds);
        if (k > 0) mask += (smooth(10, 42, d) - mask) * k;
      }
    }
    // the terrain mesh has ~11 m cells: keep the land level well beyond the road edge so no
    // triangle of a hillside can reach across the carriageway
    mask = Math.min(mask, smooth(26, 64, roadField.dist(x, z)));
    for (const f of flats) {
      const df = Math.hypot(x - f.x, z - f.z);
      if (df < f.r + 80) mask = Math.min(mask, smooth(f.r, f.r + 80, df));
    }
    let h = raw(x, z) * mask - 0.06 * (1 - mask);
    const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
    h -= smooth(LAKE.r + 45, LAKE.r - 45, dl) * (h + 6);
    const k = smooth(42, 13, riverField.dist(x, z));
    h += (RIVER_BED - h) * k;
    return h;
  };

  /* ---------- Lines on a gradient: cuttings, embankments and viaducts ---------- */
  // Along the track the land is held to the formation level within w metres, then rises
  // (cutting, 45°) or falls (embankment, ~33°) to meet the natural ground. Where the track is
  // more than 7 m above the natural ground it runs on a viaduct instead of an embankment, and
  // where the line passes over itself (the spiral) the upper track is always on a bridge.
  const profLines = lines.filter((l) => l.profile);
  const PG = 60;
  const pgrid = new Map();
  const pbox = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  const passBridges = [];
  for (const line of profLines) {
    const P = line.path;
    const L = P.length;
    const q = { x: 0, z: 0 };
    const pts = [];
    for (let s = 0; s <= L; s += 3) {
      P.sample(s, q);
      pts.push({ s, x: q.x, z: q.z, y: line.yAt(s) });
    }
    // where the line crosses itself: the upper of the two tracks gets a bridge centred there
    const forced = [];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 60; j < pts.length; j++) {
        const a = pts[i];
        const b = pts[j];
        if (Math.abs(a.x - b.x) > 5 || Math.abs(a.z - b.z) > 5) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d > 3.5) continue;
        const up = a.y > b.y ? a : b;
        const low = a.y > b.y ? b : a;
        if (!forced.some((f) => Math.abs(f.s - up.s) < 20)) forced.push({ s: up.s, lowS: low.s, clear: up.y - low.y });
      }
    }
    // natural ground along the centre line decides embankment or viaduct
    const high = pts.map((p) => p.y - height0(p.x, p.z) > 7);
    const ranges = [];
    let start = -1;
    for (let i = 0; i <= pts.length; i++) {
      const on = i < pts.length && high[i];
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        if ((i - start) * 3 > 20) ranges.push([pts[start].s - 10, pts[i - 1].s + 10]);
        start = -1;
      }
    }
    for (const f of forced) ranges.push([f.s - 34, f.s + 34]);
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
      const last = merged[merged.length - 1];
      if (last && r[0] < last[1] + 25) last[1] = Math.max(last[1], r[1]);
      else merged.push([Math.max(30, r[0]), Math.min(L - 30, r[1])]);
    }
    for (const [s0, s1] of merged) passBridges.push({ line, s0, s1, cross: forced.find((f) => f.s > s0 && f.s < s1) || null });
    const onBridge = (s) => merged.some(([a, b]) => s > a && s < b);
    const stationW = (s) => {
      let k = 0;
      for (const st of line.stations) k = Math.max(k, smooth(st.half + 70, st.half + 20, Math.abs(s - st.s)));
      return 12 + 24 * k;
    };
    for (const p of pts) {
      const item = [p.x, p.z, p.y, stationW(p.s), onBridge(p.s) ? 1 : 0];
      const key = Math.floor(p.x / PG) * 100000 + Math.floor(p.z / PG);
      let arr = pgrid.get(key);
      if (!arr) pgrid.set(key, (arr = []));
      arr.push(item);
      pbox.x0 = Math.min(pbox.x0, p.x - 150);
      pbox.x1 = Math.max(pbox.x1, p.x + 150);
      pbox.z0 = Math.min(pbox.z0, p.z - 150);
      pbox.z1 = Math.max(pbox.z1, p.z + 150);
    }
    line.bridges = merged;
  }
  const CUT = 1.5; // rock cuttings stand steep
  const FILL = 0.65;
  const height = (x, z) => {
    const h = height0(x, z);
    if (x < pbox.x0 || x > pbox.x1 || z < pbox.z0 || z > pbox.z1) return h;
    let lo = -Infinity;
    let hi = Infinity;
    const ix = Math.floor(x / PG);
    const iz = Math.floor(z / PG);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const arr = pgrid.get((ix + dx) * 100000 + iz + dz);
        if (!arr) continue;
        for (const [px, pz, py, w, br] of arr) {
          const d = Math.hypot(px - x, pz - z);
          if (br) {
            hi = Math.min(hi, py - 2.4 + CUT * Math.max(0, d - 5));
          } else {
            const e = Math.max(0, d - w);
            lo = Math.max(lo, py - 0.06 - FILL * e);
            hi = Math.min(hi, py - 0.06 + CUT * e);
          }
        }
      }
    }
    if (lo > hi) return hi; // the lower track wins
    return Math.min(Math.max(h, lo), hi);
  };

  const lidY = (x, z, d) => {
    const r = raw(x, z);
    return r + Math.max(0, 11.5 - r) * smooth(34, 12, d);
  };
  const nn = { d: 0, path: -1, s: 0 };
  const lidDist = (x, z) => {
    trackField.nearest(x, z, nn);
    if (nn.path < 0 || nn.d >= LID_W) return -1;
    for (const t of lines[nn.path].tunnels) if (nn.s >= t.sa && nn.s <= t.sb) return nn.d;
    return -1;
  };
  const ground = (x, z) => {
    const d = lidDist(x, z);
    return d >= 0 ? lidY(x, z, d) : height(x, z);
  };
  const nearWater = (x, z) => Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 45 || riverField.dist(x, z) < 45;
  const isWater = (x, z) => nearWater(x, z) && ground(x, z) < WATER_Y;

  /* ---------- Terrain ---------- */
  const cNoise = new ImprovedNoise();
  const grassA = new THREE.Color(0x4f8a35);
  const grassB = new THREE.Color(0x86ad4a);
  const dry = new THREE.Color(0xa7a764);
  const sand = new THREE.Color(0xd9c891);
  const mud = new THREE.Color(0x7d7150);
  const rock = new THREE.Color(0x857f74);
  const snow = new THREE.Color(0xf4f6f9);
  const dirt = new THREE.Color(0x9c8b6a);
  const groundColor = (x, z, h, col) => {
    const n = cNoise.noise(x * 0.01, 1.7, z * 0.01) * 0.5 + 0.5;
    col.copy(grassA).lerp(grassB, n);
    const n2 = cNoise.noise(x * 0.045, 4.2, z * 0.045);
    if (n2 > 0.25) col.lerp(dry, (n2 - 0.25) * 1.2);
    for (const t of TOWNS) {
      const dt = Math.hypot(x - t.x, z - t.z);
      if (dt < t.r) col.lerp(dirt, 0.35 * smooth(t.r, t.r * 0.5, dt));
    }
    if (h < 1.5 && nearWater(x, z)) {
      if (h < WATER_Y - 0.3) col.copy(mud);
      else col.lerp(sand, 0.85);
    }
    // cuttings show bare rock, embankments bare earth
    if (x > pbox.x0 && x < pbox.x1 && z > pbox.z0 && z < pbox.z1) {
      const dh = height0(x, z) - height(x, z);
      if (dh > 1.2) col.lerp(rock, smooth(1.2, 6, dh) * 0.85);
      else if (dh < -1.2) col.lerp(dirt, smooth(-1.2, -5, dh) * 0.65);
    }
    if (h > 55) col.lerp(rock, smooth(55, 110, h));
    if (h > 185) col.lerp(snow, smooth(185, 225, h));
    return col;
  };
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  const colorize = (geo) => {
    const p = geo.attributes.position;
    const colors = new Float32Array(p.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      groundColor(p.getX(i), p.getZ(i), p.getY(i), col);
      colors.set([col.r, col.g, col.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  };

  const SEG = 300;
  const tg = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, SEG, SEG);
  tg.rotateX(-Math.PI / 2);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setY(i, height(tp.getX(i), tp.getZ(i)));
  colorize(tg);
  tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, terrainMat);
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  scene.add(terrain);

  /* ---------- Water ---------- */
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x3b84bf, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.88 });
  const water = new THREE.Mesh(new THREE.CircleGeometry(LAKE.r + 50, 64).rotateX(-Math.PI / 2), waterMat);
  water.position.set(LAKE.x, WATER_Y, LAKE.z);
  water.receiveShadow = true;
  scene.add(water);
  const riverMat = waterMat.clone();
  riverMat.polygonOffset = true;
  riverMat.polygonOffsetFactor = 2;
  riverMat.polygonOffsetUnits = 2;
  scene.add(new THREE.Mesh(sweep(river, { step: 4 }, [[-36, WATER_Y], [36, WATER_Y]]), riverMat));

  /* ---------- Tracks (main tracks + loop / platform lanes) ---------- */
  const ballastMat = new THREE.MeshStandardMaterial({ color: 0x8d857a, roughness: 1 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x9aa1aa, roughness: 0.35, metalness: 0.8 });
  const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.95 });
  const tracks = [];
  for (const line of lines) {
    const yAt = (s) => line.yAt(s);
    const ranges = line.visible || [[0, line.path.length]];
    for (const [a, b] of ranges) tracks.push({ path: line.path, s0: a, s1: b, closed: line.closed && !line.visible, low: false, yAt, slab: !!line.elev || !!line.hsr, third: !!line.metro, branch: !!line.branch });
    for (const z of line.zones) for (const lane of z.lanes) tracks.push({ path: new LanePath(line.path, z, lane), s0: 0, s1: z.len, closed: false, low: true, yAt: (t) => line.yAt(z.s0 + t) });
  }
  const ballastGeos = [];
  const railGeos = [];
  const sleeperItems = [];
  const SLEEPER_GAP = 0.65;
  for (const tr of tracks) {
    const top = tr.low ? 0.3 : 0.32;
    const range = { s0: tr.s0, s1: tr.s1, closed: tr.closed };
    // on a viaduct the ballast bed is narrower and sits on the deck
    const bw = tr.slab ? [2.0, 1.6] : [3.2, 2.1];
    ballastGeos.push(sweep(tr.path, { ...range, step: 2 }, (s) => {
      const Y = tr.yAt(s);
      return [[-bw[0], Y], [-bw[1], Y + top], [bw[1], Y + top], [bw[0], Y]];
    }));
    // rail: foot, web and head, so it reads as a real rail profile up close
    for (const o of [-0.7175, 0.7175]) {
      railGeos.push(
        sweep(tr.path, { ...range, step: 1.5 }, (s) => {
          const Y = tr.yAt(s);
          return [
            [o - 0.075, Y + 0.44], [o - 0.075, Y + 0.46], [o - 0.012, Y + 0.48], [o - 0.012, Y + 0.56], [o - 0.036, Y + 0.565], [o - 0.036, Y + 0.6],
            [o + 0.036, Y + 0.6], [o + 0.036, Y + 0.565], [o + 0.012, Y + 0.56], [o + 0.012, Y + 0.48], [o + 0.075, Y + 0.46], [o + 0.075, Y + 0.44],
          ];
        })
      );
    }
    // metro: third rail on insulators beside the running rails
    if (tr.third) railGeos.push(sweep(tr.path, { ...range, step: 2 }, (s) => { const Y = tr.yAt(s); return [[1.38, Y + 0.5], [1.38, Y + 0.62], [1.5, Y + 0.62], [1.5, Y + 0.5]]; }));
    const n = Math.floor((tr.s1 - tr.s0) / SLEEPER_GAP);
    const p = { x: 0, z: 0 };
    const t = { x: 0, z: 0 };
    // no sleepers where a loop or a branch still overlaps the track it leaves
    const skip = tr.low || tr.branch ? 20 : 0;
    for (let i = skip; i < n - skip; i++) {
      const s = tr.s0 + i * SLEEPER_GAP;
      tr.path.sample(s, p);
      tr.path.tangent(s, t);
      sleeperItems.push(p.x, tr.yAt(s) + top + 0.07, p.z, Math.atan2(t.x, t.z));
    }
  }
  const ballast = new THREE.Mesh(mergeGeometries(ballastGeos), ballastMat);
  ballast.receiveShadow = true;
  scene.add(ballast);
  const rails = new THREE.Mesh(mergeGeometries(railGeos), railMat);
  rails.receiveShadow = true;
  scene.add(rails);
  {
    const count = sleeperItems.length / 4;
    const sleepers = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 0.14, 0.24), sleeperMat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < count; i++) {
      q.setFromAxisAngle(up, sleeperItems[i * 4 + 3]);
      m.compose(v.set(sleeperItems[i * 4], sleeperItems[i * 4 + 1], sleeperItems[i * 4 + 2]), q, one);
      sleepers.setMatrixAt(i, m);
    }
    sleepers.receiveShadow = true;
    scene.add(sleepers);
  }
  // buffer stops at the ends of the mountain line
  {
    const geos = [];
    const P = mountain.path;
    for (const [s, k] of [[P.length - 0.5, 1]]) {
      const M = trackMatrix(P, s);
      for (const sx of [-0.72, 0.72]) {
        geos.push(new THREE.BoxGeometry(0.2, 1.3, 0.2).translate(sx, 0.95, k * 0.3).applyMatrix4(M));
        geos.push(beam(new THREE.Vector3(sx, 1.4, k * 0.3), new THREE.Vector3(sx, 0.6, -k * 2.2), 0.16).applyMatrix4(M));
      }
      geos.push(new THREE.BoxGeometry(2.8, 0.45, 0.35).translate(0, 1.75, k * 0.3).applyMatrix4(M));
    }
    const bs = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6 }));
    bs.castShadow = true;
    scene.add(bs);
  }

  let hsrPortals = null;
  /* ---------- Metro viaduct: box girder deck on round piers, wider at the stations ---------- */
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xa29d93, roughness: 0.95, side: THREE.DoubleSide });
  const groundTrackField = new PathField(groundLines.map((l) => l.path), 120);
  const groundRoadField = new PathField(roads.filter((r) => !r.base).map((r) => r.path), 120);
  const viaducts = [];
  {
    const C = metroA.centre;
    const L = C.length;
    const Y = metroA.elev;
    const stS = metroA.stations.map((st) => ({ s: C.project(st.x, st.z), half: st.half }));
    // how far the deck is widened for platforms at arc length s (0..1)
    const widen = (s) => {
      let k = 0;
      for (const st of stS) {
        let ds = Math.abs(s - st.s);
        ds = Math.min(ds, L - ds);
        k = Math.max(k, smooth(st.half + 16, st.half + 4, ds));
      }
      return k;
    };
    const deckGeo = sweep(C, { closed: true, step: 2 }, (s) => {
      const W = 4.45 + 4.3 * widen(s);
      return [
        [-W - 0.25, Y + 1.1], [-W - 0.25, Y - 0.35], [-2.7, Y - 1.9], [2.7, Y - 1.9], [W + 0.25, Y - 0.35], [W + 0.25, Y + 1.1],
        [W, Y + 1.1], [W, Y], [-W, Y], [-W, Y + 1.1], [-W - 0.25, Y + 1.1],
      ];
    });
    const deck = new THREE.Mesh(deckGeo, concreteMat);
    deck.castShadow = deck.receiveShadow = true;
    deck.name = 'viaduct';
    scene.add(deck);
    const pierGeos = [];
    const f0 = { d: 0, path: -1, s: 0 };
    for (let s = 0; s < L; s += 30) {
      const { p } = frameAt(C, s);
      // leave a gap wherever the pier would stand on a railway or a road
      if (groundTrackField.nearest(p.x, p.z, f0).d < 6 || groundRoadField.dist(p.x, p.z) < 7) continue;
      const g = height(p.x, p.z) - 0.5;
      const top = Y - 1.9;
      const M = trackMatrix(C, s);
      const k = widen(s);
      pierGeos.push(new THREE.CylinderGeometry(0.95, 1.1, top - 0.9 - g, 20).translate(0, (g + top - 0.9) / 2, 0).applyMatrix4(M));
      obstacles.push({ x: p.x, z: p.z, r: 1.15 });
      // hammerhead cap, tapered
      const cap = new THREE.CylinderGeometry(1, 1, 1, 4, 1).rotateY(Math.PI / 4);
      const capW = 6 + 9 * k;
      cap.scale(capW / Math.SQRT2, 1.0, 2.4 / Math.SQRT2).translate(0, top - 0.5, 0);
      pierGeos.push(cap.applyMatrix4(M));
      pierGeos.push(new THREE.CylinderGeometry(capW / 2 - 0.4, 1.0, 0.9, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.35).translate(0, top - 1.45, 0).applyMatrix4(M));
    }
    const piers = new THREE.Mesh(mergeGeometries(toNonIndexed(pierGeos)), concreteMat);
    piers.castShadow = piers.receiveShadow = true;
    scene.add(piers);
    viaducts.push({ path: C, y: Y });
  }

  /* ---------- High-speed line: viaduct across the valley, portals into the mountains ---------- */
  {
    const X = HSR_PORTAL;
    const C = new TrackPath('HSR', [[-X - 90, HSR_Z], [-X, HSR_Z], [0, HSR_Z], [X, HSR_Z], [X + 90, HSR_Z]], false);
    const q = { x: 0, z: 0 };
    const yC = (s) => {
      C.sample(s, q);
      return HSR_Y * smooth(X - 20, X - 340, Math.abs(q.x));
    };
    const sW = C.project(-X, HSR_Z);
    const sE = C.project(X, HSR_Z);
    const deck = new THREE.Mesh(
      sweep(C, { s0: sW, s1: sE, step: 3, flat: true }, (s) => {
        const Y = yC(s);
        return [[-4.7, Y + 1.0], [-4.7, Y - 0.3], [-2.6, Y - 1.8], [2.6, Y - 1.8], [4.7, Y - 0.3], [4.7, Y + 1.0], [4.45, Y + 1.0], [4.45, Y], [-4.45, Y], [-4.45, Y + 1.0]];
      }),
      concreteMat
    );
    deck.castShadow = deck.receiveShadow = true;
    scene.add(deck);
    const pg = [];
    for (let s = sW + 30; s < sE - 30; s += 32) {
      const Y = yC(s);
      if (Y < 3) continue;
      C.sample(s, q);
      const g = height(q.x, q.z) - 0.5;
      const M = trackMatrix(C, s);
      pg.push(new THREE.CylinderGeometry(1, 1.1, Y - 2.6 - g, 20).scale(1.6, 1, 1).translate(0, (g + Y - 2.6) / 2, 0).applyMatrix4(M));
      pg.push(new THREE.BoxGeometry(7.2, 0.9, 2.4).translate(0, Y - 2.25, 0).applyMatrix4(M));
    }
    const pm = new THREE.Mesh(mergeGeometries(toNonIndexed(pg)), concreteMat);
    pm.castShadow = pm.receiveShadow = true;
    scene.add(pm);
    hsrPortals = { C, sW, sE };
  }

  /* ---------- Bridges (wherever a track crosses the river) ---------- */
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x8a3427, roughness: 0.55, metalness: 0.4 });
  const bridges = [];
  for (const line of groundLines.filter((l) => !l.profile)) {
    const path = line.path;
    const q = { x: 0, z: 0 };
    let start = null;
    for (let s = 0; s <= path.length; s += 2) {
      path.sample(s, q);
      const low = height(q.x, q.z) < -0.4;
      if (low && start === null) start = s;
      if (!low && start !== null) {
        bridges.push({ line, s0: start - 8, s1: s + 6 });
        start = null;
      }
    }
  }
  for (const br of bridges) {
    const path = br.line.path;
    const { s0, s1 } = br;
    const len = s1 - s0;
    const deck = new THREE.Mesh(sweep(path, { s0, s1, step: 2 }, [[-3.4, 0.02], [-3.4, -1.8], [3.4, -1.8], [3.4, 0.02]]), concreteMat);
    deck.castShadow = deck.receiveShadow = true;
    scene.add(deck);
    const cGeos = [];
    const nP = Math.max(2, Math.round(len / 24));
    for (let k = 1; k < nP; k++) cGeos.push(new THREE.BoxGeometry(6.4, 7, 2.6).translate(0, -1.8 - 3.5, 0).applyMatrix4(trackMatrix(path, s0 + (k * len) / nP)));
    for (const s of [s0, s1]) cGeos.push(new THREE.BoxGeometry(7.6, 7, 4).translate(0, -0.12 - 3.5, 0).applyMatrix4(trackMatrix(path, s)));
    const piers = new THREE.Mesh(mergeGeometries(cGeos), concreteMat);
    piers.castShadow = piers.receiveShadow = true;
    scene.add(piers);
    const node = (s, o, y) => {
      const { p, n } = frameAt(path, s);
      return new THREE.Vector3(p.x + n.x * o, y, p.z + n.z * o);
    };
    const n = Math.max(2, Math.round(len / 8));
    const stp = len / n;
    const tGeos = [];
    const tops = {};
    for (const side of [-1, 1]) {
      const o = side * 2.65;
      const B = [];
      const T = [];
      for (let i = 0; i <= n; i++) B.push(node(s0 + i * stp, o, 0.35));
      for (let i = 0; i < n; i++) T.push(node(s0 + (i + 0.5) * stp, o, 7.2));
      for (let i = 0; i < n; i++) {
        tGeos.push(beam(B[i], B[i + 1], 0.4), beam(B[i], T[i], 0.26), beam(T[i], B[i + 1], 0.26));
        if (i < n - 1) tGeos.push(beam(T[i], T[i + 1], 0.38));
      }
      tops[side] = T;
    }
    for (let i = 0; i < n; i++) {
      tGeos.push(beam(tops[-1][i], tops[1][i], 0.22));
      if (i < n - 1) tGeos.push(beam(tops[-1][i], tops[1][i + 1], 0.12));
    }
    const truss = new THREE.Mesh(mergeGeometries(tGeos), steelMat);
    truss.castShadow = truss.receiveShadow = true;
    scene.add(truss);
  }

  /* ---------- Stone arch viaducts on the pass line ---------- */
  {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9d9282, roughness: 1 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x7b7468, roughness: 0.95 });
    const geos = [];
    const caps = [];
    const SPAN = 15;
    const PH = 1.3; // half width of a pier
    const q = { x: 0, z: 0 };
    for (const br of passBridges) {
      const { line } = br;
      const P = line.path;
      // spans are laid out from the crossing, so the lower track runs through the middle of an arch
      const c = br.cross ? br.cross.s : (br.s0 + br.s1) / 2;
      const s0 = c - SPAN / 2 - SPAN * Math.ceil((c - SPAN / 2 - br.s0) / SPAN);
      const s1 = c + SPAN / 2 + SPAN * Math.ceil((br.s1 - c - SPAN / 2) / SPAN);
      br.s0 = s0;
      br.s1 = s1;
      geos.push(sweep(P, { s0, s1, step: 1.5 }, (s) => {
        const Y = line.yAt(s);
        return [[-2.75, Y - 1.25], [2.75, Y - 1.25], [2.75, Y + 0.05], [-2.75, Y + 0.05]];
      }));
      // parapets with a coping stone
      for (const side of [-1, 1]) {
        caps.push(sweep(P, { s0, s1, step: 1.5 }, (s) => {
          const Y = line.yAt(s);
          const o = side * 2.75;
          return [[o - 0.25, Y - 1.35], [o - 0.25, Y + 1.0], [o + 0.25, Y + 1.0], [o + 0.25, Y - 1.35]];
        }));
      }
      for (let a = s0; a < s1 - 1; a += SPAN) {
        const b = a + SPAN;
        const sm = (a + b) / 2;
        const Y0 = line.yAt(a);
        const Y1 = line.yAt(b);
        let gmin = Infinity;
        for (let k = 0; k <= 6; k++) {
          const f = frameAt(P, a + (k / 6) * SPAN);
          for (const o of [-2.7, 0, 2.7]) gmin = Math.min(gmin, height(f.p.x + f.n.x * o, f.p.z + f.n.z * o));
        }
        const r = SPAN / 2 - PH;
        const crown = Math.min(Y0, Y1) - 1.6;
        const spring = crown - r;
        let bot = gmin - 1.5;
        if (bot > spring - 0.4) bot = spring - 0.4;
        const sh = new THREE.Shape();
        sh.moveTo(-SPAN / 2, bot);
        sh.lineTo(-SPAN / 2 + PH, bot);
        sh.lineTo(-SPAN / 2 + PH, spring);
        for (let i = 1; i < 16; i++) {
          const th = Math.PI - (i / 16) * Math.PI;
          sh.lineTo(Math.cos(th) * r, spring + Math.sin(th) * r);
        }
        sh.lineTo(SPAN / 2 - PH, spring);
        sh.lineTo(SPAN / 2 - PH, bot);
        sh.lineTo(SPAN / 2, bot);
        sh.lineTo(SPAN / 2, Y1 - 1.2);
        sh.lineTo(-SPAN / 2, Y0 - 1.2);
        const g = new THREE.ExtrudeGeometry(sh, { depth: 5.0, bevelEnabled: false });
        g.rotateY(-Math.PI / 2).translate(2.5, 0, 0).applyMatrix4(trackMatrix(P, sm));
        geos.push(g);
        // string course under the parapet and a pier cap at each pier
        caps.push(new THREE.BoxGeometry(5.8, 0.4, 2 * PH + 0.5).translate(0, spring - 0.1, 0).applyMatrix4(trackMatrix(P, a)));
      }
    }
    const strip = (list) => toNonIndexed(list).map((g) => (g.deleteAttribute('uv'), g.attributes.normal ? g : g.computeVertexNormals() || g));
    if (geos.length) {
      const m = new THREE.Mesh(mergeGeometries(strip(geos)), stoneMat);
      m.castShadow = m.receiveShadow = true;
      m.name = 'stone-viaduct';
      scene.add(m);
      const m2 = new THREE.Mesh(mergeGeometries(strip(caps)), capMat);
      m2.castShadow = m2.receiveShadow = true;
      scene.add(m2);
    }
    for (const br of passBridges) bridges.push(br);
  }

  /* ---------- Tunnels: hill lid + bore + portals ---------- */
  const boreMat = new THREE.MeshStandardMaterial({ color: 0x4a443d, roughness: 1, side: THREE.DoubleSide });
  const tFloorMat = new THREE.MeshStandardMaterial({ color: 0x3a3631, roughness: 1 });
  const faceMat = new THREE.MeshStandardMaterial({ color: 0x9c9384, emissive: 0x3b3731, roughness: 1, side: THREE.DoubleSide });
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xa59d90, roughness: 0.9 });
  const tLampGeos = [];
  for (const tn of tunnels) {
    const path = tn.line.path;
    const offsets = [];
    for (let o = -LID_W; o <= LID_W + 0.01; o += 2) offsets.push(o);
    const lidGeo = sweep(path, { s0: tn.sa, s1: tn.sb, step: 4 }, (s, p, nx, nz) => {
      const prof = [[-LID_W - 2, lidY(p.x - nx * LID_W, p.z - nz * LID_W, LID_W) - 3]];
      for (const o of offsets) prof.push([o, lidY(p.x + nx * o, p.z + nz * o, Math.abs(o))]);
      prof.push([LID_W + 2, lidY(p.x + nx * LID_W, p.z + nz * LID_W, LID_W) - 3]);
      return prof;
    });
    colorize(lidGeo);
    const lid = new THREE.Mesh(lidGeo, terrainMat);
    lid.castShadow = lid.receiveShadow = true;
    scene.add(lid);

    const arch = [[-TUNNEL_R, -0.3]];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI - (i / 10) * Math.PI;
      arch.push([Math.cos(a) * TUNNEL_R, TUNNEL_WALL + Math.sin(a) * TUNNEL_R]);
    }
    arch.push([TUNNEL_R, -0.3]);
    const bore = new THREE.Mesh(sweep(path, { s0: tn.sa - 0.3, s1: tn.sb + 0.3, step: 2 }, arch), boreMat);
    bore.receiveShadow = true;
    scene.add(bore);
    scene.add(new THREE.Mesh(sweep(path, { s0: tn.sa - 0.3, s1: tn.sb + 0.3, step: 2 }, [[-TUNNEL_R, 0.012], [TUNNEL_R, 0.012]]), tFloorMat));
    for (let s = tn.sa + 12; s < tn.sb - 6; s += 22) {
      for (const side of [-1, 1]) tLampGeos.push(new THREE.BoxGeometry(0.15, 0.25, 0.7).translate(side * (TUNNEL_R - 0.15), TUNNEL_WALL - 0.4, 0).applyMatrix4(trackMatrix(path, s)));
    }
    for (const [s, out] of [[tn.sa, -1], [tn.sb, 1]]) {
      const { p, n } = frameAt(path, s);
      const shape = new THREE.Shape();
      const top = offsets.map((o) => [o, lidY(p.x + n.x * o, p.z + n.z * o, Math.abs(o))]);
      const bottom = offsets.map((o) => [o, Math.min(height(p.x + n.x * o, p.z + n.z * o) - 1, -0.9)]).reverse();
      shape.moveTo(top[0][0], top[0][1]);
      for (const [o, y] of top.slice(1)) shape.lineTo(o, y);
      for (const [o, y] of bottom) shape.lineTo(o, y);
      shape.holes.push(archShape(TUNNEL_R, TUNNEL_WALL, -0.6));
      const face = new THREE.Mesh(new THREE.ShapeGeometry(shape, 6), faceMat);
      face.applyMatrix4(trackMatrix(path, s));
      scene.add(face);
      const ringShape = archShape(TUNNEL_R + 1.1, TUNNEL_WALL, -0.6);
      ringShape.holes.push(archShape(TUNNEL_R, TUNNEL_WALL, -0.6));
      const ringGeo = new THREE.ExtrudeGeometry(ringShape, { depth: 0.9, bevelEnabled: false, curveSegments: 16 });
      ringGeo.translate(0, 0, out > 0 ? 0 : -0.9);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.applyMatrix4(trackMatrix(path, s));
      ring.castShadow = ring.receiveShadow = true;
      scene.add(ring);
      // portal name plate
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8), new THREE.MeshBasicMaterial({ map: signTexture(tn.name, { bg: '#3d3a36', fg: '#f1e7c9' }) }));
      plate.applyMatrix4(new THREE.Matrix4().makeRotationY(out > 0 ? 0 : Math.PI).setPosition(0, TUNNEL_WALL + TUNNEL_R + 0.65, out > 0 ? 0.92 : -0.92));
      plate.applyMatrix4(trackMatrix(path, s));
      scene.add(plate);
    }
  }
  if (tLampGeos.length) scene.add(new THREE.Mesh(mergeGeometries(tLampGeos), new THREE.MeshBasicMaterial({ color: 0xffd58a })));
  // double-track portals of the high-speed line, a short dark bore and a hill lid over it
  {
    const { C, sW, sE } = hsrPortals;
    const R = 6.2;
    const WALL = 3.2;
    const offsets = [];
    for (let o = -LID_W; o <= LID_W + 0.01; o += 2) offsets.push(o);
    for (const [s, out, a, b, name] of [[sE, -1, sE, C.length, 'Hầm Xuyên Núi Đông'], [sW, 1, 0, sW, 'Hầm Xuyên Núi Tây']]) {
      const lidGeo = sweep(C, { s0: a, s1: b, step: 4 }, (ss, p, nx, nz) => {
        const prof = [[-LID_W - 2, lidY(p.x - nx * LID_W, p.z - nz * LID_W, LID_W) - 3]];
        for (const o of offsets) prof.push([o, Math.max(lidY(p.x + nx * o, p.z + nz * o, Math.abs(o)), Math.abs(o) < R + 2 ? WALL + R + 3 : -50)]);
        prof.push([LID_W + 2, lidY(p.x + nx * LID_W, p.z + nz * LID_W, LID_W) - 3]);
        return prof;
      });
      colorize(lidGeo);
      const lid = new THREE.Mesh(lidGeo, terrainMat);
      lid.castShadow = lid.receiveShadow = true;
      scene.add(lid);
      const arch = [[-R, -0.3]];
      for (let i = 0; i <= 12; i++) {
        const ang = Math.PI - (i / 12) * Math.PI;
        arch.push([Math.cos(ang) * R, WALL + Math.sin(ang) * R]);
      }
      arch.push([R, -0.3]);
      scene.add(new THREE.Mesh(sweep(C, { s0: a, s1: b, step: 3 }, arch), boreMat));
      const { p, n } = frameAt(C, s);
      const shape = new THREE.Shape();
      const top = offsets.map((o) => [o, Math.max(lidY(p.x + n.x * o, p.z + n.z * o, Math.abs(o)), WALL + R + 3)]);
      const bottom = offsets.map((o) => [o, Math.min(height(p.x + n.x * o, p.z + n.z * o) - 1, -0.9)]).reverse();
      shape.moveTo(top[0][0], top[0][1]);
      for (const [o, y] of top.slice(1)) shape.lineTo(o, y);
      for (const [o, y] of bottom) shape.lineTo(o, y);
      shape.holes.push(archShape(R, WALL, -0.6));
      const face = new THREE.Mesh(new THREE.ShapeGeometry(shape, 8), faceMat);
      face.applyMatrix4(trackMatrix(C, s));
      scene.add(face);
      const ringShape = archShape(R + 1.3, WALL, -0.6);
      ringShape.holes.push(archShape(R, WALL, -0.6));
      const ringGeo = new THREE.ExtrudeGeometry(ringShape, { depth: 1.2, bevelEnabled: false, curveSegments: 20 });
      ringGeo.translate(0, 0, out > 0 ? 0 : -1.2);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.applyMatrix4(trackMatrix(C, s));
      ring.castShadow = ring.receiveShadow = true;
      scene.add(ring);
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.0), new THREE.MeshBasicMaterial({ map: signTexture(name, { bg: '#3d3a36', fg: '#f1e7c9' }) }));
      plate.applyMatrix4(new THREE.Matrix4().makeRotationY(out > 0 ? 0 : Math.PI).setPosition(0, WALL + R + 0.9, out > 0 ? 1.25 : -1.25));
      plate.applyMatrix4(trackMatrix(C, s));
      scene.add(plate);
    }
  }

  const inTunnel = (line, s, pad = 0) => line.tunnels.some((t) => s > t.sa - pad && s < t.sb + pad);
  const wire = (path, y, closed) => sweep(path, { closed, step: 6 }, [[-0.025, y - 0.025], [0.025, y - 0.025], [0.025, y + 0.025], [-0.025, y + 0.025]]);
  const zoneAt = (line, s) => line.zones.find((z) => z.local(s) >= 0);

  /* ---------- Overhead line (catenary) on the electrified lines ---------- */
  const mastGeos = [];
  const wireGeos = [];
  const fq = { d: 0, path: -1, s: 0 };
  for (const line of groundLines.filter((l) => l.electric)) {
    const P = line.path;
    const li = lines.indexOf(line);
    const extent = (z) => {
      let l = -3.8;
      let r = 3.8;
      for (const lane of z.lanes) {
        l = Math.min(l, lane - 3.8);
        r = Math.max(r, lane + 3.8);
      }
      const st = z.station;
      if (st) {
        for (const p of st.platforms) {
          const o1 = p.island ? p.island + 3.8 : p.lane + p.side * (EDGE + PLATFORM_W + 0.8);
          l = Math.min(l, o1);
          r = Math.max(r, o1);
        }
      }
      return [l, r];
    };
    for (let s = line.closed ? 0 : 30; s < P.length - (line.closed ? 0 : 30); s += 55) {
      if (inTunnel(line, s, 6)) continue;
      const M = trackMatrix(P, s);
      const z = zoneAt(line, s);
      if (z) {
        const [l, r] = extent(z);
        for (const o of [l, r]) mastGeos.push(new THREE.BoxGeometry(0.35, 7.6, 0.35).translate(o, 3.8, 0).applyMatrix4(M));
        mastGeos.push(new THREE.BoxGeometry(r - l + 0.6, 0.35, 0.3).translate((l + r) / 2, 7.3, 0).applyMatrix4(M));
        for (const lane of [0, ...z.lanes]) {
          const off = lane * z.factor(s);
          mastGeos.push(new THREE.BoxGeometry(0.05, 1.35, 0.05).translate(off, 6.6, 0).applyMatrix4(M));
        }
      } else {
        // no mast where it would stand on another track (junctions)
        const mp = new THREE.Vector3(-3.7, 0, 0).applyMatrix4(M);
        trackField.nearest(mp.x, mp.z, fq);
        if (fq.path !== li && fq.d < 3.2) continue;
        mastGeos.push(new THREE.BoxGeometry(0.3, 7.4, 0.3).translate(-3.7, 3.7, 0).applyMatrix4(M));
        mastGeos.push(new THREE.BoxGeometry(4.3, 0.12, 0.12).translate(-1.6, 6.95, 0).applyMatrix4(M));
        mastGeos.push(beam(new THREE.Vector3(-3.6, 6.2, 0), new THREE.Vector3(0.2, 6.95, 0), 0.08).applyMatrix4(M));
        mastGeos.push(new THREE.BoxGeometry(0.05, 1.0, 0.05).translate(0, 6.42, 0).applyMatrix4(M));
      }
    }
    wireGeos.push(wire(P, 5.9, line.closed), wire(P, 6.9, line.closed));
    for (const z of line.zones) for (const lane of z.lanes) wireGeos.push(wire(new LanePath(P, z, lane), 5.9, false), wire(new LanePath(P, z, lane), 6.9, false));
  }
  // high-speed line: masts on the outer edge of the viaduct, wires following the rail level
  for (const [a, b] of hsr.visible) {
    for (let s = a + 25; s < b - 10; s += 50) {
      const M = trackMatrix(hsr.path, s);
      const Y = hsr.yAt(s);
      mastGeos.push(new THREE.BoxGeometry(0.3, 7.6, 0.3).translate(3.5, Y + 3.8, 0).applyMatrix4(M));
      mastGeos.push(new THREE.BoxGeometry(4.0, 0.12, 0.12).translate(1.6, Y + 6.95, 0).applyMatrix4(M));
      mastGeos.push(new THREE.BoxGeometry(0.05, 1.0, 0.05).translate(0, Y + 6.42, 0).applyMatrix4(M));
    }
    for (const y of [5.9, 6.9]) wireGeos.push(sweep(hsr.path, { s0: a, s1: b, step: 6 }, (s) => { const Y = hsr.yAt(s) + y; return [[-0.025, Y - 0.025], [0.025, Y - 0.025], [0.025, Y + 0.025], [-0.025, Y + 0.025]]; }));
  }
  {
    const masts = new THREE.Mesh(mergeGeometries(mastGeos), new THREE.MeshStandardMaterial({ color: 0x7d838a, roughness: 0.5, metalness: 0.6 }));
    masts.castShadow = true;
    scene.add(masts);
    scene.add(new THREE.Mesh(mergeGeometries(wireGeos), new THREE.MeshStandardMaterial({ color: 0x3b3027, roughness: 0.5, metalness: 0.5 })));
  }

  /* ---------- Stations: platforms, canopies, lamps, signs, buildings ---------- */
  const B = new BuildingBatch();
  const occ = new Occupancy(MAP_SIZE, 2);
  const platformMat = new THREE.MeshStandardMaterial({ color: 0xbdb7ad, roughness: 0.9 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.7 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3f6f8f, roughness: 0.6, side: THREE.DoubleSide });
  const bulbMat = nightify(new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.4 }), 0xfff0c8, 2.2);
  const postGeos = [];
  const bulbGeos = [];
  const benchGeos = [];
  const platGeos = [];
  const edgeGeos = [];
  const canopyGeos = [];
  const bridgeGeos = [];
  const stairGeos = [];
  const glassGeos = [];
  for (const line of lines) {
    const P = line.path;
    for (const st of line.stations) {
      if (st.shared) continue;
      const Y = line.profile ? line.yAt(st.s) : line.elev || 0;
      const big = st.kind === 'big';
      const s0 = st.s - st.half;
      const s1 = st.s + st.half;
      for (const pl of st.platforms) {
        const o0 = pl.lane + pl.side * EDGE;
        const o1 = pl.island ? pl.island - EDGE : pl.lane + pl.side * (EDGE + PLATFORM_W);
        const sg = Math.sign(o1 - o0);
        platGeos.push(sweep(P, { s0, s1, step: 3 }, [[o0, Y], [o0, Y + PLATFORM_Y], [o1, Y + PLATFORM_Y], [o1, Y]]));
        edgeGeos.push(sweep(P, { s0, s1, step: 3 }, [[o0 + sg * 0.05, Y + PLATFORM_Y + 0.012], [o0 + sg * 0.45, Y + PLATFORM_Y + 0.012]]));
        if (pl.island) edgeGeos.push(sweep(P, { s0, s1, step: 3 }, [[o1 - 0.45, Y + PLATFORM_Y + 0.012], [o1 - 0.05, Y + PLATFORM_Y + 0.012]]));
        const mid = (o0 + o1) / 2;
        const ch = big ? st.half * 0.55 : st.elevated ? st.half * 0.85 : st.half * 0.4;
        if (st.elevated) {
          // metro: one curved roof over the platform and the track, glass screen at the back
          const oc = pl.lane - pl.side * 2.4;
          canopyGeos.push(sweep(P, { s0: st.s - ch, s1: st.s + ch, step: 3 }, [[oc, Y + 5.6], [mid - sg * 1.5, Y + PLATFORM_Y + 4.7], [o1 + sg * 0.3, Y + PLATFORM_Y + 3.7]]));
          for (let ds = -ch + 2; ds <= ch - 2; ds += 7) {
            const M = trackMatrix(P, st.s + ds);
            postGeos.push(new THREE.CylinderGeometry(0.14, 0.14, 3.8, 10).translate(o1 - sg * 0.3, Y + PLATFORM_Y + 1.9, 0).applyMatrix4(M));
          }
        } else canopyGeos.push(sweep(P, { s0: st.s - ch, s1: st.s + ch, step: 3 }, [[o0 + sg * 0.2, Y + PLATFORM_Y + 3.6], [mid, Y + PLATFORM_Y + 3.95], [o1 - sg * 0.2, Y + PLATFORM_Y + 3.6]]));
        for (let ds = -ch + 2; ds <= ch - 2; ds += 9) {
          const M = trackMatrix(P, st.s + ds);
          if (!st.elevated) postGeos.push(new THREE.CylinderGeometry(0.12, 0.12, 3.8, 8).translate(mid, Y + PLATFORM_Y + 1.9, 0).applyMatrix4(M));
          bulbGeos.push(new THREE.BoxGeometry(0.6, 0.1, 0.5).translate(mid, Y + PLATFORM_Y + 3.55, 0).applyMatrix4(M));
          if (Math.abs(ds % 18) < 1) benchGeos.push(new THREE.BoxGeometry(0.5, 0.45, 2.0).translate(mid + sg * 0.9, Y + PLATFORM_Y + 0.25, 0).applyMatrix4(M));
        }
        for (const ds of st.elevated ? [] : [-st.half + 6, -ch - 10, ch + 10, st.half - 6]) {
          const M = trackMatrix(P, st.s + ds);
          postGeos.push(new THREE.CylinderGeometry(0.08, 0.1, 5, 6).translate(mid, Y + PLATFORM_Y + 2.5, 0).applyMatrix4(M));
          bulbGeos.push(new THREE.BoxGeometry(0.9, 0.2, 0.45).translate(mid, Y + PLATFORM_Y + 5.05, 0).applyMatrix4(M));
        }
        if (st.elevated) {
          // stair and lift tower from the street up to the platform, with a short bridge across
          const M = trackMatrix(P, st.s + st.half * 0.45);
          const H = Y + PLATFORM_Y + 3.2;
          const ox = o1 + sg * 4.2;
          const gy = height(st.x, st.z) - 0.5;
          stairGeos.push(new THREE.BoxGeometry(5.0, H - gy, 7.0).translate(ox, (H + gy) / 2, 0).applyMatrix4(M));
          stairGeos.push(new THREE.BoxGeometry(5.6, 0.35, 7.6).translate(ox, H + 0.17, 0).applyMatrix4(M));
          stairGeos.push(new THREE.BoxGeometry(3.4, 0.4, 3.0).translate((o1 + ox) / 2 - sg * 0.3, Y + PLATFORM_Y - 0.2, 0).applyMatrix4(M));
          for (const dz of [-1.5, 1.5]) stairGeos.push(new THREE.BoxGeometry(3.4, 2.6, 0.12).translate((o1 + ox) / 2 - sg * 0.3, Y + PLATFORM_Y + 1.3, dz).applyMatrix4(M));
          const wp = new THREE.Vector3(ox, 0, 0).applyMatrix4(M);
          occ.mark(wp.x, wp.z, 0, 9, 9);
          // glass screen along the back of the platform
          glassGeos.push(sweep(P, { s0: st.s - ch, s1: st.s + ch, step: 3 }, [[o1 + sg * 0.05, Y + PLATFORM_Y], [o1 + sg * 0.05, Y + PLATFORM_Y + 2.6]]));
        }
        // station name boards hanging under the canopy, both directions
        const tex = signTexture(st.name, st.elevated ? { bg: '#5b2c83', fg: '#ffffff' } : undefined);
        const signMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
        for (const ds of [-ch * 0.5, ch * 0.5]) {
          const { p, t, n } = frameAt(P, st.s + ds);
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.0), signMat);
          sign.position.set(p.x + n.x * mid, Y + PLATFORM_Y + 2.85, p.z + n.z * mid);
          sign.rotation.y = Math.atan2(t.x, t.z);
          scene.add(sign);
        }
      }
      // footbridge across all tracks at big stations
      if (big) {
        let l = 0;
        let r = 0;
        for (const pl of st.platforms) {
          const o1 = pl.island ? pl.island - EDGE - 1 : pl.lane + pl.side * (EDGE + PLATFORM_W - 1);
          l = Math.min(l, o1);
          r = Math.max(r, o1);
        }
        l = Math.min(l, st.site.off * 0.6);
        const M = trackMatrix(P, st.s + st.half * 0.62);
        bridgeGeos.push(new THREE.BoxGeometry(r - l, 0.35, 3.2).translate((l + r) / 2, 7.6, 0).applyMatrix4(M));
        bridgeGeos.push(new THREE.BoxGeometry(r - l, 2.6, 0.12).translate((l + r) / 2, 9.0, 1.55).applyMatrix4(M));
        bridgeGeos.push(new THREE.BoxGeometry(r - l, 2.6, 0.12).translate((l + r) / 2, 9.0, -1.55).applyMatrix4(M));
        bridgeGeos.push(new THREE.BoxGeometry(r - l + 0.4, 0.25, 3.6).translate((l + r) / 2, 10.4, 0).applyMatrix4(M));
        for (const pl of st.platforms) {
          const mid = pl.island ? (pl.lane + pl.side * EDGE + pl.island - EDGE) / 2 : pl.lane + pl.side * (EDGE + PLATFORM_W / 2);
          bridgeGeos.push(new THREE.BoxGeometry(2.4, 7.6 - PLATFORM_Y, 3.2).translate(mid, PLATFORM_Y + (7.6 - PLATFORM_Y) / 2, -3.4).applyMatrix4(M));
        }
        bridgeGeos.push(new THREE.BoxGeometry(2.6, 7.6, 3.4).translate(l, 3.8, 0).applyMatrix4(M));
      }
      if (st.elevated) continue;
      // station building, facing the tracks
      const f = frameAt(P, st.s);
      const sg = st.buildingSide;
      const yaw = Math.atan2(-sg * f.n.x, -sg * f.n.z);
      const y = line.profile ? Y : Math.min(ground(st.site.x, st.site.z), 0.2);
      const m = placeMatrix(st.site.x, y - 0.1, st.site.z, yaw);
      stationBuilding(B, m, st, big);
      const w = big ? 62 : 22;
      occ.mark(st.site.x, st.site.z, yaw, w, st.site.depth + 14);
    }
  }
  const addMerged = (geos, mat, cast = true) => {
    if (!geos.length) return null;
    const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  addMerged(platGeos, platformMat);
  addMerged(edgeGeos, edgeMat, false);
  addMerged(canopyGeos, canopyMat);
  addMerged(postGeos, new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.5 }));
  addMerged(bulbGeos, bulbMat, false);
  addMerged(benchGeos, new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.8 }));
  addMerged(bridgeGeos, new THREE.MeshStandardMaterial({ color: 0x6f8fa6, roughness: 0.6, metalness: 0.3 }));
  addMerged(stairGeos, new THREE.MeshStandardMaterial({ color: 0xd9d4ca, roughness: 0.8 }));
  if (glassGeos.length) {
    const g = new THREE.Mesh(mergeGeometries(glassGeos), new THREE.MeshStandardMaterial({ color: 0x9fc4d6, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    scene.add(g);
  }

  /* ---------- Roads, level crossings ---------- */
  const crossings = [];
  for (const road of roads) {
    // the expressway flies over everything; nothing to do
    if (road.base) {
      road.y = () => road.base;
      continue;
    }
    for (const line of groundLines) {
      for (const hit of intersectPaths(line.path, road.path, 4)) {
        if ((road.overpass || []).some(([x, z]) => Math.hypot(hit.x - x, hit.z - z) < 40)) {
          road.overs.push({ line, sRoad: hit.sb, sLine: hit.sa, x: hit.x, z: hit.z });
          continue;
        }
        const bad = zoneAt(line, hit.sa) || inTunnel(line, hit.sa, 30) || bridges.some((b) => b.line === line && hit.sa > b.s0 - 20 && hit.sa < b.s1 + 20);
        if (bad) {
          console.warn('Level crossing skipped (zone/tunnel/bridge):', road.name, line.name, Math.round(hit.x), Math.round(hit.z));
          continue;
        }
        const c = { road, line, sRoad: hit.sb, sLine: hit.sa, x: hit.x, z: hit.z, sin: hit.sin };
        crossings.push(c);
        road.crossings.push(c);
      }
    }
    road.y = (s) => {
      let y = road.traffic ? 0.1 : 0.08;
      const L = road.path.length;
      for (const c of road.crossings) {
        let ds = Math.abs(s - c.sRoad);
        if (road.closed) ds = Math.min(ds, L - ds);
        // level crossing: the road rises gently to rail-head level and stays flat across the track,
        // so the rails show in the crossing panels instead of disappearing under the asphalt
        const flat = 3.4 / Math.max(0.35, c.sin) + 1.5;
        y = Math.max(y, 0.1 + 0.46 * smooth(flat + 18, flat, ds));
      }
      // road bridge over the railway: level on top, long ramps either side
      for (const o of road.overs) {
        let ds = Math.abs(s - o.sRoad);
        if (road.closed) ds = Math.min(ds, L - ds);
        y = Math.max(y, 0.1 + (OVERPASS_Y - 0.1) * smooth(OVER_FLAT + OVER_RAMP, OVER_FLAT, ds));
      }
      return y;
    };
  }
  for (const line of lines) {
    // points where a driver sounds the horn: tunnel mouths (both ends) and level crossings
    line.hornPoints = [];
    for (const t of line.tunnels) line.hornPoints.push({ s: t.sa, kind: 'tunnel', dir: 1 }, { s: t.sb, kind: 'tunnel', dir: -1 });
    for (const c of crossings) if (c.line === line) line.hornPoints.push({ s: c.sLine, kind: 'crossing', dir: 0 });
    // mountain line: a whistle before each viaduct, the sound echoing round the valley
    for (const b of passBridges) if (b.line === line) line.hornPoints.push({ s: Math.max(5, b.s0 - 60), kind: 'bridge', dir: 0 });
  }

  /* ---------- Houses ---------- */
  const villages = [];
  for (const st of stations) {
    if (st.kind === 'big' || st.shared || st.elevated) continue;
    villages.push({ x: st.site.x, z: st.site.z, r: 170, n: 14 + Math.floor(rng() * 8) });
  }
  const houseCount = buildTown({
    ground,
    trackField,
    roadField,
    isWater,
    occ,
    batch: B,
    rng,
    roads,
    towns: TOWNS,
    villages,
    stationSites: sites,
  });
  B.finish(scene);

  /* ---------- Trees ---------- */
  const pineTrunk = new THREE.CylinderGeometry(0.22, 0.32, 2.2, 6).translate(0, 1.1, 0);
  const pineCrown = new THREE.ConeGeometry(2.1, 6.5, 7).translate(0, 2.2 + 3.0, 0);
  const roundTrunk = new THREE.CylinderGeometry(0.28, 0.38, 2.8, 6).translate(0, 1.4, 0);
  const roundCrown = new THREE.IcosahedronGeometry(2.6, 0).translate(0, 4.6, 0);
  const palmTrunk = new THREE.CylinderGeometry(0.16, 0.26, 7, 6).translate(0, 3.5, 0);
  const palmCrown = new THREE.ConeGeometry(2.6, 1.6, 7).translate(0, 7.4, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  const pines = [];
  const rounds = [];
  const palms = [];
  const R = HALF - 60;
  for (let k = 0; k < 16000 && pines.length + rounds.length + palms.length < 5200; k++) {
    const x = (rng() * 2 - 1) * R;
    const z = (rng() * 2 - 1) * R;
    const s = 0.75 + rng() * 0.85;
    const rot = rng() * Math.PI * 2;
    const type = rng();
    if (trackField.dist(x, z) < 16) continue;
    if (roadField.dist(x, z) < 8) continue;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 12) continue;
    if (riverField.dist(x, z) < 40) continue;
    if (sites.some((st) => Math.hypot(st.x - x, st.z - z) < st.keep + 20)) continue;
    if (occ.has(x, z) || occ.has(x + 3, z) || occ.has(x - 3, z) || occ.has(x, z + 3) || occ.has(x, z - 3)) continue;
    const h = ground(x, z);
    if (h > 175 || h < 0.2) continue;
    const town = TOWNS.find((t) => Math.hypot(x - t.x, z - t.z) < t.r);
    if (town && rng() < 0.6) continue;
    const item = { x, y: h - 0.2, z, s, rot };
    if (h > 40 || type < 0.45) pines.push(item);
    else if (type < 0.58 && h < 20) palms.push(item);
    else rounds.push(item);
  }
  const placeInstanced = (geo, mat, items, colorFn) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    mesh.count = items.length;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    items.forEach((it, i) => {
      q.setFromEuler(e.set(0, it.rot, 0));
      m.compose(v.set(it.x, it.y, it.z), q, sc.set(it.s, it.s, it.s));
      mesh.setMatrixAt(i, m);
      if (colorFn) mesh.setColorAt(i, colorFn(it, i));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  for (const it of [...pines, ...rounds, ...palms]) obstacles.push({ x: it.x, z: it.z, r: 0.3 * it.s + 0.15 });
  const tc2 = new THREE.Color();
  placeInstanced(pineTrunk, trunkMat, pines);
  placeInstanced(pineCrown, crownMat, pines, () => tc2.setHSL(0.33 + rng() * 0.05, 0.45 + rng() * 0.15, 0.2 + rng() * 0.08));
  placeInstanced(roundTrunk, trunkMat, rounds);
  placeInstanced(roundCrown, crownMat, rounds, () => tc2.setHSL(0.22 + rng() * 0.1, 0.5 + rng() * 0.2, 0.3 + rng() * 0.1));
  placeInstanced(palmTrunk, trunkMat, palms);
  placeInstanced(palmCrown, crownMat, palms, () => tc2.setHSL(0.27 + rng() * 0.05, 0.55, 0.32 + rng() * 0.06));

  /* ---------- Clouds ---------- */
  const puffs = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rr = i === 0 ? 0 : 16 + rng() * 6;
    const g = new THREE.IcosahedronGeometry(i === 0 ? 22 : 12 + rng() * 6, 1);
    g.translate(i === 0 ? 0 : Math.cos(a) * rr * 1.4, i === 0 ? 4 : rng() * 4 - 2, i === 0 ? 0 : Math.sin(a) * rr);
    puffs.push(g);
  }
  const CLOUDS = 40;
  const clouds = new THREE.InstancedMesh(mergeGeometries(puffs), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.8, depthWrite: false }), CLOUDS);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (let i = 0; i < CLOUDS; i++) {
      const a = rng() * Math.PI * 2;
      const r = 200 + rng() * 1800;
      const s = 0.6 + rng() * 1.1;
      q.setFromEuler(e.set(0, rng() * Math.PI, 0));
      m.compose(v.set(Math.cos(a) * r, 440 + rng() * 140, Math.sin(a) * r), q, sc.set(s, s * 0.45, s));
      clouds.setMatrixAt(i, m);
    }
  }
  scene.add(clouds);

  const graph = buildGraph(lines, junctions);
  return {
    ...net,
    graph,
    lines,
    main,
    mountain,
    metroA,
    metroB,
    viaducts,
    groundTrackField,
    groundRoadField,
    paths,
    river,
    roads,
    crossings,
    field: trackField,
    roadField,
    height,
    ground,
    isWater,
    stations,
    tunnels,
    bridges,
    clouds,
    terrain,
    towns: TOWNS,
    houseCount,
    passBridges,
    height0,
    occ,
    obstacles,
  };
}
