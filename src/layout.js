import { TrackPath, Zone, frameAt, smooth } from './track.js';

export const MAP_SIZE = 3400;
export const HALF = MAP_SIZE / 2;
export const LAKE = { x: -60, z: 340, r: 120 };
export const WATER_Y = -0.9;
export const RING = [1250, 1500]; // mountains around the valley (inner, outer radius)
export const HILL = { x: -60, z: -718, h: 62, r: 230 }; // hill crossed by the main line tunnel
export const BASIN = { x: 1430, z: 120, r: 140 }; // high valley at the end of the mountain line
export const PLATFORM_Y = 1.6;
export const EDGE = 1.75; // platform edge distance from track centre
export const PLATFORM_W = 4.4;
export const LANE = 5; // spacing between parallel tracks
export const METRO_Y = 10.5; // rail level of the elevated metro
export const METRO_GAP = 2.1; // each metro track sits this far from the viaduct centre line
export const EXPRESS_Y = 19.5; // deck level of the elevated expressway (above the metro)
export const OVERPASS_Y = 9.6; // deck level of a road bridge over the railway

// Mountains north of the main line that the pass line ("Tuyến Đèo") winds through: two peaks
// either side of the saddle, a peak between the pass and the main-line hill, and the knoll the
// spiral loop runs round. (x, z, height, radius)
export const PASS_PEAKS = [
  { x: -170, z: -1165, h: 120, r: 175 },
  { x: 430, z: -1190, h: 135, r: 190 },
  { x: 140, z: -880, h: 80, r: 135 },
  { x: -660, z: -965, h: 85, r: 150 },
  { x: 870, z: -930, h: 90, r: 160 },
  { x: -430, z: -905, h: 40, r: 58 }, // knoll inside the spiral
  { x: 110, z: -1045, h: 24, r: 240 }, // the saddle itself, broad and low
];
export const PASS_GRADE = 0.034; // steepest gradient of the pass line (3.4 %)

const MAIN_PTS = [
  [820, -60], [835, 180], [770, 420], [580, 600], [310, 700], [40, 725], [-250, 700], [-520, 610], [-700, 430],
  [-660, 230], [-540, 50], [-600, -170], [-730, -340], [-580, -540], [-330, -660], [-60, -720], [220, -715],
  [470, -630], [680, -440], [790, -240],
];

export const RIVER_PTS = [
  [-60, 380], [-80, 500], [-40, 610], [-95, 730], [-60, 850], [-120, 990], [-90, 1130], [-140, 1320], [-110, 1500], [-150, 1760],
];

export const ROADS = [
  {
    name: 'Đường Vành Đai Đông',
    traffic: true,
    closed: true,
    pts: [[420, 340], [600, 470], [780, 520], [900, 460], [930, 300], [960, 100], [960, -180], [880, -300], [700, -260], [480, -200], [330, 0], [330, 200]],
    overpass: [[773, -284]], // here the road climbs over the main line
  },
  {
    name: 'Đường Vành Đai Tây',
    traffic: true,
    closed: true,
    pts: [[-300, 180], [-380, -40], [-500, -160], [-760, -150], [-950, -40], [-960, 200], [-820, 320], [-600, 280], [-420, 300]],
    overpass: [[-687, 299]],
  },
  {
    // elevated expressway on piers, crossing over the metro, the railway and the ring road
    name: 'Cao Tốc Trên Cao',
    traffic: true,
    closed: true,
    base: EXPRESS_Y,
    lanes: 2, // two lanes per direction
    pts: [[150, -330], [420, -330], [620, -300], [860, -200], [1000, -20], [1010, 200], [880, 330], [700, 170], [560, 100], [380, 120], [230, 60], [100, -140]],
  },
  { name: 'Phố Ga Trung Tâm', traffic: true, closed: false, pts: [[790, 58], [650, 45], [520, 10], [395, -95]] },
  { name: 'Phố Ga Tây Sơn', traffic: true, closed: false, pts: [[-548, 548], [-500, 470], [-430, 318]] },
];

// centre line of the metro viaduct (closed loop around the city centre, crossing the main line twice)
const METRO_PTS = [[430, -110], [560, -175], [700, -175], [790, -110], [890, -30], [905, 80], [880, 180], [760, 250], [620, 300], [480, 290], [380, 200], [360, 40]];

