import { exportMixJson } from "./mix.js";
// Made by Farbod Yekta.
// Soundscape Mixer web app: layers, presets, master visualizer, Pomodoro timer, and share links.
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
} from "./mix.js";
import { SoundscapeEngine } from "./audio.js";

/* ---------- Free vs Pro ----------
 * Free: Rain and Brown noise layers with volume sliders, Deep Focus preset, Storm Shelter preset (play only),
 *       master volume, play/pause.
 * Pro (license key): Fireplace, Ocean Surf, Café Murmur, Vinyl Hiss and Pink Noise, per-layer tone controls,
 *       master visualizer, the other 6 presets, shareable mix links, saved mixes, Pomodoro timer, sleep timer.
 */
const FREE_LAYERS = new Set(["rain", "brown"]);
const FREE_PRESETS = new Set(["deep-focus", "storm-shelter"]);
const gate = window.ClayFolksGate;
let pro = null;
let presetFull = false; // a free-to-play preset is loaded untouched, so its Pro layers may play
let fullMix = null; // mix as a Pro user would see it, kept while free so unlocking restores it
let fullPresetId = null;
function isPro() { return !!(pro && pro.isUnlocked()); }
function unlock(feature) { if (pro) pro.requirePro(feature); }
function pill() { return gate ? " " + gate.pill : " 🔒 Pro"; }

const $ = (sel) => document.querySelector(sel);
const STORE = {
  mix: "soundscape-mixer:mix",
  saved: "soundscape-mixer:saved",
  master: "soundscape-mixer:master",
  sessions: "soundscape-mixer:sessions",
  durations: "soundscape-mixer:durations",
};

const state = {
  sounds: [],
  presets: [],
  timerData: null,
  mix: {},
  presetId: null,
  master: 80,
  engine: null,
  timer: null,
  timerHandle: null,
  saved: [],
  sessionsToday: 0,
  sleepEnd: 0,
  sleepHandle: null,
};

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

let toastHandle;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastHandle);
  toastHandle = setTimeout(() => el.classList.remove("show"), 2200);
}

async function fetchJSON(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(path + " " + res.status);
  return res.json();
}

async function loadData() {
  const badge = $("#data-badge");
  try {
    const health = await fetch("./api/health", { cache: "no-store" });
    if (health.ok && (health.headers.get("content-type") || "").includes("json")) {
      const [sounds, presets, timerData] = await Promise.all([
        fetchJSON("./api/sounds").then((b) => b.sounds),
        fetchJSON("./api/presets").then((b) => b.presets),
        fetchJSON("./api/timer"),
      ]);
      badge.textContent = "REST API data";
      badge.classList.add("api");
      return { sounds, presets, timerData };
    }
  } catch {}
  const [sounds, presets, timerData] = await Promise.all([
    fetchJSON("./data/sounds.json"),
    fetchJSON("./data/presets.json"),
    fetchJSON("./data/timer.json"),
  ]);
  badge.textContent = "Bundled JSON data";
  return { sounds, presets, timerData };
}

// ------------------------------------------------------------------ layers

