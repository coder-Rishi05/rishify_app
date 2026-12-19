import Dexie, { type Table } from 'dexie';
import type { TrackDTO } from '../../types/track';

export interface StoredTrack extends TrackDTO {
  updatedAt: number;
}

export interface PlaylistRecord {
  id?: number;
  name: string;
  description?: string;
  tracks: TrackDTO[];
  source?: 'local' | 'youtube';
  sourceUrl?: string;
  sourcePlaylistId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface FavoriteRecord {
  trackId: string;
  track: TrackDTO;
  addedAt: number;
}

export interface RecentRecord {
  trackId: string;
  track: TrackDTO;
  playedAt: number;
  playCount: number;
}

export interface PlayEventRecord {
  id?: number;
  trackId: string;
  title: string;
  artist: string;
  artistId: string;
  artwork: string;
  duration: number;
  listenedSec: number;
  playedAt: number;
  year: number;
  scrobbled: boolean;
}

export type OfflineDownloadStatus = 'downloading' | 'partial' | 'complete' | 'error';

export interface OfflineMetaRecord {
  trackId: string;
  track: TrackDTO;
  mime: string;
  totalBytes: number;
  downloadedBytes: number;
  status: OfflineDownloadStatus;
  errorMessage?: string;
  lastAccessedAt: number;
  createdAt: number;
  updatedAt: number;
}

export interface OfflineChunkRecord {
  id: string; // `${trackId}:${offset}`
  trackId: string;
  offset: number;
  data: ArrayBuffer;
}

export interface OfflineBlobRecord {
  trackId: string;
  mime: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

export interface SettingRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

export interface ThemePresetRecord {
  id: string;
  name: string;
  data: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface ProfileRecord {
  id: string; // 'local'
  displayName: string;
  statusLine: string;
  avatarMediaId?: string;
  avatarPreset?: string;
  bannerMediaId?: string;
  updatedAt: number;
}

export type MediaKind = 'avatar' | 'banner' | 'background' | 'playlist-cover' | 'companion-sprite';

export interface MediaRecord {
  id: string;
  kind: MediaKind;
  blob: Blob;
  mime: string;
  width: number;
  height: number;
  createdAt: number;
}

export class RishifyDatabase extends Dexie {
  public tracks!: Table<StoredTrack, string>;
  public playlists!: Table<PlaylistRecord, number>;
  public favorites!: Table<FavoriteRecord, string>;
  public recents!: Table<RecentRecord, string>;
  public playHistory!: Table<PlayEventRecord, number>;
  public offlineMeta!: Table<OfflineMetaRecord, string>;
  public offlineChunks!: Table<OfflineChunkRecord, string>;
  public offlineBlobs!: Table<OfflineBlobRecord, string>;
  public settings!: Table<SettingRecord, string>;
  public themePresets!: Table<ThemePresetRecord, string>;
  public profile!: Table<ProfileRecord, string>;
  public media!: Table<MediaRecord, string>;

  constructor() {
    super('rishify-db');
    this.version(1).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
    });
    this.version(2).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
      offlineMeta: '&trackId, status, lastAccessedAt, updatedAt',
      offlineChunks: '&id, trackId, offset',
      offlineBlobs: '&trackId, size, createdAt',
    });
    this.version(3).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
      playHistory: '++id, trackId, artist, playedAt, year, scrobbled',
      offlineMeta: '&trackId, status, lastAccessedAt, updatedAt',
      offlineChunks: '&id, trackId, offset',
      offlineBlobs: '&trackId, size, createdAt',
    });
    this.version(4).stores({
      tracks: '&id, title, artist, unavailable, updatedAt',
      playlists: '++id, name, createdAt, updatedAt',
      favorites: '&trackId, addedAt',
      recents: '&trackId, playedAt',
      playHistory: '++id, trackId, artist, playedAt, year, scrobbled',
      offlineMeta: '&trackId, status, lastAccessedAt, updatedAt',
      offlineChunks: '&id, trackId, offset',
      offlineBlobs: '&trackId, size, createdAt',
      settings: '&key, updatedAt',
      themePresets: '&id, name, updatedAt',
      profile: '&id, updatedAt',
      media: '&id, kind, createdAt',
    });
  }
}

export const db = new RishifyDatabase();
