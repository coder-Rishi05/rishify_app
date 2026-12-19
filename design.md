# design.md — Rishify UI/UX Spec (Website + App)

> Companion to `plan.md`. Hand both files to the coding agent.
> `plan.md` decides **what the app does**. This file decides **how it looks, moves and feels**.
> Never start design work for a phase before that phase's `plan.md` acceptance criteria pass. Phase 1 stays a hard gate.

---

## 1. Scope and precedence

- One codebase: Vite + React 19 + TypeScript + Tailwind + shadcn/ui + Zustand + Dexie (as in `plan.md` §5). The "app" is the installable PWA; the "website" is the same build in a browser tab. No second codebase.
- If this file and `plan.md` disagree, **`plan.md` wins for behaviour** (audio engine, API, phases, hard rules) and **`design.md` wins for visuals** (colour, type, motion, layout details).
- This file **overrides `plan.md` §11 on two points only**: (a) "single accent, near-black only" becomes a multi-theme system with a near-black default, (b) the player bar and mobile bar sizes stay as in `plan.md` (88px desktop, 64px mobile), they are not changed here.
- Native Expo stays out of scope for v1 (`plan.md` A1). Tokens are exported as JSON (see §17) so a later native port can reuse them.

## 2. Reference inputs

Studied before writing this file:

- **getdesign.md** is a directory of `DESIGN.md` files extracted from real sites, plus a paid AI app builder. Its mobile templates (plant care, taxi, bike rental and similar) contain no music template, so nothing is copied from them.
- **Spotify DESIGN.md (getdesign.md/spotify/design-md)** is used for one principle only: *content-first darkness*, where the UI recedes so artwork and music glow. The agent may run `npx getdesign@latest add spotify` in a scratch folder to read it. Do not commit it, and do not copy its green, font, logo, icons or layout. Rishify must not be mistaken for Spotify.
- The mixed look in §6.2 comes from combining ideas across Rishify's own themes, not from any single site.

## 3. Identity and principles

**Product:** a personal, single-user music app for one person's taste. It should feel crafted, a bit playful (pixel, sakura, terminal), and calm while playing.

1. **Artwork is the hero.** Chrome is quiet. Colour and motion concentrate around the cover art and the play control.
2. **Spend boldness in one place.** The animated Rishify mark and the Now Playing screen are the memorable moments. Everything else is disciplined.
3. **Motion answers an action.** Press, open, drop, confirm, skip. Non-user-triggered motion exists only in: the splash, state-driven player visuals (vinyl, visualizer), the companion character's idle animation (§11A), and optional ambient theme effects that are off in Reduced motion.
4. **Everything is a token.** No hard-coded hex, radius, duration or font in components.
5. **Themes are complete.** Each theme changes colour, type, radius, iconography, borders, motion personality and empty-state art. A palette swap alone is not a theme.
6. **Smooth beats fancy.** 60fps on a mid-range Android phone. If an effect drops frames, it degrades automatically.
7. **The UI never touches the audio path.** Components subscribe to the engine store (`plan.md` rule 1). No animation code may run inside `engine.ts`.

Copy style: sentence case, plain verbs, no ALL-CAPS labels, no "word — fragment" labels, no arrows appended to buttons. Buttons say what happens ("Save theme", "Download", "Play next"). Errors say what went wrong and what to do. Empty states invite an action.

## 4. The Rishify mark and the splash

### 4.1 Mark

A lowercase **r** drawn as a rounded stroke (stem plus shoulder arc), followed by **two equalizer bars** of different heights. Read as "r" first, sound bars second. The tile version sits on a rounded square (radius 28%). A 1-bit pixel version (Pixel theme) is the same shape snapped to an 8×8 grid.

Starting-point SVG (agent may refine curves, keep the concept and the animation hooks):

```html
<svg viewBox="0 0 72 64" class="rishify-mark" aria-label="Rishify">
  <path class="r" pathLength="1" d="M18 50V18M18 30C18 20 34 16 38 24"
        fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>
  <line class="bar b1" x1="50" y1="50" x2="50" y2="34" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>
  <line class="bar b2" x1="62" y1="50" x2="62" y2="24" stroke="currentColor" stroke-width="8" stroke-linecap="round"/>
</svg>
```
```css
.rishify-mark .r   { stroke-dasharray: 1; stroke-dashoffset: 1; animation: draw 700ms var(--ease-out) 200ms forwards; }
.rishify-mark .bar { transform-box: fill-box; transform-origin: 50% 100%; transform: scaleY(0); }
.rishify-mark .b1  { animation: rise 420ms var(--ease-out) 800ms forwards; }
.rishify-mark .b2  { animation: rise 420ms var(--ease-out) 900ms forwards; }
.rishify-mark.live .bar { animation: bounce var(--beat, 900ms) ease-in-out infinite alternate; } /* idle/playing state */
@keyframes draw   { to { stroke-dashoffset: 0; } }
@keyframes rise   { to { transform: scaleY(1); } }
@keyframes bounce { from { transform: scaleY(.55); } to { transform: scaleY(1); } }
```

The same mark is used as: splash logo, sidebar/top-bar logo (its bars bounce while audio plays), favicon, PWA icons (maskable), loading indicator on first paint, and empty-state sign-off.

### 4.2 Splash sequence (default "Signature" boot)

| Time | What happens |
|---|---|
| 0–200ms | Background fades from `#000` to `--bg-base`. |
| 200–900ms | The "r" draws itself (stroke reveal). |
| 800–1300ms | Two bars rise with a small overshoot. Wordmark "rishify" staggers in letter by letter (30ms apart). |
| 1300–1700ms | Tagline types out in the mono font with a cursor: `your music, your rules`. |
| 1700–2200ms | Shared-element move: the mark flies to its sidebar/top-bar slot while the splash layer fades. Home skeletons are already underneath. |

Rules:
- The splash is **inline in `index.html`** (critical CSS + inline SVG) so it paints before the JS bundle loads. React mounts under it.
- It must **never delay readiness**. It dismisses when `appReady` is true (IndexedDB open, settings loaded, chosen font pack ready, first route chunk loaded) **and** the minimum duration passed. Hard cap 3s, then force-dismiss.
- Tap or key press skips it.
- Setting **Startup animation**: Full (default first launch of a session), Short (400ms fade of the mark), Off.
- Reduced motion and low-power mode force Short.
- Cold start to first audio must still meet `plan.md` §14 (<2.5s on 4G). Audio resume never waits for the splash.
- Progress is honest: any progress indicator is tied to real boot tasks, never a fake timer.

### 4.3 Per-theme boots (same timing budget, different personality)

| Theme | Boot |
|---|---|
| Signature | As in 4.2. |
| Pixel | Black screen, 8×8 block dissolve reveals the pixel mark (stepped, `steps()`), then a block progress bar `▮▮▮▯▯` tied to real boot tasks and the text `press any key`. |
| Hacker | Boot log lines typed fast using real task names (`open indexeddb ... ok`, `load fonts ... ok`), then the mark appears with one short flicker (max 2 flashes). |
| Sakura | Petals drift in and gather into the mark. |
| Cozy | A vinyl slides out of its sleeve, the needle drops, the mark sits on the record label. |
| AMOLED | Pure black, mark fades in, nothing else. |
| Aurora | A soft mesh gradient blooms from the centre behind the mark. |
| Daylight | Clean wipe reveal, mark draws in ink colour. |

## 5. Token architecture

All visuals read CSS variables. Theme = a set of values on `:root[data-theme="..."]`. Tailwind's theme maps to these variables (`bg-base`, `text-2`, `accent`, `rounded-md`, and so on). Components never use raw colours.

Root attributes set on `<html>`: `data-theme`, `data-density` (compact | comfortable | spacious), `data-font` (font pack), `data-icons` (line | filled | pixel), `data-motion` (full | reduced | off), `data-surface` (solid | glass | pixel).

