import type { TrackDTO } from '../types/track';
import { api, ApiError } from './api';
import { removeOfflineDownload, sanitizeSnapshot } from './db/queries';
import { db } from './db/schema';
import { getOnDeviceExtractor } from './nativeExtractor';

export const DEFAULT_OFFLINE_CAP_BYTES = 8 * 1024 * 1024 * 1024; // 8 GiB
export const DEFAULT_DOWNLOAD_FOLDER = 'Songs';
const OFFLINE_CAP_KEY = 'rishify_offline_cap_bytes_v1';
const DOWNLOAD_FOLDER_KEY = 'rishify_download_folder_v1';

export function getDownloadFolder(): string {
  try {
    const raw = localStorage.getItem(DOWNLOAD_FOLDER_KEY)?.trim();
    return raw || DEFAULT_DOWNLOAD_FOLDER;
  } catch {
    return DEFAULT_DOWNLOAD_FOLDER;
  }
}

export function setDownloadFolder(folder: string): string {
  const cleaned = folder.trim() || DEFAULT_DOWNLOAD_FOLDER;
  try {
    localStorage.setItem(DOWNLOAD_FOLDER_KEY, cleaned);
  } catch {
    // ignore storage errors
  }
  return cleaned;
}
const CHUNK_SIZE = 262_144; // 256 KiB per Range request (matches Worker safe span)

const activeControllers = new Map<string, AbortController>();

export function getOfflineCapBytes(): number {
  try {
    const raw = localStorage.getItem(OFFLINE_CAP_KEY);
    if (!raw) return DEFAULT_OFFLINE_CAP_BYTES;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_OFFLINE_CAP_BYTES;
  } catch {
    return DEFAULT_OFFLINE_CAP_BYTES;
  }
}

export function setOfflineCapBytesStorage(bytes: number): void {
  try {
    localStorage.setItem(OFFLINE_CAP_KEY, String(Math.max(1024 * 1024, Math.floor(bytes))));
  } catch {
    // ignore storage errors
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
    return false;
  }
  try {
    const already = await navigator.storage.persisted();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function isStoragePersisted(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
    return false;
  }
  try {
    return await navigator.storage.persisted();
  } catch {
    return false;
  }
}

export async function getStorageUsageBytes(): Promise<{
  offlineBytes: number;
  browserUsage?: number;
  browserQuota?: number;
}> {
  const blobs = await db.offlineBlobs.toArray();
  const chunks = await db.offlineChunks.toArray();
  let offlineBytes = 0;
  for (const b of blobs) offlineBytes += b.size;
  for (const c of chunks) offlineBytes += c.data.byteLength;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return {
        offlineBytes,
        browserUsage: est.usage,
        browserQuota: est.quota,
      };
    } catch {
      // ignore
    }
  }
  return { offlineBytes };
}

/**
 * Evicts least-recently-accessed completed offline downloads until total stored bytes
 * fit within capBytes.
 */
export async function evictLruToCap(
  capBytes = getOfflineCapBytes(),
  protectTrackId?: string,
): Promise<string[]> {
  const metas = await db.offlineMeta.where('status').equals('complete').sortBy('lastAccessedAt');
  const blobs = await db.offlineBlobs.toArray();
  const sizeById = new Map<string, number>();
  let totalBytes = 0;

  for (const b of blobs) {
    sizeById.set(b.trackId, b.size);
    totalBytes += b.size;
  }

  const evicted: string[] = [];
  for (const meta of metas) {
    if (totalBytes <= capBytes) break;
    if (meta.trackId === protectTrackId) continue;

    const size = sizeById.get(meta.trackId) ?? meta.totalBytes ?? 0;
    await removeOfflineDownload(meta.trackId);
    totalBytes = Math.max(0, totalBytes - size);
    evicted.push(meta.trackId);
  }

  // If still over cap and only protected track remains, keep it if <= capBytes;
  // if user lowered cap below single track size and nothing else left, leave as-is or evict.
  if (totalBytes > capBytes && protectTrackId) {
    const protectedSize = sizeById.get(protectTrackId) ?? 0;
    if (protectedSize > capBytes) {
      await removeOfflineDownload(protectTrackId);
      evicted.push(protectTrackId);
    }
  }

  return evicted;
}

