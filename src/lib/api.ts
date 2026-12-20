import type { TrackDTO, TrackKind } from '../types/track';
import {
  fetchLyricsDirect,
  fetchSponsorBlockDirect,
  getOnDeviceExtractor,
  isDesktopApp,
  isStandaloneApp,
} from './nativeExtractor';

const PASSPHRASE_KEY = 'rishify_passphrase';
// Optional web-dev fallback Worker URL (not used inside standalone Android APK)
const WEB_WORKER_BASE = (import.meta.env.VITE_WORKER_URL ?? '').replace(/\/+$/, '');

export interface HealthResponse {
  ok: boolean;
  canaryAge: number | null;
  canaryOk?: boolean | null;
  staleClients?: string[];
  kvBound?: boolean;
  clients: Record<string, unknown>;
  oauthEnabled: boolean;
}

export interface AuthVerifyResponse {
  ok: boolean;
  oauthEnabled: boolean;
}

export interface ResolveResponse {
  streamUrl: string;
  mime: string;
  bitrate: number;
  expiresAt: number;
  itag: number;
  duration?: number;
  client?: string;
}

export interface SearchResponse {
  items: TrackDTO[];
  cursor?: string;
}

export interface SuggestResponse {
  items: string[];
}

export interface RadioResponse {
  seedId: string;
  items: TrackDTO[];
}

export interface SyncedLyricLine {
  time: number;
  text: string;
}

export interface LyricsResponse {
  found: boolean;
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  synced: SyncedLyricLine[];
  source: 'lrclib';
}

export interface SponsorBlockSegment {
  uuid: string;
  category: string;
  actionType: string;
  segment: [number, number];
  videoDuration?: number;
}

export interface SponsorBlockResponse {
  videoId: string;
  segments: SponsorBlockSegment[];
}