```css
:root {
  /* spacing: 4px base */
  --s-1:4px; --s-2:8px; --s-3:12px; --s-4:16px; --s-6:24px; --s-8:32px; --s-12:48px; --s-16:64px;
  /* motion */
  --dur-instant:80ms; --dur-fast:140ms; --dur-base:220ms; --dur-slow:380ms; --dur-scene:600ms;
  --ease-out:cubic-bezier(.2,.8,.2,1); --ease-inout:cubic-bezier(.65,0,.35,1);
  /* layout */
  --player-h:88px; --player-h-mobile:64px; --nav-h-mobile:56px; --sidebar-w:280px; --sidebar-w-collapsed:72px;
  --safe-top:env(safe-area-inset-top,0px); --safe-bottom:env(safe-area-inset-bottom,0px);
}
```

Per-theme token set (every theme defines all of these):

`--bg-base --bg-elev --surface --surface-hover --border --text --text-2 --text-3 --accent --on-accent --accent-2 --danger --success --scrim --radius-sm --radius-md --radius-lg --radius-xl --shadow-1 --shadow-2 --glow --grain-opacity --blur --border-width --font-display --font-body --font-mono`

Dynamic tokens (set at runtime, not by a theme file): `--art-1 --art-2 --art-3` (palette from current artwork), `--energy` (0 to 1, smoothed bass level, written at most 30 times per second only while Now Playing visuals are visible).

## 6. Themes

### 6.1 Theme list

Values are starting points. `theme/contrast.ts` must verify WCAG AA (4.5:1 body text, 3:1 UI and large text) for every text-on-surface pair in every theme, and the agent adjusts values until it passes.

| Theme | Mood | bg-base | surface | text | accent | accent-2 | Radius | Border | Fonts |
|---|---|---|---|---|---|---|---|---|---|
| **Signature** (default) | Indigo-ink night, pink accent | `#0f0d1c` | `#1f1b35` | `#f4f1ff` | `#ff7eb0` | `#ffd166` | 14 | 1px `#2e2850` | Modern + mono timecodes |
| **Daylight** | Cool paper light | `#f3f4f8` | `#e9ebf3` | `#15162b` | `#d6246e` | `#3b5bdb` | 12 | 1px `#d5d9e8` | Modern |
| **AMOLED** | True black, mono accent, battery-friendly | `#000000` | `#141414` | `#fafafa` | `#f4f4f4` | `#a1a1a1` | 12 | 1px `#262626` | Modern |
| **Cozy** | Lamplit cafe, warm, grainy | `#1b1410` | `#30231b` | `#f6e9d6` | `#f2b04c` | `#8fae8b` | 18 | 1px `#443225` | Cozy serif + soft sans |
| **Sakura** | Pastel light, falling petals, branch art | `#fff1f5` | `#ffe3ec` | `#3a1f2b` | `#e0467c` | `#6b8f71` | 20 | 1px `#f6c6d6` | Rounded |
| **Pixel** | Arcade, hard edges, 8-bit | `#0a1628` | `#13244a` | `#fffcf0` | `#ffd23f` | `#ff4d6d` | 0 | 2px hard `#fffcf0` | Pixel |
| **Hacker** | Terminal green on black | `#020a04` | `#0a1c0f` | `#b6ffc7` | `#39ff6a` | `#5fd97f` | 2 | 1px `#12331a` | Mono everywhere |
| **Aurora** | Glass over artwork-driven mesh | `#0b0f14` | `rgba(255,255,255,.06)` | `#f5f7fa` | from artwork (fallback `#8ab4ff`) | from artwork | 20 | 1px `rgba(255,255,255,.12)` | Modern |
| **Custom** | Built in Theme Studio | user | user | user | user | user | user | user | user |

Pixel has a second palette, **Game Boy**: four greens (`#0f380f #306230 #8bac0f #9bbc0f`), no other colours.
Sakura Night and other variants are presets saved from Theme Studio, not extra built-in themes.
"Auto" follows the OS: light maps to Daylight, dark maps to Signature.

### 6.2 The "ultimate" theme: Rishify Signature

Signature is the default and is built by mixing ingredients from the other themes, each in one controlled place:

| Ingredient | Taken from | Where it appears |
|---|---|---|
| Content-first dark, quiet chrome | dark/AMOLED principle (Spotify DESIGN.md research) | All surfaces |
| Artwork-adaptive glow | Aurora | Only behind Now Playing and the player bar, never on lists |
| Fine grain at 3% opacity, generous radius | Cozy | Backgrounds, cards |
| Tiny pixel details | Pixel | Pixel burst on "like", notched corners on the logo tile, pixel avatar presets |
| Typewriter and mono numerals | Hacker | Splash tagline, timecodes, stats numbers |
| One drifting petal | Sakura | Empty playlist and empty search states |
| Shared token structure | Daylight | Guarantees a light variant stays possible |

Restraint rule: the pink accent is used for the active state, play button, progress fill, focus ring and the like heart. It is not used as decoration.

### 6.3 Theme personality (beyond colour)

| Theme | Press feedback | Icons | Cover shape | Visualizer default | Ambient effect (optional) | Sound effects (optional) |
|---|---|---|---|---|---|---|
| Signature | Soft scale spring | Line | Rounded square | Bars | Grain | Off |
| Daylight | Soft scale | Line | Rounded square | Wave | None | Off |
| AMOLED | Scale, no shadow | Line | Square | Bars thin | None | Off |
| Cozy | Gentle squish | Rounded filled | Vinyl | Wave soft | Dust motes, grain | Vinyl crackle on pause |
| Sakura | Petal burst on tap | Rounded line | Rounded | Petals react to bass | Falling petals | Soft chime |
| Pixel | Square flash, stepped 2-frame press | Pixel | Square pixelated | Pixel bars | Scanline off by default | 8-bit blip |
| Hacker | Invert flash | Line mono | Square, dithered | Matrix rain | Scanlines, blinking cursor | Key click |
| Aurora | Glass ripple | Line | Rounded | Circular | Mesh drift | Off |

## 7. Typography

Font packs (selectable in Settings, independent of theme though each theme has a default). **Self-host** with `@fontsource` variable fonts, subsetted, `font-display: swap`, precached by Workbox. No Google Fonts CDN at runtime (offline and privacy). Only the selected pack is loaded.

| Pack | Display | Body | Mono (timecodes, stats) |
|---|---|---|---|
| Modern (default) | Plus Jakarta Sans | Inter | JetBrains Mono |
| Cozy | Fraunces | Nunito | JetBrains Mono |
| Editorial | Instrument Serif | Inter | IBM Plex Mono |
| Rounded | Baloo 2 | Quicksand | JetBrains Mono |
| Pixel | Press Start 2P (headings and logo only) | Silkscreen or VT323 | VT323 |
| Terminal | JetBrains Mono | JetBrains Mono | JetBrains Mono |

- **Multilingual titles:** the catalog contains Hindi and Punjabi titles. Every pack falls back to **Noto Sans Devanagari** and **Noto Sans Gurmukhi** (and a CJK system fallback). Verify no tofu boxes and no baseline jumps on mixed-script titles.
- Type scale (before the user text-size setting): 12 / 14 / 16 / 20 / 24 / 32 / 48. Body 14 to 16, line-height 1.5 (1.6 for serif packs). Line length under 80 characters in text blocks such as lyrics and about panels.
- Timecodes and stats numbers use `font-variant-numeric: tabular-nums` so they do not jitter.
- Press Start 2P is never body text and never below 10px.
- **Text size** setting: 85%, 100%, 115%, 130% (root font-size scale). Layouts must survive 130%.
- Titles that overflow use a marquee only when they overflow, pause on hover or focus, and respect Reduced motion (then they truncate with an ellipsis).

