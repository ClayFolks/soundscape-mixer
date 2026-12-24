import { interpolateMixes, exportMixJson } from "../web/js/mix.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  activeSounds,
  createTimer,
  decodeMix,
  describeMix,
  emptyMix,
  encodeMix,
  formatClock,
  mixBalance,
  mixFromPreset,
  resetTimer,
  setDuration,
  setMode,
  tickTimer,
  timerProgress,
  toneToFrequency,
  volumeToGain,
} from "../web/js/mix.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(readFileSync(path.join(root, p), "utf8"));
const sounds = read("data/sounds.json");
const presets = read("data/presets.json");
const timerData = read("data/timer.json");

test("emptyMix contains every sound switched off with its defaults", () => {
  const mix = emptyMix(sounds);
  assert.equal(Object.keys(mix).length, sounds.length);
  for (const s of sounds) {
    assert.deepEqual(mix[s.id], { on: false, volume: s.defaults.volume, tone: s.defaults.tone });
  }
  assert.deepEqual(activeSounds(mix), []);
});

test("mixFromPreset switches on only the preset's layers", () => {
  const p = presets.find((x) => x.id === "rainy-cafe");
  const mix = mixFromPreset(p, sounds);
  assert.deepEqual(activeSounds(mix).sort(), ["cafe", "fireplace", "rain"]);
  assert.equal(mix.rain.volume, 62);
  assert.equal(mix.brown.on, false);
});

test("encodeMix / decodeMix round-trip every preset", () => {
  for (const p of presets) {
    const mix = mixFromPreset(p, sounds);
    const hash = encodeMix(mix, p.id);
    assert.match(hash, /^#mix=/);
    const decoded = decodeMix(hash, sounds);
    assert.ok(decoded, p.id);
    assert.equal(decoded.presetId, p.id);
    assert.deepEqual(decoded.mix, mix, p.id);
  }
});

test("decodeMix ignores unknown sounds, clamps values, and rejects junk", () => {
  const d = decodeMix("#mix=rain.150.-4_unicorn.50.50_ocean.x.30", sounds);
  assert.equal(d.mix.rain.volume, 100);
  assert.equal(d.mix.rain.tone, 0);
  assert.equal(d.mix.unicorn, undefined);
  assert.equal(d.mix.ocean.volume, sounds.find((s) => s.id === "ocean").defaults.volume);
  assert.equal(decodeMix("#mix=unicorn.1.1", sounds), null);
  assert.equal(decodeMix("#foo=bar", sounds), null);
  assert.equal(decodeMix("", sounds), null);
  assert.equal(encodeMix(emptyMix(sounds)), "");
});

test("decodeMix accepts a full URL and preset names are URI safe", () => {
  const d = decodeMix("#mix=vinyl.40.50&preset=lofi-study", sounds);
  assert.equal(d.presetId, "lofi-study");
  assert.equal(d.mix.vinyl.on, true);
});

test("volume and tone mappings are monotonic and bounded", () => {
  assert.equal(volumeToGain(0), 0);
  assert.equal(volumeToGain(100), 1);
  assert.ok(volumeToGain(50) < 0.5);
  for (const s of sounds) {
    assert.equal(toneToFrequency(0, s.filter), s.filter.minHz);
    assert.equal(toneToFrequency(100, s.filter), s.filter.maxHz);
    assert.ok(toneToFrequency(70, s.filter) > toneToFrequency(30, s.filter));
  }
});

test("describeMix and mixBalance summarize active layers", () => {
  const mix = mixFromPreset(presets.find((p) => p.id === "deep-focus"), sounds);
  assert.equal(describeMix(mix, sounds), "Brown Noise 70% · Rain 28%");
  const bal = mixBalance(mix);
  assert.equal(bal.length, 2);
  assert.ok(Math.abs(bal.reduce((s, b) => s + b.share, 0) - 1) < 1e-9);
  assert.equal(describeMix(emptyMix(sounds), sounds), "Silent");
});

test("pomodoro cycles focus -> short break, with a long break every 4th session", () => {
  let t = createTimer(timerData);
  assert.equal(formatClock(t.remaining), "25:00");
  const sequence = [];
  for (let i = 0; i < 8; i++) {
    t = { ...t, running: true };
    let res = tickTimer(t, t.remaining - 1);
    assert.equal(res.finished, null);
    res = tickTimer(res.timer, 1);
    sequence.push(res.finished + "->" + res.timer.mode);
    t = res.timer;
  }
  assert.deepEqual(sequence, [
    "focus->short-break", "short-break->focus",
    "focus->short-break", "short-break->focus",
    "focus->short-break", "short-break->focus",
    "focus->long-break", "long-break->focus",
  ]);
  assert.equal(t.completedFocus, 4);
});

test("timer modes, durations, reset, and progress", () => {
  let t = createTimer(timerData);
  t = setMode(t, "short-break");
  assert.equal(t.remaining, 300);
  t = setDuration(t, "short-break", 500, timerData.limits);
  assert.equal(t.durations["short-break"], 90);
  assert.equal(t.remaining, 90 * 60);
  t = { ...t, running: true, remaining: 100 };
  assert.ok(timerProgress(t) > 0.9);
  t = resetTimer(t);
  assert.equal(t.running, false);
  assert.equal(t.remaining, 90 * 60);
  assert.equal(formatClock(65.2), "01:06");
  const paused = tickTimer({ ...t, running: false }, 10);
  assert.equal(paused.timer.remaining, t.remaining);
});

test("interpolateMixes smoothly morphs between two mixes and exportMixJson formats JSON", () => {
  const mid = interpolateMixes({ rain: 0, fire: 100 }, { rain: 80, fire: 20 }, 0.5);
  assert.equal(mid.rain, 40);
  assert.equal(mid.fire, 60);
  const json = JSON.parse(exportMixJson("Focus", mid, 75));
  assert.equal(json.app, "soundscape-mixer");
  assert.equal(json.master, 75);
});
