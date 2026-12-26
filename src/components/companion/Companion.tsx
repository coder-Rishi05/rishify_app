import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { EyeOff } from 'lucide-react';
import { companionBus } from '../../companion/bus';
import { EN_DIALOGUES, type DialoguePage } from '../../companion/dialogues/en';
import { HINGLISH_DIALOGUES } from '../../companion/dialogues/hinglish';
import {
  SNOWMAN_EN_DIALOGUES,
  SNOWMAN_HINGLISH_DIALOGUES,
} from '../../companion/dialogues/snowman';
import {
  CompanionManifestSchema,
  type CompanionEmotion,
  type CompanionManifest,
} from '../../companion/manifest';
import { useCompanionStore } from '../../store/companion';
import { usePlayerStore } from '../../store/player';
import { useThemeStore } from '../../store/theme';
import { SnowmanSprite } from './SnowmanSprite';

const SPEED_MS = { slow: 45, normal: 28, fast: 14, instant: 0 } as const;

const clamp = (val: number, min: number, max: number) =>
  min <= max ? Math.min(Math.max(val, min), max) : min;

function fillTokens(text: string, displayName: string, extra?: Record<string, string | number>) {
  const name = displayName.trim() || 'friend';
  let out = text.replace(/\{name\}/g, name);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      out = out.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return out;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Sprite canvas renderer with its own isolated rAF loop.
 * Stops cleanly when hidden or in Reduced/Off motion.
 */
function SpriteCanvas({
  image,
  manifest,
  emotion,
  scale,
  frozen,
}: {
  image: HTMLImageElement | null;
  manifest: CompanionManifest | null;
  emotion: CompanionEmotion;
  scale: number;
  frozen: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !manifest) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const anim =
      manifest.animations[emotion] ??
      manifest.animations.idle ??
      Object.values(manifest.animations)[0];
    if (!anim) return;

    const drawFrame = (frameIndex: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        image,
        frameIndex * manifest.frameWidth,
        anim.row * manifest.frameHeight,
        manifest.frameWidth,
        manifest.frameHeight,
        0,
        0,
        manifest.frameWidth,
        manifest.frameHeight,
      );
    };

    if (frozen || document.visibilityState === 'hidden') {
      drawFrame(0);
      return;
    }

    let rafId = 0;
    let frame = 0;
    let last = performance.now();
    const interval = 1000 / Math.max(1, anim.fps);
    drawFrame(0);

    const loop = (now: number) => {
      if (document.visibilityState === 'visible' && now - last >= interval) {
        last = now;
        if (anim.loop) {
          frame = (frame + 1) % anim.frames;
        } else {
          frame = Math.min(frame + 1, anim.frames - 1);
        }
        drawFrame(frame);
      }
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [image, manifest, emotion, frozen]);

  const w = (manifest?.frameWidth ?? 32) * scale;
  const h = (manifest?.frameHeight ?? 32) * scale;

  return (
    <canvas
      ref={canvasRef}
      width={manifest?.frameWidth ?? 32}
      height={manifest?.frameHeight ?? 32}
      style={{ width: w, height: h, imageRendering: 'pixelated' }}
      className="block select-none pointer-events-none"
    />
  );
}

/**
 * Presentation-only Rishi pixel-art companion (design.md §11A).
 * NEVER imports from engine.ts or controls playback.
 */
