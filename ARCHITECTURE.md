# Rishify — Complete App Architecture & Flow Guide

Rishify is a zero-ad, local-first music & video streaming application built with **React 19 + TypeScript + Vite + Tailwind CSS v4**, packaged for:
- **Android APK** (Capacitor 7 + native Kotlin plugins + NewPipeExtractor)
- **Windows Desktop EXE** (Electron + `youtubei.js` + Node loopback proxy)
- **Web / PWA** (optional Cloudflare Worker fallback via `VITE_WORKER_URL`)

All user data (playlists, favorites, history, stats, themes, companion state, and offline blobs) is stored locally in **IndexedDB (Dexie)** and **`localStorage`**. There is **no login or server required** in the standalone Android and Windows builds.

---

## 1. High-Level Architecture

```mermaid
flowchart TD
    UI["React UI (src/routes + src/components)"]
    Stores["Zustand Stores (player, theme, ui, offline, companion)"]
    Engine["AudioEngine (src/lib/engine.ts)"]
    API["API Abstraction (src/lib/api.ts)"]
    Ext["On-Device Bridge (src/lib/nativeExtractor.ts)"]
    DB["IndexedDB via Dexie (src/lib/db/)"]

    UI --> Stores
    Stores --> Engine
    Engine --> API
    Engine --> DB
    UI --> DB
    API --> Ext

    Ext -->|Android APK| Kotlin["RishifyExtractorPlugin.kt + RishifyMediaService.kt"]
    Ext -->|Windows EXE| Electron["electron/main.cjs + electron/streaming.cjs"]
    Ext -->|Web / PWA| Worker["Optional Worker API (VITE_WORKER_URL)"]

    Kotlin -->|127.0.0.1 Loopback Proxy| Audio["HTML5 Audio / Video Element"]
    Electron -->|127.0.0.1 Loopback Proxy| Audio
    Kotlin -->|MediaStore / Downloads| LocalFS["Device Storage (Downloads/Songs)"]
    Electron -->|fs / Downloads| LocalFS
```

---

## 2. Directory Map

| Path | Responsibility |
| --- | --- |
| `src/App.tsx` | App shell, routing (`BrowserRouter` / `HashRouter` on desktop), `RouteOverlayGuard`, global `Escape` / `Ctrl+K` / Android back button handlers, periodic health auto-refresh. |
| `src/lib/engine.ts` | Singleton dual-deck `AudioEngine` (play/pause/seek/next/prev, Fisher-Yates shuffle, repeat, gapless preload, crossfade, retry/autoskip, sleep timer, scrobbling, radio autoplay). |
| `src/lib/audioGraph.ts` | Web Audio API graph (10-band EQ, RMS normalization pre-gain, compressor, analyser). Bypassed on standalone APK/Desktop where direct audio is played cleanly. |
| `src/lib/api.ts` | Unified facade for search, suggest, stream resolve, radio, YouTube playlist import, Spotify playlist/album/track import, lyrics, and SponsorBlock. |
| `src/lib/nativeExtractor.ts` | Detects platform (`isDesktopApp`, `isNativeApk`, `isStandaloneApp`), bridges to `window.rishifyDesktop` (Electron) or `RishifyExtractor` (Capacitor), and implements direct `fetchLyricsDirect` + `fetchSponsorBlockDirect`. |
| `src/lib/offline.ts` | Resumable Range downloads into IndexedDB, LRU eviction, customizable download folder (`Songs` default), and export to device Downloads (`saveBlobToLocalDownloads`). |
| `src/lib/lyrics.ts` | In-memory lyrics cache (never caches `{ found: false }`) and binary-search active line lookup (`findActiveLyricIndex`). |
| `src/lib/db/` | Dexie schema & queries for playlists, favorites, recents, play events, offline chunks/blobs/meta, profile. |
| `src/store/` | Zustand stores: `player.ts`, `theme.ts`, `ui.ts`, `offline.ts`, `companion.ts`. |
| `src/theme/` | Design tokens (`tokens.css`), theme presets (`presets.ts`, default `notion-light`), `ThemeProvider.tsx`. |
| `src/components/layout/` | `Sidebar.tsx`, `TopBar.tsx` (MacBook 3-dot window controls on Electron, Refresh button), `MobileNav.tsx`, `CommandPalette.tsx`. |
| `src/components/player/` | `PlayerBar.tsx`, `NowPlaying.tsx` (Spotify-style player + synced Lyrics card), `QueueDrawer.tsx`, `EQPanel.tsx`, `SeekBar.tsx`, `VolumeSlider.tsx`. |
| `src/components/playlist/` | `ImportYouTubePlaylistModal.tsx`, `ImportSpotifyModal.tsx`. |
| `src/components/companion/` | `Companion.tsx` — draggable pixel-art mascot with viewport boundary clamping & dialogue bubble. |
| `src/routes/` | `Home.tsx`, `Search.tsx`, `Library.tsx`, `Playlist.tsx`, `Stats.tsx`, `Settings.tsx`, `Video.tsx`. |
| `android/.../MainActivity.kt` | Registers `RishifyExtractorPlugin`, enables `MIXED_CONTENT_ALWAYS_ALLOW` and `mediaPlaybackRequiresUserGesture = false`, safely resumes WebView timers on pause. |
| `android/.../RishifyExtractorPlugin.kt` | On-device NewPipeExtractor search (with real filters & pagination), InnerTube + NewPipe stream resolver with `probeStream` & deep `1 MiB` PoToken probe, `127.0.0.1` continuous loopback proxy, `saveToDownloads`, `scanLocalAudio`, `spotifyImport`, media notification bridge. |
| `android/.../RishifyMediaService.kt` | Foreground `MediaStyle` notification + `MediaSession` (Previous / Play-Pause / Next, album art, lockscreen/Bluetooth controls, `PARTIAL_WAKE_LOCK`, `WifiLock`). |
| `electron/main.cjs` | Frameless MacBook-style Electron window, IPC handlers (`search`, `suggest`, `resolve`, `radio`, `playlist`, `save-file`, `pick-download-folder`, `scan-local-audio`, `spotify-import`, window controls). |
| `electron/streaming.cjs` | Races InnerTube clients (`VISIONOS`, `IOS`, `ANDROID`, `MWEB`, `ANDROID_VR`), head + deep `1.5 MiB` probe, continuous `512 KiB` `127.0.0.1` loopback proxy with matching `User-Agent` and CORS headers. |
| `electron/preload.cjs` | Exposes `window.rishifyDesktop` safely via `contextBridge`. |