export interface PlaylistImportResponse {
  id: string;
  sourceUrl: string;
  title: string;
  description?: string;
  author?: string;
  artwork?: string;
  trackCount: number;
  tracks: TrackDTO[];
  truncated: boolean;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredPassphrase(): string | null {
  return localStorage.getItem(PASSPHRASE_KEY);
}

export function setStoredPassphrase(passphrase: string): void {
  localStorage.setItem(PASSPHRASE_KEY, passphrase.trim());
}

export function clearStoredPassphrase(): void {
  localStorage.removeItem(PASSPHRASE_KEY);
}

async function request<T>(path: string, init: RequestInit = {}, includeAuth = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (includeAuth) {
    const token = getStoredPassphrase();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const res = await fetch(`${WEB_WORKER_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const data = (await res.json()) as { error?: string; code?: string };
      if (data.error) message = data.error;
      code = data.code;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(res.status, message, code);
  }
  return (await res.json()) as T;
}

export const api = {
  checkHealth: async (): Promise<HealthResponse> => {
    if (isStandaloneApp()) {
      const mode = isDesktopApp() ? 'electron-local' : 'newpipe-native';
      return {
        ok: true,
        canaryAge: 0,
        canaryOk: true,
        staleClients: [],
        kvBound: false,
        clients: { onDevice: { mode, status: 'ok' } },
        oauthEnabled: false,
      };
    }
    return request<HealthResponse>('/api/health', {}, false);
  },

  verifyAuth: async (): Promise<AuthVerifyResponse> => {
    if (isStandaloneApp()) {
      return { ok: true, oauthEnabled: false };
    }
    return request<AuthVerifyResponse>('/api/auth/verify', {}, true);
  },

  resolveStream: async (
    videoId: string,
    mode: 'audio' | 'video' = 'audio',
    options?: { fresh?: boolean; excludeClients?: string[]; preferMuxed?: boolean },
  ): Promise<ResolveResponse> => {
    const local = getOnDeviceExtractor();
    if (local) {
      return local.resolve({
        videoId,
        mode,
        preferMuxed: options?.preferMuxed,
        excludeClients: options?.excludeClients,
      });
    }
    return request<ResolveResponse>(
      '/api/resolve',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId,
          mode,
          fresh: options?.fresh,
          excludeClients: options?.excludeClients,
          preferMuxed: options?.preferMuxed,
        }),
      },
      true,
    );
  },

  search: async (
    params: { q: string; type?: TrackKind; limit?: number; cursor?: string },
    signal?: AbortSignal,
  ): Promise<SearchResponse> => {
    const local = getOnDeviceExtractor();
    if (local) {
      return local.search(params);
    }
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.type) qs.set('type', params.type);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.cursor) qs.set('cursor', params.cursor);
    return request<SearchResponse>(`/api/search?${qs.toString()}`, { signal }, true);
  },

  suggest: async (q: string, signal?: AbortSignal): Promise<SuggestResponse> => {
    const local = getOnDeviceExtractor();
    if (local) {
      return local.suggest({ q });
    }
    const qs = new URLSearchParams({ q });
    return request<SuggestResponse>(`/api/suggest?${qs.toString()}`, { signal }, true);
  },

  radio: async (
    videoId: string,
    options?: { exclude?: string[]; limit?: number },
    signal?: AbortSignal,
  ): Promise<RadioResponse> => {
    const local = getOnDeviceExtractor();
    if (local) {
      return local.radio({
        videoId,
        exclude: options?.exclude,
        limit: options?.limit,
      });
    }
    const qs = new URLSearchParams({ videoId });
    if (options?.exclude && options.exclude.length > 0) {
      qs.set('exclude', options.exclude.join(','));
    }
    if (options?.limit) {
      qs.set('limit', String(options.limit));
    }
    return request<RadioResponse>(`/api/radio?${qs.toString()}`, { signal }, true);
  },

  lyrics: async (
    params: { title: string; artist: string; album?: string; duration?: number },
    signal?: AbortSignal,
  ): Promise<LyricsResponse> => {
    // Public open-CORS API — works directly on phone AND web with zero server!
    return fetchLyricsDirect(params, signal);
  },

  sponsorBlock: async (videoId: string, signal?: AbortSignal): Promise<SponsorBlockResponse> => {
    // Public open-CORS API — works directly on phone AND web with zero server!
    return fetchSponsorBlockDirect(videoId, signal);
  },

  importPlaylist: async (
    urlOrId: string,
    signal?: AbortSignal,
  ): Promise<PlaylistImportResponse> => {
    const local = getOnDeviceExtractor();
    if (local) {
      return local.playlist({ url: urlOrId });
    }
    const qs = new URLSearchParams({ url: urlOrId });
    return request<PlaylistImportResponse>(`/api/playlist?${qs.toString()}`, { signal }, true);
  },

  importSpotify: async (
    url: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<PlaylistImportResponse> => {
    const local = getOnDeviceExtractor();
    if (!local?.spotifyImport) {
      throw new ApiError(400, 'Spotify import is available in the Desktop and Android apps.');
    }
    const meta = await local.spotifyImport({ url });
    const resolvedTracks: TrackDTO[] = [];
    const seenIds = new Set<string>();
    const total = meta.tracks.length;

    // Resolve tracks in small concurrent batches via YouTube Music search
    const batchSize = 4;
    for (let i = 0; i < total; i += batchSize) {
      const batch = meta.tracks.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map(async (item) => {
          const q = `${item.title} ${item.artist}`.trim();
          if (!q) return null;
          try {
            const res = await api.search({ q, type: 'song', limit: 1 });
            return res.items[0] ?? null;
          } catch {
            return null;
          }
        }),
      );
      for (const found of results) {
        if (found && !seenIds.has(found.id)) {
          seenIds.add(found.id);
          resolvedTracks.push(found);
        }
      }
      onProgress?.(Math.min(total, i + batch.length), total);
    }

    if (resolvedTracks.length === 0) {
      throw new ApiError(404, 'No matching tracks found on YouTube Music for this Spotify link.');
    }

    return {
      id: `spotify-${meta.id}`,
      sourceUrl: url,
      title: meta.title || 'Spotify Import',
      description: `Imported from Spotify (${resolvedTracks.length}/${total} tracks matched)`,
      author: 'Spotify',
      artwork: resolvedTracks[0]?.artwork,
      trackCount: resolvedTracks.length,
      tracks: resolvedTracks,
      truncated: false,
    };
  },
};