export function Companion({ appReady }: { appReady: boolean }) {
  const settings = useCompanionStore();
  const isPlaying = usePlayerStore((s) => s.status === 'playing');
  const hasQueue = usePlayerStore((s) => s.queue.length > 0);
  const motion = useThemeStore((s) => s.motion);
  const theme = useThemeStore((s) => s.theme);

  const [manifest, setManifest] = useState<CompanionManifest | null>(null);
  const [sheet, setSheet] = useState<HTMLImageElement | null>(null);
  const [reaction, setReaction] = useState<CompanionEmotion | null>(null);
  const [bubbleText, setBubbleText] = useState<string | null>(null);
  const [scenePages, setScenePages] = useState<DialoguePage[] | null>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const [typedCount, setTypedCount] = useState(0);
  const [nameDraft, setNameDraft] = useState(settings.displayName);
  const [isTour, setIsTour] = useState(false);
  const [bubbleAlign, setBubbleAlign] = useState<{ horizontal: 'left' | 'right'; vertical: 'top' | 'bottom' }>({
    horizontal: 'right',
    vertical: 'top',
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number; moved: boolean } | null>(null);
  const reactionTimerRef = useRef<number | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);

  const isSnowman = settings.character === 'snowman';
  const companionName = isSnowman ? settings.snowmanName.trim() || 'Snowy' : manifest?.name ?? 'Rishi';
  const pack = isSnowman
    ? settings.language === 'hinglish'
      ? SNOWMAN_HINGLISH_DIALOGUES
      : SNOWMAN_EN_DIALOGUES
    : settings.language === 'hinglish'
      ? HINGLISH_DIALOGUES
      : EN_DIALOGUES;
  const frozen = motion !== 'full';

  // Load manifest + sprite sheet
  useEffect(() => {
    let cancelled = false;
    fetch('/companion/rishi/manifest.json')
      .then((r) => r.json())
      .then((raw) => {
        const parsed = CompanionManifestSchema.safeParse(raw);
        if (!cancelled && parsed.success) {
          setManifest(parsed.data);
        }
      })
      .catch(() => undefined);

    const img = new Image();
    img.src = '/companion/rishi/sheet.png';
    img.onload = () => {
      if (!cancelled) setSheet(img);
    };
    return () => {
      cancelled = true;
    };
  }, []);

  const flashReaction = (emotion: CompanionEmotion, durationMs = 1600) => {
    setReaction(emotion);
    if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = window.setTimeout(() => setReaction(null), durationMs);
  };

  const showBubble = (text: string, emotion?: CompanionEmotion, ms = 6000) => {
    setBubbleText(text);
    if (emotion) flashReaction(emotion, ms);
    if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    bubbleTimerRef.current = window.setTimeout(() => setBubbleText(null), ms);
  };

  const openScene = (pages: DialoguePage[], tourMode = false) => {
    setIsTour(tourMode);
    setScenePages(pages);
    setPageIdx(0);
    setTypedCount(0);
    setBubbleText(null);
  };

  // First-launch intro (once)
  useEffect(() => {
    if (!appReady || !settings.enabled || settings.introSeen) return;
    const t = window.setTimeout(() => {
      const pages = settings.displayName.trim() ? pack.introWithName : pack.introNoName;
      openScene(pages, false);
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appReady, settings.enabled, settings.introSeen]);

  // Typing reaction on app inputs only (never global keystroke logging)
  useEffect(() => {
    if (!settings.enabled) return;
    const onInput = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        flashReaction('typing', 650);
      }
    };
    document.addEventListener('input', onInput);
    return () => document.removeEventListener('input', onInput);
  }, [settings.enabled]);

  // Subscribe to companionBus events
  useEffect(() => {
    return companionBus.subscribe((ev) => {
      if (ev.type === 'replay-intro') {
        openScene(settings.displayName.trim() ? pack.introWithName : pack.introNoName, false);
        return;
      }
      if (ev.type === 'replay-tour') {
        openScene(pack.tour, true);
        return;
      }
      if (ev.type === 'preview-reaction') {
        flashReaction(ev.emotion, 2000);
        return;
      }
      if (!settings.enabled || !settings.reactToEvents) return;
      if (settings.talkativeness === 'silent') return;

      switch (ev.type) {
        case 'theme-changed':
          showBubble(
            fillTokens(pack.themeChanged[ev.theme] ?? pack.themeChanged.Custom, settings.displayName),
            'wave',
          );
          break;
        case 'playlist-saved':
          showBubble(pickRandom(pack.events.playlistSaved), 'success');
          break;
        case 'playlist-imported':
          showBubble(
            fillTokens(pack.events.playlistImported, settings.displayName, { count: ev.count }),
            'success',
          );
          break;
        case 'download-complete':
          showBubble(pickRandom(pack.events.downloadComplete), 'success');
          break;
        case 'download-error':
          showBubble(pickRandom(pack.events.downloadError), 'error');
          break;
        case 'track-unavailable':
          showBubble(pickRandom(pack.events.trackUnavailable), 'error');
          break;
        case 'first-favorite':
          showBubble(pack.events.firstFavorite, 'success');
          break;
        case 'theme-saved':
          showBubble(pack.events.themeSaved, 'success');
          break;
        case 'photo-applied':
          showBubble(pack.events.photoApplied, 'success');
          break;
        case 'photo-rejected':
          showBubble(pack.events.photoRejected, 'error');
          break;
        case 'eq-used':
          showBubble(pack.events.eqUsed, 'idle');
          break;
        case 'sleep-timer-set':
          showBubble(pack.events.sleepTimerSet, 'idle');
          break;
        case 'sleep-timer-done':
          showBubble(fillTokens(pack.events.sleepTimerDone, settings.displayName), 'sleep');
          break;
        case 'online':
          showBubble(pack.events.online, 'success');
          break;
        case 'offline':
          showBubble(pack.events.offline, 'idle');
          break;
        case 'custom-quip':
          showBubble(fillTokens(ev.text, settings.displayName), ev.emotion);
          break;
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.enabled, settings.reactToEvents, settings.talkativeness, settings.displayName, pack]);

  // Dialogue typewriter
  const activePage = scenePages?.[pageIdx];
  const fullText = activePage ? fillTokens(activePage.text, settings.displayName) : '';
  const typingDone = typedCount >= fullText.length;

  useEffect(() => {
    if (!activePage) return;
    const ms = frozen ? 0 : SPEED_MS[settings.typewriterSpeed];
    if (ms === 0) {
      setTypedCount(fullText.length);
      return;
    }
    if (typedCount >= fullText.length) return;
    const ch = fullText[typedCount - 1];
    const pause = ch === ',' ? 150 : ch === '.' || ch === '!' || ch === '?' ? 260 : 0;
    const t = window.setTimeout(() => setTypedCount((c) => c + 1), ms + pause);
    return () => window.clearTimeout(t);
  }, [activePage, fullText, typedCount, settings.typewriterSpeed, frozen]);

  const finishScene = () => {
    if (isTour) {
      settings.update({ tourSeen: true });
    } else {
      settings.update({ introSeen: true });
    }
    setScenePages(null);
    setIsTour(false);
  };

  const advancePage = () => {
    if (!scenePages || !activePage) return;
    if (!typingDone) {
      setTypedCount(fullText.length);
      return;
    }
    if (activePage.input?.key === 'displayName') {
      settings.update({ displayName: nameDraft.trim() });
    }
    if (pageIdx < scenePages.length - 1) {
      setPageIdx((i) => i + 1);
      setTypedCount(0);
    } else {
      finishScene();
    }
  };

  // Dragging with pointer capture
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      baseX: settings.offsetX,
      baseY: settings.offsetY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  // Strict viewport boundary clamping using the actual rendered container bounds
  const updateBubbleAlign = (rect: DOMRect) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    setBubbleAlign({
      horizontal: centerX < vw / 2 ? 'left' : 'right',
      vertical: centerY < vh * 0.42 ? 'bottom' : 'top',
    });
  };

  const clampOffset = (ox: number, oy: number) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isDesktop = vw >= 1024;
    const edgePad = 8;
    const topReserve = 60;
    const bottomReserve = isDesktop
      ? hasQueue
        ? 96
        : 12
      : hasQueue
        ? 132
        : 68;

    const el = containerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      // Base (untranslated) bounding box
      const baseLeft = rect.left - settings.offsetX;
      const baseTop = rect.top - settings.offsetY;
      const w = rect.width;
      const h = rect.height;

      const minX = edgePad - baseLeft;
      const maxX = vw - edgePad - w - baseLeft;
      const minY = topReserve - baseTop;
      const maxY = vh - bottomReserve - h - baseTop;

      return {
        x: Math.round(clamp(ox, minX, maxX)),
        y: Math.round(clamp(oy, minY, maxY)),
      };
    }

    const spriteSize = (manifest?.frameWidth ?? 32) * settings.scale;
    const maxTravelX = Math.max(0, vw - spriteSize - edgePad * 2);
    const maxTravelY = Math.max(0, vh - spriteSize - topReserve - bottomReserve - 18);

    const minX = settings.anchor === 'bottom-left' ? 0 : -maxTravelX;
    const maxX = settings.anchor === 'bottom-left' ? maxTravelX : 0;
    const minY = settings.anchor === 'top-right' ? 0 : -maxTravelY;
    const maxY = settings.anchor === 'top-right' ? maxTravelY : 0;

    return {
      x: Math.round(clamp(ox, minX, maxX)),
      y: Math.round(clamp(oy, minY, maxY)),
    };
  };

  // Re-clamp on viewport resize, scale change, anchor change, or player bar toggle
  useEffect(() => {
    if (!manifest || !settings.enabled) return;
    const reclamp = () => {
      const clamped = clampOffset(settings.offsetX, settings.offsetY);
      if (clamped.x !== settings.offsetX || clamped.y !== settings.offsetY) {
        settings.update({ offsetX: clamped.x, offsetY: clamped.y });
      }
      if (containerRef.current) {
        updateBubbleAlign(containerRef.current.getBoundingClientRect());
      }
    };
    reclamp();
    window.addEventListener('resize', reclamp);
    return () => window.removeEventListener('resize', reclamp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, settings.enabled, settings.scale, settings.anchor, hasQueue, settings.offsetX, settings.offsetY]);

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
      const clamped = clampOffset(dragRef.current.baseX + dx, dragRef.current.baseY + dy);
      settings.update({ offsetX: clamped.x, offsetY: clamped.y });
      if (containerRef.current) {
        updateBubbleAlign(containerRef.current.getBoundingClientRect());
      }
    }
  };

  const onPointerUp = () => {
    const wasTap = dragRef.current && !dragRef.current.moved;
    dragRef.current = null;
    if (wasTap) {
      const nextPokes = settings.pokeCount + 1;
      settings.update({ pokeCount: nextPokes });
      const idx = Math.min(pack.pokeReplies.length - 1, Math.max(0, nextPokes - 1));
      showBubble(fillTokens(pack.pokeReplies[idx], settings.displayName), 'wave', 4500);
    }
  };

  if (!settings.enabled || !manifest) return null;

  const restingEmotion: CompanionEmotion = isPlaying ? 'listening' : 'idle';
  const currentEmotion: CompanionEmotion =
    activePage && !typingDone
      ? 'talk'
      : activePage?.emotion ?? reaction ?? restingEmotion;

  const isPixel = theme === 'pixel' || theme === 'pixel-gb';
  const bottomOffset = hasQueue ? 'bottom-[140px] lg:bottom-[104px]' : 'bottom-[74px] lg:bottom-[20px]';
  const anchorClass =
    settings.anchor === 'bottom-left'
      ? `left-4 ${bottomOffset}`
      : settings.anchor === 'top-right'
        ? 'right-4 top-16'
        : `right-4 ${bottomOffset}`;

  return (
    <>
      {/* Draggable sprite + cloud bubble */}
      <div
        ref={containerRef}
        className={`fixed z-30 select-none touch-none ${anchorClass} group`}
        style={{
          transform: `translate(${settings.offsetX}px, ${settings.offsetY}px)`,
          opacity: settings.opacity,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {bubbleText && !activePage && (
          <div
            role="status"
            aria-live="polite"
            onClick={() => setBubbleText(null)}
            className={`absolute w-max max-w-[min(220px,calc(100vw-24px))] whitespace-normal break-words px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text)] cursor-pointer rishify-surface-enter ${
              bubbleAlign.vertical === 'bottom' ? 'top-full mt-2' : 'bottom-full mb-2'
            } ${bubbleAlign.horizontal === 'left' ? 'left-0' : 'right-0'}`}
            style={{
              backgroundColor: 'var(--surface-container-high)',
              border: 'var(--border-width) solid var(--accent)',
              borderRadius: isPixel ? '0px' : 'var(--radius-lg)',
              boxShadow: 'var(--shadow-2)',
              fontFamily: theme === 'hacker' ? 'var(--font-mono)' : 'var(--font-body)',
            }}
          >
            {theme === 'hacker' && <span className="text-[var(--accent)] mr-1">&gt;</span>}
            {bubbleText}
          </div>
        )}

        <div className="relative flex flex-col items-center cursor-grab active:cursor-grabbing">
          <button
            type="button"
            aria-label={`Hide ${companionName} companion`}
            title="Hide companion (restore in Settings)"
            onClick={() => {
              showBubble(pack.hideLine, 'wave', 1200);
              window.setTimeout(() => settings.update({ enabled: false }), 900);
            }}
            className="absolute -top-1 -right-1 p-1 rounded-full bg-[var(--surface-container-high)] border border-[var(--border)] text-[var(--text-3)] hover:text-[var(--text)] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
          >
            <EyeOff className="h-3 w-3" />
          </button>

          {isSnowman ? (
            <SnowmanSprite emotion={currentEmotion} scale={settings.scale} frozen={frozen} />
          ) : (
            <div className="relative">
              <SpriteCanvas
                image={sheet}
                manifest={manifest}
                emotion={currentEmotion}
                scale={settings.scale}
                frozen={frozen}
              />
              {/* Sleek pixel headphones overlay — original Rishi sprite untouched */}
              <svg
                width={(manifest?.frameWidth ?? 32) * settings.scale}
                height={(manifest?.frameHeight ?? 32) * settings.scale}
                viewBox="0 0 32 32"
                shapeRendering="crispEdges"
                className="absolute inset-0 pointer-events-none select-none"
                aria-hidden="true"
              >
                <rect x="10" y="3.5" width="12" height="1.5" fill="var(--accent)" />
                <rect x="9" y="5" width="1.5" height="6" fill="var(--accent)" />
                <rect x="21.5" y="5" width="1.5" height="6" fill="var(--accent)" />
                <rect x="7.5" y="9" width="2.8" height="4.5" fill="#111827" />
                <rect x="8.1" y="9.6" width="1.6" height="3.3" fill="var(--accent)" />
                <rect x="21.7" y="9" width="2.8" height="4.5" fill="#111827" />
                <rect x="22.3" y="9.6" width="1.6" height="3.3" fill="var(--accent)" />
              </svg>
            </div>
          )}
          <span className="text-[10px] text-[var(--text-3)] mt-0.5 leading-none">
            {companionName}
          </span>
        </div>
      </div>

      {/* Game-style dialogue box (intro / tour) */}
      {activePage && (
        <div
          className={`fixed inset-x-0 z-[60] flex justify-center px-3 pointer-events-none ${
            hasQueue ? 'bottom-[136px] lg:bottom-[104px]' : 'bottom-[70px] lg:bottom-[24px]'
          }`}
        >
          <div
            role="dialog"
            aria-label={`${companionName} companion dialogue`}
            className="relative w-full max-w-[640px] p-4 sm:p-5 rishify-surface-enter pointer-events-auto"
            style={{
              backgroundColor: 'var(--surface-container-high)',
              border: 'var(--border-width) solid var(--border)',
              borderRadius: isPixel ? '0px' : 'var(--radius-xl)',
              boxShadow: 'var(--shadow-2)',
            }}
          >
            {/* Name plate */}
            <div
              className="absolute -top-3 left-5 px-3 py-0.5 text-xs font-bold"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--on-accent)',
                borderRadius: isPixel ? '0px' : '9999px',
                fontFamily: 'var(--font-display)',
              }}
            >
              {companionName}
            </div>

            <button
              type="button"
              onClick={finishScene}
              className="absolute top-3 right-4 text-[11px] text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
            >
              Skip
            </button>

            <div className="flex items-start gap-4 pt-1">
              <div
                className="shrink-0 p-1 bg-[var(--surface)] border border-[var(--border)]"
                style={{ borderRadius: isPixel ? '0px' : 'var(--radius-md)' }}
              >
                {isSnowman ? (
                  <SnowmanSprite
                    emotion={typingDone ? activePage.emotion ?? 'idle' : 'talk'}
                    scale={2}
                    frozen={frozen}
                  />
                ) : (
                  <div className="relative">
                    <SpriteCanvas
                      image={sheet}
                      manifest={manifest}
                      emotion={typingDone ? activePage.emotion ?? 'idle' : 'talk'}
                      scale={2}
                      frozen={frozen}
                    />
                    <svg
                      width={(manifest?.frameWidth ?? 32) * 2}
                      height={(manifest?.frameHeight ?? 32) * 2}
                      viewBox="0 0 32 32"
                      shapeRendering="crispEdges"
                      className="absolute inset-0 pointer-events-none select-none"
                      aria-hidden="true"
                    >
                      <rect x="10" y="3.5" width="12" height="1.5" fill="var(--accent)" />
                      <rect x="9" y="5" width="1.5" height="6" fill="var(--accent)" />
                      <rect x="21.5" y="5" width="1.5" height="6" fill="var(--accent)" />
                      <rect x="7.5" y="9" width="2.8" height="4.5" fill="#111827" />
                      <rect x="8.1" y="9.6" width="1.6" height="3.3" fill="var(--accent)" />
                      <rect x="21.7" y="9" width="2.8" height="4.5" fill="#111827" />
                      <rect x="22.3" y="9.6" width="1.6" height="3.3" fill="var(--accent)" />
                    </svg>
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-3">
                <p
                  onClick={advancePage}
                  className="text-sm leading-relaxed text-[var(--text)] min-h-[2.6rem] cursor-pointer pr-8"
                  style={{ fontFamily: theme === 'hacker' ? 'var(--font-mono)' : 'var(--font-body)' }}
                >
                  {fullText.slice(0, typedCount)}
                  {typingDone && !activePage.choices && !activePage.input && (
                    <span
                      className="inline-block ml-1.5 text-[var(--accent)] text-xs"
                      style={{ animation: 'companion-blink-arrow 1s infinite' }}
                    >
                      ▼
                    </span>
                  )}
                </p>

                {activePage.input?.key === 'displayName' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      advancePage();
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      autoFocus
                      maxLength={activePage.input.max}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      placeholder="Your name..."
                      className="min-w-0 flex-1 bg-[var(--bg-base)] border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
                      style={{ borderRadius: isPixel ? '0px' : 'var(--radius-sm)' }}
                    />
                    <button
                      type="submit"
                      className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-3.5 py-2 cursor-pointer"
                      style={{ borderRadius: isPixel ? '0px' : 'var(--radius-sm)' }}
                    >
                      Continue
                    </button>
                  </form>
                )}

                {activePage.choices && typingDone && (
                  <div className="flex flex-wrap gap-2">
                    {activePage.choices.map((ch) => (
                      <button
                        key={ch.label}
                        type="button"
                        onClick={() => {
                          if (ch.action === 'startTour') {
                            openScene(pack.tour, true);
                          } else {
                            settings.update({ introSeen: true });
                            setScenePages(null);
                            showBubble(pack.exploreEnd, 'wave', 4000);
                          }
                        }}
                        className="px-3.5 py-1.5 text-xs font-semibold border border-[var(--accent)]/40 bg-[var(--accent)]/15 hover:bg-[var(--accent)] hover:text-[var(--on-accent)] text-[var(--accent)] transition-colors cursor-pointer"
                        style={{ borderRadius: isPixel ? '0px' : '9999px' }}
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                )}

                {!activePage.choices && !activePage.input && (
                  <div className="flex items-center justify-between pt-0.5">
                    <div className="flex gap-1.5">
                      {scenePages?.map((_, idx) => (
                        <span
                          key={idx}
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor:
                              idx === pageIdx ? 'var(--accent)' : 'var(--border)',
                          }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={advancePage}
                      className="text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {pageIdx === (scenePages?.length ?? 1) - 1 ? 'Done' : 'Next'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
