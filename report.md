# Rishify App — Audit & Fix Report

**Date:** 2026-12-20  
**Scope:** Full project audit across web/PWA (`src/`), Electron desktop (`electron/`), and Android Capacitor (`android/`, `native-plugin/`, `capacitor.config.ts`).

---

## 1. Stream Line & Playback Pipeline Audit

### Issues Found & Fixed
1. **Desktop (`excludeClients`) not forwarded during stream recovery**
   - **Location:** `src/lib/api.ts` (`api.resolveStream`), `src/lib/nativeExtractor.ts` (`RishifyExtractorPlugin.resolve`)
   - **Problem:** When `src/lib/engine.ts` (`recoverActiveTrack`) retried a failed stream on attempt 2 with `excludeClients: [this.activeClient]`, `api.resolveStream` did not forward `excludeClients` to the on-device `local.resolve(...)` bridge. As a result, Electron's `streamService.resolveStream` (`electron/streaming.cjs`) could re-pick the same failing InnerTube client instead of rotating to another client.
   - **Fix:** Added `excludeClients?: string[]` to `RishifyExtractorPlugin['resolve']` in `src/lib/nativeExtractor.ts` and forwarded `excludeClients: options?.excludeClients` in `api.resolveStream` (`src/lib/api.ts`).

2. **Dangling fetch timeout timer in Electron InnerTube `customFetch`**
   - **Location:** `electron/streaming.cjs` (`createStreamService` -> `getClient` -> `customFetch`)
   - **Problem:** `setTimeout(abort, UPSTREAM_FETCH_TIMEOUT_MS)` was scheduled for every InnerTube API request, but `clearTimeout(timer)` was missing in the `finally` block after `fetch` settled.
   - **Fix:** Added `clearTimeout(timer)` inside the `finally` block in `electron/streaming.cjs`.

### Verified Stream Architecture
- **Electron (`electron/main.cjs` + `electron/streaming.cjs`):** Races InnerTube clients (`VISIONOS`, `IOS`, `ANDROID`, `MWEB`, `ANDROID_VR`), probes both head (`0-127`) and deep offset (`~1.5 MiB`) to filter out PoToken-gated adaptive audio streams, and serves streams through a `127.0.0.1` loopback HTTP proxy with matching `User-Agent`, `256 KiB` Range cap, and CORS headers for Web Audio routing.
- **Android (`android/app/src/main/java/com/rishify/app/plugin/RishifyExtractorPlugin.kt` & `native-plugin/RishifyExtractorPlugin.kt`):** Both copies are identical (`NewPipeExtractor:v0.27.2`, `okhttp:4.12.0`). Resolves audio via `VISIONOS` InnerTube -> NewPipe fallback, and video via `ANDROID` / `ANDROID_VR` muxed progressive streams -> NewPipe fallback, served over a `127.0.0.1` loopback proxy with `256 KiB` Range capping and CORS headers.
- **Engine (`src/lib/engine.ts`):** Dual-deck `AudioGraph` with up to 4 recovery attempts, 429 exponential backoff, offline IndexedDB blob playback, and session-only `unavailableIds` marking.
- **Audio Engine Autoskip & Error Handling (`src/lib/engine.ts`):**
  - **Sequential `computeNextIndex`:** Fixed sequential advance (`!shuffle`) to skip tracks already marked in `unavailableIds` (including `repeat === 'all'` wrap-around).
  - **Immediate autoskip on permanent stream failures:** Added `isPermanentStreamError` (`invalid videoid`, `private video`, `video unavailable`, `not available`, `has been removed`, `no playable stream found`, `no stream clients available`, `sign in to confirm`) so dead/deleted tracks auto-skip immediately in `loadAndPlayIndex` and `recoverActiveTrack` instead of burning 4 multi-client retry races.
  - **Autoplay `NotAllowedError` / `AbortError` guard:** `playResolvedOnActiveDeck` no longer treats browser `NotAllowedError` or `AbortError` as a broken stream—`NotAllowedError` pauses cleanly with `'Tap Play to start audio'` instead of marking valid tracks unavailable.

---

## 2. Default Theme Replacement (Pinkish `signature` -> `notion-light`)

