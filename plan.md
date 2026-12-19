# plan.md — Rishify Standalone Android APK (Zero-Server Edition)

> Companion to `design.md`.
> **Original Web/PWA Repo:** `E:\claude projects\rishify` (Live Worker: `https://rishify.rishify.workers.dev`)
> **New APK Project:** `E:\claude projects\rishify_app`
> **Goal:** A **zero-server, zero-login, zero-limit standalone Android APK** (`rishify.apk`) that works like **Snaptube / NewPipe / InnerTune** — send the `.apk` directly to friends, install, and play. No Cloudflare Worker 100k limit, no `APP_PASSPHRASE`, no server cost.

---

## 1. Recommended Tech Stack (Why NOT Rewrite in React Native?)

| Approach | Pros | Cons | Verdict |
|---|---|---|---|
| **Capacitor + Existing React 19 UI + Native Kotlin Plugin (On-Device Extractor)** | Reuses **100%** of already-built Rishify UI (all 9 themes, Dark Sakura + falling petals, real pixel/cozy/rounded fonts, Rishi companion, EQ, playlists, YouTube import, lyrics, Stats, Video Mode). Native Android HTTP has **no CORS**. Uses each phone's own IP (zero bot-check, ₹0 cost). Builds a real `.apk` + background audio service. | Needs Android SDK **or** free GitHub Actions CI to compile the `.apk`. | **✅ RECOMMENDED** |
| **React Native / Expo (from scratch)** | Native UI controls | Would require **rebuilding the entire UI, CSS themes, falling petals, pixel fonts, Web Audio 10-band EQ, Dexie vault, and Rishi canvas** from scratch (weeks of rework). | ❌ Not recommended |
| **Pure Native Kotlin (Compose)** | Smallest APK (~8–15 MB) | Same full UI rewrite from scratch; loses existing `design.md` web codebase. | ❌ Not recommended |