## 8. Layout

Breakpoints: phone `<640`, tablet `640 to 1023` (bottom nav, per `plan.md` §11), desktop `1024+`, wide `1440+` (right panel docked).

### 8.1 Desktop

```
+--------+---------------------------------------------+-----------------+
| logo   |  top bar: back/forward  [ search ]  avatar  |                 |
| Home   +---------------------------------------------+  Right panel    |
| Search |                                             |  (Queue |        |
| Library|   Main content (shelves, grids, lists)      |   Lyrics |      |
| ------ |                                             |   Now playing)  |
| playl. |                                             |  (>=1440 docked) |
+--------+---------------------------------------------+-----------------+
| [art + title/artist + like] [ prev  play  next ] [ seek ] [ vol | EQ | queue ] |  88px
+---------------------------------------------------------------------------------+
```

- "Mac-style premium" means: floating rounded panels with 8px gutters between sidebar, main and right panel, a translucent sidebar with `backdrop-filter`, soft layered shadows, smooth scroll with inertia, and a command palette.
- In an **installed desktop PWA**, use `display_override: ["window-controls-overlay", "standalone"]` and draw the title-bar area with the logo and search. In a browser tab there are no fake window dots.
- Sidebar collapses to icons at 72px; user can drag-resize between 220 and 360px.
- Right panel tabs: Queue, Lyrics, Now playing. Resizable.

### 8.2 Mobile (installed app)

```
+--------------------------+
| top bar: logo  avatar    |
|                          |
|  content, safe-area aware|
|                          |
+--------------------------+
| mini player 64px         |  swipe up = Now Playing, swipe sideways = next/prev
+--------------------------+
| Home  Search  Library  +  |  56px bottom nav + safe-area
+--------------------------+
```

- Now Playing is a **full-screen sheet** that grows out of the mini player artwork (shared-element transition), drags down to dismiss with rubber-band and velocity.
- Seek is a thin strip above the transport on the mini player (per `plan.md` §11), full slider in Now Playing.
- All fixed bars respect `env(safe-area-inset-*)`.

## 9. Motion system

Library: CSS for simple transitions, **Motion (`motion/react`)** for springs, shared-element and gesture work. View Transitions API for theme switches and route changes where supported, with a plain crossfade fallback.

Spring presets (`motion/springs.ts`):

| Name | Use | Config |
|---|---|---|
| `press` | Button press and release | stiffness 500, damping 30 |
| `sheet` | Now Playing sheet, drawers | stiffness 300, damping 32 |
| `playful` | Like heart, toast, drop-in | stiffness 400, damping 18 |
| `layout` | Reorder, shared element | stiffness 350, damping 35 |

Rules:
- Animate **`transform`, `opacity`, `filter` only**. Never animate `width`, `height`, `top`, `left`, `margin`.
- Route transitions 200ms, directional (back reverses). No per-section fade-up entrances; lists show skeletons then content, with a short stagger for the first 12 visible rows only.
- `data-motion`: **Full**, **Reduced** (no parallax, no ambient effects, no marquee, durations halved, springs become fades), **Off** (instant). Default follows `prefers-reduced-motion`. Adaptive: if frame time stays above 20ms for 2s, drop one level of effects (visualizer fps, blur radius, particles) and show nothing to the user; a Settings toggle shows "auto-reduced" status.
- Auto-reduce when `navigator.getBattery` reports low and not charging, or `deviceMemory <= 4`.
- No flashing more than 3 times per second anywhere (Pixel and Hacker glitch effects included).

## 10. Micro-interactions

| Interaction | Behaviour |
|---|---|
| Press (any button/card) | Scale to 0.97 with `press` spring, theme press feedback from §6.3. On Android call `navigator.vibrate(8)` if Haptics is on. |
| Hover (desktop cards) | Lift 2px, shadow increases, play button slides up from the artwork corner (`plan.md` §11). |
| Play and pause | Icon **morphs** (SVG path interpolation, 220ms). Button gets a soft glow while playing. |
| Buffering | A thin ring orbits the play button. No separate spinner elsewhere. |
| Like heart | Spring pop, 6 particles (hearts, petals, or pixels per theme), haptic tick. Un-like is a quiet shrink. |
| Seek bar | Thumb grows on hover or drag, buffered range shown lighter, time tooltip follows the pointer, release settles with a small elastic ease. Real `role="slider"`, arrows ±5s (`plan.md` §11). |
| Volume | Icon morphs between mute, low and high. Slider is `role="slider"`, arrows ±5%. |
| Track change | Artwork crossfades (180ms). Title and artist slide in direction-aware (next = from the right, previous = from the left). Timecode digits roll like a counter. |
| Now Playing open and close | Shared element from mini-player art, sheet with rubber-band drag. |
| Queue reorder | Drag with `layout` spring, neighbours part smoothly, haptic tick on drop. |
| Swipe gestures (mobile) | Mini player: left = next, right = previous, up = open. Track row: swipe right = like, swipe left = add to queue (with a visible reveal action). |
| Long press | Opens the track menu with a scale-in and a haptic tick. |
| Toast | Slides in from the bottom (above the mini player), swipe to dismiss, auto-dismiss 4s, pauses on hover. |
| Tab and chip change | A pill indicator slides to the active item. |
| Skeletons | Shimmer, one shared gradient for the whole screen (a single animation, not one per row). |
| Theme switch | Circular reveal from the click point via View Transitions, 450ms. Fallback 250ms crossfade. |
| Text | Playing track title in the player bar gets a slow highlight sweep only while playing. Lyric lines: current line scales to 1.0 and sharpens, others blur slightly and shrink. |

Optional **UI sound effects** (default Off, volume slider): short synthesized blips made with WebAudio oscillators, no asset files. Use a **separate, lazily created AudioContext**, never the engine's graph, so UI sounds cannot affect EQ or the music. Theme sets: Pixel blip, Hacker key click, Sakura chime, Cozy soft tap.

## 11. Player visuals (audio-reactive)

Data source: an `AnalyserNode` tapped from `outGain` (fftSize 256, smoothing 0.8). The engine exposes the node read-only; the visual layer never writes to the graph. Same-origin streams make this safe (`plan.md` §9).

- **One visual loop.** A single `requestAnimationFrame` owned by the visualizer, running only when Now Playing visuals are on screen, audio is playing and the tab is visible (`visibilitychange`). It stops otherwise. It is separate from the engine's position loop.
- Frame cap: 60fps normally, 30fps on Adaptive downgrade, 15fps in Reduced.
- Visualizer styles (Settings): **Bars**, **Wave**, **Circular**, **Pixel bars**, **Matrix rain** (Hacker), **Petals** (Sakura), **Off**.
- **Vinyl / CD cover mode:** circular artwork rotates at 33⅓ rpm (1.8s per turn). A tonearm swings in on play and out on pause. On pause the record **decelerates with easing**, it does not freeze instantly (do not use a hard `animation-play-state: paused`; drive rotation speed in JS).
- **Beat glow:** bass energy scales the artwork between 1.0 and 1.03 and raises glow opacity. Smoothed, never flickering.
- **Equalizer icon** beside the currently playing row and in the sidebar logo; frozen (not removed) when paused.
- **Artwork palette:** on track change, extract 3 colours from the artwork on a 32×32 canvas sample (off the main thread when possible), enforce contrast against text, write `--art-1..3`, crossfade over 400ms. Fallback is the theme accent.
- Artwork must come through the Worker (see §18, `/api/art`), otherwise canvas sampling is blocked by CORS and `plan.md` rule 2 is broken.
- Generated fallback artwork when a track has no image: a gradient from a hash of the videoId, using theme colours.

## 11A. Companion character (Rishi)

A small pixel-art mascot lives in a corner of the app. It greets the user by name, introduces the creator, reacts to what happens (downloads, errors, late nights, milestones) and talks through a game-style dialogue box. It is on by default, fully optional, and **presentation-only**.

