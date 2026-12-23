import { useCallback, useEffect, useRef, useState } from 'react';
import type { TrackDTO, TrackKind } from '../../types/track';
import { api, type SearchResponse } from '../api';
import { useDebounce } from './useDebounce';

const JUKEBOX_TITLE_RE =
  /\b(jukebox|non[- ]?stop|full\s+album|full\s+movie|audio\s+jukebox|mashup\s+mix|\d+\s*(?:hr|hour)s?\s*(?:mix|playlist|songs?|music|non[- ]?stop))\b/i;

function filterSingleSongs(items: TrackDTO[], type: TrackKind): TrackDTO[] {
  if (type !== 'song') return items;
  const singles = items.filter((item) => {
    if (item.duration > 15 * 60) return false;
    if (JUKEBOX_TITLE_RE.test(item.title)) return false;
    return true;
  });
  return singles.length > 0 ? singles : items;
}

const RECENT_SEARCHES_KEY = 'rishify_recent_searches_v1';
const searchMemoryCache = new Map<string, SearchResponse>();

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 8)
      : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const trimmed = term.trim();
  if (!trimmed) return loadRecentSearches();
  const next = [trimmed, ...loadRecentSearches().filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(
    0,
    8,
  );
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function useSearch(initialQuery = '', initialType: TrackKind = 'song') {
  const [query, setQuery] = useState(initialQuery);
  const [type, setType] = useState<TrackKind>(initialType);
  const debouncedQuery = useDebounce(query.trim(), 250);

  const [items, setItems] = useState<TrackDTO[]>([]);
  const [cursor, setCursor] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecentSearches);

  const abortRef = useRef<AbortController | null>(null);
  const suggestAbortRef = useRef<AbortController | null>(null);

  // Fetch debounced search suggestions
  useEffect(() => {
    suggestAbortRef.current?.abort();
    if (!debouncedQuery) {
      setSuggestions([]);
      return;
    }

    const controller = new AbortController();
    suggestAbortRef.current = controller;

    api
      .suggest(debouncedQuery, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setSuggestions(res.items);
        }
      })
      .catch(() => {
        // Suggestions are best-effort
      });

    return () => controller.abort();
  }, [debouncedQuery]);

  // Execute search on debounced query or tab change
  useEffect(() => {
    abortRef.current?.abort();

    if (!debouncedQuery) {
      setItems([]);
      setCursor(undefined);
      setLoading(false);
      setError(null);
      return;
    }

    const cacheKey = `${type}:${debouncedQuery.toLowerCase()}`;
    const cached = searchMemoryCache.get(cacheKey);
    if (cached) {
      setItems(filterSingleSongs(cached.items, type));
      setCursor(cached.cursor);
      setLoading(false);
      setError(null);
      setRecentSearches(saveRecentSearch(debouncedQuery));
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    api
      .search({ q: debouncedQuery, type, limit: 20 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        searchMemoryCache.set(cacheKey, res);
        setItems(filterSingleSongs(res.items, type));
        setCursor(res.cursor);
        setLoading(false);
        setRecentSearches(saveRecentSearch(debouncedQuery));
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Search failed');
        setLoading(false);
      });

    return () => controller.abort();
  }, [debouncedQuery, type]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore || !debouncedQuery) return;
    setLoadingMore(true);
    try {
      const res = await api.search({ q: debouncedQuery, type, limit: 20, cursor });
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const merged = [...prev];
        const nextItems = filterSingleSongs(res.items, type);
        for (const nextItem of nextItems) {
          if (!seen.has(nextItem.id)) {
            seen.add(nextItem.id);
            merged.push(nextItem);
          }
        }
        const cacheKey = `${type}:${debouncedQuery.toLowerCase()}`;
        searchMemoryCache.set(cacheKey, { items: merged, cursor: res.cursor });
        return merged;
      });
      setCursor(res.cursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load more results');
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, debouncedQuery, type]);

  const clearRecent = useCallback(() => {
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // ignore
    }
    setRecentSearches([]);
  }, []);

  return {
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
  };
}
