// Made by Farbod Yekta.
import React, { useEffect, useMemo, useState } from "react";
import {
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";

import soundsData from "./data/sounds.json";
import presetsData from "./data/presets.json";
import timerData from "./data/timer.json";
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
  setMode,
  tickTimer,
  timerProgress,
} from "./src/mix";
import { loadJSON, saveJSON } from "./src/storage";

const TABS = [
  { id: "mixer", label: "Mixer" },
  { id: "presets", label: "Presets" },
  { id: "timer", label: "Timer" },
  { id: "saved", label: "Saved" },
];

const KEYS = {
  mix: "soundscape-mixer:mix",
  saved: "soundscape-mixer:saved",
};

// Optional REST API base (e.g. "http://localhost:3000"). Empty = use bundled JSON.
const API_BASE = "";
// Public web app used for shareable mix links.
const WEB_BASE = "https://clayfolks.github.io/soundscape-mixer/";

const C = {
  bg: "#0b1026",
  card: "#151c40",
  card2: "#1b2450",
  border: "#2a3468",
  text: "#e6e9ff",
  muted: "#9aa3cf",
  accent: "#7c9cff",
  teal: "#2dd4bf",
};

function Stepper({ value, onChange, color }) {
  return (
    <View style={styles.stepper}>
      <TouchableOpacity style={styles.stepBtn} onPress={() => onChange(Math.max(0, value - 5))}>
        <Text style={styles.stepBtnText}>−</Text>
      </TouchableOpacity>
      <View style={styles.meter}>
        <View style={[styles.meterFill, { width: value + "%", backgroundColor: color }]} />
      </View>
      <TouchableOpacity style={styles.stepBtn} onPress={() => onChange(Math.min(100, value + 5))}>
        <Text style={styles.stepBtnText}>+</Text>
      </TouchableOpacity>
      <Text style={styles.stepValue}>{value}%</Text>
    </View>
  );
}

