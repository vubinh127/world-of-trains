import { TrackPath, Zone, frameAt } from './track.js';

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
  },
  {
    name: 'Đường Vành Đai Tây',
    traffic: true,
    closed: true,
    pts: [[-300, 180], [-380, -40], [-500, -160], [-760, -150], [-950, -40], [-960, 200], [-820, 320], [-600, 280], [-420, 300]],
  },
  { name: 'Phố Ga Trung Tâm', traffic: false, closed: false, pts: [[790, 58], [650, 45], [520, 10], [395, -95]] },
  { name: 'Phố Ga Tây Sơn', traffic: false, closed: false, pts: [[-548, 548], [-500, 470], [-430, 318]] },
];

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

export function buildNetwork() {
  const main = { id: 0, name: 'Tuyến Chính', path: new TrackPath('Tuyến Chính', MAIN_PTS, true), closed: true, zones: [], stations: [], tunnels: [], electric: true, color: '#d9472b' };
  makeStation(main, { name: 'Ga Trung Tâm', near: [826, 60], kind: 'big', buildingSide: -1, island: 14 });
  makeStation(main, { name: 'Ga Hoa Sen', near: [330, 695], kind: 'pass', side: 1 });
  makeStation(main, { name: 'Ga Tây Sơn', near: [-580, 590], kind: 'big', buildingSide: -1 });
  makeStation(main, { name: 'Ga Đồi Thông', near: [-640, -470], kind: 'pass', side: 1 });
  makeStation(main, { name: 'Ga Mây Trắng', near: [600, -540], kind: 'pass', side: 1 });

  // Mountain line: starts beside Ga Trung Tâm (shares its island platform), climbs into the mountains.
  const tt = main.stations[0];
  const mp = main.path;
  const pts = [];
  for (let ds = -85; ds <= 95; ds += 30) {
    const f = frameAt(mp, tt.s + ds);
    pts.push([f.p.x + f.n.x * 14, f.p.z + f.n.z * 14]);
  }
  pts.push([902, 335], [960, 418], [1030, 450], [1150, 452], [1240, 425], [1320, 350], [1385, 245], [1428, 125], [1440, 20]);
  const mountain = { id: 1, name: 'Tuyến Núi', path: new TrackPath('Tuyến Núi', pts, false), closed: false, zones: [], stations: [], tunnels: [], electric: false, color: '#2b7bd9' };
  const ml = mountain.path.length;
  makeStation(mountain, { name: 'Ga Trung Tâm', kind: 'terminus', s: 85, half: 80, side: -1 });
  mountain.stations[0].shared = true; // platform is Ga Trung Tâm's island
  makeStation(mountain, { name: 'Ga Đèo Gió', near: [1090, 452], kind: 'pass', half: 48 });
  makeStation(mountain, { name: 'Ga Thung Lũng Mây', kind: 'terminus', s: ml - 85, half: 80, side: 1 });

  // Single-track sections between passing points (only the mountain line needs them).
  const mid = mountain.stations[1];
  mountain.sections = [
    { from: 0, to: mid.zone.s0, holder: null },
    { from: mid.zone.s1, to: ml, holder: null },
  ];
  return { lines: [main, mountain], main, mountain };
}
