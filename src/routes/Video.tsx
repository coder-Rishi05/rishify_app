import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  FastForward,
  Headphones,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  ShieldCheck,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api, type SponsorBlockSegment } from '../lib/api';
import { clamp, formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/player';

const VIDEO_PREFS_KEY = 'rishify_video_prefs_v1';

interface VideoPrefs {
  autoSkip: boolean;
  enabledCategories: string[];
  volume: number;
  muted: boolean;
  playbackRate: number;
}

const SB_CATEGORY_META: Record<string, { label: string; barClass: string; chipClass: string }> = {
  sponsor: {
    label: 'Sponsor',
    barClass: 'bg-emerald-400',
    chipClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  intro: {
    label: 'Intro',
    barClass: 'bg-cyan-400',
    chipClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  },
  outro: {
    label: 'Outro',
    barClass: 'bg-sky-400',
    chipClass: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  },
  selfpromo: {
    label: 'Self-Promo',
    barClass: 'bg-amber-400',
    chipClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  interaction: {
    label: 'Interaction',
    barClass: 'bg-fuchsia-400',
    chipClass: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300',
  },
  music_offtopic: {
    label: 'Non-Music',
    barClass: 'bg-rose-400',
    chipClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  },
  preview: {
    label: 'Preview',
    barClass: 'bg-indigo-400',
    chipClass: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300',
  },
  filler: {
    label: 'Filler',
    barClass: 'bg-violet-400',
    chipClass: 'border-violet-500/40 bg-violet-500/15 text-violet-300',
  },
};

const DEFAULT_ENABLED_CATS = Object.keys(SB_CATEGORY_META);
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;

function loadVideoPrefs(): VideoPrefs {
  const fallback: VideoPrefs = {
    autoSkip: true,
    enabledCategories: DEFAULT_ENABLED_CATS,
    volume: 0.85,
    muted: false,
    playbackRate: 1,
  };
  try {
    const raw = localStorage.getItem(VIDEO_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VideoPrefs>;
    return {
      autoSkip: typeof parsed.autoSkip === 'boolean' ? parsed.autoSkip : fallback.autoSkip,
      enabledCategories: Array.isArray(parsed.enabledCategories)
        ? parsed.enabledCategories.filter((c): c is string => typeof c === 'string')
        : fallback.enabledCategories,
      volume: typeof parsed.volume === 'number' ? clamp(parsed.volume, 0, 1) : fallback.volume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : fallback.muted,
      playbackRate:
        typeof parsed.playbackRate === 'number'
          ? clamp(parsed.playbackRate, 0.5, 2)
          : fallback.playbackRate,
    };
  } catch {
    return fallback;
  }
}

function saveVideoPrefs(prefs: VideoPrefs): void {
  try {
    localStorage.setItem(VIDEO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  );
}

export function Video() {
  const navigate = useNavigate();
  const { videoId: paramVideoId } = useParams();
  const [searchParams] = useSearchParams();
  const { currentTrack, currentTime: audioTime, queue, pause, seek: seekAudio, playTrack } =
    usePlayerStore();

  const activeVideoId = (paramVideoId ?? currentTrack?.id ?? '').trim();
  const initialSeekRef = useRef<number>(
    Number(searchParams.get('t') ?? '') || (currentTrack?.id === activeVideoId ? audioTime : 0),
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const skippedIdsRef = useRef<Set<string>>(new Set());

  const [prefs, setPrefs] = useState<VideoPrefs>(() => loadVideoPrefs());
  const [streamInfo, setStreamInfo] = useState<{
    streamUrl: string;
    itag: number;
    client?: string;
    mime: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPip, setIsPip] = useState(false);
  const [segments, setSegments] = useState<SponsorBlockSegment[]>([]);
  const [skipNotice, setSkipNotice] = useState<{
    label: string;
    skippedSec: number;
    undoTo: number;
    uuid: string;
  } | null>(null);
  const [customVideoInput, setCustomVideoInput] = useState('');

  const pipSupported =
    typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  const activeTrackMeta = useMemo(() => {
    if (currentTrack?.id === activeVideoId) return currentTrack;
    return queue.find((t) => t.id === activeVideoId) ?? null;
  }, [activeVideoId, currentTrack, queue]);

  const updatePrefs = useCallback((patch: Partial<VideoPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVideoPrefs(next);
      return next;
    });
  }, []);

  // Pause singleton audio deck while Video mode owns playback
  useEffect(() => {
    pause();
  }, [activeVideoId, pause]);

  // Resolve muxed video stream + SponsorBlock segments
  useEffect(() => {
    if (!activeVideoId) {
      setStreamInfo(null);
      setSegments([]);
      setErrorMsg(null);
      return;
    }

    const controller = new AbortController();
    skippedIdsRef.current.clear();
    setSkipNotice(null);
    setLoading(true);
    setErrorMsg(null);
    setStreamInfo(null);
    setTime(0);
    setDuration(activeTrackMeta?.duration ?? 0);

    api
      .resolveStream(activeVideoId, 'video', { preferMuxed: true })
      .then((res) => {
        if (!controller.signal.aborted) {
          setStreamInfo({
            streamUrl: res.streamUrl,
            itag: res.itag,
            client: res.client,
            mime: res.mime,
          });
          if (res.duration && res.duration > 0) setDuration(res.duration);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to resolve video stream');
          setLoading(false);
        }
      });

    api
      .sponsorBlock(activeVideoId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setSegments(res.segments);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setSegments([]);
      });

    return () => controller.abort();
  }, [activeVideoId, activeTrackMeta?.duration]);

  // Sync volume, mute, playbackRate with pitch preservation onto <video>
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = prefs.volume;
    v.muted = prefs.muted;
    v.playbackRate = prefs.playbackRate;
    v.preservesPitch = true;
  }, [prefs.volume, prefs.muted, prefs.playbackRate, streamInfo]);

  // Track fullscreen & PiP state changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    const onEnterPip = () => setIsPip(true);
    const onLeavePip = () => setIsPip(false);

    document.addEventListener('fullscreenchange', onFsChange);
    const v = videoRef.current;
    v?.addEventListener('enterpictureinpicture', onEnterPip);
    v?.addEventListener('leavepictureinpicture', onLeavePip);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      v?.removeEventListener('enterpictureinpicture', onEnterPip);
      v?.removeEventListener('leavepictureinpicture', onLeavePip);
    };
  }, [streamInfo]);

  // Auto-hide skip toast after 6s
  useEffect(() => {
    if (!skipNotice) return;
    const t = window.setTimeout(() => setSkipNotice(null), 6000);
    return () => window.clearTimeout(t);
  }, [skipNotice]);

  const togglePlay = useCallback(async () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      try {
        await v.play();
      } catch {
        // ignore autoplay block
      }
    } else {
      v.pause();
    }
  }, []);

  const seekVideo = useCallback((seconds: number) => {
    const v = videoRef.current;
    if (!v) return;
    const maxDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : duration;
    const target = clamp(seconds, 0, maxDur || 0);
    v.currentTime = target;
    setTime(target);
  }, [duration]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  }, []);

  const togglePip = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !pipSupported) return;
    try {
      if (document.pictureInPictureElement === v) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore PiP errors
    }
  }, [pipSupported]);

  // Keyboard controls inside Video mode (avoid double-handling Space with global hook)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditable(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleFullscreen();
      } else if (e.key === 'ArrowRight' && !e.shiftKey) {
        e.preventDefault();
        seekVideo(time + 5);
      } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
        e.preventDefault();
        seekVideo(time - 5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seekVideo, time, toggleFullscreen]);

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime || 0;
    setTime(t);
    if (Number.isFinite(v.duration) && v.duration > 0) {
      setDuration(v.duration);
    }
    if (v.buffered.length > 0) {
      setBuffered(v.buffered.end(v.buffered.length - 1));
    }

    if (prefs.autoSkip && segments.length > 0) {
      for (const seg of segments) {
        if (!prefs.enabledCategories.includes(seg.category)) continue;
        if (skippedIdsRef.current.has(seg.uuid)) continue;
        const [start, end] = seg.segment;
        if (t >= start && t < end - 0.15) {
          skippedIdsRef.current.add(seg.uuid);
          v.currentTime = end;
          setTime(end);
          const meta = SB_CATEGORY_META[seg.category] ?? { label: seg.category };
          setSkipNotice({
            label: meta.label,
            skippedSec: Math.max(1, Math.round(end - start)),
            undoTo: start,
            uuid: seg.uuid,
          });
          break;
        }
      }
    }
  };

  const handleSwitchToAudioOnly = async () => {
    const v = videoRef.current;
    const resumeTime = v?.currentTime ?? time;
    v?.pause();
    const targetTrack = activeTrackMeta ?? {
      id: activeVideoId,
      title: `Track ${activeVideoId}`,
      artist: 'YouTube Stream',
      artistId: 'video',
      artwork: `https://i.ytimg.com/vi/${encodeURIComponent(activeVideoId)}/hqdefault.jpg`,
      duration,
      kind: 'video' as const,
    };
    await playTrack(targetTrack);
    if (resumeTime > 1) {
      seekAudio(resumeTime);
    }
    navigate(-1);
  };

  const toggleCategory = (cat: string) => {
    const next = prefs.enabledCategories.includes(cat)
      ? prefs.enabledCategories.filter((c) => c !== cat)
      : [...prefs.enabledCategories, cat];
    updatePrefs({ enabledCategories: next });
  };

  const handleLoadCustom = (e: FormEvent) => {
    e.preventDefault();
    const id = customVideoInput.trim();
    if (!id) return;
    setCustomVideoInput('');
    initialSeekRef.current = 0;
    navigate(`/video/${encodeURIComponent(id)}`);
  };

  const pct = duration > 0 ? clamp((time / duration) * 100, 0, 100) : 0;
  const bufPct = duration > 0 ? clamp((buffered / duration) * 100, 0, 100) : 0;

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Back"
            className="h-9 w-9 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-[var(--text)] truncate">
              {activeTrackMeta?.title ?? (activeVideoId ? `Video ${activeVideoId}` : 'Video Mode')}
            </h1>
            <p className="text-xs text-[var(--text-2)] truncate">
              {activeTrackMeta?.artist ?? 'Zero-ad direct muxed stream · Own <video> element'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {streamInfo && (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-mono text-[var(--text-2)]">
              {streamInfo.client ?? 'stream'} · itag {streamInfo.itag}
            </span>
          )}
          {activeVideoId && (
            <button
              type="button"
              onClick={() => void handleSwitchToAudioOnly()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-3.5 py-1.5 cursor-pointer"
            >
              <Headphones className="h-3.5 w-3.5" />
              <span>Audio Only</span>
            </button>
          )}
        </div>
      </div>

      {/* Video Player Surface */}
      {!activeVideoId ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-4">
          <p className="text-sm text-[var(--text-2)] font-medium">No video selected</p>
          <p className="text-xs text-[var(--text-3)]">
            Enter a YouTube video ID below or open Watch Video from any track menu.
          </p>
          <form onSubmit={handleLoadCustom} className="inline-flex items-center gap-2">
            <input
              id="video-mode-id"
              name="videoId"
              type="text"
              value={customVideoInput}
              onChange={(e) => setCustomVideoInput(e.target.value)}
              placeholder="YouTube videoId..."
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] w-48"
            />
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-4 py-2 cursor-pointer"
            >
              Load Video
            </button>
          </form>
        </div>
      ) : (
        <div
          ref={containerRef}
          className="relative rounded-2xl overflow-hidden border border-[var(--border)] bg-black shadow-2xl flex flex-col"
        >
          <div
            className="relative aspect-video bg-black flex items-center justify-center cursor-pointer"
            onClick={() => void togglePlay()}
            onDoubleClick={() => void toggleFullscreen()}
          >
            {streamInfo ? (
              <video
                ref={videoRef}
                src={streamInfo.streamUrl}
                playsInline
                preload="auto"
                className="w-full h-full object-contain bg-black"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
                  if (initialSeekRef.current > 0) {
                    v.currentTime = clamp(initialSeekRef.current, 0, v.duration || initialSeekRef.current);
                    initialSeekRef.current = 0;
                  }
                  v.volume = prefs.volume;
                  v.muted = prefs.muted;
                  v.playbackRate = prefs.playbackRate;
                  v.preservesPitch = true;
                  void v.play().catch(() => {});
                }}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={handleTimeUpdate}
                onError={() => setErrorMsg('Video stream failed to decode or expired')}
              />
            ) : loading ? (
              <div className="flex flex-col items-center gap-2 text-[var(--text-2)]">
                <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
                <span className="text-xs">Resolving ad-free video stream…</span>
              </div>
            ) : errorMsg ? (
              <div className="text-center p-6 space-y-2">
                <p className="text-sm font-medium text-rose-300">{errorMsg}</p>
                <p className="text-xs text-[var(--text-3)]">Try Audio Only or another video ID.</p>
              </div>
            ) : null}

            {skipNotice && (
              <div
                onClick={(e) => e.stopPropagation()}
                role="status"
                className="absolute bottom-3 left-3 right-3 sm:right-auto z-20 flex items-center justify-between sm:justify-start gap-2.5 max-w-[calc(100%-1.5rem)] rounded-xl border border-[var(--accent)]/40 bg-black/85 backdrop-blur px-3 py-2 text-xs text-white shadow-xl"
              >
                <FastForward className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>
                  Skipped <strong>{skipNotice.label}</strong> ({skipNotice.skippedSec}s)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    seekVideo(skipNotice.undoTo);
                    setSkipNotice(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-2 py-0.5 text-[11px] text-[var(--text)] cursor-pointer"
                >
                  <Undo2 className="h-3 w-3" />
                  <span>Undo</span>
                </button>
              </div>
            )}
          </div>

          {/* Custom Controls Bar */}
          <div className="bg-[var(--bg-elev)] border-t border-[var(--border)] px-4 py-3 space-y-2.5">
            {/* Seek Bar with SponsorBlock Markers */}
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-2)] w-10 text-right">
                {formatDuration(time)}
              </span>
              <div
                role="slider"
                tabIndex={0}
                aria-label="Video seek bar"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration || 0)}
                aria-valuenow={Math.round(time)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
                  seekVideo(ratio * (duration || 0));
                }}
                className="relative flex-1 h-2 rounded-full bg-[var(--surface-hover)] cursor-pointer group"
              >
                <div
                  style={{ width: `${bufPct}%` }}
                  className="absolute inset-y-0 left-0 rounded-full bg-[var(--surface-hover)]"
                />
                {duration > 0 &&
                  segments
                    .filter((s) => prefs.enabledCategories.includes(s.category))
                    .map((seg) => {
                      const left = clamp((seg.segment[0] / duration) * 100, 0, 100);
                      const width = clamp(((seg.segment[1] - seg.segment[0]) / duration) * 100, 0.5, 100 - left);
                      const meta = SB_CATEGORY_META[seg.category] ?? { barClass: 'bg-emerald-400', label: seg.category };
                      return (
                        <div
                          key={seg.uuid}
                          title={`${meta.label}: ${formatDuration(seg.segment[0])}–${formatDuration(seg.segment[1])}`}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          className={`absolute inset-y-0 rounded-sm opacity-90 z-10 ${meta.barClass}`}
                        />
                      );
                    })}
                <div
                  style={{ width: `${pct}%` }}
                  className="absolute inset-y-0 left-0 rounded-full bg-[var(--accent)] z-20 pointer-events-none"
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-2)] w-10">
                {formatDuration(duration)}
              </span>
            </div>

            {/* Buttons Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  aria-label={playing ? 'Pause video' : 'Play video'}
                  className="h-9 w-9 rounded-full bg-white hover:scale-105 text-black flex items-center justify-center transition-transform cursor-pointer"
                >
                  {playing ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => updatePrefs({ muted: !prefs.muted })}
                  aria-label={prefs.muted ? 'Unmute video' : 'Mute video'}
                  className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
                >
                  {prefs.muted || prefs.volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>

                <input
                  id="video-volume-slider"
                  name="videoVolume"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={prefs.muted ? 0 : prefs.volume}
                  aria-label="Video volume"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    updatePrefs({ volume: v, muted: v === 0 });
                  }}
                  className="w-20 accent-[var(--accent)] cursor-pointer"
                />

                <div className="hidden sm:flex items-center gap-1 ml-2">
                  {SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => updatePrefs({ playbackRate: rate })}
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-mono cursor-pointer ${
                        Math.abs(prefs.playbackRate - rate) < 0.01
                          ? 'bg-[var(--accent)] text-[var(--on-accent)] font-semibold'
                          : 'bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {pipSupported && (
                  <button
                    type="button"
                    onClick={() => void togglePip()}
                    aria-label="Toggle Picture-in-Picture"
                    title="Picture-in-Picture"
                    className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                      isPip ? 'text-[var(--accent)] bg-[var(--accent)]/10' : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
                    }`}
                  >
                    <PictureInPicture2 className="h-4 w-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                  title="Fullscreen (F)"
                  className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize className="h-4 w-4" />
                  ) : (
                    <Maximize className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SponsorBlock Controls Card */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text)]">
              SponsorBlock Auto-Skip
            </h2>
            <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10px] font-mono text-[var(--text-2)]">
              {segments.length} segment{segments.length === 1 ? '' : 's'}
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={prefs.autoSkip}
            aria-label="Toggle SponsorBlock auto-skip"
            onClick={() => updatePrefs({ autoSkip: !prefs.autoSkip })}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
              prefs.autoSkip ? 'bg-[var(--accent)]' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-black transition-transform ${
                prefs.autoSkip ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {Object.entries(SB_CATEGORY_META).map(([cat, meta]) => {
            const active = prefs.enabledCategories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleCategory(cat)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-opacity cursor-pointer ${
                  active ? meta.chipClass : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-3)] opacity-60'
                }`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
