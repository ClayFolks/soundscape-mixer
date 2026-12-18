import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRaw = (p) => readFileSync(path.join(root, p), "utf8");
const read = (p) => JSON.parse(readRaw(p));
const sounds = read("data/sounds.json");
const presets = read("data/presets.json");
const timer = read("data/timer.json");

test("sounds.json defines the seven synthesized layers", () => {
  const ids = sounds.map((s) => s.id);
  assert.deepEqual(ids.sort(), ["brown", "cafe", "fireplace", "ocean", "pink", "rain", "vinyl"]);
  for (const s of sounds) {
    assert.ok(s.name && s.icon && s.description && s.synthesis, s.id);
    assert.match(s.color, /^#[0-9a-f]{6}$/i);
    assert.ok(["lowpass", "highpass", "bandpass"].includes(s.filter.type), s.id);
    assert.ok(s.filter.minHz > 0 && s.filter.maxHz > s.filter.minHz, s.id);
    for (const k of ["volume", "tone"]) assert.ok(s.defaults[k] >= 0 && s.defaults[k] <= 100, s.id + " " + k);
  }
});

test("presets.json has 6+ presets that reference known sounds with valid levels", () => {
  assert.ok(presets.length >= 6);
  const ids = new Set(sounds.map((s) => s.id));
  const seen = new Set();
  for (const p of presets) {
    assert.ok(!seen.has(p.id), "duplicate " + p.id);
    seen.add(p.id);
    assert.match(p.id, /^[a-z0-9-]+$/);
    assert.ok(p.name && p.description && p.icon);
    assert.ok(Array.isArray(p.tags) && p.tags.length);
    const layers = Object.entries(p.mix);
    assert.ok(layers.length >= 2, p.id + " should layer at least two sounds");
    for (const [id, cfg] of layers) {
      assert.ok(ids.has(id), p.id + " references unknown sound " + id);
      assert.ok(cfg.volume > 0 && cfg.volume <= 100);
      assert.ok(cfg.tone >= 0 && cfg.tone <= 100);
    }
  }
});

test("timer.json has focus, short break, and long break modes", () => {
  assert.deepEqual(timer.modes.map((m) => m.id), ["focus", "short-break", "long-break"]);
  assert.equal(timer.longBreakEvery, 4);
  assert.ok(timer.limits.minMinutes >= 1 && timer.limits.maxMinutes <= 180);
});

test("web/ and mobile/ data copies match the canonical data/ files", () => {
  for (const name of ["sounds", "presets", "timer"]) {
    const canon = readRaw("data/" + name + ".json");
    assert.equal(readRaw("web/data/" + name + ".json"), canon, "web " + name);
    assert.equal(readRaw("mobile/data/" + name + ".json"), canon, "mobile " + name);
  }
  assert.equal(readRaw("mobile/src/mix.js"), readRaw("web/js/mix.js"));
});

test("audio engine synthesizes every sound and uses no audio files", () => {
  const src = readRaw("web/js/audio.js");
  for (const s of sounds) assert.ok(src.includes('"' + s.id + '"') || s.id === "pink", "engine handles " + s.id);
  assert.ok(!/\.(mp3|ogg|wav|m4a)\b/i.test(src), "no audio files");
  assert.ok(src.includes("createBuffer"), "noise buffers are generated");
});