function renderLayers() {
  const root = $("#layers");
  root.innerHTML = "";
  for (const s of state.sounds) {
    const row = document.createElement("div");
    row.className = "layer";
    row.dataset.id = s.id;
    if (!isPro() && !FREE_LAYERS.has(s.id)) {
      row.classList.add("cf-layer-locked");
      row.setAttribute("data-cf-locked", "1");
      row.setAttribute("data-cf-feature", s.name);
    }
    row.style.setProperty("--c", s.color);
    row.innerHTML = `
      <div class="layer-head">
        <span class="layer-icon" aria-hidden="true">${s.icon}</span>
        <span class="layer-name">${s.name}${!isPro() && !FREE_LAYERS.has(s.id) ? pill() : ""}<small>${s.description}</small></span>
        <label class="switch"><input type="checkbox" data-role="on" aria-label="Toggle ${s.name}"><span></span></label>
      </div>
      <div class="layer-sliders">
        <label for="vol-${s.id}">Volume</label>
        <input id="vol-${s.id}" type="range" min="0" max="100" data-role="volume">
        <output data-role="vol-out"></output>
        <label for="tone-${s.id}"${isPro() ? "" : ' data-cf-locked="1" data-cf-feature="Tone controls"'}>${s.filter.label}${isPro() ? "" : pill()}</label>
        <input id="tone-${s.id}" type="range" min="0" max="100" data-role="tone">
        <output data-role="tone-out"${isPro() ? "" : ' data-cf-locked="1" data-cf-feature="Tone controls"'}></output>
      </div>`;
    root.appendChild(row);

    row.querySelector('[data-role="on"]').addEventListener("change", (e) => {
      if (!isPro() && !FREE_LAYERS.has(s.id)) { unlock(s.name); syncLayers(); return; }
      leavePreset();
      state.mix[s.id].on = e.target.checked;
      if (e.target.checked && state.mix[s.id].volume === 0) state.mix[s.id].volume = s.defaults.volume || 50;
      state.presetId = null;
      onMixChanged();
    });
    row.querySelector('[data-role="volume"]').addEventListener("input", (e) => {
      if (!isPro() && !FREE_LAYERS.has(s.id)) { unlock(s.name); syncLayers(); return; }
      leavePreset();
      state.mix[s.id].volume = Number(e.target.value);
      if (state.mix[s.id].volume > 0 && !state.mix[s.id].on) state.mix[s.id].on = true;
      state.presetId = null;
      onMixChanged();
    });
    row.querySelector('[data-role="tone"]').addEventListener("input", (e) => {
      if (!isPro()) { unlock("Tone controls"); syncLayers(); return; }
      leavePreset();
      state.mix[s.id].tone = Number(e.target.value);
      state.presetId = null;
      onMixChanged();
    });
  }
}

function syncLayers() {
  for (const s of state.sounds) {
    const row = document.querySelector(`.layer[data-id="${s.id}"]`);
    const m = state.mix[s.id];
    row.classList.toggle("on", m.on && m.volume > 0);
    row.querySelector('[data-role="on"]').checked = m.on;
    const lockedLayer = !isPro() && !FREE_LAYERS.has(s.id);
    row.querySelector('[data-role="on"]').disabled = lockedLayer;
    const vol = row.querySelector('[data-role="volume"]');
    const tone = row.querySelector('[data-role="tone"]');
    vol.value = m.volume;
    tone.value = m.tone;
    vol.disabled = lockedLayer;
    tone.disabled = !isPro();
    vol.style.setProperty("--fill", m.volume + "%");
    tone.style.setProperty("--fill", m.tone + "%");
    row.querySelector('[data-role="vol-out"]').textContent = m.volume + "%";
    row.querySelector('[data-role="tone-out"]').textContent = m.tone + "%";
  }
}

function applyToEngine() {
  if (!state.engine || !state.engine.ctx) return;
  for (const s of state.sounds) {
    const ch = state.mix[s.id];
    if (!isPro() && !FREE_LAYERS.has(s.id) && !presetFull) state.engine.setChannel(s.id, { ...ch, on: false });
    else state.engine.setChannel(s.id, ch);
  }
}

function renderBalance() {
  const bar = $("#balance");
  bar.innerHTML = "";
  const byId = new Map(state.sounds.map((s) => [s.id, s]));
  for (const part of mixBalance(state.mix)) {
    const span = document.createElement("span");
    span.style.width = (part.share * 100).toFixed(2) + "%";
    span.style.background = byId.get(part.id).color;
    span.title = byId.get(part.id).name;
    bar.appendChild(span);
  }
  $("#mix-summary").textContent = describeMix(state.mix, state.sounds);
}

function renderPresets() {
  for (const btn of document.querySelectorAll(".preset")) {
    btn.classList.toggle("active", btn.dataset.id === state.presetId);
    const locked = !isPro() && !FREE_PRESETS.has(btn.dataset.id);
    btn.classList.toggle("cf-preset-locked", locked);
    if (locked) btn.setAttribute("data-cf-locked", "1"); else btn.removeAttribute("data-cf-locked");
    const t = btn.querySelector(".p-title");
    const has = t && t.querySelector(".cf-lock-pill");
    if (locked && t && !has) t.insertAdjacentHTML("beforeend", pill());
    if (!locked && has) has.remove();
  }
}