The visual brief and rendering rules are adapted from a companion-character spec the owner used in another app, rewritten here for Rishify's events, themes and rules.

### 11A.1 Rules

1. **Presentation only.** The companion never plays, pauses, seeks, skips or changes volume. It listens to a typed event bus (`companionBus`) and may read the player store. It must not import from `engine.ts` (`plan.md` rule 1).
2. **Original character.** Rishi is an original chibi pixel-art character: the avatar of the app's creator. Do not use the name, sprites, emblem or likeness of any existing anime, game or film character. Art is original and CC0-licensed.
3. **Local only.** The user's name, counters and settings stay in Dexie. Nothing is sent to the Worker, and the Worker needs no new route for this.
4. **Never in the way.** It never covers the player bar, mini player, bottom nav, seek bar or transport controls. It fades out while the full-screen Now Playing sheet or fullscreen video is open (the first-launch intro excepted).
5. **Quiet when it matters.** No ambient speech in the first 10 seconds after the app opens, while a slider is being dragged, while the user types in a field, during fullscreen video, or while a toast is on screen (it waits for the toast to finish).
6. **Respects motion and sound settings.** In Reduced or Off motion the sprite holds the first frame of each state and dialogue text appears instantly. Text blips are off by default and use the separate UI-sound AudioContext (§10), never the music graph.

### 11A.2 Visual brief

- Chibi 2D pixel art, 1px dark outline, 32×32 px frames. Oversized head with messy dark-brown hair and parted bangs, emerald-green eyes with a white highlight, a small mouth, a flowing forest-green cloak over a cropped brown jacket and cream tunic.
- Two tiny pixels at the shoulders form the **Rishify badge** (pink and off-white). This replaces any emblem and ties the character to the brand.
- The cloak edges flutter on alternating frames in every animation. Paws are skin-toned 3×2 px shapes at the cloak edges.

| Role | Hex |
|---|---|
| Outline | `#12101a` |
| Skin / skin shade / mouth | `#f7d9c4` / `#dfb79e` / `#a8715a` |
| Hair / hair highlight | `#2b1d19` / `#4a322b` |
| Cloak / cloak dark | `#1f5e36` / `#133d22` |
| Jacket / tunic | `#6e4730` / `#efe6d5` |
| Eye emerald / error crimson | `#2ee69d` / `#ff4455` |
| Badge pixels | `#ff7eb0` and `#f4f1ff` |
| Sparkle gold | `#ffe066` |

### 11A.3 Sprite sheet and manifest

Two portable files in `web/public/companion/rishi/`: `sheet.png` (128×256 transparent RGBA, 4 columns × 8 rows of 32×32 frames) and `manifest.json`. Rows 0 to 3 match the original spec so any older sprite pack still works. Rows 4 to 7 are the extra "lively" animations and are optional for custom packs.

| Row | Animation | Frames | FPS | Loop | Behaviour |
|---|---|---|---|---|---|
| 0 | `idle` | 4 | 6 | yes | Soft breathing bob (1px on odd frames), blink on frame 4. |
| 1 | `typing` | 4 | 10 | yes | Bob plus alternating paw taps. Used while the user types in an app field. |
| 2 | `success` | 4 | 10 | no | Two-frame hop (-2px), happy eyes, gold four-point sparkle on the right. |
| 3 | `error` | 4 | 8 | no | Crimson eyes, pulsing red "!" on the right, slight shake. |
| 4 | `talk` | 4 | 8 | yes | Mouth opens and closes, small head bob. Plays while dialogue text is being typed. |
| 5 | `listening` | 4 | 5 | yes | Head nods to the music, a tiny music note floats up. Plays while audio is playing and no dialogue is active. |
| 6 | `wave` | 4 | 8 | no | One paw raised and waving. Used for greetings. |
| 7 | `sleep` | 4 | 3 | yes | Eyes closed, slow breathing, a "z" floats up. Used after long idle or long pause. |

Fallbacks for packs without rows 4 to 7: `talk` and `listening` and `sleep` use `idle`; `wave` uses `success`.

```json
{
  "id": "rishi",
  "name": "Rishi",
  "author": "Rishify original",
  "license": "CC0-1.0",
  "frameWidth": 32,
  "frameHeight": 32,
  "fps": 8,
  "animations": {
    "idle":      { "row": 0, "frames": 4, "fps": 6,  "loop": true  },
    "typing":    { "row": 1, "frames": 4, "fps": 10, "loop": true  },
    "success":   { "row": 2, "frames": 4, "fps": 10, "loop": false },
    "error":     { "row": 3, "frames": 4, "fps": 8,  "loop": false },
    "talk":      { "row": 4, "frames": 4, "fps": 8,  "loop": true  },
    "listening": { "row": 5, "frames": 4, "fps": 5,  "loop": true  },
    "wave":      { "row": 6, "frames": 4, "fps": 8,  "loop": false },
    "sleep":     { "row": 7, "frames": 4, "fps": 3,  "loop": true  }
  }
}
```

Validate the manifest with Zod. The agent draws the pixel art itself from this brief (code-generated or hand-drawn); no official or copyrighted artwork.

### 11A.4 Rendering and behaviour

- Render on a `<canvas>` sized `frameWidth × frameHeight`, displayed at an integer scale of 1 to 4 (default 2, so 64×64 CSS px). `ctx.imageSmoothingEnabled = false` and CSS `image-rendering: pixelated`.
- Each frame clears the canvas and draws the source rect `(frameIndex × frameWidth, row × frameHeight, frameWidth, frameHeight)`. Advance frames with `requestAnimationFrame` at the animation's own fps. This is the companion's own loop, separate from the engine and the visualizer. Cancel it when `document.visibilityState` is hidden or the companion is hidden; always cancel on unmount.
- Default opacity 0.9. Caption under the sprite shows the name ("Rishi") in 10px muted text.
- **Placement:** anchored inside a host region that excludes the player bar (desktop) or the mini player and bottom nav (phone), 18px inset. Default bottom-right; also bottom-left and top-right. On wide layouts with the right panel docked, the host excludes the panel.
- **Dragging:** Pointer Events with `setPointerCapture`. Clamp so at most 50% of the width and height can leave any host edge, round offsets to integers, re-clamp with a `ResizeObserver`. Ignore drag starts on buttons. Position persists.
- **Poke:** a tap without movement is a poke and plays a short reply (§11A.7).
- **Hide button:** a small eye-off icon at the sprite's top-right corner, visible on hover (always visible on touch for 3s after a tap). Hiding says one parting line first, then disables the companion.
- **Layering:** above page content, below sheets, menus, modals and toasts.
- **Idle states:** after 15 minutes without interaction or when audio has been paused for 10 minutes, switch to `sleep`. Any interaction wakes it with a short line.
- **Reaction timing:** `typing` returns to `idle` after 650ms of no input; one-shot `success` and `error` return after 1400ms. A new reaction clears the previous timer and starts fresh. `listening` is the resting state while audio plays; `idle` otherwise.

### 11A.5 Dialogue box (game style)

Two presentation styles share one sprite and one script system:

- **Dialogue box** for scenes: first-launch intro, tour, milestones, choices. Docks at the bottom of the host, above the player bar (desktop) or above the mini player and bottom nav (phone).
- **Cloud bubble** for short ambient quips: three puffs, two trailing dots, rounded body, accent border (from the original spec). Above the sprite for bottom positions, below for top-right; aligned left for bottom-left and right otherwise. Auto-dismiss after 6s (7.5s for the greeting) or on click.

Dialogue box anatomy:

