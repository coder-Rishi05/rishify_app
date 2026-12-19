import type { TrackDTO } from '../types/track';

const LASTFM_ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';
const CONFIG_KEY = 'rishify_lastfm_v1';
const SCROBBLE_LOG_KEY = 'rishify_scrobble_log_v1';
const MAX_SCROBBLE_LOG = 50;

export interface LastFmConfig {
  enabled: boolean;
  apiKey: string;
  apiSecret: string;
  sessionKey: string;
  username: string;
}

export interface ScrobbleLogEntry {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  timestamp: number; // ms
  listenedSec: number;
  durationSec: number;
  thresholdSec: number;
  remoteStatus: 'local-only' | 'sent' | 'failed';
  errorMessage?: string;
}

// RFC 1321 MD5 implementation (UTF-8 aware via TextEncoder) for Last.fm api_sig signing
function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000), true);

  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      const temp = D;
      D = C;
      C = B;
      const sum = (A + F + K[i] + M[g]) >>> 0;
      const rot = (sum << S[i]) | (sum >>> (32 - S[i]));
      B = (B + rot) >>> 0;
      A = temp;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);

  return Array.from(out)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function buildSignedBody(params: Record<string, string>, apiSecret: string): URLSearchParams {
  const keys = Object.keys(params).sort();
  let sigBase = '';
  for (const k of keys) {
    sigBase += `${k}${params[k]}`;
  }
  sigBase += apiSecret;
  const apiSig = md5Hex(sigBase);

  const form = new URLSearchParams();
  for (const k of keys) {
    form.set(k, params[k]);
  }
  form.set('api_sig', apiSig);
  form.set('format', 'json');
  return form;
}

export function getLastFmConfig(): LastFmConfig {
  const fallback: LastFmConfig = {
    enabled: false,
    apiKey: '',
    apiSecret: '',
    sessionKey: '',
    username: '',
  };
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LastFmConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      apiSecret: typeof parsed.apiSecret === 'string' ? parsed.apiSecret : '',
      sessionKey: typeof parsed.sessionKey === 'string' ? parsed.sessionKey : '',
      username: typeof parsed.username === 'string' ? parsed.username : '',
    };
  } catch {
    return fallback;
  }
}

export function saveLastFmConfig(config: LastFmConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function getScrobbleLog(): ScrobbleLogEntry[] {
  try {
    const raw = localStorage.getItem(SCROBBLE_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScrobbleLogEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appendScrobbleLog(entry: ScrobbleLogEntry): void {
  try {
    const current = getScrobbleLog();
    const next = [entry, ...current].slice(0, MAX_SCROBBLE_LOG);
    localStorage.setItem(SCROBBLE_LOG_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function clearScrobbleLog(): void {
  try {
    localStorage.removeItem(SCROBBLE_LOG_KEY);
  } catch {
    // ignore
  }
}

export function getLastFmAuthUrl(apiKey: string, callbackUrl: string): string {
  const url = new URL('https://www.last.fm/api/auth/');
  url.searchParams.set('api_key', apiKey.trim());
  url.searchParams.set('cb', callbackUrl);
  return url.toString();
}

export async function exchangeLastFmToken(
  token: string,
  apiKey: string,
  apiSecret: string,
): Promise<{ sessionKey: string; username: string }> {
  const body = buildSignedBody(
    {
      method: 'auth.getSession',
      api_key: apiKey.trim(),
      token: token.trim(),
    },
    apiSecret.trim(),
  );

  const res = await fetch(LASTFM_ENDPOINT, {
    method: 'POST',
    body,
  });
  const data = (await res.json()) as {
    session?: { key?: string; name?: string };
    error?: number;
    message?: string;
  };
  if (!res.ok || data.error || !data.session?.key) {
    throw new Error(data.message || `Last.fm auth error (${res.status})`);
  }
  return {
    sessionKey: data.session.key,
    username: data.session.name || 'Last.fm User',
  };
}

export async function sendLastFmNowPlaying(track: TrackDTO): Promise<void> {
  const cfg = getLastFmConfig();
  if (!cfg.enabled || !cfg.apiKey || !cfg.apiSecret || !cfg.sessionKey) return;

  const params: Record<string, string> = {
    method: 'track.updateNowPlaying',
    api_key: cfg.apiKey,
    sk: cfg.sessionKey,
    artist: track.artist,
    track: track.title,
  };
  if (track.album) params.album = track.album;
  if (track.duration > 0) params.duration = String(Math.round(track.duration));

  try {
    await fetch(LASTFM_ENDPOINT, {
      method: 'POST',
      body: buildSignedBody(params, cfg.apiSecret),
    });
  } catch {
    // Non-fatal network telemetry
  }
}

/**
 * Computes Last.fm / Phase 7 scrobble milestone:
 * Scrobble fires at 50% of track duration OR 4 minutes (240s), whichever arrives first.
 */
export function getScrobbleThresholdSec(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return 240;
  }
  return Math.max(10, Math.min(durationSec * 0.5, 240));
}

export async function dispatchScrobble(
  track: TrackDTO,
  info: {
    listenedSec: number;
    durationSec: number;
    thresholdSec: number;
    playedAtMs: number;
  },
): Promise<ScrobbleLogEntry> {
  const cfg = getLastFmConfig();
  const baseEntry: ScrobbleLogEntry = {
    id: `${track.id}-${info.playedAtMs}`,
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    timestamp: info.playedAtMs,
    listenedSec: Math.round(info.listenedSec),
    durationSec: Math.round(info.durationSec),
    thresholdSec: Math.round(info.thresholdSec),
    remoteStatus: 'local-only',
  };

  const canSendRemote =
    cfg.enabled &&
    Boolean(cfg.apiKey && cfg.apiSecret && cfg.sessionKey) &&
    (info.durationSec <= 0 || info.durationSec >= 30);

  if (!canSendRemote) {
    appendScrobbleLog(baseEntry);
    return baseEntry;
  }

  const params: Record<string, string> = {
    method: 'track.scrobble',
    api_key: cfg.apiKey,
    sk: cfg.sessionKey,
    artist: track.artist,
    track: track.title,
    timestamp: String(Math.floor(info.playedAtMs / 1000)),
  };
  if (track.album) params.album = track.album;
  if (info.durationSec > 0) params.duration = String(Math.round(info.durationSec));

  try {
    const res = await fetch(LASTFM_ENDPOINT, {
      method: 'POST',
      body: buildSignedBody(params, cfg.apiSecret),
    });
    const data = (await res.json()) as { error?: number; message?: string };
    const finalEntry: ScrobbleLogEntry =
      res.ok && !data.error
        ? { ...baseEntry, remoteStatus: 'sent' }
        : {
            ...baseEntry,
            remoteStatus: 'failed',
            errorMessage: data.message || `HTTP ${res.status}`,
          };
    appendScrobbleLog(finalEntry);
    return finalEntry;
  } catch (err) {
    const finalEntry: ScrobbleLogEntry = {
      ...baseEntry,
      remoteStatus: 'failed',
      errorMessage: err instanceof Error ? err.message : 'Network error',
    };
    appendScrobbleLog(finalEntry);
    return finalEntry;
  }
}
