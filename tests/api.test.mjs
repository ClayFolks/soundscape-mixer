import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, loadData } from "../api/server.js";

const db = loadData();
const server = await new Promise((resolve) => {
  const s = createServer({ data: db }).listen(0, "127.0.0.1", () => resolve(s));
});
const base = "http://127.0.0.1:" + server.address().port;
const get = async (p) => {
  const res = await fetch(base + p);
  const type = res.headers.get("content-type") || "";
  return { status: res.status, type, body: type.includes("json") ? await res.json() : await res.text() };
};
const post = async (p, body) => {
  const res = await fetch(base + p, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

after(() => server.close());

test("GET /api/health returns service summary", async () => {
  const { status, body } = await get("/api/health");
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.service, "soundscape-mixer");
  assert.equal(body.sounds, db.sounds.length);
  assert.equal(body.presets, db.presets.length);
});

test("GET /api/sounds lists catalog and /:id returns one sound or 404", async () => {
  const all = await get("/api/sounds");
  assert.equal(all.body.count, 7);
  const rain = await get("/api/sounds/rain");
  assert.equal(rain.body.name, "Rain");
  const miss = await get("/api/sounds/nope");
  assert.equal(miss.status, 404);
  assert.equal(miss.body.error, "not_found");
});

test("GET /api/presets filters by tag and sound; /:id adds hash and summary", async () => {
  const all = await get("/api/presets");
  assert.equal(all.body.count, db.presets.length);
  const sleep = await get("/api/presets?tag=sleep");
  assert.ok(sleep.body.count >= 2 && sleep.body.presets.every((p) => p.tags.includes("sleep")));
  const vinyl = await get("/api/presets?sound=vinyl");
  assert.ok(vinyl.body.count >= 2 && vinyl.body.presets.every((p) => "vinyl" in p.mix));
  const one = await get("/api/presets/rainy-cafe");
  assert.equal(one.status, 200);
  assert.match(one.body.hash, /^#mix=.*preset=rainy-cafe$/);
  assert.ok(one.body.summary.includes("Rain"));
  assert.equal((await get("/api/presets/nope")).status, 404);
});

test("GET /api/timer returns pomodoro defaults", async () => {
  const { status, body } = await get("/api/timer");
  assert.equal(status, 200);
  assert.equal(body.modes.length, 3);
  assert.equal(body.longBreakEvery, 4);
});

test("POST /api/mix/encode and decode round-trip", async () => {
  const enc = await post("/api/mix/encode", { mix: { rain: { volume: 70, tone: 40 }, vinyl: 25 } });
  assert.equal(enc.status, 200);
  assert.equal(enc.body.hash, "#mix=rain.70.40_vinyl.25.50");
  const dec = await get("/api/mix/decode?hash=" + encodeURIComponent("https://example.com/x/" + enc.body.hash));
  assert.equal(dec.status, 200);
  assert.equal(dec.body.mix.rain.volume, 70);
  assert.equal(dec.body.mix.vinyl.on, true);
  assert.ok(dec.body.filterHz.rain > 0);
  const viaPreset = await post("/api/mix/encode", { presetId: "sleep-drift" });
  assert.match(viaPreset.body.hash, /preset=sleep-drift/);
  const decPost = await post("/api/mix/decode", { hash: viaPreset.body.hash });
  assert.equal(decPost.body.presetId, "sleep-drift");
});

test("mix endpoints validate input", async () => {
  assert.equal((await post("/api/mix/encode", {})).status, 400);
  assert.equal((await post("/api/mix/encode", "{bad json")).status, 400);
  assert.equal((await post("/api/mix/encode", { presetId: "nope" })).status, 404);
  assert.equal((await get("/api/mix/decode")).status, 400);
  const bad = await get("/api/mix/decode?hash=%23mix%3Dghost.1.1");
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, "invalid_mix");
});

test("unknown API routes are 404 JSON and static web app is served", async () => {
  const miss = await get("/api/unknown");
  assert.equal(miss.status, 404);
  assert.equal(miss.body.error, "not_found");
  const home = await get("/");
  assert.equal(home.status, 200);
  assert.ok(home.type.includes("text/html"));
  assert.ok(home.body.includes("Soundscape Mixer"));
  const manifest = await get("/manifest.webmanifest");
  assert.equal(manifest.status, 200);
  assert.ok(manifest.type.includes("manifest"));
  const traversal = await get("/../package.json");
  assert.equal(traversal.status, 404);
  const method = await fetch(base + "/api/health", { method: "DELETE" });
  assert.equal(method.status, 405);
});
