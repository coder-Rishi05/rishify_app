import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownToLine,
  ArrowLeft,
  Check,
  Edit3,
  ExternalLink,
  ListPlus,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Shuffle,
  Trash2,
  Youtube,
} from 'lucide-react';
import { TrackArtwork } from '../components/track/TrackArtwork';
import { TrackRow } from '../components/track/TrackRow';
import { api } from '../lib/api';
import {
  addTrackToPlaylist,
  deletePlaylist,
  moveTrackInPlaylist,
  removeTrackFromPlaylist,
  renamePlaylist,
  syncPlaylistTracks,
} from '../lib/db/queries';
import { db } from '../lib/db/schema';
import { formatDuration } from '../lib/format';
import { useOfflineStore } from '../store/offline';
import { usePlayerStore } from '../store/player';

export function Playlist() {
  const { id } = useParams();
  const navigate = useNavigate();
  const playlistId = Number(id);
  const isValidId = Number.isInteger(playlistId) && playlistId > 0;

  const playlist = useLiveQuery(
    () => (isValidId ? db.playlists.get(playlistId) : undefined),
    [playlistId, isValidId],
  );

  const {
    currentTrack,
    status,
    unavailableIds,
    playQueue,
    playNextInQueue,
    enqueue,
    toggleShuffle,
  } = usePlayerStore();
  const { startDownload } = useOfflineStore();

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [quickTrackId, setQuickTrackId] = useState('');
  const [quickTrackTitle, setQuickTrackTitle] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  if (!isValidId || playlist === undefined) {
    return (
      <div className="space-y-4">
        <Link
          to="/library"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Library</span>
        </Link>
        {playlist === undefined && isValidId ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--text-2)]">
            Loading playlist or playlist not found...
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-sm text-[var(--text-2)]">
            Playlist not found.
          </div>
        )}
      </div>
    );
  }

  const totalSeconds = playlist.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  const isPlaying = status === 'playing';
  const coverArt = playlist.tracks.find(
    (t) => t.artwork && !t.unavailable && !unavailableIds[t.id],
  )?.artwork;

  const handleRename = async (e: FormEvent) => {
    e.preventDefault();
    if (draftName.trim()) {
      await renamePlaylist(playlistId, draftName.trim());
    }
    setEditingName(false);
  };

  const handleAddById = async (e: FormEvent) => {
    e.preventDefault();
    const vid = quickTrackId.trim();
    if (!vid) return;
    await addTrackToPlaylist(playlistId, {
      id: vid,
      title: quickTrackTitle.trim() || `Track ${vid}`,
      artist: 'YouTube Stream',
      artistId: 'manual',
      artwork: `https://i.ytimg.com/vi/${encodeURIComponent(vid)}/hqdefault.jpg`,
      duration: 0,
      kind: 'song',
      unavailable: Boolean(unavailableIds[vid]),
    });
    setQuickTrackId('');
    setQuickTrackTitle('');
  };

  const handleDelete = async () => {
    await deletePlaylist(playlistId);
    navigate('/library');
  };

  const handleSyncFromYouTube = async () => {
    if (!playlist.sourcePlaylistId || syncing) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const data = await api.importPlaylist(playlist.sourceUrl || playlist.sourcePlaylistId);
      const added = await syncPlaylistTracks(playlistId, data.tracks);
      setSyncMessage(
        added > 0
          ? `Added ${added} new ${added === 1 ? 'track' : 'tracks'} from YouTube.`
          : 'Already up to date with YouTube.',
      );
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Failed to sync playlist.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      <Link
        to="/library"
        className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] hover:text-[var(--text)]"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Library</span>
      </Link>

      {/* Playlist Header */}
      <section className="rounded-2xl border border-[var(--border)] bg-gradient-to-br from-[var(--surface)] to-[var(--bg-elev)] p-6 flex flex-col sm:flex-row gap-6 items-start sm:items-end">
        <div className="h-36 w-36 rounded-xl overflow-hidden bg-[var(--surface)] border border-[var(--border)] shrink-0 flex items-center justify-center">
          <TrackArtwork
            src={coverArt}
            alt={playlist.name}
            iconClassName="h-12 w-12 text-[var(--text-3)]"
          />
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {playlist.source === 'youtube' ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest text-red-400">
                <Youtube className="h-3.5 w-3.5" />
                <span>YouTube Playlist</span>
              </span>
            ) : (
              <span className="text-[11px] font-semibold uppercase tracking-widest text-[var(--accent)]">
                Local Playlist
              </span>
            )}
            {playlist.sourceUrl && (
              <a
                href={playlist.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[var(--text-2)] hover:text-[var(--text)] transition-colors"
              >
                <span>Open on YouTube</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {editingName ? (
            <form onSubmit={handleRename} className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="min-w-0 flex-1 rounded-xl bg-[var(--bg-base)] border border-[var(--border)] px-3 py-1.5 text-xl font-bold text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                aria-label="Save playlist name"
                className="p-2 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] cursor-pointer"
              >
                <Check className="h-4 w-4" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-[var(--text)] truncate">
                {playlist.name}
              </h1>
              <button
                type="button"
                aria-label="Rename playlist"
                onClick={() => {
                  setDraftName(playlist.name);
                  setEditingName(true);
                }}
                className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
              >
                <Edit3 className="h-4 w-4" />
              </button>
            </div>
          )}

          {playlist.description && (
            <p className="text-xs text-[var(--text-2)]">{playlist.description}</p>
          )}

          <p className="text-xs text-[var(--text-2)]">
            {playlist.tracks.length} {playlist.tracks.length === 1 ? 'track' : 'tracks'}
            {totalSeconds > 0 ? ` · ${formatDuration(totalSeconds)}` : ''}
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => void playQueue(playlist.tracks, 0)}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-[var(--on-accent)] font-semibold text-xs px-5 py-2 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Play</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => {
                toggleShuffle();
                void playQueue(playlist.tracks, 0);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] disabled:opacity-40 text-xs text-[var(--text)] px-4 py-2 cursor-pointer"
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span>Shuffle</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => {
                for (const t of playlist.tracks) enqueue(t);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] disabled:opacity-40 text-xs text-[var(--text)] px-4 py-2 cursor-pointer"
            >
              <ListPlus className="h-3.5 w-3.5" />
              <span>Queue All</span>
            </button>

            <button
              type="button"
              disabled={playlist.tracks.length === 0}
              onClick={() => {
                for (const t of playlist.tracks) {
                  if (!t.unavailable && !unavailableIds[t.id]) {
                    void startDownload(t);
                  }
                }
              }}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] disabled:opacity-40 text-xs text-[var(--text)] px-4 py-2 cursor-pointer"
            >
              <ArrowDownToLine className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Download All</span>
            </button>

            {playlist.sourcePlaylistId && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleSyncFromYouTube()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] disabled:opacity-50 text-xs text-[var(--text)] px-3.5 py-2 cursor-pointer"
              >
                {syncing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)]" />
                )}
                <span>{syncing ? 'Syncing...' : 'Sync New Tracks'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-300 px-3.5 py-2 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>

          {syncMessage && (
            <p className="text-xs text-[var(--accent)] pt-1">{syncMessage}</p>
          )}
        </div>
      </section>

      {/* Tracks */}
      {playlist.tracks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-8 text-center space-y-2">
          <p className="text-sm text-[var(--text-2)]">This playlist has no tracks yet.</p>
          <p className="text-xs text-[var(--text-3)]">
            Use the menu on any Search result or add a track by video ID below.
          </p>
        </div>
      ) : (
        <div role="listbox" aria-label="Playlist tracks" className="space-y-0.5">
          {playlist.tracks.map((track, idx) => {
            const resolvedTrack = unavailableIds[track.id]
              ? { ...track, unavailable: true }
              : track;
            return (
              <TrackRow
                key={`${track.id}-${idx}`}
                item={resolvedTrack}
                index={idx}
                isActive={currentTrack?.id === track.id}
                isPlaying={isPlaying}
                onPlay={(_t, i) => void playQueue(playlist.tracks, i)}
                onPlayNext={playNextInQueue}
                onEnqueue={enqueue}
                onMoveUp={
                  idx > 0
                    ? () => void moveTrackInPlaylist(playlistId, idx, idx - 1)
                    : undefined
                }
                onMoveDown={
                  idx < playlist.tracks.length - 1
                    ? () => void moveTrackInPlaylist(playlistId, idx, idx + 1)
                    : undefined
                }
                onRemoveFromPlaylist={() => void removeTrackFromPlaylist(playlistId, idx)}
              />
            );
          })}
        </div>
      )}

      {/* Quick Add by Video ID */}
      <form
        onSubmit={handleAddById}
        className="rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 flex flex-wrap items-center gap-2.5"
      >
        <span className="text-xs text-[var(--text-2)] mr-1">Add by ID:</span>
        <input
          id="playlist-add-video-id"
          name="videoId"
          type="text"
          value={quickTrackId}
          onChange={(e) => setQuickTrackId(e.target.value)}
          placeholder="Video ID (e.g. dQw4w9WgXcQ)"
          className="rounded-lg bg-[var(--bg-base)] border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] w-48"
        />
        <input
          id="playlist-add-title"
          name="title"
          type="text"
          value={quickTrackTitle}
          onChange={(e) => setQuickTrackTitle(e.target.value)}
          placeholder="Optional title"
          className="rounded-lg bg-[var(--bg-base)] border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] w-44"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-3 py-1.5 text-xs font-medium text-[var(--text)] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Add Snapshot</span>
        </button>
      </form>
    </div>
  );
}