function updateHash() {
  const hash = encodeMix(state.mix, state.presetId);
  const url = location.pathname + location.search + hash;
  history.replaceState(null, "", url);
}

// Editing a free-to-play preset turns off its Pro layers for free users.
function leavePreset() {
  if (!isPro() && presetFull) {
    presetFull = false;
    for (const s of state.sounds) if (!FREE_LAYERS.has(s.id)) state.mix[s.id].on = false;
  }
  fullMix = null;
}

// While locked, keep the full mix in memory and show/play only what the free tier allows.
function holdFullMix() {
  if (fullMix) return;
  fullMix = JSON.parse(JSON.stringify(state.mix));
  fullPresetId = state.presetId;
}
function applyFreeView() {
  if (isPro() || presetFull) return;
  let touched = false;
  for (const s of state.sounds) if (!FREE_LAYERS.has(s.id) && state.mix[s.id] && state.mix[s.id].on) touched = true;
  if (touched || (state.presetId && !FREE_PRESETS.has(state.presetId))) {
    holdFullMix();
    for (const s of state.sounds) if (!FREE_LAYERS.has(s.id)) state.mix[s.id].on = false;
    if (state.presetId && !FREE_PRESETS.has(state.presetId)) state.presetId = null;
  }
}

function onMixChanged() {
  applyFreeView();
  syncLayers();
  renderBalance();
  renderPresets();
  applyToEngine();
  if (!fullMix || isPro()) saveJSON(STORE.mix, { mix: state.mix, presetId: state.presetId });
  else saveJSON(STORE.mix, { mix: fullMix, presetId: fullPresetId });
  updateHash();
}

function buildPresets() {
  const root = $("#presets");
  root.innerHTML = "";
  const byId = new Map(state.sounds.map((s) => [s.id, s]));
  for (const p of state.presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset";
    btn.dataset.id = p.id;
    const dots = Object.keys(p.mix).map((id) => `<i style="background:${byId.get(id) ? byId.get(id).color : "#fff"}"></i>`).join("");
    btn.innerHTML = `<span class="p-title"><span aria-hidden="true">${p.icon}</span>${p.name}</span><span class="p-desc">${p.description}</span><span class="p-dots">${dots}</span>`;
    btn.addEventListener("click", async () => {
      if (!isPro() && !FREE_PRESETS.has(p.id)) { unlock(p.name); return; }
      state.mix = mixFromPreset(p, state.sounds);
      presetFull = !isPro();
      fullMix = null;
      state.presetId = p.id;
      onMixChanged();
      if (!state.engine.playing) await startPlayback();
      toast("Loaded " + p.name);
    });
    root.appendChild(btn);
  }
}

function renderSaved() {
  const wrap = $("#saved");
  const list = $("#saved-list");
  wrap.hidden = state.saved.length === 0;
  list.innerHTML = "";
  state.saved.forEach((item, i) => {
    const li = document.createElement("li");
    const load = document.createElement("button");
    load.type = "button";
    load.textContent = "★ " + item.name;
    load.title = describeMix(item.mix, state.sounds);
    load.addEventListener("click", async () => {
      state.mix = normalizeMix(item.mix);
      state.presetId = null;
      onMixChanged();
      if (!state.engine.playing) await startPlayback();
    });
    const del = document.createElement("button");
    del.type = "button";
    del.className = "del";
    del.textContent = "✕";
    del.setAttribute("aria-label", "Delete " + item.name);
    del.addEventListener("click", () => {
      state.saved.splice(i, 1);
      saveJSON(STORE.saved, state.saved);
      renderSaved();
    });
    li.append(load, del);
    list.appendChild(li);
  });
}

function normalizeMix(raw) {
  const mix = emptyMix(state.sounds);
  for (const s of state.sounds) {
    if (raw && raw[s.id]) {
      mix[s.id] = {
        on: !!raw[s.id].on,
        volume: Math.max(0, Math.min(100, Number(raw[s.id].volume) || 0)),
        tone: Math.max(0, Math.min(100, Number(raw[s.id].tone) || 0)),
      };
    }
  }
  return mix;
}

