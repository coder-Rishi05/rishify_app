import type { KeyboardEvent } from 'react';
import { Play } from 'lucide-react';
import { formatDuration } from '../../lib/format';
import type { TrackDTO } from '../../types/track';
import { TrackArtwork } from './TrackArtwork';
import { TrackMenu } from './TrackMenu';

interface TrackCardProps {
  item: TrackDTO;
  isActive?: boolean;
  onSelect: (item: TrackDTO) => void;
}

export function TrackCard({ item, isActive = false, onSelect }: TrackCardProps) {
  const isArtist = item.kind === 'artist';
  const isPlayable = item.kind === 'song' || item.kind === 'video';

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(item);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={handleKeyDown}
      className={`group relative text-left rounded-xl sm:rounded-2xl border p-2.5 sm:p-4 transition-all cursor-pointer min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
        isActive
          ? 'border-[var(--accent)]/60 bg-[var(--surface-hover)]'
          : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)]'
      } ${item.unavailable ? 'opacity-45 grayscale' : ''}`}
    >
      <div
        className={`relative w-full aspect-square overflow-hidden bg-[var(--surface)] mb-2.5 sm:mb-3 ${
          isArtist ? 'rounded-full' : 'rounded-lg'
        }`}
      >
        <TrackArtwork
          src={item.artwork}
          alt={item.title}
          unavailable={item.unavailable}
          lazy
          iconClassName="h-9 w-9 text-[var(--text-3)]"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />

        <span
          aria-hidden="true"
          className="absolute right-2 bottom-2 h-8 w-8 sm:h-10 sm:w-10 sm:right-2.5 sm:bottom-2.5 rounded-full bg-[var(--accent)] text-[var(--on-accent)] flex items-center justify-center shadow-xl opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-all"
        >
          <Play className="h-3.5 w-3.5 sm:h-4 sm:w-4 fill-current ml-0.5" />
        </span>
      </div>

      <div className="flex items-start justify-between gap-1">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className={`text-xs sm:text-sm font-semibold truncate ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--text)]'
              }`}
            >
              {item.title}
            </p>
            {item.explicit && (
              <span className="shrink-0 rounded bg-zinc-700/80 px-1 py-0.2 text-[9px] font-bold text-[var(--text)]">
                E
              </span>
            )}
          </div>

          <p className="text-xs text-[var(--text-2)] truncate mt-0.5">
            {item.unavailable
              ? 'unavailable'
              : isArtist
                ? 'Artist'
                : `${item.artist}${isPlayable && item.duration > 0 ? ` · ${formatDuration(item.duration)}` : ''}`}
          </p>
        </div>

        {isPlayable && (
          <div className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity shrink-0">
            <TrackMenu track={item} />
          </div>
        )}
      </div>
    </div>
  );
}
