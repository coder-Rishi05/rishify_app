# Rishify Standalone Android APK

Zero-server, zero-login, zero-limit personal music app — powered by **Capacitor 7 + NewPipeExtractor + React 19**.

## Why Zero-Server?
Every phone runs YouTube search, stream resolving, radio, and playlist import **directly on-device using its own IP**.
- **₹0 server cost** (no Cloudflare Workers 100k limit)
- **No login / no passphrase** — install APK and play immediately
- **Direct public APIs** for synced lyrics (`lrclib.net`) and SponsorBlock (`sponsor.ajay.app`)

## Features Included
- **9 Complete Themes:** Signature, Daylight, AMOLED, Cozy, **Dark Sakura (with falling petals)**, Pixel, Game Boy, Hacker, Aurora + Theme Studio
- **Real Self-Hosted Fonts:** `Press Start 2P`, `Silkscreen`, `VT323`, `Fraunces`, `Nunito`, `Instrument Serif`, `Baloo 2`, `Quicksand`, `Plus Jakarta Sans`, `Inter`, `JetBrains Mono`
- **Rishi Pixel Companion:** Draggable chibi mascot (EN + Hinglish dialogues, intro, tour)
- **iPhone-Grade Polish:** Frosted vibrancy glass, tactile spring press scaling, dynamic Android status bar color sync, hardware Back button handling
- **Full Audio Suite:** Dual-deck gapless playback, 10-band EQ, crossfade, speed, RMS normalization, sleep timer, offline vault, YouTube playlist import by link, synced lyrics, Stats & Wrapped, Video Mode

## How to Build `rishify.apk`

### Option 1: GitHub Actions (Recommended — 0 GB needed on PC)
1. Push `E:\claude projects\rishify_app` to a GitHub repo.
2. GitHub automatically runs `.github/workflows/build-apk.yml`.
3. Download **`rishify-debug-apk`** from the **Actions** tab and send `app-debug.apk` straight to your friends!

### Option 2: Local Android Build
1. Install Android SDK Command-Line Tools (e.g. on `E:\Android\Sdk`) and set `ANDROID_HOME`.
2. Run:
   ```powershell
   npm install
   npm run build
   npx cap add android
   npx cap sync android
   ```
3. Copy `native-plugin/RishifyExtractorPlugin.kt` and `native-plugin/MainActivity.kt` into `android/app/src/main/java/com/rishify/app/`, add JitPack + `NewPipeExtractor` to Gradle (exact snippet is in `.github/workflows/build-apk.yml`).
4. Run inside `android/`:
   ```powershell
   .\gradlew.bat assembleDebug
   ```
   Output APK: `android\app\build\outputs\apk\debug\app-debug.apk`.
