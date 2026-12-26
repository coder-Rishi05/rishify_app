import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ListPlus, Play, Radio, RefreshCw, Shield, Sparkles } from 'lucide-react';
import { TrackArtwork } from '../components/track/TrackArtwork';
import { TrackCard } from '../components/track/TrackCard';
import { api } from '../lib/api';
import { addTrackToPlaylist, createPlaylist } from '../lib/db/queries';
import { buildMadeForYouMixes, type MadeForYouMix } from '../lib/discovery';
import { usePlayerStore } from '../store/player';
import { useUiStore } from '../store/ui';
import type { TrackDTO, TrackKind } from '../types/track';

interface ShelfConfig {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  type: TrackKind;
  limit: number;
}

const HOME_SHELVES: ShelfConfig[] = [
  {
    id: 'trending-songs',
    title: 'Trending Songs',
    subtitle: 'Popular hits ready for instant zero-ad streaming',
    query: 'top music hits 2026',
    type: 'song',
    limit: 8,
  },
  {
    id: 'featured-albums',
    title: 'Featured Albums',
    subtitle: 'Full albums & EPs from the catalog',
    query: 'best albums',
    type: 'album',
    limit: 6,
  },
  {
    id: 'focus-lofi',
    title: 'Focus & Chill',
    subtitle: 'Instrumental beats for deep work',
    query: 'lofi chill beats',
    type: 'song',
    limit: 8,
  },
  {
    id: 'music-videos',
    title: 'Live & Music Videos',
    subtitle: 'Audio-extracted live sessions & performances',
    query: 'live music session',
    type: 'video',
    limit: 6,
  },
];

const SOUNDCHECK_TRACKS: TrackDTO[] = [
  {
    id: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    artistId: 'UCuAXFkgsw1L7xaCfnd5JJOw',
    album: 'Whenever You Need Somebody',
    artwork: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    duration: 213,
    kind: 'song',
  },
  {
    id: 'zzzzzzzzzzz',
    title: 'Dead Track Probe (Auto-Skip Test)',
    artist: 'Unavailable Source',
    artistId: 'dead-probe',
    artwork: '',
    duration: 0,
    kind: 'song',
  },
  {
    id: 'kJQP7kiw5Fk',
    title: 'Despacito',
    artist: 'Luis Fonsi ft. Daddy Yankee',
    artistId: 'UCxoq-PAQeAdk_zyg8YS0JqA',
    artwork: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
    duration: 282,
    kind: 'song',
  },
];

const shelfCache = new Map<string, TrackDTO[]>();

function ShelfSkeleton({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(175px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 sm:gap-4 lg:gap-5">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2.5 sm:p-4 animate-pulse">
          <div className="w-full aspect-square rounded-lg sm:rounded-xl bg-[var(--bg-elev)] mb-2.5 sm:mb-3.5" />
          <div className="h-3.5 sm:h-4 w-3/4 rounded bg-[var(--bg-elev)] mb-2" />
          <div className="h-3 w-1/2 rounded bg-[var(--bg-elev)]" />
        </div>
      ))}
    </div>
  );
}

