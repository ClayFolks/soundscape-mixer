// Made by Farbod Yekta.
// Acoustic Focus & Ambient Sound Engineering Console - UI controller.
import * as C from "./console-core.js";
import { ConsoleEngine } from "./console-engine.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STORE = { mix: "ssm.mix.v3", scenes: "ssm.scenes.v3", session: "ssm.session.v3", theme: "ssm.theme", stats: "ssm.stats.v3" };

function loadJSON(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } }
function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

let pro = null;
const isPro = () => !!(pro && pro.isUnlocked());
const engine = new ConsoleEngine();

const S = {
  mix: C.normalizeMix(loadJSON(STORE.mix, C.mixFromScene(C.SCENES[0]))),
  sceneName: "Deep focus",
  scenes: loadJSON(STORE.scenes, []),
  session: C.createSession(loadJSON(STORE.session, C.DEFAULT_SESSION)),
  view: "console",
  eqChannel: "brown",
  log: [],
  today: loadJSON(STORE.stats, { date: "", count: 0 }),
  lastTick: 0,
  masterMuted: false,
};
if (!Array.isArray(S.scenes)) S.scenes = [];
const todayKey = () => new Date().toLocaleDateString("en-CA");
if (S.today.date !== todayKey()) S.today = { date: todayKey(), count: 0 };

let toastTimer;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2200); }
const requirePro = (f) => { if (isPro()) return true; if (pro) pro.requirePro(f); return false; };
const channelAllowed = (id) => isPro() || C.FREE_CHANNELS.includes(id);
const allowedChannels = () => C.CHANNEL_IDS.filter(channelAllowed);

function persist() { saveJSON(STORE.mix, S.mix); }
function applyAudio() { engine.apply(S.masterMuted ? { ...S.mix, master: 0 } : S.mix, allowedChannels()); }

/* ---------- channel strips ---------- */
const pct = (v) => Math.round(v * 100) + "%";
const panText = (p) => (Math.abs(p) < 0.005 ? "C" : p < 0 ? "L" + Math.round(-p * 100) : "R" + Math.round(p * 100));

function renderStrips() {
  const gains = C.effectiveGains(S.mix);
  $("#strips").innerHTML = C.CHANNELS.map((ch) => {
    const c = S.mix.channels[ch.id];
    const locked = !channelAllowed(ch.id);
    const silent = gains[ch.id] === 0;
    return `<div class="strip${silent ? " silent" : ""}${locked ? " locked" : ""}" data-ch="${ch.id}">
      <span class="ch-group">${esc(ch.group)}</span>
      <span class="ch-name" title="${esc(ch.desc)}">${esc(ch.name)}${locked ? ' <span class="pro-tag">Pro</span>' : ""}</span>
      <input class="fader" type="range" min="0" max="1" step="0.01" value="${c.level}" data-fader="${ch.id}" aria-label="${esc(ch.name)} level" ${locked ? "disabled" : ""}>
      <output class="lvl mono">${pct(c.level)}</output>
      <input class="pan" type="range" min="-1" max="1" step="0.01" value="${c.pan}" data-pan="${ch.id}" aria-label="${esc(ch.name)} pan" ${locked ? "disabled" : ""}>
      <span class="pan-val mono">${panText(c.pan)}</span>
      <div class="ms">
        <button type="button" class="m" data-mute="${ch.id}" aria-pressed="${c.mute}" title="Mute" ${locked ? "disabled" : ""}>M</button>
        <button type="button" class="s" data-solo="${ch.id}" aria-pressed="${c.solo}" title="Solo" ${locked ? "disabled" : ""}>S</button>
      </div>
      <button type="button" class="eq-btn" data-eq="${ch.id}">EQ${isPro() ? "" : ' <span class="pro-tag">Pro</span>'}</button>
    </div>`;
  }).join("");
  const active = C.CHANNEL_IDS.filter((id) => channelAllowed(id) && C.effectiveGains(S.mix)[id] > 0).length;
  $("#activeCount").textContent = active + " active channel" + (active === 1 ? "" : "s") + (isPro() ? "" : " · 4 of 10 channels in Free");
  $("#masterFader").value = S.mix.master;
  $("#masterOut").textContent = pct(S.mix.master);
}