function makeStation(line, { name, near, kind, half = 80, side = 1, s = null, buildingSide = null, island = 0 }) {
  const path = line.path;
  const sc = s ?? path.project(near[0], near[1]);
  let lanes = [];
  let platforms = [];
  if (kind === 'big') {
    lanes = [-LANE, LANE];
    platforms = [{ lane: -LANE, side: -1 }, { lane: LANE, side: 1, island }];
  } else if (kind === 'pass') {
    if (line.closed) {
      lanes = [LANE * side];
      platforms = [{ lane: 0, side: -side }, { lane: LANE * side, side }];
    } else {
      lanes = [LANE];
      platforms = [{ lane: 0, side: -1 }, { lane: LANE, side: 1 }];
    }
  } else {
    platforms = [{ lane: 0, side }];
  }
  const ramp = 48;
  const zone = lanes.length ? new Zone(line, path.wrap(sc - half - ramp - 12), path.wrap(sc + half + ramp + 12), lanes, ramp) : null;
  const st = {
    name,
    kind,
    line,
    s: sc,
    half,
    zone,
    platforms,
    platformLanes: platforms.map((p) => p.lane),
    buildingSide: buildingSide ?? (kind === 'big' ? -1 : platforms[platforms.length - 1].side),
  };
  if (zone) zone.station = st;
  const f = frameAt(path, sc);
  st.x = f.p.x;
  st.z = f.p.z;
  line.stations.push(st);
  if (zone) line.zones.push(zone);
  return st;
}

/** Cubic Bezier between two anchors with given unit tangents, sampled every ~6 m. */
function bezier(p0, t0, p1, t1, k = 0.38) {
  const d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const c0 = [p0[0] + t0[0] * d * k, p0[1] + t0[1] * d * k];
  const c1 = [p1[0] - t1[0] * d * k, p1[1] - t1[1] * d * k];
  const n = Math.max(4, Math.ceil(d / 6));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = (1 - t) ** 3;
    const b = 3 * (1 - t) ** 2 * t;
    const c = 3 * (1 - t) * t * t;
    const e = t ** 3;
    out.push([a * p0[0] + b * c0[0] + c * c1[0] + e * p1[0], a * p0[1] + b * c0[1] + c * c1[1] + e * p1[1]]);
  }
  return out;
}
/** Smooth track through anchors [{p:[x,z], t:[tx,tz]}] (tangents are normalised here). */
function anchored(anchors) {
  const A = anchors.map(({ p, t }) => {
    const l = Math.hypot(t[0], t[1]);
    return { p, t: [t[0] / l, t[1] / l] };
  });
  const pts = [];
  for (let i = 0; i < A.length - 1; i++) {
    const seg = bezier(A[i].p, A[i].t, A[i + 1].p, A[i + 1].t);
    if (i) seg.shift();
    pts.push(...seg);
  }
  return pts;
}

const line = (o) => ({ zones: [], stations: [], tunnels: [], closed: false, electric: false, elev: 0, ...o });

