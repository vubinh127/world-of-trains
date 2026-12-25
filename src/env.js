import * as THREE from 'three';
import { applyNight } from './night.js';

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

const C = (hex) => new THREE.Color(hex);
const PALETTE = {
  dayTop: C(0x2f6fd0),
  nightTop: C(0x050a1c),
  dayHorizon: C(0xcfe2f2),
  nightHorizon: C(0x111a31),
  twilight: C(0xf2a066),
  sunLow: C(0xff9a55),
  sunHigh: C(0xfff1d8),
  moon: C(0x9db4e8),
  hemiSkyDay: C(0xdcebff),
  hemiSkyNight: C(0x34446e),
  hemiGroundDay: C(0x5a6b3a),
  hemiGroundNight: C(0x14180f),
};

/** Sky dome, sun/moon lighting, stars and the day/night cycle. */
export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.hour = 15.5;
    this.playing = true;
    this.dayLength = 480; // real seconds per in-game day
    this.night = 0;
    this.elevation = 1;

    scene.fog = new THREE.Fog(0xcfe2f2, 900, 4200);

    this.skyUniforms = {
      top: { value: PALETTE.dayTop.clone() },
      horizon: { value: PALETTE.dayHorizon.clone() },
      bottom: { value: PALETTE.dayHorizon.clone() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color(1, 0.9, 0.7) },
      sunGlow: { value: 1 },
    };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(6000, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: this.skyUniforms,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position = p.xyww;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom;
          uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunGlow;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float h = d.y;
            vec3 c = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.6, h), 0.8)) : mix(horizon, bottom, smoothstep(0.0, -0.2, h));
            float s = max(dot(d, sunDir), 0.0);
            c += sunColor * (pow(s, 900.0) * 10.0 + pow(s, 10.0) * 0.28) * sunGlow;
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      })
    );
    this.sky.renderOrder = -2;
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // Stars
    const N = 1800;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.05;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(a) * r * 5000, y * 5000, Math.sin(a) * r * 5000], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(
      sg,
      new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })
    );
    this.stars.renderOrder = -1;
    this.stars.frustumCulled = false;
    this.sky.add(this.stars);

    // Moon
    this.moon = new THREE.Mesh(
      new THREE.CircleGeometry(110, 40),
      new THREE.MeshBasicMaterial({ color: 0xf6f2e4, transparent: true, opacity: 0, fog: false, depthWrite: false })
    );
    this.moon.renderOrder = -1;
    this.moon.frustumCulled = false;
    scene.add(this.moon);

    // Lights
    this.hemi = new THREE.HemisphereLight(0xdcebff, 0x5a6b3a, 1.15);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d8, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.25;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 3000;
    scene.add(this.sun, this.sun.target);

    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.lightDir = new THREE.Vector3();
    this._c = new THREE.Color();
  }

  setHour(h) {
    this.hour = ((h % 24) + 24) % 24;
  }

  update(dt, cameraPos, focus, shadowSize) {
    if (this.playing) this.setHour(this.hour + (dt * 24) / this.dayLength);

    const theta = ((this.hour - 6) / 12) * Math.PI;
    const elev = Math.sin(theta);
    this.elevation = elev;
    this.sunDir.set(Math.cos(theta), Math.sin(theta) * 0.92, 0.38).normalize();
    this.moonDir.set(-Math.cos(theta), -Math.sin(theta) * 0.92, 0.3).normalize();

    const day = smooth(-0.16, 0.22, elev);
    const twi = smooth(0.3, 0.0, Math.abs(elev + 0.03));
    const night = 1 - smooth(-0.14, 0.06, elev);
    this.night = night;

    const u = this.skyUniforms;
    u.top.value.copy(PALETTE.nightTop).lerp(PALETTE.dayTop, day);
    u.horizon.value.copy(PALETTE.nightHorizon).lerp(PALETTE.dayHorizon, day).lerp(PALETTE.twilight, twi * 0.75);
    u.bottom.value.copy(u.horizon.value).multiplyScalar(0.85);
    u.sunDir.value.copy(this.sunDir);
    u.sunColor.value.copy(PALETTE.sunLow).lerp(PALETTE.sunHigh, smooth(0, 0.5, elev));
    u.sunGlow.value = smooth(-0.12, 0.04, elev);
    this.scene.fog.color.copy(u.horizon.value);
    this.scene.fog.near = 900 - 350 * night;
    this.scene.fog.far = 4200 - 900 * night;

    // Sun by day, moon by night (both fade to zero at the horizon, so the swap is invisible).
    const SWAP = -0.04;
    if (elev > SWAP) {
      this.lightDir.copy(this.sunDir);
      if (this.lightDir.y < 0.03) this.lightDir.y = 0.03; // never light from below the ground
      this.sun.color.copy(PALETTE.sunLow).lerp(PALETTE.sunHigh, smooth(0, 0.45, elev));
      this.sun.intensity = 2.7 * smooth(SWAP, 0.2, elev);
    } else {
      this.lightDir.copy(this.moonDir);
      this.sun.color.copy(PALETTE.moon);
      this.sun.intensity = 0.55 * smooth(SWAP, -0.24, elev);
    }
    this.hemi.intensity = 0.26 + 0.89 * day + 0.55 * twi;
    this.hemi.color.copy(PALETTE.hemiSkyNight).lerp(PALETTE.hemiSkyDay, day).lerp(PALETTE.twilight, twi * 0.35);
    this.hemi.groundColor.copy(PALETTE.hemiGroundNight).lerp(PALETTE.hemiGroundDay, day);
    this.renderer.toneMappingExposure = 1.05 + 0.25 * night;

    this.stars.material.opacity = smooth(-0.02, -0.25, elev);
    this.moon.material.opacity = smooth(0.08, -0.12, elev);
    this.sky.position.copy(cameraPos);
    this.moon.position.copy(cameraPos).addScaledVector(this.moonDir, 5200);
    this.moon.lookAt(cameraPos);

    // Shadow frustum follows the focus point.
    const sc = this.sun.shadow.camera;
    if (sc.right !== shadowSize) {
      sc.left = -shadowSize;
      sc.right = shadowSize;
      sc.top = shadowSize;
      sc.bottom = -shadowSize;
      sc.updateProjectionMatrix();
    }
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.lightDir, 1200);

    applyNight(night);
  }

  get clock() {
    const h = Math.floor(this.hour);
    const m = Math.floor((this.hour - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
}