/* ---------- EQ view ---------- */
function renderEq() {
  const id = S.eqChannel;
  const c = S.mix.channels[id];
  $("#eqChannel").value = id;
  $("#eqHpf").value = c.hpf; $("#eqHpfOut").textContent = Math.round(c.hpf) + " Hz";
  $("#eqLpf").value = c.lpf; $("#eqLpfOut").textContent = Math.round(c.lpf) + " Hz";
  $("#eqFreq").value = c.eqFreq; $("#eqFreqOut").textContent = Math.round(c.eqFreq) + " Hz";
  $("#eqGain").value = c.eqGain; $("#eqGainOut").textContent = (c.eqGain > 0 ? "+" : "") + c.eqGain.toFixed(1) + " dB";
  $("#eqQ").value = c.eqQ; $("#eqQOut").textContent = c.eqQ.toFixed(1);
  $("#eqPan").value = c.pan; $("#eqPanOut").textContent = panText(c.pan);
  const locked = !isPro();
  $("#eqLock").hidden = !locked;
  $("#eqGrid").hidden = locked;
  $$("#eqGrid input, #eqReset").forEach((i) => { i.disabled = locked; });
  $("#binCarrier").value = S.mix.binaural.carrier;
  $("#binBeat").value = S.mix.binaural.beat;
  $("#binRight").textContent = (S.mix.binaural.carrier + S.mix.binaural.beat).toFixed(1) + " Hz";
  $$("#binauralCard input, #binauralCard [data-beat]").forEach((i) => { i.disabled = locked; });
  if (!locked) drawEqCurve();
}

function drawEqCurve() {
  const canvas = $("#eqCurve");
  if (!engine.ctx) engine.ensure();
  const c = S.mix.channels[S.eqChannel];
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.documentElement);
  g.fillStyle = css.getPropertyValue("--bg"); g.fillRect(0, 0, W, H);
  const N = 256;
  const freqs = new Float32Array(N);
  for (let i = 0; i < N; i++) freqs[i] = 20 * Math.pow(1000, i / (N - 1));
  const mag = new Float32Array(N), ph = new Float32Array(N);
  const total = new Float32Array(N).fill(1);
  const mk = (type, f, q, gain) => { const b = engine.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (gain != null) b.gain.value = gain; b.getFrequencyResponse(freqs, mag, ph); for (let i = 0; i < N; i++) total[i] *= mag[i]; };
  mk("highpass", c.hpf, 0.707);
  mk("lowpass", c.lpf, 0.707);
  mk("peaking", c.eqFreq, c.eqQ, c.eqGain);
  const left = 40, right = 10, top = 10, bottom = 24;
  const x = (f) => left + (Math.log(f / 20) / Math.log(1000)) * (W - left - right);
  const y = (db) => top + ((24 - db) / 48) * (H - top - bottom);
  g.font = "10.5px ui-sans-serif, system-ui, sans-serif";
  g.strokeStyle = css.getPropertyValue("--grid-line"); g.fillStyle = css.getPropertyValue("--muted");
  for (const db of [-24, -12, 0, 12, 24]) { g.beginPath(); g.moveTo(left, y(db)); g.lineTo(W - right, y(db)); g.stroke(); g.textAlign = "right"; g.fillText((db > 0 ? "+" : "") + db, left - 6, y(db) + 3); }
  for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) { g.beginPath(); g.moveTo(x(f), top); g.lineTo(x(f), H - bottom); g.stroke(); g.textAlign = "center"; g.fillText(f >= 1000 ? f / 1000 + "k" : String(f), x(f), H - 8); }
  g.strokeStyle = css.getPropertyValue("--accent"); g.lineWidth = 2; g.beginPath();
  for (let i = 0; i < N; i++) { const db = Math.max(-30, 20 * Math.log10(Math.max(1e-6, total[i]))); if (i === 0) g.moveTo(x(freqs[i]), y(db)); else g.lineTo(x(freqs[i]), y(db)); }
  g.stroke();
}