---

## 3. End-to-End Music Playback Flow

```mermaid
sequenceDiagram
    participant U as User
    participant E as AudioEngine (engine.ts)
    participant A as api.ts / nativeExtractor.ts
    participant N as Android Plugin / Electron
    participant P as 127.0.0.1 Loopback Proxy
    participant Y as YouTube / googlevideo.com
    participant M as RishifyMediaService (Android)

    U->>E: Tap track (playQueue / playShuffled)
    E->>E: Check offline IndexedDB blob / local: prefix
    alt Cached offline in IndexedDB
        E-->>E: Create ObjectURL from Blob
    else Online / local file
        E->>A: api.resolveStream(videoId, 'audio')
        A->>N: resolve({ videoId, mode, preferMuxed, excludeClients })
        N->>Y: Probe candidate formats (head + ~1 MiB PoToken check)
        N->>P: Register upstream URL + exact User-Agent
        P-->>E: Return http://127.0.0.1:<port>/stream?id=...
    end
    E->>P: <audio> requests Range: bytes=0-
    P->>Y: Streams 512 KiB chunks continuously with matching UA
    P-->>E: Single continuous HTTP 206 stream (no 5s stutter)
    E->>M: updateMediaNotification (title, artist, artwork, state)
    M-->>U: Shows notification & lockscreen controls + holds WakeLock/WifiLock
```

### Error Recovery & Autoskip
- Permanent errors (`invalid videoid`, `private video`, `video unavailable`, `has been removed`, `no playable stream found`, `sign in to confirm`) immediately autoskip to the next playable track.
- Transient stream errors retry up to **4 times**:
  1. Fresh resolve
  2. Rotate away from the failing client (`excludeClients: [activeClient]`, `preferMuxed: true`)
  3. Full pool retry
- Browser `NotAllowedError` pauses cleanly with *"Tap Play to start audio"* instead of marking a valid track unavailable.
- In `RishifyMediaService.kt`, `AudioManager.requestAudioFocus` is intentionally **not** called because Android WebView's `<audio>` manages its own `AudioFocus` (calling both caused a self-pause loop on Android 14–16).

---