function parseContentRange(header: string | null): {
  start: number;
  end: number;
  total: number;
} | null {
  if (!header) return null;
  const match = header.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === '*' ? 0 : Number(match[3]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { start, end, total };
}

export function isDownloadingTrack(trackId: string): boolean {
  return activeControllers.has(trackId);
}

export function pauseOfflineDownload(trackId: string): void {
  const controller = activeControllers.get(trackId);
  if (controller) {
    controller.abort('paused');
  }
}

function buildAudioFileName(track: TrackDTO, mime: string): string {
  const base = `${track.artist ? `${track.artist} - ` : ''}${track.title}`
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || track.id;
  const lower = mime.toLowerCase();
  const ext = lower.includes('webm')
    ? 'webm'
    : lower.includes('ogg')
      ? 'ogg'
      : lower.includes('mpeg') || lower.includes('mp3')
        ? 'mp3'
        : 'm4a';
  return `${base}.${ext}`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

/**
 * Exports a downloaded audio Blob to the user's local Downloads/Rishify folder
 * (Android MediaStore/Downloads, Electron Downloads/Rishify, or browser file download).
 */
export async function saveBlobToLocalDownloads(track: TrackDTO, blob: Blob, mime: string): Promise<string | null> {
  const fileName = buildAudioFileName(track, mime);
  const local = getOnDeviceExtractor();
  if (local?.saveToDownloads) {
    const base64 = await blobToBase64(blob);
    const folder = getDownloadFolder();
    const res = await local.saveToDownloads({ fileName, mime, base64, folder });
    return res.path;
  }

  if (typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
    return fileName;
  }
  return null;
}

/**
 * Downloads (or resumes a partial download of) a track via Range requests into IndexedDB,
 * saves a copy to local device Downloads, and enforces the LRU size cap.
 */
export async function downloadTrackForOffline(track: TrackDTO): Promise<void> {
  if (activeControllers.has(track.id)) return;
  if (track.kind !== 'song' && track.kind !== 'video') return;

  const existingBlob = await db.offlineBlobs.get(track.id);
  if (existingBlob) {
    await db.offlineMeta.update(track.id, { lastAccessedAt: Date.now(), status: 'complete' });
    await saveBlobToLocalDownloads(track, existingBlob.blob, existingBlob.mime).catch(() => undefined);
    return;
  }

  const controller = new AbortController();
  activeControllers.set(track.id, controller);

  const snap = sanitizeSnapshot({ ...track, unavailable: false });
  const now = Date.now();

  void requestPersistentStorage();

  try {
    let existingMeta = await db.offlineMeta.get(track.id);
    let existingChunks = await db.offlineChunks.where('trackId').equals(track.id).sortBy('offset');

    // Compute contiguous downloaded offset from persisted chunks
    let offset = 0;
    for (const chunk of existingChunks) {
      if (chunk.offset === offset) {
        offset += chunk.data.byteLength;
      } else {
        break;
      }
    }

    let resolved = await api.resolveStream(track.id, 'audio');
    let streamUrl = resolved.streamUrl;
    let mime = resolved.mime || existingMeta?.mime || 'audio/mp4';
    let totalBytes = existingMeta?.totalBytes || 0;
    let streamRefreshCount = 0;

    await db.offlineMeta.put({
      trackId: track.id,
      track: snap,
      mime,
      totalBytes,
      downloadedBytes: offset,
      status: 'downloading',
      lastAccessedAt: now,
      createdAt: existingMeta?.createdAt ?? now,
      updatedAt: now,
    });

    while (!controller.signal.aborted) {
      const rangeEnd = offset + CHUNK_SIZE - 1;
      const res = await fetch(streamUrl, {
        headers: {
          Range: `bytes=${offset}-${rangeEnd}`,
        },
        signal: controller.signal,
      });

      if ((res.status === 403 || res.status === 410) && streamRefreshCount < 2) {
        streamRefreshCount += 1;
        resolved = await api.resolveStream(track.id, 'audio', {
          fresh: true,
          preferMuxed: true,
        });
        streamUrl = resolved.streamUrl;
        continue;
      }

      if (res.status === 416 && totalBytes > 0 && offset >= totalBytes) {
        break;
      }

      if (!res.ok && res.status !== 206) {
        throw new ApiError(res.status, `Stream chunk failed (${res.status})`);
      }

      const contentRange = parseContentRange(res.headers.get('Content-Range'));
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0) break;

      const chunkTotal = contentRange?.total || 0;

      // If resuming and upstream format size changed (e.g. different client/itag), restart cleanly
      if (offset > 0 && totalBytes > 0 && chunkTotal > 0 && chunkTotal !== totalBytes) {
        await db.offlineChunks.where('trackId').equals(track.id).delete();
        offset = 0;
        totalBytes = 0;
        continue;
      }

      if (chunkTotal > 0) {
        totalBytes = chunkTotal;
      }

      const chunkStart = contentRange ? contentRange.start : offset;
      await db.offlineChunks.put({
        id: `${track.id}:${chunkStart}`,
        trackId: track.id,
        offset: chunkStart,
        data: buf,
      });

      offset = chunkStart + buf.byteLength;
      await db.offlineMeta.update(track.id, {
        mime,
        totalBytes,
        downloadedBytes: offset,
        status: 'downloading',
        errorMessage: undefined,
        updatedAt: Date.now(),
      });

      if (res.status === 200) {
        totalBytes = offset;
        break;
      }
      if (totalBytes > 0 && offset >= totalBytes) {
        break;
      }
      if (buf.byteLength < CHUNK_SIZE && totalBytes === 0) {
        totalBytes = offset;
        break;
      }
    }

    if (controller.signal.aborted) {
      await db.offlineMeta.update(track.id, {
        status: offset > 0 ? 'partial' : 'error',
        downloadedBytes: offset,
        updatedAt: Date.now(),
      });
      return;
    }

    // Assemble ordered chunks into a single Blob
    const allChunks = await db.offlineChunks.where('trackId').equals(track.id).sortBy('offset');
    const blob = new Blob(
      allChunks.map((c) => c.data),
      { type: mime },
    );

    const completeNow = Date.now();
    await db.transaction('rw', db.offlineBlobs, db.offlineChunks, db.offlineMeta, async () => {
      await db.offlineBlobs.put({
        trackId: track.id,
        mime,
        size: blob.size,
        blob,
        createdAt: completeNow,
      });
      await db.offlineChunks.where('trackId').equals(track.id).delete();
      await db.offlineMeta.put({
        trackId: track.id,
        track: snap,
        mime,
        totalBytes: blob.size,
        downloadedBytes: blob.size,
        status: 'complete',
        lastAccessedAt: completeNow,
        createdAt: existingMeta?.createdAt ?? completeNow,
        updatedAt: completeNow,
      });
    });

    await saveBlobToLocalDownloads(track, blob, mime).catch(() => undefined);
    await evictLruToCap(getOfflineCapBytes(), track.id);
  } catch (err) {
    const currentMeta = await db.offlineMeta.get(track.id);
    const downloaded = currentMeta?.downloadedBytes ?? 0;

    if (controller.signal.aborted) {
      await db.offlineMeta.update(track.id, {
        status: downloaded > 0 ? 'partial' : 'error',
        updatedAt: Date.now(),
      });
      return;
    }

    await db.offlineMeta.update(track.id, {
      status: downloaded > 0 ? 'partial' : 'error',
      errorMessage: err instanceof Error ? err.message : 'Download failed',
      updatedAt: Date.now(),
    });
  } finally {
    activeControllers.delete(track.id);
  }
}