/* ---------- spectrum & meters ---------- */
let peakHoldL = 0, peakHoldR = 0;
function drawSpectrum() {
  const canvas = $("#spectrum");
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const g = canvas.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.documentElement);
  g.fillStyle = css.getPropertyValue("--bg"); g.fillRect(0, 0, W, H);
  const left = 38, right = 8, top = 8, bottom = 22;
  const x = (f) => left + (Math.log(Math.max(20, f) / 20) / Math.log(1000)) * (W - left - right);
  const y = (db) => top + ((0 - db) / 100) * (H - top - bottom);
  g.font = "10.5px ui-sans-serif, system-ui, sans-serif";
  g.strokeStyle = css.getPropertyValue("--grid-line"); g.fillStyle = css.getPropertyValue("--muted"); g.lineWidth = 1;
  for (const db of [0, -20, -40, -60, -80, -100]) { g.beginPath(); g.moveTo(left, y(db)); g.lineTo(W - right, y(db)); g.stroke(); g.textAlign = "right"; g.fillText(String(db), left - 6, y(db) + 3); }
  for (const f of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) { if (x(f) > W - right) continue; g.beginPath(); g.moveTo(x(f), top); g.lineTo(x(f), H - bottom); g.stroke(); g.textAlign = "center"; g.fillText(f >= 1000 ? f / 1000 + "k" : String(f), x(f), H - 7); }
  const data = engine.playing ? engine.spectrum() : null;
  const sr = engine.sampleRate, fft = engine.fftSize;
  g.beginPath();
  let started = false;
  const bins = data ? data.length : 0;
  const points = [];
  for (let k = 1; k < bins; k++) {
    const f = (k * sr) / fft;
    if (f < 20 || f > 20000) continue;
    const db = -100 + (data[k] / 255) * 100;
    points.push([x(f), y(db)]);
  }
  if (points.length) {
    g.moveTo(points[0][0], H - bottom);
    for (const [px, py] of points) g.lineTo(px, py);
    g.lineTo(points[points.length - 1][0], H - bottom);
    g.closePath();
    g.fillStyle = css.getPropertyValue("--accent-soft"); g.fill();
    g.strokeStyle = css.getPropertyValue("--accent"); g.lineWidth = 1.5; g.beginPath();
    points.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.stroke();
  } else {
    g.fillStyle = css.getPropertyValue("--muted"); g.textAlign = "center";
    g.fillText(engine.playing ? "Analyzing…" : "Press Play to start the analyzer", (left + W - right) / 2, H / 2);
  }
}
function drawMeters() {
  const lv = engine.playing ? engine.levels() : { l: 0, r: 0, peakL: 0, peakR: 0 };
  const pos = (amp) => Math.max(0, Math.min(1, (C.toDb(amp) + 60) / 60));
  $("#meterL").style.width = pos(lv.l) * 100 + "%";
  $("#meterR").style.width = pos(lv.r) * 100 + "%";
  peakHoldL = Math.max(lv.peakL, peakHoldL * 0.96); peakHoldR = Math.max(lv.peakR, peakHoldR * 0.96);
  $("#peakL").style.left = pos(peakHoldL) * 100 + "%";
  $("#peakR").style.left = pos(peakHoldR) * 100 + "%";
  const db = (a) => { const d = C.toDb(a); return d <= -60 ? "−∞" : d.toFixed(1); };
  $("#dbL").textContent = db(lv.l); $("#dbR").textContent = db(lv.r);
}

/* ---------- session ---------- */
function sessionEnvelope() {
  const s = S.session;
  if (!s.running && s.remaining === C.phaseDuration(s)) return 1;
  if (!s.settings.autoSound) return 1;
  if (s.phase !== "focus") return 0;
  const dur = C.phaseDuration(s);
  return C.fadeEnvelope(dur - s.remaining, dur, s.settings.fadeInSec, s.settings.fadeOutSec);
}

