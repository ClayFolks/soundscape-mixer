// Made by Farbod Yekta.
/**
 * Soundscape Mixer REST API (Node built-in http, zero dependencies).
 * Serves the sound catalog, curated presets, timer defaults, mix share-link
 * encoding/decoding, and hosts the static /web PWA when run via "npm start".
 */
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { decodeMix, describeMix, encodeMix, mixFromPreset, toneToFrequency } from "../web/js/mix.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

export function loadData(dir) {
  const base = dir || path.join(root, "data");
  const read = (name) => JSON.parse(readFileSync(path.join(base, name + ".json"), "utf8"));
  return { sounds: read("sounds"), presets: read("presets"), timer: read("timer") };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJSON(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  });
  res.end(text);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("Request body too large"), { status: 413, code: "payload_too_large" }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Body must be valid JSON"), { status: 400, code: "bad_request" }));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  const webRoot = path.join(root, "web");
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(webRoot, rel));
  if (!file.startsWith(webRoot) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
}

/** Normalizes a mix sent by a client into the full internal mix shape. */
function normalizeMix(input, sounds) {
  const mix = {};
  for (const s of sounds) {
    const cfg = input && typeof input === "object" ? input[s.id] : undefined;
    if (cfg && typeof cfg === "object") {
      mix[s.id] = {
        on: cfg.on !== false,
        volume: clampNum(cfg.volume, s.defaults.volume),
        tone: clampNum(cfg.tone, s.defaults.tone),
      };
    } else if (typeof cfg === "number") {
      mix[s.id] = { on: cfg > 0, volume: clampNum(cfg, 0), tone: s.defaults.tone };
    } else {
      mix[s.id] = { on: false, volume: s.defaults.volume, tone: s.defaults.tone };
    }
  }
  return mix;
}

function clampNum(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(100, Math.max(0, n)));
}

export function createServer(options) {
  const opts = options || {};
  const db = opts.data || loadData();
  const soundIds = new Set(db.sounds.map((s) => s.id));

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const q = url.searchParams;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      res.end();
      return;
    }

    try {
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        if (req.method !== "GET" && req.method !== "POST") {
          return sendJSON(res, 405, { error: "method_not_allowed", message: "Use GET or POST" });
        }

        if (pathname === "/api/health" && req.method === "GET") {
          return sendJSON(res, 200, {
            ok: true,
            service: "soundscape-mixer",
            sounds: db.sounds.length,
            presets: db.presets.length,
          });
        }

        if (pathname === "/api/sounds" && req.method === "GET") {
          return sendJSON(res, 200, { count: db.sounds.length, sounds: db.sounds });
        }

        let m = pathname.match(/^\/api\/sounds\/([\w-]+)$/);
        if (m && req.method === "GET") {
          const s = db.sounds.find((x) => x.id === m[1]);
          if (!s) return sendJSON(res, 404, { error: "not_found", message: "Unknown sound" });
          return sendJSON(res, 200, s);
        }

        if (pathname === "/api/presets" && req.method === "GET") {
          let list = db.presets;
          const tag = q.get("tag");
          const sound = q.get("sound");
          if (tag) list = list.filter((p) => p.tags.includes(tag.toLowerCase()));
          if (sound) list = list.filter((p) => sound in p.mix);
          return sendJSON(res, 200, { count: list.length, presets: list });
        }

        m = pathname.match(/^\/api\/presets\/([\w-]+)$/);
        if (m && req.method === "GET") {
          const p = db.presets.find((x) => x.id === m[1]);
          if (!p) return sendJSON(res, 404, { error: "not_found", message: "Unknown preset" });
          const mix = mixFromPreset(p, db.sounds);
          return sendJSON(res, 200, { ...p, fullMix: mix, hash: encodeMix(mix, p.id), summary: describeMix(mix, db.sounds) });
        }

        if (pathname === "/api/timer" && req.method === "GET") {
          return sendJSON(res, 200, db.timer);
        }

        if (pathname === "/api/mix/encode" && req.method === "POST") {
          const body = await readBody(req);
          let mix;
          if (body.presetId) {
            const p = db.presets.find((x) => x.id === body.presetId);
            if (!p) return sendJSON(res, 404, { error: "not_found", message: "Unknown preset" });
            mix = mixFromPreset(p, db.sounds);
          } else {
            if (!body.mix || typeof body.mix !== "object") {
              return sendJSON(res, 400, { error: "bad_request", message: "Provide a mix object or presetId" });
            }
            mix = normalizeMix(body.mix, db.sounds);
          }
          const hash = encodeMix(mix, body.presetId || null);
          return sendJSON(res, 200, { hash, summary: describeMix(mix, db.sounds), mix });
        }

        if (pathname === "/api/mix/decode" && (req.method === "GET" || req.method === "POST")) {
          const body = req.method === "POST" ? await readBody(req) : {};
          let hash = req.method === "POST" ? body.hash : q.get("hash");
          if (typeof hash !== "string" || !hash) {
            return sendJSON(res, 400, { error: "bad_request", message: "Provide a hash" });
          }
          const idx = hash.indexOf("#");
          if (idx >= 0) hash = hash.slice(idx);
          const decoded = decodeMix(hash.startsWith("#") ? hash : "#" + hash, db.sounds);
          if (!decoded) return sendJSON(res, 400, { error: "invalid_mix", message: "Hash does not contain a known mix" });
          const frequencies = {};
          for (const s of db.sounds) {
            if (decoded.mix[s.id].on) frequencies[s.id] = toneToFrequency(decoded.mix[s.id].tone, s.filter);
          }
          return sendJSON(res, 200, { ...decoded, summary: describeMix(decoded.mix, db.sounds), filterHz: frequencies });
        }

        return sendJSON(res, 404, { error: "not_found", message: "Unknown API route" });
      }

      if (opts.static === false) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
        res.end("Not found");
        return;
      }
      serveStatic(req, res, url.pathname);
    } catch (err) {
      const status = err.status || 500;
      sendJSON(res, status, { error: err.code || "internal_error", message: status === 500 ? "Unexpected server error" : err.message });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, () => {
    console.log("Soundscape Mixer running at http://localhost:" + port);
  });
}
