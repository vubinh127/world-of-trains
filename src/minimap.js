import { HALF, MAP_SIZE } from './world.js';

export class Minimap {
  constructor(canvas, world, trains, onPick) {
    this.canvas = canvas;
    this.world = world;
    this.trains = trains;
    this.ctx = canvas.getContext('2d');
    this.base = document.createElement('canvas');
    this.resize();
    canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const r = canvas.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * MAP_SIZE - HALF;
      const z = ((e.clientY - r.top) / r.height) * MAP_SIZE - HALF;
      onPick(x, z);
    });
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    const size = Math.max(60, Math.round(r.width * dpr));
    if (size === this.size) return;
    this.size = size;
    this.canvas.width = this.canvas.height = size;
    this.renderBase();
  }

  toPx(v) {
    return ((v + HALF) / MAP_SIZE) * this.size;
  }

  renderBase() {
    const S = this.size;
    const b = this.base;
    b.width = b.height = S;
    const ctx = b.getContext('2d');
    const N = 96;
    const cell = S / N;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = ((i + 0.5) / N) * MAP_SIZE - HALF;
        const z = ((j + 0.5) / N) * MAP_SIZE - HALF;
        const h = this.world.ground(x, z);
        let c;
        if (this.world.isWater(x, z)) c = '#4a8fc6';
        else {
          // grass -> rock -> snow, blended by height
          const rock = Math.min(1, Math.max(0, (h - 50) / 70));
          const snowT = Math.min(1, Math.max(0, (h - 170) / 50));
          const hue = 95 * (1 - rock) + 35 * rock;
          const sat = 40 * (1 - rock) + 8 * rock;
          const light = (34 + Math.min(10, h * 0.2)) * (1 - snowT) + 93 * snowT;
          c = `hsl(${hue}, ${sat * (1 - snowT)}%, ${light}%)`;
        }
        ctx.fillStyle = c;
        ctx.fillRect(i * cell, j * cell, cell + 1, cell + 1);
      }
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const W = this.world;
    const stroke = (path, s0, s1, closed) => {
      ctx.beginPath();
      for (let s = s0; s <= s1 + 0.01; s += 6) {
        const q = path.sample(Math.min(s, s1), { x: 0, z: 0 });
        s === s0 ? ctx.moveTo(this.toPx(q.x), this.toPx(q.z)) : ctx.lineTo(this.toPx(q.x), this.toPx(q.z));
      }
      if (closed) ctx.closePath();
    };
    // roads
    for (const r of W.roads) {
      stroke(r.path, 0, r.path.length, r.closed);
      ctx.strokeStyle = 'rgba(70,70,74,0.9)';
      ctx.lineWidth = Math.max(1.5, S / 110);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(250,250,250,0.55)';
      ctx.lineWidth = Math.max(0.5, S / 400);
      ctx.stroke();
    }
    // railway lines
    for (const line of W.lines) {
      stroke(line.path, 0, line.path.length, line.closed);
      ctx.strokeStyle = 'rgba(30,30,30,0.85)';
      ctx.lineWidth = Math.max(2, S / 70);
      ctx.stroke();
      ctx.strokeStyle = line.color;
      ctx.lineWidth = Math.max(1, S / 170);
      ctx.stroke();
      for (const t of line.tunnels) {
        stroke(line.path, t.sa, t.sb, false);
        ctx.strokeStyle = 'rgba(60,50,40,0.95)';
        ctx.lineWidth = Math.max(2, S / 70);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(240,235,225,0.9)';
        ctx.lineWidth = Math.max(1, S / 200);
        ctx.setLineDash([S / 80, S / 80]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const br of W.bridges) {
      stroke(br.line.path, br.s0, br.s1, false);
      ctx.strokeStyle = '#a3402f';
      ctx.lineWidth = Math.max(2, S / 55);
      ctx.stroke();
    }
    for (const c of W.crossings) {
      ctx.fillStyle = '#f2c230';
      ctx.strokeStyle = '#222';
      ctx.lineWidth = 1;
      const r = Math.max(2, S / 130);
      ctx.beginPath();
      ctx.rect(this.toPx(c.x) - r, this.toPx(c.z) - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const st of W.stations) {
      if (st.shared || st.twin) continue;
      const big = st.kind === 'big';
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1f4f8f';
      ctx.lineWidth = Math.max(1, S / (big ? 110 : 160));
      ctx.beginPath();
      ctx.arc(this.toPx(st.x), this.toPx(st.z), S / (big ? 55 : 80), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  draw(camera, focusTrain, car = null) {
    const ctx = this.ctx;
    const S = this.size;
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    const rad = S * 0.07;
    ctx.roundRect(0, 0, S, S, rad);
    ctx.clip();
    ctx.drawImage(this.base, 0, 0);
    const q = { x: 0, z: 0 };
    for (const t of this.trains) {
      const head = t.cars[0].obj.position;
      ctx.strokeStyle = t.color;
      ctx.lineWidth = S / (t === focusTrain ? 38 : 55);
      ctx.lineCap = 'round';
      ctx.beginPath();
      const n = Math.max(2, Math.ceil(t.len / 6));
      for (let i = 0; i <= n; i++) {
        t.samplePoint((t.len * i) / n, q);
        i === 0 ? ctx.moveTo(this.toPx(q.x), this.toPx(q.z)) : ctx.lineTo(this.toPx(q.x), this.toPx(q.z));
      }
      ctx.stroke();
      if (t === focusTrain) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(this.toPx(head.x), this.toPx(head.z), S / 60, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // camera marker
    const cx = this.toPx(camera.position.x);
    const cz = this.toPx(camera.position.z);
    const dir = { x: 0, z: -1 };
    const e = camera.matrixWorld.elements;
    dir.x = -e[8];
    dir.z = -e[10];
    const a = Math.atan2(dir.z, dir.x);
    const r = S / 22;
    ctx.fillStyle = 'rgba(255,201,74,0.35)';
    ctx.beginPath();
    ctx.moveTo(cx, cz);
    ctx.arc(cx, cz, r * 1.8, a - 0.5, a + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffc94a';
    ctx.strokeStyle = '#1d1a10';
    ctx.lineWidth = Math.max(1, S / 180);
    ctx.beginPath();
    ctx.arc(cx, cz, S / 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (car) {
      // the visitor's car: a red arrow pointing where it is heading
      const x = this.toPx(car.x);
      const z = this.toPx(car.z);
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      const k = S / 26;
      ctx.fillStyle = '#ff4d3d';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = Math.max(1, S / 150);
      ctx.beginPath();
      ctx.moveTo(x + fx * k, z + fz * k);
      ctx.lineTo(x - fx * k * 0.7 + fz * k * 0.6, z - fz * k * 0.7 - fx * k * 0.6);
      ctx.lineTo(x - fx * k * 0.7 - fz * k * 0.6, z - fz * k * 0.7 + fx * k * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}