```
+-[ Rishi ]------------------------------------------- Skip -+
|  +------+                                                   |
|  | face |  Hello, {name}!                                   |
|  |      |  I'm Rishi, the creator of this app.        ▼    |
|  +------+                                                   |
|           ( Show me around )   ( I'll explore myself )      |
|                                                  ● ○ ○      |
+-------------------------------------------------------------+
```

- **Name plate** tab on the top-left edge: "Rishi" in the display font. **Portrait** slot on the left shows the sprite at 3× scale using the `talk` animation while text types, `idle` otherwise; the emotion tag on each page can switch it to `wave`, `success` or `error`.
- **Text** types out character by character with the `typewriter` speed setting: Slow 45ms, Normal 28ms, Fast 14ms, Instant 0ms per character, with extra pauses of 150ms after commas and 300ms after `.`, `!` and `?`.
- **Tap, click, Enter or Space:** while typing, completes the current page instantly; when complete, advances. A blinking **▼** shows when more is waiting. A page counter (dots) shows progress in multi-page scenes.
- **Choices** appear as pill buttons under the text when a page defines them; keyboard arrows move between them.
- **Skip** is always visible and ends the scene (the choice made so far is kept). `Esc` also skips.
- **Entrance:** rises 12px and fades in over 250ms (`surface-enter`); exits in 150ms (`surface-exit`). Surface is `--surface-container-high` with `--shadow-2`; the name plate uses `--accent`. Width `min(640px, 100% - 32px)` on desktop, full width minus 12px on phone.
- **Spotlight (tour only):** a 60% dim scrim with a cutout around the target element and a pink ring. Transform and opacity only. The scrim never blocks audio or shortcuts.
- **Accessibility:** scenes use `role="dialog"` (non-modal, focus moves to the box and returns on close); ambient quips use `role="status"` with `aria-live="polite"`. Screen readers receive the full page text at once (visually hidden copy), not the typed stream. Decorative puffs and tail are `aria-hidden`.

Theme skins for the box and bubble (colours always come from tokens):

| Theme | Box and bubble style |
|---|---|
| Signature | Rounded 20px surface, soft shadow, pink name plate. |
| Daylight | Same shape on the light surface, ink-coloured text. |
| AMOLED | Flat black box with a 1px outline and no shadow. |
| Cozy | Paper-grain card, warm border, soft serif text. |
| Sakura | Rounded box with a small petal on the corner. |
| Pixel | Stepped pixel frame (2px hard border), pixel font for the name plate, square choice buttons. |
| Hacker | Terminal window: `>` prompt, monospace text, blinking block cursor, 1px green border. |
| Aurora | Glass surface with blur and a thin white border. |

### 11A.6 Dialogue system

```ts
type Emotion = 'idle' | 'talk' | 'wave' | 'success' | 'error' | 'sleep';

interface DialoguePage {
  text: string;               // tokens: {name} {track} {artist} {count} {days} {theme}
  emotion?: Emotion;
  input?: { key: 'displayName'; max: number };   // name capture
  choices?: { label: string; next?: string; action?: 'startTour' | 'dismiss' }[];
  target?: string;            // tour: data-tour id to spotlight
}

interface DialogueScene {
  id: string;
  style: 'box' | 'cloud';
  priority: 0 | 1 | 2 | 3 | 4;   // 0 intro/tour, 1 errors, 2 milestones, 3 reactions/greetings, 4 tips
  once?: boolean;              // never repeats after first view
  cooldownMs?: number;
  variants: DialoguePage[][];  // pick one variant list at random, avoid the last 3 used
}
```

- **Data, not code.** Lines live in `companion/dialogues/en.ts` and `companion/dialogues/hinglish.ts` with identical keys. The agent drafts the Hinglish pack in the same tone as the intro variant in §11A.7 and the owner reviews it.
- **Tokens:** `{name}` falls back to "friend" if the name is empty. A line that uses `{track}` or `{artist}` is skipped if those are missing.
- **Priority queue:** one dialogue visible at a time. Higher priority replaces lower. A lower-priority item blocked for more than 10s is dropped, not delayed forever.
- **Variation:** every trigger has at least 3 variants. Never show the same line twice in a row.
- **Line style:** one idea per page, ideally under 90 characters, sentence case, at most one exclamation mark. Playful and cheeky, never nagging, never guilt-tripping. This voice is a deliberate exception to the plain UI copy rules in §3.

Talkativeness setting:

| Mode | Behaviour |
|---|---|
| Chatty | Ambient quips and tips about every 2 minutes at most. |
| Normal (default) | Ambient quips at most every 5 minutes; tips at most once a day. |
| Quiet | Only event reactions, milestones and errors. No tips, no random chatter. |
| Silent | Speaks only when poked, and for the first-launch intro. |

### 11A.7 Script library

Lines marked "pick one" are variants. `{name}` is the display name from the profile.

**A. First launch (box, priority 0, once).** Starts after splash, passphrase gate and the first Home render. If no name is saved, the second page is a name field (max 24 characters, can be skipped).

| Page | Emotion | Text |
|---|---|---|
| 1 | `wave` | "Hey there! Welcome to Rishify." |
| 2 | `talk` | "What should I call you?" with a text field and a Continue button |
| 3 | `wave` | "Hello, {name}!" |
| 4 | `talk` | "I'm Rishi, the creator of this app." |
| 5 | `talk` | "Feel free to explore. Everything here is yours to customize." |
| 6 | `idle` | "Want a quick tour?" with choices: "Show me around" and "I'll explore myself" |

Hinglish variant (tone reference): "Hello, {name}!" / "Main Rishi hun, is app ka creator. Rishify me tumhara swagat hai." / "Aaram se explore karo. Yahan sab kuch tumhare hisaab se badal sakta hai." / "Chhota sa tour chahiye?" with choices "Dikhao" and "Main khud dekh leta hun".

If the name is already saved (the user replays the intro from Settings), skip pages 1 and 2 and start at page 3.

Choosing "I'll explore myself" ends with: "Cool. Tap me anytime if you need me." If the user skips everything, the scene is still marked seen.

**B. Tour (box with spotlight, priority 0).** Each stop sets `target` to a `data-tour` element. Buttons: Next, Back, End tour.

| Stop | Target | Text |
|---|---|---|
| 1 | Search | "This is Search. Songs, videos, albums, artists. Just type." |
| 2 | Library | "Library keeps your playlists, favourites and downloads." |
| 3 | Player bar or mini player | "The player lives here. Tap it to open Now Playing." |
| 4 | Theme studio (Settings, Appearance) | "Want a different look? Theme studio changes colours, fonts, even your own wallpaper." |
| 5 | Profile avatar | "And this is you. Add a photo and make it yours." |
| End | none | "That's the tour. Press play and I'll stay out of your way." |

**C. Greetings (cloud, once per session, priority 3).** Skipped if playback is already resuming within 3 seconds of opening the app.

| When | Pick one |
|---|---|
| Morning (05:00 to 11:59) | "Good morning, {name}. Ready for a fresh playlist?" / "Morning, {name}. Coffee first, then music." |
| Afternoon (12:00 to 16:59) | "Good afternoon, {name}. Need a focus mix?" / "Hey {name}, afternoon slump? I know a fix." |
| Evening (17:00 to 21:59) | "Good evening, {name}. Time to unwind." / "Evening, {name}. What's the mood tonight?" |
| Late night (22:00 to 04:59) | "Still up, {name}? The sleep timer is one tap away." / "Late-night listening. My favourite kind." |
| Away 3 days or more | "Long time no see, {name}. I kept everything just as you left it." |
| Away 14 days or more | "Two weeks, {name}! I almost sent out a search party." |

**D. Theme changes (cloud, priority 3, only when the user switches themes).**