## 4. Search Flow (Filters + Infinite Scroll)

1. User types in `Search.tsx` → `useSearch.ts` debounces input (`250ms`) and fetches suggestions + search results for the active filter (`song`, `video`, `album`, `artist`, `playlist`).
2. **Android (`RishifyExtractorPlugin.kt`):** Passes NewPipe `contentFilters` (`music_songs`, `music_videos`, `music_albums`, `music_artists`, `music_playlists` with standard YouTube fallbacks) and maps `StreamInfoItem`, `PlaylistInfoItem`, and `ChannelInfoItem`. Stores `extractor` + `nextPage` inside `searchSessions` keyed by a `cursor`.
3. **Desktop (`electron/main.cjs`):** Calls `yt.music.search(q, { type })`, picks the matching result bucket, and stores the page object in `searchSessions` for `getContinuation()`.
4. **Infinite Scroll (`Search.tsx`):** An `IntersectionObserver` sentinel at the bottom of the list automatically calls `loadMore()` with the returned `cursor` as you scroll down, deduplicating tracks by `id`.

---

## 5. Downloads & Local Device Music Flow

1. **Folder Selection:** Default download folder is `Songs` (`Downloads/Songs` on Android & Desktop), stored in `localStorage` (`rishify_download_folder_v1`). Users can edit it in **Library → Downloads → Download Folder** (and click **Browse** on Desktop).
2. **Downloading a Track (`src/lib/offline.ts`):**
   - Resolves stream and fetches resumable `256 KiB` Range chunks into IndexedDB (`db.offlineChunks`).
   - Assembles the final `Blob` into `db.offlineBlobs` for instant offline playback in-app.
   - Calls `saveBlobToLocalDownloads()` to write a real audio file (`<Artist> - <Title>.m4a` / `.webm`) to:
     - **Android:** `Downloads/<folder>/` via `MediaStore.Downloads` (Android 10+) or `Environment.DIRECTORY_DOWNLOADS/<folder>` (Android 9-).
     - **Desktop:** `~/Downloads/<folder>/` (or chosen absolute directory) via `rishify:save-file`.
     - **Web:** Browser `<a download>` trigger.
3. **Auto-Scanning Existing Local Songs:**
   - **Android:** `scanLocalAudio()` checks `READ_MEDIA_AUDIO` (API 33+) / `READ_EXTERNAL_STORAGE` (API ≤32), queries `MediaStore.Audio.Media.EXTERNAL_CONTENT_URI`, and returns `local:<contentUri>` tracks. Playback streams the `content://` URI through the `127.0.0.1` loopback proxy with full Range seek support.
   - **Desktop:** `rishify:scan-local-audio` recursively scans the download folder + `~/Music` and returns `local:<fullPath>` tracks played via `pathToFileURL`.

---

## 6. Lyrics Flow

`fetchLyricsDirect()` (`src/lib/nativeExtractor.ts`) uses a **3-stage pipeline**:
1. Clean YouTube noise from title/artist (`(Official Music Video)`, `(Lyrics)`, `[4K]`, `- Topic`, `VEVO`, `feat.`).
2. Try exact match on `https://lrclib.net/api/get`.
3. Fall back to fuzzy search on `https://lrclib.net/api/search?q=...` (preferring synced LRC entries closest to track duration).
4. Fall back to `https://api.lyrics.ovh/v1/<artist>/<title>` for plain lyrics.
- Empty `{ found: false }` results are **not cached** (`src/lib/lyrics.ts`).
- `NowPlaying.tsx` renders a single scrollable Spotify-style view (artwork, transport controls, SeekBar, action row, and a rounded Lyrics card) and scrolls active lines using `scrollIntoView({ block: 'center', behavior: 'smooth' })`.

---

## 7. Spotify & YouTube Import Flow

- **YouTube Import (`ImportYouTubePlaylistModal.tsx`):** Parses playlist URL/ID and calls `yt.getPlaylist` (Desktop) or `PlaylistInfo.getInfo` (Android), saving tracks to Dexie `db.playlists`.
- **Spotify Import (`ImportSpotifyModal.tsx`):** Fetches `https://open.spotify.com/embed/<playlist|album|track>/<id>` natively (no API key or login needed), extracts `__NEXT_DATA__` track titles/artists, and matches each track on YouTube Music via `api.search` in batches of 4 so every imported song plays, shuffles, and downloads natively.

---

