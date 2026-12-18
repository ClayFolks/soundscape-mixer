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
    row.style.setProperty("--c", s.color);
    row.innerHTML = `
      <div class="layer-head">
        <span class="layer-icon" aria-hidden="true">${s.icon}</span>
        <span class="layer-name">${s.name}<small>${s.description}</small></span>
        <label class="switch"><input type="checkbox" data-role="on" aria-label="Toggle ${s.name}"><span></span></label>
      </div>
      <div class="layer-sliders">
        <label for="vol-${s.id}">Volume</label>
        <input id="vol-${s.id}" type="range" min="0" max="100" data-role="volume">
        <output data-role="vol-out"></output>
        <label for="tone-${s.id}">${s.filter.label}</label>
        <input id="tone-${s.id}" type="range" min="0" max="100" data-role="tone">
        <output data-role="tone-out"></output>
      </div>`;
    root.appendChild(row);

    row.querySelector('[data-role="on"]').addEventListener("change", (e) => {
      state.mix[s.id].on = e.target.checked;
      if (e.target.checked && state.mix[s.id].volume === 0) state.mix[s.id].volume = s.defaults.volume || 50;
      state.presetId = null;
      onMixChanged();
    });
    row.querySelector('[data-role="volume"]').addEventListener("input", (e) => {
      state.mix[s.id].volume = Number(e.target.value);
      if (state.mix[s.id].volume > 0 && !state.mix[s.id].on) state.mix[s.id].on = true;
      state.presetId = null;
      onMixChanged();
    });
    row.querySelector('[data-role="tone"]').addEventListener("input", (e) => {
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
    const vol = row.querySelector('[data-role="volume"]');
    const tone = row.querySelector('[data-role="tone"]');
    vol.value = m.volume;
    tone.value = m.tone;
    vol.style.setProperty("--fill", m.volume + "%");
    tone.style.setProperty("--fill", m.tone + "%");
    row.querySelector('[data-role="vol-out"]').textContent = m.volume + "%";
    row.querySelector('[data-role="tone-out"]').textContent = m.tone + "%";
  }
}

function applyToEngine() {
  if (!state.engine || !state.engine.ctx) return;
  for (const s of state.sounds) state.engine.setChannel(s.id, state.mix[s.id]);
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
  }
}

function updateHash() {
  const hash = encodeMix(state.mix, state.presetId);
  const url = location.pathname + location.search + hash;
  history.replaceState(null, "", url);
}

function onMixChanged() {
  syncLayers();
  renderBalance();
  renderPresets();
  applyToEngine();
  saveJSON(STORE.mix, { mix: state.mix, presetId: state.presetId });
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
      state.mix = mixFromPreset(p, state.sounds);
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

  renderLayers();
  buildPresets();
  buildNotes();
  renderSaved();
  buildTimerUI();
  renderTimer();
  $("#master-volume").value = state.master;
  $("#master-value").textContent = state.master + "%";
  $("#master-volume").style.setProperty("--fill", state.master + "%");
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

  $("#sleep-timer").addEventListener("change", (e) => setSleepTimer(Number(e.target.value)));

  $("#share-btn").addEventListener("click", async () => {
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