| Theme | Line |
|---|---|
| Signature | "Signature. Classic Rishify." |
| Daylight | "Lights on. Mind your eyes, {name}." |
| AMOLED | "Pure black. Your battery says thanks." |
| Cozy | "Lamps on. Let's stay in a while." |
| Sakura | "Hanami season. Lovely pick." |
| Pixel | "Player one ready. Press start." |
| Hacker | "Access granted. Welcome back, {name}." |
| Aurora | "Let the artwork do the glowing." |
| Custom | "Your own theme. I like it." |

**E. App events (cloud, animation shown while the bubble is up).**

| Event | Animation | Pick one |
|---|---|---|
| Download finished | `success` | "Saved offline. Tunnel-proof." / "Downloaded. Works with zero bars of signal." |
| Download failed or storage full | `error` | "That download failed. Check your storage and try again." / "Storage is nearly full. Delete something old?" |
| Track unavailable, skipped | `error` | "That one's unavailable. Skipping ahead." / "Couldn't play that after three tries. Moving on." |
| Went offline | `idle` | "You're offline. Your downloads still play." |
| Back online | `success` | "Back online. Everything's available again." |
| Playlist saved | `success` | "New playlist. Nice name." / "Saved. Your library just got better." |
| First favourite | `success` | "Saved to favourites. Good taste so far." |
| Theme saved in Theme studio | `success` | "Looks great. Saved." |
| Photo applied | `success` | "Nice photo! Applied." |
| Photo rejected (SVG or too large) | `error` | "I can't use that file. Try a PNG or JPEG under 10 MB." |
| Equalizer first used | `idle` | "Equalizer on. Careful with the bass." |
| Sleep timer set | `idle` | "Sleep timer set. I'll fade it out for you." |
| Sleep timer finished | `sleep` | "Goodnight, {name}." |
| Skipped 5 tracks within a minute | `idle` | "Hunting for the right song? Try search, or start a radio." |
| Same track repeated 5 times | `idle` | "That's the fifth time in a row. I'm not judging, I'm humming." |
| Track changes (only every 8th track) | `listening` | "{track}. Good pick." / "{artist} again. I approve." |
| App installed to home screen | `success` | "Installed! Now I live on your home screen." |
| Yearly recap ready (December) | `wave` | "Your yearly recap is ready, {name}. Want a look?" with choices "Show me" and "Later" |
| Stale client warning (Phase 10) | `error` | "Something changed on YouTube's side. Playback may be shaky until I fix it." |
| Waking from sleep | `wave` | "Oh, you're back. Play something and I'll wake up properly." |

**F. Milestones (box or cloud, priority 2, once each).**

| Milestone | Line |
|---|---|
| First playlist | "Your first playlist. Give it a good name." |
| First download | "First download done. Offline mode unlocked." |
| First custom theme | "Your own theme! The creator approves." |
| 10 tracks played | "Ten tracks played. We're warming up." |
| 100 tracks | "100 tracks, {name}. That's a proper session." |
| 500 tracks | "500 tracks! I'm running out of foot taps." |
| 1,000 tracks | "1,000 tracks. Rishify is officially your soundtrack." |
| 24 hours listened | "A full day of music played. Impressive." |
| 7-day streak | "Seven days in a row, {name}. That's a streak." |

**G. Poke replies (cloud, any talkativeness).** Tap count resets after 2 minutes without a poke.

| Pokes | Reply |
|---|---|
| 1 | "Hm? Yes?" |
| 2 | "Hey, that tickles." |
| 3 | "Need something, {name}?" |
| 5 | "Okay, okay, I'm awake." |
| 10 | "Keep poking and I'll tell the creator. Oh wait, that's me." |
| 20 or more | "You really like this, don't you?" |
| Poked while asleep | "Five more minutes..." |

**H. Tips and chatter (cloud, Chatty and Normal only, priority 4, each shown at most once per 7 days).**

- "Tip: press Space to play or pause."
- "Tip: hold Shift and use the arrow keys to skip tracks."
- "Tip: press M to mute."
- "Tip: Ctrl or Cmd + K opens the command palette."
- "Tip: swipe a song right to like it, left to add it to the queue."
- "Tip: long-press a song for more options."
- "Tip: downloaded songs play with no network at all."
- "Tip: crossfade lives in Playback settings."
- "Tip: you can drag me anywhere."
- "Fun fact: zero ads in this app. I checked."
- "I run on vibes and IndexedDB."
- "If something looks broken, tell the creator. That's me."

**I. Hide and restore.**

- Hide: "Okay! I'll be in Settings if you need me."
- Restore from Settings: "I'm back! Did you miss me?"

### 11A.8 Where this connects

- Settings (§14.1): the Companion group. Persistence (§15) and files (§18) list where it lives. The Profile display name (§14.2) is the name the companion uses.
- The intro asks for a name only if the Profile has none, and saves it as the Profile display name.
- Phases (§19): the companion core arrives with Phase 4 (it needs the Profile). Event lines are added as each feature lands.

## 12. Components

| Component | Spec |
|---|---|
| Button | Primary (accent), secondary (surface), ghost, icon-only (min 44×44 touch target). Focus ring 2px accent with 2px offset. |
| TrackCard / AlbumCard | Artwork on top, title and artist below, hover play overlay. Cards are not all identical: artist cards are circular, playlist cards show a 2×2 mosaic, song cards are square. Not every block is a bordered card; shelves can be plain artwork and text. |
| TrackRow | Columns: index or equalizer, artwork 40px, title and artist, album, duration. States: default, hover, playing (accent title and equalizer icon), selected, **unavailable (greyed, per `plan.md` §11/Phase 4)**, downloaded badge. |
| PlayerBar | Per `plan.md` §11. Renders `null` on empty queue. Glass surface in Aurora and Signature, solid elsewhere. |
| SeekBar and VolumeSlider | Per §10. Buffered range, chapter ticks optional. |
| NowPlaying | Large artwork (or vinyl), title, artist, seek, transport, secondary row (like, download, add to playlist, sleep timer, EQ, speed, output device, lyrics, queue). Background is artwork-adaptive glow. |
| QueuePanel | Now playing, next up, play-next section, drag handles, remove, clear. |
| EQPanel | 10 sliders with a live response curve drawn above, presets (Flat, Bass boost, Vocal, Treble, Acoustic, Electronic, Custom), preamp, crossfade slider (0 to 12s), gapless toggle, normalization toggle, playback speed. |
| Tabs and chips | Sliding indicator, horizontally scrollable on mobile. |
| Sheet and modal | Bottom sheet on mobile (drag to dismiss), centered dialog on desktop. Focus trapped, `Esc` closes. |
| Menu | Context menu on right click and long press. Items: Play next, Add to queue, Add to playlist, Download, Go to artist, Share link, Remove. |
| Toast, Tooltip, Skeleton, Badge | As in §10. Badges: Downloaded, Unavailable, Explicit. |
| Storage meter | Segmented bar: Tracks, Images, Cache, Free (see §14.4). |
| Command palette | `Ctrl/Cmd + K`: search tracks, jump to screens, switch theme, toggle settings, run actions. |
| Companion and dialogue box | Pixel-art mascot with game-style dialogue and cloud bubbles. See §11A. |
| Empty and error states | One illustration per theme (pixel sprite, petal, vinyl, terminal prompt). Always includes the next action. |

Iconography: Lucide (shadcn default) at stroke 1.75 for line themes, filled variants for Cozy, a pixel icon set for Pixel. Use one `<Icon name>` component that swaps sets from `data-icons`.

## 13. Screens

Every screen listed in `plan.md` §6 plus the additions marked **new**.

