import { create } from 'zustand';
import type { TrackDTO } from '../types/track';
import { clearAllOfflineDownloads, removeOfflineDownload } from '../lib/db/queries';
import {
  downloadTrackForOffline,
  evictLruToCap,
  getOfflineCapBytes,
  getStorageUsageBytes,
  isStoragePersisted,
  pauseOfflineDownload,
  requestPersistentStorage,
  setOfflineCapBytesStorage,
} from '../lib/offline';

interface OfflineStore {
  capBytes: number;
  offlineBytes: number;
  browserUsage?: number;
  browserQuota?: number;
  persisted: boolean;
  refreshStorage: () => Promise<void>;
  setCapBytes: (bytes: number) => Promise<void>;
  requestPersist: () => Promise<boolean>;
  startDownload: (track: TrackDTO) => Promise<void>;
  pauseDownload: (trackId: string) => void;
  removeDownload: (trackId: string) => Promise<void>;
  clearAll: () => Promise<void>;
}

export const useOfflineStore = create<OfflineStore>((set, get) => ({
  capBytes: getOfflineCapBytes(),
  offlineBytes: 0,
  persisted: false,

  refreshStorage: async () => {
    const [usage, persisted] = await Promise.all([
      getStorageUsageBytes(),
      isStoragePersisted(),
    ]);
    set({
      offlineBytes: usage.offlineBytes,
      browserUsage: usage.browserUsage,
      browserQuota: usage.browserQuota,
      persisted,
    });
  },

  setCapBytes: async (bytes: number) => {
    setOfflineCapBytesStorage(bytes);
    set({ capBytes: bytes });
    await evictLruToCap(bytes);
    await get().refreshStorage();
  },

  requestPersist: async () => {
    const ok = await requestPersistentStorage();
    set({ persisted: ok });
    return ok;
  },

  startDownload: async (track: TrackDTO) => {
    await downloadTrackForOffline(track);
    await get().refreshStorage();
  },

  pauseDownload: (trackId: string) => {
    pauseOfflineDownload(trackId);
  },

  removeDownload: async (trackId: string) => {
    pauseOfflineDownload(trackId);
    await removeOfflineDownload(trackId);
    await get().refreshStorage();
  },

  clearAll: async () => {
    await clearAllOfflineDownloads();
    await get().refreshStorage();
  },
}));
