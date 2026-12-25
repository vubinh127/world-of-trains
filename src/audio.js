/**
 * Procedural train sounds with WebAudio (no audio files), modelled on real recordings:
 *  - rolling noise in three bands (rumble, roar, wind) that follow the speed,
 *  - rail-joint clacks scheduled per axle as each wheelset really crosses a joint (every 25 m),
 *  - flange squeal in tight curves,
 *  - the engine of each train type: electric traction motors, diesel engines, steam chuffs,
 *  - horns / whistles with their own timbre per type, through a reverb (big echo in tunnels),
 *  - level-crossing bells.
 */
const RAIL_LENGTH = 25;

const HORNS = {
  // [frequencies], waveform, lowpass, vibrato depth
  electric: { notes: [[370, 466], [311, 392]], wave: 'sawtooth', lp: 2200, vib: 0.004 },
  hs: { notes: [[659, 830], [554, 698]], wave: 'square', lp: 2600, vib: 0.003 },
  diesel: { notes: [[255, 311, 370, 440, 622]], wave: 'sawtooth', lp: 1800, vib: 0.003 },
  dmu: { notes: [[349, 440], [294, 370]], wave: 'sawtooth', lp: 2000, vib: 0.004 },
  steam: { notes: [[523, 659, 784]], wave: 'triangle', lp: 3200, vib: 0.008, steam: true },
};

// pattern: list of [note index, duration] with 0.18 s gaps
const PATTERNS = {
  long: [[0, 1.5]],
  short: [[0, 0.35]],
  two: [[0, 0.3], [0, 0.3]],
  tunnel: [[0, 1.8]],
  crossing: [[0, 1.1], [0, 1.1], [1, 0.35], [0, 1.4]],
  depart: [[0, 0.45], [1, 0.7]],
  greet: [[0, 0.3], [1, 0.3], [0, 0.3]],
};

export class TrainAudio {
  constructor() {
    this.enabled = localStorage.getItem('wot-sound') !== 'off';
    this.ctx = null;
    this.joints = new Map();
    this.chuffAcc = 0;
    this.bellAcc = 0;
    this.pumpT = 0;
  }

  get ready() {
    return !!this.ctx && this.enabled && this.ctx.state === 'running';
  }

  /** Call from a user gesture: browsers only allow audio after one. */
  ensure() {
    if (!this.enabled) return;
    if (!this.ctx) this.build();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(on) {
    this.enabled = on;
    localStorage.setItem('wot-sound', on ? 'on' : 'off');
    if (on) this.ensure();
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05);
  }