| Screen | Key design notes |
|---|---|
| Splash **new** | §4. |
| Companion intro and tour **new** | First launch only, after the passphrase gate. Dialogue box scene, optional spotlight tour. See §11A.7. |
| Passphrase gate (`plan.md` A5) | Mark animates once on a quiet background, single field, clear wrong-passphrase message. |
| Home | Greeting by time of day, "Made for you" mixes, recently played, favorites, theme-aware shelves. |
| Search | Debounced results (`plan.md` Phase 3), tabs (Songs, Videos, Albums, Artists, Playlists), suggestions list, recent searches. |
| Library | Playlists, favorites, downloads, recents, with a grid and list toggle and custom playlist covers. |
| Playlist | Header with cover (upload or mosaic), edit title, reorder, download all, play and shuffle. |
| Artist | Header artwork with gradient scrim, top tracks, albums, similar artists. |
| Video | `plan.md` Phase 9. Own `<video>`, audio-only toggle, PiP, fullscreen. |
| Stats | Top tracks and artists, listening time, streaks, yearly Wrapped as a swipeable story-style sequence (reuses `--art-*` palettes). |
| Now Playing **new** (full) | §8.2 and §11. |
| Queue, Lyrics **new** | Right panel (desktop) or sheet tabs (mobile). Lyrics auto-scroll centred with line focus. |
| Downloads **new** | Per-track progress rings, pause and resume (Range-based, `plan.md` Phase 5), storage meter, cap setting. |
| Settings **new** | §14. |
| Profile **new** | §14.2. |
| Theme Studio **new** | §14.3. |

## 14. Settings, profile, customization

### 14.1 Settings structure

- **Appearance:** theme, Theme Studio, font pack, text size, density, corner radius, icon style, background, motion level, startup animation, visualizer style, cover shape, UI sound effects, haptics.
- **Companion:** on or off, talkativeness (Chatty, Normal, Quiet, Silent), dialogue language (English, Hinglish), typewriter speed (Slow, Normal, Fast, Instant), text blips (default off), position, size 1× to 4×, opacity, react to app events, replay intro, replay tour, change my name, import a custom sprite sheet, preview reactions (success, error, wave, sleep).
- **Playback:** crossfade, gapless, normalization, speed, EQ, audio quality (follows `plan.md` format chains), output device (`setSinkId` where supported), sleep timer.
- **Downloads:** storage meter, cap (default 8GB per `plan.md` §15), download quality, delete all.
- **Library:** export and import everything (playlists, favorites, settings, themes) as one JSON backup, since there is no server.
- **Profile:** §14.2.
- **Shortcuts:** list of keys, remap optional.
- **Privacy and data:** clear history, clear stats, clear images.
- **Diagnostics:** canary status and client success rates from `/api/health` (`plan.md` Phase 10), app version.

### 14.2 Profile

Name, avatar, banner, accent colour, short status line, listening snapshot (total hours, top artist, streak), link to Wrapped. All local in Dexie. The display name is also what the companion character calls the user (§11A). Avatar options: upload, pick a preset pixel avatar set (anime-style characters), or initials.

### 14.3 Theme Studio (full customization)

Split view with a live preview pane (mini Home plus mini player). Controls:

- Base theme to start from, accent colour and secondary colour (picker with a contrast guard that refuses unreadable combinations).
- Background: solid, gradient, mesh, **uploaded photo**, or artwork-adaptive. Photo has blur 0 to 40, dim 0 to 80, and an automatic readability scrim that keeps text at AA.
- Surface style: solid, glass, pixel panel. Corner radius 0 to 28. Border width 0 to 3. Grain 0 to 8%. Glow 0 to 100%.
- Font pack, text size, density, icon style, cover shape, visualizer style, press feedback, ambient effect.
- Save as preset with name, rename, duplicate, delete, **export and import** as `.rishify-theme.json`.

Imported theme files are **untrusted data**: validate with a schema (zod), accept only known keys and numeric ranges, reject anything else. **No custom CSS injection in v1.**

### 14.4 Photo uploads

Used for: avatar, profile banner, app background, playlist covers, Now Playing background.

Pipeline (`lib/images/process.ts`):
1. Accept JPEG, PNG, WebP, AVIF, GIF (first frame). **Reject SVG** (script risk). Input cap 10MB.
2. Decode with `createImageBitmap`, apply EXIF orientation, resize (avatar 512px, playlist cover 640px, banner and background 1920px on the long edge), strip EXIF and GPS metadata by re-encoding.
3. Encode to WebP at quality 0.85 with an `OffscreenCanvas` in a worker where available.
4. Crop UI: pan and zoom, circle mask for avatars, 16:9 for banners, 1:1 for covers.
5. Store the resulting `Blob` in Dexie table `media` (never localStorage). Display via object URLs that are revoked on unmount.
6. Images count toward the storage meter and can be cleared independently of downloaded tracks.

## 15. Persistence

| What | Where |
|---|---|
| Boot-critical choices (theme id, font pack, motion level, density, text size) | `localStorage`, read by a tiny inline script in `index.html` **before first paint** so there is no flash of the wrong theme. Also updates `<meta name="theme-color">` and `color-scheme`. |
| Full theme config, presets, settings, profile | Dexie tables `settings`, `themePresets`, `profile` |
| Uploaded images | Dexie table `media` (`id, kind, blob, width, height, createdAt`) |
| Companion settings and progress | Dexie table `settings`: `companion` (enabled, characterId, position and offset, scale, opacity, talkativeness, language, typewriter speed, blips) and `companionState` (intro and tour seen, last seen time, last quip time, counters such as tracks played and pokes, one-time lines already shown). Imported sprite sheets go in `media` with kind `companion-sprite`. |
| Volume, EQ, fade, speed | `localStorage` per `plan.md` §9 |

Dexie schema changes get a version bump with an upgrade path. Never edit a released version in place.

## 16. Website and app parity

| Concern | Website (browser tab) | App (installed PWA) |
|---|---|---|
| Navigation | Sidebar (desktop), bottom nav below 1024 | Same, plus window-controls-overlay title bar on desktop |
| Input | Hover states, keyboard shortcuts, right click | Touch, swipe gestures, long press, haptics |
| Chrome | Browser UI visible | Standalone, safe-area insets respected |
| Splash | Short by default on reload, full on first visit of a session | Full on cold start, native PWA splash from manifest `background_color` and icons first |
| Media | Media Session | Media Session with lock-screen artwork |
| Install | Soft install prompt after the first successful play | n/a |

Components are written once and adapt with container queries and `pointer: coarse` checks, not separate mobile and desktop trees (except the Now Playing sheet versus right panel).

## 17. Accessibility and performance budgets

Accessibility:
- AA contrast in every theme (script-enforced), visible focus rings, full keyboard operation, ARIA labels on icon buttons, live region for track changes, `prefers-reduced-motion`, `prefers-contrast` (increase border contrast), `prefers-reduced-transparency` (glass becomes solid).
- Touch targets at least 44×44.
- Pixel and Hacker effects must never reduce text legibility; ambient layers sit under content at low opacity.

Performance:
- Initial JS under 200KB gzipped (excluding lazy theme assets and fonts). Themes, visualizers, Theme Studio and Wrapped are code-split.
- CLS 0. INP under 200ms. 60fps during Now Playing with visualizer on a mid-range Android phone; Adaptive downgrade keeps it smooth on weaker ones.
- At most 2 stacked `backdrop-filter` layers on mobile, blur radius 24px or less. At most 40 particles at once.
- Lists virtualize past 100 rows (`plan.md` Phase 3). No stagger animation on virtualized rows beyond the first viewport.
- Design token export: a build step writes `design.tokens.json` (W3C Design Tokens format) from the theme files, for a future native port.

## 18. Code layout and `plan.md` amendments

New files (extend `plan.md` §6):