export function Home() {
  const navigate = useNavigate();
  const { health } = useUiStore();
  const { currentTrack, status, unavailableIds, playTrack, playQueue } = usePlayerStore();

  const [shelves, setShelves] = useState<Record<string, TrackDTO[]>>(() => {
    const initial: Record<string, TrackDTO[]> = {};
    for (const cfg of HOME_SHELVES) {
      const cached = shelfCache.get(cfg.id);
      if (cached) initial[cfg.id] = cached;
    }
    return initial;
  });
  const [loadingShelves, setLoadingShelves] = useState<boolean>(
    () => HOME_SHELVES.some((cfg) => !shelfCache.has(cfg.id)),
  );
  const [mixes, setMixes] = useState<MadeForYouMix[]>([]);
  const [mixesLoading, setMixesLoading] = useState(true);
  const [savedMixId, setSavedMixId] = useState<string | null>(null);
  const [customId, setCustomId] = useState('');

  useEffect(() => {
    let active = true;
    buildMadeForYouMixes()
      .then((res) => {
        if (active) {
          setMixes(res);
          setMixesLoading(false);
        }
      })
      .catch(() => {
        if (active) setMixesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const refreshMixes = async () => {
    setMixesLoading(true);
    try {
      const res = await buildMadeForYouMixes(true);
      setMixes(res);
    } finally {
      setMixesLoading(false);
    }
  };

  const handleSaveMix = async (mix: MadeForYouMix) => {
    if (mix.tracks.length === 0) return;
    const plId = await createPlaylist(mix.title, mix.subtitle);
    for (const t of mix.tracks) {
      await addTrackToPlaylist(plId, t);
    }
    setSavedMixId(mix.id);
    window.setTimeout(() => setSavedMixId(null), 2500);
  };

  useEffect(() => {
    const controller = new AbortController();
    const missing = HOME_SHELVES.filter((cfg) => !shelfCache.has(cfg.id));
    if (missing.length === 0) {
      setLoadingShelves(false);
      return;
    }

    Promise.all(
      missing.map(async (cfg) => {
        try {
          const res = await api.search(
            { q: cfg.query, type: cfg.type, limit: cfg.limit },
            controller.signal,
          );
          if (!controller.signal.aborted) {
            shelfCache.set(cfg.id, res.items);
            setShelves((prev) => ({ ...prev, [cfg.id]: res.items }));
          }
        } catch {
          // Leave shelf empty on abort/failure
        }
      }),
    ).finally(() => {
      if (!controller.signal.aborted) {
        setLoadingShelves(false);
      }
    });

    return () => controller.abort();
  }, []);

  const handleCardSelect = (shelfItems: TrackDTO[], item: TrackDTO) => {
    if (item.kind === 'song' || item.kind === 'video') {
      const idx = shelfItems.findIndex((t) => t.id === item.id);
      void playQueue(shelfItems, idx >= 0 ? idx : 0);
      return;
    }
    const q = `${item.title} ${item.artist !== 'YouTube Music' ? item.artist : ''}`.trim();
    navigate(`/search?q=${encodeURIComponent(q)}&type=song`);
  };

  const handlePlayCustom = (e: FormEvent) => {
    e.preventDefault();
    const id = customId.trim();
    if (!id) return;
    void playTrack({
      id,
      title: `Track ${id}`,
      artist: 'YouTube Stream',
      artistId: 'custom',
      artwork: `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`,
      duration: 0,
      kind: 'song',
    });
  };

  return (
    <div className="space-y-10">
      {/* Hero Banner */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 lg:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)] mb-3">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Personal Streaming Deck</span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-[var(--text)]">
            Good listening, zero ads.
          </h1>
          <p className="mt-1.5 max-w-xl text-sm text-[var(--text-2)]">
            Search any track in the catalog or jump right into today&apos;s trending shelves.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => navigate('/search')}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold text-sm px-5 py-2.5 transition-colors cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            <span>Explore Search</span>
          </button>
        </div>
      </section>

      {/* Made for You Heuristic Mixes (Favorites x Recents x Radio) */}
      {(mixesLoading || mixes.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-[var(--text)]">Made for You</h2>
              <p className="text-xs text-[var(--text-2)]">
                Personalized heuristic mixes blending your Favorites, Recents &amp; Radio discovery
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshMixes()}
              disabled={mixesLoading}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)] hover:text-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${mixesLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {mixesLoading && mixes.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[0, 1].map((i) => (
                <div key={i} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 h-32 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {mixes.map((mix) => (
                <div
                  key={mix.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] p-5 flex items-center gap-4 hover:border-[var(--accent)]/40 transition-colors"
                >
                  <div className="grid grid-cols-2 gap-0.5 h-24 w-24 rounded-xl overflow-hidden bg-[var(--surface)] border border-[var(--border)] shrink-0 shadow-sm">
                    {mix.tracks.slice(0, 4).map((t) => (
                      <div key={t.id} className="h-full w-full overflow-hidden bg-[var(--surface)]">
                        <TrackArtwork
                          src={t.artwork}
                          alt={t.title}
                          iconClassName="h-3.5 w-3.5 text-[var(--text-3)]"
                        />
                      </div>
                    ))}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[var(--accent)]/15 border border-[var(--accent)]/30 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                        {mix.badge}
                      </span>
                      <span className="text-[11px] text-[var(--text-3)] truncate">{mix.reason}</span>
                    </div>
                    <h3 className="text-sm font-bold text-[var(--text)] truncate">{mix.title}</h3>
                    <p className="text-xs text-[var(--text-2)] line-clamp-1">{mix.subtitle}</p>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void playQueue(mix.tracks, 0)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-3.5 py-1.5 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Play Mix ({mix.tracks.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveMix(mix)}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] text-xs text-[var(--text-2)] px-3 py-1.5 cursor-pointer"
                      >
                        <ListPlus className="h-3.5 w-3.5" />
                        <span>{savedMixId === mix.id ? 'Saved!' : 'Save'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Trending Shelves */}
      {HOME_SHELVES.map((cfg) => {
        const items = shelves[cfg.id] ?? [];
        const isLoading = loadingShelves && items.length === 0;

        return (
          <section key={cfg.id} className="space-y-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-[var(--text)]">{cfg.title}</h2>
                <p className="text-xs text-[var(--text-2)]">{cfg.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  navigate(`/search?q=${encodeURIComponent(cfg.query)}&type=${cfg.type}`)
                }
                className="text-xs font-semibold text-[var(--text-2)] hover:text-[var(--accent)] transition-colors cursor-pointer shrink-0"
              >
                See all
              </button>
            </div>

            {isLoading ? (
              <ShelfSkeleton count={cfg.limit} />
            ) : items.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(175px,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3 sm:gap-4 lg:gap-5">
                {items.map((item) => (
                  <TrackCard
                    key={item.id}
                    item={unavailableIds[item.id] ? { ...item, unavailable: true } : item}
                    isActive={currentTrack?.id === item.id}
                    onSelect={(selected) => handleCardSelect(items, selected)}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/50 p-6 text-xs text-[var(--text-3)]">
                Shelf unavailable right now. Try searching directly in Search.
              </div>
            )}
          </section>
        );
      })}

      {/* Compact Deck Diagnostics & Direct Video ID Probe */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-xs text-[var(--text-2)]">
            <span className="inline-flex items-center gap-1.5 text-[var(--text)] font-medium">
              <Radio className="h-3.5 w-3.5 text-[var(--accent)]" />
              Engine: <span className="font-mono text-[var(--text-2)]">{status}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
              {health?.ok ? 'Worker OK' : 'Checking'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void playQueue(SOUNDCHECK_TRACKS, 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--text-2)] cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              <span>Dead-Track Probe</span>
            </button>

            <form onSubmit={handlePlayCustom} className="flex items-center gap-2">
              <input
                id="custom-video-id"
                name="videoId"
                type="text"
                value={customId}
                onChange={(e) => setCustomId(e.target.value)}
                placeholder="Direct videoId..."
                className="rounded-xl border border-[var(--border)] bg-[var(--bg-base)] px-3 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] w-40"
              />
              <button
                type="submit"
                className="rounded-xl bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-3 py-1.5 text-xs font-medium text-[var(--text)] cursor-pointer"
              >
                Play ID
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