function buildNotes() {
  const root = $("#sound-notes");
  root.innerHTML = state.sounds
    .map((s) => `<div class="note" style="--c:${s.color}"><strong>${s.icon} ${s.name}</strong><p>${s.synthesis}</p></div>`)
    .join("");
}

// ---------------------------------------------------------------- playback

async function startPlayback() {
  if (!state.engine.supported) {
    toast("Web Audio is not supported in this browser.");
    return;
  }
  await state.engine.start();
  state.engine.setMaster(state.master);
  applyToEngine();
  updatePlayButton();
}

async function stopPlayback() {
  await state.engine.stop();
  updatePlayButton();
}

function updatePlayButton() {
  const playing = state.engine && state.engine.playing;
  $("#play-toggle").setAttribute("aria-pressed", String(!!playing));
  $("#play-label").textContent = playing ? "Pause mix" : "Play mix";
  $("#play-toggle .play-icon").textContent = playing ? "❚❚" : "▶";
}

// -------------------------------------------------------------- visualizer

function startVisualizer() {
  const canvas = $("#visualizer");
  const ctx2d = canvas.getContext("2d");
  let freq = new Uint8Array(1024);
  let wave = new Uint8Array(2048);
  const stars = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.4 + 0.3, p: Math.random() * 6 }));

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }
  resize();
  window.addEventListener("resize", resize);

  function frame(t) {
    const w = canvas.width;
    const h = canvas.height;
    ctx2d.clearRect(0, 0, w, h);
    const g = ctx2d.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#0a0f26");
    g.addColorStop(1, "#141d47");
    ctx2d.fillStyle = g;
    ctx2d.fillRect(0, 0, w, h);

    const playing = state.engine && state.engine.playing;
    const active = activeSounds(state.mix);
    const energy = playing ? active.reduce((s, id) => s + state.mix[id].volume, 0) / 300 : 0;

    for (const s of stars) {
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t / 1500 + s.p));
      ctx2d.fillStyle = `rgba(200, 210, 255, ${0.25 * tw})`;
      ctx2d.beginPath();
      ctx2d.arc(s.x * w, s.y * h * 0.7, s.r * (w / 960 + 0.5), 0, Math.PI * 2);
      ctx2d.fill();
    }

    if (state.engine && state.engine.ctx) {
      if (freq.length !== state.engine.frequencyBinCount) {
        freq = new Uint8Array(state.engine.frequencyBinCount);
        wave = new Uint8Array(state.engine.frequencyBinCount * 2);
      }
      state.engine.getSpectrum(freq);
      state.engine.getWaveform(wave);
    }

    // Log-spaced spectrum bars.
    const bars = Math.max(32, Math.min(96, Math.floor(w / 14)));
    const gap = w / bars * 0.25;
    const bw = w / bars - gap;
    const maxBin = Math.floor(freq.length * 0.6);
    for (let i = 0; i < bars; i++) {
      const a = Math.floor(Math.pow(i / bars, 1.8) * maxBin);
      const b = Math.max(a + 1, Math.floor(Math.pow((i + 1) / bars, 1.8) * maxBin));
      let v = 0;
      for (let k = a; k < b; k++) v = Math.max(v, freq[k]);
      let level = playing ? v / 255 : 0;
      if (!playing || !state.engine.ctx) {
        level = 0.04 + 0.03 * Math.abs(Math.sin(t / 900 + i * 0.3));
      } else if (level < 0.02 && energy > 0) {
        level = 0.03 + 0.04 * Math.abs(Math.sin(t / 600 + i * 0.45)) * Math.min(1, energy);
      }
      const bh = Math.max(2, level * h * 0.82);
      const x = i * (bw + gap) + gap / 2;
      const grad = ctx2d.createLinearGradient(0, h, 0, h - bh);
      const hue = 200 + (i / bars) * 110;
      grad.addColorStop(0, `hsla(${hue}, 85%, 60%, 0.9)`);
      grad.addColorStop(1, `hsla(${hue + 40}, 90%, 72%, 0.95)`);
      ctx2d.fillStyle = grad;
      ctx2d.beginPath();
      ctx2d.roundRect ? ctx2d.roundRect(x, h - bh, bw, bh, bw / 2) : ctx2d.rect(x, h - bh, bw, bh);
      ctx2d.fill();
    }

    // Waveform line.
    ctx2d.lineWidth = Math.max(1.5, w / 600);
    ctx2d.strokeStyle = "rgba(255, 255, 255, 0.75)";
    ctx2d.beginPath();
    const step = Math.max(1, Math.floor(wave.length / w));
    for (let x = 0; x < w; x++) {
      const idx = Math.min(wave.length - 1, x * step);
      let v = (wave[idx] - 128) / 128;
      if (!playing) v = 0;
      const y = h * 0.42 + v * h * 0.3;
      if (x === 0) ctx2d.moveTo(x, y); else ctx2d.lineTo(x, y);
    }
    ctx2d.stroke();

    if (!playing) {
      ctx2d.fillStyle = "rgba(230, 233, 255, 0.7)";
      ctx2d.font = `${Math.round(h / 12)}px system-ui, sans-serif`;
      ctx2d.textAlign = "center";
      ctx2d.fillText(active.length ? "Press Play mix to listen" : "Choose a preset or switch on a layer", w / 2, h * 0.2);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------- timer

function buildTimerUI() {
  const tabs = $("#mode-tabs");
  tabs.innerHTML = "";
  for (const m of state.timerData.modes) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.mode = m.id;
    b.setAttribute("role", "tab");
    b.textContent = m.label;
    b.addEventListener("click", () => {
      stopTimerLoop();
      state.timer = setMode(state.timer, m.id);
      renderTimer();
    });
    tabs.appendChild(b);
  }
  const grid = $("#duration-inputs");
  grid.innerHTML = "";
  for (const m of state.timerData.modes) {
    const label = document.createElement("label");
    label.textContent = m.label + " (minutes)";
    label.htmlFor = "dur-" + m.id;
    const input = document.createElement("input");
    input.type = "number";
    input.id = "dur-" + m.id;
    input.min = state.timerData.limits.minMinutes;
    input.max = state.timerData.limits.maxMinutes;
    input.value = state.timer.durations[m.id];
    input.addEventListener("change", () => {
      state.timer = setDuration(state.timer, m.id, input.value, state.timerData.limits);
      input.value = state.timer.durations[m.id];
      saveJSON(STORE.durations, state.timer.durations);
      renderTimer();
    });
    grid.append(label, input);
  }
}