```
web/src/theme/{tokens.css, themes/*.css, presets.ts, ThemeProvider.tsx, themeBoot.js, contrast.ts, extractPalette.ts}
web/src/motion/{springs.ts, transitions.ts, haptics.ts, sfx.ts}
web/src/components/splash/{Splash.tsx, RishifyMark.tsx, boots/*.tsx}
web/src/components/visualizer/{Visualizer.tsx, styles/*.ts}
web/src/components/settings/*
web/src/components/profile/*
web/src/components/studio/*          # Theme Studio
web/src/lib/images/{process.ts, crop.tsx}
web/src/components/companion/{Companion.tsx, DialogueBox.tsx, CloudBubble.tsx, TourSpotlight.tsx, companion-bounds.ts}
web/src/companion/{bus.ts, director.ts, dialogues/en.ts, dialogues/hinglish.ts, manifest.ts}
web/public/companion/rishi/{sheet.png, manifest.json}
web/src/store/{theme,settings}.ts
```

Dexie additions: tables `settings`, `themePresets`, `profile`, `media` (see §15).

**Required amendment to `plan.md` (Phase 3):** add `GET /api/art?t=<signed>`, a Worker proxy for artwork.
- Reason: `plan.md` rule 2 says the client never talks to YouTube hosts, and canvas palette extraction needs same-origin images.
- `<img>` cannot send an `Authorization` header, so it uses a short-lived HMAC-signed token exactly like `/api/stream`. `/api/search` DTOs return artwork as a signed `/api/art` URL.
- Cache with `caches.default`, `Cache-Control: public, max-age=86400`, size-limited, resize to the requested width where the source allows.
- Verify HMAC first (invalid gives 401, expired gives 410), same as `/api/stream`.

## 19. Delivery phases (design work mapped onto `plan.md` phases)

| `plan.md` phase | Design deliverables |
|---|---|
| 0 Scaffold | Tokens, `ThemeProvider`, `themeBoot.js`, Signature + Daylight themes, Modern font pack, base layout shell (sidebar, top bar, player bar placeholder), inline splash (Signature boot), passphrase gate, mark and favicon |
| 2 Player | PlayerBar, SeekBar, VolumeSlider, play/pause morph, buffering ring, Media Session artwork, basic Now Playing, track-change animation |
| 3 Search + Home | Cards, rows, tabs, skeletons, route transitions, `/api/art`, artwork palette extraction, empty states |
| 4 Library | Queue drag and drop, playlist covers, image pipeline, basic Profile, unavailable state, **companion core** (sprite, drag, cloud bubble, dialogue box, first-launch intro, name capture) |
| 5 Offline | Downloads screen, progress rings, storage meter |
| 6 Premium audio | EQPanel with response curve, visualizer, vinyl mode, sleep timer UI, UI sound effects, **remaining themes** (AMOLED, Cozy, Sakura, Pixel, Hacker, Aurora) with per-theme boots |
| 7 Discovery | Lyrics panel, Stats, Wrapped sequence |
| 8 PWA | Maskable icons, native splash, install prompt, full Theme Studio and export/import, window-controls-overlay |
| 9 Video | Video screen UI, PiP and fullscreen controls |
| 10 Ops | Diagnostics screen, stale-client warning styling |

Companion event lines are added as each feature lands: downloads in Phase 5, equalizer and sleep timer in Phase 6, milestones and yearly recap in Phase 7, install prompt in Phase 8, stale-client warning in Phase 10. The companion core never waits on them.

## 20. Acceptance criteria

1. Changing theme applies in under 100ms with no flash on reload (verified with throttled CPU).
2. All 8 built-in themes pass the contrast script.
3. Splash paints before the JS bundle executes, never delays first audio, and Short or Off settings work. Reduced motion forces Short.
4. Mark animation: draw, rise, then bounce while audio plays and settle when paused.
5. Now Playing sustains 60fps with Bars visualizer on a mid-range Android phone, and Adaptive mode degrades without visible glitches.
6. Pausing music decelerates the vinyl smoothly and stops the visualizer loop (confirm no rAF running when paused or tab hidden).
7. Uploading a 9MB JPEG produces an avatar under 300KB, EXIF stripped; an SVG upload is rejected with a clear message.
8. Theme export then import round-trips exactly; a malformed or hostile file is rejected without side effects.
9. Mixed Hindi, Punjabi and English titles render with no missing glyphs in every font pack.
10. CLS 0 on Home, Search and Library. Initial JS under 200KB gzipped.
11. Every interactive element is reachable and operable by keyboard; focus ring visible in every theme.
12. UI sound effects never alter or interrupt music (toggle them while playing with EQ on).
13. First launch: after the passphrase gate the intro plays, asks for a name if none is saved, greets "Hello, {name}!", introduces Rishi as the creator, and offers the tour. Skip works at any point, and the intro can be replayed from Settings.
14. Dialogue box: text types out at the chosen speed, a tap completes the line, the next tap advances, choices work by pointer and keyboard. In Reduced motion the text appears instantly.
15. The companion can be dragged but never more than half outside its host, re-clamps on resize, remembers its position, and never overlaps the player bar, mini player, bottom nav or transport controls.
16. Hiding it plays the parting line, then removes it; Settings can bring it back with the restore line.
17. Talkativeness is honoured: Quiet never speaks ambiently, Silent speaks only when poked, and no ambient line appears in the first 10 seconds, during fullscreen video, while a toast is showing, or while the user types.
18. Playback is untouched: a code check shows the companion never imports from `engine.ts` or calls any playback action, and playback behaves identically with the companion on or off.
19. The companion adds under 1ms per frame, its `requestAnimationFrame` loop stops when hidden or the tab is hidden, and it holds a frozen first frame in Reduced or Off motion.
20. Importing a custom sprite sheet accepts a valid PNG and rejects non-PNG files, SVG, files over 2MB and frames smaller than 8px.

## 21. DO NOT

- ❌ Copy Spotify's logo, green, font, icons or exact layout.
- ❌ Hard-code colours, radii, durations or fonts in components.
- ❌ Load fonts or icons from a CDN at runtime.
- ❌ Animate layout properties (`width`, `height`, `top`, `left`).
- ❌ Use `setInterval` for visuals, or run more than one visual rAF loop.
- ❌ Put animation code inside `engine.ts` or let it block the audio path.
- ❌ Route UI sound effects through the music AudioContext or EQ graph.
- ❌ Store uploaded images in `localStorage`, or accept SVG uploads.
- ❌ Allow custom CSS or script injection from imported themes in v1.
- ❌ Autoplay audio on load (browsers block it; the splash is silent).
- ❌ Fake loading progress or add an artificial delay to the splash.
- ❌ Flash anything more than 3 times per second.
- ❌ Fade-and-slide-in every section or add hover effects to every element for decoration.
- ❌ Ship a theme that is only a palette swap.
- ❌ Make light themes an afterthought. Daylight and Sakura get the same polish as dark ones.
- ❌ Name or draw the companion after an existing anime, game or film character, or use official sprites, emblems or logos.
- ❌ Let the companion control playback, import from `engine.ts`, or place sound in the music AudioContext.
- ❌ Let the companion or its dialogue cover the player bar, seek bar or transport controls.
- ❌ Make the companion nag, repeat the same line twice in a row, or speak during fullscreen video.
- ❌ Record keystrokes globally for the typing reaction; react only to input in the app's own text fields.
- ❌ Send the user's name, dialogue history or counters to the Worker or any server.
- ❌ Dim the whole screen for ambient quips; only the tour spotlight uses a scrim, and it is always skippable.

## 22. Open questions to confirm before Phase 0

1. Is **Signature** (indigo ink, pink accent) the right default, or should the default be a different theme? Colours are tokens, so changing it is cheap.
2. Pixel avatar presets: should the agent draw an original anime-style set, or will you supply your own character art? (Do not use copyrighted characters.)
3. UI sound effects: keep them as an opt-in setting (default Off), or drop them from v1?
4. Companion language: should the default dialogue language be English or Hinglish? (Both ship; this only sets the default.)
5. Should the creator line say "I'm Rishi, the creator of this app" exactly as in §11A.7, or do you want a different wording or a short note about why you built Rishify?