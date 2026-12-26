# Acoustic Focus Console

**Soundscape Mixer**, rebuilt as a serious acoustic focus and ambient sound engineering console. Build soundscapes from procedurally synthesized noise generators and environments with the Web Audio API, shape each channel with faders, stereo pan, mute/solo and filters, watch the live FFT spectrum and output meters, and run deep-work sessions with gentle fades.

**Live app:** [https://clayfolks.github.io/soundscape-mixer/](https://clayfolks.github.io/soundscape-mixer/)

## Free vs. Pro

**Free for everyone:**

- White, pink and brown noise generators plus rain
- Per-channel faders, stereo pan and mute
- Master level, real-time FFT spectrum and stereo level meters
- Deep-work / Pomodoro session timer with fade-in and fade-out
- Three built-in scenes

**Pro unlocks:**

- Thunder, wind, ocean surf, café murmur, library room tone and binaural focus channels
- Solo
- Per-channel high-pass, low-pass and parametric peak EQ with response curve
- Binaural carrier and beat controls
- Additional built-in scenes, saved scenes, and scene JSON import/export

- [$4.99 App Pro License](https://payhip.com/b/GjZU9)
- [$29.99 ClayFolks All-Access Pass](https://payhip.com/b/DQT94)

To activate, click **Unlock Pro** and paste the license key from your Payhip download. Previously issued keys remain valid.

## Features

- **Synthesis:** white noise, Paul Kellet pink noise (−3 dB/octave), integrated brown noise (−6 dB/octave), rain with droplet transients, thunder rolls, gusting wind, ocean swells, café murmur, library room tone, and a binaural pair routed to left and right ears.
- **Channel strips:** audio-taper faders, pan, mute, solo, and an EQ shortcut.
- **Channel EQ:** high-pass (20–2000 Hz), low-pass (200–20000 Hz), and a parametric peak (±18 dB, adjustable Q) with a computed frequency-response curve.
- **Analysis:** FFT 2048 spectrum on a logarithmic frequency axis and stereo RMS/peak meters in dBFS.
- **Sessions:** focus, short break and long break cycles, configurable fades, automatic sound during focus, session log and daily completed-session count.
- **Scenes:** built-in scenes, user scenes in `localStorage`, JSON import/export.
- **Keyboard shortcuts:** Space play/stop, M master mute, 1–4 views, T theme.

## Programming Languages & Tech Stack

- **Languages:** HTML5, CSS3, JavaScript (ES modules), JSON
- **Audio:** Web Audio API (AudioBuffer sources, BiquadFilterNode, StereoPannerNode, AnalyserNode, GainNode)
- **Graphics:** High-DPI HTML5 Canvas for the spectrum analyzer and EQ response curve
- **Web:** Zero-build progressive web app with service worker and web manifest
- **API:** Node.js RESTful API for sounds, presets, timer data and mix encoding
- **Mobile:** React Native (Expo) companion app
- **Testing:** Node.js built-in test runner (`node --test`)
- **Hosting:** GitHub Pages (`gh-pages` branch)

## Project Structure

- `web/` — the web app (`index.html`, `css/styles.css`, `js/app.js`, `js/console-core.js`, `js/console-engine.js`, `js/pro-gate.js`)
- `data/` — JSON sounds, presets and timer data for the API and mobile app
- `api/` — RESTful API
- `mobile/` — React Native (Expo) app
- `tests/` — console core, mix engine, data, API and PWA tests

## Running Locally

```bash
npm install
npm test
npm start
```

## License

MIT License — see [LICENSE](LICENSE). Copyright (c) 2026 ClayFolks.
