// Acoustic Focus & Ambient Sound Engineering Console - Web Audio engine.
// All sound is synthesized procedurally in the browser: no audio files are loaded.
import { CHANNEL_IDS, effectiveGains, createPink, pinkSample, brownSample } from "./console-core.js";

const LOOP_SECONDS = 12;

function makeNoiseBuffer(ctx, kind) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * LOOP_SECONDS);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    const pink = createPink();
    const brown = { last: 0 };
    let lp = 0, lp2 = 0, bp = 0, gust = 0, swell = 0;
    let thunderEnv = 0, thunderNext = sr * 2;
    let nextDrop = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      let v = 0;
      switch (kind) {
        case "white": v = w * 0.35; break;
        case "pink": v = pinkSample(pink, w) * 1.6; break;
        case "brown": v = brownSample(brown, w) * 0.9; break;
        case "rain": {
          // steady rainfall bed: high-passed pink noise
          const p = pinkSample(pink, w);
          lp += 0.25 * (p - lp);
          v = (p - lp) * 1.4;
          if (i >= nextDrop) {
            nextDrop = i + Math.floor(sr * (0.004 + Math.random() * 0.02));
            v += (Math.random() * 2 - 1) * 0.35;
          }
          break;
        }
        case "thunder": {
          if (i >= thunderNext) {
            thunderEnv = 0.6 + Math.random() * 0.4;
            thunderNext = i + Math.floor(sr * (4 + Math.random() * 7));
          }
          thunderEnv *= 0.99993;
          const b = brownSample(brown, w);
          lp += 0.04 * (b - lp);
          v = lp * 6 * thunderEnv * (0.75 + 0.25 * Math.sin(i / sr * 2.1));
          break;
        }
        case "wind": {
          gust += 0.00008 * ((Math.random() * 2 - 1) - gust * 0.5);
          const p = pinkSample(pink, w);
          lp += 0.08 * (p - lp);
          lp2 += 0.015 * (lp - lp2);
          v = (lp - lp2) * 5 * (0.45 + Math.min(1, Math.abs(gust) * 30));
          break;
        }
        case "ocean": {
          const t = i / sr;
          swell = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 7.5 + ch * 0.4);
          const p = pinkSample(pink, w);
          lp += (0.03 + 0.25 * swell * swell) * (p - lp);
          v = lp * 3.2 * (0.15 + 0.85 * swell * swell);
          break;
        }
        case "cafe": {
          const p = pinkSample(pink, w);
          lp += 0.18 * (p - lp);
          lp2 += 0.03 * (lp - lp2);
          bp = lp - lp2;
          const mod = 0.6 + 0.4 * Math.sin(i / sr * 2 * Math.PI * 3.7 + ch) * Math.sin(i / sr * 2 * Math.PI * 0.23);
          v = bp * 3.0 * mod;
          if (Math.random() < 0.00002) v += 0.5 * Math.sin(i * 0.9);
          break;
        }
        case "library": {
          const b = brownSample(brown, w);
          lp += 0.05 * (b - lp);
          v = lp * 1.6;
          if (Math.random() < 0.000012) v += (Math.random() * 2 - 1) * 0.25;
          break;
        }
        default: v = 0;
      }
      d[i] = v;
    }
    // crossfade loop seam to avoid clicks
    const fade = Math.floor(sr * 0.25);
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      d[i] = d[i] * g + d[len - fade + i] * (1 - g);
    }
  }
  return buf;
}

export class ConsoleEngine {
  constructor() {
    this.ctx = null;
    this.strips = {};
    this.buffers = {};
    this.playing = false;
    this.sessionGain = 1;
  }

  ensure() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.session = ctx.createGain();
    this.session.gain.value = 1;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    this.meterL = ctx.createAnalyser(); this.meterL.fftSize = 1024;
    this.meterR = ctx.createAnalyser(); this.meterR.fftSize = 1024;
    const splitter = ctx.createChannelSplitter(2);
    this.master.connect(this.session);
    this.session.connect(this.analyser);
    this.analyser.connect(splitter);
    splitter.connect(this.meterL, 0);
    splitter.connect(this.meterR, 1);
    this.analyser.connect(ctx.destination);
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeL = new Float32Array(this.meterL.fftSize);
    this.timeR = new Float32Array(this.meterR.fftSize);