function logEvent(text) {
  S.log.unshift({ time: new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }), text });
  if (S.log.length > 50) S.log.pop();
}

function renderSession() {
  const s = S.session;
  const clock = C.formatClock(s.remaining);
  $("#sessionClock").textContent = clock; $("#miniClock").textContent = clock;
  const label = C.PHASE_LABEL[s.phase];
  $("#sessionPhaseBig").textContent = label + (s.running ? "" : " · paused");
  $("#sessionPhase").textContent = label;
  const dur = C.phaseDuration(s);
  $("#sessionProgress").style.width = Math.min(100, ((dur - s.remaining) / dur) * 100) + "%";
  $("#sessionToggle").textContent = s.running ? "Pause" : "Start";
  $("#miniToggle").textContent = s.running ? "Pause session" : "Start session";
  $("#sessionCycle").textContent = "Cycle " + s.cycle + " of " + s.settings.cycles;
  $("#cycleDots").innerHTML = Array.from({ length: s.settings.cycles }, (_, i) => `<i class="${i < s.cycle - 1 || (s.phase !== "focus" && i === s.cycle - 1) ? "on" : ""}"></i>`).join("");
  const st = s.settings;
  $("#sFocus").value = st.focusMin; $("#sShort").value = st.shortBreakMin; $("#sLong").value = st.longBreakMin; $("#sCycles").value = st.cycles;
  $("#sFadeIn").value = st.fadeInSec; $("#sFadeOut").value = st.fadeOutSec; $("#sAuto").checked = st.autoSound;
  const stats = [["Focus sessions completed today", String(S.today.count)], ["Completed this run", String(s.completedFocus)], ["Envelope gain", Math.round(sessionEnvelope() * 100) + "%"]];
  $("#sessionStats").innerHTML = stats.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
  $("#miniStats").innerHTML = stats.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
  $("#sessionLog").innerHTML = "<thead><tr><th>Time</th><th>Event</th></tr></thead><tbody>" + (S.log.length ? S.log.map((l) => `<tr><td class="mono">${esc(l.time)}</td><td>${esc(l.text)}</td></tr>`).join("") : '<tr><td class="muted" colspan="2">No session events yet.</td></tr>') + "</tbody>";
  $("#stSession").textContent = "Session: " + label + " " + clock + (s.running ? "" : " (paused)");
}

function handleTransitions(events) {
  for (const ev of events) {
    if (ev.from === "focus") { S.today.count++; S.today.date = todayKey(); saveJSON(STORE.stats, S.today); logEvent("Focus session complete → " + C.PHASE_LABEL[ev.to]); }
    else logEvent(C.PHASE_LABEL[ev.from] + " finished → Focus");
    if (S.session.settings.autoSound && ev.from !== "focus" && !engine.playing) startPlayback();
  }
}

/* ---------- scenes ---------- */
function renderScenes() {
  $("#sceneTable").innerHTML = "<thead><tr><th>Scene</th><th>Channels</th><th>Tier</th><th></th></tr></thead><tbody>" +
    C.SCENES.map((sc) => { const locked = !sc.free && !isPro(); return `<tr><td>${esc(sc.name)}</td><td class="muted">${Object.keys(sc.levels).map((id) => C.CHANNELS.find((c) => c.id === id).name).join(", ")}</td><td>${sc.free ? "Free" : locked ? '<span class="pro-tag">Pro</span>' : "Pro · unlocked"}</td><td><div class="row-actions"><button type="button" class="small" data-scene="${sc.id}">Load</button></div></td></tr>`; }).join("") + "</tbody>";
  $("#mySceneTable").innerHTML = S.scenes.length
    ? "<thead><tr><th>Scene</th><th>Saved</th><th></th></tr></thead><tbody>" + S.scenes.map((sc, i) => `<tr><td>${esc(sc.name)}</td><td class="muted">${esc(sc.savedAt || "")}</td><td><div class="row-actions"><button type="button" class="small" data-myload="${i}">Load</button><button type="button" class="small" data-mydel="${i}">Delete</button></div></td></tr>`).join("") + "</tbody>"
    : '<tbody><tr><td class="muted">No saved scenes yet.' + (isPro() ? "" : " Saving scenes is a Pro feature.") + "</td></tr></tbody>";
  const sel = $("#sceneSelect");
  sel.innerHTML = '<optgroup label="Built-in">' + C.SCENES.map((sc) => `<option value="b:${sc.id}">${esc(sc.name)}${sc.free || isPro() ? "" : " · Pro"}</option>`).join("") + "</optgroup>" +
    (S.scenes.length ? '<optgroup label="My scenes">' + S.scenes.map((sc, i) => `<option value="m:${i}">${esc(sc.name)}</option>`).join("") + "</optgroup>" : "");
}

