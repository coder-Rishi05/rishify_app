import type { KeyboardEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDown,
  ArrowUp,
  Heart,
  ListPlus,
  ListStart,
  Play,
  Trash2,
  Volume2,
} from 'lucide-react';
import { toggleFavorite } from '../../lib/db/queries';
import { db } from '../../lib/db/schema';
import { formatDuration } from '../../lib/format';
import { useUiStore } from '../../store/ui';
import type { TrackDTO } from '../../types/track';
import { DownloadButton } from './DownloadButton';
import { TrackArtwork } from './TrackArtwork';
import { TrackMenu } from './TrackMenu';

interface TrackRowProps {
  item: TrackDTO;
  index: number;
  isActive?: boolean;
  isPlaying?: boolean;
  onPlay: (item: TrackDTO, index: number) => void;
  onPlayNext?: (item: TrackDTO) => void;
  onEnqueue?: (item: TrackDTO) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemoveFromPlaylist?: () => void;
}

export function TrackRow({
  item,
  index,
  isActive = false,
  isPlaying = false,
  onPlay,
  onPlayNext,
  onEnqueue,
  onMoveUp,
  onMoveDown,
  onRemoveFromPlaylist,
}: TrackRowProps) {
  const isPlayable = item.kind === 'song' || item.kind === 'video';
  const favorite = useLiveQuery(() => db.favorites.get(item.id), [item.id]);
  const offlineMeta = useLiveQuery(() => db.offlineMeta.get(item.id), [item.id]);
  const isOnline = useUiStore((s) => s.isOnline);
  const isFav = Boolean(favorite);
  const isDownloaded = offlineMeta?.status === 'complete';
  const isDimmedOffline = !isOnline && isPlayable && !isDownloaded;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      e.preventDefault();
      onPlay(item, index);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextEl = e.currentTarget.nextElementSibling as HTMLElement | null;
      nextEl?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevEl = e.currentTarget.previousElementSibling as HTMLElement | null;
      prevEl?.focus();
    }
  };

  return (
    <div
      role="option"
      aria-selected={isActive}
      tabIndex={0}
      onClick={() => onPlay(item, index)}
      onKeyDown={handleKeyDown}
      className={`group h-16 px-3 rounded-xl flex items-center gap-3 transition-colors cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
        isActive ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface)]'
      } ${item.unavailable || isDimmedOffline ? 'opacity-45 grayscale' : ''}`}
    >
      {/* Index / Play indicator */}
      <div className="w-7 text-center shrink-0">
        {isActive && isPlaying ? (
          <Volume2 className="h-4 w-4 text-[var(--accent)] mx-auto animate-pulse" />
        ) : (
          <>
            <span
              className={`text-xs tabular-nums group-hover:hidden ${
                isActive ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-3)]'
              }`}
            >
              {index + 1}
            </span>
            <Play className="h-4 w-4 text-[var(--text)] fill-current mx-auto hidden group-hover:block" />
          </>
        )}
      </div>

      {/* Artwork */}
      <div className="h-11 w-11 rounded-md overflow-hidden bg-[var(--surface)] shrink-0 border border-[var(--border)]">
        <TrackArtwork src={item.artwork} alt={item.title} unavailable={item.unavailable} lazy />
      </div>

      {/* Title & Artist */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <p
            className={`text-sm font-medium truncate ${
              item.unavailable
                ? 'text-[var(--text-2)] line-through'
                : isActive
                  ? 'text-[var(--accent)]'
                  : 'text-[var(--text)]'
            }`}
          >
            {item.title}
          </p>
          {item.explicit && (
            <span className="shrink-0 rounded bg-zinc-700/80 px-1 text-[9px] font-bold text-[var(--text)]">
              E
            </span>
          )}
          {item.unavailable && (
            <span className="shrink-0 rounded bg-rose-500/15 border border-rose-500/30 px-1.5 text-[10px] font-medium text-rose-300">
              unavailable
            </span>
          )}
          {isDownloaded && (
            <span className="shrink-0 rounded bg-[var(--accent)]/15 border border-[var(--accent)]/30 px-1.5 text-[10px] font-medium text-[var(--accent)]">
              Downloaded
            </span>
          )}
        </div>
        <p className="text-xs text-[var(--text-2)] truncate">
          {item.artist}
          {item.album ? ` · ${item.album}` : ''}
        </p>
      </div>

      {/* Reorder / Quick Queue / Favorite / Menu Actions */}
      <div
        className="flex items-center gap-1 shrink-0"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {(onMoveUp || onMoveDown) && (
          <div className="hidden sm:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={onMoveUp}
              disabled={!onMoveUp}
              aria-label={`Move ${item.title} up`}
              className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-30 cursor-pointer"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onMoveDown}
              disabled={!onMoveDown}
              aria-label={`Move ${item.title} down`}
              className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-30 cursor-pointer"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {isPlayable && (onPlayNext || onEnqueue) && (
          <div className="hidden md:flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
            {onPlayNext && (
              <button
                type="button"
                onClick={() => onPlayNext(item)}
                title="Play next"
                aria-label={`Play ${item.title} next`}
                className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                <ListStart className="h-4 w-4" />
              </button>
            )}
            {onEnqueue && (
              <button
                type="button"
                onClick={() => onEnqueue(item)}
                title="Add to queue"
                aria-label={`Add ${item.title} to queue`}
                className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                <ListPlus className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {isPlayable && (
          <div className="opacity-80 group-hover:opacity-100 transition-opacity">
            <DownloadButton track={item} compact />
          </div>
        )}

        {isPlayable && (
          <button
            type="button"
            onClick={() => void toggleFavorite(item)}
            aria-label={isFav ? `Remove ${item.title} from Favorites` : `Save ${item.title} to Favorites`}
            aria-pressed={isFav}
            className={`p-1.5 rounded-lg transition-all cursor-pointer ${
              isFav
                ? 'text-[var(--accent)] opacity-100'
                : 'text-[var(--text-3)] hover:text-[var(--text)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
          </button>
        )}

        {onRemoveFromPlaylist && (
          <button
            type="button"
            onClick={onRemoveFromPlaylist}
            title="Remove from playlist"
            aria-label={`Remove ${item.title} from playlist`}
            className="hidden sm:inline-flex p-1.5 rounded-lg text-[var(--text-3)] hover:text-rose-400 hover:bg-[var(--surface)] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-all cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}

        <TrackMenu track={item} onRemoveFromPlaylist={onRemoveFromPlaylist} />
      </div>

      {/* Duration */}
      <span className="text-xs tabular-nums text-[var(--text-3)] w-11 text-right shrink-0">
        {item.duration > 0 ? formatDuration(item.duration) : '—'}
      </span>
    </div>
  );
}
