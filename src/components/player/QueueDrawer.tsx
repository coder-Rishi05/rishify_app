import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ListMusic,
  Play,
  Plus,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
import { addTrackToPlaylist, createPlaylist } from '../../lib/db/queries';
import { formatDuration } from '../../lib/format';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { TrackArtwork } from '../track/TrackArtwork';

export function QueueDrawer() {
  const { queueOpen, setQueueOpen } = useUiStore();
  const {
    queue,
    currentIndex,
    currentTrack,
    status,
    unavailableIds,
    autoplayRadio,
    radioSeeding,
    moveQueueItem,
    removeFromQueue,
    clearQueue,
    jumpToQueueIndex,
    setAutoplayRadio,
    playRadio,
  } = usePlayerStore();

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  if (!queueOpen) return null;

  const handleSaveAsPlaylist = async () => {
    if (queue.length === 0) return;
    const name = `Queue · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const id = await createPlaylist(name);
    for (const track of queue) {
      await addTrackToPlaylist(id, track);
    }
    setSavedNotice(`Saved "${name}"`);
    window.setTimeout(() => setSavedNotice(null), 2500);
  };

  const hasQueue = queue.length > 0;

  return (
    <aside
      aria-label="Playback Queue"
      className={`fixed top-0 right-0 z-50 w-full sm:w-96 bg-[var(--bg-elev)]/98 backdrop-blur-xl border-l border-[var(--border)] shadow-2xl flex flex-col ${
        hasQueue
          ? 'bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-[88px]'
          : 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0'
      }`}
    >
      <div className="h-14 px-4 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <ListMusic className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">Queue ({queue.length})</h2>
        </div>
        <div className="flex items-center gap-1.5">
          {queue.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void handleSaveAsPlaylist()}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--text)] cursor-pointer"
                title="Save current queue as a playlist"
              >
                <Plus className="h-3 w-3 text-[var(--accent)]" />
                <span>Save</span>
              </button>
              <button
                type="button"
                onClick={clearQueue}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-rose-500/15 hover:text-rose-300 px-2.5 py-1 text-[11px] text-[var(--text-2)] cursor-pointer"
              >
                Clear
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setQueueOpen(false)}
            aria-label="Close queue"
            className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="px-4 py-2 bg-[var(--accent)]/15 border-b border-[var(--accent)]/30 text-xs text-[var(--accent)]">
          {savedNotice}
        </div>
      )}

      <div className="px-4 py-2.5 border-b border-[var(--border)] bg-white/[0.02] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className={`h-3.5 w-3.5 shrink-0 ${autoplayRadio ? 'text-[var(--accent)]' : 'text-[var(--text-3)]'} ${radioSeeding ? 'animate-pulse' : ''}`} />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[var(--text)] truncate">
              {radioSeeding ? 'Fetching Radio tracks...' : 'Autoplay Radio'}
            </p>
            <p className="text-[10px] text-[var(--text-3)] truncate">
              Never repeats within last 20 plays
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {currentTrack && (
            <button
              type="button"
              onClick={() => void playRadio(currentTrack)}
              disabled={radioSeeding}
              className="rounded-md bg-[var(--surface)] hover:bg-[var(--surface)] px-2 py-1 text-[10px] font-medium text-[var(--accent)] cursor-pointer disabled:opacity-50"
            >
              Seed
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={autoplayRadio}
            aria-label="Toggle autoplay radio continuation"
            onClick={() => setAutoplayRadio(!autoplayRadio)}
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
              autoplayRadio ? 'bg-[var(--accent)]' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-black transition-transform ${
                autoplayRadio ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {queue.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[var(--text-3)] space-y-2">
            <ListMusic className="h-8 w-8 text-[var(--text-3)]" />
            <p className="text-sm text-[var(--text-2)]">Your queue is empty</p>
            <p className="text-xs">Play a track or use Add to Queue from Search or Library.</p>
          </div>
        ) : (
          queue.map((track, idx) => {
            const isCurrent = idx === currentIndex;
            const isUnavailable = Boolean(track.unavailable || unavailableIds[track.id]);

            return (
              <div
                key={`${track.id}-${idx}`}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    moveQueueItem(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`group rounded-xl p-2 flex items-center gap-2.5 border transition-colors ${
                  isCurrent
                    ? 'border-[var(--accent)]/40 bg-[var(--surface-hover)]'
                    : 'border-transparent hover:bg-[var(--surface)]'
                } ${isUnavailable ? 'opacity-45 grayscale' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => void jumpToQueueIndex(idx)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="relative h-10 w-10 rounded-md overflow-hidden bg-[var(--surface)] shrink-0">
                    <TrackArtwork
                      src={track.artwork}
                      alt={track.title}
                      unavailable={isUnavailable}
                      iconClassName="h-4 w-4 text-[var(--text-3)]"
                    />
                    {!isCurrent && (
                      <span className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Play className="h-3.5 w-3.5 text-[var(--text)] fill-current" />
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p
                        className={`text-xs font-medium truncate ${
                          isCurrent ? 'text-[var(--accent)]' : 'text-[var(--text)]'
                        }`}
                      >
                        {track.title}
                      </p>
                      {isUnavailable && (
                        <span className="shrink-0 rounded bg-rose-500/20 px-1 text-[9px] text-rose-300">
                          unavailable
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-2)] truncate">
                      {isCurrent && status === 'playing' ? 'Playing · ' : ''}
                      {track.artist}
                      {track.duration > 0 ? ` · ${formatDuration(track.duration)}` : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveQueueItem(idx, idx - 1)}
                    aria-label={`Move ${track.title} up in queue`}
                    className="p-1 rounded text-[var(--text-3)] hover:text-[var(--text)] disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === queue.length - 1}
                    onClick={() => moveQueueItem(idx, idx + 1)}
                    aria-label={`Move ${track.title} down in queue`}
                    className="p-1 rounded text-[var(--text-3)] hover:text-[var(--text)] disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromQueue(idx)}
                    aria-label={`Remove ${track.title} from queue`}
                    className="p-1 rounded text-[var(--text-3)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