function loadScene(sc) {
  if (!sc.free && sc.free !== undefined && !isPro()) { requirePro(sc.name + " scene"); return; }
  S.mix = C.normalizeMix(sc.mix || C.mixFromScene(sc));
  if (sc.session) { S.session = C.createSession(sc.session); }
  S.sceneName = sc.name;
  persist(); applyAudio(); renderAll();
  toast("Loaded scene “" + sc.name + "”");
}

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ---------- playback ---------- */
async function startPlayback() {
  await engine.play();
  applyAudio();
  $("#playBtn").textContent = "Stop";
  $("#stState").textContent = "Playing";
}
function stopPlayback() {
  engine.stop();
  applyAudio();
  $("#playBtn").textContent = "Play";
  $("#stState").textContent = "Stopped";
}

function renderAll() {
  $$("[data-pro-tag]").forEach((t) => { t.hidden = isPro(); });
  renderStrips();
  renderEq();
  renderSession();
  renderScenes();
  $("#stScene").textContent = "Scene: " + S.sceneName;
}

function setView(v) {
  if (!["console", "channel", "session", "scenes"].includes(v)) v = "console";
  S.view = v;
  $$(".views button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === v)));
  $$(".view").forEach((s) => { s.hidden = s.id !== "view-" + v; });
  if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v);
  renderAll();
}
function applyTheme(t) { document.documentElement.dataset.theme = t; $("#themeBtn").textContent = t === "dark" ? "Light" : "Dark"; try { localStorage.setItem(STORE.theme, t); } catch {} }

