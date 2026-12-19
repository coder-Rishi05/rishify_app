import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate } from 'react-router-dom';
import {
  Film,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { toggleFavorite } from '../../lib/db/queries';
import { db } from '../../lib/db/schema';
import { formatDuration } from '../../lib/format';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';
import { DownloadButton } from '../track/DownloadButton';
import { TrackArtwork } from '../track/TrackArtwork';
import { SeekBar } from './SeekBar';
import { VolumeSlider } from './VolumeSlider';

export function PlayerBar() {
  const navigate = useNavigate();
  const {
    queue,
    currentTrack,
    status,
    currentTime,
    duration,
    buffered,
    shuffle,
    repeat,
    volume,
    muted,
    errorToast,
    activeClient,
    activeItag,
    eqPreset,
    fadeSeconds,
    playbackRate,
    sleepTimerMode,
    sleepRemainingSec,
    togglePlay,
    seek,
    next,
    prev,
    setVolume,
    toggleMute,
    cycleRepeat,
    toggleShuffle,
    clearError,
  } = usePlayerStore();
  const {
    queueOpen,
    toggleQueueOpen,
    eqOpen,
    toggleEqOpen,
    nowPlayingOpen,
    toggleNowPlayingOpen,
  } = useUiStore();

  const hasAudioFx =
    eqPreset !== 'Flat' ||
    fadeSeconds > 0 ||
    Math.abs(playbackRate - 1) > 0.01 ||
    sleepTimerMode !== 'off';

  const favRecord = useLiveQuery(
    () => (currentTrack ? db.favorites.get(currentTrack.id) : undefined),
    [currentTrack?.id],
  );
  const isFav = Boolean(favRecord);

  // Spec: Player bar renders null on empty queue
  if (queue.length === 0 || !currentTrack) {
    return null;
  }

  const isBusy = status === 'resolving' || status === 'loading';
  const isPlaying = status === 'playing';
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;

  return (
    <>
      {errorToast && (
        <div
          role="status"
          className="fixed left-4 sm:left-auto right-4 bottom-36 lg:bottom-24 z-50 flex items-center justify-between gap-2.5 max-w-[calc(100vw-2rem)] rounded-xl border border-amber-500/30 bg-[var(--surface)]/95 backdrop-blur px-3.5 py-2 text-xs text-amber-200 shadow-xl"
        >
          <span>{errorToast}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss notification"
            className="text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Player Bar (64px height, thin seek strip on top, 40px art) */}
      <div
        className="lg:hidden fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 bg-[var(--bg-elev)]/95 border-t border-[var(--border)] overflow-hidden"
        style={{ backdropFilter: 'saturate(180%) blur(20px)' }}
      >
        <SeekBar
          currentTime={currentTime}
          duration={duration}
          buffered={buffered}
          onSeek={seek}
          variant="strip"
        />
        <div className="h-16 px-2.5 sm:px-3 flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => navigate(`/video/${encodeURIComponent(currentTrack.id)}?t=${Math.floor(currentTime)}`)}
            aria-label="Watch video mode"
            title="Switch to Video Mode"
            className="hidden sm:inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer shrink-0"
          >
            <Film className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleNowPlayingOpen}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            aria-label="Open now playing and lyrics"
          >
            <div className="h-10 w-10 rounded-md overflow-hidden bg-[var(--surface)] shrink-0">
              <TrackArtwork
                src={currentTrack.artwork}
                alt={currentTrack.title}
                unavailable={currentTrack.unavailable}
                iconClassName="h-5 w-5 text-[var(--text-3)]"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[var(--text)] truncate">{currentTrack.title}</p>
              <p className="text-xs text-[var(--text-2)] truncate">
                {currentTrack.artist}
                {isBusy ? ' • Connecting…' : ''}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleNowPlayingOpen}
              aria-label="Toggle now playing and lyrics"
              aria-expanded={nowPlayingOpen}
              className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                nowPlayingOpen ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Mic2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void toggleFavorite(currentTrack)}
              aria-label={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
              className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isFav ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={toggleEqOpen}
              aria-label="Toggle audio studio controls"
              aria-expanded={eqOpen}
              className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                eqOpen || hasAudioFx ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={toggleQueueOpen}
              aria-label="Toggle queue"
              aria-expanded={queueOpen}
              className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                queueOpen ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <ListMusic className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="h-10 w-10 rounded-full flex items-center justify-center text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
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
              className="h-10 w-10 rounded-full flex items-center justify-center text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            >
              <SkipForward className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Player Bar (fixed 88px: [art+meta] [transport+seek] [volume]) */}
      <footer className="hidden lg:grid fixed inset-x-0 bottom-0 z-40 h-[88px] grid-cols-[minmax(220px,1fr)_minmax(340px,1.5fr)_minmax(200px,1fr)] items-center gap-4 border-t border-[var(--border)] bg-[var(--bg-base)]/95 backdrop-blur px-5">
        {/* Left: Art + Metadata */}
        <div className="flex items-center gap-3.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate(`/video/${encodeURIComponent(currentTrack.id)}?t=${Math.floor(currentTime)}`)}
            aria-label="Watch video mode"
            title="Switch to Video Mode"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <Film className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleNowPlayingOpen}
            aria-label="Open now playing and lyrics"
            title="Now Playing & Lyrics"
            className="h-14 w-14 rounded-lg overflow-hidden bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)]/60 transition-colors shrink-0 cursor-pointer"
          >
            <TrackArtwork
              src={currentTrack.artwork}
              alt={currentTrack.title}
              unavailable={currentTrack.unavailable}
              iconClassName="h-6 w-6 text-[var(--text-3)]"
            />
          </button>
          <button
            type="button"
            onClick={() => navigate(`/video/${encodeURIComponent(currentTrack.id)}?t=${Math.floor(currentTime)}`)}
            aria-label="Watch video mode"
            title="Switch to Video Mode"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <Film className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleNowPlayingOpen}
            className="min-w-0 text-left cursor-pointer group"
          >
            <p className="text-sm font-semibold text-[var(--text)] group-hover:text-[var(--accent)] transition-colors truncate">
              {currentTrack.title}
            </p>
            <p className="text-xs text-[var(--text-2)] truncate">{currentTrack.artist}</p>
            {activeClient && (
              <p className="text-[10px] text-[var(--text-3)] font-mono truncate mt-0.5">
                {activeClient}
                {activeItag ? ` · itag ${activeItag}` : ''}
                {isBusy ? ' · buffering' : ''}
              </p>
            )}
          </button>
          <DownloadButton track={currentTrack} compact />
          <button
            type="button"
            onClick={() => void toggleFavorite(currentTrack)}
            aria-label={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
            aria-pressed={isFav}
            title={isFav ? 'Remove from Favorites' : 'Save to Favorites'}
            className={`p-1.5 rounded-full transition-colors shrink-0 cursor-pointer ${
              isFav ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Heart className={`h-4 w-4 ${isFav ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Center: Transport + Seek */}
        <div className="flex flex-col items-center gap-1.5 w-full max-w-2xl mx-auto">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                shuffle ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <Shuffle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void prev()}
              aria-label="Previous track"
              title="Previous (Shift+Left)"
              className="p-1.5 text-[var(--text-2)] hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              <SkipBack className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title="Play/Pause (Space)"
              className="h-9 w-9 rounded-full bg-white hover:scale-105 text-black flex items-center justify-center transition-transform cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin text-black" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void next()}
              aria-label="Next track"
              title="Next (Shift+Right)"
              className="p-1.5 text-[var(--text-2)] hover:text-[var(--text)] transition-colors cursor-pointer"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={cycleRepeat}
              aria-label={`Repeat: ${repeat}`}
              title={`Repeat: ${repeat}`}
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                repeat !== 'off' ? 'text-[var(--accent)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <RepeatIcon className="h-4 w-4" />
            </button>
          </div>

          <SeekBar
            currentTime={currentTime}
            duration={duration}
            buffered={buffered}
            onSeek={seek}
          />
        </div>

        {/* Right: Audio Studio + Queue + Volume */}
        <div className="flex items-center justify-end gap-2.5">
          {Math.abs(playbackRate - 1) > 0.01 && (
            <button
              type="button"
              onClick={toggleEqOpen}
              title="Playback speed active"
              className="rounded-md bg-[var(--surface)] hover:bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--accent)] cursor-pointer"
            >
              {playbackRate.toFixed(2)}x
            </button>
          )}
          {sleepTimerMode !== 'off' && (
            <button
              type="button"
              onClick={toggleEqOpen}
              title="Sleep timer active"
              className="rounded-md bg-[var(--surface)] hover:bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-mono text-amber-300 cursor-pointer"
            >
              {sleepTimerMode === 'end-of-track'
                ? 'EOT'
                : sleepRemainingSec !== null
                  ? formatDuration(sleepRemainingSec)
                  : 'Sleep'}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(`/video/${encodeURIComponent(currentTrack.id)}?t=${Math.floor(currentTime)}`)}
            aria-label="Watch video mode"
            title="Switch to Video Mode"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <Film className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleNowPlayingOpen}
            aria-label="Toggle now playing and lyrics"
            aria-expanded={nowPlayingOpen}
            title="Lyrics & Now Playing"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors cursor-pointer ${
              nowPlayingOpen
                ? 'text-[var(--accent)] bg-[var(--accent)]/10'
                : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
            }`}
          >
            <Mic2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleEqOpen}
            aria-label="Toggle audio studio controls"
            aria-expanded={eqOpen}
            title="Audio Studio, EQ & Effects"
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition-colors cursor-pointer ${
              eqOpen || hasAudioFx
                ? 'text-[var(--accent)] bg-[var(--accent)]/10'
                : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={toggleQueueOpen}
            aria-label="Toggle queue"
            aria-expanded={queueOpen}
            title="Queue"
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition-colors cursor-pointer ${
              queueOpen
                ? 'text-[var(--accent)] bg-[var(--accent)]/10'
                : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
            }`}
          >
            <ListMusic className="h-4 w-4" />
            <span className="tabular-nums text-[11px]">{queue.length}</span>
          </button>

          <VolumeSlider
            volume={volume}
            muted={muted}
            onVolumeChange={setVolume}
            onToggleMute={toggleMute}
          />
        </div>
      </footer>
    </>
  );
}
