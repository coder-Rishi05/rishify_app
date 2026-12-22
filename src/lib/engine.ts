import type { EngineStatus, RepeatMode, TrackDTO } from '../types/track';
import { api, ApiError } from './api';
import { isStandaloneApp } from './nativeExtractor';
import { AudioGraph, EQ_FREQUENCIES, EQ_PRESETS, type DeckId } from './audioGraph';
import {
  clearLegacyUnavailableMarks,
  getOfflineBlob,
  getRecentTrackIds,
  markTrackUnavailable,
  recordPlayEvent,
  recordRecentPlay,
  touchOfflineAccess,
} from './db/queries';
import { db } from './db/schema';
import { clamp } from './format';
import {
  dispatchScrobble,
  getScrobbleLog,
  getScrobbleThresholdSec,
  sendLastFmNowPlaying,
  type ScrobbleLogEntry,
} from './lastfm';
import {
  analyzeBlobNormalization,
  computeGainFromRmsLinear,
  getCachedNorm,
  saveCachedNorm,
} from './rmsCache';

class OfflineNotCachedError extends Error {
  constructor() {
    super('Track not downloaded for offline playback');
    this.name = 'OfflineNotCachedError';
  }
}

function isPermanentStreamError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  if (!msg) return false;
  return (
    msg.includes('invalid videoid') ||
    msg.includes('private video') ||
    msg.includes('video unavailable') ||
    msg.includes('not available') ||
    msg.includes('has been removed') ||
    msg.includes('no playable stream found') ||
    msg.includes('no stream clients available') ||
    msg.includes('sign in to confirm')
  );
}

const PREFS_KEY = 'rishify_player_prefs_v1';
const RECENT20_KEY = 'rishify_recent20_v1';
const MAX_RECOVERY_ATTEMPTS = 6;
const STALL_TIMEOUT_MS = 12_000;
const GAPLESS_PRELOAD_SEC = 8;
const RADIO_SEED_WINDOW_SEC = 18;
const RADIO_HISTORY_LIMIT = 20;

export type SleepTimerMode = 'off' | 'duration' | 'end-of-track';

export interface PlayerPrefs {
  volume: number;
  muted: boolean;
  eqPreset: string;
  eqGains: number[];
  fadeSeconds: number;
  gapless: boolean;
  normalization: boolean;
  playbackRate: number;
  sinkId: string;
  autoplayRadio: boolean;
}

export interface EngineSnapshot {
  queue: TrackDTO[];
  currentIndex: number;
  currentTrack: TrackDTO | null;
  status: EngineStatus;
  currentTime: number;
  duration: number;
  buffered: number;
  shuffle: boolean;
  repeat: RepeatMode;
  unavailableIds: Record<string, boolean>;
  volume: number;
  muted: boolean;
  eqPreset: string;
  eqGains: number[];
  fadeSeconds: number;
  gapless: boolean;
  normalization: boolean;
  normGainDb: number;
  normMeasuredRmsDb: number | null;
  playbackRate: number;
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  sleepRemainingSec: number | null;
  sinkId: string;
  sinkSupported: boolean;
  isCrossfading: boolean;
  autoplayRadio: boolean;
  radioSeeding: boolean;
  recent20Ids: string[];
  sessionListenedSec: number;
  sessionThresholdSec: number;
  sessionScrobbled: boolean;
  lastScrobble: ScrobbleLogEntry | null;
  errorToast: string | null;
  activeClient: string | null;
  activeItag: number | null;
  activeBitrate: number | null;
}

type Listener = (snapshot: EngineSnapshot) => void;

function arraysMatchRounded(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs((a[i] ?? 0) - (b[i] ?? 0)) > 0.05) return false;
  }
  return true;
}

function inferPresetName(gains: number[], requested?: string): string {
  if (requested) {
    const exact = EQ_PRESETS.find((p) => p.name === requested && arraysMatchRounded(p.gains, gains));
    if (exact) return exact.name;
  }
  const matched = EQ_PRESETS.find((p) => arraysMatchRounded(p.gains, gains));
  return matched ? matched.name : 'Custom';
}

function loadPrefs(): PlayerPrefs {
  const fallback: PlayerPrefs = {
    volume: 0.85,
    muted: false,
    eqPreset: 'Flat',
    eqGains: new Array(EQ_FREQUENCIES.length).fill(0),
    fadeSeconds: 0,
    gapless: true,
    normalization: true,
    playbackRate: 1,
    sinkId: 'default',
    autoplayRadio: true,
  };

  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>;
    const eqGains =
      Array.isArray(parsed.eqGains) && parsed.eqGains.length === EQ_FREQUENCIES.length
        ? parsed.eqGains.map((v) => clamp(Number(v) || 0, -12, 12))
        : fallback.eqGains;
    return {
      volume: typeof parsed.volume === 'number' ? clamp(parsed.volume, 0, 1) : fallback.volume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : fallback.muted,
      eqPreset: inferPresetName(eqGains, typeof parsed.eqPreset === 'string' ? parsed.eqPreset : undefined),
      eqGains,
      fadeSeconds:
        typeof parsed.fadeSeconds === 'number' ? clamp(parsed.fadeSeconds, 0, 12) : fallback.fadeSeconds,
      gapless: typeof parsed.gapless === 'boolean' ? parsed.gapless : fallback.gapless,
      normalization:
        typeof parsed.normalization === 'boolean' ? parsed.normalization : fallback.normalization,
      playbackRate:
        typeof parsed.playbackRate === 'number'
          ? clamp(parsed.playbackRate, 0.5, 2)
          : fallback.playbackRate,
      sinkId: typeof parsed.sinkId === 'string' && parsed.sinkId.length > 0 ? parsed.sinkId : 'default',
      autoplayRadio:
        typeof parsed.autoplayRadio === 'boolean' ? parsed.autoplayRadio : fallback.autoplayRadio,
    };
  } catch {
    return fallback;
  }
}

