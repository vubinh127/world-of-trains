/**
 * Train sounds with WebAudio: real recordings (public/sounds) where we have them, with procedural
 * stand-ins until they have loaded:
 *  - rolling noise in three bands (rumble, roar, wind) that follow the speed,
 *  - rail-joint clacks scheduled per axle as each wheelset really crosses a joint (every 25 m),
 *  - flange squeal in tight curves,
 *  - the engine of each train type: electric traction motors, diesel engines, steam chuffs,
 *  - horns / whistles with their own timbre per type, through a reverb (big echo in tunnels),
 *  - level-crossing bells.
 */
const RAIL_LENGTH = 25;

/*
 * Real recordings (public/sounds, see CREDITS.md there). Each one replaces its synthesized
 * counterpart once it has loaded and decoded; until then (or if a browser can't decode it)
 * the procedural sound is used.
 */
const SAMPLES = {
  'horn-diesel': 'horn-diesel.ogg',
  'horn-electric': 'horn-electric.ogg',
  'horn-hs': 'horn-hs.wav',
  'horn-metro': 'horn-metro.wav',
  'horn-dmu': 'horn-dmu.ogg',
  'horn-steam': 'whistle-steam.mp3',
  rolling: 'rolling.ogg',
  steam: 'steam-chuff.ogg',
  // seamless loops: `period` seconds of audio, padded with PAD seconds of wrapped audio each side
  steamWork: { file: 'steam-work.mp3', period: 6.2 }, // a locomotive working hard (≈3.2 beats/s)
  dieselIdle: { file: 'diesel-idle.mp3', period: 6 },
  dieselWork: { file: 'diesel-work.mp3', period: 6 },
  electric: { file: 'electric-hum.mp3', period: 6 }, // transformer and blowers of an electric loco
  bell: { file: 'crossing-bell.mp3', period: 5.64, bus: 'direct' },
  traffic: { file: 'traffic.mp3', period: 18, bus: 'ambient' },
  // inside the cars (recorded inside real trains: they are not muffled again)
  inHs: { file: 'interior-hs.mp3', period: 22, bus: 'direct' },
  inEmu: { file: 'interior-emu.mp3', period: 12, bus: 'direct' },
  inCoach: { file: 'interior-coach.mp3', period: 22, bus: 'direct' },
  doors: { file: 'doors.mp3', shot: true },
  // the visitor's own car (free roam): idle of a Lada 1500, pitched up with the engine speed
  carIdle: { file: 'car-idle.mp3', period: 5, bus: 'car' },
  carHorn: { file: 'car-horn.mp3', shot: true },
};
const PAD = 0.25;
// interior recording per train type, and the speed (m/s) it was recorded at
const INTERIOR = { hs: ['inHs', 62], metro: ['inEmu', 22], dmu: ['inCoach', 18], electric: ['inCoach', 22], diesel: ['inCoach', 18], steam: ['inCoach', 14] };

/*
 * Air horns: each bell is a vibrating diaphragm driving a flared trumpet, so the tone is a buzzy,
 * harmonic-rich wave (soft-clipped sawtooth), coloured by the bell's resonances (formants),
 * with a little breath noise. Pitch rises into the note as the diaphragm seats and sags as the
 * air is cut. Several bells are slightly out of tune with each other, which gives the beat.
 * notes: chords per pattern step index, buzz: overdrive, formants: bell resonances (Hz).
 */
