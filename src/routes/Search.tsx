import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Clock, Loader2, Search as SearchIcon, Sparkles, X } from 'lucide-react';
import { TrackCard } from '../components/track/TrackCard';
import { VirtualizedTrackList } from '../components/track/VirtualizedTrackList';
import { useSearch } from '../lib/hooks/useSearch';
import { usePlayerStore } from '../store/player';
import type { TrackDTO, TrackKind } from '../types/track';

const SEARCH_TABS: { id: TrackKind; label: string }[] = [
  { id: 'song', label: 'Songs' },
  { id: 'video', label: 'Videos' },
  { id: 'album', label: 'Albums' },
  { id: 'artist', label: 'Artists' },
  { id: 'playlist', label: 'Playlists' },
];

const QUICK_MOODS = [
  'Lo-Fi Beats',
  'Synthwave',
  'Jazz Classics',
  'Indie Rock',
  'Electronic',
  'Acoustic',
  'Classical Piano',
  'Ambient',
];

function ListSkeleton() {
  return (
    <div className="space-y-0.5" aria-busy="true" aria-label="Loading search results">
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
  );
}

function GridSkeleton() {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4"
      aria-busy="true"
      aria-label="Loading catalog cards"
    >
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 animate-pulse">
          <div className="w-full aspect-square rounded-lg bg-[var(--surface)] mb-3" />
          <div className="h-3.5 w-3/4 rounded bg-[var(--surface)] mb-2" />
          <div className="h-3 w-1/2 rounded bg-[var(--surface)]" />
        </div>
      ))}
    </div>
  );
}

