import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDownToLine,
  Ban,
  Check,
  Film,
  Heart,
  ListMusic,
  ListPlus,
  ListStart,
  MoreHorizontal,
  PauseCircle,
  Plus,
  Radio,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  addTrackToPlaylist,
  createPlaylist,
  toggleFavorite,
} from '../../lib/db/queries';
import { db } from '../../lib/db/schema';
import { shareTrack } from '../../lib/share';
import { useOfflineStore } from '../../store/offline';
import { usePlayerStore } from '../../store/player';
import type { TrackDTO } from '../../types/track';

interface TrackMenuProps {
  track: TrackDTO;
  onRemoveFromPlaylist?: () => void;
}

export function TrackMenu({ track, onRemoveFromPlaylist }: TrackMenuProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { playNextInQueue, enqueue, playRadio, unavailableIds, setTrackUnavailable } =
    usePlayerStore();
  const { startDownload, pauseDownload, removeDownload } = useOfflineStore();
  const isPlayable = track.kind === 'song' || track.kind === 'video';
  const isUnavailable = Boolean(track.unavailable || unavailableIds[track.id]);

  const playlists = useLiveQuery(
    () => db.playlists.orderBy('updatedAt').reverse().toArray(),
    [],
  );
  const favorite = useLiveQuery(() => db.favorites.get(track.id), [track.id]);
  const offlineMeta = useLiveQuery(() => db.offlineMeta.get(track.id), [track.id]);
  const isFav = Boolean(favorite);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
        setShowPlaylists(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setShowPlaylists(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const flashAndClose = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback(null);
      setOpen(false);
      setShowPlaylists(false);
    }, 650);
  };

  const handleCreateAndAdd = async (e: FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    const id = await createPlaylist(name);
    await addTrackToPlaylist(id, track);
    setNewPlaylistName('');
    flashAndClose(`Added to ${name}`);
  };

  return (
    <div
      ref={menuRef}
      className="relative"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`More actions for ${track.title}`}
        aria-expanded={open}
        className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1.5 z-50 w-60 rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] shadow-2xl py-1.5 text-xs text-[var(--text)]"
        >
          {feedback ? (
            <div className="px-3 py-2.5 flex items-center gap-2 text-[var(--accent)] font-medium">
              <Check className="h-3.5 w-3.5" />
              <span>{feedback}</span>
            </div>
          ) : (
            <>
              {isPlayable && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      playNextInQueue(track);
                      flashAndClose('Playing next');
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <ListStart className="h-3.5 w-3.5 text-[var(--text-2)]" />
                    <span>Play next</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      enqueue(track);
                      flashAndClose('Added to queue');
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <ListPlus className="h-3.5 w-3.5 text-[var(--text-2)]" />
                    <span>Add to queue</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void playRadio(track);
                      flashAndClose('Starting Radio');
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Radio className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>Start Radio</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      navigate(`/video/${encodeURIComponent(track.id)}`);
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
                  >
                    <Film className="h-3.5 w-3.5 text-[var(--text-2)]" />
                    <span>Watch video</span>
                  </button>
                </>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  const next = await toggleFavorite(track);
                  flashAndClose(next ? 'Added to Favorites' : 'Removed from Favorites');
                }}
                className="w-full px-3 py-2 text-left hover:bg-[var(--surface)] flex items-center gap-2.5 cursor-pointer"
              >
                <Heart
                  className={`h-3.5 w-3.5 ${
                    isFav ? 'text-[var(--accent)] fill-current' : 'text-[var(--text-2)]'
                  }`}
                />
                <span>{isFav ? 'Remove from Favorites' : 'Save to Favorites'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={async () => {
                  const res = await shareTrack(track);
                  if (res === 'cancelled') {
                    setOpen(false);
                    return;
                  }
                  flashAndClose(res === 'copied' ? 'Link copied!' : 'Shared!');
                }}
                className="w-full px-3 py-2 text-left hover:bg-[var(--surface)] flex items-center gap-2.5 cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5 text-[var(--text-2)]" />
                <span>Share song</span>
              </button>

              {isPlayable && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    if (offlineMeta?.status === 'downloading') {
                      pauseDownload(track.id);
                      flashAndClose('Paused download');
                    } else if (offlineMeta?.status === 'complete') {
                      await removeDownload(track.id);
                      flashAndClose('Removed offline file');
                    } else {
                      void startDownload(track);
                      flashAndClose(
                        offlineMeta?.status === 'partial'
                          ? 'Resuming download'
                          : 'Downloading offline',
                      );
                    }
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[var(--surface)] flex items-center gap-2.5 cursor-pointer"
                >
                  {offlineMeta?.status === 'downloading' ? (
                    <>
                      <PauseCircle className="h-3.5 w-3.5 text-amber-400" />
                      <span>Pause download</span>
                    </>
                  ) : offlineMeta?.status === 'complete' ? (
                    <>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                      <span>Remove offline copy</span>
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>
                        {offlineMeta?.status === 'partial'
                          ? 'Resume offline download'
                          : 'Download offline'}
                      </span>
                    </>
                  )}
                </button>
              )}

              {isPlayable && (
                <div className="border-t border-[var(--border)] my-1 pt-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setShowPlaylists((v) => !v)}
                    className="w-full px-3 py-2 text-left hover:bg-[var(--surface)] flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <ListMusic className="h-3.5 w-3.5 text-[var(--text-2)]" />
                      <span>Add to playlist</span>
                    </span>
                    <span className="text-[10px] text-[var(--text-3)]">{showPlaylists ? '−' : '+'}</span>
                  </button>

                  {showPlaylists && (
                    <div className="px-2 pb-1.5 space-y-1 max-h-52 overflow-y-auto">
                      {(!playlists || playlists.length === 0) && (
                        <p className="px-2 py-1 text-[11px] text-[var(--text-3)]">
                          Create your first playlist below
                        </p>
                      )}
                      {playlists?.map((pl) => {
                        const alreadyIn = pl.tracks.some((t) => t.id === track.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={async () => {
                              if (pl.id === undefined) return;
                              const { added } = await addTrackToPlaylist(pl.id, track);
                              flashAndClose(added ? `Added to ${pl.name}` : `Already in ${pl.name}`);
                            }}
                            className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-[var(--surface-hover)] flex items-center justify-between gap-2 text-[var(--text)] cursor-pointer"
                          >
                            <span className="truncate">{pl.name}</span>
                            {alreadyIn ? (
                              <Check className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                            ) : (
                              <Plus className="h-3 w-3 text-[var(--text-3)] shrink-0" />
                            )}
                          </button>
                        );
                      })}

                      <form onSubmit={handleCreateAndAdd} className="flex items-center gap-1 pt-1">
                        <input
                          type="text"
                          value={newPlaylistName}
                          onChange={(e) => setNewPlaylistName(e.target.value)}
                          placeholder="New playlist..."
                          className="flex-1 min-w-0 rounded-lg bg-[var(--bg-base)] border border-[var(--border)] px-2 py-1 text-[11px] text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
                        />
                        <button
                          type="submit"
                          aria-label="Create playlist and add track"
                          className="p-1 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)] cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}

              {onRemoveFromPlaylist && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onRemoveFromPlaylist();
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-rose-500/15 text-rose-300 flex items-center gap-2.5 cursor-pointer border-t border-[var(--border)] mt-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove from playlist</span>
                </button>
              )}

              {isUnavailable && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTrackUnavailable(track, false);
                    flashAndClose('Cleared unavailable flag');
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-[var(--surface)] text-amber-300 flex items-center gap-2.5 cursor-pointer border-t border-[var(--border)] mt-1"
                >
                  <Ban className="h-3.5 w-3.5" />
                  <span>Retry track availability</span>
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
