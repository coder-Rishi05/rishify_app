import type { TrackDTO } from '../types/track';
import { api } from './api';
import { db } from './db/schema';

export interface MadeForYouMix {
  id: string;
  title: string;
  subtitle: string;
  reason: string;
  badge: string;
  tracks: TrackDTO[];
}

interface ScoredTrack {
  track: TrackDTO;
  score: number;
  isFavorite: boolean;
  playCount: number;
  playedAt: number;
}

let cachedMixes: MadeForYouMix[] | null = null;
let cachedAt = 0;
const MIX_CACHE_TTL_MS = 10 * 60_000;

function interleaveUnique(lists: TrackDTO[][], limit = 20): TrackDTO[] {
  const result: TrackDTO[] = [];
  const seen = new Set<string>();
  const cursors = lists.map(() => 0);

  let progressed = true;
  while (result.length < limit && progressed) {
    progressed = false;
    for (let i = 0; i < lists.length; i++) {
      const list = lists[i];
      while (cursors[i] < list.length) {
        const candidate = list[cursors[i]++];
        if (!candidate?.id || seen.has(candidate.id) || candidate.unavailable) continue;
        seen.add(candidate.id);
        result.push(candidate);
        progressed = true;
        break;
      }
      if (result.length >= limit) break;
    }
  }
  return result;
}

/**
 * Generates "Made for You" mixes combining:
 *   favorites (core taste) x recents (recency + playCount) x /api/radio (discovery continuation)
 */
export async function buildMadeForYouMixes(forceRefresh = false): Promise<MadeForYouMix[]> {
  if (!forceRefresh && cachedMixes && Date.now() - cachedAt < MIX_CACHE_TTL_MS) {
    return cachedMixes;
  }

  const [favorites, recents] = await Promise.all([
    db.favorites.orderBy('addedAt').reverse().toArray(),
    db.recents.orderBy('playedAt').reverse().toArray(),
  ]);

  const now = Date.now();
  const byId = new Map<string, ScoredTrack>();

  for (const fav of favorites) {
    if (!fav.track || fav.track.unavailable) continue;
    byId.set(fav.trackId, {
      track: fav.track,
      score: 7,
      isFavorite: true,
      playCount: 1,
      playedAt: fav.addedAt,
    });
  }

  for (const rec of recents) {
    if (!rec.track || rec.track.unavailable) continue;
    const ageHours = Math.max(0.5, (now - rec.playedAt) / 3_600_000);
    const recencyBoost = 5 / Math.pow(ageHours + 1, 0.35);
    const freqBoost = Math.min(rec.playCount, 15) * 1.4;
    const prev = byId.get(rec.trackId);
    if (prev) {
      prev.score += recencyBoost + freqBoost;
      prev.playCount = Math.max(prev.playCount, rec.playCount);
      prev.playedAt = Math.max(prev.playedAt, rec.playedAt);
    } else {
      byId.set(rec.trackId, {
        track: rec.track,
        score: recencyBoost + freqBoost,
        isFavorite: false,
        playCount: rec.playCount,
        playedAt: rec.playedAt,
      });
    }
  }

  const ranked = [...byId.values()].sort((a, b) => b.score - a.score);
  const last20Ids = recents.slice(0, 20).map((r) => r.trackId);

  // Pick diverse seed tracks (distinct artists preferred)
  const seeds: ScoredTrack[] = [];
  const usedArtists = new Set<string>();
  for (const item of ranked) {
    if (seeds.length >= 3) break;
    const artistKey = item.track.artist.toLowerCase();
    if (!usedArtists.has(artistKey) || seeds.length === 0) {
      usedArtists.add(artistKey);
      seeds.push(item);
    }
  }

  const mixes: MadeForYouMix[] = [];

  if (seeds.length > 0 && typeof navigator !== 'undefined' && navigator.onLine) {
    const radioResponses = await Promise.all(
      seeds.map(async (s) => {
        try {
          const res = await api.radio(s.track.id, { exclude: last20Ids, limit: 18 });
          return { seed: s.track, items: res.items };
        } catch {
          return { seed: s.track, items: [] as TrackDTO[] };
        }
      }),
    );

    const primary = radioResponses[0];
    if (primary && (primary.items.length > 0 || ranked.length > 0)) {
      const rotationPool = ranked.map((r) => r.track);
      const tracks = interleaveUnique([primary.items, rotationPool], 18);
      if (tracks.length > 0) {
        mixes.push({
          id: 'daily-mix-1',
          title: 'Made for You · Daily Mix',
          subtitle: `Inspired by ${primary.seed.artist} & your recent listens`,
          reason: `Seeded from ${primary.seed.title}`,
          badge: 'Daily Mix',
          tracks,
        });
      }
    }

    const favTracks = favorites.map((f) => f.track).filter((t) => !t.unavailable);
    const discoveryPool = radioResponses.flatMap((r) => r.items);
    if (favTracks.length > 0 || discoveryPool.length > 1) {
      const tracks = interleaveUnique([favTracks, discoveryPool], 18);
      if (tracks.length > 0) {
        mixes.push({
          id: 'favorites-beyond',
          title: 'Favorites & Discovery',
          subtitle: 'Blends your saved favorites with fresh catalog neighbors',
          reason: `${favTracks.length} Favorites × Radio`,
          badge: 'Heuristic Mix',
          tracks,
        });
      }
    }
  } else if (ranked.length > 0) {
    // Offline / minimal fallback using local library & recents only
    mixes.push({
      id: 'local-rotation',
      title: 'Local Heavy Rotation',
      subtitle: 'Built from your saved Favorites & listening history',
      reason: `${ranked.length} local tracks`,
      badge: 'Offline Ready',
      tracks: ranked.map((r) => r.track).slice(0, 18),
    });
  }

  // Fresh cold-start user with 0 history/favorites: seed from a curated search + radio
  if (mixes.length === 0 && typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      const starter = await api.search({ q: 'electronic chill classics', type: 'song', limit: 6 });
      const starterSeed = starter.items[0];
      if (starterSeed) {
        const radio = await api.radio(starterSeed.id, { limit: 15 });
        const tracks = interleaveUnique([[starterSeed], radio.items, starter.items], 16);
        if (tracks.length > 0) {
          mixes.push({
            id: 'starter-discovery',
            title: 'Starter Discovery Radio',
            subtitle: 'Play tracks or save Favorites to personalize this mix automatically',
            reason: 'Starter mix',
            badge: 'For You',
            tracks,
          });
        }
      }
    } catch {
      // ignore starter failure
    }
  }

  cachedMixes = mixes;
  cachedAt = Date.now();
  return mixes;
}