export function buildNetwork() {
  const main = line({ id: 0, name: 'Tuyến Chính', path: new TrackPath('Tuyến Chính', MAIN_PTS, true), closed: true, electric: true, color: '#d9472b' });
  makeStation(main, { name: 'Ga Trung Tâm', near: [826, 60], kind: 'big', buildingSide: -1 });
  makeStation(main, { name: 'Ga Hoa Sen', near: [330, 695], kind: 'pass', side: 1 });
  makeStation(main, { name: 'Ga Tây Sơn', near: [-580, 590], kind: 'big', buildingSide: -1 });
  makeStation(main, { name: 'Ga Đồi Thông', near: [-640, -470], kind: 'pass', side: 1 });
  makeStation(main, { name: 'Ga Mây Trắng', near: [600, -540], kind: 'pass', side: 1 });
  const at = (s) => {
    const f = frameAt(main.path, s);
    return { p: [f.p.x, f.p.z], t: [f.t.x, f.t.z] };
  };
  const J = { P1: 300, J1: 450, P2: 750, J2: 2600 };

  // Mountain branch: a single track from a triangle junction ("wye") north of Ga Trung Tâm,
  // up through Ga Đèo Gió (passing loop) to the terminus Ga Thung Lũng Mây. Trains go up, turn
  // round at the terminus, come down and rejoin the main line by the other leg of the triangle.
  const APEX = [1030, 450];
  const mountain = line({
    id: 1,
    name: 'Tuyến Núi',
    path: new TrackPath('Tuyến Núi', [APEX, [1150, 452], [1240, 425], [1320, 350], [1385, 245], [1428, 125], [1440, 20]], false),
    bidir: true,
    region: 'mountain',
    vlim: 18,
    color: '#2b7bd9',
  });
  const ml = mountain.path.length;
  makeStation(mountain, { name: 'Ga Đèo Gió', near: [1200, 440], kind: 'pass', half: 48 });
  makeStation(mountain, { name: 'Ga Thung Lũng Mây', kind: 'terminus', s: ml - 85, half: 80, side: 1 });
  mountain.deadEnd = ml;
  const mt0 = frameAt(mountain.path, 0).t;
  const legS = line({
    id: 4,
    name: 'Nhánh lên núi',
    path: new TrackPath('Nhánh lên núi', anchored([at(J.P1), { p: [905, 362], t: [0.62, 0.78] }, { p: APEX, t: [mt0.x, mt0.z] }]), false),
    region: 'mountain',
    branch: true,
    vlim: 14,
    color: '#2b7bd9',
  });
  const legN = line({
    id: 5,
    name: 'Nhánh xuống núi',
    path: new TrackPath('Nhánh xuống núi', anchored([{ p: APEX, t: [-mt0.x, -mt0.z] }, { p: [880, 528], t: [-0.86, 0.5] }, at(J.P2)]), false),
    region: 'mountain',
    branch: true,
    vlim: 14,
    color: '#2b7bd9',
  });

  // Cross line: a one-way short cut through the middle of the loop with Ga Bờ Hồ, from the north
  // side of Ga Trung Tâm to the west side before Ga Đồi Thông (skipping Hoa Sen and Tây Sơn).
  const cross = line({
    id: 6,
    name: 'Tuyến Ngang',
    path: new TrackPath(
      'Tuyến Ngang',
      anchored([at(J.J1), { p: [640, 430], t: [-1, -0.05] }, { p: [380, 410], t: [-0.9, -0.4] }, { p: [130, 268], t: [-0.76, -0.65] }, { p: [-80, 135], t: [-0.95, -0.3] }, { p: [-330, 95], t: [-1, 0.05] }, at(J.J2)]),
      false
    ),
    electric: true,
    branch: true,
    vlim: 22,
    color: '#e0a92a',
  });
  makeStation(cross, { name: 'Ga Bờ Hồ', near: [130, 268], kind: 'pass', half: 60, side: 1 });

  const pass = buildPass(main, at);

  const junctions = [
    [{ line: main, s: J.P1 }, { line: legS, s: 0 }],
    [{ line: legS, s: 'end' }, { line: legN, s: 0 }, { line: mountain, s: 0 }],
    [{ line: legN, s: 'end' }, { line: main, s: J.P2 }],
    [{ line: main, s: J.J1 }, { line: cross, s: 0 }],
    [{ line: cross, s: 'end' }, { line: main, s: J.J2 }],
    [{ line: main, s: pass.jW }, { line: pass, s: 0 }],
    [{ line: pass, s: 'end' }, { line: main, s: pass.jE }],
  ];
  for (const l of [main, mountain, legS, legN, cross]) l.yAt = () => 0;

  // Elevated metro: one viaduct, two tracks. Each track is its own closed line running one way
  // (the inner track in reverse), with side platforms on the outside at every station.
  const centre = new TrackPath('Metro', METRO_PTS, true);
  const offsetPts = (o) => {
    const out = [];
    const n = Math.round(centre.length / 8);
    for (let i = 0; i < n; i++) {
      const f = frameAt(centre, (i / n) * centre.length);
      out.push([f.p.x + f.n.x * o, f.p.z + f.n.z * o]);
    }
    return out;
  };
  const metroLine = (id, name, pts, color) => ({ id, name, path: new TrackPath(name, pts, true), closed: true, zones: [], stations: [], tunnels: [], electric: true, elev: METRO_Y, metro: true, color });
  const metroA = metroLine(2, 'Metro số 1 · chiều thuận', offsetPts(METRO_GAP), '#8e44ad');
  const metroB = metroLine(3, 'Metro số 1 · chiều ngược', offsetPts(-METRO_GAP).reverse(), '#b06ad0');
  metroA.centre = metroB.centre = centre;
  const METRO_STATIONS = [
    ['Metro Nhà Hát', [700, 268]],
    ['Metro Chợ Lớn', [420, 252]],
    ['Metro Phố Cổ', [600, -178]],
    ['Metro Bến Xe', [902, 50]],
  ];
  for (const [name, near] of METRO_STATIONS) {
    const a = makeStation(metroA, { name, near, kind: 'halt', half: 42, side: 1 });
    const b = makeStation(metroB, { name, near, kind: 'halt', half: 42, side: 1 });
    a.elevated = b.elevated = true;
    b.twin = a; // drawn once on the minimap / counted once
  }
  metroA.yAt = metroB.yAt = () => METRO_Y;
  for (const l of [metroA, metroB]) {
    // signal blocks: split after every station so the trains keep their distance
    l.blockAt = l.stations.flatMap((st) => [st.s + st.half + 15, st.s + st.half + 15 + l.path.length / 8]);
  }

  const hsr = buildHSR();
  return { lines: [main, mountain, legS, legN, cross, metroA, metroB, hsr, pass], junctions, main, mountain, legS, legN, cross, metroA, metroB, hsr, pass };
}

