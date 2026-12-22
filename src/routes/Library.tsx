import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowDownToLine,
  CheckCircle2,
  Clock,
  Disc3,
  FolderOpen,
  HardDrive,
  Heart,
  ListMusic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Shuffle,
  Trash2,
  Youtube,
} from 'lucide-react';
import { ImportSpotifyModal } from '../components/playlist/ImportSpotifyModal';
import { ImportYouTubePlaylistModal } from '../components/playlist/ImportYouTubePlaylistModal';
import { TrackArtwork } from '../components/track/TrackArtwork';
import { VirtualizedTrackList } from '../components/track/VirtualizedTrackList';
import { clearRecents, createPlaylist, deletePlaylist } from '../lib/db/queries';
import { db, type PlaylistRecord } from '../lib/db/schema';
import { formatBytes, formatDuration } from '../lib/format';
import { getOnDeviceExtractor, isDesktopApp } from '../lib/nativeExtractor';
import { getDownloadFolder, setDownloadFolder } from '../lib/offline';
import { useOfflineStore } from '../store/offline';
import { usePlayerStore } from '../store/player';
import type { TrackDTO } from '../types/track';

type LibraryTab = 'playlists' | 'favorites' | 'recents' | 'downloads';

const CAP_PRESETS = [
  { label: '2 MB', bytes: 2 * 1024 * 1024 },
  { label: '5 MB', bytes: 5 * 1024 * 1024 },
  { label: '500 MB', bytes: 500 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
  { label: '8 GB', bytes: 8 * 1024 * 1024 * 1024 },
];

function PlaylistMosaic({ tracks }: { tracks: TrackDTO[] }) {
  const validTracks = tracks.filter((t) => t.artwork && !t.unavailable).slice(0, 4);

  if (validTracks.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[var(--surface)]">
        <ListMusic className="h-10 w-10 text-[var(--text-3)]" />
      </div>
    );
  }

  if (validTracks.length < 4) {
    return (
      <TrackArtwork
        src={validTracks[0].artwork}
        alt=""
        unavailable={validTracks[0].unavailable}
        iconClassName="h-10 w-10 text-[var(--text-3)]"
      />
    );
  }

  return (
    <div className="w-full h-full grid grid-cols-2 grid-rows-2">
      {validTracks.map((t, i) => (
        <TrackArtwork
          key={`${t.id}-${i}`}
          src={t.artwork}
          alt=""
          unavailable={t.unavailable}
          iconClassName="h-5 w-5 text-[var(--text-3)]"
        />
      ))}
    </div>
  );
}

