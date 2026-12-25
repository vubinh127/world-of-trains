import * as THREE from 'three';

/**
 * Now and then a flying saucer appears in the sky in front of the camera, hovers for about two
 * seconds with its lights spinning, then shoots off into the sky and is gone.
 */
export class UFO {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    const hull = new THREE.MeshStandardMaterial({ color: 0xb9c2cc, metalness: 0.85, roughness: 0.25, emissive: 0x111820 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a4048, metalness: 0.7, roughness: 0.4 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x7fe7ff, emissive: 0x2bbfe0, emissiveIntensity: 0.9, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.75 });
    // saucer: a lathed profile (thin rim, domed top, shallow belly)
    const prof = [
      [0, -1.6], [3.5, -1.5], [7, -0.9], [10.5, -0.25], [12, 0], [10.5, 0.45], [7, 1.1], [4, 1.6], [0, 1.75],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    this.group.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 48), hull));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.6, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass);
    dome.position.y = 1.6;
    this.group.add(dome);
    const belly = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 2.4, 0.6, 32), dark);
    belly.position.y = -1.75;
    this.group.add(belly);
    // ring of coloured lights around the rim
    this.lights = new THREE.Group();
    this.lightMats = [];
    const cols = [0xff4040, 0xffd23f, 0x3fff8a, 0x40c8ff];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.MeshBasicMaterial({ color: cols[i % cols.length] });
      this.lightMats.push(m);
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), m);
      const a = (i / 16) * Math.PI * 2;
      b.position.set(Math.cos(a) * 10.9, 0.15, Math.sin(a) * 10.9);
      this.lights.add(b);
    }
    this.group.add(this.lights);
    // underside glow and a faint tractor beam
    this.glow = new THREE.Mesh(new THREE.CircleGeometry(2.6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9ff7ff }));
    this.glow.position.y = -2.08;
    this.group.add(this.glow);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0x9ff7ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 14, 60, 32, 1, true), this.beamMat);
    beam.position.y = -32;
    this.group.add(beam);
    scene.add(this.group);

    this.state = 'idle';
    this.t = 0;
    this.next = 15 + Math.random() * 20; // the first visit comes soon, then now and then
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.onAppear = null;
    this.onLeave = null;
  }

  /** dt: seconds, camera: the active camera, ground(x, z): terrain height. */
  update(dt, camera, ground) {
    this.t += dt;
    if (this.state === 'idle') {
      this.next -= dt;
      if (this.next <= 0) this.appear(camera, ground);
      return;
    }
    const g = this.group;
    this.lights.rotation.y += dt * 5;
    const blink = Math.floor(this.t * 8) % 2;
    this.lightMats.forEach((m, i) => (m.visible = (i + blink) % 2 === 0 || this.state === 'leave'));
    if (this.state === 'arrive') {
      // materialise: grow in with a little overshoot
      const k = Math.min(1, this.t / 0.35);
      g.scale.setScalar(this.size * (k < 1 ? k * (1.25 - 0.25 * k) : 1));
      if (this.t >= 0.35) {
        this.state = 'hover';
        this.t = 0;
      }
    } else if (this.state === 'hover') {
      g.position.copy(this.pos);
      g.position.y += Math.sin(this.t * 3.2) * 1.6;
      g.rotation.z = Math.sin(this.t * 2.1) * 0.06;
      g.rotation.x = Math.cos(this.t * 1.7) * 0.05;
      this.beamMat.opacity = 0.12 + 0.06 * Math.sin(this.t * 14);
      if (this.t >= 2) {
        this.state = 'leave';
        this.t = 0;
        // off towards the sky, tilted into the direction of flight
        const a = Math.random() * Math.PI * 2;
        this.vel.set(Math.cos(a) * 0.8, 1, Math.sin(a) * 0.8).normalize();
        if (this.onLeave) this.onLeave(this.pos);
      }
    } else if (this.state === 'leave') {
      this.beamMat.opacity = Math.max(0, this.beamMat.opacity - dt * 0.6);
      const speed = 40 + 900 * this.t * this.t;
      g.position.addScaledVector(this.vel, speed * dt);
      g.rotation.z = -this.vel.x * 0.5;
      g.rotation.x = this.vel.z * 0.5;
      g.scale.setScalar(this.size * Math.max(0.05, 1 - this.t * 0.6));
      if (this.t > 1.4) {
        g.visible = false;
        this.state = 'idle';
        this.next = 45 + Math.random() * 105;
      }
    }
  }

  appear(camera, ground) {
    // along the line of sight, a little above the middle of the screen and to one side
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const flat = new THREE.Vector3(dir.x, 0, dir.z);
    if (flat.lengthSq() < 1e-4) flat.set(0, 0, -1);
    flat.normalize();
    const tilt = (camera.fov * Math.PI) / 180;
    dir.y += tilt * (0.12 + Math.random() * 0.12);
    dir.addScaledVector(new THREE.Vector3(-flat.z, 0, flat.x), (Math.random() - 0.5) * tilt * camera.aspect * 0.6);
    dir.normalize();
    const dist = 200 + Math.random() * 260;
    this.pos.copy(camera.position).addScaledVector(dir, dist);
    const gy = Math.max(0, ground(this.pos.x, this.pos.z));
    this.pos.y = Math.max(gy + 55, this.pos.y);
    this.size = 0.8 + Math.random() * 0.6;
    const g = this.group;
    g.position.copy(this.pos);
    g.rotation.set(0, 0, 0);
    g.scale.setScalar(0.01);
    g.visible = true;
    this.beamMat.opacity = 0.16;
    this.state = 'arrive';
    this.t = 0;
    if (this.onAppear) this.onAppear(this.pos);
  }
}
