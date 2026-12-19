import { clamp } from './format';

const RMS_CACHE_KEY = 'rishify_rms_cache_v1';
const MAX_CACHE_ENTRIES = 500;
const TARGET_RMS_DB = -14;
const TARGET_RMS_LINEAR = Math.pow(10, TARGET_RMS_DB / 20); // ~0.1995 (-14 dBFS)
const SILENCE_THRESHOLD = 0.0025; // Ignore near-digital silence when measuring active track loudness
const MAX_ANALYZE_BYTES = 3 * 1024 * 1024; // Decode first <= 3 MiB slice for fast RMS estimation

export interface NormAnalysis {
  gainDb: number;
  rmsDb: number;
  updatedAt: number;
}

type RmsCacheMap = Record<string, NormAnalysis>;

function readCache(): RmsCacheMap {
  try {
    const raw = localStorage.getItem(RMS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as RmsCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeCache(map: RmsCacheMap): void {
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_CACHE_ENTRIES) {
      entries.sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0));
      const trimmed: RmsCacheMap = {};
      for (const [id, val] of entries.slice(0, MAX_CACHE_ENTRIES)) {
        trimmed[id] = val;
      }
      localStorage.setItem(RMS_CACHE_KEY, JSON.stringify(trimmed));
      return;
    }
    localStorage.setItem(RMS_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedNorm(trackId: string): NormAnalysis | null {
  const map = readCache();
  const entry = map[trackId];
  if (!entry || !Number.isFinite(entry.gainDb) || !Number.isFinite(entry.rmsDb)) {
    return null;
  }
  return {
    gainDb: clamp(entry.gainDb, -12, 12),
    rmsDb: entry.rmsDb,
    updatedAt: entry.updatedAt || Date.now(),
  };
}

export function saveCachedNorm(trackId: string, analysis: { gainDb: number; rmsDb: number }): NormAnalysis {
  const record: NormAnalysis = {
    gainDb: Number(clamp(analysis.gainDb, -12, 12).toFixed(2)),
    rmsDb: Number(analysis.rmsDb.toFixed(2)),
    updatedAt: Date.now(),
  };
  const map = readCache();
  map[trackId] = record;
  writeCache(map);
  return record;
}

export function computeGainFromRmsLinear(rmsLinear: number): { gainDb: number; rmsDb: number } {
  const safeRms = Math.max(SILENCE_THRESHOLD, rmsLinear);
  const rmsDb = 20 * Math.log10(safeRms);
  const rawGainDb = 20 * Math.log10(TARGET_RMS_LINEAR / safeRms);
  return {
    gainDb: clamp(rawGainDb, -12, 12),
    rmsDb,
  };
}

export function computeAudioBufferNorm(buffer: AudioBuffer): { gainDb: number; rmsDb: number } | null {
  const channels = buffer.numberOfChannels;
  if (channels <= 0 || buffer.length <= 0) return null;

  const windowSize = Math.max(1024, Math.floor(buffer.sampleRate * 0.1)); // 100ms windows
  const step = Math.max(1, Math.floor(buffer.sampleRate / 8000)); // Downsample for fast analysis

  let activeSquareSum = 0;
  let activeCount = 0;

  for (let start = 0; start < buffer.length; start += windowSize) {
    const end = Math.min(buffer.length, start + windowSize);
    let winSq = 0;
    let winSamples = 0;

    for (let ch = 0; ch < channels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = start; i < end; i += step) {
        const s = data[i];
        winSq += s * s;
        winSamples += 1;
      }
    }

    if (winSamples > 0) {
      const winRms = Math.sqrt(winSq / winSamples);
      if (winRms > SILENCE_THRESHOLD) {
        activeSquareSum += winSq;
        activeCount += winSamples;
      }
    }
  }

  if (activeCount === 0) return null;
  const meanRms = Math.sqrt(activeSquareSum / activeCount);
  return computeGainFromRmsLinear(meanRms);
}

/**
 * Decodes an offline audio Blob (or leading slice for large files) using OfflineAudioContext
 * to calculate true active RMS and persist per-track normalization gain.
 */
export async function analyzeBlobNormalization(
  trackId: string,
  blob: Blob,
): Promise<NormAnalysis | null> {
  const cached = getCachedNorm(trackId);
  if (cached) return cached;

  try {
    const slice = blob.size > MAX_ANALYZE_BYTES ? blob.slice(0, MAX_ANALYZE_BYTES) : blob;
    const arrayBuffer = await slice.arrayBuffer();
    const OfflineCtx =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;

    let decoded: AudioBuffer;
    if (OfflineCtx) {
      const tmpCtx = new OfflineCtx(1, 1, 44100);
      decoded = await tmpCtx.decodeAudioData(arrayBuffer);
    } else {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const tmpCtx = new AudioCtx();
      try {
        decoded = await tmpCtx.decodeAudioData(arrayBuffer);
      } finally {
        void tmpCtx.close();
      }
    }

    const result = computeAudioBufferNorm(decoded);
    if (!result) return null;
    return saveCachedNorm(trackId, result);
  } catch {
    return null;
  }
}