    for (const id of CHANNEL_IDS) {
      const hpf = ctx.createBiquadFilter(); hpf.type = "highpass"; hpf.frequency.value = 20; hpf.Q.value = 0.707;
      const lpf = ctx.createBiquadFilter(); lpf.type = "lowpass"; lpf.frequency.value = 20000; lpf.Q.value = 0.707;
      const eq = ctx.createBiquadFilter(); eq.type = "peaking"; eq.frequency.value = 1000; eq.Q.value = 1; eq.gain.value = 0;
      const gain = ctx.createGain(); gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      hpf.connect(lpf); lpf.connect(eq); eq.connect(gain); gain.connect(pan); pan.connect(this.master);
      const strip = { hpf, lpf, eq, gain, pan, source: null };
      if (id === "binaural") {
        const merger = ctx.createChannelMerger(2);
        const ol = ctx.createOscillator(), or = ctx.createOscillator();
        ol.type = "sine"; or.type = "sine";
        ol.frequency.value = 200; or.frequency.value = 210;
        const gl = ctx.createGain(), gr = ctx.createGain();
        gl.gain.value = 0.5; gr.gain.value = 0.5;
        ol.connect(gl); or.connect(gr);
        gl.connect(merger, 0, 0); gr.connect(merger, 0, 1);
        merger.connect(hpf);
        ol.start(); or.start();
        strip.oscL = ol; strip.oscR = or;
      }
      this.strips[id] = strip;
    }
  }

  startSources() {
    const ctx = this.ctx;
    for (const id of CHANNEL_IDS) {
      const s = this.strips[id];
      if (id === "binaural" || s.source) continue;
      if (!this.buffers[id]) this.buffers[id] = makeNoiseBuffer(ctx, id);
      const src = ctx.createBufferSource();
      src.buffer = this.buffers[id];
      src.loop = true;
      src.loopStart = 0.25;
      src.connect(s.hpf);
      src.start(0, Math.random() * (LOOP_SECONDS - 1));
      s.source = src;
    }
  }

  async play() {
    this.ensure();
    if (this.ctx.state === "suspended") await this.ctx.resume();
    this.startSources();
    this.playing = true;
  }

  stop() { this.playing = false; }

  /** Apply mix: faders, pan, mute/solo, filters, master. */
  apply(mix, allowed) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const gains = effectiveGains(mix);
    for (const id of CHANNEL_IDS) {
      const c = mix.channels[id], s = this.strips[id];
      const allowedCh = !allowed || allowed.includes(id);
      s.gain.gain.setTargetAtTime(this.playing && allowedCh ? gains[id] : 0, t, 0.04);
      s.pan.pan.setTargetAtTime(c.pan, t, 0.03);
      s.hpf.frequency.setTargetAtTime(c.hpf, t, 0.03);
      s.lpf.frequency.setTargetAtTime(c.lpf, t, 0.03);
      s.eq.frequency.setTargetAtTime(c.eqFreq, t, 0.03);
      s.eq.gain.setTargetAtTime(c.eqGain, t, 0.03);
      s.eq.Q.setTargetAtTime(c.eqQ, t, 0.03);
    }
    const b = mix.binaural;
    this.strips.binaural.oscL.frequency.setTargetAtTime(b.carrier, t, 0.05);
    this.strips.binaural.oscR.frequency.setTargetAtTime(b.carrier + b.beat, t, 0.05);
    this.master.gain.setTargetAtTime(Math.pow(mix.master, 1.4), t, 0.04);
  }

  setSessionGain(g) {
    if (!this.ctx) return;
    this.session.gain.setTargetAtTime(g, this.ctx.currentTime, 0.08);
  }

  spectrum() {
    if (!this.analyser) return null;
    this.analyser.getByteFrequencyData(this.freq);
    return this.freq;
  }

  levels() {
    if (!this.meterL) return { l: 0, r: 0, peakL: 0, peakR: 0 };
    this.meterL.getFloatTimeDomainData(this.timeL);
    this.meterR.getFloatTimeDomainData(this.timeR);
    const rms = (a) => { let s = 0, p = 0; for (let i = 0; i < a.length; i++) { s += a[i] * a[i]; p = Math.max(p, Math.abs(a[i])); } return [Math.sqrt(s / a.length), p]; };
    const [l, peakL] = rms(this.timeL), [r, peakR] = rms(this.timeR);
    return { l, r, peakL, peakR };
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 48000; }
  get fftSize() { return this.analyser ? this.analyser.fftSize : 2048; }
}