export function Search() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQ = searchParams.get('q') ?? '';
  const urlType = (searchParams.get('type') as TrackKind | null) ?? 'song';

  const {
    query,
    setQuery,
    debouncedQuery,
    type,
    setType,
    items,
    cursor,
    loading,
    loadingMore,
    error,
    suggestions,
    recentSearches,
    clearRecent,
    loadMore,
  } = useSearch(urlQ, SEARCH_TABS.some((t) => t.id === urlType) ? urlType : 'song');

  const { currentTrack, status, unavailableIds, playQueue, playNextInQueue, enqueue } =
    usePlayerStore();

  const [suggestOpen, setSuggestOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Automatic YouTube-style infinite scroll on #main-scroll (IntersectionObserver + scroll fallback)
  useEffect(() => {
    const el = sentinelRef.current;
    const scrollRoot = document.getElementById('main-scroll');
    if (!cursor || loading || loadingMore) return;

    const triggerLoad = () => {
      if (!loadingMore) void loadMore();
    };

    let observer: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            triggerLoad();
          }
        },
        { root: scrollRoot ?? null, rootMargin: '400px 0px' },
      );
      observer.observe(el);
    }

    const onScroll = () => {
      if (scrollRoot) {
        const remaining = scrollRoot.scrollHeight - scrollRoot.scrollTop - scrollRoot.clientHeight;
        if (remaining < 420) triggerLoad();
      } else {
        const remaining = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
        if (remaining < 420) triggerLoad();
      }
    };

    const target: EventTarget = scrollRoot ?? window;
    target.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      observer?.disconnect();
      target.removeEventListener('scroll', onScroll);
    };
  }, [cursor, loading, loadingMore, loadMore, items.length]);

  // Sync external ?q=&type= changes (e.g. clicking an album from Home)
  useEffect(() => {
    if (urlQ && urlQ !== query) {
      setQuery(urlQ);
    }
    if (urlType && SEARCH_TABS.some((t) => t.id === urlType) && urlType !== type) {
      setType(urlType);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ, urlType]);

  const commitQuery = (nextQ: string, nextType: TrackKind = type) => {
    setQuery(nextQ);
    setType(nextType);
    setSuggestOpen(false);
    setHighlightIdx(-1);
    if (nextQ.trim()) {
      setSearchParams({ q: nextQ.trim(), type: nextType }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const handleInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setSuggestOpen(false);
      setHighlightIdx(-1);
      return;
    }

    if (!suggestOpen || suggestions.length === 0) {
      if (e.key === 'Enter' && query.trim()) {
        setSuggestOpen(false);
        setSearchParams({ q: query.trim(), type }, { replace: true });
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = highlightIdx >= 0 ? suggestions[highlightIdx] : query;
      if (chosen.trim()) {
        commitQuery(chosen);
      }
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextTab = SEARCH_TABS[(idx + 1) % SEARCH_TABS.length];
      setType(nextTab.id);
      if (query.trim()) setSearchParams({ q: query.trim(), type: nextTab.id }, { replace: true });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevTab = SEARCH_TABS[(idx - 1 + SEARCH_TABS.length) % SEARCH_TABS.length];
      setType(prevTab.id);
      if (query.trim()) setSearchParams({ q: query.trim(), type: prevTab.id }, { replace: true });
    }
  };

  const handlePlayRow = (_item: TrackDTO, index: number) => {
    void playQueue(items, index);
  };

  const handleCardSelect = (item: TrackDTO) => {
    if (item.kind === 'song' || item.kind === 'video') {
      const idx = items.findIndex((x) => x.id === item.id);
      void playQueue(items, idx >= 0 ? idx : 0);
      return;
    }

    if (item.kind === 'playlist' || item.kind === 'album') {
      navigate(
        `/catalog/${encodeURIComponent(item.id)}?kind=${item.kind}&title=${encodeURIComponent(item.title)}`,
      );
      return;
    }

    commitQuery(item.title, 'song');
  };

  const isRowView = type === 'song' || type === 'video';
  const isPlaying = status === 'playing';

  return (
    <div className="space-y-6">
      {/* Search Input + Suggestions */}
      <div className="relative max-w-2xl">
        <SearchIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-2)] pointer-events-none" />
        <input
          id="catalog-search-input"
          name="q"
          type="search"
          autoFocus
          autoComplete="off"
          value={query}
          onFocus={() => setSuggestOpen(true)}
          onBlur={() => window.setTimeout(() => setSuggestOpen(false), 150)}
          onChange={(e) => {
            setQuery(e.target.value);
            setSuggestOpen(true);
            setHighlightIdx(-1);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Search songs, artists, albums, or videos..."
          aria-label="Search music catalog"
          aria-autocomplete="list"
          aria-expanded={suggestOpen && suggestions.length > 0}
          className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] pl-10 pr-10 py-3 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => commitQuery('')}
            aria-label="Clear search"
            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {suggestOpen && suggestions.length > 0 && query.trim() && (
          <ul
            role="listbox"
            aria-label="Search suggestions"
            className="absolute z-30 left-0 right-0 mt-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] shadow-2xl overflow-hidden py-1.5"
          >
            {suggestions.map((suggestion, idx) => (
              <li key={suggestion}>
                <button
                  type="button"
                  role="option"
                  aria-selected={highlightIdx === idx}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitQuery(suggestion);
                  }}
                  className={`w-full text-left px-4 py-2 text-sm flex items-center gap-3 cursor-pointer ${
                    highlightIdx === idx
                      ? 'bg-[var(--surface)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--surface)] hover:text-[var(--text)]'
                  }`}
                >
                  <SearchIcon className="h-3.5 w-3.5 text-[var(--text-3)] shrink-0" />
                  <span className="truncate">{suggestion}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Category Tabs */}
      <div role="tablist" aria-label="Search categories" className="flex flex-wrap items-center gap-2">
        {SEARCH_TABS.map((tab, idx) => {
          const active = type === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setType(tab.id);
                if (query.trim()) {
                  setSearchParams({ q: query.trim(), type: tab.id }, { replace: true });
                }
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                active
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] hover:text-[var(--text)] border border-[var(--border)]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Idle Empty State: Recent Searches + Quick Moods */}
      {!debouncedQuery && (
        <div className="space-y-8 pt-2">
          {recentSearches.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text-2)] flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[var(--text-3)]" />
                  <span>Recent Searches</span>
                </h2>
                <button
                  type="button"
                  onClick={clearRecent}
                  className="text-xs text-[var(--text-3)] hover:text-[var(--text-2)] cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => commitQuery(term)}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] px-3.5 py-1.5 text-xs text-[var(--text)] transition-colors cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-2)] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <span>Browse by Mood</span>
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {QUICK_MOODS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  onClick={() => commitQuery(mood, 'song')}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] hover:border-[var(--accent)]/40 p-4 text-left text-sm font-semibold text-[var(--text)] transition-colors cursor-pointer"
                >
                  {mood}
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Error State */}
      {debouncedQuery && error && !loading && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Skeleton Loading State */}
      {debouncedQuery && loading && (isRowView ? <ListSkeleton /> : <GridSkeleton />)}

      {/* Zero Results Empty State */}
      {debouncedQuery && !loading && !error && items.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)]/60 p-10 text-center space-y-2">
          <p className="text-sm font-medium text-[var(--text)]">No {type}s found for &ldquo;{debouncedQuery}&rdquo;</p>
          <p className="text-xs text-[var(--text-3)]">
            Try a different spelling or switch to another category tab above.
          </p>
        </div>
      )}

      {/* Results */}
      {debouncedQuery && !loading && items.length > 0 && (
        <div className="space-y-4">
          {isRowView ? (
            <VirtualizedTrackList
              items={items}
              activeTrackId={currentTrack?.id}
              isPlaying={isPlaying}
              unavailableIds={unavailableIds}
              onPlay={handlePlayRow}
              onPlayNext={playNextInQueue}
              onEnqueue={enqueue}
            />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
              {items.map((item) => (
                <TrackCard
                  key={item.id}
                  item={item}
                  isActive={currentTrack?.id === item.id}
                  onSelect={handleCardSelect}
                />
              ))}
            </div>
          )}

          {cursor && (
            <div ref={sentinelRef} className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] disabled:opacity-60 px-5 py-2 text-xs font-semibold text-[var(--text)] transition-colors cursor-pointer"
              >
                {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />}
                <span>{loadingMore ? 'Loading more...' : `Load more (${items.length} loaded)`}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