function bind() {
  $$(".views button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("#themeBtn").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
  $("#playBtn").addEventListener("click", () => (engine.playing ? stopPlayback() : startPlayback()));

  $("#strips").addEventListener("input", (e) => {
    const f = e.target.dataset.fader, p = e.target.dataset.pan;
    if (f) { S.mix.channels[f].level = +e.target.value; const strip = e.target.closest(".strip"); strip.querySelector(".lvl").textContent = pct(+e.target.value); }
    if (p) { S.mix.channels[p].pan = +e.target.value; e.target.closest(".strip").querySelector(".pan-val").textContent = panText(+e.target.value); }
    if (f || p) { persist(); applyAudio(); }
  });
  $("#strips").addEventListener("change", () => renderStrips());
  $("#strips").addEventListener("click", (e) => {
    const m = e.target.closest("[data-mute]"), s = e.target.closest("[data-solo]"), q = e.target.closest("[data-eq]");
    const lockedStrip = e.target.closest(".strip.locked");
    if (lockedStrip && !q) { requirePro(C.CHANNELS.find((c) => c.id === lockedStrip.dataset.ch).name); return; }
    if (m) { const c = S.mix.channels[m.dataset.mute]; c.mute = !c.mute; }
    if (s) {
      if (!requirePro("Solo")) return;
      const c = S.mix.channels[s.dataset.solo]; c.solo = !c.solo;
    }
    if (q) { S.eqChannel = q.dataset.eq; setView("channel"); return; }
    if (m || s) { persist(); applyAudio(); renderStrips(); }
  });
  $("#masterFader").addEventListener("input", (e) => { S.mix.master = +e.target.value; S.masterMuted = false; $("#masterOut").textContent = pct(S.mix.master); persist(); applyAudio(); });
  $("#clearSoloBtn").addEventListener("click", () => { for (const id of C.CHANNEL_IDS) { S.mix.channels[id].solo = false; S.mix.channels[id].mute = false; } persist(); applyAudio(); renderStrips(); });
  $("#resetMixBtn").addEventListener("click", () => { S.mix = C.mixFromScene(C.SCENES[0]); S.sceneName = "Deep focus"; persist(); applyAudio(); renderAll(); });

  $("#eqChannel").addEventListener("change", (e) => { S.eqChannel = e.target.value; renderEq(); });
  for (const [id, key] of [["eqHpf", "hpf"], ["eqLpf", "lpf"], ["eqFreq", "eqFreq"], ["eqGain", "eqGain"], ["eqQ", "eqQ"], ["eqPan", "pan"]]) {
    $("#" + id).addEventListener("input", (e) => { if (!isPro()) return; S.mix.channels[S.eqChannel][key] = +e.target.value; persist(); applyAudio(); renderEq(); });
  }
  $("#eqReset").addEventListener("click", () => { const c = S.mix.channels[S.eqChannel]; Object.assign(c, { hpf: 20, lpf: 20000, eqFreq: 1000, eqGain: 0, eqQ: 1 }); persist(); applyAudio(); renderEq(); });
  $("#binCarrier").addEventListener("input", (e) => { if (!isPro()) return; S.mix.binaural.carrier = Math.min(900, Math.max(80, +e.target.value || 200)); persist(); applyAudio(); renderEq(); });
  $("#binBeat").addEventListener("input", (e) => { if (!isPro()) return; S.mix.binaural.beat = Math.min(40, Math.max(0.5, +e.target.value || 10)); persist(); applyAudio(); renderEq(); });
  $$("[data-beat]").forEach((b) => b.addEventListener("click", () => { if (!requirePro("Binaural focus")) return; S.mix.binaural.beat = +b.dataset.beat; persist(); applyAudio(); renderEq(); }));

  const toggleSession = () => { S.session.running = !S.session.running; S.lastTick = performance.now(); if (S.session.running) { logEvent(C.PHASE_LABEL[S.session.phase] + " started"); if (S.session.settings.autoSound && S.session.phase === "focus" && !engine.playing) startPlayback(); } renderSession(); };
  $("#sessionToggle").addEventListener("click", toggleSession);
  $("#miniToggle").addEventListener("click", toggleSession);
  const skip = () => { handleTransitions(C.skipPhase(S.session)); renderSession(); };
  $("#sessionSkip").addEventListener("click", skip);
  $("#miniSkip").addEventListener("click", skip);
  $("#sessionReset").addEventListener("click", () => { S.session = C.createSession(S.session.settings); renderSession(); });
  for (const [id, key] of [["sFocus", "focusMin"], ["sShort", "shortBreakMin"], ["sLong", "longBreakMin"], ["sCycles", "cycles"], ["sFadeIn", "fadeInSec"], ["sFadeOut", "fadeOutSec"]]) {
    $("#" + id).addEventListener("change", (e) => {
      const wasIdle = !S.session.running && S.session.remaining === C.phaseDuration(S.session);
      S.session.settings = C.normalizeSession({ ...S.session.settings, [key]: e.target.value });
      saveJSON(STORE.session, S.session.settings);
      if (wasIdle) S.session.remaining = C.phaseDuration(S.session);
      renderSession();
    });
  }
  $("#sAuto").addEventListener("change", (e) => { S.session.settings.autoSound = e.target.checked; saveJSON(STORE.session, S.session.settings); });

  $("#sceneSelect").addEventListener("change", (e) => {
    const v = e.target.value;
    if (v.startsWith("b:")) loadScene(C.SCENES.find((s) => s.id === v.slice(2)));
    else if (v.startsWith("m:")) { if (!requirePro("Saved scenes")) return; loadScene(S.scenes[+v.slice(2)]); }
  });
  $("#sceneTable").addEventListener("click", (e) => { const b = e.target.closest("[data-scene]"); if (b) loadScene(C.SCENES.find((s) => s.id === b.dataset.scene)); });
  $("#mySceneTable").addEventListener("click", (e) => {
    const l = e.target.closest("[data-myload]"), d = e.target.closest("[data-mydel]");
    if (l) { if (!requirePro("Saved scenes")) return; loadScene(S.scenes[+l.dataset.myload]); }
    if (d) { S.scenes.splice(+d.dataset.mydel, 1); saveJSON(STORE.scenes, S.scenes); renderScenes(); }
  });
  $("#saveSceneBtn").addEventListener("click", () => {
    if (!requirePro("Saved scenes")) return;
    const name = (S.sceneName || "My scene") + " " + (S.scenes.length + 1);
    S.scenes.push({ name, mix: C.normalizeMix(S.mix), session: S.session.settings, free: true, savedAt: new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) });
    saveJSON(STORE.scenes, S.scenes); renderScenes(); toast("Saved scene “" + name + "”");
  });
  $("#exportSceneBtn").addEventListener("click", () => { if (!requirePro("Scene JSON export")) return; download("soundscape-scene.json", C.exportPresetJson(S.sceneName, S.mix, S.session.settings), "application/json"); toast("Scene exported"); });
  $("#importSceneBtn").addEventListener("click", () => { if (!requirePro("Scene JSON import")) return; $("#sceneFile").click(); });
  $("#sceneFile").addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const r = C.importPresetJson(await f.text()); S.mix = r.mix; S.sceneName = r.name; if (r.session) S.session = C.createSession(r.session); persist(); applyAudio(); renderAll(); toast("Imported “" + r.name + "”"); }
    catch { toast("That file is not a valid scene JSON."); }
    e.target.value = "";
  });
  document.addEventListener("click", (e) => { const u = e.target.closest("[data-unlock]"); if (u) requirePro(u.dataset.unlock); });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input, select, textarea")) return;
    if (e.code === "Space") { e.preventDefault(); engine.playing ? stopPlayback() : startPlayback(); }
    else if (e.key.toLowerCase() === "m") { S.masterMuted = !S.masterMuted; applyAudio(); toast(S.masterMuted ? "Master muted" : "Master unmuted"); }
    else if (["1", "2", "3", "4"].includes(e.key)) setView(["console", "channel", "session", "scenes"][+e.key - 1]);
    else if (e.key.toLowerCase() === "t") applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });
}

function loop(now) {
  if (S.session.running) {
    const dt = Math.min(5, (now - S.lastTick) / 1000);
    handleTransitions(C.tickSession(S.session, dt));
  }
  S.lastTick = now;
  engine.setSessionGain(sessionEnvelope());
  if (S.view === "console") { drawSpectrum(); drawMeters(); }
  if (Math.floor(now / 250) !== loop.lastQuarter) { loop.lastQuarter = Math.floor(now / 250); renderSession(); }
  requestAnimationFrame(loop);
}

function init() {
  if (window.ClayFolksPro && window.ClayFolksProConfig) {
    const cfg = window.ClayFolksProConfig;
    pro = window.ClayFolksPro.init({ app: cfg.slug, buyAppUrl: cfg.buyAppUrl, buyAllUrl: cfg.buyAllUrl, mount: "#pro-slot", freeLabel: "Free Tier · 4 channels", onChange: () => { applyAudio(); renderAll(); } });
  }
  applyTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  $("#eqChannel").innerHTML = C.CHANNELS.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  bind();
  setView(location.hash.replace("#", "") || "console");
  S.lastTick = performance.now();
  requestAnimationFrame(loop);
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
}
init();
