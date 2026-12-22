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
    folder?: string;
  }): Promise<{ path: string }>;
  pickDownloadFolder?(): Promise<{ folder: string | null }>;
  scanLocalAudio?(opts?: { folder?: string }): Promise<{
    items: Array<{
      id: string;
      title: string;
      artist: string;
      artistId: string;
      album?: string;
      artwork: string;
      duration: number;
      kind: 'song';
      mime?: string;
      size?: number;
    }>;
    permissionRequired?: boolean;
  }>;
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
      pickDownloadFolder?: RishifyExtractorPlugin['pickDownloadFolder'];
      scanLocalAudio?: RishifyExtractorPlugin['scanLocalAudio'];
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

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

function cleanTrackTitleForLyrics(raw: string): string {
  return raw
    .replace(/\([^)]*(?:official|music video|lyric|audio|video|4k|hd|visualizer|remaster|live|version)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(?:official|music video|lyric|audio|video|4k|hd|visualizer|remaster|live|version)[^\]]*\]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?)\s+[^-|]+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanArtistForLyrics(raw: string): string {
  const cleaned = raw
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\bofficial\b/gi, '')
    .trim();
  if (/^(youtube|youtube music|various artists|custom)$/i.test(cleaned)) return '';
  return cleaned;
}

function toLyricsResponse(data: LrclibRecord): LyricsResponse {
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

/** Direct on-device LRCLIB lyrics fetch with YouTube title cleaning + fuzzy search fallback. */
export async function fetchLyricsDirect(
  params: { title: string; artist: string; album?: string; duration?: number },
  signal?: AbortSignal,
): Promise<LyricsResponse> {
  let cleanTitle = cleanTrackTitleForLyrics(params.title);
  let cleanArtist = cleanArtistForLyrics(params.artist);

  // Handle "Artist - Song Title" YouTube titles when artist is generic or missing
  if (cleanTitle.includes(' - ') && (!cleanArtist || cleanTitle.toLowerCase().startsWith(cleanArtist.toLowerCase()))) {
    const parts = cleanTitle.split(' - ');
    if (parts.length >= 2) {
      if (!cleanArtist) cleanArtist = parts[0].trim();
      cleanTitle = parts.slice(1).join(' - ').trim();
    }
  }

  // 1. Try exact match with cleaned metadata
  const qs = new URLSearchParams({ track_name: cleanTitle || params.title });
  if (cleanArtist) qs.set('artist_name', cleanArtist);
  if (params.duration && params.duration > 0) {
    qs.set('duration', String(Math.round(params.duration)));
  }

  try {
    const res = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, { signal });
    if (res.ok) {
      const data = (await res.json()) as LrclibRecord;
      const mapped = toLyricsResponse(data);
      if (mapped.found) return mapped;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
  }

  // 2. Fuzzy search fallback (handles YouTube duration offsets, feat. tags, and channel names)
  const queries = [
    `${cleanTitle} ${cleanArtist}`.trim(),
    cleanTitle,
  ].filter(Boolean);

  for (const q of queries) {
    try {
      const sRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { signal });
      if (!sRes.ok) continue;
      const list = (await sRes.json()) as LrclibRecord[];
      if (!Array.isArray(list) || list.length === 0) continue;

      const withLyrics = list.filter((item) => item.syncedLyrics || item.plainLyrics || item.instrumental);
      if (withLyrics.length === 0) continue;

      const targetDur = params.duration && params.duration > 0 ? params.duration : 0;
      const best = withLyrics.sort((a, b) => {
        const aSynced = a.syncedLyrics ? 1 : 0;
        const bSynced = b.syncedLyrics ? 1 : 0;
        if (aSynced !== bSynced) return bSynced - aSynced;
        if (targetDur > 0 && a.duration && b.duration) {
          return Math.abs(a.duration - targetDur) - Math.abs(b.duration - targetDur);
        }
        return 0;
      })[0];

      if (best) return toLyricsResponse(best);
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  // 3. Fallback to api.lyrics.ovh when LRCLIB has no entry
  if (cleanTitle && cleanArtist) {
    try {
      const ovhRes = await fetch(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(cleanArtist)}/${encodeURIComponent(cleanTitle)}`,
        { signal },
      );
      if (ovhRes.ok) {
        const ovhData = (await ovhRes.json()) as { lyrics?: string };
        const text = ovhData.lyrics?.trim();
        if (text) {
          return {
            found: true,
            trackName: cleanTitle,
            artistName: cleanArtist,
            syncedLyrics: null,
            plainLyrics: text,
            synced: [],
            source: 'lrclib',
          };
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  return { found: false, syncedLyrics: null, plainLyrics: null, synced: [], source: 'lrclib' };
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
