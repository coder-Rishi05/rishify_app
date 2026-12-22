import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Loader2,
  Play,
  RefreshCw,
  Shuffle,
} from 'lucide-react';
import { TrackArtwork } from '../components/track/TrackArtwork';
import { TrackRow } from '../components/track/TrackRow';
import { api, type PlaylistImportResponse } from '../lib/api';
import { importYouTubePlaylist } from '../lib/db/queries';
import { db } from '../lib/db/schema';
import { formatDuration } from '../lib/format';
import { usePlayerStore } from '../store/player';
import type { TrackDTO } from '../types/track';

export function CatalogPlaylist() {
  const { playlistId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const decodedId = decodeURIComponent(playlistId).trim();
  const kind = searchParams.get('kind') === 'album' ? 'album' : 'playlist';
  const fallbackTitle = searchParams.get('title') || (kind === 'album' ? 'Album' : 'Playlist');

  const [data, setData] = useState<PlaylistImportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const {
    currentTrack,
    status,
    unavailableIds,
    playQueue,
    playShuffled,
    playNextInQueue,
    enqueue,
  } = usePlayerStore();

  const existingSaved = useLiveQuery(
    async () => {
      if (!decodedId) return undefined;
      return db.playlists.filter((p) => p.sourcePlaylistId === decodedId).first();
    },
    [decodedId],
  );

  const load = useCallback(async () => {
    if (!decodedId) {
      setError('Invalid playlist ID.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.importPlaylist(decodedId);
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load tracks for this playlist. Try again in a moment.',
      );
    } finally {
      setLoading(false);
    }
  }, [decodedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const tracks: TrackDTO[] = data?.tracks ?? [];
  const totalSeconds = tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  const isPlaying = status === 'playing';
  const title = data?.title || fallbackTitle;
  const author = data?.author || (kind === 'album' ? 'Album' : 'YouTube Music');
  const coverArt =
    data?.artwork ||
    tracks.find((t) => t.artwork && !t.unavailable && !unavailableIds[t.id])?.artwork;

  const handleSaveToLibrary = async () => {
    if (!data || saving) return;
    if (existingSaved?.id) {
      navigate(`/playlist/${existingSaved.id}`);
      return;
    }
    setSaving(true);
    try {
      const id = await importYouTubePlaylist({
        name: data.title || fallbackTitle,
        description: data.description,
        sourcePlaylistId: data.id || decodedId,
        sourceUrl:
          data.sourceUrl || `https://www.youtube.com/playlist?list=${encodeURIComponent(decodedId)}`,
        tracks: data.tracks,
      });
      navigate(`/playlist/${id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1.5 text-xs text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back</span>
      </button>

      {/* Spotify-style Header */}
      <section className="rounded-2xl border border-[var(--border)] bg-gradient-to-br from-[var(--surface)] to-[var(--bg-elev)] p-5 sm:p-6 flex flex-col sm:flex-row gap-5 sm:gap-6 items-start sm:items-end">
        <div className="h-32 w-32 sm:h-40 sm:w-40 rounded-xl overflow-hidden bg-[var(--surface)] border border-[var(--border)] shrink-0 shadow-lg flex items-center justify-center">
          <TrackArtwork
            src={coverArt}
            alt={title}
            iconClassName="h-12 w-12 text-[var(--text-3)]"
          />
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-2)]">
            {kind === 'album' ? 'Album' : 'Playlist'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[var(--text)] tracking-tight break-words">
            {title}
          </h1>
          <p className="text-xs text-[var(--text-2)]">
            {author}
            {!loading && tracks.length > 0 && (
              <>
                {' '}· {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
                {totalSeconds > 0 ? ` · ${formatDuration(totalSeconds)}` : ''}
              </>
            )}
          </p>

          {!loading && tracks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => void playQueue(tracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Play</span>
              </button>

              <button
                type="button"
                onClick={() => void playShuffled(tracks)}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-elev)] transition-colors cursor-pointer"
              >
                <Shuffle className="h-4 w-4" />
                <span>Shuffle</span>
              </button>

              <button
                type="button"
                onClick={() => void handleSaveToLibrary()}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-elev)] transition-colors cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : existingSaved ? (
                  <BookmarkCheck className="h-4 w-4 text-[var(--accent)]" />
                ) : (
                  <BookmarkPlus className="h-4 w-4" />
                )}
                <span>{existingSaved ? 'Saved in Library' : 'Save to Library'}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Tracklist */}
      {loading ? (
        <div className="space-y-1.5" aria-busy="true" aria-label="Loading playlist tracks">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-16 px-3 rounded-xl flex items-center gap-3 animate-pulse">
              <div className="w-7 h-3 rounded bg-[var(--surface)] shrink-0" />
              <div className="h-11 w-11 rounded-md bg-[var(--surface)] shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-48 max-w-[60%] rounded bg-[var(--surface)]" />
                <div className="h-3 w-32 max-w-[40%] rounded bg-[var(--surface)]" />
              </div>
              <div className="w-10 h-3 rounded bg-[var(--surface)] shrink-0" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-3 text-center">
          <p className="text-sm text-[var(--text)] font-medium">Couldn&apos;t load tracks</p>
          <p className="text-xs text-[var(--text-2)]">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-elev)] px-4 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : tracks.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-2)]">
          No playable individual tracks found in this {kind}.
        </div>
      ) : (
        <div className="space-y-0.5">
          {tracks.map((track, idx) => (
            <TrackRow
              key={`${track.id}-${idx}`}
              item={track}
              index={idx}
              isActive={currentTrack?.id === track.id}
              isPlaying={isPlaying}
              onPlay={() => void playQueue(tracks, idx)}
              onPlayNext={() => playNextInQueue(track)}
              onEnqueue={() => enqueue(track)}
            />
          ))}
          {data?.truncated && (
            <p className="pt-3 text-center text-xs text-[var(--text-3)]">
              Showing first {tracks.length} tracks of this {kind}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
