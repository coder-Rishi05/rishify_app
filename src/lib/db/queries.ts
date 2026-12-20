import type { TrackDTO } from '../../types/track';
import { db, type OfflineBlobRecord, type PlaylistRecord } from './schema';

export function sanitizeSnapshot(track: TrackDTO): TrackDTO {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    artistId: track.artistId,
    album: track.album,
    albumId: track.albumId,
    artwork: track.artwork,
    duration: track.duration,
    kind: track.kind,
    explicit: Boolean(track.explicit),
    unavailable: Boolean(track.unavailable),
  };
}

export async function upsertTrackSnapshot(track: TrackDTO): Promise<void> {
  const snap = sanitizeSnapshot(track);
  await db.tracks.put({
    ...snap,
    updatedAt: Date.now(),
  });
}

export async function getUnavailableMap(): Promise<Record<string, boolean>> {
  try {
    const all = await db.tracks.toArray();
    const map: Record<string, boolean> = {};
    for (const t of all) {
      if (t.unavailable) {
        map[t.id] = true;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function markTrackUnavailable(
  trackId: string,
  unavailable = true,
  fallbackSnapshot?: TrackDTO,
): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.tracks, db.favorites, db.recents, db.playlists, async () => {
    const existing = await db.tracks.get(trackId);
    if (existing) {
      await db.tracks.update(trackId, { unavailable, updatedAt: now });
    } else if (fallbackSnapshot) {
      await db.tracks.put({
        ...sanitizeSnapshot(fallbackSnapshot),
        unavailable,
        updatedAt: now,
      });
    }

    const fav = await db.favorites.get(trackId);
    if (fav) {
      await db.favorites.update(trackId, {
        track: { ...fav.track, unavailable },
      });
    }

    const rec = await db.recents.get(trackId);
    if (rec) {
      await db.recents.update(trackId, {
        track: { ...rec.track, unavailable },
      });
    }

    const playlists = await db.playlists.toArray();
    for (const pl of playlists) {
      if (pl.id !== undefined && pl.tracks.some((t) => t.id === trackId)) {
        await db.playlists.update(pl.id, {
          tracks: pl.tracks.map((t) => (t.id === trackId ? { ...t, unavailable } : t)),
          updatedAt: now,
        });
      }
    }
  });
}

/**
 * Earlier builds persisted transient stream failures as permanent "unavailable"
 * flags on tracks, favorites, recents and playlists. That made auto-skipped songs
 * stay dead forever even after the upstream issue cleared. Reset those flags on
 * startup — runtime skips are now session-only and never poison stored data.
 */
export async function clearLegacyUnavailableMarks(): Promise<void> {
  try {
    await db.transaction('rw', db.tracks, db.favorites, db.recents, db.playlists, async () => {
      await db.tracks
        .filter((t) => Boolean(t.unavailable))
        .modify({ unavailable: false });

      const favs = await db.favorites.filter((f) => Boolean(f.track?.unavailable)).toArray();
      for (const fav of favs) {
        await db.favorites.update(fav.trackId, {
          track: { ...fav.track, unavailable: false },
        });
      }

      const recs = await db.recents.filter((r) => Boolean(r.track?.unavailable)).toArray();
      for (const rec of recs) {
        await db.recents.update(rec.trackId, {
          track: { ...rec.track, unavailable: false },
        });
      }

      const playlists = await db.playlists.toArray();
      for (const pl of playlists) {
        if (pl.id !== undefined && pl.tracks.some((t) => t.unavailable)) {
          await db.playlists.update(pl.id, {
            tracks: pl.tracks.map((t) => (t.unavailable ? { ...t, unavailable: false } : t)),
            updatedAt: Date.now(),
          });
        }
      }
    });
  } catch {
    // ignore migration failures
  }
}

export async function recordRecentPlay(track: TrackDTO): Promise<void> {
  const snap = sanitizeSnapshot({ ...track, unavailable: false });
  const now = Date.now();

  await db.transaction('rw', db.tracks, db.recents, async () => {
    await db.tracks.put({ ...snap, updatedAt: now });
    const existing = await db.recents.get(snap.id);
    await db.recents.put({
      trackId: snap.id,
      track: snap,
      playedAt: now,
      playCount: (existing?.playCount ?? 0) + 1,
    });
  });
}

export async function clearRecents(): Promise<void> {
  await db.recents.clear();
}

export async function recordPlayEvent(
  track: TrackDTO,
  listenedSec: number,
  scrobbled: boolean,
  playedAt = Date.now(),
): Promise<number | undefined> {
  const safeListened = Math.max(0, Math.round(listenedSec));
  if (safeListened < 3 && !scrobbled) return undefined;

  const snap = sanitizeSnapshot({ ...track, unavailable: false });
  return db.playHistory.add({
    trackId: snap.id,
    title: snap.title,
    artist: snap.artist,
    artistId: snap.artistId,
    artwork: snap.artwork,
    duration: snap.duration || 0,
    listenedSec: safeListened,
    playedAt,
    year: new Date(playedAt).getFullYear(),
    scrobbled,
  });
}

export async function getRecentTrackIds(limit = 20): Promise<string[]> {
  try {
    const items = await db.recents.orderBy('playedAt').reverse().limit(limit).toArray();
    return items.map((r) => r.trackId);
  } catch {
    return [];
  }
}

export async function clearPlayHistory(): Promise<void> {
  await db.playHistory.clear();
}

export async function toggleFavorite(track: TrackDTO): Promise<boolean> {
  const snap = sanitizeSnapshot(track);
  const existing = await db.favorites.get(snap.id);
  if (existing) {
    await db.favorites.delete(snap.id);
    return false;
  }

  await db.transaction('rw', db.tracks, db.favorites, async () => {
    await db.tracks.put({ ...snap, updatedAt: Date.now() });
    await db.favorites.put({
      trackId: snap.id,
      track: snap,
      addedAt: Date.now(),
    });
  });
  return true;
}

export async function createPlaylist(name: string, description?: string): Promise<number> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Playlist name is required');
  }
  const now = Date.now();
  return db.playlists.add({
    name: trimmed,
    description: description?.trim() || undefined,
    tracks: [],
    source: 'local',
    createdAt: now,
    updatedAt: now,
  });
}