const HORNS = {
  electric: { notes: [[370, 466], [311, 392]], lp: 3600, buzz: 2.2, formants: [850, 2100], vib: 0.0025, level: 1 },
  hs: { notes: [[659, 830], [554, 698]], lp: 4200, buzz: 1.6, formants: [1300, 2900], vib: 0.002, level: 0.85 },
  diesel: { notes: [[262, 311, 370, 415, 523]], lp: 3200, buzz: 3.0, formants: [700, 1750], vib: 0.002, level: 1.1 },
  dmu: { notes: [[349, 440], [294, 370]], lp: 3400, buzz: 2.0, formants: [900, 2300], vib: 0.0025, level: 0.9 },
  metro: { notes: [[523, 659], [440, 554]], lp: 3800, buzz: 1.2, formants: [1400, 3100], vib: 0.002, level: 0.7 },
  steam: { notes: [[523, 659, 784]], lp: 5200, buzz: 0.6, formants: [1500, 3000], vib: 0.006, level: 0.9, steam: true },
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

    // soft-clip curves for the horn bells (index = drive)
    this.shapers = {};
    this.loadSamples();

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
  /**
   * A wheel hitting a rail joint: a hard metallic impact (noise burst through the resonances of
   * the wheel and rail), a dull low knock from the sleeper/ballast, and a short ring of the rail.
   */
  clack(time, vol) {
    const ctx = this.ctx;
    const rate = 0.85 + Math.random() * 0.3;
    const hit = (freq, Q, level, pr = rate) => {
      const src = ctx.createBufferSource();
      src.buffer = this.click;
      src.playbackRate.value = pr;
      const f = this.filter('bandpass', freq, Q);
      const g = this.gain(vol * level);
      src.connect(f).connect(g).connect(this.tone);
      src.start(time);
    };
    hit(520 + Math.random() * 120, 4, 2.2); // wheel tyre resonance
    hit(1900 + Math.random() * 700, 2.5, 0.9); // steel on steel
    hit(140 + Math.random() * 30, 1.2, 3.2, rate * 0.5); // knock into the sleeper
    const r = ctx.createOscillator();
    r.type = 'triangle';
    r.frequency.value = 1150 + Math.random() * 300;
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(vol * 0.035, time);
    rg.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);
    r.connect(rg).connect(this.tone);
    r.start(time);
    r.stop(time + 0.18);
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

  /* ---------- recorded sounds ---------- */
  loadSamples() {
    this.samples = {};
    this.loops = {};
    const base = (import.meta.env && import.meta.env.BASE_URL) || '/';
    // outdoor ambience (traffic) has its own muffling: through the car body it's dull and quiet
    this.ambF = this.filter('lowpass', 12000, 0.5);
    this.ambF.connect(this.master);
    this.carF = this.filter('lowpass', 2500, 0.7);
    this.carF.connect(this.master);
    for (const [key, spec] of Object.entries(SAMPLES)) {
      const o = typeof spec === 'string' ? { file: spec } : spec;
      fetch(`${base}sounds/${o.file}`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
        .then((b) => this.ctx.decodeAudioData(b))
        .then((buf) => {
          const smp = { buf, ...o };
          if (key.startsWith('horn')) smp.blast = this.findBlast(buf);
          this.samples[key] = smp;
          if (!key.startsWith('horn') && !o.shot) this.startLoop(key, buf, o);
        })
        .catch((e) => console.warn('sound not available, using the synthesized one:', o.file, e.message));
    }
  }

  /**
   * The visitor's car: engine speed `f` (0..1 within the gear), throttle 0..1, `cockpit` when the
   * camera is in the driver's seat. Off: silent.
   */
  car(on, f = 0, throttle = 0, cockpit = false) {
    const L = this.ready && this.loops && this.loops.carIdle;
    if (!L) return;
    const t = this.ctx.currentTime;
    const vol = on ? (cockpit ? 0.42 : 0.3) * (0.55 + 0.45 * throttle + 0.25 * f) : 0;
    L.g.gain.setTargetAtTime(vol, t, 0.12);
    L.src.playbackRate.setTargetAtTime(on ? 1 + 1.35 * f + 0.12 * throttle : 1, t, 0.08);
    this.carF.frequency.setTargetAtTime((cockpit ? 1400 : 2200) + 4200 * throttle, t, 0.1);
  }

  carHorn(vol = 0.9) {
    this.shot('carHorn', vol);
  }

  /** A recorded one-shot (doors), straight to the output. */
  shot(key, vol = 1, muffle = 0) {
    const S = this.ready && this.samples && this.samples[key];
    if (!S || vol < 0.01) return;
    const src = this.ctx.createBufferSource();
    src.buffer = S.buf;
    const g = this.gain(vol * 0.6);
    const f = this.filter('lowpass', muffle || 14000, 0.5);
    src.connect(f).connect(g).connect(this.master);
    src.start(this.ctx.currentTime + 0.02);
  }

  /**
   * Where is the horn blast in a recording? The longest stretch where the level stays high:
   * play from just before it, loop inside it (between zero crossings) for long blasts.
   */
  findBlast(buf) {
    const d = buf.getChannelData(0);
    const sr = buf.sampleRate;
    const win = Math.floor(sr * 0.02);
    const rms = [];
    for (let i = 0; i + win <= d.length; i += win) {
      let a = 0;
      for (let k = i; k < i + win; k++) a += d[k] * d[k];
      rms.push(Math.sqrt(a / win));
    }
    const peak = Math.max(...rms) || 1;
    let best = [0, rms.length - 1];
    let run = -1;
    for (let i = 0; i <= rms.length; i++) {
      const on = i < rms.length && rms[i] > peak * 0.3;
      if (on && run < 0) run = i;
      if (!on && run >= 0) {
        if (i - run > best[1] - best[0] || best[0] === 0) best = [run, i - 1];
        run = -1;
      }
    }
    const t0 = (best[0] * win) / sr;
    const t1 = ((best[1] + 1) * win) / sr;
    const zero = (t) => {
      let i = Math.floor(t * sr);
      while (i < d.length - 1 && !(d[i] <= 0 && d[i + 1] > 0)) i++;
      return i / sr;
    };
    const len = t1 - t0;
    const blast = { start: Math.max(0, t0 - 0.04), end: Math.min(buf.duration, t1 + 0.25), gain: 0.9 / peak };
    if (len > 0.9) {
      blast.loopStart = zero(t0 + Math.min(0.35, len * 0.25));
      blast.loopEnd = zero(t1 - Math.min(0.3, len * 0.2));
    }
    return blast;
  }

  startLoop(key, buf, o = {}) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    let offset = Math.random() * buf.duration;
    if (o.period) {
      src.loopStart = PAD;
      src.loopEnd = Math.min(buf.duration, PAD + o.period);
      offset = PAD + Math.random() * o.period;
    }
    const g = this.gain(0);
    const dest = o.bus === 'direct' ? this.master : o.bus === 'ambient' ? this.ambF : o.bus === 'car' ? this.carF : this.tone;
    src.connect(g).connect(dest);
    src.start(0, offset);
    this.loops[key] = { src, g };
  }

  /** A blast pattern played from a real horn recording. */
  sampleHorn(S, type, steps, vol, far, delay, doppler) {
    const ctx = this.ctx;
    const B = S.blast;
    const out = this.filter('lowpass', 9000 * (1 - far * 0.75), 0.5);
    const bus = this.gain(1);
    out.connect(bus);
    bus.connect(this.master);
    const send = this.gain(0.22 + 0.4 * far);
    bus.connect(send).connect(this.reverb);
    const echo = ctx.createDelay(2);
    echo.delayTime.value = 0.45 + far * 0.5 + Math.random() * 0.2;
    const echoF = this.filter('lowpass', 1400, 0.5);
    const echoG = this.gain(0.1 + 0.16 * far);
    bus.connect(echo).connect(echoF).connect(echoG).connect(this.master);
    let t = ctx.currentTime + 0.03 + Math.min(1.5, delay);
    const level = 0.55 * vol * B.gain;
    const natural = B.end - B.start;
    for (const [ni, dur] of steps) {
      const src = ctx.createBufferSource();
      src.buffer = S.buf;
      // the second note of a two-tone pattern: same horn, a step lower
      src.playbackRate.value = doppler * (ni ? 0.84 : 1);
      const g = ctx.createGain();
      src.connect(g).connect(out);
      const rel = type === 'steam' ? 0.3 : 0.18;
      let len = dur;
      if (B.loopStart !== undefined && dur > natural - 0.3) {
        src.loop = true;
        src.loopStart = B.loopStart;
        src.loopEnd = B.loopEnd;
      } else len = Math.min(dur, natural);
      g.gain.setValueAtTime(level, t);
      g.gain.setValueAtTime(level, t + len);
      g.gain.linearRampToValueAtTime(0, t + len + rel);
      src.start(t, B.start);
      src.stop(t + len + rel + 0.05);
      t += len + 0.2;
    }
  }

  shaper(drive) {
    const k = Math.round(drive * 10) / 10;
    if (this.shapers[k]) return this.shapers[k];
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * (1 + k)) / Math.tanh(1 + k);
    }
    return (this.shapers[k] = curve);
  }

  /**
   * A horn or whistle. type: train type, pattern: see PATTERNS, far: 0..1 distance muffling,
   * opts.delay: seconds for the sound to travel to the listener, opts.doppler: pitch factor.
   */
  horn(type = 'electric', pattern = 'long', vol = 1, far = 0, { delay = 0, doppler = 1 } = {}) {
    if (!this.ready || vol < 0.01) return;
    const ctx = this.ctx;
    const H = HORNS[type] || HORNS.electric;
    const steps = PATTERNS[pattern] || PATTERNS.long;
    const S = this.samples && this.samples['horn-' + type];
    if (S) return this.sampleHorn(S, type, steps, vol, far, delay, doppler);
    // air absorbs the highs over distance; a hill/building echo comes back later and duller
    const out = this.filter('lowpass', H.lp * (1 - far * 0.7), 0.5);
    const hp = this.filter('highpass', H.steam ? 300 : 160, 0.7);
    out.connect(hp);
    const bus = this.gain(1);
    hp.connect(bus);
    bus.connect(this.master);
    const send = this.gain(0.22 + 0.4 * far);
    bus.connect(send).connect(this.reverb);
    const echo = ctx.createDelay(2);
    echo.delayTime.value = 0.45 + far * 0.5 + Math.random() * 0.2;
    const echoF = this.filter('lowpass', 1400, 0.5);
    const echoG = this.gain(0.1 + 0.16 * far);
    bus.connect(echo).connect(echoF).connect(echoG).connect(this.master);
    // bell resonances
    let colour = out;
    for (const f of H.formants) {
      const pk = ctx.createBiquadFilter();
      pk.type = 'peaking';
      pk.frequency.value = f;
      pk.Q.value = 1.6;
      pk.gain.value = 7;
      pk.connect(colour);
      colour = pk;
    }
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.shaper(H.buzz);
    shaper.oversample = '2x';
    shaper.connect(colour);

    let t = ctx.currentTime + 0.03 + Math.min(1.5, delay);
    const peak = 0.06 * vol * H.level;
    const att = H.steam ? 0.14 : 0.07;
    const rel = H.steam ? 0.3 : 0.2;
    for (const [ni, dur] of steps) {
      const notes = H.notes[Math.min(ni, H.notes.length - 1)];
      // envelope before the shaper: the attack and release are softer AND less buzzy, like real air pressure
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(0.9, t + att);
      env.gain.setValueAtTime(0.9, t + dur);
      env.gain.linearRampToValueAtTime(0, t + dur + rel);
      // small fast flutter of the diaphragm
      const flut = ctx.createOscillator();
      flut.frequency.value = 7 + Math.random() * 5;
      const flutG = this.gain(0.035);
      flut.connect(flutG).connect(env.gain);
      flut.start(t);
      flut.stop(t + dur + rel + 0.1);
      const post = this.gain(peak / Math.sqrt(notes.length));
      env.connect(shaper);
      shaper.connect(post);
      post.connect(colour);
      const voices = H.steam ? 1 : 2;
      for (const f0 of notes) {
        const f = f0 * doppler;
        for (let v = 0; v < voices; v++) {
          const o = ctx.createOscillator();
          o.type = H.steam ? 'triangle' : 'sawtooth';
          const det = voices > 1 ? (v ? 1.005 : 0.996) : 1;
          o.frequency.setValueAtTime(f * det * (H.steam ? 0.9 : 0.94), t);
          o.frequency.exponentialRampToValueAtTime(f * det, t + (H.steam ? 0.25 : 0.1));
          o.frequency.setValueAtTime(f * det, t + dur);
          o.frequency.exponentialRampToValueAtTime(f * det * (H.steam ? 0.97 : 0.95), t + dur + rel);
          const vib = ctx.createOscillator();
          vib.frequency.value = 4.5 + Math.random() * 2;
          const vg = this.gain(f * H.vib);
          vib.connect(vg).connect(o.frequency);
          const og = this.gain(1 / (voices * Math.sqrt(notes.length)));
          o.connect(og).connect(env);
          o.start(t);
          o.stop(t + dur + rel + 0.05);
          vib.start(t);
          vib.stop(t + dur + rel + 0.05);
        }
        // breath of air through each bell
        const src = ctx.createBufferSource();
        src.buffer = this.white;
        const bf = this.filter('bandpass', Math.min(6000, f * (H.steam ? 2 : 3)), H.steam ? 1.5 : 4);
        const ng = this.gain(H.steam ? 0.7 : 0.12);
        src.connect(bf).connect(ng).connect(env);
        src.start(t, Math.random());
        src.stop(t + dur + rel + 0.05);
      }
      t += dur + 0.2;
    }
  }

  /** Flying-saucer sounds: a falling warble that settles into a hum, or a rising whoosh. */
  ufo(kind, vol = 0.5) {
    if (!this.ready || vol < 0.01) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02;
    const leave = kind === 'leave';
    const dur = leave ? 1.2 : 2.4;
    const o = ctx.createOscillator();
    o.type = 'sine';
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    const lfo = ctx.createOscillator();
    lfo.frequency.value = leave ? 16 : 7;
    const lg = this.gain(leave ? 140 : 45);
    lfo.connect(lg);
    lg.connect(o.frequency);
    lg.connect(o2.frequency);
    for (const [osc, k] of [[o, 1], [o2, 1.503]]) {
      if (leave) {
        osc.frequency.setValueAtTime(380 * k, t);
        osc.frequency.exponentialRampToValueAtTime(2600 * k, t + dur);
      } else {
        osc.frequency.setValueAtTime(1500 * k, t);
        osc.frequency.exponentialRampToValueAtTime(260 * k, t + 0.45);
      }
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.045 * vol, t + 0.06);
    g.gain.setValueAtTime(0.045 * vol, t + dur - 0.35);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const g2 = this.gain(0.4);
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(this.master);
    const send = this.gain(0.5);
    g.connect(send).connect(this.reverb);
    for (const n of [o, o2, lfo]) {
      n.start(t);
      n.stop(t + dur + 0.05);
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
        const pos = train.odo - (car.center + off);
        const idx = Math.floor(pos / RAIL_LENGTH);
        const prev = st[k];
        st[k] = idx;
        k++;
        if (prev === undefined || prev === idx || v < 1.5 || g < 0.01 || Math.abs(prev - idx) > 1) continue;
        const sp = Math.min(1, v / 30);
        // how long ago the axle crossed the joint
        const ago = Math.min(0.03, Math.abs(pos - idx * RAIL_LENGTH) / v);
        this.clack(now - ago + Math.random() * 0.004, g * (0.3 + 0.55 * sp) * (this.loops && this.loops.rolling ? 0.35 : 1));
      }
    });
  }

  /**
   * Continuous sounds. o = { speed, accel, load (0..1 engine effort), type, curve (1/R), vol,
   *   muffle (Hz, 0 = outside), tunnel, engine (0..1 how close we are to the engine), bell (0..1),
   *   inside (riding in a car), traffic (0..1 road traffic nearby), valley (0..1 open mountain echo) }
   */
  update(dt, o) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const { speed, accel = 0, type = 'electric', curve = 0, vol, muffle, tunnel, engine = 0, bell = 0, inside = false, traffic = 0, valley = 0 } = o;
    const sp = Math.min(1.4, Math.max(0, speed / 30));
    const moving = Math.min(1, speed / 2);
    const boost = tunnel ? 1.9 : 1;
    const L = this.loops || {};

    // inside a car: the recording made inside a real train of that kind carries the ride
    const [inKey, vRec] = INTERIOR[type] || INTERIOR.electric;
    let interior = 0;
    for (const k of ['inHs', 'inEmu', 'inCoach']) {
      const lp = L[k];
      if (!lp) continue;
      const on = inside && k === inKey;
      if (on) {
        interior = 1;
        lp.src.playbackRate.setTargetAtTime(Math.max(0.6, Math.min(1.25, 0.55 + (0.45 * speed) / vRec)), t, 0.5);
      }
      lp.g.gain.setTargetAtTime(on ? 0.75 * Math.min(1, speed / 6) * (tunnel ? 1.5 : 1) : 0, t, 0.4);
    }
    const bed = interior ? 0.3 : 1;

    // recorded wheels on rail: the recording speeds up and gets louder with the train
    const synthBed = (L.rolling ? 0.25 : 1) * bed;
    if (L.rolling) {
      L.rolling.src.playbackRate.setTargetAtTime(0.55 + 0.55 * Math.min(1.2, sp), t, 0.4);
      L.rolling.g.gain.setTargetAtTime(vol * (0.15 + 1.1 * Math.min(1, sp)) * moving * boost * bed, t, 0.3);
    }
    this.rumbleG.gain.setTargetAtTime(vol * (0.1 + 0.7 * sp) * moving * boost * synthBed, t, 0.25);
    this.rumbleF.frequency.setTargetAtTime(90 + 240 * sp + (tunnel ? 100 : 0), t, 0.3);
    this.roarG.gain.setTargetAtTime(vol * 0.32 * sp * sp * moving * boost * synthBed, t, 0.3);
    this.roarF.frequency.setTargetAtTime(420 + 520 * sp, t, 0.4);
    this.windG.gain.setTargetAtTime(vol * 0.16 * sp * sp * sp * (muffle ? 0.4 : 1) * boost, t, 0.4);
    // tunnels ring; open mountain valleys give a long, soft echo
    this.wet.gain.setTargetAtTime(tunnel ? 0.75 : 0.1 + 0.25 * valley, t, 0.3);
    // outside, distance also takes away the highs
    this.tone.frequency.setTargetAtTime(muffle || 900 + 9000 * Math.min(1, vol * 1.6), t, 0.15);

    // flange squeal in curves tighter than ~350 m radius
    const sq = speed > 3 ? Math.max(0, Math.min(1, (curve - 1 / 380) * 600)) : 0;
    this.squealG.gain.setTargetAtTime(vol * sq * 0.5 * Math.min(1, speed / 12) * (0.6 + 0.4 * Math.sin(t * 1.7) ** 2), t, 0.2);

    // engines: how hard they work (accelerating, or pulling up a gradient)
    const load = o.load !== undefined ? Math.max(0, Math.min(1, o.load)) : Math.max(0, Math.min(1, accel / 0.5));
    const ev = vol * engine;
    const electric = type === 'electric' || type === 'hs' || type === 'metro';
    if (electric) {
      const base = (type === 'hs' ? 42 : type === 'metro' ? 48 : 34) * Math.max(0.05, speed);
      const f = Math.min(base, 2800);
      this.motor[0].frequency.setTargetAtTime(f * 0.5 + 40, t, 0.1);
      this.motor[1].frequency.setTargetAtTime(f + 60, t, 0.1);
      this.motor[2].frequency.setTargetAtTime(Math.max(180, f * 0.25), t, 0.1);
      const whine = speed > 0.3 ? 0.04 + 0.08 * load + 0.03 * Math.min(1, speed / 25) : 0.012;
      this.motorG.gain.setTargetAtTime(ev * whine, t, 0.3);
    } else this.motorG.gain.setTargetAtTime(0, t, 0.2);
    if (L.electric) {
      // a real electric locomotive: transformer hum and cooling blowers, louder under load
      const k = type === 'electric' ? 1 : type === 'metro' ? 0.45 : type === 'hs' ? 0.6 : 0;
      L.electric.src.playbackRate.setTargetAtTime(0.95 + 0.12 * load + 0.08 * Math.min(1, speed / 30), t, 0.5);
      L.electric.g.gain.setTargetAtTime(ev * k * (0.35 + 0.45 * load), t, 0.4);
    }

    const dieselOn = type === 'diesel' || type === 'dmu';
    const realDiesel = L.dieselIdle || L.dieselWork;
    if (realDiesel) {
      // two real recordings: an idling engine and one working hard, cross-faded by the load
      const notch = Math.max(load, Math.min(1, speed / 25) * 0.35);
      const r = type === 'dmu' ? 1.12 : 1;
      if (L.dieselIdle) {
        L.dieselIdle.src.playbackRate.setTargetAtTime(r * (1 + 0.25 * notch), t, 0.6);
        L.dieselIdle.g.gain.setTargetAtTime(dieselOn ? ev * (0.75 - 0.55 * notch) : 0, t, 0.5);
      }
      if (L.dieselWork) {
        L.dieselWork.src.playbackRate.setTargetAtTime(r * (0.88 + 0.18 * notch), t, 0.8);
        L.dieselWork.g.gain.setTargetAtTime(dieselOn ? ev * (0.08 + 1.0 * notch) : 0, t, 0.6);
      }
    }
    if (dieselOn && !realDiesel) {
      const idle = type === 'dmu' ? 38 : 26;
      const rpm = idle * (1 + 0.9 * Math.max(load, Math.min(1, speed / 25) * 0.6));
      this.diesel.frequency.setTargetAtTime(rpm, t, 0.6);
      this.diesel2.frequency.setTargetAtTime(rpm * 0.5, t, 0.6);
      this.dieselLfo.frequency.setTargetAtTime(rpm / 4, t, 0.6);
      this.dieselF.frequency.setTargetAtTime(180 + 420 * load, t, 0.5);
      this.dieselG.gain.setTargetAtTime(ev * (0.12 + 0.16 * load), t, 0.4);
    } else this.dieselG.gain.setTargetAtTime(0, t, 0.2);

    const steamOn = type === 'steam' && speed > 0.3;
    if (L.steam) {
      L.steam.src.playbackRate.setTargetAtTime(Math.max(0.5, Math.min(1.8, 0.45 + speed / 9)), t, 0.5);
      L.steam.g.gain.setTargetAtTime(steamOn ? ev * (0.55 + 0.2 * load) * (L.steamWork ? 1 - 0.55 * load : 1) : 0, t, 0.3);
    }
    if (L.steamWork) {
      // the hard-working exhaust: beats follow the wheels (4 per turn of the 1.56 m drivers)
      const beats = (4 * speed) / (Math.PI * 1.56);
      L.steamWork.src.playbackRate.setTargetAtTime(Math.max(0.6, Math.min(2, beats / 3.2)), t, 0.4);
      L.steamWork.g.gain.setTargetAtTime(steamOn ? ev * (0.12 + 1.0 * load) : 0, t, 0.4);
    }
    if (type === 'steam' && ev > 0.01 && !L.steam) {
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

    // level crossing bell: a real crossing signal, or the synthesized one until it has loaded
    if (L.bell) L.bell.g.gain.setTargetAtTime(Math.min(1, bell) * 0.5, t, 0.1);
    else if (bell > 0.01) {
      this.bellAcc += dt * 2.2;
      while (this.bellAcc >= 1) {
        this.bellAcc -= 1;
        this.bellDing(t + 0.02, bell);
      }
    }

    // street traffic nearby (horns, engines, tyres)
    if (L.traffic) {
      L.traffic.g.gain.setTargetAtTime(Math.min(1, traffic) * (inside ? 0.25 : 0.55), t, 0.6);
      this.ambF.frequency.setTargetAtTime(inside ? 700 : 12000, t, 0.3);
    }
  }
}

export const HORN_FOR_EVENT = {
  tunnel: 'tunnel',
  bridge: 'long',
  crossing: 'crossing',
  depart: 'depart',
  approach: 'short',
  greet: 'greet',
};