/*
 * City streets that run alongside the railway (like the streets beside the tracks through a real
 * city centre). Each one is built from the track geometry at a fixed offset, wider where the
 * station building and its forecourt stand; their ends join the ring roads, so traffic flows
 * from street to street.
 */
export function parallelRoads(net) {
  const { main, cross } = net;
  const along = (line, xa, za, xb, zb, off, extra = []) => {
    const P = line.path;
    const sa = P.project(xa, za);
    const len = P.ahead(sa, P.project(xb, zb));
    const pts = [];
    const n = Math.max(2, Math.round(len / 30));
    for (let i = 0; i <= n; i++) {
      const s = P.wrap(sa + (i / n) * len);
      let o = off;
      for (const st of line.stations) {
        let ds = Math.abs(s - st.s);
        if (P.closed) ds = Math.min(ds, P.length - ds);
        const wide = Math.sign(off) * (st.kind === 'big' ? 54 : 42);
        o += (wide - off) * smooth(st.half + 90, st.half + 30, ds) * (Math.abs(wide) > Math.abs(o) ? 1 : 0);
      }
      const f = frameAt(P, s);
      pts.push([f.p.x + f.n.x * o, f.p.z + f.n.z * o]);
    }
    return pts;
  };
  return [
    {
      name: 'Đường Song Hành Ga Trung Tâm',
      traffic: true,
      closed: false,
      pts: [[505, -197], [610, -152], [705, -126], ...along(main, 812, -110, 812, 305, -27), [765, 346], [640, 350], [520, 350], [438, 346]],
    },
    {
      name: 'Đường Ven Tuyến Ngang',
      traffic: true,
      closed: false,
      pts: [[408, 368], ...along(cross, 370, 404, -280, 96, -30), [-338, 62]],
    },
  ];
}

/*
 * Mountain pass: a one-way alternative to the main line through Hầm Đồi Bắc. It leaves the main
 * line after Ga Đồi Thông, climbs into the northern mountains, gains height in a full spiral loop
 * (the track passes over itself on a stone arch bridge), stops at Ga Đỉnh Đèo on the saddle,
 * then runs down the far side and rejoins the main line after Ga Mây Trắng. Not electrified, so
 * only diesel and steam trains take it; each of them picks the tunnel or the pass at random.
 */