### Final Stack for `rishify_app`
- **UI Shell:** Existing Rishify React 19 + TypeScript + Tailwind v4 + Zustand + Dexie (`web/src` copied/adapted from `E:\claude projects\rishify`)
- **Android Runtime:** **Capacitor 7** (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`)
- **On-Device YouTube Engine (replaces Cloudflare Worker):**
  - **Custom Capacitor Kotlin Plugin (`RishifyExtractorPlugin`)** using **`NewPipeExtractor`** (or `youtubei.js` over native `CapacitorHttp` with zero CORS)
  - Runs **100% on the user's phone** using their own Wi-Fi / 4G / 5G IP:
    - `search(q, type)` → YouTube Music / YouTube search
    - `suggest(q)` → search autocomplete
    - `resolve(videoId, mode)` → direct audio/video stream URL (no Worker proxy, no HMAC token!)
    - `playlist(urlOrId)` → import Public/Unlisted YouTube & YouTube Music playlists
    - `radio(videoId, exclude)` → Up Next / automix continuation
  - `lyrics` (LRCLIB) & `sponsorblock` called directly from the phone via HTTPS (both are free public APIs with CORS open!)
- **Background Playback & Offline:**
  - Native Android MediaSession / foreground audio service (so music keeps playing with screen off + lockscreen controls)
  - Existing Dexie IndexedDB / Capacitor Filesystem offline vault (songs saved on device work with zero internet)
- **APK Build Pipeline:**
  - **Option A (Zero disk bloat on PC):** GitHub Actions free runner compiles & signs `rishify.apk` on every push (uploads `.apk` as a downloadable artifact!).
  - **Option B (Local):** Install Android SDK Command-Line Tools on `E:\Android\Sdk` and run `gradlew assembleDebug` / `assembleRelease`.

---

## 2. Current Environment Check (`2026-12-19`)

| Tool | Status | Path / Notes |
|---|---|---|
| `node` | ✅ Installed | `D:\node js setup\node.exe` |
| `npm` | ✅ Installed | `D:\node js setup\npm.ps1` |
| `java` / `javac` | ✅ Installed | `C:\Program Files\Common Files\Oracle\Java\javapath\` |
| `gradle` | ℹ️ Not needed globally | Capacitor Android ships `gradlew.bat` |
| `ANDROID_HOME` / Android SDK / `adb` | ❌ Not installed | Install Android Command-Line Tools on `E:\Android\Sdk` **or** build APK on GitHub Actions (free, zero `C:\` disk usage) |

---

## 3. Progress Summary — What Is Already Completed

Copied/carried over from `E:\claude projects\rishify`:

- [x] **Core Design & UI System (`design.md`) — 100% Built**
  - Token architecture (`tokens.css`) with zero hardcoded colors in components
  - **9 Built-in Themes:** Signature (default indigo-ink + pink), Daylight, AMOLED, Cozy, **Dark Sakura (with falling SVG petals)**, Pixel, Game Boy, Hacker, Aurora
  - **Real Self-Hosted Fonts (`@fontsource`):** `Press Start 2P`, `Silkscreen`, `VT323` (Pixel + Arcade CRT), `Fraunces` + `Nunito` (Cozy), `Instrument Serif` (Editorial), `Baloo 2` + `Quicksand` (Rounded), `Plus Jakarta Sans` + `Inter` + `JetBrains Mono` (Modern/Terminal)
  - Pre-paint inline theme boot script (zero flash)
  - Animated `RishifyMark` + per-theme `Splash` screen
  - Floating rounded panel layout + `Ctrl/Cmd + K` Command Palette
  - **Rishi Pixel Companion:** Original CC0 128×256 sprite sheet (8 animations), draggable, poke replies, EN + Hinglish dialogues, first-launch intro & tour
  - **Settings / Profile / Theme Studio:** WCAG contrast check, `.rishify-theme.json` export/import, SVG-safe WebP avatar upload
- [x] **Music Features — 100% Built**
  - Dual-deck gapless audio engine + 10-band EQ + presets + live FFT spectrum + crossfade (`0–12s`) + RMS loudness normalization + speed (`0.5x–2.0x`) + sleep timer
  - Search + suggestions + History + Favorites + Recents + Playlists
  - **YouTube Playlist Import by URL/ID** + `Sync New Tracks` button
  - Endless non-repeating Radio + `Made for You` mixes
  - Synced LRCLIB lyrics (scroll-sync + tap-to-seek)
  - `/stats` + `Rishify Wrapped`
  - Offline Download Vault (chunked storage, resume, storage meter, LRU cap)
  - Video Mode with SponsorBlock skip + PiP + audio/video handoff
- [x] **Cloudflare Worker Reference Backend (Completed & Live)**
  - Deployed at `https://rishify.rishify.workers.dev` (kept only as an optional backup for browser users; **NOT required by the APK**).

---

## 4. What Is New / Left to Build for `rishify.apk`

### Phase A1 — Project Bootstrap in `E:\claude projects\rishify_app`
- [ ] Copy `web/` source from `E:\claude projects\rishify\web` into `E:\claude projects\rishify_app`
- [ ] Add **Capacitor 7** (`@capacitor/core`, `@capacitor/cli`, `@capacitor/android`) and initialize `android/` platform (`appId: "com.rishify.app"`, `appName: "Rishify"`)
- [ ] Set `webDir: "dist"` in `capacitor.config.ts` and configure Rishify app icons + splash screen
- [ ] **Remove login requirement in APK mode:** auto-unlock immediately (`authStatus = 'unlocked'`) — zero passphrase gate, zero Worker health check badge

### Phase A2 — On-Device API Adapter (Kill the Server!)
- [ ] Refactor `web/src/lib/api.ts` behind a clean transport interface:
  - `native` mode (inside APK) → calls on-device Kotlin extractor plugin (zero server, zero login, zero CORS!)
  - `web` mode (optional browser fallback) → keeps existing `/api/*` Worker calls
- [ ] Implement direct HTTPS calls on-device for:
  - **Lyrics** → `https://lrclib.net/api/get`
  - **SponsorBlock** → `https://sponsor.ajay.app/api/skipSegments`

### Phase A3 — Native Android Kotlin Extractor Plugin (`NewPipeExtractor` / Innertube)
- [ ] Add `NewPipeExtractor` (or direct Innertube HTTP client via OkHttp) to `android/app/build.gradle`
- [ ] Expose `@CapacitorPlugin(name = "RishifyExtractor")` with methods:
  - `search(query, type, page)`
  - `suggest(query)`
  - `resolve(videoId, mode)` → returns direct `googlevideo.com` URL + MIME + bitrate + duration + expiry (no Worker proxy needed!)
  - `playlist(urlOrId)` → returns title, author, artwork, tracks (up to 500+)
  - `radio(videoId, exclude)` → returns Up Next continuation tracks
- [ ] Handle local retry / stream URL refresh seamlessly on the phone

### Phase A4 — Native Android Experience & Background Playback
- [ ] Foreground Media Service / MediaSession integration (background audio with screen locked, notification play/pause/next/prev, lockscreen artwork)
- [ ] Save offline downloads cleanly to app-private Android storage (optional: **Export MP3/M4A to Music folder** like Snaptube!)
- [ ] Back button handling (close modal/sheet/Now Playing before exiting app)
- [ ] Status bar & navigation bar colors dynamically synced to the active Rishify theme (Signature, Dark Sakura, AMOLED, Daylight, Pixel, etc.)

### Phase A5 — APK Build & Distribution
- [ ] Configure **GitHub Actions** workflow (`.github/workflows/build-apk.yml`) to build & upload signed `rishify-debug.apk` / `rishify-release.apk` automatically (or build locally if Android SDK is installed on `E:\Android\Sdk`)
- [ ] Test `.apk` on real Android phone:
  - Zero login on first launch → straight to Home + Rishi intro
  - Search & play 10+ songs on mobile data & Wi-Fi (confirm zero Worker calls, zero bot-checks)
  - Screen-off background playback + lockscreen controls
  - Import YouTube playlist by link & download offline
  - Airplane mode offline playback
  - Switch themes: **Dark Sakura (falling petals)**, **Pixel (8-bit fonts)**, **AMOLED**

### Phase A6 — Optional Polish
- [ ] In-app "Check for Updates" (compares version against GitHub Releases JSON — zero server!)
- [ ] Code-split `Settings`, `Stats`, and `Video` routes so initial JS drops under 200 kB gzipped
- [ ] Share-to-Rishify Android intent (share any YouTube song/playlist link directly from YouTube app → opens in Rishify!)

---

## 5. Key Principles for the APK Edition
1. **Zero central server:** Nothing depends on Cloudflare Workers, paid APIs, or your PC.
2. **Every user uses their own phone & IP:** 5 friends or 5,000 friends — no shared quota, no rate-limit collision.
3. **Zero login / zero keys:** Open APK → straight to music.
4. **Full UI parity:** Keep all 9 themes, falling Sakura petals, real pixel/cozy/rounded fonts, Rishi companion, EQ, lyrics, playlists, and Stats from `design.md`.
5. **Original codebase stays safe:** `E:\claude projects\rishify` remains untouched as the live web backup.