function renderTimer() {
  const t = state.timer;
  $("#timer-clock").textContent = formatClock(t.remaining);
  const mode = state.timerData.modes.find((m) => m.id === t.mode);
  $("#timer-mode").textContent = mode ? mode.label : t.mode;
  $("#timer-toggle").textContent = t.running ? "Pause" : "Start";
  for (const b of document.querySelectorAll("#mode-tabs button")) b.classList.toggle("active", b.dataset.mode === t.mode);
  const ring = $("#ring-fg");
  const c = 2 * Math.PI * 88;
  ring.style.strokeDasharray = String(c);
  ring.style.strokeDashoffset = String(c * (1 - timerProgress(t)));
  ring.style.stroke = t.mode === "focus" ? "#2dd4bf" : "#fbbf24";
  document.title = (t.running ? formatClock(t.remaining) + " · " : "") + "Soundscape Mixer — Ambient Sound & Focus Studio";

  const dots = $("#session-dots");
  dots.innerHTML = "";
  const shown = Math.max(4, Math.ceil(state.sessionsToday / 4) * 4);
  for (let i = 0; i < Math.min(shown, 16); i++) {
    const d = document.createElement("i");
    if (i < state.sessionsToday) d.className = "done";
    dots.appendChild(d);
  }
  if (state.sessionsToday > 16) dots.insertAdjacentHTML("beforeend", `<span class="muted small">+${state.sessionsToday - 16}</span>`);
}

