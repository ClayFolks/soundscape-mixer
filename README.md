# Soundscape Mixer

A Web Audio focus studio that layers synthesized rain, fireplace, ocean surf, café murmur, vinyl hiss, and brown and pink noise with custom sliders, curated presets, a live visualizer, a Pomodoro focus timer, a sleep timer, and shareable mix links. Every sound is generated live in the browser, so there are no audio files to download.

**Live Demo:** [https://clayfolks.github.io/soundscape-mixer/](https://clayfolks.github.io/soundscape-mixer/)

## Free vs. Pro

The web app is free for its core features (about 25–29% of the features). A one-time license key unlocks the rest.

**Free for everyone:**

- 2 of 7 layers: Rain and Brown noise, with volume sliders
- 2 of 8 presets: Deep Focus, plus one more preset you can play
- Master volume, play/pause

**Pro unlocks:**

- Remaining 5 layers (Fireplace, Ocean Surf, Café Murmur, Vinyl Hiss, Pink Noise)
- Per-layer tone controls
- Master visualizer
- Remaining 6 presets
- Shareable mix links
- Saved mixes
- Pomodoro focus timer
- Sleep timer

- [$4.99 App Pro License](https://payhip.com/b/GjZU9)
- [$19.99 ClayFolks All-Access Pass (All 12 Apps)](https://payhip.com/b/DQT94)

To activate, click **Unlock Pro** in the app and paste the license key from your Payhip download PDF.
The key is checked on your device, and Pro stays unlocked in that browser until you click **Clear / Lock**.

## Key Features

- **Layered Sound Mixer:** Switch on any combination of 8 synthesized layers (Rain, Fireplace, Ocean Surf, Café Murmur, Vinyl Hiss, Brown Noise, Pink Noise, and more). Each layer has a volume slider and a tone control (brightness, warmth, distance, presence, crispness, or depth).
- **Zero Audio Files:** All ambience is synthesized with the Web Audio API from noise generators, filters, and randomized droplet, crackle, and clink events.
- **Master Visualizer:** Live frequency spectrum bars, a waveform trace, and a mix-balance bar showing how much each active layer contributes.
- **Focus Presets:** 8 curated mixes such as Rainy Café, Deep Focus, Cabin Night, Seaside Reading, Lo-fi Study Room, Storm Shelter, Sleep Drift, and Quiet Library.
- **Shareable Mix Links:** The current mix is encoded into the URL hash, so a link restores the exact layers, volumes, and tones.
- **Saved Mixes:** Save favorite mixes in `localStorage`, then reload or delete them.
- **Pomodoro Focus Timer:** Focus, short break, and long break modes with adjustable durations, a progress ring, a daily session counter, and an option to start the mix with focus sessions and pause it on breaks.
- **Sleep Timer & Master Volume:** Fade out after 15, 30, 45, or 60 minutes, and control overall loudness.
- **Offline-Ready PWA:** Installable, works offline, and falls back to bundled JSON when the REST API is unavailable (for example on GitHub Pages).

## Screenshots

| Mixer & Visualizer | Focus Presets |
| --- | --- |
| ![Mixer and visualizer while playing](docs/screenshots/desktop.png) | ![Focus presets](docs/screenshots/presets.png) |

| Sound Layers & Pomodoro Timer |
| --- |
| ![Sound layers and Pomodoro timer](docs/screenshots/layers.png) |

| Mobile Viewport |
| --- |
| <img src="docs/screenshots/mobile.png" alt="Mobile view" width="320"> |

## Stack & Project Structure

- `web/` — Zero-build plain HTML, CSS, and ES-module JavaScript PWA with relative paths, `manifest.webmanifest`, and offline `sw.js`.
- `data/` — Canonical JSON datasets (`sounds.json`, `presets.json`, `timer.json`), synced to `web/data/` and `mobile/data/` via `npm run sync`.
- `api/` — Zero-dependency Node.js RESTful API (`/api/health`, `/api/sounds`, `/api/sounds/:id`, `/api/presets`, `/api/presets/:id`, `/api/timer`, `/api/mix/encode`, `/api/mix/decode`) that also serves `/web`.
- `mobile/` — Complete React Native (Expo) app with Mixer, Presets, Timer, and Saved tabs, sharing the same mix engine and JSON data.
- `tests/` — Node built-in test runner suite covering the mix engine, share-link encoding, timer logic, data integrity, REST API endpoints, PWA/manifest checks, and credit rules.

## Running Locally

### 1. Web App + REST API
```bash
npm install
npm test
npm start
# Open http://localhost:3000
```

### 2. Encode and decode a mix via the REST API
```bash
curl -X POST http://localhost:3000/api/mix/encode \
  -H "Content-Type: application/json" \
  -d '{"presetId":"rainy-cafe"}'

curl "http://localhost:3000/api/presets?tag=focus"
```

### 3. Sync Canonical Data (after editing `data/` or `web/js/mix.js`)
```bash
npm run sync
```

### 4. React Native (Expo) Mobile App
```bash
cd mobile
npm install
npm start
```

## License

MIT License — see [LICENSE](LICENSE) for details.
