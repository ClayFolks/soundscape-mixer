// Mix model, session timer and DSP tests for the Acoustic Focus & Ambient Sound Engineering Console.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../web/js/console-core.js";

test("scene mixes normalize and clamp channel parameters", () => {
  const m = C.mixFromScene(C.SCENES[0]);
  assert.equal(m.channels.brown.level, 0.55);
  const n = C.normalizeMix({ master: 4, channels: { rain: { level: -1, pan: 3, hpf: 1, lpf: 99999, eqGain: 40 } } });
  assert.equal(n.master, 1);
  assert.equal(n.channels.rain.level, 0);
  assert.equal(n.channels.rain.pan, 1);
  assert.equal(n.channels.rain.hpf, 20);
  assert.equal(n.channels.rain.lpf, 20000);
  assert.equal(n.channels.rain.eqGain, 18);
  assert.equal(Object.keys(n.channels).length, 10);
});

test("mute and solo determine effective channel gains", () => {
  const m = C.defaultMix();
  m.channels.rain.level = 1; m.channels.brown.level = 1; m.channels.pink.level = 0.5;
  m.channels.rain.mute = true;
  let g = C.effectiveGains(m);
  assert.equal(g.rain, 0);
  assert.equal(g.brown, 1);
  m.channels.pink.solo = true;
  g = C.effectiveGains(m);
  assert.equal(g.brown, 0);
  assert.ok(g.pink > 0 && g.pink < 0.5);
  m.channels.pink.mute = true;
  assert.equal(C.effectiveGains(m).pink, 0);
});

test("fade envelope ramps in and out", () => {
  assert.equal(C.fadeEnvelope(0, 1500, 3, 5), 0);
  assert.ok(Math.abs(C.fadeEnvelope(1.5, 1500, 3, 5) - 0.5) < 1e-9);
  assert.equal(C.fadeEnvelope(100, 1500, 3, 5), 1);
  assert.ok(Math.abs(C.fadeEnvelope(1498, 1500, 3, 5) - 0.4) < 1e-9);
  assert.equal(C.fadeEnvelope(1500, 1500, 3, 5), 0);
});

test("session timer cycles focus, short breaks and a long break", () => {
  const s = C.createSession({ focusMin: 25, shortBreakMin: 5, longBreakMin: 15, cycles: 2 });
  s.running = true;
  let ev = C.tickSession(s, 25 * 60);
  assert.deepEqual(ev, [{ from: "focus", to: "short" }]);
  assert.equal(s.remaining, 5 * 60);
  C.tickSession(s, 5 * 60);
  assert.equal(s.phase, "focus");
  assert.equal(s.cycle, 2);
  ev = C.tickSession(s, 25 * 60);
  assert.deepEqual(ev, [{ from: "focus", to: "long" }]);
  C.tickSession(s, 15 * 60);
  assert.equal(s.phase, "focus");
  assert.equal(s.cycle, 1);
  assert.equal(s.completedFocus, 2);
  assert.equal(C.formatClock(s.remaining), "25:00");
});

test("scene JSON export and import round-trip", () => {
  const m = C.mixFromScene(C.SCENES[3]);
  m.channels.rain.pan = -0.4;
  const text = C.exportPresetJson("Storm", m, { focusMin: 50 });
  const back = C.importPresetJson(text);
  assert.equal(back.name, "Storm");
  assert.equal(back.mix.channels.rain.pan, -0.4);
  assert.equal(back.mix.channels.thunder.level, 0.45);
  assert.equal(back.session.focusMin, 50);
});

function fftPower(x) {
  const n = x.length;
  const re = Float64Array.from(x), im = new Float64Array(n);
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi, vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
      const ur = re[i + k], ui = im[i + k];
      re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
    }
  }
  const p = new Float64Array(n / 2 + 1);
  for (let k = 0; k <= n / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
  return p;
}

test("noise generators have white (~0), pink (~-3) and brown (~-6 dB/octave) spectra", () => {
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  const N = 1 << 14, sr = 48000;
  const avg = (gen) => {
    const acc = new Float64Array(N / 2 + 1);
    for (let r = 0; r < 16; r++) {
      const x = new Float64Array(N);
      for (let i = 0; i < N; i++) x[i] = gen();
      const p = fftPower(x);
      for (let k = 0; k < p.length; k++) acc[k] += p[k];
    }
    return acc;
  };
  const pink = C.createPink(), brown = { last: 0 };
  const sw = C.spectralSlope(avg(rnd), sr);
  const sp = C.spectralSlope(avg(() => C.pinkSample(pink, rnd())), sr);
  const sb = C.spectralSlope(avg(() => C.brownSample(brown, rnd())), sr);
  assert.ok(Math.abs(sw) < 0.4, "white slope " + sw);
  assert.ok(Math.abs(sp + 3) < 0.6, "pink slope " + sp);
  assert.ok(Math.abs(sb + 6) < 0.8, "brown slope " + sb);
});