function startTimerLoop() {
  stopTimerLoop();
  state.timer = { ...state.timer, running: true };
  let last = Date.now();
  state.timerHandle = setInterval(() => {
    const now = Date.now();
    const elapsed = (now - last) / 1000;
    last = now;
    const res = tickTimer(state.timer, elapsed);
    state.timer = res.timer;
    if (res.finished) {
      stopTimerLoop();
      onTimerFinished(res.finished);
    }
    renderTimer();
  }, 250);
  renderTimer();
}

function stopTimerLoop() {
  clearInterval(state.timerHandle);
  state.timerHandle = null;
  state.timer = { ...state.timer, running: false };
}

async function onTimerFinished(finished) {
  if (state.engine.ctx) state.engine.chime();
  const auto = $("#auto-sound").checked;
  if (finished === "focus") {
    state.sessionsToday += 1;
    saveJSON(STORE.sessions, { date: new Date().toDateString(), count: state.sessionsToday });
    toast("Focus session complete. Time for a break.");
    if (auto && state.engine.playing) await stopPlayback();
  } else {
    toast("Break over. Back to focus.");
    if (auto && !state.engine.playing && activeSounds(state.mix).length) await startPlayback();
  }
}

// ------------------------------------------------------------- sleep timer

function setSleepTimer(minutes) {
  clearInterval(state.sleepHandle);
  const status = $("#sleep-status");
  if (!minutes) {
    state.sleepEnd = 0;
    status.textContent = "";
    return;
  }
  state.sleepEnd = Date.now() + minutes * 60000;
  state.sleepHandle = setInterval(async () => {
    const left = state.sleepEnd - Date.now();
    if (left <= 0) {
      clearInterval(state.sleepHandle);
      status.textContent = "";
      $("#sleep-timer").value = "0";
      if (state.engine.playing) {
        state.engine.fadeOut(8, async () => {
          await stopPlayback();
          state.engine.setMaster(state.master);
        });
      }
      toast("Sleep timer finished.");
      return;
    }
    status.textContent = "Stops in " + formatClock(left / 1000);
  }, 1000);
}

// Re-render everything when Pro is unlocked or cleared.
function onProChange(unlocked) {
  if (unlocked) {
    if (fullMix) {
      state.mix = normalizeMix(fullMix);
      state.presetId = fullPresetId;
      fullMix = null;
    }
    presetFull = false;
  } else {
    presetFull = false;
    if (state.timer && state.timer.running) stopTimerLoop();
    setSleepTimer(0);
    $("#sleep-timer").value = "0";
  }
  renderLayers();
  buildPresets();
  renderSaved();
  applyGating();
  onMixChanged();
  renderTimer();
}

// Show or hide lock pills and overlays for Pro-only controls.
function applyGating() {
  const locked = !isPro();
  for (const id of ["share-btn", "save-btn"]) {
    const b = $("#" + id);
    if (gate) gate.markTab(b, locked);
    if (locked) b.setAttribute("data-cf-locked", "1"); else b.removeAttribute("data-cf-locked");
    b.setAttribute("data-cf-feature", id === "share-btn" ? "Shareable mix links" : "Saved mixes");
  }
  const sleep = $("#sleep-timer");
  const sleepLabel = document.querySelector('label[for="sleep-timer"]');
  if (gate && sleepLabel) gate.markTab(sleepLabel, locked);
  sleep.setAttribute("aria-disabled", String(locked));

  const canvas = $("#visualizer");
  let vw = $("#viz-wrap");
  if (!vw) {
    vw = document.createElement("div");
    vw.id = "viz-wrap";
    vw.style.position = "relative";
    canvas.parentNode.insertBefore(vw, canvas);
    vw.appendChild(canvas);
  }
  if (gate) {
    if (locked) gate.overlay(vw, "Master Visualizer", "Live frequency spectrum and waveform of your mix.");
    else gate.removeOverlay(vw);
  }
  const stageTitle = $("#stage-title");
  if (gate) gate.markTab(stageTitle, locked);

  const timerCard = document.querySelector(".timer-card");
  if (gate) {
    if (locked) gate.overlay(timerCard, "Pomodoro Focus Timer", "Focus and break sessions with a progress ring and daily session count.");
    else gate.removeOverlay(timerCard);
  }
  const savedWrap = $("#saved");
  if (gate) {
    if (locked && state.saved.length) gate.overlay(savedWrap, "Saved mixes", "Load and manage the mixes you saved.");
    else gate.removeOverlay(savedWrap);
  }
}

