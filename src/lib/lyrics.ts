import { api, type LyricsResponse } from './api';

const cache = new Map<string, LyricsResponse>();
const MAX_CACHE = 80;

export async function fetchLyricsCached(
  params: { title: string; artist: string; album?: string; duration?: number },
  signal?: AbortSignal,
): Promise<LyricsResponse> {
  const key = `${params.title.toLowerCase()}::${params.artist.toLowerCase()}::${Math.round(params.duration ?? 0)}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }

  const res = await api.lyrics(params, signal);
  if (res.found) {
    if (cache.size >= MAX_CACHE) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(key, res);
  }
  return res;
}

export function findActiveLyricIndex(
  lines: Array<{ time: number; text: string }>,
  currentTime: number,
): number {
  if (lines.length === 0) return -1;
  // Look ahead 0.15s for crisp visual lip-sync
  const target = currentTime + 0.15;
  let lo = 0;
  let hi = lines.length - 1;
  let active = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= target) {
      active = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return active;
}