export async function importYouTubePlaylist(input: {
  name: string;
  description?: string;
  sourcePlaylistId: string;
  sourceUrl: string;
  tracks: TrackDTO[];
}): Promise<number> {
  const trimmed = input.name.trim() || 'YouTube Playlist';
  const now = Date.now();
  const sanitized = input.tracks.map((t) => sanitizeSnapshot(t));

  return db.transaction('rw', db.tracks, db.playlists, async () => {
    if (sanitized.length > 0) {
      await db.tracks.bulkPut(sanitized.map((t) => ({ ...t, updatedAt: now })));
    }
    return db.playlists.add({
      name: trimmed,
      description: input.description?.trim() || undefined,
      tracks: sanitized,
      source: 'youtube',
      sourcePlaylistId: input.sourcePlaylistId,
      sourceUrl: input.sourceUrl,
      createdAt: now,
      updatedAt: now,
    });
  });
}

export async function syncPlaylistTracks(
  playlistId: number,
  incomingTracks: TrackDTO[],
): Promise<number> {
  const now = Date.now();
  const sanitized = incomingTracks.map((t) => sanitizeSnapshot(t));

  return db.transaction('rw', db.tracks, db.playlists, async () => {
    const playlist = await db.playlists.get(playlistId);
    if (!playlist) {
      throw new Error('Playlist not found');
    }

    const existingIds = new Set(playlist.tracks.map((t) => t.id));
    const additions = sanitized.filter((t) => !existingIds.has(t.id));
    if (additions.length === 0) return 0;

    await db.tracks.bulkPut(additions.map((t) => ({ ...t, updatedAt: now })));
    await db.playlists.update(playlistId, {
      tracks: [...playlist.tracks, ...additions],
      updatedAt: now,
    });
    return additions.length;
  });
}

export async function renamePlaylist(playlistId: number, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.playlists.update(playlistId, { name: trimmed, updatedAt: Date.now() });
}

export async function deletePlaylist(playlistId: number): Promise<void> {
  await db.playlists.delete(playlistId);
}

export async function getPlaylist(playlistId: number): Promise<PlaylistRecord | undefined> {
  return db.playlists.get(playlistId);
}

export async function addTrackToPlaylist(
  playlistId: number,
  track: TrackDTO,
): Promise<{ added: boolean }> {
  const snap = sanitizeSnapshot(track);
  const now = Date.now();

  return db.transaction('rw', db.tracks, db.playlists, async () => {
    await db.tracks.put({ ...snap, updatedAt: now });
    const playlist = await db.playlists.get(playlistId);
    if (!playlist) {
      throw new Error('Playlist not found');
    }

    if (playlist.tracks.some((t) => t.id === snap.id)) {
      return { added: false };
    }

    await db.playlists.update(playlistId, {
      tracks: [...playlist.tracks, snap],
      updatedAt: now,
    });
    return { added: true };
  });
}

export async function removeTrackFromPlaylist(
  playlistId: number,
  trackIndex: number,
): Promise<void> {
  const playlist = await db.playlists.get(playlistId);
  if (!playlist || trackIndex < 0 || trackIndex >= playlist.tracks.length) return;
  const nextTracks = [...playlist.tracks];
  nextTracks.splice(trackIndex, 1);
  await db.playlists.update(playlistId, {
    tracks: nextTracks,
    updatedAt: Date.now(),
  });
}

export async function moveTrackInPlaylist(
  playlistId: number,
  fromIndex: number,
  toIndex: number,
): Promise<void> {
  const playlist = await db.playlists.get(playlistId);
  if (!playlist) return;
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= playlist.tracks.length ||
    toIndex >= playlist.tracks.length ||
    fromIndex === toIndex
  ) {
    return;
  }

  const nextTracks = [...playlist.tracks];
  const [moved] = nextTracks.splice(fromIndex, 1);
  nextTracks.splice(toIndex, 0, moved);
  await db.playlists.update(playlistId, {
    tracks: nextTracks,
    updatedAt: Date.now(),
  });
}

export async function getOfflineBlob(trackId: string): Promise<OfflineBlobRecord | undefined> {
  return db.offlineBlobs.get(trackId);
}

export async function touchOfflineAccess(trackId: string): Promise<void> {
  try {
    await db.offlineMeta.update(trackId, { lastAccessedAt: Date.now() });
  } catch {
    // ignore if missing
  }
}

export async function removeOfflineDownload(trackId: string): Promise<void> {
  await db.transaction('rw', db.offlineMeta, db.offlineChunks, db.offlineBlobs, async () => {
    await db.offlineMeta.delete(trackId);
    await db.offlineBlobs.delete(trackId);
    await db.offlineChunks.where('trackId').equals(trackId).delete();
  });
}

export async function clearAllOfflineDownloads(): Promise<void> {
  await db.transaction('rw', db.offlineMeta, db.offlineChunks, db.offlineBlobs, async () => {
    await db.offlineMeta.clear();
    await db.offlineChunks.clear();
    await db.offlineBlobs.clear();
  });
}