### Issues Found & Fixed
1. **Default pinkish theme (`signature`) across Web, Desktop, and Android**
   - **Problem:** The app defaulted to `signature` (`#0f0d1c` dark indigo background, `#ff7eb0` pink accent) across theme presets, pre-paint HTML boot, Electron window background, Capacitor splash/status bar, and PWA manifest.
   - **Fix:**
     - Replaced `signature` with **`notion-light`** (`#ffffff` base, `#f7f7f5` elevated/sidebar, `#f1f1ef` surface, `#e6e6e3` border, `#37352f` ink, `#2383e2` accent, `#0f7b6c` secondary accent, `solid` surface) in `src/theme/presets.ts`, `src/theme/tokens.css`, and `src/store/theme.ts`.
     - Added automatic migration in `loadThemeState()` (`src/store/theme.ts`) and `index.html` pre-paint script so any existing `localStorage` entry with `theme: 'signature'` cleanly switches to `notion-light`.
     - Updated boot/shell colors in `index.html`, `public/manifest.webmanifest`, `public/favicon.svg`, `electron/main.cjs` (`backgroundColor: '#ffffff'`), and `capacitor.config.ts` (`backgroundColor: '#ffffff'`, `SplashScreen.backgroundColor: '#ffffff'`, `StatusBar.style: 'LIGHT'`).
     - Updated companion theme reactions in `src/companion/dialogues/en.ts` and `src/companion/dialogues/hinglish.ts`.

2. **Hardcoded dark hex backgrounds breaking Light mode legibility**
   - **Problem:** Several drawers, banners, and route hero cards used hardcoded dark hex backgrounds (`#0e0e10`, `#141414`, `#161618`, `#0e2618`, `#121214`, `#121814`) while inheriting `text-[var(--text)]` (`#37352f` in Notion Light).
   - **Fix:** Replaced hardcoded dark backgrounds with CSS theme tokens (`var(--bg-elev)`, `var(--bg-base)`, `var(--surface)`, `var(--surface-container-high)`) in `EQPanel.tsx`, `NowPlaying.tsx`, `QueueDrawer.tsx`, `InstallBanner.tsx`, `Home.tsx`, `Playlist.tsx`, `Search.tsx`, `Stats.tsx`, and `Video.tsx`.

---

## 3. Companion Boundary & Small-Device UI Fixes

### Issues Found & Fixed
1. **Companion character (`Rishi`) viewport boundary & speech bubble**
   - **Location:** `src/components/companion/Companion.tsx`
   - **Fix:**
     - Clamped drag and resize offsets using the rendered container's `getBoundingClientRect()` within safe viewport bounds (preserving `TopBar`, `PlayerBar`, and `MobileNav` areas).
     - Dynamically positioned the speech bubble (`left`/`right` and `top`/`bottom`) based on the character's current screen position so bubbles never clip off-screen.
     - Added `min-w-0` to the dialogue name input for narrow screens.

2. **Small-device (`320px–420px`) horizontal overflow**
   - **Fixes:**
     - `src/components/player/PlayerBar.tsx`: Simplified mobile player bar actions on `< sm` (`Heart`, `Play/Pause`, `SkipForward`) so track title/artwork have ample room; constrained `errorToast` width.
     - `src/components/layout/TopBar.tsx`: Tightened mobile header padding/gaps so all action buttons fit on `320px` screens.
     - `src/components/pwa/InstallBanner.tsx`: Added `left-4 sm:left-auto max-w-[calc(100vw-2rem)]` on the update banner.
     - `src/components/player/EQPanel.tsx`: Tightened 10-band EQ grid gaps/font sizes and added `min-w-0` per column.
     - `src/components/player/NowPlaying.tsx`, `src/routes/Home.tsx`, `src/routes/Playlist.tsx`: Added `min-w-0` / responsive flex sizing to form inputs.
     - `src/routes/Settings.tsx`: Adjusted mobile panel padding and option button sizing.

---

## 4. Verification & Next Steps

- **Checks run:**
  - `node -c electron/main.cjs`, `node -c electron/streaming.cjs`, `node -c electron/preload.cjs`
  - `npm run build` (`tsc --noEmit && vite build`)
- **Next step for Android:** Run `npm run cap:sync` to sync `dist/` and `capacitor.config.ts` into the Android native project before building the APK.
