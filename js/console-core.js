// Acoustic Focus & Ambient Sound Engineering Console - mix model (pure ES module, no DOM/audio).
// Shared by the web console and the Node test suite.

export const CHANNELS = [
  { id: "white", name: "White noise", group: "Noise generators", free: true, desc: "Flat spectrum, equal power per hertz." },
  { id: "pink", name: "Pink noise", group: "Noise generators", free: true, desc: "−3 dB/octave spectrum (Paul Kellet filter)." },
  { id: "brown", name: "Brown noise", group: "Noise generators", free: true, desc: "−6 dB/octave spectrum, deep and smooth." },
  { id: "rain", name: "Rain", group: "Environments", free: true, desc: "Steady rainfall with droplet transients." },
  { id: "thunder", name: "Thunder", group: "Environments", free: false, desc: "Distant low-frequency thunder rolls." },
  { id: "wind", name: "Wind", group: "Environments", free: false, desc: "Band-passed gusts with slow modulation." },
  { id: "ocean", name: "Ocean surf", group: "Environments", free: false, desc: "Swells of filtered noise with wave rhythm." },
  { id: "cafe", name: "Café murmur", group: "Environments", free: false, desc: "Speech-band murmur with occasional clinks." },
  { id: "library", name: "Library room tone", group: "Environments", free: false, desc: "Quiet room tone with soft page-like rustles." },
  { id: "binaural", name: "Binaural focus", group: "Focus tones", free: false, desc: "Split tones for headphone listening (beat = right − left)." },
];
export const CHANNEL_IDS = CHANNELS.map((c) => c.id);
export const FREE_CHANNELS = CHANNELS.filter((c) => c.free).map((c) => c.id);

export const SCENES = [
  { id: "deep-focus", name: "Deep focus", free: true, levels: { brown: 0.55, pink: 0.2, rain: 0.25 } },
  { id: "rainy-window", name: "Rainy window", free: true, levels: { rain: 0.7, brown: 0.2 } },
  { id: "pink-calm", name: "Pink calm", free: true, levels: { pink: 0.6 } },
  { id: "thunderstorm", name: "Distant thunderstorm", free: false, levels: { rain: 0.6, thunder: 0.45, wind: 0.2 } },
  { id: "ocean-night", name: "Night ocean", free: false, levels: { ocean: 0.7, wind: 0.2 } },
  { id: "cafe-study", name: "Café study", free: false, levels: { cafe: 0.6, brown: 0.15 } },
  { id: "library-quiet", name: "Library quiet", free: false, levels: { library: 0.6, pink: 0.1 } },
  { id: "binaural-alpha", name: "Binaural alpha (10 Hz)", free: false, levels: { binaural: 0.35, brown: 0.35 }, binaural: { carrier: 200, beat: 10 } },
];

export const DEFAULT_CHANNEL = { level: 0, pan: 0, mute: false, solo: false, hpf: 20, lpf: 20000, eqFreq: 1000, eqGain: 0, eqQ: 1 };

export const DEFAULT_SESSION = { focusMin: 25, shortBreakMin: 5, longBreakMin: 15, cycles: 4, fadeInSec: 3, fadeOutSec: 5, autoSound: true };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const numOr = (v, fb) => { const n = Number(v); return Number.isFinite(n) ? n : fb; };

export function defaultMix() {
  const channels = {};
  for (const c of CHANNELS) channels[c.id] = { ...DEFAULT_CHANNEL };
  return { master: 0.8, channels, binaural: { carrier: 200, beat: 10 } };
}

/** Sanitize any mix-like object (imported JSON, stored scenes) into a valid mix. */
export function normalizeMix(input) {
  const m = defaultMix();
  const s = input && typeof input === "object" ? input : {};
  m.master = clamp(numOr(s.master, m.master), 0, 1);
  const ch = s.channels && typeof s.channels === "object" ? s.channels : {};
  for (const c of CHANNELS) {
    const src = ch[c.id] && typeof ch[c.id] === "object" ? ch[c.id] : {};
    m.channels[c.id] = {
      level: clamp(numOr(src.level, 0), 0, 1),
      pan: clamp(numOr(src.pan, 0), -1, 1),
      mute: src.mute === true,
      solo: src.solo === true,
      hpf: clamp(numOr(src.hpf, 20), 20, 2000),
      lpf: clamp(numOr(src.lpf, 20000), 200, 20000),
      eqFreq: clamp(numOr(src.eqFreq, 1000), 40, 16000),
      eqGain: clamp(numOr(src.eqGain, 0), -18, 18),
      eqQ: clamp(numOr(src.eqQ, 1), 0.1, 12),
    };
  }
  const b = s.binaural && typeof s.binaural === "object" ? s.binaural : {};
  m.binaural = { carrier: clamp(numOr(b.carrier, 200), 80, 900), beat: clamp(numOr(b.beat, 10), 0.5, 40) };
  return m;
}

export function mixFromScene(scene) {
  const m = defaultMix();
  for (const [id, lvl] of Object.entries(scene.levels || {})) if (m.channels[id]) m.channels[id].level = clamp(lvl, 0, 1);
  if (scene.binaural) m.binaural = { ...m.binaural, ...scene.binaural };
  return m;
}

/** Effective linear gain per channel after fader, mute and solo logic. */
export function effectiveGains(mix) {
  const anySolo = CHANNEL_IDS.some((id) => mix.channels[id].solo);
  const out = {};
  for (const id of CHANNEL_IDS) {
    const c = mix.channels[id];
    const audible = !c.mute && (!anySolo || c.solo);
    // audio taper: perceptual fader curve
    out[id] = audible ? Math.pow(c.level, 1.6) : 0;
  }
  return out;
}

