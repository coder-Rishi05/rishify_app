import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
  PauseCircle,
  RotateCw,
} from 'lucide-react';
import { db } from '../../lib/db/schema';
import { useOfflineStore } from '../../store/offline';
import type { TrackDTO } from '../../types/track';

interface DownloadButtonProps {
  track: TrackDTO;
  compact?: boolean;
}

export function DownloadButton({ track, compact = false }: DownloadButtonProps) {
  const meta = useLiveQuery(() => db.offlineMeta.get(track.id), [track.id]);
  const { startDownload, pauseDownload, removeDownload } = useOfflineStore();

  if (track.kind !== 'song' && track.kind !== 'video') {
    return null;
  }

  const status = meta?.status;
  const pct =
    meta && meta.totalBytes > 0
      ? Math.min(100, Math.round((meta.downloadedBytes / meta.totalBytes) * 100))
      : 0;

  if (status === 'complete') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void removeDownload(track.id);
        }}
        title="Downloaded for offline playback (click to remove)"
        aria-label={`Remove offline download for ${track.title}`}
        className="inline-flex items-center gap-1 p-1.5 rounded-lg text-[var(--accent)] hover:text-rose-400 transition-colors cursor-pointer"
      >
        <CheckCircle2 className="h-4 w-4" />
        {!compact && <span className="text-[10px] font-semibold hidden xl:inline">Offline</span>}
      </button>
    );
  }

  if (status === 'downloading') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          pauseDownload(track.id);
        }}
        title={`Downloading ${pct}% (click to pause)`}
        aria-label={`Pause download for ${track.title}`}
        className="inline-flex items-center gap-1 p-1.5 rounded-lg text-[var(--accent)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
      >
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-[10px] tabular-nums font-medium">{pct}%</span>
      </button>
    );
  }

  if (status === 'partial' || status === 'error') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void startDownload(track);
        }}
        title={`Partial download (${pct}%) — click to resume`}
        aria-label={`Resume download for ${track.title}`}
        className="inline-flex items-center gap-1 p-1.5 rounded-lg text-amber-400 hover:bg-[var(--surface)] transition-colors cursor-pointer"
      >
        {status === 'partial' ? (
          <PauseCircle className="h-4 w-4" />
        ) : (
          <RotateCw className="h-4 w-4" />
        )}
        <span className="text-[10px] tabular-nums font-medium">{pct}%</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void startDownload(track);
      }}
      title="Download for offline"
      aria-label={`Download ${track.title} for offline`}
      className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
    >
      <ArrowDownToLine className="h-4 w-4" />
    </button>
  );
}