function loadRecent20(): string[] {
  try {
    const raw = localStorage.getItem(RECENT20_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, RADIO_HISTORY_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function saveRecent20(ids: string[]): void {
  try {
    localStorage.setItem(RECENT20_KEY, JSON.stringify(ids.slice(0, RADIO_HISTORY_LIMIT)));
  } catch {
    // ignore storage quota failures
  }
}

function savePrefs(prefs: PlayerPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota failures
  }
}

function applyPitchPreserve(el: HTMLAudioElement, rate: number): void {
  el.playbackRate = rate;
  el.preservesPitch = true;
  const legacy = el as HTMLAudioElement & {
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  legacy.mozPreservesPitch = true;
  legacy.webkitPreservesPitch = true;
}

function createAudioElement(): HTMLAudioElement {
  const el = document.createElement('audio');
  // Direct googlevideo.com URLs in standalone APK/Desktop do NOT send CORS headers.
  // Setting crossOrigin='anonymous' causes WebView to block every stream and auto-skip.
  if (!isStandaloneApp()) {
    el.crossOrigin = 'anonymous';
  }
  el.preload = 'auto';
  applyPitchPreserve(el, 1);
  return el;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Module-scoped singleton audio engine.
 * Components subscribe via Zustand store; never constructed inside React components.
 */
class AudioEngine {
  private readonly graph = new AudioGraph();
  private readonly decks: Record<DeckId, HTMLAudioElement> = {
    A: createAudioElement(),
    B: createAudioElement(),
  };
  private readonly sinkSupported = AudioGraph.isSinkSelectionSupported();

  private activeDeck: DeckId = 'A';
  private listeners = new Set<Listener>();
  private rafId: number | null = null;
  private stallTimer: number | null = null;
  private toastTimer: number | null = null;
  private crossfadeCleanupTimer: number | null = null;
  private sleepIntervalId: number | null = null;

  private queue: TrackDTO[] = [];
  private currentIndex = -1;
  private status: EngineStatus = 'idle';
  private currentTime = 0;
  private duration = 0;
  private buffered = 0;
  private shuffle = false;
  private shuffleOrder: number[] = [];
  private shufflePos = 0;
  private repeat: RepeatMode = 'off';
  private unavailableIds: Record<string, boolean> = {};
  private prefs: PlayerPrefs = loadPrefs();

  private normGainDb = 0;
  private normMeasuredRmsDb: number | null = null;
  private rmsAccumSq = 0;
  private rmsAccumSamples = 0;
  private lastRmsSampleAt = 0;

  private sleepTimerMode: SleepTimerMode = 'off';
  private sleepTimerEndsAt: number | null = null;
  private sleepRemainingSec: number | null = null;

  private errorToast: string | null = null;
  private activeClient: string | null = null;
  private activeItag: number | null = null;
  private activeBitrate: number | null = null;

  private loadGeneration = 0;
  private recordedLoadGen = -1;
  private recoveryAttempts = 0;
  private lastRecoveryAt = -1;
  private recovering = false;
  private failedChainCount = 0;
  private deckObjectUrls: Partial<Record<DeckId, string>> = {};

  private preloadedNext: {
    index: number;
    trackId: string;
    streamUrl: string;
    client?: string;
    itag?: number;
    bitrate?: number;
    duration?: number;
  } | null = null;
  private preloadingIndex: number | null = null;
  private crossfadingForIndex: number | null = null;
  private isCrossfading = false;

  private recent20Ids: string[] = typeof window !== 'undefined' ? loadRecent20() : [];
  private radioSeeding = false;
  private radioSeededForKey: string | null = null;
  private radioInFlight: Promise<TrackDTO[]> | null = null;

  private sessionTrack: TrackDTO | null = null;
  private sessionGen = -1;
  private sessionStartedAt = 0;
  private sessionListenedSec = 0;
  private sessionMediaProgressedSec = 0;
  private sessionLastWallMs = 0;
  private sessionThresholdSec = 240;
  private sessionScrobbled = false;
  private sessionPlayEventId: number | undefined = undefined;
  private lastScrobble: ScrobbleLogEntry | null =
    typeof window !== 'undefined' ? (getScrobbleLog()[0] ?? null) : null;

  constructor() {
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    if (isStandaloneApp()) {
      const targetVol = this.prefs.muted ? 0 : this.prefs.volume;
      this.decks.A.volume = targetVol;
      this.decks.B.volume = targetVol;
    }
    this.graph.setEQGains(this.prefs.eqGains);
    this.applyPlaybackRate();

    this.bindDeckEvents('A', this.decks.A);
    this.bindDeckEvents('B', this.decks.B);

    if (typeof window !== 'undefined') {
      if (this.prefs.sinkId && this.prefs.sinkId !== 'default' && this.sinkSupported) {
        void this.graph.setSinkId(this.prefs.sinkId, [this.decks.A, this.decks.B]).then((ok) => {
          if (!ok) {
            this.prefs = { ...this.prefs, sinkId: 'default' };
            savePrefs(this.prefs);
            this.emit();
          }
        });
      }

      // Auto-skipped flags are session-only; purge any legacy persisted flags.
      void clearLegacyUnavailableMarks();

      void getRecentTrackIds(RADIO_HISTORY_LIMIT).then((dbIds) => {
        if (dbIds.length > 0) {
          const merged: string[] = [];
          for (const id of [...this.recent20Ids, ...dbIds]) {
            if (!merged.includes(id)) merged.push(id);
            if (merged.length >= RADIO_HISTORY_LIMIT) break;
          }
          this.recent20Ids = merged;
          saveRecent20(merged);
          this.emit();
        }
      });

      window.addEventListener('pagehide', () => {
        this.finalizeListeningSession();
      });

      window.addEventListener('online', () => {
        if (this.recovering || this.status === 'errored') {
          const track = this.getCurrentTrack();
          if (track && !this.unavailableIds[track.id]) {
            void this.recoverActiveTrack();
          }
        }
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          const el = this.getActiveElement();
          const track = this.getCurrentTrack();
          if (
            track &&
            !this.recovering &&
            (this.status === 'playing' || this.status === 'loading') &&
            (el.error || (el.paused && !el.ended))
          ) {
            void this.recoverActiveTrack();
          }
        }
      });

      // Background watchdog keeps playback position synced & auto-recovers if rAF is frozen
      window.setInterval(() => {
        if (document.visibilityState !== 'hidden') return;
        if (this.status !== 'playing' && this.status !== 'loading') return;
        const el = this.getActiveElement();
        const track = this.getCurrentTrack();
        if (!track) return;
        if (el.error && !this.recovering) {
          void this.recoverActiveTrack();
          return;
        }
        if (Number.isFinite(el.currentTime) && el.currentTime !== this.currentTime) {
          this.currentTime = el.currentTime;
          this.checkPreloadAndCrossfade();
          this.emit();
        }
      }, 3000);
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): EngineSnapshot {
    return {
      queue: this.queue,
      currentIndex: this.currentIndex,
      currentTrack: this.getCurrentTrack(),
      status: this.status,
      currentTime: this.currentTime,
      duration: this.duration,
      buffered: this.buffered,
      shuffle: this.shuffle,
      repeat: this.repeat,
      unavailableIds: this.unavailableIds,
      volume: this.prefs.volume,
      muted: this.prefs.muted,
      eqPreset: this.prefs.eqPreset,
      eqGains: this.prefs.eqGains,
      fadeSeconds: this.prefs.fadeSeconds,
      gapless: this.prefs.gapless,
      normalization: this.prefs.normalization,
      normGainDb: this.normGainDb,
      normMeasuredRmsDb: this.normMeasuredRmsDb,
      playbackRate: this.prefs.playbackRate,
      sleepTimerMode: this.sleepTimerMode,
      sleepTimerEndsAt: this.sleepTimerEndsAt,
      sleepRemainingSec: this.sleepRemainingSec,
      sinkId: this.prefs.sinkId,
      sinkSupported: this.sinkSupported,
      isCrossfading: this.isCrossfading,
      autoplayRadio: this.prefs.autoplayRadio,
      radioSeeding: this.radioSeeding,
      recent20Ids: this.recent20Ids,
      sessionListenedSec: Math.round(this.sessionListenedSec),
      sessionThresholdSec: Math.round(this.sessionThresholdSec),
      sessionScrobbled: this.sessionScrobbled,
      lastScrobble: this.lastScrobble,
      errorToast: this.errorToast,
      activeClient: this.activeClient,
      activeItag: this.activeItag,
      activeBitrate: this.activeBitrate,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private getCurrentTrack(): TrackDTO | null {
    if (this.currentIndex < 0 || this.currentIndex >= this.queue.length) return null;
    return this.queue[this.currentIndex] ?? null;
  }

  private getActiveElement(): HTMLAudioElement {
    return this.decks[this.activeDeck];
  }

  private getStandbyDeckId(): DeckId {
    return this.activeDeck === 'A' ? 'B' : 'A';
  }

  private ensureGraphConnected(): void {
    this.graph.attachDecks(this.decks.A, this.decks.B);
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    if (isStandaloneApp()) {
      const targetVol = this.prefs.muted ? 0 : this.prefs.volume;
      this.decks.A.volume = targetVol;
      this.decks.B.volume = targetVol;
    }
    this.graph.setEQGains(this.prefs.eqGains);
    this.applyNormPreGain(0.02);
    this.decks.A.muted = this.prefs.muted;
    this.decks.B.muted = this.prefs.muted;
  }

  private applyPlaybackRate(): void {
    applyPitchPreserve(this.decks.A, this.prefs.playbackRate);
    applyPitchPreserve(this.decks.B, this.prefs.playbackRate);
  }

  private setToast(message: string | null): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.errorToast = message;
    if (message) {
      this.toastTimer = window.setTimeout(() => {
        this.errorToast = null;
        this.emit();
      }, 4500);
    }
    this.emit();
  }

  public clearError(): void {
    this.setToast(null);
  }

  private clearCrossfadeCleanup(silenceStandby = false): void {
    if (this.crossfadeCleanupTimer !== null) {
      window.clearTimeout(this.crossfadeCleanupTimer);
      this.crossfadeCleanupTimer = null;
    }
    this.isCrossfading = false;
    if (silenceStandby) {
      const standbyId = this.getStandbyDeckId();
      const standbyEl = this.decks[standbyId];
      if (!standbyEl.paused) {
        standbyEl.pause();
        standbyEl.removeAttribute('src');
        standbyEl.load();
        this.revokeDeckObjectUrl(standbyId);
      }
      this.graph.setDeckGain(standbyId, 0, 0);
      this.graph.setDeckGain(this.activeDeck, 1, 0);
    }
  }

  private applyNormPreGain(timeConstant = 0.04): void {
    this.graph.setPreGainDb(this.prefs.normalization ? this.normGainDb : 0, timeConstant);
  }

  private resetNormalizationForTrack(trackId: string, gen: number): void {
    this.rmsAccumSq = 0;
    this.rmsAccumSamples = 0;
    this.lastRmsSampleAt = 0;

    const cached = getCachedNorm(trackId);
    if (cached) {
      this.normGainDb = cached.gainDb;
      this.normMeasuredRmsDb = cached.rmsDb;
      this.applyNormPreGain(0.02);
      return;
    }

    this.normGainDb = 0;
    this.normMeasuredRmsDb = null;
    this.applyNormPreGain(0.02);

    // If track has an offline blob, compute exact RMS asynchronously
    void getOfflineBlob(trackId).then(async (offline) => {
      if (!offline || gen !== this.loadGeneration) return;
      const analyzed = await analyzeBlobNormalization(trackId, offline.blob);
      if (!analyzed || gen !== this.loadGeneration) return;
      this.normGainDb = analyzed.gainDb;
      this.normMeasuredRmsDb = analyzed.rmsDb;
      this.applyNormPreGain(0.25);
      this.emit();
    });
  }

  private sampleLiveRms(trackId: string): void {
    if (this.status !== 'playing' || this.isCrossfading) return;
    if (this.rmsAccumSamples >= 16 && this.normMeasuredRmsDb !== null) return;

    const now = performance.now();
    if (now - this.lastRmsSampleAt < 250) return;
    this.lastRmsSampleAt = now;

    const rms = this.graph.getRawTimeDomainRms();
    if (rms === null || rms <= 0.0025) return;

    this.rmsAccumSq += rms * rms;
    this.rmsAccumSamples += 1;

    if (this.rmsAccumSamples >= 6) {
      const meanRms = Math.sqrt(this.rmsAccumSq / this.rmsAccumSamples);
      const computed = computeGainFromRmsLinear(meanRms);
      this.normGainDb = Number(computed.gainDb.toFixed(2));
      this.normMeasuredRmsDb = Number(computed.rmsDb.toFixed(2));
      this.applyNormPreGain(0.4);

      if (this.rmsAccumSamples >= 12) {
        saveCachedNorm(trackId, computed);
      }
    }
  }

  private startRafLoop(): void {
    if (this.rafId !== null) return;
    if (this.status === 'playing' && this.sessionLastWallMs === 0) {
      this.sessionLastWallMs = performance.now();
    }
    const tick = () => {
      const el = this.getActiveElement();
      this.currentTime = el.currentTime || 0;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.duration = el.duration;
      }
      if (el.buffered.length > 0) {
        this.buffered = el.buffered.end(el.buffered.length - 1);
      } else {
        this.buffered = 0;
      }

      if (this.recoveryAttempts > 0 && this.lastRecoveryAt >= 0 && this.currentTime >= this.lastRecoveryAt + 10) {
        this.recoveryAttempts = 0;
        this.lastRecoveryAt = -1;
      }

      const activeTrack = this.getCurrentTrack();
      if (activeTrack) {
        this.sampleLiveRms(activeTrack.id);
      }

      if (this.status === 'playing') {
        this.updateListeningSession();
      }

      this.checkPreloadAndCrossfade();
      this.emit();

      if (this.status === 'playing' || this.status === 'loading') {
        this.rafId = window.requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopRafLoop(): void {
    this.sessionLastWallMs = 0;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private pushRecent20(trackId: string): void {
    if (!trackId) return;
    const next = [trackId, ...this.recent20Ids.filter((id) => id !== trackId)].slice(
      0,
      RADIO_HISTORY_LIMIT,
    );
    this.recent20Ids = next;
    saveRecent20(next);
  }

  private getRadioExcludeIds(includeIds: string[] = []): string[] {
    const exclude = new Set<string>(this.recent20Ids);
    for (const id of includeIds) exclude.add(id);
    for (const t of this.queue) exclude.add(t.id);
    return [...exclude];
  }

  private beginListeningSession(track: TrackDTO, gen: number): void {
    if (this.sessionGen === gen && this.sessionTrack?.id === track.id) {
      this.sessionLastWallMs = performance.now();
      return;
    }
    this.finalizeListeningSession();
    const effDur = this.duration > 0 ? this.duration : track.duration || 0;
    this.sessionTrack = track;
    this.sessionGen = gen;
    this.sessionStartedAt = Date.now();
    this.sessionListenedSec = 0;
    this.sessionMediaProgressedSec = 0;
    this.sessionLastWallMs = performance.now();
    this.sessionThresholdSec = getScrobbleThresholdSec(effDur);
    this.sessionScrobbled = false;
    this.sessionPlayEventId = undefined;
    void sendLastFmNowPlaying(track);
  }

  private finalizeListeningSession(): void {
    const prevTrack = this.sessionTrack;
    if (!prevTrack) return;

    const listened = Math.round(this.sessionListenedSec);
    if (this.sessionScrobbled && this.sessionPlayEventId !== undefined) {
      void db.playHistory.update(this.sessionPlayEventId, { listenedSec: listened });
    } else if (!this.sessionScrobbled && listened >= 5) {
      void recordPlayEvent(prevTrack, listened, false, this.sessionStartedAt || Date.now());
    }

    this.sessionTrack = null;
    this.sessionGen = -1;
    this.sessionLastWallMs = 0;
    this.sessionPlayEventId = undefined;
  }

  private updateListeningSession(): void {
    if (!this.sessionTrack) return;
    const now = performance.now();
    if (this.sessionLastWallMs <= 0) {
      this.sessionLastWallMs = now;
      return;
    }
    const dtWall = Math.min(1, Math.max(0, (now - this.sessionLastWallMs) / 1000));
    this.sessionLastWallMs = now;
    if (dtWall <= 0) return;

    this.sessionListenedSec += dtWall;
    this.sessionMediaProgressedSec += dtWall * (this.prefs.playbackRate || 1);

    const effDur = this.duration > 0 ? this.duration : this.sessionTrack.duration || 0;
    this.sessionThresholdSec = getScrobbleThresholdSec(effDur);

    const trackedProgress = Math.max(this.sessionListenedSec, this.sessionMediaProgressedSec);
    if (!this.sessionScrobbled && trackedProgress >= this.sessionThresholdSec) {
      this.sessionScrobbled = true;
      const track = this.sessionTrack;
      const gen = this.sessionGen;
      const playedAt = this.sessionStartedAt || Date.now();
      const listenedSnap = Math.max(1, Math.round(this.sessionListenedSec));

      void recordPlayEvent(track, listenedSnap, true, playedAt).then((id) => {
        if (this.sessionGen === gen) {
          this.sessionPlayEventId = id;
        }
      });

      void dispatchScrobble(track, {
        listenedSec: listenedSnap,
        durationSec: effDur,
        thresholdSec: this.sessionThresholdSec,
        playedAtMs: playedAt,
      }).then((entry) => {
        this.lastScrobble = entry;
        this.emit();
      });
    }
  }

  private markPlaybackStarted(track: TrackDTO, gen: number): void {
    if (this.recordedLoadGen === gen) return;
    this.recordedLoadGen = gen;
    this.pushRecent20(track.id);
    void recordRecentPlay(track);
    this.beginListeningSession(track, gen);
  }

  private clearStallTimer(): void {
    if (this.stallTimer !== null) {
      window.clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private armStallTimer(deck: DeckId): void {
    if (deck !== this.activeDeck) return;
    this.clearStallTimer();
    const gen = this.loadGeneration;
    this.stallTimer = window.setTimeout(() => {
      if (gen !== this.loadGeneration || deck !== this.activeDeck) return;
      const el = this.getActiveElement();
      if (!el.paused && el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        void this.recoverActiveTrack();
      }
    }, STALL_TIMEOUT_MS);
  }

  private bindDeckEvents(deck: DeckId, el: HTMLAudioElement): void {
    el.addEventListener('loadedmetadata', () => {
      applyPitchPreserve(el, this.prefs.playbackRate);
      if (deck !== this.activeDeck) return;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.duration = el.duration;
      }
      this.emit();
    });

    el.addEventListener('canplay', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      if (!el.paused && this.status === 'loading') {
        this.status = 'playing';
        this.clearRecoveryNotice();
        if (this.lastRecoveryAt < 0) {
          this.recoveryAttempts = 0;
        }
        this.failedChainCount = 0;
        this.startRafLoop();
        this.emit();
      }
    });

    el.addEventListener('playing', () => {
      applyPitchPreserve(el, this.prefs.playbackRate);
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      this.status = 'playing';
      this.clearRecoveryNotice();
      // Once playback genuinely resumes, clear recovery state so a later blip gets fresh retries
      this.lastRecoveryAt = -1;
      this.recoveryAttempts = 0;
      this.failedChainCount = 0;
      const activeTrack = this.getCurrentTrack();
      if (activeTrack) {
        this.markPlaybackStarted(activeTrack, this.loadGeneration);
      }
      this.startRafLoop();
      this.emit();
    });

    el.addEventListener('pause', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      if (!el.ended && this.status === 'playing') {
        this.status = 'paused';
        this.stopRafLoop();
        this.emit();
      }
    });

    el.addEventListener('progress', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
    });

    el.addEventListener('waiting', () => {
      if (deck !== this.activeDeck) return;
      if (!el.paused) {
        this.armStallTimer(deck);
      }
    });

    el.addEventListener('stalled', () => {
      if (deck !== this.activeDeck) return;
      if (!el.paused && el.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        this.armStallTimer(deck);
      }
    });

    el.addEventListener('ended', () => {
      if (deck !== this.activeDeck) return;
      this.clearStallTimer();
      this.stopRafLoop();
      void this.handleTrackEnded();
    });

    el.addEventListener('error', () => {
      if (deck !== this.activeDeck) return;
      if (!el.getAttribute('src')) return;
      this.clearStallTimer();
      void this.recoverActiveTrack();
    });
  }

  private clearSessionUnavailable(ids: string[]): void {
    if (ids.length === 0) return;
    let changed = false;
    const next = { ...this.unavailableIds };
    for (const id of ids) {
      if (next[id]) {
        delete next[id];
        changed = true;
      }
    }
    if (changed) this.unavailableIds = next;
  }

  public async playTrack(track: TrackDTO): Promise<void> {
    this.clearSessionUnavailable([track.id]);
    this.queue = [{ ...track, unavailable: false }];
    this.currentIndex = 0;
    this.failedChainCount = 0;
    this.preloadedNext = null;
    await this.loadAndPlayIndex(0);
  }

  public async playQueue(tracks: TrackDTO[], startIndex = 0): Promise<void> {
    if (tracks.length === 0) return;
    this.clearSessionUnavailable(tracks.map((t) => t.id));
    this.queue = tracks.map((t) => (t.unavailable ? { ...t, unavailable: false } : t));
    this.currentIndex = 0;
    this.failedChainCount = 0;
    this.preloadedNext = null;
    const safeIdx = clamp(startIndex, 0, tracks.length - 1);
    if (this.shuffle) this.rebuildShuffleOrder(safeIdx);
    await this.loadAndPlayIndex(safeIdx);
  }

  public async playShuffled(tracks: TrackDTO[]): Promise<void> {
    if (tracks.length === 0) return;
    this.shuffle = true;
    const startIdx = Math.floor(Math.random() * tracks.length);
    await this.playQueue(tracks, startIdx);
  }

  public enqueue(track: TrackDTO): void {
    this.queue = [...this.queue, track];
    if (this.currentIndex === -1) {
      this.currentIndex = 0;
      void this.loadAndPlayIndex(0);
    } else {
      this.preloadedNext = null;
      this.emit();
    }
  }

  public playNextInQueue(track: TrackDTO): void {
    if (this.queue.length === 0) {
      void this.playTrack(track);
      return;
    }
    const insertAt = this.currentIndex + 1;
    const nextQueue = [...this.queue];
    nextQueue.splice(insertAt, 0, track);
    this.queue = nextQueue;
    this.preloadedNext = null;
    this.emit();
  }

  public moveQueueItem(fromIndex: number, toIndex: number): void {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.queue.length ||
      toIndex >= this.queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }

    const nextQueue = [...this.queue];
    const [moved] = nextQueue.splice(fromIndex, 1);
    nextQueue.splice(toIndex, 0, moved);

    if (this.currentIndex === fromIndex) {
      this.currentIndex = toIndex;
    } else if (fromIndex < this.currentIndex && toIndex >= this.currentIndex) {
      this.currentIndex -= 1;
    } else if (fromIndex > this.currentIndex && toIndex <= this.currentIndex) {
      this.currentIndex += 1;
    }

    this.queue = nextQueue;
    this.preloadedNext = null;
    this.emit();
  }

  public removeFromQueue(index: number): void {
    if (index < 0 || index >= this.queue.length) return;
    const nextQueue = [...this.queue];
    nextQueue.splice(index, 1);
    this.preloadedNext = null;

    if (nextQueue.length === 0) {
      this.clearQueue();
      return;
    }

    if (index < this.currentIndex) {
      this.currentIndex -= 1;
      this.queue = nextQueue;
      this.emit();
      return;
    }

    if (index === this.currentIndex) {
      this.queue = nextQueue;
      const nextIdx = Math.min(index, nextQueue.length - 1);
      void this.loadAndPlayIndex(nextIdx);
      return;
    }

    this.queue = nextQueue;
    this.emit();
  }

  private revokeDeckObjectUrl(deck: DeckId): void {
    const existing = this.deckObjectUrls[deck];
    if (existing) {
      URL.revokeObjectURL(existing);
      delete this.deckObjectUrls[deck];
    }
  }

  public clearQueue(): void {
    this.finalizeListeningSession();
    this.loadGeneration += 1;
    this.clearStallTimer();
    this.stopRafLoop();
    this.clearCrossfadeCleanup(false);
    this.clearSleepTimer();
    for (const deckId of ['A', 'B'] as const) {
      const deck = this.decks[deckId];
      deck.pause();
      deck.removeAttribute('src');
      deck.load();
      this.revokeDeckObjectUrl(deckId);
    }
    this.queue = [];
    this.currentIndex = -1;
    this.status = 'idle';
    this.currentTime = 0;
    this.duration = 0;
    this.buffered = 0;
    this.normGainDb = 0;
    this.normMeasuredRmsDb = null;
    this.sessionListenedSec = 0;
    this.sessionMediaProgressedSec = 0;
    this.sessionScrobbled = false;
    this.preloadedNext = null;
    this.radioSeededForKey = null;
    this.activeClient = null;
    this.activeItag = null;
    this.activeBitrate = null;
    this.emit();
  }

  public async jumpToQueueIndex(index: number): Promise<void> {
    if (index < 0 || index >= this.queue.length) return;
    const target = this.queue[index];
    if (target) {
      this.clearSessionUnavailable([target.id]);
      if (target.unavailable) {
        this.queue = this.queue.map((t, i) => (i === index ? { ...t, unavailable: false } : t));
      }
    }
    this.failedChainCount = 0;
    await this.loadAndPlayIndex(index);
  }

  public setTrackUnavailable(track: TrackDTO, unavailable = true): void {
    const nextMap = { ...this.unavailableIds };
    if (unavailable) {
      nextMap[track.id] = true;
    } else {
      delete nextMap[track.id];
    }
    this.unavailableIds = nextMap;
    this.queue = this.queue.map((t) => (t.id === track.id ? { ...t, unavailable } : t));
    void markTrackUnavailable(track.id, unavailable, track);
    this.emit();
  }

  public async togglePlay(): Promise<void> {
    if (this.status === 'playing' || this.status === 'loading') {
      this.pause();
    } else if (this.status === 'paused') {
      await this.resume();
    } else if (this.status === 'ended' && this.queue.length > 0) {
      await this.loadAndPlayIndex(0);
    } else if (this.status === 'errored' && this.currentIndex >= 0) {
      this.recoveryAttempts = 0;
      await this.loadAndPlayIndex(this.currentIndex);
    }
  }

  public pause(): void {
    this.clearCrossfadeCleanup(true);
    const el = this.getActiveElement();
    el.pause();
    this.clearStallTimer();
    this.stopRafLoop();
    if (this.status === 'playing' || this.status === 'loading') {
      this.status = 'paused';
      this.emit();
    }
  }

  public async resume(): Promise<void> {
    const el = this.getActiveElement();
    if (!el.getAttribute('src')) {
      if (this.currentIndex >= 0) {
        await this.loadAndPlayIndex(this.currentIndex);
      }
      return;
    }

    this.ensureGraphConnected();
    await this.graph.resume();
    applyPitchPreserve(el, this.prefs.playbackRate);
    try {
      await el.play();
      this.status = 'playing';
      this.startRafLoop();
      this.emit();
    } catch {
      await this.recoverActiveTrack();
    }
  }

  public seek(seconds: number): void {
    const el = this.getActiveElement();
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : this.duration;
    const target = clamp(seconds, 0, maxDur || 0);
    if (el.readyState >= HTMLMediaElement.HAVE_METADATA) {
      el.currentTime = target;
    }
    this.currentTime = target;
    this.emit();
  }

  public async next(): Promise<void> {
    let nextIdx = this.computeNextIndex(true);
    if (nextIdx === null && this.prefs.autoplayRadio && this.repeat === 'off') {
      const seedTrack = this.getCurrentTrack();
      if (seedTrack) {
        const added = await this.fetchAndAppendRadio(seedTrack);
        if (added.length > 0) {
          nextIdx = this.currentIndex + 1;
          this.setToast(`Radio continuing from "${seedTrack.title}"`);
        }
      }
    }
    if (nextIdx === null) {
      this.stopAtEnd();
      return;
    }
    this.failedChainCount = 0;
    await this.loadAndPlayIndex(nextIdx);
  }

  public async prev(): Promise<void> {
    const el = this.getActiveElement();
    if ((el.currentTime || this.currentTime) > 3) {
      this.seek(0);
      return;
    }
    if (this.queue.length === 0) return;

    if (this.shuffle && this.shuffleOrder.length === this.queue.length && this.shuffleOrder.length > 1) {
      if (this.shufflePos > 0) {
        const prevIdx = this.shuffleOrder[this.shufflePos - 1];
        this.failedChainCount = 0;
        await this.loadAndPlayIndex(prevIdx);
        return;
      }
      if (this.repeat === 'all') {
        const prevIdx = this.shuffleOrder[this.shuffleOrder.length - 1];
        this.failedChainCount = 0;
        await this.loadAndPlayIndex(prevIdx);
        return;
      }
      this.seek(0);
      return;
    }

    let prevIdx = this.currentIndex - 1;
    if (prevIdx < 0) {
      prevIdx = this.repeat === 'all' ? this.queue.length - 1 : 0;
    }
    this.failedChainCount = 0;
    await this.loadAndPlayIndex(prevIdx);
  }

  public setVolume(volume: number): void {
    this.prefs = { ...this.prefs, volume: clamp(volume, 0, 1), muted: volume > 0 ? false : this.prefs.muted };
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    if (isStandaloneApp()) {
      const targetVol = this.prefs.muted ? 0 : this.prefs.volume;
      this.decks.A.volume = targetVol;
      this.decks.B.volume = targetVol;
    }
    this.decks.A.muted = this.prefs.muted;
    this.decks.B.muted = this.prefs.muted;
    savePrefs(this.prefs);
    this.emit();
  }

  public toggleMute(): void {
    this.prefs = { ...this.prefs, muted: !this.prefs.muted };
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    if (isStandaloneApp()) {
      const targetVol = this.prefs.muted ? 0 : this.prefs.volume;
      this.decks.A.volume = targetVol;
      this.decks.B.volume = targetVol;
    }
    this.decks.A.muted = this.prefs.muted;
    this.decks.B.muted = this.prefs.muted;
    savePrefs(this.prefs);
    this.emit();
  }

  public setRepeat(mode: RepeatMode): void {
    this.repeat = mode;
    this.preloadedNext = null;
    this.emit();
  }

  public cycleRepeat(): void {
    const order: RepeatMode[] = ['off', 'all', 'one'];
    const idx = order.indexOf(this.repeat);
    this.repeat = order[(idx + 1) % order.length];
    this.preloadedNext = null;
    this.emit();
  }

  private rebuildShuffleOrder(anchorIndex: number): void {
    const n = this.queue.length;
    if (n === 0) {
      this.shuffleOrder = [];
      this.shufflePos = 0;
      return;
    }
    const safeAnchor = anchorIndex >= 0 && anchorIndex < n ? anchorIndex : 0;
    const rest: number[] = [];
    for (let i = 0; i < n; i++) {
      if (i !== safeAnchor) rest.push(i);
    }
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    this.shuffleOrder = [safeAnchor, ...rest];
    this.shufflePos = 0;
  }

  public toggleShuffle(): void {
    this.shuffle = !this.shuffle;
    if (this.shuffle) {
      this.rebuildShuffleOrder(this.currentIndex);
    } else {
      this.shuffleOrder = [];
      this.shufflePos = 0;
    }
    this.preloadedNext = null;
    this.emit();
  }

  public setEQPreset(name: string, gains: number[]): void {
    const next = EQ_FREQUENCIES.map((_, i) => clamp(gains[i] ?? 0, -12, 12));
    const resolvedName = inferPresetName(next, name);
    this.prefs = { ...this.prefs, eqPreset: resolvedName, eqGains: next };
    this.graph.setEQGains(next);
    savePrefs(this.prefs);
    this.emit();
  }

  public setEQGains(gains: number[], presetName?: string): void {
    const next = EQ_FREQUENCIES.map((_, i) => clamp(gains[i] ?? 0, -12, 12));
    const resolvedName = inferPresetName(next, presetName);
    this.prefs = { ...this.prefs, eqPreset: resolvedName, eqGains: next };
    this.graph.setEQGains(next);
    savePrefs(this.prefs);
    this.emit();
  }

  public resetEQ(): void {
    this.setEQPreset('Flat', new Array(EQ_FREQUENCIES.length).fill(0));
  }

  public setFadeSeconds(seconds: number): void {
    const nextFade = Math.round(clamp(seconds, 0, 12) * 2) / 2;
    this.prefs = { ...this.prefs, fadeSeconds: nextFade };
    savePrefs(this.prefs);
    this.emit();
  }

  public setGapless(enabled: boolean): void {
    this.prefs = { ...this.prefs, gapless: enabled };
    if (!enabled && this.prefs.fadeSeconds === 0) {
      this.preloadedNext = null;
    }
    savePrefs(this.prefs);
    this.emit();
  }

  public setNormalization(enabled: boolean): void {
    this.prefs = { ...this.prefs, normalization: enabled };
    this.applyNormPreGain(0.15);
    savePrefs(this.prefs);
    this.emit();
  }

  public setPlaybackRate(rate: number): void {
    this.prefs = { ...this.prefs, playbackRate: clamp(Number(rate.toFixed(2)), 0.5, 2) };
    this.applyPlaybackRate();
    savePrefs(this.prefs);
    this.emit();
  }

  public startSleepTimer(minutes: number): void {
    const clampedMin = clamp(minutes, 1, 240);
    if (this.sleepIntervalId !== null) {
      window.clearInterval(this.sleepIntervalId);
      this.sleepIntervalId = null;
    }
    const endsAt = Date.now() + clampedMin * 60_000;
    this.sleepTimerMode = 'duration';
    this.sleepTimerEndsAt = endsAt;
    this.sleepRemainingSec = Math.ceil((endsAt - Date.now()) / 1000);

    this.sleepIntervalId = window.setInterval(() => {
      if (this.sleepTimerMode !== 'duration' || this.sleepTimerEndsAt === null) {
        this.clearSleepTimer();
        return;
      }
      const remMs = this.sleepTimerEndsAt - Date.now();
      if (remMs <= 0) {
        this.clearSleepTimer();
        this.pause();
        this.setToast('Sleep timer paused playback');
        return;
      }
      // Subtle 3-second gentle fade-out at timer completion without mutating user volume preference
      if (remMs <= 3000 && this.status === 'playing' && !this.prefs.muted) {
        this.graph.setMasterVolume(this.prefs.volume * (remMs / 3000), false);
      }
      this.sleepRemainingSec = Math.ceil(remMs / 1000);
      this.emit();
    }, 1000);

    this.emit();
  }

  public setSleepEndOfTrack(): void {
    if (this.sleepIntervalId !== null) {
      window.clearInterval(this.sleepIntervalId);
      this.sleepIntervalId = null;
    }
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    if (isStandaloneApp()) {
      const targetVol = this.prefs.muted ? 0 : this.prefs.volume;
      this.decks.A.volume = targetVol;
      this.decks.B.volume = targetVol;
    }
    this.sleepTimerMode = 'end-of-track';
    this.sleepTimerEndsAt = null;
    this.sleepRemainingSec = null;
    this.preloadedNext = null;
    this.emit();
  }

  public clearSleepTimer(): void {
    if (this.sleepIntervalId !== null) {
      window.clearInterval(this.sleepIntervalId);
      this.sleepIntervalId = null;
    }
    this.sleepTimerMode = 'off';
    this.sleepTimerEndsAt = null;
    this.sleepRemainingSec = null;
    this.graph.setMasterVolume(this.prefs.volume, this.prefs.muted);
    if (isStandaloneApp()) {
      const targetVol = this.prefs.muted ? 0 : this.prefs.volume;
      this.decks.A.volume = targetVol;
      this.decks.B.volume = targetVol;
    }
    this.emit();
  }

  public async setOutputDevice(deviceId: string): Promise<boolean> {
    if (!this.sinkSupported) {
      this.setToast('Audio output device switching is not supported in this browser');
      return false;
    }
    this.ensureGraphConnected();
    const ok = await this.graph.setSinkId(deviceId, [this.decks.A, this.decks.B]);
    if (!ok) {
      this.prefs = { ...this.prefs, sinkId: 'default' };
      savePrefs(this.prefs);
      this.setToast('Selected output device unavailable — reverted to Default');
      this.emit();
      return false;
    }
    this.prefs = { ...this.prefs, sinkId: deviceId || 'default' };
    savePrefs(this.prefs);
    this.emit();
    return true;
  }

  public setAutoplayRadio(enabled: boolean): void {
    this.prefs = { ...this.prefs, autoplayRadio: enabled };
    savePrefs(this.prefs);
    this.emit();
  }

  public async playRadio(seedTrack: TrackDTO): Promise<void> {
    const active = this.getCurrentTrack();
    const isAlreadyActive = active?.id === seedTrack.id && this.queue.length > 0;

    if (!isAlreadyActive) {
      this.queue = [seedTrack];
      this.currentIndex = 0;
      this.failedChainCount = 0;
      this.preloadedNext = null;
      this.radioSeededForKey = `${this.queue.length}:${seedTrack.id}`;
      // Start seed track immediately while fetching radio continuation in parallel
      const playPromise = this.loadAndPlayIndex(0);
      void this.fetchAndAppendRadio(seedTrack, true).then((added) => {
        if (added.length > 0) {
          this.setToast(`Radio started from "${seedTrack.title}" (${added.length} tracks)`);
        }
      });
      await playPromise;
      return;
    }

    // Seed from the currently playing track by replacing only the upcoming queue tail
    this.queue = this.queue.slice(0, this.currentIndex + 1);
    this.preloadedNext = null;
    this.radioSeededForKey = null;
    this.emit();
    const added = await this.fetchAndAppendRadio(seedTrack, true);
    if (added.length > 0) {
      this.setToast(`Queue refreshed with radio from "${seedTrack.title}"`);
    }
  }

  private async fetchAndAppendRadio(seedTrack: TrackDTO, resetTail = false): Promise<TrackDTO[]> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
    if (this.radioInFlight) return this.radioInFlight;

    const run = (async () => {
      this.radioSeeding = true;
      this.emit();
      try {
        const excludeIds = this.getRadioExcludeIds([seedTrack.id]);
        const res = await api.radio(seedTrack.id, { exclude: excludeIds, limit: 20 });
        const recentSet = new Set(this.recent20Ids);
        const queueIds = new Set(this.queue.map((t) => t.id));
        const filtered = res.items.filter(
          (item) =>
            item.id !== seedTrack.id &&
            !recentSet.has(item.id) &&
            !queueIds.has(item.id) &&
            !this.unavailableIds[item.id],
        );

        if (filtered.length > 0) {
          const base = resetTail ? this.queue.slice(0, Math.max(0, this.currentIndex + 1)) : this.queue;
          this.queue = [...base, ...filtered];
          this.preloadedNext = null;
          this.emit();
        }
        return filtered;
      } catch {
        return [];
      } finally {
        this.radioSeeding = false;
        this.radioInFlight = null;
        this.emit();
      }
    })();

    this.radioInFlight = run;
    return run;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.graph.getAnalyser();
  }

  private computeNextIndex(manualAdvance = false): number | null {
    if (this.queue.length === 0) return null;
    if (!manualAdvance && this.repeat === 'one') return this.currentIndex;

    if (this.shuffle && this.queue.length > 1) {
      if (this.shuffleOrder.length !== this.queue.length) {
        this.rebuildShuffleOrder(this.currentIndex);
      }
      const pos = this.shuffleOrder.indexOf(this.currentIndex);
      const startPos = pos >= 0 ? pos : this.shufflePos;
      for (let step = 1; step < this.shuffleOrder.length; step++) {
        const nextPos = startPos + step;
        if (nextPos >= this.shuffleOrder.length) {
          if (this.repeat !== 'all') break;
        }
        const idx = this.shuffleOrder[nextPos % this.shuffleOrder.length];
        if (!this.unavailableIds[this.queue[idx].id]) {
          return idx;
        }
      }
      return null;
    }

    for (let i = this.currentIndex + 1; i < this.queue.length; i++) {
      if (!this.unavailableIds[this.queue[i].id]) return i;
    }
    if (this.repeat === 'all') {
      for (let i = 0; i <= this.currentIndex; i++) {
        if (!this.unavailableIds[this.queue[i].id]) return i;
      }
    }
    return null;
  }

  private stopAtEnd(): void {
    this.finalizeListeningSession();
    this.stopRafLoop();
    this.clearStallTimer();
    this.status = 'ended';
    this.currentTime = this.duration;
    this.emit();
  }

  private async handleTrackEnded(): Promise<void> {
    if (this.sleepTimerMode === 'end-of-track') {
      this.clearSleepTimer();
      this.stopAtEnd();
      this.setToast('Sleep timer stopped playback after track');
      return;
    }

    if (this.repeat === 'one') {
      this.seek(0);
      await this.resume();
      return;
    }

    let nextIdx = this.computeNextIndex(false);
    if (nextIdx === null && this.prefs.autoplayRadio && this.repeat === 'off') {
      const seedTrack = this.getCurrentTrack();
      if (seedTrack) {
        const added = await this.fetchAndAppendRadio(seedTrack);
        if (added.length > 0) {
          nextIdx = this.currentIndex + 1;
          this.setToast(`Autoplay Radio from "${seedTrack.title}"`);
        }
      }
    }
    if (nextIdx === null) {
      this.stopAtEnd();
      return;
    }

    await this.loadAndPlayIndex(nextIdx);
  }

  private async resolvePlayableSource(
    videoId: string,
    options?: { fresh?: boolean; excludeClients?: string[]; preferMuxed?: boolean },
  ): Promise<{
    streamUrl: string;
    mime: string;
    bitrate: number;
    itag: number;
    duration?: number;
    client?: string;
    isObjectUrl?: boolean;
  }> {
    const offline = await getOfflineBlob(videoId);
    if (offline) {
      void touchOfflineAccess(videoId);
      return {
        streamUrl: URL.createObjectURL(offline.blob),
        mime: offline.mime,
        bitrate: 0,
        itag: 0,
        client: 'offline',
        isObjectUrl: true,
      };
    }

    if (videoId.startsWith('local:')) {
      return this.resolveWithBackoff(videoId, options);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new OfflineNotCachedError();
    }

    return this.resolveWithBackoff(videoId, options);
  }

  private async resolveWithBackoff(
    videoId: string,
    options?: { fresh?: boolean; excludeClients?: string[]; preferMuxed?: boolean },
  ) {
    const backoffs = [200, 400, 800];
    for (let attempt = 0; attempt <= backoffs.length; attempt++) {
      try {
        return await api.resolveStream(videoId, 'audio', options);
      } catch (err) {
        if (err instanceof ApiError && err.status === 429 && attempt < backoffs.length) {
          await delay(backoffs[attempt]);
          continue;
        }
        throw err;
      }
    }
    throw new Error('Resolve exhausted retries');
  }

  private async loadAndPlayIndex(index: number, seekToSeconds = 0): Promise<void> {
    const track = this.queue[index];
    if (!track) return;

    this.finalizeListeningSession();
    this.loadGeneration += 1;
    const gen = this.loadGeneration;
    this.radioSeededForKey = null;
    this.clearStallTimer();
    this.stopRafLoop();
    this.clearCrossfadeCleanup(true);

    // Stop active deck cleanly
    const outgoingEl = this.getActiveElement();
    outgoingEl.pause();
    outgoingEl.removeAttribute('src');
    outgoingEl.load();
    this.revokeDeckObjectUrl(this.activeDeck);

    this.currentIndex = index;
    if (this.shuffle) {
      if (this.shuffleOrder.length !== this.queue.length) {
        this.rebuildShuffleOrder(index);
      } else {
        const foundPos = this.shuffleOrder.indexOf(index);
        if (foundPos >= 0) this.shufflePos = foundPos;
      }
    }
    this.currentTime = seekToSeconds;
    this.duration = track.duration || 0;
    this.buffered = 0;
    this.recoveryAttempts = 0;
    this.lastRecoveryAt = -1;
    this.recovering = false;
    this.crossfadingForIndex = null;
    this.activeClient = null;
    this.activeItag = null;
    this.activeBitrate = null;

    this.ensureGraphConnected();
    await this.graph.resume();
    this.resetNormalizationForTrack(track.id, gen);

    // Use preloaded stream if available for this index
    if (this.preloadedNext && this.preloadedNext.index === index && this.preloadedNext.trackId === track.id) {
      const pre = this.preloadedNext;
      this.preloadedNext = null;
      const standbyId = this.getStandbyDeckId();
      const standbyEl = this.decks[standbyId];
      this.activeDeck = standbyId;
      this.graph.setDeckGain(this.activeDeck, 1, 0);
      this.graph.setDeckGain(this.getStandbyDeckId(), 0, 0);

      this.activeClient = pre.client ?? null;
      this.activeItag = pre.itag ?? null;
      this.activeBitrate = pre.bitrate ?? null;
      if (Number.isFinite(standbyEl.duration) && standbyEl.duration > 0) {
        this.duration = standbyEl.duration;
      } else if (pre.duration) {
        this.duration = pre.duration;
      }

      this.status = 'loading';
      this.emit();

      try {
        applyPitchPreserve(standbyEl, this.prefs.playbackRate);
        if (seekToSeconds > 0 && standbyEl.readyState >= HTMLMediaElement.HAVE_METADATA) {
          standbyEl.currentTime = seekToSeconds;
        }
        await standbyEl.play();
        if (gen !== this.loadGeneration) return;
        this.status = 'playing';
        this.markPlaybackStarted(track, gen);
        this.startRafLoop();
        this.emit();
        return;
      } catch {
        // Fall through to normal resolve
      }
    }

    this.status = 'resolving';
    this.emit();

    try {
      const resolved = await this.resolvePlayableSource(track.id);
      if (gen !== this.loadGeneration) {
        if (resolved.isObjectUrl) URL.revokeObjectURL(resolved.streamUrl);
        return;
      }

      this.activeClient = resolved.client ?? null;
      this.activeItag = resolved.itag;
      this.activeBitrate = resolved.bitrate;
      if (resolved.duration && resolved.duration > 0) {
        this.duration = resolved.duration;
      }

      await this.playResolvedOnActiveDeck(
        resolved.streamUrl,
        seekToSeconds,
        gen,
        resolved.isObjectUrl,
      );
    } catch (err) {
      if (gen !== this.loadGeneration) return;

      if (err instanceof OfflineNotCachedError) {
        this.setToast(`Offline: "${track.title}" is not downloaded`);
        const nextIdx = this.findNextOfflinePlayable(index);
        if (nextIdx !== null) {
          void this.loadAndPlayIndex(nextIdx);
        } else {
          this.status = 'errored';
          this.emit();
        }
        return;
      }

      if (err instanceof ApiError && err.status === 429) {
        this.setToast('YouTube is busy right now. Try again in a moment.');
        this.status = 'errored';
        this.emit();
        return;
      }

      if (isPermanentStreamError(err)) {
        this.markUnavailableAndSkip(track, err instanceof Error ? err.message : 'Stream unavailable');
        return;
      }

      await this.recoverActiveTrack();
    }
  }

  private findNextOfflinePlayable(fromIndex: number): number | null {
    if (this.queue.length <= 1) return null;
    const next = fromIndex + 1;
    if (next < this.queue.length) return next;
    return null;
  }

  private async playResolvedOnActiveDeck(
    streamUrl: string,
    seekToSeconds: number,
    gen: number,
    isObjectUrl = false,
  ): Promise<void> {
    const el = this.getActiveElement();
    this.graph.setDeckGain(this.activeDeck, 1, 0);
    this.graph.setDeckGain(this.getStandbyDeckId(), 0, 0);

    this.status = 'loading';
    this.emit();

    this.revokeDeckObjectUrl(this.activeDeck);
    if (isObjectUrl) {
      this.deckObjectUrls[this.activeDeck] = streamUrl;
    }

    el.src = streamUrl;
    applyPitchPreserve(el, this.prefs.playbackRate);

    if (seekToSeconds > 0) {
      await new Promise<void>((resolve) => {
        const onMeta = () => {
          el.removeEventListener('loadedmetadata', onMeta);
          el.removeEventListener('error', onErr);
          const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : seekToSeconds;
          el.currentTime = clamp(seekToSeconds, 0, maxDur);
          applyPitchPreserve(el, this.prefs.playbackRate);
          resolve();
        };
        const onErr = () => {
          el.removeEventListener('loadedmetadata', onMeta);
          el.removeEventListener('error', onErr);
          resolve();
        };
        el.addEventListener('loadedmetadata', onMeta, { once: true });
        el.addEventListener('error', onErr, { once: true });
        el.load();
      });
    } else {
      el.load();
    }

    if (gen !== this.loadGeneration) return;

    try {
      applyPitchPreserve(el, this.prefs.playbackRate);
      await el.play();
      if (gen !== this.loadGeneration) return;
      this.status = 'playing';
      this.clearRecoveryNotice();
      if (this.lastRecoveryAt < 0) {
        this.recoveryAttempts = 0;
      }
      this.failedChainCount = 0;
      const activeTrack = this.getCurrentTrack();
      if (activeTrack) {
        this.markPlaybackStarted(activeTrack, gen);
      }
      this.startRafLoop();
      this.emit();
    } catch (err) {
      if (gen !== this.loadGeneration) return;
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        this.status = 'paused';
        this.setToast('Tap Play to start audio');
        this.emit();
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      await this.recoverActiveTrack();
    }
  }

  private clearRecoveryNotice(): void {
    if (this.errorToast && this.errorToast.startsWith('Reconnecting stream')) {
      this.setToast(null);
    }
  }

  private async recoverActiveTrack(): Promise<void> {
    const track = this.getCurrentTrack();
    if (!track || this.recovering) return;

    this.recovering = true;
    const gen = this.loadGeneration;
    const el = this.getActiveElement();
    const resumeAt = Math.max(0, (el.currentTime || this.currentTime || 0) - 1);
    this.lastRecoveryAt = resumeAt;

    this.recoveryAttempts += 1;
    if (this.recoveryAttempts > MAX_RECOVERY_ATTEMPTS) {
      this.recovering = false;
      this.markUnavailableAndSkip(track, `Stream unavailable after ${MAX_RECOVERY_ATTEMPTS} attempts`);
      return;
    }

    this.status = 'resolving';
    // Fast transparent recovery should not flash an alarming toast; only show a
    // calm notice once we're on a retry.
    if (this.recoveryAttempts >= 2) {
      this.setToast('Reconnecting stream…');
    }
    this.emit();

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await new Promise<void>((resolve) => {
          const onOnline = () => {
            window.removeEventListener('online', onOnline);
            resolve();
          };
          window.addEventListener('online', onOnline, { once: true });
          window.setTimeout(() => {
            window.removeEventListener('online', onOnline);
            resolve();
          }, 15_000);
        });
      } else {
        await delay(300 * this.recoveryAttempts);
      }

      if (gen !== this.loadGeneration) {
        this.recovering = false;
        return;
      }

      // Attempt 1: fresh token via any healthy client (fast refresh for expired URLs).
      // Attempt 2: rotate away from the client that just failed.
      // Attempt 3: retry the full pool fresh before giving up for this track.
      const excludeClients =
        this.recoveryAttempts === 2 && this.activeClient ? [this.activeClient] : undefined;
      const resolved = await this.resolvePlayableSource(track.id, {
        fresh: true,
        preferMuxed: true,
        excludeClients,
      });
      if (gen !== this.loadGeneration) {
        if (resolved.isObjectUrl) URL.revokeObjectURL(resolved.streamUrl);
        this.recovering = false;
        return;
      }

      this.activeClient = resolved.client ?? null;
      this.activeItag = resolved.itag;
      this.activeBitrate = resolved.bitrate;
      this.recovering = false;
      await this.playResolvedOnActiveDeck(
        resolved.streamUrl,
        resumeAt,
        gen,
        resolved.isObjectUrl,
      );
    } catch (err) {
      this.recovering = false;
      if (gen !== this.loadGeneration) return;

      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Rishify] Stream recovery attempt ${this.recoveryAttempts} failed: ${msg}`);
      if (isPermanentStreamError(err)) {
        this.markUnavailableAndSkip(track, msg);
        return;
      }
      await this.recoverActiveTrack();
    }
  }

  private markUnavailableAndSkip(track: TrackDTO, reason: string): void {
    console.warn(`[Rishify] Skipping track (${track.id}): ${reason}`);
    // Session-only flag: a transient YouTube/client failure must never poison
    // stored tracks for future sessions.
    this.unavailableIds = { ...this.unavailableIds, [track.id]: true };
    this.queue = this.queue.map((t) => (t.id === track.id ? { ...t, unavailable: true } : t));
    this.failedChainCount += 1;
    this.setToast(`Skipped "${track.title}" (stream unavailable)`);

    if (this.failedChainCount >= this.queue.length) {
      this.stopRafLoop();
      this.clearStallTimer();
      this.status = 'errored';
      this.setToast('No playable tracks left in queue');
      this.emit();
      return;
    }

    const nextIdx = this.computeNextIndex(true);
    if (nextIdx === null) {
      this.stopRafLoop();
      this.status = 'errored';
      this.emit();
      return;
    }

    void this.loadAndPlayIndex(nextIdx);
  }

  private checkPreloadAndCrossfade(): void {
    if (this.status !== 'playing' || this.duration <= 0) return;
    if (this.sleepTimerMode === 'end-of-track') return;

    const remaining = this.duration - this.currentTime;
    const currentTrack = this.getCurrentTrack();

    // Autoplay continuation: pre-seed radio before hitting EOF on the final track
    if (
      this.prefs.autoplayRadio &&
      this.repeat === 'off' &&
      this.currentIndex === this.queue.length - 1 &&
      remaining <= RADIO_SEED_WINDOW_SEC &&
      currentTrack
    ) {
      const seedKey = `${this.currentIndex}:${this.queue.length}:${currentTrack.id}`;
      if (this.radioSeededForKey !== seedKey && !this.radioSeeding) {
        this.radioSeededForKey = seedKey;
        void this.fetchAndAppendRadio(currentTrack);
      }
    }

    const fade = this.prefs.fadeSeconds;
    if (fade <= 0 && !this.prefs.gapless) return;

    const preloadWindow = fade > 0 ? Math.max(GAPLESS_PRELOAD_SEC, fade + 3) : GAPLESS_PRELOAD_SEC;

    if (remaining <= preloadWindow) {
      const nextIdx = this.computeNextIndex(false);
      if (nextIdx !== null && nextIdx !== this.currentIndex) {
        const nextTrack = this.queue[nextIdx];
        if (
          nextTrack &&
          !this.unavailableIds[nextTrack.id] &&
          this.preloadedNext?.index !== nextIdx &&
          this.preloadingIndex !== nextIdx
        ) {
          void this.preloadIndex(nextIdx);
        }

        const standbyEl = this.decks[this.getStandbyDeckId()];
        const nextReady = this.preloadedNext?.index === nextIdx && this.crossfadingForIndex !== nextIdx;

        // Crossfade mode (fade > 0)
        if (fade > 0 && remaining <= fade && nextReady) {
          this.crossfadingForIndex = nextIdx;
          const actualFade = Math.min(fade, Math.max(0.25, remaining));
          void this.executeCrossfade(nextIdx, actualFade);
          return;
        }

        // Gapless handoff (fade = 0, gapless = true): instant 20ms clickless overlap swap right before EOF
        if (
          fade === 0 &&
          this.prefs.gapless &&
          remaining <= 0.12 &&
          remaining >= 0 &&
          nextReady &&
          standbyEl.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
        ) {
          this.crossfadingForIndex = nextIdx;
          void this.executeCrossfade(nextIdx, 0.02);
        }
      }
    }
  }

  private async preloadIndex(nextIdx: number): Promise<void> {
    const nextTrack = this.queue[nextIdx];
    if (!nextTrack) return;
    this.preloadingIndex = nextIdx;
    try {
      const resolved = await this.resolvePlayableSource(nextTrack.id);
      // Skip updating standby if user paused or changed index while resolving
      if (this.queue[nextIdx]?.id !== nextTrack.id || nextIdx === this.currentIndex) {
        if (resolved.isObjectUrl) URL.revokeObjectURL(resolved.streamUrl);
        return;
      }

      const standbyId = this.getStandbyDeckId();
      const standby = this.decks[standbyId];
      this.revokeDeckObjectUrl(standbyId);
      if (resolved.isObjectUrl) {
        this.deckObjectUrls[standbyId] = resolved.streamUrl;
      }
      standby.src = resolved.streamUrl;
      applyPitchPreserve(standby, this.prefs.playbackRate);
      standby.load();
      this.preloadedNext = {
        index: nextIdx,
        trackId: nextTrack.id,
        streamUrl: resolved.streamUrl,
        client: resolved.client,
        itag: resolved.itag,
        bitrate: resolved.bitrate,
        duration: resolved.duration,
      };
    } catch {
      // Preload failure is non-fatal; normal resolve runs on advance
    } finally {
      if (this.preloadingIndex === nextIdx) {
        this.preloadingIndex = null;
      }
    }
  }

  private async executeCrossfade(nextIdx: number, fadeSec: number): Promise<void> {
    const nextTrack = this.queue[nextIdx];
    const pre = this.preloadedNext;
    if (!nextTrack || !pre || pre.index !== nextIdx) return;

    this.clearCrossfadeCleanup(false);

    const outgoingId = this.activeDeck;
    const incomingId = this.getStandbyDeckId();
    const outgoingEl = this.decks[outgoingId];
    const incomingEl = this.decks[incomingId];

    this.preloadedNext = null;
    this.loadGeneration += 1;
    const gen = this.loadGeneration;
    this.activeDeck = incomingId;
    this.currentIndex = nextIdx;
    this.currentTime = 0;
    this.duration =
      Number.isFinite(incomingEl.duration) && incomingEl.duration > 0
        ? incomingEl.duration
        : pre.duration || nextTrack.duration || 0;
    this.activeClient = pre.client ?? null;
    this.activeItag = pre.itag ?? null;
    this.activeBitrate = pre.bitrate ?? null;
    this.isCrossfading = fadeSec > 0.05;

    this.ensureGraphConnected();
    this.resetNormalizationForTrack(nextTrack.id, gen);
    this.graph.setDeckGain(incomingId, 0, 0);
    this.graph.setDeckGain(outgoingId, 1, 0);
    applyPitchPreserve(incomingEl, this.prefs.playbackRate);

    try {
      await incomingEl.play();
      if (gen !== this.loadGeneration) return;
      this.markPlaybackStarted(nextTrack, gen);
      this.status = 'playing';

      this.graph.setDeckGain(incomingId, 1, fadeSec, 'fade-in');
      this.graph.setDeckGain(outgoingId, 0, fadeSec, 'fade-out');

      this.crossfadeCleanupTimer = window.setTimeout(() => {
        this.crossfadeCleanupTimer = null;
        this.isCrossfading = false;
        if (this.activeDeck !== outgoingId) {
          outgoingEl.pause();
          outgoingEl.removeAttribute('src');
          outgoingEl.load();
          this.revokeDeckObjectUrl(outgoingId);
        }
        this.emit();
      }, Math.ceil(fadeSec * 1000) + 120);

      this.startRafLoop();
      this.emit();
    } catch {
      this.isCrossfading = false;
      this.activeDeck = outgoingId;
      this.graph.setDeckGain(outgoingId, 1, 0);
      this.graph.setDeckGain(incomingId, 0, 0);
    }
  }
}

export const audioEngine = new AudioEngine();