/** Session envelope gain (0..1) at elapsed seconds within a phase of given length. */
export function fadeEnvelope(elapsed, duration, fadeIn, fadeOut) {
  if (elapsed <= 0) return fadeIn > 0 ? 0 : 1;
  let g = 1;
  if (fadeIn > 0 && elapsed < fadeIn) g = Math.min(g, elapsed / fadeIn);
  const remaining = duration - elapsed;
  if (fadeOut > 0 && remaining < fadeOut) g = Math.min(g, Math.max(0, remaining / fadeOut));
  return clamp(g, 0, 1);
}

export function normalizeSession(input) {
  const d = DEFAULT_SESSION;
  const s = input && typeof input === "object" ? input : {};
  return {
    focusMin: clamp(numOr(s.focusMin, d.focusMin), 1, 180),
    shortBreakMin: clamp(numOr(s.shortBreakMin, d.shortBreakMin), 1, 60),
    longBreakMin: clamp(numOr(s.longBreakMin, d.longBreakMin), 1, 90),
    cycles: Math.round(clamp(numOr(s.cycles, d.cycles), 1, 12)),
    fadeInSec: clamp(numOr(s.fadeInSec, d.fadeInSec), 0, 30),
    fadeOutSec: clamp(numOr(s.fadeOutSec, d.fadeOutSec), 0, 30),
    autoSound: s.autoSound !== false,
  };
}

export function createSession(settings) {
  const s = normalizeSession(settings);
  return { settings: s, phase: "focus", cycle: 1, remaining: s.focusMin * 60, running: false, completedFocus: 0 };
}
export function phaseDuration(session) {
  const s = session.settings;
  return (session.phase === "focus" ? s.focusMin : session.phase === "short" ? s.shortBreakMin : s.longBreakMin) * 60;
}
/** Advance the session clock by dt seconds; returns list of phase transitions. */
export function tickSession(session, dt) {
  const events = [];
  if (!session.running) return events;
  session.remaining -= dt;
  let guard = 0;
  while (session.remaining <= 0 && guard++ < 10) {
    const overshoot = -session.remaining;
    if (session.phase === "focus") {
      session.completedFocus++;
      const long = session.cycle >= session.settings.cycles;
      session.phase = long ? "long" : "short";
      events.push({ from: "focus", to: session.phase });
    } else {
      if (session.phase === "long") session.cycle = 1; else session.cycle++;
      events.push({ from: session.phase, to: "focus" });
      session.phase = "focus";
    }
    session.remaining = phaseDuration(session) - overshoot;
  }
  return events;
}
export function skipPhase(session) {
  session.remaining = 0.0001;
  const was = session.running; session.running = true;
  const ev = tickSession(session, 0.0001);
  session.running = was;
  return ev;
}
export const PHASE_LABEL = { focus: "Focus", short: "Short break", long: "Long break" };
export function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

/** Equal-loudness-ish master meter conversion: linear amplitude to dBFS. */
export const toDb = (amp) => (amp <= 1e-6 ? -120 : 20 * Math.log10(amp));

export function exportPresetJson(name, mix, session) {
  return JSON.stringify({ format: "clayfolks-soundscape-scene", version: 1, name, mix: normalizeMix(mix), session: normalizeSession(session) }, null, 2) + "\n";
}
export function importPresetJson(text) {
  const j = JSON.parse(text);
  const src = j && typeof j === "object" ? j : {};
  const mix = normalizeMix(src.mix || src);
  return { name: typeof src.name === "string" && src.name.trim() ? src.name.trim().slice(0, 48) : "Imported scene", mix, session: src.session ? normalizeSession(src.session) : null };
}

/* ---------- DSP reference implementations (used for tests and offline analysis) ---------- */
/** Paul Kellet refined pink noise filter state. */
export function createPink() { return { b0: 0, b1: 0, b2: 0, b3: 0, b4: 0, b5: 0, b6: 0 }; }
export function pinkSample(st, white) {
  st.b0 = 0.99886 * st.b0 + white * 0.0555179;
  st.b1 = 0.99332 * st.b1 + white * 0.0750759;
  st.b2 = 0.969 * st.b2 + white * 0.153852;
  st.b3 = 0.8665 * st.b3 + white * 0.3104856;
  st.b4 = 0.55 * st.b4 + white * 0.5329522;
  st.b5 = -0.7616 * st.b5 - white * 0.016898;
  const pink = st.b0 + st.b1 + st.b2 + st.b3 + st.b4 + st.b5 + st.b6 + white * 0.5362;
  st.b6 = white * 0.115926;
  return pink * 0.11;
}
export function brownSample(st, white) {
  st.last = (st.last + 0.02 * white) / 1.02;
  return st.last * 3.5;
}
/** Slope of a power spectrum in dB per octave via least squares over log frequency. */
export function spectralSlope(power, sampleRate, fLo = 100, fHi = 8000) {
  const n = (power.length - 1) * 2;
  const xs = [], ys = [];
  for (let k = 1; k < power.length; k++) {
    const f = (k * sampleRate) / n;
    if (f < fLo || f > fHi || power[k] <= 0) continue;
    xs.push(Math.log2(f)); ys.push(10 * Math.log10(power[k]));
  }
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return num / den;
}
