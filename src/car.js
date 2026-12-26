import * as THREE from 'three';
import { makeVehicle } from './roads.js';

/**
 * The car the visitor drives in free-roam mode (desktop only).
 *
 * Simple arcade physics: a bicycle model (speed, heading, steering angle) that follows the ground,
 * with the road surface taking over wherever the car is on a road (bridge ramps, level crossing
 * humps). It can leave the roads; buildings, viaduct piers, trees, water, very steep slopes and
 * lowered level crossing barriers stop it. Road traffic brakes for it; a train that hits it sends
 * it back to the last road it was on.
 */
const WHEELBASE = 2.55;
const VMAX = 25; // m/s (90 km/h)
const VREV = 6;
const HALF_W = 0.85;

export class PlayerCar {
  constructor(scene, world, roads) {
    this.world = world;
    this.roads = roads;
    const v = makeVehicle('hatch', 0xd23c2c);
    this.group = v.group;
    this.L = v.L;
    this.halfL = v.L / 2;
    this.group.visible = false;
    scene.add(this.group);
    this.ground = world.roads.filter((r) => !r.base);
    this.active = false;
    this.x = 0;
    this.z = 0;
    this.y = 0;
    this.yaw = 0;
    this.v = 0;
    this.steer = 0;
    this.pitch = 0;
    this.roll = 0;
    this.throttle = 0;
    this.message = '';
    this.messageT = 0;
    this.safe = null;
    this.road = null;
    // spatial hash of round obstacles (piers, trees)
    this.cell = 10;
    this.grid = new Map();
    for (const o of world.obstacles) {
      const k = this.key(Math.floor(o.x / this.cell), Math.floor(o.z / this.cell));
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(o);
    }
    this._hn = { d: 0, path: -1, s: 0 };
    this._m = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._qi = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  key(i, j) {
    return i * 100003 + j;
  }

  /** Put the car on the near-side lane of the road closest to (x, z), facing along it. */
  spawn(x, z) {
    const hn = this.world.groundRoadField.nearest(x, z, this._hn);
    const road = hn.path >= 0 ? this.ground[hn.path] : this.ground[0];
    const P = road.path;
    const s = hn.path >= 0 ? Math.min(P.length - 6, Math.max(6, hn.s)) : 10;
    this.placeOn(road, s, 1);
    this.active = true;
    this.group.visible = true;
    this.say('');
  }

  placeOn(road, s, dir) {
    const P = road.path;
    const p = P.sample(s, { x: 0, z: 0 });
    const t = P.tangent(s, { x: 0, z: 0 });
    const o = -dir * 1.8; // keep to the right
    this.x = p.x + t.z * o;
    this.z = p.z - t.x * o;
    this.yaw = Math.atan2(t.x * dir, t.z * dir);
    this.v = 0;
    this.steer = 0;
    this.y = this.heightAt(this.x, this.z);
    this.safe = { road, s, dir };
  }

  exit() {
    this.active = false;
    this.group.visible = false;
    this.v = 0;
    this.roads.player = null;
  }

  say(text, t = 3) {
    this.message = text;
    this.messageT = text ? t : 0;
  }

  /** The road under (x, z), if any: { road, s } */
  roadAt(x, z) {
    const hn = this.world.groundRoadField.nearest(x, z, this._hn);
    if (hn.path < 0) return null;
    const road = this.ground[hn.path];
    if (hn.d > road.half + 1.2) return null;
    return { road, s: hn.s };
  }

  heightAt(x, z) {
    const on = this.roadAt(x, z);
    if (on) return on.road.y(on.s);
    return Math.max(this.world.ground(x, z), -0.5);
  }

  /** Anything solid at (x, z)? Returns a short reason or null. */
  blocked(x, z) {
    const W = this.world;
    if (W.occ.has(x, z)) return 'building';
    if (W.isWater(x, z)) return 'water';
    const i = Math.floor(x / this.cell);
    const j = Math.floor(z / this.cell);
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        const arr = this.grid.get(this.key(i + a, j + b));
        if (!arr) continue;
        for (const o of arr) if (Math.hypot(o.x - x, o.z - z) < o.r + 0.15) return 'obstacle';
      }
    }
    return null;
  }

  /** Probe points around the car body at a pose. */
  probes(x, z, yaw, forward) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const zf = forward ? this.halfL : -this.halfL;
    const out = [];
    for (const a of [-HALF_W, 0, HALF_W]) out.push([x + fx * zf + rx * a, z + fz * zf + rz * a]);
    // the sides, for scraping along a wall
    for (const a of [-HALF_W, HALF_W]) out.push([x + rx * a, z + rz * a]);
    return out;
  }

  /**
   * input: { throttle: -1..1 (S = brake / reverse), steer: -1..1 (A = left), handbrake }
   * Returns true if a train hit the car this frame.
   */
  update(dt, input, trains) {
    if (!this.active || dt <= 0) return false;
    if (this.messageT > 0) this.messageT -= dt;
    else this.message = '';
    const { throttle, steer, handbrake } = input;
    // engine and brakes
    let a = 0;
    if (throttle > 0) a = this.v < -0.3 ? 9 : 4.2 * (1 - Math.max(0, this.v) / VMAX);
    else if (throttle < 0) a = this.v > 0.3 ? -9 : -3 * (1 - Math.max(0, -this.v) / VREV);
    a -= Math.sign(this.v) * (0.35 + 0.0016 * this.v * this.v); // rolling resistance and drag
    if (handbrake) a = -Math.sign(this.v) * 11;
    const v0 = this.v;
    this.v += a * dt;
    if (throttle === 0 || handbrake) if (Math.sign(this.v) !== Math.sign(v0)) this.v = 0;
    this.v = Math.max(-VREV, Math.min(VMAX, this.v));
    this.throttle += ((throttle > 0 ? 1 : 0) - this.throttle) * Math.min(1, dt * 6);
    // steering: less lock at speed, returns to centre when released
    const lock = 0.62 / (1 + Math.abs(this.v) / 11);
    this.steer += (steer * lock - this.steer) * Math.min(1, dt * 7);
    const yawRate = (this.v / WHEELBASE) * Math.tan(this.steer);
    const yaw = this.yaw + yawRate * dt;
    const nx = this.x + Math.sin(yaw) * this.v * dt;
    const nz = this.z + Math.cos(yaw) * this.v * dt;

    // collisions with the world
    let hit = null;
    if (Math.abs(this.v) > 0.01) {
      for (const [px, pz] of this.probes(nx, nz, yaw, this.v > 0)) {
        hit = this.blocked(px, pz);
        if (hit) break;
      }
      // too steep to drive up (natural ground only: ramps are roads)
      if (!hit) {
        const h1 = this.heightAt(nx, nz);
        const d = Math.abs(this.v * dt) || 1;
        if ((h1 - this.y) / d > 0.75 && !this.roadAt(nx, nz)) hit = 'slope';
      }
      if (!hit) hit = this.barrier(nx, nz);
      if (!hit) hit = this.traffic(nx, nz);
    }
    if (hit) {
      if (Math.abs(this.v) > 6) this.say(hit === 'barrier' ? '🚧 Gác chắn đang hạ, chờ tàu qua' : hit === 'water' ? '🌊 Không thể lái xuống nước' : hit === 'slope' ? '⛰️ Dốc quá, xe không leo được' : '💥 Va chạm!', 2);
      else if (hit === 'barrier') this.say('🚧 Gác chắn đang hạ, chờ tàu qua', 2);
      this.v = -this.v * 0.15;
      this.yaw = yaw * 0.3 + this.yaw * 0.7;
    } else {
      this.x = nx;
      this.z = nz;
      this.yaw = yaw;
    }

    // follow the ground: height, pitch and roll from four points around the car
    const h = this.heightAt(this.x, this.z);
    this.y += (h - this.y) * Math.min(1, dt * 14);
    if (this.y < h - 0.5) this.y = h - 0.5;
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const hf = this.heightAt(this.x + fx * 1.3, this.z + fz * 1.3);
    const hb = this.heightAt(this.x - fx * 1.3, this.z - fz * 1.3);
    const hl = this.heightAt(this.x + rx * 0.8, this.z + rz * 0.8);
    const hr = this.heightAt(this.x - rx * 0.8, this.z - rz * 0.8);
    this.pitch += (-Math.atan2(hf - hb, 2.6) - this.pitch) * Math.min(1, dt * 10);
    this.roll += (Math.atan2(hl - hr, 1.6) - this.roll) * Math.min(1, dt * 10);
    const on = this.roadAt(this.x, this.z);
    this.road = on ? on.road : null;
    if (on && Math.abs(this.v) > 0.5) {
      const t = on.road.path.tangent(on.s, { x: 0, z: 0 });
      this.safe = { road: on.road, s: on.s, dir: t.x * fx + t.z * fz >= 0 ? 1 : -1 };
    }
    this.place();
    // road traffic sees the car and keeps its distance
    this.roads.player = { x: this.x, z: this.z };

    // trains
    const hitBy = this.trainHit(trains);
    if (hitBy) {
      this.say(`💥 Tàu ${hitBy.name} đâm vào xe! Xe được đưa về đường gần nhất`, 4);
      const S = this.safe;
      if (S) this.placeOn(S.road, Math.min(S.road.path.length - 6, Math.max(6, S.s)), S.dir);
      this.place();
      return true;
    }
    return false;
  }

  place() {
    this._e.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.group.position.set(this.x, this.y, this.z);
    this.group.quaternion.setFromEuler(this._e);
  }

  /** A lowered level crossing barrier in the way. */
  barrier(x, z) {
    const W = this.world;
    for (const c of W.crossings) {
      if (!c.barrier || c.barrier < 0.35) continue;
      if (Math.hypot(c.x - x, c.z - z) > 18) continue;
      const before = W.field.dist(this.x, this.z);
      const after = W.field.dist(x, z);
      // moving towards the track inside the gates' reach
      if (after < before && after < 5.5) return 'barrier';
    }
    return null;
  }

  /** Bumping into another vehicle. */
  traffic(x, z) {
    const m = this._m;
    for (const v of this.roads.vehicles) {
      v.meshes[0].getMatrixAt(v.inst, m);
      const e = m.elements;
      const dx = e[12] - x;
      const dz = e[14] - z;
      const r = 1.3 + v.L * 0.42;
      if (dx * dx + dz * dz > r * r + 9) continue;
      // in the other vehicle's frame: its forward axis is column 2
      const fl = Math.hypot(e[8], e[10]) || 1;
      const ox = e[8] / fl;
      const oz = e[10] / fl;
      const along = Math.abs(-dx * ox - dz * oz);
      const side = Math.abs(-dx * oz + dz * ox);
      if (along < v.L / 2 + 1.6 && side < 1.0 + 1.1) return 'vehicle';
    }
    return null;
  }

  trainHit(trains) {
    const p = this._p;
    for (const t of trains) {
      for (const c of t.cars) {
        const o = c.obj.position;
        if (Math.abs(o.y - this.y) > 4) continue;
        if (Math.abs(o.x - this.x) > 20 || Math.abs(o.z - this.z) > 20) continue;
        // car centre in the rail vehicle's frame
        this._qi.copy(c.obj.quaternion).invert();
        p.set(this.x - o.x, 0, this.z - o.z).applyQuaternion(this._qi);
        if (Math.abs(p.x) < 1.55 + 0.9 && Math.abs(p.z) < c.def.L / 2 + this.halfL * 0.8) {
          if (Math.abs(t.v) > 0.8) return t;
          // a standing train is just a wall
          this.v = -this.v * 0.2;
        }
      }
    }
    return null;
  }

  /** Engine speed for the sound: a 5-speed gearbox, 0..1 within each gear. */
  rpm() {
    const v = Math.abs(this.v);
    const gears = [0, 5, 10, 15.5, 21, 27];
    let g = 0;
    while (g < gears.length - 2 && v > gears[g + 1]) g++;
    const f = Math.min(1, (v - gears[g]) / (gears[g + 1] - gears[g]));
    return { gear: g + 1, f };
  }
}
