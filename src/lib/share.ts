import type { TrackDTO } from '../types/track';

/**
 * Shares a track using the native OS share sheet (Android/mobile/modern browsers)
 * with automatic clipboard fallback on desktop.
 */
export async function shareTrack(track: TrackDTO): Promise<'shared' | 'copied' | 'cancelled'> {
  const isLocal = track.id.startsWith('local:');
  const url = isLocal
    ? undefined
    : `https://music.youtube.com/watch?v=${encodeURIComponent(track.id)}`;
  const text = track.artist
    ? `${track.title} — ${track.artist}${url ? `\n${url}` : ''}`
    : `${track.title}${url ? `\n${url}` : ''}`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: track.title,
        text: track.artist ? `${track.title} — ${track.artist}` : track.title,
        ...(url ? { url } : {}),
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // fall through to clipboard
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      // ignore clipboard errors
    }
  }

  return 'cancelled';
}