export default function App() {
  const [tab, setTab] = useState("mixer");
  const [sounds, setSounds] = useState(soundsData);
  const [presets, setPresets] = useState(presetsData);
  const [source, setSource] = useState("Bundled JSON");
  const [mix, setMix] = useState(() => {
    const stored = loadJSON(KEYS.mix, null);
    return stored && stored.mix ? stored.mix : mixFromPreset(presetsData[0], soundsData);
  });
  const [presetId, setPresetId] = useState(null);
  const [saved, setSaved] = useState(() => loadJSON(KEYS.saved, []));
  const [timer, setTimer] = useState(() => createTimer(timerData));
  const [importText, setImportText] = useState("");

  useEffect(() => {
    if (!API_BASE) return;
    Promise.all([
      fetch(API_BASE + "/api/sounds").then((r) => r.json()),
      fetch(API_BASE + "/api/presets").then((r) => r.json()),
    ])
      .then(([s, p]) => {
        setSounds(s.sounds);
        setPresets(p.presets);
        setSource("REST API");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    saveJSON(KEYS.mix, { mix, presetId });
  }, [mix, presetId]);

  useEffect(() => {
    if (!timer.running) return;
    const id = setInterval(() => {
      setTimer((t) => tickTimer(t, 1).timer);
    }, 1000);
    return () => clearInterval(id);
  }, [timer.running]);

  const byId = useMemo(() => new Map(sounds.map((s) => [s.id, s])), [sounds]);
  const hash = encodeMix(mix, presetId);

  const update = (id, patch) => {
    setMix((m) => ({ ...m, [id]: { ...m[id], ...patch } }));
    setPresetId(null);
  };

  const shareLink = async () => {
    if (!hash) return;
    try {
      await Share.share({ message: WEB_BASE + hash });
    } catch {}
  };

  const renderMixer = () => (
    <View>
      <View style={styles.card}>
        <Text style={styles.h2}>Current mix</Text>
        <Text style={styles.muted}>{describeMix(mix, sounds)}</Text>
        <View style={styles.balance}>
          {mixBalance(mix).map((p) => (
            <View key={p.id} style={{ flex: p.share, backgroundColor: byId.get(p.id).color }} />
          ))}
        </View>
        <Text style={styles.hash}>{hash || "No layers on"}</Text>
        <View style={styles.row}>
          <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={shareLink}>
            <Text style={styles.btnPrimaryText}>Share mix link</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.btn}
            onPress={() => {
              if (!activeSounds(mix).length) return;
              const next = saved.concat([{ name: "Mix " + (saved.length + 1), mix, presetId }]);
              setSaved(next);
              saveJSON(KEYS.saved, next);
            }}
          >
            <Text style={styles.btnText}>Save</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btn} onPress={() => { setMix(emptyMix(sounds)); setPresetId(null); }}>
            <Text style={styles.btnText}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>
      {sounds.map((s) => {
        const m = mix[s.id] || { on: false, volume: s.defaults.volume, tone: s.defaults.tone };
        return (
          <View key={s.id} style={[styles.card, m.on && { borderColor: s.color }]}>
            <View style={styles.layerHead}>
              <Text style={styles.layerIcon}>{s.icon}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.layerName}>{s.name}</Text>
                <Text style={styles.small}>{s.description}</Text>
              </View>
              <Switch
                value={m.on}
                onValueChange={(on) => update(s.id, { on })}
                trackColor={{ true: s.color, false: C.border }}
              />
            </View>
            <Text style={styles.label}>Volume</Text>
            <Stepper value={m.volume} color={s.color} onChange={(volume) => update(s.id, { volume, on: volume > 0 ? true : m.on })} />
            <Text style={styles.label}>{s.filter.label}</Text>
            <Stepper value={m.tone} color={s.color} onChange={(tone) => update(s.id, { tone })} />
          </View>
        );
      })}
    </View>
  );

  const renderPresets = () => (
    <View>
      {presets.map((p) => (
        <TouchableOpacity
          key={p.id}
          style={[styles.card, presetId === p.id && { borderColor: C.teal }]}
          onPress={() => {
            setMix(mixFromPreset(p, sounds));
            setPresetId(p.id);
            setTab("mixer");
          }}
        >
          <Text style={styles.layerName}>{p.icon} {p.name}</Text>
          <Text style={styles.small}>{p.description}</Text>
          <View style={styles.dots}>
            {Object.keys(p.mix).map((id) => (
              <View key={id} style={[styles.dot, { backgroundColor: byId.get(id) ? byId.get(id).color : "#fff" }]} />
            ))}
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderTimer = () => (
    <View style={styles.card}>
      <View style={styles.modeRow}>
        {timerData.modes.map((m) => (
          <TouchableOpacity
            key={m.id}
            style={[styles.modeBtn, timer.mode === m.id && styles.modeBtnActive]}
            onPress={() => setTimer((t) => setMode(t, m.id))}
          >
            <Text style={[styles.modeText, timer.mode === m.id && { color: C.text }]}>{m.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={styles.clock}>{formatClock(timer.remaining)}</Text>
      <View style={styles.meter}>
        <View style={[styles.meterFill, { width: timerProgress(timer) * 100 + "%", backgroundColor: C.teal }]} />
      </View>
      <Text style={[styles.muted, { textAlign: "center", marginTop: 8 }]}>
        Focus sessions completed: {timer.completedFocus}
      </Text>
      <View style={[styles.row, { justifyContent: "center" }]}>
        <TouchableOpacity
          style={[styles.btn, styles.btnPrimary]}
          onPress={() => setTimer((t) => ({ ...t, running: !t.running }))}
        >
          <Text style={styles.btnPrimaryText}>{timer.running ? "Pause" : "Start"}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btn} onPress={() => setTimer((t) => resetTimer(t))}>
          <Text style={styles.btnText}>Reset</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderSaved = () => (
    <View>
      <View style={styles.card}>
        <Text style={styles.h2}>Load a shared link</Text>
        <Text style={styles.small}>Paste a Soundscape Mixer link hash to load that mix.</Text>
        <View style={styles.row}>
          {presets.slice(0, 3).map((p) => (
            <TouchableOpacity
              key={p.id}
              style={styles.chip}
              onPress={() => {
                const decoded = decodeMix(encodeMix(mixFromPreset(p, sounds), p.id), sounds);
                if (decoded) {
                  setMix(decoded.mix);
                  setPresetId(decoded.presetId);
                  setImportText(p.name);
                }
              }}
            >
              <Text style={styles.chipText}>Try {p.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {importText ? <Text style={styles.muted}>Loaded {importText}</Text> : null}
      </View>
      {saved.length === 0 ? (
        <Text style={[styles.muted, { textAlign: "center", marginTop: 20 }]}>No saved mixes yet.</Text>
      ) : (
        saved.map((item, i) => (
          <View key={i} style={[styles.card, styles.layerHead]}>
            <TouchableOpacity
              style={{ flex: 1 }}
              onPress={() => {
                setMix(item.mix);
                setPresetId(item.presetId || null);
                setTab("mixer");
              }}
            >
              <Text style={styles.layerName}>★ {item.name}</Text>
              <Text style={styles.small}>{describeMix(item.mix, sounds)}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                const next = saved.filter((_, j) => j !== i);
                setSaved(next);
                saveJSON(KEYS.saved, next);
              }}
            >
              <Text style={styles.muted}>✕</Text>
            </TouchableOpacity>
          </View>
        ))
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <Text style={styles.title}>Soundscape Mixer</Text>
        <Text style={styles.muted}>Layer ambient mixes for focus and sleep · {source}</Text>
      </View>
      <View style={styles.tabs}>
        {TABS.map((t) => (
          <TouchableOpacity key={t.id} style={[styles.tab, tab === t.id && styles.tabActive]} onPress={() => setTab(t.id)}>
            <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {tab === "mixer" && renderMixer()}
        {tab === "presets" && renderPresets()}
        {tab === "timer" && renderTimer()}
        {tab === "saved" && renderSaved()}
        <Text style={styles.footer}>Soundscape Mixer · ClayFolks · MIT License</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  title: { color: C.text, fontSize: 24, fontWeight: "800" },
  muted: { color: C.muted },
  small: { color: C.muted, fontSize: 12, marginTop: 2 },
  tabs: { flexDirection: "row", paddingHorizontal: 12, gap: 6 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center", backgroundColor: C.card },
  tabActive: { backgroundColor: C.card2, borderWidth: 1, borderColor: C.teal },
  tabText: { color: C.muted, fontWeight: "600" },
  tabTextActive: { color: C.text },
  content: { padding: 12, paddingBottom: 40 },
  card: { backgroundColor: C.card, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: C.border },
  h2: { color: C.text, fontSize: 17, fontWeight: "700", marginBottom: 4 },
  balance: { flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", marginTop: 10, backgroundColor: C.bg },
  hash: { color: C.accent, fontSize: 12, marginTop: 8 },
  row: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  btn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.card2 },
  btnPrimary: { backgroundColor: C.teal, borderColor: C.teal },
  btnText: { color: C.text, fontWeight: "600" },
  btnPrimaryText: { color: "#06101f", fontWeight: "800" },
  layerHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  layerIcon: { fontSize: 24 },
  layerName: { color: C.text, fontWeight: "700", fontSize: 16 },
  label: { color: C.muted, fontSize: 12, marginTop: 10 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  stepBtn: { width: 32, height: 32, borderRadius: 8, backgroundColor: C.card2, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: C.border },
  stepBtnText: { color: C.text, fontSize: 18, fontWeight: "700" },
  meter: { flex: 1, height: 8, borderRadius: 4, backgroundColor: C.border, overflow: "hidden" },
  meterFill: { height: 8 },
  stepValue: { color: C.text, width: 44, textAlign: "right", fontVariant: ["tabular-nums"] },
  dots: { flexDirection: "row", gap: 4, marginTop: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  modeRow: { flexDirection: "row", backgroundColor: C.bg, borderRadius: 10, padding: 4 },
  modeBtn: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 8 },
  modeBtnActive: { backgroundColor: C.card2 },
  modeText: { color: C.muted, fontWeight: "600" },
  clock: { color: C.text, fontSize: 64, fontWeight: "800", textAlign: "center", marginVertical: 20, fontVariant: ["tabular-nums"] },
  chip: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: C.border },
  chipText: { color: C.text, fontSize: 12 },
  footer: { color: C.muted, textAlign: "center", marginTop: 16, fontSize: 12 },
});