export function Library() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: LibraryTab =
    tabParam === 'favorites' || tabParam === 'recents' || tabParam === 'downloads'
      ? tabParam
      : 'playlists';

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [importingYt, setImportingYt] = useState(false);
  const [importingSpotify, setImportingSpotify] = useState(false);
  const [downloadFolder, setDownloadFolderState] = useState<string>(() => getDownloadFolder());
  const [folderDraft, setFolderDraft] = useState<string>(() => getDownloadFolder());
  const [folderSavedMsg, setFolderSavedMsg] = useState<string | null>(null);
  const [localTracks, setLocalTracks] = useState<TrackDTO[]>([]);
  const [scanningLocal, setScanningLocal] = useState(false);
  const [localPermNeeded, setLocalPermNeeded] = useState(false);

  const scanDeviceSongs = async () => {
    const local = getOnDeviceExtractor();
    if (!local?.scanLocalAudio) return;
    setScanningLocal(true);
    try {
      const res = await local.scanLocalAudio({ folder: downloadFolder });
      setLocalTracks(res.items ?? []);
      setLocalPermNeeded(Boolean(res.permissionRequired));
    } catch {
      // ignore scan error
    } finally {
      setScanningLocal(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'downloads') {
      void scanDeviceSongs();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, downloadFolder]);

  const playlists = useLiveQuery(
    () => db.playlists.orderBy('updatedAt').reverse().toArray(),
    [],
  );
  const favorites = useLiveQuery(
    () => db.favorites.orderBy('addedAt').reverse().toArray(),
    [],
  );
  const recents = useLiveQuery(
    () => db.recents.orderBy('playedAt').reverse().toArray(),
    [],
  );
  const offlineItems = useLiveQuery(
    () => db.offlineMeta.orderBy('updatedAt').reverse().toArray(),
    [],
  );

  const {
    capBytes,
    offlineBytes,
    browserUsage,
    browserQuota,
    persisted,
    refreshStorage,
    setCapBytes,
    requestPersist,
    startDownload,
    pauseDownload,
    removeDownload,
    clearAll,
  } = useOfflineStore();

  const {
    currentTrack,
    status,
    unavailableIds,
    playQueue,
    playShuffled,
    playTrack,
    playNextInQueue,
    enqueue,
  } = usePlayerStore();
  const isPlaying = status === 'playing';

  useEffect(() => {
    void refreshStorage();
  }, [refreshStorage, offlineItems?.length]);

  const favTracks: TrackDTO[] = (favorites ?? []).map((f) => f.track);
  const recentTracks: TrackDTO[] = (recents ?? []).map((r) => r.track);
  const completedOfflineTracks: TrackDTO[] = (offlineItems ?? [])
    .filter((m) => m.status === 'complete')
    .map((m) => m.track);

  const setTab = (tab: LibraryTab) => {
    if (tab === 'playlists') {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab }, { replace: true });
    }
  };

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    const id = await createPlaylist(trimmed, newDesc);
    setNewName('');
    setNewDesc('');
    setCreating(false);
    navigate(`/playlist/${id}`);
  };

  const handlePlayPlaylist = (pl: PlaylistRecord) => {
    if (pl.tracks.length === 0) return;
    void playQueue(pl.tracks, 0);
  };

  const capPct = capBytes > 0 ? Math.min(100, Math.round((offlineBytes / capBytes) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">Your Library</h1>
          <p className="text-xs text-[var(--text-2)] mt-0.5">
            Local snapshots &amp; IndexedDB offline vault — survives hard reload and zero network.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setImportingSpotify(true)}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-semibold text-xs px-4 py-2 transition-colors cursor-pointer"
          >
            <Disc3 className="h-4 w-4 text-emerald-500" />
            <span>Import Spotify</span>
          </button>
          <button
            type="button"
            onClick={() => setImportingYt(true)}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] font-semibold text-xs px-4 py-2 transition-colors cursor-pointer"
          >
            <Youtube className="h-4 w-4 text-red-400" />
            <span>Import YouTube</span>
          </button>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-xs px-4 py-2 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>New Playlist</span>
          </button>
        </div>
      </div>

      {creating && (
        <form
          onSubmit={handleCreatePlaylist}
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
        >
          <div className="flex-1 space-y-1">
            <label htmlFor="new-playlist-name" className="block text-xs text-[var(--text-2)]">
              Playlist Name
            </label>
            <input
              id="new-playlist-name"
              type="text"
              autoFocus
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Late Night Synth"
              className="w-full rounded-xl bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex-1 space-y-1">
            <label htmlFor="new-playlist-desc" className="block text-xs text-[var(--text-2)]">
              Description (optional)
            </label>
            <input
              id="new-playlist-desc"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Mood or notes"
              className="w-full rounded-xl bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-xs px-4 py-2.5 cursor-pointer"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] text-xs text-[var(--text-2)] px-3.5 py-2.5 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Tabs */}
      <div role="tablist" aria-label="Library sections" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'playlists'}
          onClick={() => setTab('playlists')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'playlists'
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] border border-[var(--border)]'
          }`}
        >
          <ListMusic className="h-3.5 w-3.5" />
          <span>Playlists ({playlists?.length ?? 0})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'favorites'}
          onClick={() => setTab('favorites')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'favorites'
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] border border-[var(--border)]'
          }`}
        >
          <Heart className="h-3.5 w-3.5" />
          <span>Favorites ({favTracks.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'recents'}
          onClick={() => setTab('recents')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'recents'
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] border border-[var(--border)]'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          <span>Recents ({recentTracks.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'downloads'}
          onClick={() => setTab('downloads')}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'downloads'
              ? 'bg-[var(--accent)] text-[var(--on-accent)]'
              : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] border border-[var(--border)]'
          }`}
        >
          <ArrowDownToLine className="h-3.5 w-3.5" />
          <span>Downloads ({offlineItems?.length ?? 0})</span>
        </button>
      </div>

      {/* Playlists View */}
      {activeTab === 'playlists' && (
        <>
          {playlists && playlists.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-10 text-center space-y-3">
              <Disc3 className="h-10 w-10 text-[var(--text-3)] mx-auto" />
              <p className="text-sm font-medium text-[var(--text)]">No playlists yet</p>
              <p className="text-xs text-[var(--text-3)]">
                Create a playlist or add tracks from any Search result menu.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
              {playlists?.map((pl) => (
                <div
                  key={pl.id}
                  onClick={() => navigate(`/playlist/${pl.id}`)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/playlist/${pl.id}`);
                    }
                  }}
                  className="group rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] p-3.5 transition-colors cursor-pointer"
                >
                  <div className="relative w-full aspect-square rounded-lg overflow-hidden mb-3 bg-[var(--surface)]">
                    <PlaylistMosaic tracks={pl.tracks} />
                    {pl.tracks.length > 0 && (
                      <button
                        type="button"
                        aria-label={`Play ${pl.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayPlaylist(pl);
                        }}
                        className="absolute right-2.5 bottom-2.5 h-10 w-10 rounded-full bg-[var(--accent)] text-[var(--on-accent)] flex items-center justify-center shadow-xl opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                      >
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-semibold text-[var(--text)] truncate">{pl.name}</p>
                        {pl.source === 'youtube' && (
                          <span
                            title="Imported from YouTube"
                            className="inline-flex items-center rounded bg-red-500/15 border border-red-500/30 px-1 py-0.5 text-[9px] font-bold uppercase tracking-wide text-red-300 shrink-0"
                          >
                            YT
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-2)] truncate mt-0.5">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete playlist ${pl.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (pl.id !== undefined) void deletePlaylist(pl.id);
                      }}
                      className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Favorites View */}
      {activeTab === 'favorites' && (
        <div className="space-y-4">
          {favTracks.length > 0 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void playQueue(favTracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-xs px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Favorites</span>
              </button>
              <button
                type="button"
                onClick={() => void playShuffled(favTracks)}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text)] text-xs px-4 py-2 cursor-pointer"
              >
                <Shuffle className="h-3.5 w-3.5" />
                <span>Shuffle</span>
              </button>
            </div>
          )}

          {favTracks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-10 text-center space-y-2">
              <Heart className="h-8 w-8 text-[var(--text-3)] mx-auto" />
              <p className="text-sm font-medium text-[var(--text)]">No favorite tracks yet</p>
              <p className="text-xs text-[var(--text-3)]">
                Click the heart icon on any track row or player bar to save it here.
              </p>
            </div>
          ) : (
            <VirtualizedTrackList
              items={favTracks}
              activeTrackId={currentTrack?.id}
              isPlaying={isPlaying}
              unavailableIds={unavailableIds}
              onPlay={(_item, idx) => void playQueue(favTracks, idx)}
              onPlayNext={playNextInQueue}
              onEnqueue={enqueue}
            />
          )}
        </div>
      )}

      {/* Recents View */}
      {activeTab === 'recents' && (
        <div className="space-y-4">
          {recentTracks.length > 0 && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void playQueue(recentTracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-xs px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Recents</span>
              </button>
              <button
                type="button"
                onClick={() => void clearRecents()}
                className="text-xs text-[var(--text-2)] hover:text-rose-400 cursor-pointer"
              >
                Clear history
              </button>
            </div>
          )}

          {recentTracks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-10 text-center space-y-2">
              <Clock className="h-8 w-8 text-[var(--text-3)] mx-auto" />
              <p className="text-sm font-medium text-[var(--text)]">No playback history yet</p>
              <p className="text-xs text-[var(--text-3)]">
                Tracks you play are snapshotted here automatically for offline browsing.
              </p>
            </div>
          ) : (
            <VirtualizedTrackList
              items={recentTracks}
              activeTrackId={currentTrack?.id}
              isPlaying={isPlaying}
              unavailableIds={unavailableIds}
              onPlay={(_item, idx) => void playQueue(recentTracks, idx)}
              onPlayNext={playNextInQueue}
              onEnqueue={enqueue}
            />
          )}
        </div>
      )}

      {/* Downloads & Storage Meter View */}
      {activeTab === 'downloads' && (
        <div className="space-y-6">
          {/* Download Folder Selector Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)]">
                  <FolderOpen className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">Download Folder</h2>
                  <p className="text-xs text-[var(--text-2)]">
                    Songs save to device storage: <span className="font-mono text-[var(--text)]">{downloadFolder}</span>
                    {!downloadFolder.includes('/') && !downloadFolder.includes('\\') ? ' (inside Downloads/)' : ''}
                  </p>
                </div>
              </div>
              {folderSavedMsg && (
                <span className="text-[11px] font-medium text-[var(--accent)]">{folderSavedMsg}</span>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const saved = setDownloadFolder(folderDraft);
                setDownloadFolderState(saved);
                setFolderDraft(saved);
                setFolderSavedMsg(`Saved: ${saved}`);
                window.setTimeout(() => setFolderSavedMsg(null), 2500);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={folderDraft}
                onChange={(e) => setFolderDraft(e.target.value)}
                placeholder="Songs"
                aria-label="Download folder name or path"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg-base)] px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
              {isDesktopApp() && window.rishifyDesktop?.pickDownloadFolder && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.rishifyDesktop?.pickDownloadFolder?.();
                    if (res?.folder) {
                      const saved = setDownloadFolder(res.folder);
                      setDownloadFolderState(saved);
                      setFolderDraft(saved);
                      setFolderSavedMsg('Folder updated');
                      window.setTimeout(() => setFolderSavedMsg(null), 2500);
                    }
                  }}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] hover:bg-[var(--surface-hover)] px-3 py-2 text-xs font-medium text-[var(--text)] cursor-pointer"
                >
                  Browse
                </button>
              )}
              <button
                type="submit"
                className="rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Save Folder
              </button>
            </form>
          </section>

          {/* Local Device Songs Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  On Your Device ({localTracks.length})
                </h2>
                <p className="text-xs text-[var(--text-2)]">
                  Existing audio files from your phone&apos;s storage &amp; {downloadFolder} folder.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {localTracks.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => void playQueue(localTracks, 0)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--on-accent)] px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      <span>Play All</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void playShuffled(localTracks)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text)] px-3 py-1.5 text-xs cursor-pointer"
                    >
                      <Shuffle className="h-3 w-3" />
                      <span>Shuffle</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void scanDeviceSongs()}
                  disabled={scanningLocal}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-elev)] hover:bg-[var(--surface-hover)] text-[var(--text)] px-3 py-1.5 text-xs cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${scanningLocal ? 'animate-spin' : ''}`} />
                  <span>{scanningLocal ? 'Scanning...' : 'Scan Files'}</span>
                </button>
              </div>
            </div>

            {localPermNeeded ? (
              <p className="text-xs text-amber-500">
                Allow audio/storage permission when prompted, then tap &ldquo;Scan Files&rdquo;.
              </p>
            ) : localTracks.length > 0 ? (
              <VirtualizedTrackList
                items={localTracks}
                activeTrackId={currentTrack?.id}
                isPlaying={isPlaying}
                unavailableIds={unavailableIds}
                onPlay={(_track, idx) => void playQueue(localTracks, idx)}
                onPlayNext={playNextInQueue}
                onEnqueue={enqueue}
              />
            ) : (
              <p className="text-xs text-[var(--text-3)]">
                {getOnDeviceExtractor()?.scanLocalAudio
                  ? 'No local songs found yet. Download a song or tap Scan Files.'
                  : 'Local folder scanning is available on the Android and Desktop apps.'}
              </p>
            )}
          </section>

          {/* Storage Meter Card */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-[var(--accent)]/15 border border-[var(--accent)]/30 flex items-center justify-center text-[var(--accent)]">
                  <HardDrive className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">Offline Storage Vault</h2>
                  <p className="text-xs text-[var(--text-2)]">
                    {formatBytes(offlineBytes)} used of {formatBytes(capBytes)} cap ({capPct}%)
                    {browserQuota ? ` · Browser quota ${formatBytes(browserQuota)}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {persisted ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-1 text-[11px] font-medium text-[var(--accent)]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Persistent Storage</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void requestPersist()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] px-3 py-1 text-[11px] text-[var(--text)] cursor-pointer"
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--text-2)]" />
                    <span>Request Persistent Storage</span>
                  </button>
                )}

                {offlineItems && offlineItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void clearAll()}
                    className="rounded-full border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1 text-[11px] text-rose-300 cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>

            {/* Meter Bar */}
            <div
              role="progressbar"
              aria-label="Offline storage usage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={capPct}
              className="w-full h-2.5 rounded-full bg-[var(--surface)] overflow-hidden"
            >
              <div
                className="h-full bg-[var(--accent)] transition-[width] duration-300"
                style={{ width: `${capPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-[var(--text-3)] mr-1">LRU Cap:</span>
                {CAP_PRESETS.map((preset) => {
                  const active = capBytes === preset.bytes;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => void setCapBytes(preset.bytes)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                          : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {browserUsage !== undefined && (
                <span className="text-[11px] text-[var(--text-3)]">
                  Origin IndexedDB usage: {formatBytes(browserUsage)}
                </span>
              )}
            </div>
          </section>

          {completedOfflineTracks.length > 0 && (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void playQueue(completedOfflineTracks, 0)}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-xs px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Downloaded ({completedOfflineTracks.length})</span>
              </button>
            </div>
          )}

          {!offlineItems || offlineItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-10 text-center space-y-2">
              <ArrowDownToLine className="h-8 w-8 text-[var(--text-3)] mx-auto" />
              <p className="text-sm font-medium text-[var(--text)]">No offline downloads yet</p>
              <p className="text-xs text-[var(--text-3)]">
                Click the download button on any track, playlist, or player bar to cache it locally.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {offlineItems.map((item) => {
                const pct =
                  item.totalBytes > 0
                    ? Math.min(100, Math.round((item.downloadedBytes / item.totalBytes) * 100))
                    : 0;
                const isActive = currentTrack?.id === item.trackId;

                return (
                  <div
                    key={item.trackId}
                    className={`rounded-xl border p-3.5 flex items-center gap-3.5 transition-colors ${
                      isActive
                        ? 'border-[var(--accent)]/40 bg-[var(--surface-hover)]'
                        : 'border-[var(--border)] bg-[var(--surface)]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={item.status !== 'complete'}
                      onClick={() => void playTrack(item.track)}
                      aria-label={`Play offline track ${item.track.title}`}
                      className="relative h-12 w-12 rounded-lg overflow-hidden bg-[var(--surface)] shrink-0 disabled:cursor-default cursor-pointer"
                    >
                      <TrackArtwork
                        src={item.track.artwork}
                        alt={item.track.title}
                        unavailable={item.track.unavailable}
                        iconClassName="h-5 w-5 text-[var(--text-3)]"
                      />
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <p
                          className={`text-sm font-medium truncate ${
                            isActive ? 'text-[var(--accent)]' : 'text-[var(--text)]'
                          }`}
                        >
                          {item.track.title}
                        </p>
                        {item.status === 'complete' && (
                          <span className="inline-flex items-center gap-1 rounded bg-[var(--accent)]/15 border border-[var(--accent)]/30 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] shrink-0">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Downloaded</span>
                          </span>
                        )}
                        {item.status === 'partial' && (
                          <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                            Paused · {pct}%
                          </span>
                        )}
                        {item.status === 'downloading' && (
                          <span className="rounded bg-[var(--accent)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] shrink-0">
                            Downloading · {pct}%
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 shrink-0">
                            Error
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[var(--text-2)] truncate">
                        {item.track.artist}
                        {item.totalBytes > 0
                          ? ` · ${formatBytes(item.downloadedBytes)} / ${formatBytes(item.totalBytes)}`
                          : item.downloadedBytes > 0
                            ? ` · ${formatBytes(item.downloadedBytes)}`
                            : ''}
                        {item.track.duration > 0 ? ` · ${formatDuration(item.track.duration)}` : ''}
                      </p>

                      {(item.status === 'downloading' || item.status === 'partial') && (
                        <div className="w-full h-1 rounded-full bg-[var(--surface)] overflow-hidden">
                          <div
                            className={`h-full transition-[width] ${
                              item.status === 'partial' ? 'bg-amber-400' : 'bg-[var(--accent)]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === 'complete' && (
                        <button
                          type="button"
                          onClick={() => void playTrack(item.track)}
                          aria-label={`Play ${item.track.title}`}
                          className="p-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
                        </button>
                      )}

                      {item.status === 'downloading' && (
                        <button
                          type="button"
                          onClick={() => pauseDownload(item.trackId)}
                          aria-label={`Pause download ${item.track.title}`}
                          className="p-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] text-amber-300 cursor-pointer"
                        >
                          <Pause className="h-4 w-4" />
                        </button>
                      )}

                      {(item.status === 'partial' || item.status === 'error') && (
                        <button
                          type="button"
                          onClick={() => void startDownload(item.track)}
                          aria-label={`Resume download ${item.track.title}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-xs px-3 py-1.5 cursor-pointer"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          <span>Resume</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void removeDownload(item.trackId)}
                        aria-label={`Delete offline copy of ${item.track.title}`}
                        className="p-2 rounded-lg text-[var(--text-2)] hover:text-rose-400 hover:bg-[var(--surface)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <ImportYouTubePlaylistModal open={importingYt} onClose={() => setImportingYt(false)} />
      <ImportSpotifyModal open={importingSpotify} onClose={() => setImportingSpotify(false)} />
    </div>
  );
}