## 8. UI Shell, Theme & Overlay Management

- **Default Theme:** `notion-light` (`#ffffff` base, `#f7f7f5` elevated, `#f1f1ef` surface, `#37352f` ink, `#2383e2` accent, `solid` surface). Any legacy `signature` value in `localStorage` auto-migrates to `notion-light`.
- **Desktop Chrome:** Frameless Electron window (`frame: false`) with MacBook-style 3 traffic-light dots (`×`, `−`, `+`) in `TopBar.tsx` and draggable header region.
- **Overlay Safety:** `NowPlaying`, `EQPanel`, and `QueueDrawer` are mutually exclusive in `useUiStore`. `RouteOverlayGuard` (`App.tsx`), `Escape` key, `MobileNav`, and `Sidebar` links automatically call `closeAllOverlays()` so no overlay ever stays stuck over the screen.
- **Companion (`Rishi`):** Clamped to viewport bounds via `getBoundingClientRect()`, dynamically aligns its speech bubble (`left`/`right`, `top`/`bottom`), and uses `pointer-events-none` on its outer dialogue wrapper.

---

## 9. Build & Release Flow (GitHub Actions)

| Workflow | Output | Key Configuration |
| --- | --- | --- |
| `.github/workflows/build-apk.yml` | `rishify-debug-apk` (`app-debug.apk`) | Node 22, Java 21, Gradle `8.14`, AGP `8.8.2`, Kotlin `2.5.0`, `coreLibraryDesugaringEnabled true` (`desugar_jdk_libs:2.1.4`) for Android 11–16 compatibility, `NewPipeExtractor:v0.27.2`. |
| `.github/workflows/build-windows.yml` | `rishify-windows-exe` (NSIS installer + portable `.exe`) | Node 22, `npm install --save youtubei.js`, `npm install --save-dev electron electron-builder`, `CSC_IDENTITY_AUTO_DISCOVERY=false`, `--publish never`, excludes dev tools (`electron`, `electron-builder`, `@capacitor/*`, `typescript`, `vite`, `workbox-*`) from `app.asar`. |

> **Platform Note:** `.apk` files only run on Android, and `.exe` files only run on Windows. For iPhone (iOS), you either need the Web/PWA deployed with a backend `VITE_WORKER_URL` or a separate Capacitor `ios/` build with a Swift extractor plugin compiled on macOS.

---

## 10. App Under-the-Hood Kaise Kaam Karta Hai (Simple Step-by-Step)

### A. Bina Server / Login Ke Gaana Kaise Chalta Hai?
Normal music apps ko ek backend server chahiye hota hai. Rishify **seedha aapke phone ya laptop ke IP se** kaam karta hai:
- **Android APK me:** App ke andar ek native Kotlin plugin (`RishifyExtractorPlugin.kt`) hai jo **NewPipeExtractor** aur **YouTube InnerTube API** se seedha YouTube se audio stream URL nikalta hai.
- **Windows EXE me:** Electron ka main process (`electron/main.cjs` + `electron/streaming.cjs`) **`youtubei.js`** ke through seedha laptop ke Node runtime se stream URL nikalta hai.
- **Data storage:** Playlists, favorites, history, stats aur settings sab aapke device ke **IndexedDB (Dexie)** aur **`localStorage`** me hi rehte hain — kuch bhi bahar kisi database me upload nahi hota.

### B. `127.0.0.1` Loopback Proxy Kyun Hai Aur Kaise Kaam Karta Hai?
YouTube (`googlevideo.com`) ke direct URLs par 3 problems hoti hain:
1. WebView/Browser galat `User-Agent` ya `Origin/Referer` bhejta hai → **`403 Forbidden`**.
2. Ek saath poori file (`bytes=0-`) maangne par YouTube block/throttle karta hai.
3. `https://localhost` page se direct `http://` stream lene par mixed-content / CORS error aata hai.

