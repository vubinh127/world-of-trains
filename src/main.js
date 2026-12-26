import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { buildWorld } from './world.js';
import { Railway, headlightMat, carMats } from './trains.js';
import { Roads } from './roads.js';
import { Minimap } from './minimap.js';
import { UFO } from './ufo.js';
import { Environment } from './env.js';
import { TrainAudio, HORN_FOR_EVENT } from './audio.js';
import { PlayerCar } from './car.js';
import './style.css';

const $ = (id) => document.getElementById(id);

const MODE_LABEL = {
  follow: 'Theo dõi tàu',
  free: 'Tự do khám phá',
  top: 'Nhìn từ trên cao',
  window: 'Ghế cạnh cửa sổ',
  cab: 'Buồng lái',
  drive: 'Lái xe',
};
// driving a car needs a keyboard and a mouse: only on computers
const DESKTOP = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const COMMON = '<kbd>W</kbd>/<kbd>S</kbd> giữ để tăng/giảm tốc tàu đang xem · <kbd>T</kbd> dừng/chạy thời gian · <kbd>M</kbd> tắt tiếng · <kbd>H</kbd> ẩn giao diện';
const HINTS = {
  orbit: '<kbd>Kéo trái</kbd> di chuyển bản đồ · <kbd>Kéo phải</kbd> xoay góc · <kbd>Cuộn</kbd> zoom<br><kbd>Bấm vào tàu</kbd> để theo dõi · <kbd>1-4</kbd> đổi góc nhìn · <kbd>N</kbd> đổi tàu<br>' + COMMON,
  drive: '<kbd>W</kbd> ga · <kbd>S</kbd> phanh / lùi · <kbd>A</kbd> <kbd>D</kbd> đánh lái · <kbd>Space</kbd> phanh tay<br><kbd>C</kbd> bấm còi · <kbd>V</kbd> camera sau xe / ghế lái · <kbd>Kéo chuột</kbd> xoay camera · <kbd>Cuộn</kbd> zoom · <kbd>Esc</kbd> xuống xe<br><kbd>T</kbd> dừng/chạy thời gian · <kbd>M</kbd> tắt tiếng · <kbd>H</kbd> ẩn giao diện',
  seat: '<kbd>Kéo chuột</kbd> nhìn xung quanh · <kbd>Cuộn</kbd> zoom · <kbd>N</kbd> đổi chỗ khác · <kbd>Esc</kbd> quay lại theo dõi<br>' + COMMON,
};

