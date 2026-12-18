// Soundscape Mixer audio engine: every sound is synthesized live with the Web Audio API.
// No audio files, samples, or network requests are used.
import { toneToFrequency, volumeToGain } from "./mix.js";

const BUFFER_SECONDS = 6;

function noiseBuffer(ctx, kind) {
  const len = Math.floor(ctx.sampleRate * BUFFER_SECONDS);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (kind === "white") {
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } else if (kind === "pink") {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  } else {
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  // Crossfade the loop seam to avoid clicks.
  const fade = Math.floor(ctx.sampleRate * 0.05);
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    d[i] = d[i] * a + d[len - fade + i] * (1 - a);
  }
  return buf;
}

export class SoundscapeEngine {
  constructor(sounds) {
    this.sounds = sounds;
    this.byId = new Map(sounds.map((s) => [s.id, s]));
    this.ctx = null;
    this.channels = new Map();
    this.playing = false;
    this.masterVolume = 80;
    this.timers = new Set();
  }

  get supported() {
    return typeof window !== "undefined" && !!(window.AudioContext || window.webkitAudioContext);
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    this.buffers = {
      white: noiseBuffer(ctx, "white"),
      pink: noiseBuffer(ctx, "pink"),
      brown: noiseBuffer(ctx, "brown"),
    };
    this.master = ctx.createGain();
    this.master.gain.value = volumeToGain(this.masterVolume);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 4;
    this.master.connect(comp);
    comp.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    for (const s of this.sounds) this.channels.set(s.id, this.buildChannel(s));
    return ctx;
  }

