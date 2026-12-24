// Soundscape Mixer shared logic: mix state, URL-hash share links, and the Pomodoro timer.
// Pure functions with no DOM or Web Audio dependencies, so the same file runs in the browser,
// in the Node REST API, and (as a synced copy) in the React Native app.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function toPercent(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(clamp(n, 0, 100));
}

/** Returns a full mix object { soundId: { on, volume, tone } } with every sound present. */
export function emptyMix(sounds) {
  const mix = {};
  for (const s of sounds) {
    mix[s.id] = { on: false, volume: s.defaults.volume, tone: s.defaults.tone };
  }
  return mix;
}

/** Builds a mix from a preset's partial "mix" map (listed sounds are switched on). */
export function mixFromPreset(preset, sounds) {
  const mix = emptyMix(sounds);
  for (const [id, cfg] of Object.entries((preset && preset.mix) || {})) {
    if (!mix[id]) continue;
    mix[id] = {
      on: true,
      volume: toPercent(cfg.volume, mix[id].volume),
      tone: toPercent(cfg.tone, mix[id].tone),
    };
  }
  return mix;
}

export function activeSounds(mix) {
  return Object.keys(mix).filter((id) => mix[id].on && mix[id].volume > 0);
}

/**
 * Encodes a mix as a compact URL hash, e.g.
 *   #mix=rain.62.50_cafe.48.45&preset=rainy-cafe
 * Only active sounds are included. Returns "" for a silent mix.
 */
export function encodeMix(mix, presetId) {
  const parts = activeSounds(mix).map((id) => [id, mix[id].volume, mix[id].tone].join("."));
  if (!parts.length) return "";
  let hash = "#mix=" + parts.join("_");
  if (presetId) hash += "&preset=" + encodeURIComponent(presetId);
  return hash;
}

/**
 * Parses a URL hash produced by encodeMix. Unknown sounds and malformed parts are ignored,
 * numbers are clamped to 0-100. Returns null when the hash carries no usable mix.
 */
export function decodeMix(hash, sounds) {
  if (!hash || typeof hash !== "string") return null;
  const raw = hash.replace(/^#/, "");
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const mixPart = params.get("mix");
  if (!mixPart) return null;
  const known = new Map(sounds.map((s) => [s.id, s]));
  const mix = emptyMix(sounds);
  let found = 0;
  for (const chunk of mixPart.split("_")) {
    const [id, vol, tone] = chunk.split(".");
    const s = known.get(id);
    if (!s) continue;
    mix[id] = {
      on: true,
      volume: toPercent(vol, s.defaults.volume),
      tone: toPercent(tone, s.defaults.tone),
    };
    found++;
  }
  if (!found) return null;
  const preset = params.get("preset");
  return { mix, presetId: preset || null };
}

/** Perceptual-ish gain curve: slider 0-100 -> linear gain 0-1. */
export function volumeToGain(volume) {
  const v = toPercent(volume) / 100;
  return v * v;
}

/** Maps a 0-100 tone slider to a filter frequency (exponential, perceptually even). */
export function toneToFrequency(tone, filter) {
  const t = toPercent(tone, 50) / 100;
  const lo = filter.minHz;
  const hi = filter.maxHz;
  return Math.round(lo * Math.pow(hi / lo, t));
}

/** Human summary such as "Rain 62% · Café Murmur 48%". */
export function describeMix(mix, sounds) {
  const byId = new Map(sounds.map((s) => [s.id, s]));
  const ids = activeSounds(mix);
  if (!ids.length) return "Silent";
  return ids
    .sort((a, b) => mix[b].volume - mix[a].volume)
    .map((id) => (byId.get(id) ? byId.get(id).name : id) + " " + mix[id].volume + "%")
    .join(" · ");
}

/** Relative loudness share of each active sound, for the mix balance bar. */
export function mixBalance(mix) {
  const ids = activeSounds(mix);
  const total = ids.reduce((sum, id) => sum + volumeToGain(mix[id].volume), 0);
  return ids.map((id) => ({
    id,
    share: total > 0 ? volumeToGain(mix[id].volume) / total : 0,
  }));
}

// ---------------------------------------------------------------- Pomodoro

export function createTimer(timerData, durations) {
  const d = {};
  for (const m of timerData.modes) d[m.id] = m.minutes;
  Object.assign(d, durations || {});
  return {
    mode: "focus",
    durations: d,
    remaining: d.focus * 60,
    running: false,
    completedFocus: 0,
    longBreakEvery: timerData.longBreakEvery || 4,
  };
}

export function setMode(timer, mode) {
  if (!(mode in timer.durations)) return timer;
  return { ...timer, mode, remaining: timer.durations[mode] * 60, running: false };
}

export function setDuration(timer, mode, minutes, limits) {
  const lim = limits || { minMinutes: 1, maxMinutes: 90 };
  const m = Math.round(clamp(Number(minutes) || lim.minMinutes, lim.minMinutes, lim.maxMinutes));
  const durations = { ...timer.durations, [mode]: m };
  const next = { ...timer, durations };
  if (timer.mode === mode && !timer.running) next.remaining = m * 60;
  return next;
}

export function resetTimer(timer) {
  return { ...timer, remaining: timer.durations[timer.mode] * 60, running: false };
}

/** Advances the timer by `seconds`. Returns { timer, finished } where finished is the mode that ended. */
export function tickTimer(timer, seconds = 1) {
  if (!timer.running) return { timer, finished: null };
  const remaining = timer.remaining - seconds;
  if (remaining > 0) return { timer: { ...timer, remaining }, finished: null };
  const finished = timer.mode;
  let completedFocus = timer.completedFocus;
  let mode;
  if (finished === "focus") {
    completedFocus += 1;
    mode = completedFocus % timer.longBreakEvery === 0 ? "long-break" : "short-break";
  } else {
    mode = "focus";
  }
  return {
    timer: { ...timer, mode, completedFocus, remaining: timer.durations[mode] * 60, running: false },
    finished,
  };
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  return String(m).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

export function timerProgress(timer) {
  const total = timer.durations[timer.mode] * 60;
  return total > 0 ? clamp(1 - timer.remaining / total, 0, 1) : 0;
}

export function interpolateMixes(fromLevels, toLevels, t) {
  const clamped = Math.max(0, Math.min(1, Number(t) || 0));
  const keys = new Set([...Object.keys(fromLevels || {}), ...Object.keys(toLevels || {})]);
  const out = {};
  for (const k of keys) {
    const a = Number((fromLevels && fromLevels[k]) || 0);
    const b = Number((toLevels && toLevels[k]) || 0);
    out[k] = Math.round(a + (b - a) * clamped);
  }
  return out;
}

export function exportMixJson(name, levels, master) {
  return JSON.stringify({
    app: "soundscape-mixer",
    name: String(name || "Custom Mix"),
    master: Math.max(0, Math.min(100, Math.round(Number(master) || 80))),
    levels: levels || {},
    exportedAt: new Date().toISOString(),
  }, null, 2);
}