// -------------------------------------------------------------------- init

async function init() {
  let data;
  try {
    data = await loadData();
  } catch (err) {
    $("#data-badge").textContent = "Data failed to load";
    return;
  }
  state.sounds = data.sounds;
  state.presets = data.presets;
  state.timerData = data.timerData;
  state.engine = new SoundscapeEngine(state.sounds);
  state.master = Number(loadJSON(STORE.master, 80)) || 80;
  state.saved = loadJSON(STORE.saved, []);
  const sess = loadJSON(STORE.sessions, null);
  state.sessionsToday = sess && sess.date === new Date().toDateString() ? sess.count : 0;

  const fromHash = decodeMix(location.hash, state.sounds);
  const stored = loadJSON(STORE.mix, null);
  if (fromHash) {
    state.mix = fromHash.mix;
    state.presetId = fromHash.presetId;
  } else if (stored && stored.mix) {
    state.mix = normalizeMix(stored.mix);
    state.presetId = stored.presetId || null;
  } else {
    const first = state.presets.find((p) => p.id === "rainy-cafe") || state.presets[0];
    state.mix = mixFromPreset(first, state.sounds);
    state.presetId = first.id;
  }

  state.timer = createTimer(state.timerData, loadJSON(STORE.durations, null));

  if (window.ClayFolksPro && window.ClayFolksProConfig) {
    const cfg = window.ClayFolksProConfig;
    pro = window.ClayFolksPro.init({
      app: cfg.slug, buyAppUrl: cfg.buyAppUrl, buyAllUrl: cfg.buyAllUrl,
      freeLabel: "Free · Rain & Brown noise",
      onChange: function (st) { onProChange(st.unlocked); }
    });
  }
  document.addEventListener("click", function (e) {
    const el = e.target.closest && e.target.closest("[data-cf-locked]");
    if (el && !isPro()) { e.preventDefault(); e.stopPropagation(); unlock(el.getAttribute("data-cf-feature") || "This"); }
  }, true);
  if (!isPro() && !fromHash && !(stored && stored.mix)) {
    const df = state.presets.find((p) => p.id === "deep-focus");
    if (df) { state.mix = mixFromPreset(df, state.sounds); state.presetId = df.id; presetFull = true; }
  }
  if (!isPro() && fromHash && state.presetId && FREE_PRESETS.has(state.presetId)) presetFull = true;
  applyFreeView();

  renderLayers();
  buildPresets();
  buildNotes();
  renderSaved();
  buildTimerUI();
  renderTimer();
  $("#master-volume").value = state.master;
  $("#master-value").textContent = state.master + "%";
  $("#master-volume").style.setProperty("--fill", state.master + "%");
  applyGating();
  onMixChanged();
  startVisualizer();

  $("#play-toggle").addEventListener("click", async () => {
    if (state.engine.playing) await stopPlayback();
    else await startPlayback();
  });

  $("#master-volume").addEventListener("input", (e) => {
    state.master = Number(e.target.value);
    $("#master-value").textContent = state.master + "%";
    e.target.style.setProperty("--fill", state.master + "%");
    state.engine.setMaster(state.master);
    saveJSON(STORE.master, state.master);
  });

  $("#sleep-timer").addEventListener("change", (e) => {
    if (!isPro()) { e.target.value = "0"; unlock("Sleep timer"); return; }
    setSleepTimer(Number(e.target.value));
  });

  $("#share-btn").addEventListener("click", async () => {
    if (!isPro()) { unlock("Shareable mix links"); return; }
    const hash = encodeMix(state.mix, state.presetId);
    if (!hash) { toast("Switch on at least one layer first."); return; }
    const link = location.origin + location.pathname + location.search + hash;
    try {
      await navigator.clipboard.writeText(link);
      toast("Mix link copied.");
    } catch {
      window.prompt("Copy this mix link:", link);
    }
  });

  $("#save-btn").addEventListener("click", () => {
    if (!isPro()) { unlock("Saved mixes"); return; }
    if (!activeSounds(state.mix).length) { toast("Switch on at least one layer first."); return; }
    const preset = state.presets.find((p) => p.id === state.presetId);
    const name = window.prompt("Name this mix:", preset ? preset.name + " (my tweak)" : "My mix " + (state.saved.length + 1));
    if (!name) return;
    state.saved.push({ name: name.slice(0, 40), mix: JSON.parse(JSON.stringify(state.mix)) });
    saveJSON(STORE.saved, state.saved);
    renderSaved();
    toast("Mix saved.");
  });

  $("#clear-btn").addEventListener("click", () => {
    state.mix = emptyMix(state.sounds);
    state.presetId = null;
    presetFull = false;
    fullMix = null;
    onMixChanged();
  });

  $("#timer-toggle").addEventListener("click", async () => {
    if (state.timer.running) {
      stopTimerLoop();
      renderTimer();
    } else {
      startTimerLoop();
      if ($("#auto-sound").checked && state.timer.mode === "focus" && !state.engine.playing) await startPlayback();
    }
  });
  $("#timer-reset").addEventListener("click", () => {
    stopTimerLoop();
    state.timer = resetTimer(state.timer);
    renderTimer();
  });
  $("#timer-skip").addEventListener("click", async () => {
    stopTimerLoop();
    const finished = state.timer.mode;
    const res = tickTimer({ ...state.timer, running: true, remaining: 0.0001 }, 1);
    state.timer = res.timer;
    await onTimerFinished(finished);
    renderTimer();
  });

  window.addEventListener("hashchange", () => {
    const decoded = decodeMix(location.hash, state.sounds);
    if (decoded) {
      state.mix = decoded.mix;
      state.presetId = decoded.presetId;
      presetFull = false;
      fullMix = null;
      applyFreeView();
      syncLayers();
      renderBalance();
      renderPresets();
      applyToEngine();
    }
  });

  document.addEventListener("keydown", async (e) => {
    if (e.code === "Space" && !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(document.activeElement.tagName)) {
      e.preventDefault();
      if (state.engine.playing) await stopPlayback(); else await startPlayback();
    }
  });

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

init();

// ---------- v2 Morph, JSON Export, Shortcuts & Glow ----------
(function wireSmV2() {
  const playBtn = document.getElementById("play-toggle");
  if (playBtn) {
    const syncGlow = () => document.body.classList.toggle("is-playing", playBtn.getAttribute("aria-pressed") === "true");
    new MutationObserver(syncGlow).observe(playBtn, { attributes: true, attributeFilter: ["aria-pressed"] });
    syncGlow();
  }
  const morphBtn = document.getElementById("morph-toggle");
  if (morphBtn) morphBtn.addEventListener("click", () => {
    const on = morphBtn.getAttribute("aria-pressed") !== "true";
    morphBtn.setAttribute("aria-pressed", String(on));
    morphBtn.textContent = on ? "〰 Morph: On" : "〰 Morph: Off";
  });
  const expBtn = document.getElementById("export-json-btn");
  if (expBtn) expBtn.addEventListener("click", () => {
    const levels = {};
    document.querySelectorAll('input[type="range"][data-sound]').forEach(el => {
      levels[el.getAttribute("data-sound")] = Number(el.value) || 0;
    });
    const master = Number(document.getElementById("master-volume")?.value || 80);
    const json = exportMixJson("Soundscape Mix", levels, master);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "soundscape-mix.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  document.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT")) return;
    if (e.code === "Space" && playBtn) { e.preventDefault(); playBtn.click(); }
    else if ((e.key === "m" || e.key === "M")) {
      const mv = document.getElementById("master-volume");
      if (mv) {
        if (Number(mv.value) > 0) { mv.dataset.prev = mv.value; mv.value = "0"; }
        else { mv.value = mv.dataset.prev || "80"; }
        mv.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  });
})();