function buildPass(main, at) {
  const dt = main.stations.find((s) => s.name === 'Ga Đồi Thông');
  const mt = main.stations.find((s) => s.name === 'Ga Mây Trắng');
  const jW = Math.max(main.path.project(-455, -608), dt.zone.s1 + 70);
  const jE = Math.max(main.path.project(724, -372), mt.zone.s1 + 80);
  const pass = line({
    id: 8,
    name: 'Tuyến Đèo',
    path: new TrackPath(
      'Tuyến Đèo',
      anchored([
        at(jW),
        { p: [-352, -760], t: [0.2, -1] },
        { p: [-338, -890], t: [-0.2, -1] },
        // spiral loop round the knoll, climbing all the way
        { p: [-410, -985], t: [-1, -0.25] },
        { p: [-515, -945], t: [-0.4, 1] },
        { p: [-495, -840], t: [0.8, 0.55] },
        { p: [-400, -828], t: [1, -0.2] },
        // ... over its own track, then along the mountainside to the saddle
        { p: [-255, -885], t: [0.88, -0.48] },
        { p: [-85, -990], t: [0.88, -0.47] },
        { p: [80, -1040], t: [1, 0] },
        { p: [290, -1035], t: [1, 0.12] },
        // down the eastern side
        { p: [520, -985], t: [0.85, 0.5] },
        { p: [660, -880], t: [0.4, 0.92] },
        { p: [700, -700], t: [0.05, 1] },
        { p: [708, -540], t: [0.12, 1] },
        at(jE),
      ]),
      false
    ),
    branch: true,
    pass: true,
    profile: true,
    vlim: 12, // tight curves in the mountains
    blockLen: 380,
    color: '#8d5a2b',
  });
  pass.jW = jW;
  pass.jE = jE;
  const st = makeStation(pass, { name: 'Ga Đỉnh Đèo', near: [80, -1040], kind: 'pass', half: 60 });

  // vertical profile: level off the junctions, steady climb, level through the summit station,
  // steeper descent; vertical curves by smoothing the corners
  const L = pass.path.length;
  const F = 170;
  const p0 = st.zone.s0 - 70;
  const p1 = st.zone.s1 + 70;
  const H = Math.min(PASS_GRADE * 0.8 * (p0 - F), PASS_GRADE * (L - F - p1));
  const n = Math.ceil(L) + 1;
  let ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = i;
    ys[i] = s < F ? 0 : s < p0 ? (H * (s - F)) / (p0 - F) : s <= p1 ? H : s < L - F ? (H * (L - F - s)) / (L - F - p1) : 0;
  }
  for (let pass2 = 0; pass2 < 2; pass2++) {
    const R = 35;
    const sm = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let a = 0;
      let c = 0;
      for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) {
        a += ys[k];
        c++;
      }
      sm[i] = a / c;
    }
    ys = sm;
  }
  ys[0] = 0;
  ys[n - 1] = 0;
  pass.summit = H;
  pass.yAt = (s) => {
    const f = Math.min(n - 1, Math.max(0, s));
    const i = Math.min(n - 2, Math.floor(f));
    return ys[i] + (ys[i + 1] - ys[i]) * (f - i);
  };
  pass.gradeAt = (s) => (pass.yAt(s + 4) - pass.yAt(s - 4)) / 8;
  return pass;
}

/*
 * High-speed line: a double-track viaduct straight across the southern valley. At both ends the
 * tracks dive into tunnels and turn round inside the mountains (out of sight), so the 400 km/h
 * train crosses the map every few tens of seconds, alternately on each track.
 */
export const HSR_Z = 900;
export const HSR_PORTAL = 905; // |x| of the tunnel portals
export const HSR_Y = 9; // rail level on the viaduct
function buildHSR() {
  const g = 2.3;
  const X = HSR_PORTAL;
  const pts = [
    [-X, HSR_Z - g], [-X / 2, HSR_Z - g], [0, HSR_Z - g], [X / 2, HSR_Z - g], [X, HSR_Z - g],
    [X + 200, HSR_Z - g - 10], [X + 420, HSR_Z - 120], [X + 560, HSR_Z], [X + 420, HSR_Z + 120], [X + 200, HSR_Z + g + 10],
    [X, HSR_Z + g], [X / 2, HSR_Z + g], [0, HSR_Z + g], [-X / 2, HSR_Z + g], [-X, HSR_Z + g],
    [-X - 200, HSR_Z + g + 10], [-X - 420, HSR_Z + 120], [-X - 560, HSR_Z], [-X - 420, HSR_Z - 120], [-X - 200, HSR_Z - g - 10],
  ];
  const path = new TrackPath('Đường sắt siêu tốc', pts, true);
  const sAt = (x, z) => path.project(x, z);
  const s1 = sAt(X, HSR_Z - g);
  const s2 = sAt(X, HSR_Z + g);
  const s3 = sAt(-X, HSR_Z + g);
  const hsr = line({
    id: 7,
    name: 'Đường sắt siêu tốc',
    path,
    closed: true,
    electric: true,
    solo: true,
    hsr: true,
    color: '#f0f0f0',
    // visible stretches [0, s1] and [s2, s3]; the rest runs in tunnels
    visible: [[0, s1], [s2, s3]],
    tunnels: [
      { sa: s1, sb: s2, hidden: true, name: 'Hầm Xuyên Núi Đông' },
      { sa: s3, sb: path.length, hidden: true, name: 'Hầm Xuyên Núi Tây' },
    ],
    blockAt: [],
  });
  // rail level: on the viaduct in the middle, down to the ground at the portals
  const q = { x: 0, z: 0 };
  hsr.yAt = (s) => {
    path.sample(s, q);
    return HSR_Y * smooth(X - 20, X - 340, Math.abs(q.x));
  };
  return hsr;
}