**Solution:** App khud ke device par ek tiny local server (`http://127.0.0.1:<port>/stream?id=...`) chalata hai:
1. Jab aap kisi gaane par click karte ho, plugin pehle URL ko **probe** karta hai (`bytes=0-127` aur `~1 MiB` offset par) taaki dead/PoToken-blocked URL reject ho jaye.
2. Working URL aur uska exact matching `User-Agent` local proxy me register hota hai.
3. `<audio>` element `http://127.0.0.1:<port>/stream?id=...` se `Range: bytes=0-` maangta hai.
4. Proxy peeche se YouTube se **`512 KiB` ke safe chunks** mangwata hai aur `<audio>` ko **ek hi continuous stream** me pipe karta rehta hai (CORS headers ke saath). Isliye beech me 5-second wala buffer/stutter nahi aata.
5. Agar koi stream fail ho jaye, toh `AudioEngine` automatically dusre client (`VISIONOS` → `ANDROID itag 18` → `ANDROID_VR` → `NewPipe`) par switch karke retry karta hai, aur dead track hone par auto-skip kar deta hai.

### C. Search & Filters Kaise Kaam Karte Hain?
1. Search bar me type karte hi `250ms` debounce ke baad query plugin/Electron ko jati hai.
2. Active filter ke hisaab se YouTube Music filter bheja jata hai:
   - `Songs` → `music_songs` (`StreamInfoItem`)
   - `Videos` → `music_videos` (`StreamInfoItem`)
   - `Albums` → `music_albums` (`PlaylistInfoItem`)
   - `Artists` → `music_artists` (`ChannelInfoItem`)
   - `Playlists` → `music_playlists` (`PlaylistInfoItem`)
3. First page ke saath plugin `nextPage` / `continuation` ko `searchSessions` me save karke UI ko ek `cursor` deta hai.
4. Jaise hi aap niche scroll karte ho, `IntersectionObserver` detect karke wahi `cursor` bhejta hai aur agla page list me jud jata hai (**unlimited scroll**).

### D. Downloads & Phone Ke Existing Songs Kaise Kaam Karte Hain?
1. **Download:** Stream ko `256 KiB` chunks me download karke IndexedDB me save kiya jata hai (fast in-app offline play ke liye), **aur saath me** real audio file (`.m4a`/`.webm`) aapke device ke **`Downloads/<folder>/`** (default: **`Downloads/Songs/`**) me save ki jati hai.
2. **Existing Local Songs:**
   - Android par app `MediaStore.Audio.Media` scan karke phone ke pehle se maujood gaane list me dikhata hai (`id: "local:<contentUri>"`).
   - Desktop par app `Downloads/<folder>` aur `~/Music` folder recursively scan karta hai (`id: "local:<filePath>"`).
   - Jab aap kisi local song ko play karte ho, Android ka loopback proxy us `content://` URI ko Range headers ke saath serve karta hai — isliye seek, pause, notification controls aur shuffle bilkul online gaane jaise hi kaam karte hain.

### E. Lyrics Kaise Aate Hain?
1. YouTube title se kachra hataya jata hai (`(Official Video)`, `(Lyrics)`, `[4K]`, `- Topic`, `VEVO`, `feat.`).
2. Pehle exact match `lrclib.net/api/get` par try hota hai.
3. Na mile toh fuzzy search `lrclib.net/api/search` se best **synced LRC** match uthaya jata hai.
4. Phir bhi na mile toh `api.lyrics.ovh` se plain lyrics laaye jaate hain.
5. `NowPlaying` har tick par current playback time ke hisaab se active line highlight karta hai aur `scrollIntoView` se center me rakhta hai.

### F. Spotify Playlist Import Kaise Hota Hai?
1. User koi public Spotify link (`playlist` / `album` / `track`) paste karta hai.
2. App bina API key ya login ke Spotify ka public embed page (`open.spotify.com/embed/...`) fetch karta hai aur `__NEXT_DATA__` JSON se saare track titles & artists nikal leta hai.
3. Phir un tracks ko 4-4 ke batches me YouTube Music search se match karke aapki local Rishify playlist me save kar diya jata hai.

### G. Background Playback & Notification Player Kaise Chalta Hai?
1. Track play hote hi `useMediaSession.ts` Android ke `RishifyMediaService` ko metadata (title, artist, artwork, duration, state) bhejta hai.
2. `RishifyMediaService` ek foreground **`MediaStyle` notification** (`Previous / Play-Pause / Next`) dikhata hai aur **`PARTIAL_WAKE_LOCK` + `WifiLock`** hold karta hai taaki screen off ya background me jaane par app sleep na ho.
3. `AudioFocus` deliberately service me **nahi** maanga jata — WebView ka `<audio>` khud focus manage karta hai (calls/other apps par pause hone ke liye), taaki service apne hi `<audio>` ko galti se pause na kar de.