  loop(kind) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[kind];
    src.loop = true;
    src.start(0, Math.random() * (BUFFER_SECONDS - 0.1));
    return src;
  }

  filter(type, freq, q = 0.8) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  buildChannel(sound) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    const tone = this.filter(sound.filter.type, toneToFrequency(sound.defaults.tone, sound.filter), sound.id === "cafe" ? 1.4 : 0.7);
    tone.connect(out);
    const ch = { sound, out, tone, nodes: [], events: null, level: 0 };

    switch (sound.id) {
      case "rain": {
        const src = this.loop("pink");
        const hp = this.filter("highpass", 250, 0.5);
        src.connect(hp).connect(tone);
        ch.nodes.push(src);
        ch.events = () => this.scheduleRandom(ch, 40, 160, () => this.droplet(tone));
        break;
      }
      case "fireplace": {
        const src = this.loop("brown");
        src.connect(tone);
        const rumble = ctx.createGain();
        rumble.gain.value = 1.2;
        ch.nodes.push(src);
        ch.events = () => this.scheduleRandom(ch, 60, 420, () => this.crackle(tone));
        break;
      }
      case "ocean": {
        const src = this.loop("brown");
        const swell = ctx.createGain();
        swell.gain.value = 0.55;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 0.085;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.42;
        lfo.connect(lfoGain).connect(swell.gain);
        const lfo2 = ctx.createOscillator();
        lfo2.frequency.value = 0.031;
        const lfo2Gain = ctx.createGain();
        lfo2Gain.gain.value = 0.12;
        lfo2.connect(lfo2Gain).connect(swell.gain);
        const sweep = ctx.createGain();
        sweep.gain.value = 900;
        const sweepGain = ctx.createGain();
        sweepGain.gain.value = 700;
        lfo.connect(sweepGain).connect(tone.frequency);
        src.connect(swell).connect(tone);
        lfo.start();
        lfo2.start();
        ch.nodes.push(src, lfo, lfo2);
        break;
      }
      case "cafe": {
        const src = this.loop("pink");
        const flutter = ctx.createGain();
        flutter.gain.value = 0.7;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 2.7;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.22;
        lfo.connect(lfoGain).connect(flutter.gain);
        const lfo2 = ctx.createOscillator();
        lfo2.frequency.value = 0.37;
        const lfo2Gain = ctx.createGain();
        lfo2Gain.gain.value = 0.18;
        lfo2.connect(lfo2Gain).connect(flutter.gain);
        const lp = this.filter("lowpass", 2200, 0.6);
        src.connect(lp).connect(flutter).connect(tone);
        lfo.start();
        lfo2.start();
        ch.nodes.push(src, lfo, lfo2);
        ch.events = () => this.scheduleRandom(ch, 1800, 6000, () => this.clink(out));
        break;
      }
      case "vinyl": {
        const src = this.loop("white");
        const hiss = ctx.createGain();
        hiss.gain.value = 0.18;
        src.connect(hiss).connect(tone);
        const hum = ctx.createOscillator();
        hum.frequency.value = 60;
        const humGain = ctx.createGain();
        humGain.gain.value = 0.025;
        hum.connect(humGain).connect(out);
        hum.start();
        ch.nodes.push(src, hum);
        ch.events = () => this.scheduleRandom(ch, 120, 700, () => this.pop(out));
        break;
      }
      case "brown": {
        const src = this.loop("brown");
        const g = ctx.createGain();
        g.gain.value = 1.1;
        src.connect(g).connect(tone);
        ch.nodes.push(src);
        break;
      }
      case "pink":
      default: {
        const src = this.loop("pink");
        src.connect(tone);
        ch.nodes.push(src);
        break;
      }
    }
    return ch;
  }

  scheduleRandom(ch, minMs, maxMs, fn) {
    const delay = minMs + Math.random() * (maxMs - minMs);
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.playing || ch.level <= 0) return;
      try { fn(); } catch {}
      ch.events();
    }, delay);
    this.timers.add(t);
  }

  burst(dest, { duration, gain, type, freq, q }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers.white;
    const f = this.filter(type, freq, q);
    const g = ctx.createGain();
    const now = ctx.currentTime;
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(f).connect(g).connect(dest);
    src.start(now, Math.random() * (BUFFER_SECONDS - duration - 0.01));
    src.stop(now + duration + 0.02);
  }

  droplet(dest) {
    this.burst(dest, { duration: 0.03 + Math.random() * 0.05, gain: 0.25 + Math.random() * 0.35, type: "bandpass", freq: 1800 + Math.random() * 4500, q: 6 });
  }

  crackle(dest) {
    this.burst(dest, { duration: 0.01 + Math.random() * 0.04, gain: 0.6 + Math.random() * 1.2, type: "bandpass", freq: 900 + Math.random() * 3500, q: 2.5 });
  }

  pop(dest) {
    this.burst(dest, { duration: 0.004 + Math.random() * 0.012, gain: 0.5 + Math.random() * 0.9, type: "highpass", freq: 1500, q: 0.7 });
  }

  clink(dest) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const base = 2200 + Math.random() * 2600;
    for (const mult of [1, 2.76]) {
      const o = ctx.createOscillator();
      o.frequency.value = base * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.035 / mult, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      o.connect(g).connect(dest);
      o.start(now);
      o.stop(now + 0.3);
    }
  }

  /** Short two-note chime for timer transitions. */
  chime() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    [660, 880].forEach((freq, i) => {
      const now = ctx.currentTime + i * 0.22;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      o.connect(g).connect(this.master);
      o.start(now);
      o.stop(now + 1);
    });
  }

  async start() {
    this.ensureContext();
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.playing = true;
    for (const ch of this.channels.values()) {
      if (ch.events && ch.level > 0) ch.events();
    }
  }

  async stop() {
    this.playing = false;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.ctx && this.ctx.state === "running") await this.ctx.suspend();
  }

  setChannel(id, { on, volume, tone }) {
    const ch = this.channels.get(id);
    if (!ch) return;
    const level = on ? volumeToGain(volume) : 0;
    const wasSilent = ch.level <= 0;
    ch.level = level;
    const now = this.ctx.currentTime;
    ch.out.gain.cancelScheduledValues(now);
    ch.out.gain.setTargetAtTime(level, now, 0.08);
    ch.tone.frequency.setTargetAtTime(toneToFrequency(tone, ch.sound.filter), now, 0.05);
    if (wasSilent && level > 0 && this.playing && ch.events) ch.events();
  }

  setMaster(volume) {
    this.masterVolume = volume;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(volumeToGain(volume), this.ctx.currentTime, 0.05);
  }

  /** Fades master to silence over `seconds` (used by the sleep timer), then calls done. */
  fadeOut(seconds, done) {
    if (!this.ctx) { if (done) done(); return; }
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + seconds);
    setTimeout(() => { if (done) done(); }, seconds * 1000);
  }

  getSpectrum(target) {
    if (!this.analyser) { target.fill(0); return target; }
    this.analyser.getByteFrequencyData(target);
    return target;
  }

  getWaveform(target) {
    if (!this.analyser) { target.fill(128); return target; }
    this.analyser.getByteTimeDomainData(target);
    return target;
  }

  get frequencyBinCount() {
    return this.analyser ? this.analyser.frequencyBinCount : 1024;
  }
}
