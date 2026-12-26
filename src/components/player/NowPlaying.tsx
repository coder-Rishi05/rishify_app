import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Disc3,
  Film,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { LyricsResponse } from '../../lib/api';
import { addTrackToPlaylist, createPlaylist, toggleFavorite } from '../../lib/db/queries';
import { db } from '../../lib/db/schema';
import { formatDuration } from '../../lib/format';
import { fetchLyricsCached, findActiveLyricIndex } from '../../lib/lyrics';
import { shareTrack } from '../../lib/share';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { DownloadButton } from '../track/DownloadButton';
import { TrackArtwork } from '../track/TrackArtwork';
import { SeekBar } from './SeekBar';

export function NowPlaying() {
  const navigate = useNavigate();
  const { nowPlayingOpen, setNowPlayingOpen, toggleEqOpen, toggleQueueOpen } = useUiStore();
  const {
    queue,
    currentTrack,
    status,
    currentTime,
    duration,
    buffered,
    activeClient,
    activeItag,
    radioSeeding,
    sessionListenedSec,
    sessionThresholdSec,
    sessionScrobbled,
    shuffle,
    repeat,
    togglePlay,
    next,
    prev,
    seek,
    playRadio,
    toggleShuffle,
    cycleRepeat,
  } = usePlayerStore();

  const favRecord = useLiveQuery(
    () => (currentTrack ? db.favorites.get(currentTrack.id) : undefined),
    [currentTrack?.id],
  );
  const isFav = Boolean(favRecord);
  const isBusy = status === 'resolving' || status === 'loading';
  const isPlaying = status === 'playing';

  const [lyrics, setLyrics] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [customSearchOpen, setCustomSearchOpen] = useState(false);
  const [queryTitle, setQueryTitle] = useState('');
  const [queryArtist, setQueryArtist] = useState('');
  const [userScrolled, setUserScrolled] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [plFeedback, setPlFeedback] = useState<string | null>(null);

  const playlists = useLiveQuery(
    () => db.playlists.orderBy('updatedAt').reverse().toArray(),
    [],
  );

  const handleQuickAddToPlaylist = async (plId: number, plName: string) => {
    if (!currentTrack) return;
    const { added } = await addTrackToPlaylist(plId, currentTrack);
    setPlFeedback(added ? `Added to ${plName}` : `Already in ${plName}`);
    window.setTimeout(() => {
      setPlFeedback(null);
      setPlaylistPickerOpen(false);
    }, 900);
  };

  const handleCreatePlaylistAndAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentTrack || !newPlName.trim()) return;
    const name = newPlName.trim();
    const id = await createPlaylist(name);
    await addTrackToPlaylist(id, currentTrack);
    setNewPlName('');
    setPlFeedback(`Added to ${name}`);
    window.setTimeout(() => {
      setPlFeedback(null);
      setPlaylistPickerOpen(false);
    }, 900);
  };

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) {
        window.clearTimeout(shareTimerRef.current);
      }
    };
  }, []);

  const handleShare = async () => {
    if (!currentTrack) return;
    const result = await shareTrack(currentTrack);
    if (result === 'cancelled') return;
    setShareFeedback(result === 'copied' ? 'Copied!' : 'Shared!');
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
    }
    shareTimerRef.current = window.setTimeout(() => setShareFeedback(null), 1800);
  };

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const userScrollTimerRef = useRef<number | null>(null);
  const lastAutoScrolledIdxRef = useRef<number>(-1);

  const hasQueue = queue.length > 0;

  useEffect(() => {
    if (!currentTrack) {
      setLyrics(null);
      setErrorMsg(null);
      return;
    }

    setQueryTitle(currentTrack.title);
    setQueryArtist(currentTrack.artist);
    setCustomSearchOpen(false);
    setUserScrolled(false);
    lastAutoScrolledIdxRef.current = -1;

    if (!nowPlayingOpen) return;

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    fetchLyricsCached(
      {
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        duration: currentTrack.duration,
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setLyrics(res);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLyrics(null);
          setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch lyrics');
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [currentTrack?.id, currentTrack?.title, currentTrack?.artist, currentTrack?.album, currentTrack?.duration, nowPlayingOpen]);

  const syncedLines = useMemo(() => lyrics?.synced ?? [], [lyrics]);
  const activeIdx = useMemo(
    () => findActiveLyricIndex(syncedLines, currentTime),
    [syncedLines, currentTime],
  );

  useEffect(() => {
    if (!nowPlayingOpen || userScrolled || activeIdx < 0) return;
    if (lastAutoScrolledIdxRef.current === activeIdx) return;
    lastAutoScrolledIdxRef.current = activeIdx;

    const lineEl = lineRefs.current.get(activeIdx);
    if (!lineEl) return;

    lineEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeIdx, nowPlayingOpen, userScrolled]);

  const markManualScroll = () => {
    setUserScrolled(true);
    if (userScrollTimerRef.current !== null) {
      window.clearTimeout(userScrollTimerRef.current);
    }
    userScrollTimerRef.current = window.setTimeout(() => {
      setUserScrolled(false);
    }, 4500);
  };

  const handleManualSearch = async (e: FormEvent) => {
    e.preventDefault();
    const title = queryTitle.trim();
    if (!title) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchLyricsCached({
        title,
        artist: queryArtist.trim(),
        duration: currentTrack?.duration,
      });
      setLyrics(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lyrics search failed');
    } finally {
      setLoading(false);
    }
  };

  if (!nowPlayingOpen) return null;

  const scrobbleRemaining = Math.max(0, sessionThresholdSec - sessionListenedSec);
  const scrobblePct =
    sessionThresholdSec > 0 ? Math.min(100, Math.round((sessionListenedSec / sessionThresholdSec) * 100)) : 0;

  return (
    <aside
      aria-label="Now Playing and Synced Lyrics"
      className={`fixed top-0 right-0 z-50 w-full sm:w-[440px] bg-[var(--bg-elev)]/98 backdrop-blur-xl border-l border-[var(--border)] shadow-2xl flex flex-col ${
        hasQueue
          ? 'bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-[88px]'
          : 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0'
      }`}
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Mic2 className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">Now Playing &amp; Lyrics</h2>
        </div>
        <div className="flex items-center gap-1.5">
          {currentTrack && (
            <button
              type="button"
              onClick={() => setCustomSearchOpen((v) => !v)}
              aria-label="Refine lyrics search"
              title="Search lyrics manually"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                customSearchOpen ? 'text-[var(--accent)] bg-[var(--accent)]/10' : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setNowPlayingOpen(false)}
            aria-label="Close now playing"
            className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {!currentTrack ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-[var(--text-3)]">
          <Disc3 className="h-10 w-10 text-[var(--text-3)]" />
          <p className="text-sm text-[var(--text-2)] font-medium">Nothing playing right now</p>
          <p className="text-xs">Start any song or mix to view synced lyrics and seed radio.</p>
        </div>
      ) : (
        <div
          ref={containerRef}
          onWheel={markManualScroll}
          onTouchMove={markManualScroll}
          className="flex-1 min-h-0 overflow-y-auto"
        >
          {/* Spotify-style Now Playing Card + Audio Player */}
          <div className="p-4 border-b border-[var(--border)] space-y-3 bg-gradient-to-b from-[var(--surface)]/60 to-transparent">
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-32 h-32 sm:w-44 sm:h-44 rounded-2xl overflow-hidden bg-[var(--surface)] border border-[var(--border)] shadow-xl shrink-0">
                <TrackArtwork
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  unavailable={currentTrack.unavailable}
                  iconClassName="h-14 w-14 text-[var(--text-3)]"
                />
              </div>

              <div className="w-full min-w-0 flex items-center justify-between gap-2 text-left">
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold text-[var(--text)] truncate">{currentTrack.title}</p>
                  <p className="text-xs text-[var(--text-2)] truncate">{currentTrack.artist}</p>
                  {currentTrack.album && (
                    <p className="text-[11px] text-[var(--text-3)] truncate">{currentTrack.album}</p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPlaylistPickerOpen((v) => !v)}
                    aria-label="Add to playlist"
                    title="Add to playlist"
                    className={`p-2 rounded-full transition-colors cursor-pointer ${
                      playlistPickerOpen
                        ? 'text-[var(--accent)] bg-[var(--accent)]/12'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <ListMusic className="h-4 w-4" />
                  </button>
                  <DownloadButton track={currentTrack} />
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    aria-label={shareFeedback ?? 'Share song'}
                    title={shareFeedback ?? 'Share song'}
                    className={`p-2 rounded-full transition-colors cursor-pointer ${
                      shareFeedback
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    {shareFeedback ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <Share2 className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(currentTrack)}
                    aria-label={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
                    className={`p-2 rounded-full transition-colors cursor-pointer ${
                      isFav ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
                  </button>
                </div>
              </div>
            </div>

            {/* Seek bar */}
            {playlistPickerOpen && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] p-3 space-y-2 shadow-lg">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text)]">Add to playlist</span>
                  <button
                    type="button"
                    onClick={() => setPlaylistPickerOpen(false)}
                    className="text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
                    aria-label="Close playlist picker"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {plFeedback ? (
                  <p className="text-xs text-[var(--accent)] font-medium py-1">{plFeedback}</p>
                ) : (
                  <>
                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {playlists?.map((pl) => {
                        const hasIt = pl.tracks.some((t) => t.id === currentTrack.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => pl.id !== undefined && void handleQuickAddToPlaylist(pl.id, pl.name)}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-[var(--surface-hover)] flex items-center justify-between text-[var(--text)] cursor-pointer"
                          >
                            <span className="truncate">{pl.name}</span>
                            {hasIt && <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                    <form onSubmit={(e) => void handleCreatePlaylistAndAdd(e)} className="flex items-center gap-1.5 pt-1 border-t border-[var(--border)]">
                      <input
                        type="text"
                        value={newPlName}
                        onChange={(e) => setNewPlName(e.target.value)}
                        placeholder="New playlist name..."
                        className="flex-1 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--bg-base)] px-2.5 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[var(--accent)] text-[var(--on-accent)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Create
                      </button>
                    </form>
                  </>
                )}
              </div>
            )}

            <SeekBar
              currentTime={currentTime}
              duration={duration}
              buffered={buffered}
              onSeek={seek}
            />

            {/* Transport Controls */}
            <div className="flex items-center justify-between gap-2 px-2">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                title={shuffle ? 'Shuffle on' : 'Shuffle off'}
                className={`p-2 rounded-full transition-colors cursor-pointer ${
                  shuffle ? 'text-[var(--accent)] bg-[var(--accent)]/12' : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Shuffle className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => void prev()}
                aria-label="Previous track"
                className="p-2 rounded-full text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                <SkipBack className="h-5 w-5 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => void togglePlay()}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="h-12 w-12 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] flex items-center justify-center shadow-lg transition-transform hover:scale-105 cursor-pointer"
              >
                {isBusy ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void next()}
                aria-label="Next track"
                className="p-2 rounded-full text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                <SkipForward className="h-5 w-5 fill-current" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                aria-label={`Repeat: ${repeat}`}
                title={`Repeat: ${repeat}`}
                className={`p-2 rounded-full transition-colors cursor-pointer ${
                  repeat !== 'off' ? 'text-[var(--accent)] bg-[var(--accent)]/12' : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                {repeat === 'one' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
              </button>
            </div>

            {/* Meta badges & quick actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                {activeClient && (
                  <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[var(--text-2)]">
                    {activeClient}
                    {activeItag ? ` · ${activeItag}` : ''}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
                    sessionScrobbled
                      ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--text-2)]'
                  }`}
                >
                  {sessionScrobbled ? (
                    <>
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      <span>Scrobbled</span>
                    </>
                  ) : (
                    <span>Scrobble {scrobblePct}% ({formatDuration(scrobbleRemaining)} left)</span>
                  )}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setNowPlayingOpen(false);
                    navigate(`/video/${encodeURIComponent(currentTrack.id)}?t=${Math.floor(currentTime)}`);
                  }}
                  title="Video Mode"
                  className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
                >
                  <Film className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleEqOpen}
                  title="Audio Studio & EQ"
                  className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleQueueOpen}
                  title="Queue"
                  className="p-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
                >
                  <ListMusic className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void playRadio(currentTrack)}
                  disabled={radioSeeding}
                  title="Seed Radio queue from this track"
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)]/15 border border-[var(--accent)]/30 hover:bg-[var(--accent)]/25 px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] cursor-pointer disabled:opacity-50"
                >
                  <Radio className={`h-3 w-3 ${radioSeeding ? 'animate-pulse' : ''}`} />
                  <span>Radio</span>
                </button>
              </div>
            </div>

            {customSearchOpen && (
              <form onSubmit={(e) => void handleManualSearch(e)} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 pt-1">
                <input
                  id="lyrics-query-title"
                  name="lyricsTitle"
                  type="text"
                  value={queryTitle}
                  onChange={(e) => setQueryTitle(e.target.value)}
                  placeholder="Track title..."
                  className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
                <input
                  id="lyrics-query-artist"
                  name="lyricsArtist"
                  type="text"
                  value={queryArtist}
                  onChange={(e) => setQueryArtist(e.target.value)}
                  placeholder="Artist..."
                  className="min-w-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-3 py-1.5 cursor-pointer"
                >
                  Find
                </button>
              </form>
            )}
          </div>

          {/* Spotify-style Lyrics Card */}
          <div className="p-4">
            <div className="relative rounded-2xl border border-[var(--border)] bg-[var(--surface)]/75 p-4 sm:p-5 min-h-[260px]">
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--border)]/70">
                <div className="flex items-center gap-2">
                  <Mic2 className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text)]">
                    Lyrics
                  </h3>
                  {syncedLines.length > 0 && (
                    <span className="rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                      Synced
                    </span>
                  )}
                </div>

                {userScrolled && syncedLines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserScrolled(false);
                      lastAutoScrolledIdxRef.current = -1;
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--on-accent)] font-semibold text-[11px] px-2.5 py-1 shadow cursor-pointer"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Sync</span>
                  </button>
                )}
              </div>

              {loading ? (
                <div className="py-14 flex flex-col items-center justify-center gap-2.5 text-[var(--text-2)]">
                  <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
                  <p className="text-xs">Fetching lyrics...</p>
                </div>
              ) : errorMsg ? (
                <div className="py-12 flex flex-col items-center justify-center text-center p-4 space-y-2 text-[var(--text-2)]">
                  <Music className="h-8 w-8 text-[var(--text-3)]" />
                  <p className="text-xs text-rose-400">{errorMsg}</p>
                </div>
              ) : lyrics?.instrumental ? (
                <div className="py-12 flex flex-col items-center justify-center text-center space-y-2 text-[var(--text-2)]">
                  <Sparkles className="h-8 w-8 text-[var(--accent)]" />
                  <p className="text-sm font-semibold text-[var(--text)]">Instrumental Track</p>
                  <p className="text-xs text-[var(--text-3)]">Enjoy the music — no vocal lyrics reported.</p>
                </div>
              ) : syncedLines.length > 0 ? (
                <div className="space-y-2 pb-6" role="list" aria-label="Synced lyrics lines">
                  {syncedLines.map((line, idx) => {
                    const isActive = idx === activeIdx;
                    const isPast = activeIdx >= 0 && idx < activeIdx;
                    return (
                      <button
                        key={`${line.time}-${idx}`}
                        ref={(el) => {
                          if (el) lineRefs.current.set(idx, el);
                          else lineRefs.current.delete(idx);
                        }}
                        type="button"
                        role="listitem"
                        aria-current={isActive ? 'true' : undefined}
                        onClick={() => {
                          setUserScrolled(false);
                          seek(line.time);
                        }}
                        className={`w-full text-left rounded-xl px-3 py-2 transition-all cursor-pointer flex items-baseline gap-3 ${
                          isActive
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)] text-base sm:text-lg font-bold'
                            : isPast
                              ? 'text-[var(--text-3)] hover:text-[var(--text-2)] text-sm font-medium opacity-70'
                              : 'text-[var(--text-2)] hover:text-[var(--text)] text-sm font-medium'
                        }`}
                      >
                        <span className="text-[10px] font-mono tabular-nums text-[var(--text-3)] shrink-0 w-9">
                          {formatDuration(line.time)}
                        </span>
                        <span className="leading-snug">{line.text || '♪'}</span>
                      </button>
                    );
                  })}
                  <p className="pt-3 text-[10px] text-[var(--text-3)] text-center">
                    Synced lyrics · Tap any line to jump
                    {status === 'paused' ? ' · Paused' : ''}
                  </p>
                </div>
              ) : lyrics?.plainLyrics ? (
                <div className="space-y-3 pb-4">
                  <pre className="whitespace-pre-wrap font-sans text-sm sm:text-base leading-relaxed text-[var(--text)]">
                    {lyrics.plainLyrics}
                  </pre>
                </div>
              ) : (
                <div className="py-10 flex flex-col items-center justify-center text-center p-4 space-y-2 text-[var(--text-3)]">
                  <Mic2 className="h-8 w-8 text-[var(--text-3)]" />
                  <p className="text-sm text-[var(--text-2)] font-medium">No lyrics found</p>
                  <p className="text-xs max-w-xs">
                    Tap the search icon at the top to refine the song title or artist.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
