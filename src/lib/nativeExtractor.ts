import { Capacitor, registerPlugin } from '@capacitor/core';
import type {
  LyricsResponse,
  PlaylistImportResponse,
  RadioResponse,
  ResolveResponse,
  SearchResponse,
  SponsorBlockResponse,
  SponsorBlockSegment,
  SuggestResponse,
  SyncedLyricLine,
} from './api';
import type { TrackKind } from '../types/track';

export interface RishifyExtractorPlugin {
  search(opts: {
    q: string;
    type?: TrackKind;
    limit?: number;
    cursor?: string;
  }): Promise<SearchResponse>;
  suggest(opts: { q: string }): Promise<SuggestResponse>;
  resolve(opts: {
    videoId: string;
    mode: 'audio' | 'video';
    preferMuxed?: boolean;
    excludeClients?: string[];
  }): Promise<ResolveResponse>;
  radio(opts: {
    videoId: string;
    exclude?: string[];
    limit?: number;
  }): Promise<RadioResponse>;
  playlist(opts: { url: string }): Promise<PlaylistImportResponse>;
  saveToDownloads?(opts: {
    fileName: string;
    mime: string;
    base64: string;
  }): Promise<{ path: string }>;
  spotifyImport?(opts: { url: string }): Promise<{
    id: string;
    kind: string;
    title: string;
    tracks: Array<{ title: string; artist: string; duration?: number }>;
  }>;
  updateMediaNotification?(opts: {
    title: string;
    artist: string;
    album?: string;
    artwork?: string;
    isPlaying: boolean;
    duration?: number;
    position?: number;
  }): Promise<void>;
  clearMediaNotification?(): Promise<void>;
  addListener?(
    eventName: 'mediaAction',
    listenerFunc: (event: { action: 'play' | 'pause' | 'next' | 'prev' | 'seek'; position?: number }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export const RishifyExtractor =
  registerPlugin<RishifyExtractorPlugin>('RishifyExtractor');

declare global {
  interface Window {
    rishifyDesktop?: {
      isDesktop: boolean;
      search: RishifyExtractorPlugin['search'];
      suggest: RishifyExtractorPlugin['suggest'];
      resolve: RishifyExtractorPlugin['resolve'];
      radio: RishifyExtractorPlugin['radio'];
      playlist: RishifyExtractorPlugin['playlist'];
      saveToDownloads?: RishifyExtractorPlugin['saveToDownloads'];
      spotifyImport?: RishifyExtractorPlugin['spotifyImport'];
      windowMinimize?: () => Promise<void>;
      windowMaximize?: () => Promise<void>;
      windowClose?: () => Promise<void>;
    };
  }
}

export function isDesktopApp(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.rishifyDesktop?.isDesktop);
  } catch {
    return false;
  }
}

export function isNativeApk(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isStandaloneApp(): boolean {
  return isNativeApk() || isDesktopApp();
}

export function getOnDeviceExtractor(): RishifyExtractorPlugin | null {
  if (isDesktopApp() && window.rishifyDesktop) {
    return window.rishifyDesktop;
  }
  if (isNativeApk()) {
    return RishifyExtractor;
  }
  return null;
}

function parseLrc(lrc: string | null): SyncedLyricLine[] {
  if (!lrc) return [];
  const out: SyncedLyricLine[] = [];
  for (const line of lrc.split('\n')) {
    const match = line.match(/^\s*\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
    const time = min * 60 + sec + frac;
    const text = match[4].trim();
    if (text) out.push({ time, text });
  }
  return out;
}

/** Direct on-device LRCLIB lyrics fetch (public, open CORS, zero server). */
export async function fetchLyricsDirect(
  params: { title: string; artist: string; album?: string; duration?: number },
  signal?: AbortSignal,
): Promise<LyricsResponse> {
  const qs = new URLSearchParams({ track_name: params.title });
  if (params.artist) qs.set('artist_name', params.artist);
  if (params.album) qs.set('album_name', params.album);
  if (params.duration && params.duration > 0) {
    qs.set('duration', String(Math.round(params.duration)));
  }
  const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, { signal });
  if (res.status === 404) {
    return { found: false, syncedLyrics: null, plainLyrics: null, synced: [], source: 'lrclib' };
  }
  if (!res.ok) {
    return { found: false, syncedLyrics: null, plainLyrics: null, synced: [], source: 'lrclib' };
  }
  const data = (await res.json()) as {
    id?: number;
    trackName?: string;
    artistName?: string;
    albumName?: string;
    duration?: number;
    instrumental?: boolean;
    syncedLyrics?: string | null;
    plainLyrics?: string | null;
  };
  return {
    found: Boolean(data.syncedLyrics || data.plainLyrics || data.instrumental),
    id: data.id,
    trackName: data.trackName,
    artistName: data.artistName,
    albumName: data.albumName,
    duration: data.duration,
    instrumental: data.instrumental,
    syncedLyrics: data.syncedLyrics ?? null,
    plainLyrics: data.plainLyrics ?? null,
    synced: parseLrc(data.syncedLyrics ?? null),
    source: 'lrclib',
  };
}

/** Direct on-device SponsorBlock fetch (public, open CORS, zero server). */
export async function fetchSponsorBlockDirect(
  videoId: string,
  signal?: AbortSignal,
): Promise<SponsorBlockResponse> {
  const cats = JSON.stringify([
    'sponsor',
    'intro',
    'outro',
    'selfpromo',
    'interaction',
    'music_offtopic',
    'preview',
    'filler',
  ]);
  const qs = new URLSearchParams({ videoID: videoId, categories: cats });
  try {
    const res = await fetch(`https://sponsor.ajay.app/api/skipSegments?${qs.toString()}`, {
      signal,
    });
    if (!res.ok) return { videoId, segments: [] };
    const segments = (await res.json()) as Array<{
      UUID?: string;
      uuid?: string;
      category: string;
      actionType?: string;
      segment: [number, number];
      videoDuration?: number;
    }>;
    return {
      videoId,
      segments: segments.map((s) => ({
        uuid: s.UUID ?? s.uuid ?? `${s.category}-${s.segment[0]}`,
        category: s.category,
        actionType: s.actionType ?? 'skip',
        segment: s.segment,
        videoDuration: s.videoDuration,
      })) as SponsorBlockSegment[],
    };
  } catch {
    return { videoId, segments: [] };
  }
}