function start() {
  /* ---------- Renderer / scene ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  $('app').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 1, 16000);
  const env = new Environment(scene, renderer);
  const params = new URLSearchParams(location.search);
  if (params.has('t')) env.setHour(parseFloat(params.get('t')));

  /* ---------- World, trains, road traffic ---------- */
  const world = buildWorld(scene);
  const rail = new Railway(scene, world);
  const trains = rail.trains;
  const roads = new Roads(scene, world);
  const audio = new TrainAudio();
  const car = new PlayerCar(scene, world, roads);
  const ufo = new UFO(scene);
  const ufoVol = (p) => Math.min(1, 260 / Math.max(1, p.distanceTo(camera.position)));
  ufo.onAppear = (p) => audio.ufo('arrive', ufoVol(p));
  ufo.onLeave = (p) => audio.ufo('leave', ufoVol(p));

  // One real headlight beam, on the train we're watching or riding.
  const headlight = new THREE.SpotLight(0xfff0d0, 0, 320, 0.38, 0.55, 1.6);
  scene.add(headlight, headlight.target);

  /* ---------- Controls ---------- */
  const controls = new MapControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minDistance = 8;
  controls.maxDistance = 3400;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.zoomToCursor = true;

  const state = {
    mode: 'follow',
    train: trains[0],
    seat: null, // { train, car, local, baseYaw, label }
    yaw: 0,
    pitch: 0,
    followPrev: new THREE.Vector3(),
    busy: false,
    drive: { view: 'chase', camYaw: 0, orbitYaw: 0, orbitPitch: 0, dist: 9, lookYaw: 0, lookPitch: -0.05 },
  };
  const driveKeys = { f: false, b: false, l: false, r: false, hb: false };

  const tmpV = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler(0, 0, 0, 'YXZ');

  function followPoint(train, out) {
    const p = train.loco.position;
    return out.set(p.x, p.y + 2.5, p.z);
  }

  function useOrbit() {
    if (car.active) car.exit();
    controls.enabled = true;
    camera.near = 1;
    camera.fov = 55;
    camera.updateProjectionMatrix();
  }

  function enterFollow(train = state.train) {
    state.mode = 'follow';
    state.train = train;
    state.seat = null;
    useOrbit();
    const loco = train.loco;
    const ry = loco.rotation.y + (train.head.flip ? Math.PI : 0);
    const fwd = tmpV.set(Math.sin(ry), 0, Math.cos(ry));
    followPoint(train, controls.target);
    camera.position.copy(controls.target).addScaledVector(fwd, -45).add(new THREE.Vector3(Math.cos(ry) * 32, 24, -Math.sin(ry) * 32));
    state.followPrev.copy(controls.target);
    controls.update();
  }

  function enterFree(x, z) {
    state.mode = 'free';
    state.seat = null;
    const wasOrbit = controls.enabled;
    useOrbit();
    if (x !== undefined) {
      const off = wasOrbit ? camera.position.clone().sub(controls.target) : new THREE.Vector3(0, 140, 160);
      if (off.length() > 600) off.setLength(300);
      const y = Math.max(0, world.ground(x, z));
      controls.target.set(x, y, z);
      camera.position.copy(controls.target).add(off);
    }
    controls.update();
  }

  function enterTop() {
    state.mode = 'top';
    state.seat = null;
    useOrbit();
    controls.target.set(150, 0, 0);
    camera.position.set(150, 1900, 1050);
    controls.update();
  }

  const pick = (arr, exclude) => {
    const opts = arr.length > 1 && exclude ? arr.filter((a) => a !== exclude) : arr;
    return opts[Math.floor(Math.random() * opts.length)];
  };

  function enterWindow() {
    const withSeats = trains.filter((t) => t.cars.some((c) => c.def.seats?.length));
    const train = pick(withSeats, state.mode === 'window' ? state.seat?.train : null);
    const cars = train.cars.filter((c) => c.def.seats?.length);
    const car = cars[Math.floor(Math.random() * cars.length)];
    const seat = car.def.seats[Math.floor(Math.random() * car.def.seats.length)];
    const carNo = train.cars.indexOf(car) + 1;
    // seats on a flipped car: left/right swap from the passenger's point of view
    const side = car.flip ? -seat.side : seat.side;
    state.mode = 'window';
    state.train = train;
    state.seat = {
      train,
      car,
      local: seat.local,
      baseYaw: seat.baseYaw,
      label: `Toa ${carNo} · Ghế ${seat.index + 1} · Cửa sổ bên ${side > 0 ? 'phải' : 'trái'}`,
    };
    enterSeatCamera(68);
  }

  function enterCab(train) {
    train = train || pick(trains, state.mode === 'cab' ? state.seat?.train : null);
    const car = train.cars[0];
    state.mode = 'cab';
    state.train = train;
    state.seat = { train, car, local: car.def.eye, baseYaw: Math.PI, label: car.def.kind === 'cab' ? 'Buồng lái · Ghế lái' : 'Đầu máy · Ghế lái' };
    enterSeatCamera(62);
  }

  function enterSeatCamera(fov) {
    if (car.active) car.exit();
    controls.enabled = false;
    state.yaw = 0;
    state.pitch = state.mode === 'cab' ? -0.13 : -0.08;
    camera.near = 0.05;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    updateSeatCamera();
  }

  function updateSeatCamera() {
    const { car, local, baseYaw } = state.seat;
    car.obj.updateMatrixWorld();
    camera.position.copy(local).applyMatrix4(car.obj.matrixWorld);
    tmpE.set(state.pitch, baseYaw + state.yaw, 0, 'YXZ');
    tmpQ.setFromEuler(tmpE);
    camera.quaternion.copy(car.obj.quaternion).multiply(tmpQ);
  }

  /* Fade transition between modes. */
  function transition(fn) {
    if (state.busy) return;
    state.busy = true;
    const fade = $('fade');
    fade.classList.add('on');
    setTimeout(() => {
      fn();
      updateToolbar();
      requestAnimationFrame(() => {
        fade.classList.remove('on');
        state.busy = false;
      });
    }, 300);
  }

  /* ---------- Driving a car (free roam, desktop only) ---------- */
  function enterDrive() {
    if (!DESKTOP) return;
    const at = controls.enabled ? controls.target : camera.position;
    car.spawn(at.x, at.z);
    state.mode = 'drive';
    state.seat = null;
    controls.enabled = false;
    camera.near = 0.1;
    camera.fov = 62;
    camera.updateProjectionMatrix();
    Object.assign(state.drive, { camYaw: car.yaw, orbitYaw: 0, orbitPitch: 0, lookYaw: 0, lookPitch: -0.05 });
    updateDriveCamera(1);
  }

  function exitDrive() {
    const cp = camera.position.clone();
    const x = car.x;
    const y = car.y;
    const z = car.z;
    car.exit();
    state.mode = 'free';
    useOrbit();
    controls.target.set(x, y + 1, z);
    camera.position.copy(cp);
    if (camera.position.distanceTo(controls.target) < 12) camera.position.add(new THREE.Vector3(0, 10, 0));
    controls.update();
    updateToolbar();
  }

  const angleTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  function updateDriveCamera(dt) {
    const D = state.drive;
    car.group.updateMatrixWorld();
    if (D.view === 'cockpit') {
      // the driver's seat (left-hand drive): +x is the car's left side
      camera.position.copy(tmpV.set(0.36, 1.16, -0.1).applyMatrix4(car.group.matrixWorld));
      tmpE.set(D.lookPitch, Math.PI + D.lookYaw, 0, 'YXZ');
      camera.quaternion.copy(car.group.quaternion).multiply(tmpQ.setFromEuler(tmpE));
      return;
    }
    // chase camera: swings round behind the car with a little lag
    D.camYaw += angleTo(D.camYaw, car.yaw) * Math.min(1, dt * 3.2);
    if (pointers.size === 0 && Math.abs(car.v) > 2) D.orbitYaw *= Math.exp(-dt * 0.7);
    const yaw = D.camYaw + D.orbitYaw;
    const dist = D.dist;
    const target = tmpV.set(car.x, car.y + 1.3, car.z);
    camera.position.set(target.x - Math.sin(yaw) * dist, target.y + 1.2 + dist * (0.22 + D.orbitPitch), target.z - Math.cos(yaw) * dist);
    const gy = Math.max(world.ground(camera.position.x, camera.position.z), car.heightAt(camera.position.x, camera.position.z)) + 1.2;
    if (camera.position.y < gy) camera.position.y = gy;
    camera.lookAt(target);
  }

  function setMode(mode) {
    if (mode === 'drive') {
      if (state.mode === 'drive') return;
      transition(enterDrive);
      return;
    }
    if (mode === 'follow') transition(() => enterFollow());
    else if (mode === 'top') transition(enterTop);
    else if (mode === 'window') transition(enterWindow);
    else if (mode === 'cab') transition(() => enterCab());
  }

  function next() {
    if (state.mode === 'window') transition(enterWindow);
    else if (state.mode === 'cab') transition(() => enterCab());
    else {
      const i = trains.indexOf(state.train);
      transition(() => enterFollow(trains[(i + 1) % trains.length]));
    }
  }

  /* ---------- Input ---------- */
  const canvas = renderer.domElement;
  const pointers = new Map();
  let downInfo = null;
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downInfo = { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, mods: e.shiftKey || e.ctrlKey || e.metaKey, count: pointers.size };
    if (state.seat || state.mode === 'drive') canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;
    if (state.mode === 'drive' && pointers.size === 1) {
      const D = state.drive;
      if (D.view === 'cockpit') {
        D.lookYaw = THREE.MathUtils.clamp(D.lookYaw - dx * 0.004, -2.4, 2.4);
        D.lookPitch = THREE.MathUtils.clamp(D.lookPitch - dy * 0.004, -0.8, 0.6);
      } else {
        D.orbitYaw -= dx * 0.006;
        D.orbitPitch = THREE.MathUtils.clamp(D.orbitPitch + dy * 0.003, -0.15, 1.2);
      }
      return;
    }
    if (state.seat && pointers.size === 1) {
      const k = (camera.fov / 60) * 0.0045;
      state.yaw = THREE.MathUtils.clamp(state.yaw - dx * k, -2.2, 2.2);
      state.pitch = THREE.MathUtils.clamp(state.pitch - dy * k, -1.0, 1.0);
      return;
    }
    // In follow mode, a left-drag pan detaches the camera from the train.
    if (state.mode === 'follow' && downInfo && downInfo.button === 0 && !downInfo.mods && pointers.size === 1) {
      if (Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y) > 6) {
        state.mode = 'free';
        updateToolbar();
      }
    }
  });

  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (!downInfo) return;
    const moved = Math.hypot(e.clientX - downInfo.x, e.clientY - downInfo.y);
    const quick = performance.now() - downInfo.t < 450;
    if (e.type === 'pointerup' && moved < 6 && quick && downInfo.button === 0 && downInfo.count === 1 && !state.seat && state.mode !== 'drive') {
      ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(trains.map((t) => t.group), true);
      const hit = hits.find((h) => h.object.userData.train);
      if (hit) {
        const t = hit.object.userData.train;
        if (state.mode === 'follow' || state.mode === 'free') {
          state.mode = 'follow';
          state.train = t;
          followPoint(t, tmpV);
          const off = camera.position.clone().sub(controls.target);
          if (off.length() > 400) off.setLength(80);
          controls.target.copy(tmpV);
          camera.position.copy(tmpV).add(off);
          state.followPrev.copy(tmpV);
          updateToolbar();
        } else transition(() => enterFollow(t));
      }
    }
    if (pointers.size === 0) downInfo = null;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener(
    'wheel',
    (e) => {
      if (state.mode === 'drive') {
        e.preventDefault();
        if (state.drive.view === 'cockpit') {
          camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.03, 35, 90);
          camera.updateProjectionMatrix();
        } else state.drive.dist = THREE.MathUtils.clamp(state.drive.dist * (1 + e.deltaY * 0.001), 5, 40);
        return;
      }
      if (!state.seat) return;
      e.preventDefault();
      camera.fov = THREE.MathUtils.clamp(camera.fov + e.deltaY * 0.03, 25, 90);
      camera.updateProjectionMatrix();
    },
    { passive: false }
  );
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ---------- Throttle (hold to speed up / slow down, release = timetable speed) ---------- */
  const held = { up: false, down: false, btnUp: false, btnDown: false };
  const throttleInput = () => (held.up || held.btnUp ? 1 : 0) - (held.down || held.btnDown ? 1 : 0);
  const holdButton = (el, key) => {
    const on = (e) => {
      e.preventDefault();
      held[key] = true;
      el.classList.add('on');
    };
    const off = () => {
      held[key] = false;
      el.classList.remove('on');
    };
    el.addEventListener('pointerdown', on);
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, off);
  };
  holdButton($('spd-up'), 'btnUp');
  holdButton($('spd-down'), 'btnDown');
  window.addEventListener('blur', () => {
    Object.keys(held).forEach((k) => (held[k] = false));
    Object.keys(driveKeys).forEach((k) => (driveKeys[k] = false));
  });

  /* ---------- Sound ---------- */
  const proximity = (d) => 1 / (1 + (d / 60) ** 2);
  function nearestCar(train) {
    let best = Infinity;
    let car = train.cars[0];
    for (const c of train.cars) {
      const d = c.obj.position.distanceTo(camera.position);
      if (d < best) {
        best = d;
        car = c;
      }
    }
    return { d: best, car };
  }
  function listenVolume(train) {
    if (state.seat) return state.seat.train === train ? 1 : 0.7 * proximity(nearestCar(train).d);
    return proximity(nearestCar(train).d * 0.6);
  }
  function honk(train, pattern) {
    const t = train || (state.seat ? state.seat.train : state.train);
    const d = state.seat && state.seat.train === t ? 0 : nearestCar(t).d;
    const riding = state.seat && state.seat.train === t;
    const vol = riding ? (state.mode === 'cab' ? 0.75 : 0.55) : Math.min(1, 1.4 / (1 + (d / 180) ** 2));
    // sound travels at 343 m/s; a train coming towards us sounds higher (Doppler)
    let doppler = 1;
    if (!riding) {
      const p = t.loco.position;
      const ry = t.loco.rotation.y + (t.head.flip ? Math.PI : 0);
      const dx = camera.position.x - p.x;
      const dz = camera.position.z - p.z;
      const l = Math.hypot(dx, dz) || 1;
      const vr = (t.v * (Math.sin(ry) * dx + Math.cos(ry) * dz)) / l;
      doppler = 343 / (343 - Math.max(-60, Math.min(60, vr)));
    }
    audio.horn(t.horn, pattern, vol, Math.min(1, d / 900), { delay: riding ? 0 : d / 343, doppler });
  }
  function setSound(on) {
    audio.setEnabled(on);
    const b = document.querySelector('#toolbar [data-action="sound"]');
    b.querySelector('.ic').textContent = on ? '🔊' : '🔇';
    b.querySelector('.lb').textContent = on ? 'Âm thanh' : 'Đang tắt';
  }
  const unlock = () => audio.ensure();
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);

  document.querySelectorAll('#toolbar button').forEach((b) => {
    b.addEventListener('click', () => {
      if (b.dataset.mode) setMode(b.dataset.mode);
      else if (b.dataset.action === 'next') next();
      else if (b.dataset.action === 'sound') setSound(!audio.enabled);
    });
  });

  /* ---------- Time of day ---------- */
  const slider = $('time-slider');
  const playBtn = $('time-play');
  function setPlaying(on) {
    env.playing = on;
    playBtn.textContent = on ? '⏸' : '▶';
    playBtn.title = on ? 'Tạm dừng thời gian (T)' : 'Cho thời gian chạy (T)';
  }
  slider.addEventListener('input', () => env.setHour(parseFloat(slider.value)));
  playBtn.addEventListener('click', () => setPlaying(!env.playing));
  // on a phone the clock is a small pill: tapping it opens the slider and the presets
  $('time-label').addEventListener('click', () => $('timebar').classList.toggle('open'));
  // phones have no H key: a button hides the interface to enjoy the view
  $('ui-toggle').addEventListener('click', () => {
    document.body.classList.toggle('hide-ui');
    $('ui-toggle').textContent = document.body.classList.contains('hide-ui') ? '🙈' : '👁';
  });
  for (const el of document.querySelectorAll('#timebar [data-hour]')) el.addEventListener('click', () => env.setHour(parseFloat(el.dataset.hour)));
  if (params.has('t')) setPlaying(false);
  setSound(audio.enabled);

  const keyName = (e) => e.key.toLowerCase();
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const k = keyName(e);
    if (state.mode === 'drive') {
      const map = { w: 'f', arrowup: 'f', s: 'b', arrowdown: 'b', a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r', ' ': 'hb' };
      if (map[k]) {
        driveKeys[map[k]] = true;
        e.preventDefault();
        return;
      }
      if (e.repeat) return;
      if (k === 'c') return audio.carHorn();
      if (k === 'v') {
        state.drive.view = state.drive.view === 'chase' ? 'cockpit' : 'chase';
        state.drive.lookYaw = 0;
        state.drive.lookPitch = -0.05;
        camera.fov = 62;
        camera.updateProjectionMatrix();
        return;
      }
      if (k === 'escape') return exitDrive();
    }
    if (k === 'w' || k === 'arrowup') {
      held.up = true;
      e.preventDefault();
    } else if (k === 's' || k === 'arrowdown') {
      held.down = true;
      e.preventDefault();
    }
    if (e.repeat) return;
    if (k === '1') setMode('follow');
    else if (k === '2') setMode('top');
    else if (k === '3') setMode('window');
    else if (k === '4') setMode('cab');
    else if (k === '5' && DESKTOP) setMode('drive');
    else if (k === 'n') next();
    else if (k === 'c') honk(null, 'long');
    else if (k === 'm') setSound(!audio.enabled);
    else if (k === 't') setPlaying(!env.playing);
    else if (k === 'escape') setMode('follow');
    else if (k === 'h') document.body.classList.toggle('hide-ui');
  });
  window.addEventListener('keyup', (e) => {
    const k = keyName(e);
    const dmap = { w: 'f', arrowup: 'f', s: 'b', arrowdown: 'b', a: 'l', arrowleft: 'l', d: 'r', arrowright: 'r', ' ': 'hb' };
    if (dmap[k]) driveKeys[dmap[k]] = false;
    if (k === 'w' || k === 'arrowup') held.up = false;
    else if (k === 's' || k === 'arrowdown') held.down = false;
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const minimap = new Minimap($('minimap'), world, trains, (x, z) => transition(() => enterFree(x, z)));

  /* ---------- HUD ---------- */
  function updateToolbar() {
    document.querySelectorAll('#toolbar button[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
    $('hud-mode').textContent = MODE_LABEL[state.mode];
    $('hint').innerHTML = state.mode === 'drive' ? HINTS.drive : state.seat ? HINTS.seat : HINTS.orbit;
    document.querySelector('#toolbar [data-action="next"] .lb').textContent = state.seat ? 'Đổi chỗ' : 'Đổi tàu';
    updateHud();
  }

  const focused = () => (state.mode === 'top' || state.mode === 'free' || state.mode === 'drive' ? null : state.train);

  function updateHud() {
    const t = focused();
    const info = $('info');
    if (state.mode === 'drive') {
      $('hud-train').textContent = '🚗 Xe của bạn';
      $('hud-detail').textContent = car.road ? `Đang đi trên ${car.road.name}` : 'Đang đi ngoài đường';
      info.querySelector('.speed').style.display = '';
      $('throttle').style.display = 'none';
      $('hud-speed').textContent = Math.round(Math.abs(car.v) * 3.6);
      const g = car.rpm().gear;
      $('hud-status').textContent = car.message || (car.v < -0.3 ? '⚙️ Số lùi' : Math.abs(car.v) < 0.3 ? '⚙️ Số 0 · bấm W để chạy' : `⚙️ Số ${g}`);
      return;
    }
    if (!t) {
      $('hud-train').textContent = state.mode === 'top' ? 'Toàn cảnh thế giới' : 'Đang khám phá';
      $('hud-detail').textContent = `${trains.length} đoàn tàu · ${new Set(world.lines.map((l) => l.name.split(' ·')[0])).size} tuyến · ${world.stations.filter((s) => !s.shared && !s.twin).length} nhà ga · ${roads.vehicles.length} xe trên đường`;
      info.querySelector('.speed').style.display = 'none';
      $('throttle').style.display = 'none';
      $('hud-status').textContent = '';
      return;
    }
    info.querySelector('.speed').style.display = '';
    $('throttle').style.display = '';
    $('hud-train').textContent = t.name;
    $('hud-detail').textContent = state.seat ? `${t.kind} · ${state.seat.label}` : `${t.line.name} · ${t.kind}`;
    $('hud-speed').textContent = Math.round(t.speed * 3.6);
    const b = Math.round(t.boost * 100);
    $('spd-label').textContent = Math.abs(b) < 2 ? `Tốc độ chuẩn ${Math.round(t.vmax * 3.6)} km/h` : `${b > 0 ? 'Tăng' : 'Giảm'} tốc ${Math.abs(b)}% · thả ra để về chuẩn`;
    $('spd-label').classList.toggle('boost', Math.abs(b) >= 2);
    $('hud-status').textContent = statusText(t);
  }

  function statusText(t) {
    if (t.inTunnel(0) || t.inTunnel(t.len)) return '🕳️ Đang chạy trong đường hầm';
    const onPass = t.line.pass;
    if (t.onBridge(world.bridges)) return onPass ? '🌉 Đang qua cầu đá trên đèo' : '🌉 Đang qua cầu sông';
    const st = t.status();
    const pct = (g) => (Math.abs(g) * 100).toFixed(1).replace('.', ',');
    if (st.kind !== 'dwell' && st.kind !== 'hold' && t.grade > 0.008) return `⛰️ Đang leo dốc ${pct(t.grade)}% · ${Math.round(t.v * 3.6)} km/h`;
    if (st.kind !== 'dwell' && st.kind !== 'hold' && t.grade < -0.008) return `⛰️ Đang xuống dốc ${pct(t.grade)}%, hãm giữ tốc độ`;
    switch (st.kind) {
      case 'dwell':
        return `🚉 Đang đỗ tại ${st.name} · chạy sau ${st.t}s`;
      case 'hold':
        if (st.reason === 'yield') return `⏸ Đang đứng ở đường tránh, nhường tàu ${st.other || 'nhanh'} vượt`;
        if (st.reason === 'signal') return `🚦 ${st.name ? 'Đỗ tại ' + st.name + ', c' : 'C'}hờ tín hiệu xuất phát`;
        if (st.reason === 'region') return '⏸ Chờ tuyến núi bớt tàu';
        return `🚉 Sắp xuất phát${st.name ? ' từ ' + st.name : ''}`;
      case 'toyield':
        return `🔀 Vào đường tránh nhường tàu ${st.other || 'nhanh'}`;
      case 'near':
        return `⏬ Sắp đến ${st.name} · ${Math.round(st.d)} m`;
      case 'next':
        return `➡️ Ga kế tiếp: ${st.name}`;
      case 'wait':
        return st.reason === 'region' ? '⏸ Chờ tuyến núi bớt tàu' : '🚦 Dừng chờ tín hiệu, đoạn phía trước có tàu';
      case 'branch':
        return `🔀 Đang chạy trên ${st.name}`;
      default:
        return t.stopsAt({ kind: 'pass' }) ? '➡️ Đang chạy' : '➡️ Chạy suốt, không đỗ ga';
    }
  }

  function updateClock() {
    $('time-label').textContent = `${env.night > 0.5 ? '🌙' : '☀️'} ${env.clock}`;
    if (document.activeElement !== slider) slider.value = env.hour.toFixed(2);
  }

  /* ---------- Loop ---------- */
  const timer = new THREE.Timer();
  timer.connect(document);
  let hudTimer = 0;
  const prevV = new Map();
  const tA = { x: 0, z: 0 };
  const tB = { x: 0, z: 0 };

  function frame(now) {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.05);

    const ft = focused();
    for (const t of trains) t.input = t === ft ? throttleInput() : 0;
    rail.update(dt, env.night);
    roads.update(dt, trains);

    // after a train reverses at a terminus, the driver walks to the other cab
    if (state.mode === 'cab' && state.seat.car !== state.seat.train.cars[0] && !state.busy) {
      const t = state.seat.train;
      transition(() => enterCab(t));
    }

    if (state.mode === 'drive') {
      const input = { throttle: (driveKeys.f ? 1 : 0) - (driveKeys.b ? 1 : 0), steer: (driveKeys.l ? 1 : 0) - (driveKeys.r ? 1 : 0), handbrake: driveKeys.hb };
      if (car.update(dt, input, trains)) updateHud();
      updateDriveCamera(dt);
    } else if (state.seat) updateSeatCamera();
    else {
      if (state.mode === 'follow') {
        followPoint(state.train, tmpV);
        const delta = tmpV.clone().sub(state.followPrev);
        controls.target.add(delta);
        camera.position.add(delta);
        state.followPrev.copy(tmpV);
      }
      controls.update();
      const gy = world.ground(camera.position.x, camera.position.z) + 3;
      if (camera.position.y < gy) camera.position.y = gy;
    }

    const driving = state.mode === 'drive';
    const focus = state.seat ? camera.position : driving ? car.group.position : controls.target;
    const dist = state.seat ? 0 : camera.position.distanceTo(focus);
    env.update(dt, camera.position, focus, THREE.MathUtils.clamp(dist * 0.9, 140, 1300));
    world.clouds.rotation.y += dt * 0.0025;
    ufo.update(dt, camera, world.ground);
    rail.smoke.uniforms.scale.value = window.innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));

    // From inside a car the window panes are see-through; from outside they glow at night.
    const inside = !!state.seat;
    carMats.window.visible = !inside;
    carMats.glass.visible = !inside;
    headlightMat.opacity = 0.12 + 0.88 * env.night;
    const lt = state.seat ? state.seat.train : state.train;
    const tunnelNear = lt.inTunnel(-80) || lt.inTunnel(0) || lt.inTunnel(lt.len);
    headlight.intensity = Math.max(env.night, tunnelNear ? 0.8 : 0) * 1100;
    const loco = lt.loco;
    loco.updateMatrixWorld();
    headlight.position.copy(tmpV.set(0, 2.4, lt.cars[0].L / 2 + 0.6).applyMatrix4(loco.matrixWorld));
    headlight.target.position.copy(tmpV.set(0, 0, 70).applyMatrix4(loco.matrixWorld));
    if (driving) {
      // at night the spotlight becomes the car's headlights
      headlight.intensity = env.night * 500;
      headlight.position.copy(tmpV.set(0, 0.8, car.halfL + 0.2).applyMatrix4(car.group.matrixWorld));
      headlight.target.position.copy(tmpV.set(0, 0, 40).applyMatrix4(car.group.matrixWorld));
    }

    /* ---------- Sound ---------- */
    const accelOf = (t) => {
      const a = dt > 0 ? (t.v - (prevV.get(t) ?? t.v)) / dt : 0;
      return a;
    };
    if (audio.ready) {
      let listen = lt;
      let vol = 1;
      let muffle = 0;
      let tunnel = false;
      let engine = 0;
      let carGain;
      if (state.seat) {
        const seatCar = state.seat.car;
        muffle = state.mode === 'cab' ? 1900 : 950;
        tunnel = lt.inTunnel(seatCar.center);
        const headDist = Math.abs(seatCar.center - lt.cars[0].center);
        const tailDist = Math.abs(seatCar.center - lt.cars[lt.cars.length - 1].center);
        const powered = lt.horn === 'hs' || lt.horn === 'dmu' ? Math.min(headDist, tailDist) : headDist;
        engine = state.mode === 'cab' ? 1 : 1 / (1 + (powered / 25) ** 2);
        carGain = (i) => 1 / (1 + ((lt.cars[i].center - seatCar.center) / 11) ** 2);
      } else {
        let best = Infinity;
        let bestCar = null;
        for (const t of trains) {
          const n = nearestCar(t);
          if (n.d < best) {
            best = n.d;
            listen = t;
            bestCar = n.car;
          }
        }
        vol = proximity(best);
        if (listen.inTunnel(bestCar.center)) muffle = 600;
        engine = proximity(listen.cars[0].obj.position.distanceTo(camera.position)) / Math.max(0.05, vol);
        engine = Math.min(1, engine);
        carGain = (i) => proximity(listen.cars[i].obj.position.distanceTo(camera.position)) * 1.2;
      }
      // curvature of the track under the train (1 / radius)
      const curve = listen.curvature();
      const ring = roads.nearestRinging(camera.position);
      const bell = ring < 400 ? (1 / (1 + (ring / 45) ** 2)) * (inside ? 0.45 : 1) : 0;
      // street traffic: how close the nearest road is (and how high above it we are)
      const cp = camera.position;
      const rd = Math.hypot(world.roadField.dist(cp.x, cp.z), Math.max(0, cp.y - world.ground(cp.x, cp.z)));
      const traffic = 1 / (1 + (rd / 45) ** 2);
      const valley = listen.line.pass || listen.line.region ? 1 : 0;
      audio.update(dt, { speed: listen.speed, accel: accelOf(listen), load: listen.load, type: listen.horn, curve, vol, muffle, tunnel, engine, bell, inside, traffic, valley });
      audio.trainJoints(listen, carGain);
      const rpm = car.rpm();
      audio.car(driving, rpm.f, car.throttle, state.drive.view === 'cockpit');
    }
    for (const t of trains) prevV.set(t, t.v);

    // Drivers sound the horn by themselves: tunnels, level crossings, departures, overtakes.
    for (const t of trains) {
      for (const ev of t.events) {
        const pattern = HORN_FOR_EVENT[ev];
        if (pattern) honk(t, pattern);
        // doors closing as a passenger train leaves the platform (heard inside, or close by)
        if (ev === 'depart' && t.cfg.stops !== 'none') {
          if (state.seat && state.seat.train === t) audio.shot('doors', 0.8);
          else {
            const d = nearestCar(t).d;
            if (d < 80) audio.shot('doors', 0.6 / (1 + (d / 25) ** 2), 2500);
          }
        }
      }
      t.events.length = 0;
    }

    renderer.render(scene, camera);
    minimap.draw(camera, focused(), driving ? car : null);

    hudTimer += dt;
    if (hudTimer > 0.25) {
      hudTimer = 0;
      updateHud();
      updateClock();
    }
    requestAnimationFrame(frame);
  }

  enterFollow(trains[0]);
  updateClock();
  if (params.has('debug')) window.__wot = { world, rail, trains, roads, ufo, camera, controls, env, state, audio, car, driveKeys, enterDrive, exitDrive, enterFree, enterFollow, enterCab, enterWindow, enterTop, updateToolbar, held };
  updateToolbar();
  requestAnimationFrame(frame);
  $('loading').classList.add('done');
}

// Let the loading screen paint before the (synchronous) world build.
requestAnimationFrame(() => setTimeout(start, 30));