  noiseBuffer(kind, seconds) {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const buf = ctx.createBuffer(1, Math.floor(sr * seconds), sr);
    const d = buf.getChannelData(0);
    let last = 0;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else d[i] = w;
    }
    return buf;
  }

  loop(buf, ...chain) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = Math.random() * 0.5;
    let node = src;
    for (const n of chain) node = node.connect(n);
    src.start(0, Math.random() * buf.duration);
    return src;
  }

  filter(type, freq, Q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = Q;
    return f;
  }

  gain(v = 0) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }

  build() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master = this.gain(this.enabled ? 0.9 : 0);
    this.master.connect(comp).connect(ctx.destination);

    // reverb: synthetic impulse response
    const sr = ctx.sampleRate;
    const ir = ctx.createBuffer(2, Math.floor(sr * 2.6), sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2) * (i < sr * 0.01 ? i / (sr * 0.01) : 1);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    this.wet = this.gain(0.12);
    this.reverb.connect(this.wet).connect(this.master);

    // the train bus: muffled by a lowpass when inside a car or far away
    this.tone = this.filter('lowpass', 9000, 0.5);
    this.tone.connect(this.master);
    this.tone.connect(this.reverb);

    const brown = this.noiseBuffer('brown', 5);
    const pink = this.noiseBuffer('pink', 5);
    const white = this.noiseBuffer('white', 3);
    this.white = white;

    // rolling: low rumble, mid roar of wheels on rail, high wind
    this.rumbleF = this.filter('lowpass', 140);
    this.rumbleG = this.gain();
    this.loop(brown, this.rumbleF, this.rumbleG, this.tone);
    this.roarF = this.filter('bandpass', 600, 0.8);
    this.roarG = this.gain();
    this.loop(pink, this.roarF, this.roarG, this.tone);
    this.windF = this.filter('highpass', 1800, 0.5);
    this.windG = this.gain();
    this.loop(pink, this.windF, this.windG, this.tone);

    // flange squeal: narrow resonances wobbling in pitch
    this.squealG = this.gain();
    this.squealF = this.filter('bandpass', 3100, 28);
    this.squealF2 = this.filter('bandpass', 4650, 34);
    this.loop(white, this.squealF, this.squealG);
    this.loop(white, this.squealF2, this.squealG);
    this.squealG.connect(this.tone);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.7;
    const lfoG = this.gain(260);
    lfo.connect(lfoG).connect(this.squealF.frequency);
    lfoG.connect(this.squealF2.frequency);
    lfo.start();

    // electric traction motors: rising whine + inverter tone
    this.motorG = this.gain();
    this.motorF = this.filter('bandpass', 900, 1.2);
    this.motorG.connect(this.tone);
    this.motor = [ctx.createOscillator(), ctx.createOscillator(), ctx.createOscillator()];
    this.motor[0].type = 'sine';
    this.motor[1].type = 'triangle';
    this.motor[2].type = 'sawtooth';
    const mg = [0.6, 0.3, 0.07];
    this.motor.forEach((o, i) => {
      const g = this.gain(mg[i]);
      o.connect(g).connect(i === 2 ? this.motorF : this.motorG);
      o.start();
    });
    this.motorF.connect(this.motorG);

    // diesel engine: low pulsing sawtooth + exhaust noise
    this.dieselG = this.gain();
    this.dieselF = this.filter('lowpass', 260, 2);
    this.dieselAM = this.gain(0.6);
    this.diesel = ctx.createOscillator();
    this.diesel.type = 'sawtooth';
    this.diesel2 = ctx.createOscillator();
    this.diesel2.type = 'square';
    this.diesel.connect(this.dieselF);
    const d2g = this.gain(0.35);
    this.diesel2.connect(d2g).connect(this.dieselF);
    this.dieselF.connect(this.dieselAM).connect(this.dieselG).connect(this.tone);
    this.dieselLfo = ctx.createOscillator();
    const amDepth = this.gain(0.4);
    this.dieselLfo.connect(amDepth).connect(this.dieselAM.gain);
    const exhF = this.filter('bandpass', 180, 1.5);
    const exhG = this.gain(0.5);
    this.loop(brown, exhF, exhG, this.dieselAM);
    for (const o of [this.diesel, this.diesel2, this.dieselLfo]) o.start();

    // short buffers for clacks / chuffs
    this.click = ctx.createBuffer(1, Math.floor(sr * 0.08), sr);
    {
      const d = this.click.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.006));
    }
    this.burst = ctx.createBuffer(1, Math.floor(sr * 0.5), sr);
    {
      const d = this.burst.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        d[i] = (Math.random() * 2 - 1) * Math.min(1, t * 120) * Math.exp(-t / 0.11);
      }
    }
  }

  /* ---------- one-shot sounds ---------- */
  clack(time, vol) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.click;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.filter('bandpass', 1700 + Math.random() * 900, 1.6);
    const g = this.gain(vol * 1.3);
    src.connect(f).connect(g).connect(this.tone);
    src.start(time);
    // the thump of the wheel dropping into the joint gap
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(95 + Math.random() * 20, time);
    o.frequency.exponentialRampToValueAtTime(38, time + 0.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, time);
    og.gain.exponentialRampToValueAtTime(vol * 1.1, time + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    o.connect(og).connect(this.tone);
    o.start(time);
    o.stop(time + 0.16);
    // faint metallic ring of the rail
    const r = ctx.createOscillator();
    r.type = 'sine';
    r.frequency.value = 2900 + Math.random() * 500;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(vol * 0.05, time);
    rg.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
    r.connect(rg).connect(this.tone);
    r.start(time);
    r.stop(time + 0.1);
  }

  chuff(time, vol, rate) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.burst;
    src.playbackRate.value = 0.85 + Math.random() * 0.25 + rate * 0.1;
    const f = this.filter('bandpass', 420 + Math.random() * 160, 0.9);
    const lp = this.filter('lowpass', 2400);
    const g = this.gain(vol);
    src.connect(f).connect(lp).connect(g).connect(this.tone);
    src.start(time);
  }

  hiss(time, vol, len = 1.2) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.white;
    const f = this.filter('highpass', 2500, 0.7);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, time + len);
    src.connect(f).connect(g).connect(this.tone);
    src.start(time);
    src.stop(time + len + 0.05);
  }

  /** A horn or whistle. type: train type, pattern: see PATTERNS, far: 0..1 distance muffling. */
  horn(type = 'electric', pattern = 'long', vol = 1, far = 0) {
    if (!this.ready || vol < 0.01) return;
    const ctx = this.ctx;
    const H = HORNS[type] || HORNS.electric;
    const steps = PATTERNS[pattern] || PATTERNS.long;
    const out = this.filter('lowpass', H.lp * (1 - far * 0.75), 0.6);
    const bus = this.gain(1);
    out.connect(bus);
    bus.connect(this.master);
    const send = this.gain(0.35);
    bus.connect(send).connect(this.reverb);
    let t = ctx.currentTime + 0.03;
    const peak = 0.075 * vol;
    for (const [ni, dur] of steps) {
      const notes = H.notes[Math.min(ni, H.notes.length - 1)];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak / Math.sqrt(notes.length), t + (H.steam ? 0.12 : 0.05));
      g.gain.setValueAtTime(peak / Math.sqrt(notes.length), t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + (H.steam ? 0.25 : 0.12));
      g.connect(out);
      for (const f of notes) {
        const o = ctx.createOscillator();
        o.type = H.wave;
        // reeds "bend" into pitch at the start, like a real air horn / whistle
        o.frequency.setValueAtTime(f * (H.steam ? 0.9 : 0.96), t);
        o.frequency.exponentialRampToValueAtTime(f, t + (H.steam ? 0.25 : 0.09));
        const vib = ctx.createOscillator();
        vib.frequency.value = 5 + Math.random() * 2;
        const vg = this.gain(f * H.vib);
        vib.connect(vg).connect(o.frequency);
        o.detune.value = (Math.random() - 0.5) * 12;
        o.connect(g);
        o.start(t);
        o.stop(t + dur + 0.4);
        vib.start(t);
        vib.stop(t + dur + 0.4);
      }
      if (H.steam) {
        // breathy steam in the whistle
        const src = ctx.createBufferSource();
        src.buffer = this.white;
        const bf = this.filter('bandpass', 1600, 1.2);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0, t);
        ng.gain.linearRampToValueAtTime(peak * 0.5, t + 0.08);
        ng.gain.setValueAtTime(peak * 0.5, t + dur);
        ng.gain.linearRampToValueAtTime(0, t + dur + 0.3);
        src.connect(bf).connect(ng).connect(out);
        src.start(t);
        src.stop(t + dur + 0.35);
      }
      t += dur + 0.2;
    }
  }

  bellDing(time, vol) {
    const ctx = this.ctx;
    for (const [f, k] of [[1180, 1], [2370, 0.4], [3540, 0.18]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.exponentialRampToValueAtTime(vol * k * 0.09, time + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, time + 0.35);
      o.connect(g).connect(this.master);
      o.start(time);
      o.stop(time + 0.4);
    }
  }

  /**
   * Rail joints for one train: a clack each time an axle passes a joint.
   * carGain(i) gives the loudness of car i for the listener.
   */
  trainJoints(train, carGain) {
    if (!this.ready) return;
    let st = this.joints.get(train);
    if (!st) this.joints.set(train, (st = []));
    const v = train.v;
    const now = this.ctx.currentTime + 0.04;
    let k = 0;
    train.cars.forEach((car, i) => {
      const g = carGain(i);
      const b = car.def.bogie;
      for (const off of [-b - 1.25, -b + 1.25, b - 1.25, b + 1.25]) {
        const pos = train.s - train.dir * (car.center + off);
        const idx = Math.floor(pos / RAIL_LENGTH);
        const prev = st[k];
        st[k] = idx;
        k++;
        if (prev === undefined || prev === idx || v < 1.5 || g < 0.01 || Math.abs(prev - idx) > 1) continue;
        const sp = Math.min(1, v / 30);
        // how long ago the axle crossed the joint
        const ago = Math.min(0.03, Math.abs(pos - (train.dir > 0 ? idx : prev) * RAIL_LENGTH) / v);
        this.clack(now - ago + Math.random() * 0.004, g * (0.3 + 0.55 * sp));
      }
    });
  }

  /**
   * Continuous sounds. o = { speed, accel, type, curve (1/R), vol, muffle (Hz, 0 = outside),
   *   tunnel, engine (0..1 how close we are to the engine), bell (0..1) }
   */
  update(dt, o) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const { speed, accel = 0, type = 'electric', curve = 0, vol, muffle, tunnel, engine = 0, bell = 0 } = o;
    const sp = Math.min(1.4, Math.max(0, speed / 30));
    const moving = Math.min(1, speed / 2);
    const boost = tunnel ? 1.9 : 1;

    this.rumbleG.gain.setTargetAtTime(vol * (0.1 + 0.7 * sp) * moving * boost, t, 0.25);
    this.rumbleF.frequency.setTargetAtTime(90 + 240 * sp + (tunnel ? 100 : 0), t, 0.3);
    this.roarG.gain.setTargetAtTime(vol * 0.32 * sp * sp * moving * boost, t, 0.3);
    this.roarF.frequency.setTargetAtTime(420 + 520 * sp, t, 0.4);
    this.windG.gain.setTargetAtTime(vol * 0.16 * sp * sp * sp * (muffle ? 0.4 : 1) * boost, t, 0.4);
    this.wet.gain.setTargetAtTime(tunnel ? 0.75 : 0.1, t, 0.3);
    // outside, distance also takes away the highs
    this.tone.frequency.setTargetAtTime(muffle || 900 + 9000 * Math.min(1, vol * 1.6), t, 0.15);

    // flange squeal in curves tighter than ~350 m radius
    const sq = speed > 3 ? Math.max(0, Math.min(1, (curve - 1 / 380) * 600)) : 0;
    this.squealG.gain.setTargetAtTime(vol * sq * 0.5 * Math.min(1, speed / 12) * (0.6 + 0.4 * Math.sin(t * 1.7) ** 2), t, 0.2);

    // engines
    const load = Math.max(0, Math.min(1, accel / 0.5));
    const ev = vol * engine;
    const electric = type === 'electric' || type === 'hs';
    if (electric) {
      const base = (type === 'hs' ? 42 : 34) * Math.max(0.05, speed);
      const f = Math.min(base, 2800);
      this.motor[0].frequency.setTargetAtTime(f * 0.5 + 40, t, 0.1);
      this.motor[1].frequency.setTargetAtTime(f + 60, t, 0.1);
      this.motor[2].frequency.setTargetAtTime(Math.max(180, f * 0.25), t, 0.1);
      const whine = speed > 0.3 ? 0.04 + 0.08 * load + 0.03 * Math.min(1, speed / 25) : 0.012;
      this.motorG.gain.setTargetAtTime(ev * whine, t, 0.3);
    } else this.motorG.gain.setTargetAtTime(0, t, 0.2);

    if (type === 'diesel' || type === 'dmu') {
      const idle = type === 'dmu' ? 38 : 26;
      const rpm = idle * (1 + 0.9 * Math.max(load, Math.min(1, speed / 25) * 0.6));
      this.diesel.frequency.setTargetAtTime(rpm, t, 0.6);
      this.diesel2.frequency.setTargetAtTime(rpm * 0.5, t, 0.6);
      this.dieselLfo.frequency.setTargetAtTime(rpm / 4, t, 0.6);
      this.dieselF.frequency.setTargetAtTime(180 + 420 * load, t, 0.5);
      this.dieselG.gain.setTargetAtTime(ev * (0.12 + 0.16 * load), t, 0.4);
    } else this.dieselG.gain.setTargetAtTime(0, t, 0.2);

    if (type === 'steam' && ev > 0.01) {
      // 4 exhaust beats per driving-wheel revolution (1.56 m wheels)
      const rate = speed > 0.3 ? (4 * speed) / (Math.PI * 1.56) : 0;
      this.chuffAcc += dt * rate;
      while (this.chuffAcc >= 1) {
        this.chuffAcc -= 1;
        this.chuff(t + 0.02 + Math.random() * 0.01, ev * (0.18 + 0.3 * load + 0.1 * Math.min(1, speed / 10)), Math.min(1, rate / 10));
      }
      this.pumpT -= dt;
      if (speed < 0.3 && this.pumpT <= 0) {
        this.pumpT = 2.5 + Math.random() * 3;
        this.hiss(t + 0.02, ev * 0.06, 1.4);
      }
    }

    // level crossing bell
    if (bell > 0.01) {
      this.bellAcc += dt * 2.2;
      while (this.bellAcc >= 1) {
        this.bellAcc -= 1;
        this.bellDing(t + 0.02, bell);
      }
    }
  }
}

export const HORN_FOR_EVENT = {
  tunnel: 'tunnel',
  crossing: 'crossing',
  depart: 'depart',
  approach: 'short',
  greet: 'greet',
};
