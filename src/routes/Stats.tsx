import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSearchParams } from 'react-router-dom';
import {
  Award,
  BarChart3,
  Check,
  Clock,
  Copy,
  Disc3,
  ExternalLink,
  Heart,
  Play,
  Radio,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { TrackArtwork } from '../components/track/TrackArtwork';
import { clearPlayHistory } from '../lib/db/queries';
import { db } from '../lib/db/schema';
import { formatDuration } from '../lib/format';
import {
  clearScrobbleLog,
  exchangeLastFmToken,
  getLastFmAuthUrl,
  getLastFmConfig,
  getScrobbleLog,
  saveLastFmConfig,
  type LastFmConfig,
  type ScrobbleLogEntry,
} from '../lib/lastfm';
import { usePlayerStore } from '../store/player';
import type { TrackDTO } from '../types/track';

function formatListeningDuration(totalSeconds: number): string {
  if (totalSeconds < 60) return `${Math.round(totalSeconds)}s`;
  const mins = Math.floor(totalSeconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function getPersonaBadge(peakHour: number): { label: string; subtitle: string } {
  if (peakHour >= 5 && peakHour < 11) {
    return { label: 'Early Riser', subtitle: 'Peak listening during morning hours' };
  }
  if (peakHour >= 11 && peakHour < 17) {
    return { label: 'Daytime Flow', subtitle: 'Focus & afternoon heavy rotation' };
  }
  if (peakHour >= 17 && peakHour < 22) {
    return { label: 'Golden Hour Groover', subtitle: 'Evening soundtrack specialist' };
  }
  return { label: 'Night Owl', subtitle: 'Late-night deep listening sessions' };
}

interface AggregatedTrack {
  track: TrackDTO;
  plays: number;
  listenedSec: number;
}

interface AggregatedArtist {
  artist: string;
  plays: number;
  listenedSec: number;
  artwork: string;
}

export function Stats() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { playTrack, playQueue, playRadio, lastScrobble, sessionListenedSec, sessionThresholdSec, currentTrack } =
    usePlayerStore();

  const playHistory = useLiveQuery(() => db.playHistory.orderBy('playedAt').reverse().toArray(), []) ?? [];
  const recents = useLiveQuery(() => db.recents.orderBy('playedAt').reverse().toArray(), []) ?? [];
  const favCount = useLiveQuery(() => db.favorites.count(), []) ?? 0;

  const currentYear = new Date().getFullYear();
  const yearsAvailable = useMemo(() => {
    const set = new Set<number>([currentYear]);
    for (const ev of playHistory) {
      if (ev.year) set.add(ev.year);
    }
    return [...set].sort((a, b) => b - a);
  }, [playHistory, currentYear]);

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [copiedWrap, setCopiedWrap] = useState(false);

  // Optional Last.fm integration state
  const [lfmConfig, setLfmConfig] = useState<LastFmConfig>(() => getLastFmConfig());
  const [lfmStatus, setLfmStatus] = useState<string | null>(null);
  const [scrobbleLog, setScrobbleLog] = useState<ScrobbleLogEntry[]>(() => getScrobbleLog());

  useEffect(() => {
    setScrobbleLog(getScrobbleLog());
  }, [lastScrobble]);

  // Complete Last.fm OAuth callback if ?token=... is present on return
  useEffect(() => {
    const token = searchParams.get('token');
    if (!token || !lfmConfig.apiKey || !lfmConfig.apiSecret) return;

    let active = true;
    setLfmStatus('Exchanging Last.fm session token...');
    exchangeLastFmToken(token, lfmConfig.apiKey, lfmConfig.apiSecret)
      .then((res) => {
        if (!active) return;
        const next: LastFmConfig = {
          ...lfmConfig,
          enabled: true,
          sessionKey: res.sessionKey,
          username: res.username,
        };
        saveLastFmConfig(next);
        setLfmConfig(next);
        setLfmStatus(`Connected as ${res.username}`);
        searchParams.delete('token');
        setSearchParams(searchParams, { replace: true });
      })
      .catch((err) => {
        if (!active) return;
        setLfmStatus(err instanceof Error ? err.message : 'Last.fm authorization failed');
      });

    return () => {
      active = false;
    };
  }, [searchParams, setSearchParams, lfmConfig]);

  // Compute aggregate stats & Yearly Wrap cleanly
  const analytics = useMemo(() => {
    const yearEvents = playHistory.filter((e) => e.year === selectedYear);
    const hasYearEvents = yearEvents.length > 0;

    // Combine playHistory (accurate listenedSec & hours) with recents baseline if history is brand new
    const trackMap = new Map<string, AggregatedTrack>();
    const artistMap = new Map<string, AggregatedArtist>();
    const hourBuckets = new Array<number>(24).fill(0);
    const monthBuckets = new Array<number>(12).fill(0);

    let totalSeconds = 0;
    let totalPlays = 0;
    let scrobbleCount = 0;

    if (hasYearEvents) {
      for (const ev of yearEvents) {
        totalPlays += 1;
        totalSeconds += ev.listenedSec;
        if (ev.scrobbled) scrobbleCount += 1;

        const d = new Date(ev.playedAt);
        hourBuckets[d.getHours()] += 1;
        monthBuckets[d.getMonth()] += Math.max(1, Math.round(ev.listenedSec / 60));

        const prevT = trackMap.get(ev.trackId);
        if (prevT) {
          prevT.plays += 1;
          prevT.listenedSec += ev.listenedSec;
        } else {
          trackMap.set(ev.trackId, {
            track: {
              id: ev.trackId,
              title: ev.title,
              artist: ev.artist,
              artistId: ev.artistId,
              artwork: ev.artwork,
              duration: ev.duration,
              kind: 'song',
            },
            plays: 1,
            listenedSec: ev.listenedSec,
          });
        }

        const artistKey = ev.artist.toLowerCase();
        const prevA = artistMap.get(artistKey);
        if (prevA) {
          prevA.plays += 1;
          prevA.listenedSec += ev.listenedSec;
        } else {
          artistMap.set(artistKey, {
            artist: ev.artist,
            plays: 1,
            listenedSec: ev.listenedSec,
            artwork: ev.artwork,
          });
        }
      }
    } else if (selectedYear === currentYear && recents.length > 0) {
      // Fall back to pre-Phase-7 Dexie recents playCounts cleanly so initial screen is populated
      for (const rec of recents) {
        const estSec = (rec.track.duration || 180) * rec.playCount;
        totalPlays += rec.playCount;
        totalSeconds += estSec;

        const d = new Date(rec.playedAt);
        hourBuckets[d.getHours()] += rec.playCount;
        monthBuckets[d.getMonth()] += Math.round(estSec / 60);

        trackMap.set(rec.trackId, {
          track: rec.track,
          plays: rec.playCount,
          listenedSec: estSec,
        });

        const artistKey = rec.track.artist.toLowerCase();
        const prevA = artistMap.get(artistKey);
        if (prevA) {
          prevA.plays += rec.playCount;
          prevA.listenedSec += estSec;
        } else {
          artistMap.set(artistKey, {
            artist: rec.track.artist,
            plays: rec.playCount,
            listenedSec: estSec,
            artwork: rec.track.artwork,
          });
        }
      }
    }

    const topTracks = [...trackMap.values()].sort(
      (a, b) => b.plays - a.plays || b.listenedSec - a.listenedSec,
    );
    const topArtists = [...artistMap.values()].sort(
      (a, b) => b.plays - a.plays || b.listenedSec - a.listenedSec,
    );

    let peakHour = 20;
    let peakCount = -1;
    hourBuckets.forEach((c, h) => {
      if (c > peakCount) {
        peakCount = c;
        peakHour = h;
      }
    });

    return {
      totalPlays,
      totalSeconds,
      scrobbleCount,
      uniqueTracks: trackMap.size,
      uniqueArtists: artistMap.size,
      topTracks,
      topArtists,
      hourBuckets,
      monthBuckets,
      peakHour,
      persona: getPersonaBadge(peakHour),
      usingRecentsEstimate: !hasYearEvents && selectedYear === currentYear && recents.length > 0,
    };
  }, [playHistory, recents, selectedYear, currentYear]);

  const maxHour = Math.max(1, ...analytics.hourBuckets);

  const handleCopyWrap = async () => {
    const topArtist = analytics.topArtists[0]?.artist ?? 'None yet';
    const topTrack = analytics.topTracks[0]
      ? `${analytics.topTracks[0].track.title} — ${analytics.topTracks[0].track.artist}`
      : 'None yet';
    const lines = [
      `Rishify ${selectedYear} Yearly Wrap`,
      `Time Listened: ${formatListeningDuration(analytics.totalSeconds)} (${analytics.totalPlays} plays)`,
      `Top Artist: ${topArtist}`,
      `Top Track: ${topTrack}`,
      `Listener Vibe: ${analytics.persona.label} (Peak ${analytics.peakHour}:00)`,
      ...analytics.topTracks
        .slice(0, 5)
        .map((t, i) => `${i + 1}. ${t.track.title} — ${t.track.artist} (${t.plays}x)`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedWrap(true);
      window.setTimeout(() => setCopiedWrap(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSaveLfm = (e: FormEvent) => {
    e.preventDefault();
    saveLastFmConfig(lfmConfig);
    setLfmStatus('Last.fm preferences saved locally');
  };

  return (
    <div className="space-y-8">
      {/* Header + Year Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-1 text-xs font-medium text-[var(--accent)] mb-2">
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Local Listening Analytics</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">Stats &amp; Yearly Wrap</h1>
          <p className="text-xs text-[var(--text-2)]">
            100% local in IndexedDB — zero cloud tracking unless optional Last.fm scrobbling is enabled.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="wrap-year-select" className="text-xs text-[var(--text-2)]">
            Wrap Year:
          </label>
          <select
            id="wrap-year-select"
            name="wrapYear"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
          >
            {yearsAvailable.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">Time Listened</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-[var(--text)] tabular-nums tracking-tight">
            {formatListeningDuration(analytics.totalSeconds)}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">Total Plays</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-[var(--text)] tabular-nums tracking-tight">
            {analytics.totalPlays}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent)]/8 p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">Scrobbles</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-[var(--accent)] tabular-nums tracking-tight">
            {analytics.scrobbleCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">Unique Artists</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-[var(--text)] tabular-nums tracking-tight">
            {analytics.uniqueArtists}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 col-span-2 lg:col-span-1 shadow-xs">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)]">Favorites</p>
          <p className="mt-1.5 text-2xl sm:text-3xl font-bold text-[var(--text)] tabular-nums tracking-tight flex items-center gap-2">
            <span>{favCount}</span>
            <Heart className="h-5 w-5 text-[var(--accent)] fill-current" />
          </p>
        </div>
      </div>

      {/* Yearly Wrap Spotlight */}
      <section className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--surface)] p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-[var(--accent)]/20 border border-[var(--accent)]/40 flex items-center justify-center text-[var(--accent)]">
              <Award className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--text)]">Rishify Wrapped {selectedYear}</h2>
              <p className="text-xs text-[var(--text-2)]">
                {analytics.persona.label} · {analytics.persona.subtitle}
                {analytics.usingRecentsEstimate ? ' · (seeded from recent listens)' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {analytics.topTracks.length > 0 && (
              <button
                type="button"
                onClick={() => void playQueue(analytics.topTracks.map((t) => t.track), 0)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-4 py-2 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Play Your Top Mix</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyWrap()}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] text-xs text-[var(--text)] px-3.5 py-2 cursor-pointer"
            >
              {copiedWrap ? <Check className="h-3.5 w-3.5 text-[var(--accent)]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedWrap ? 'Copied!' : 'Copy Wrap'}</span>
            </button>
          </div>
        </div>

        {analytics.topTracks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg-elev)] p-6 text-center text-xs text-[var(--text-2)]">
            Play tracks across the year to unlock your {selectedYear} Wrapped summary!
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* #1 Artist & Track Highlight */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {analytics.topArtists[0] && (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 space-y-3 shadow-xs">
                  <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--accent)]">
                    #1 Top Artist
                  </span>
                  <div className="flex items-center gap-3">
                    <div className="h-16 w-16 rounded-xl overflow-hidden bg-[var(--surface)] shrink-0 shadow-sm">
                      <TrackArtwork
                        src={analytics.topArtists[0].artwork}
                        alt={analytics.topArtists[0].artist}
                        iconClassName="h-6 w-6 text-[var(--text-3)]"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--text)] truncate">
                        {analytics.topArtists[0].artist}
                      </p>
                      <p className="text-xs text-[var(--text-2)] mt-0.5">
                        {analytics.topArtists[0].plays} plays ·{' '}
                        {formatListeningDuration(analytics.topArtists[0].listenedSec)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {analytics.topTracks[0] && (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 space-y-3 shadow-xs">
                  <span className="text-[10px] font-mono font-semibold uppercase tracking-wider text-[var(--accent)]">
                    #1 Most Replayed
                  </span>
                  <div className="flex items-center gap-3">
                    <div className="h-16 w-16 rounded-xl overflow-hidden bg-[var(--surface)] shrink-0 shadow-sm">
                      <TrackArtwork
                        src={analytics.topTracks[0].track.artwork}
                        alt={analytics.topTracks[0].track.title}
                        iconClassName="h-6 w-6 text-[var(--text-3)]"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--text)] truncate">
                        {analytics.topTracks[0].track.title}
                      </p>
                      <p className="text-xs text-[var(--text-2)] truncate mt-0.5">
                        {analytics.topTracks[0].track.artist} · {analytics.topTracks[0].plays} plays
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Top 5 Tracks Leaderboard */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 space-y-2.5 shadow-xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-2)]">
                Your Top 5 Songs ({selectedYear})
              </p>
              {analytics.topTracks.slice(0, 5).map((entry, idx) => {
                const maxPlays = Math.max(1, analytics.topTracks[0]?.plays ?? 1);
                const pct = Math.max(12, Math.round((entry.plays / maxPlays) * 100));
                return (
                  <div key={entry.track.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => void playTrack(entry.track)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left hover:text-[var(--accent)] cursor-pointer"
                      >
                        <span className="font-mono font-semibold text-[var(--text-3)] w-4 shrink-0">
                          {idx + 1}
                        </span>
                        <span className="truncate font-medium text-[var(--text)]">
                          {entry.track.title}
                        </span>
                        <span className="truncate text-[var(--text-3)] hidden sm:inline">
                          · {entry.track.artist}
                        </span>
                      </button>
                      <span className="font-mono text-[11px] text-[var(--text-2)] shrink-0">
                        {entry.plays}x
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--surface)] overflow-hidden ml-6">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]/85 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Top Tracks, Top Artists, Listening Clock */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Tracks */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text)]">Top Tracks</h2>
          {analytics.topTracks.length === 0 ? (
            <p className="text-xs text-[var(--text-3)] py-4">No track history yet for {selectedYear}.</p>
          ) : (
            <div className="space-y-1.5">
              {analytics.topTracks.slice(0, 8).map((entry, idx) => (
                <div
                  key={entry.track.id}
                  className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-[var(--surface)] transition-colors"
                >
                  <span className="text-xs font-mono text-[var(--text-3)] w-4">{idx + 1}</span>
                  <div className="h-9 w-9 rounded-md overflow-hidden bg-[var(--surface)] shrink-0">
                    <TrackArtwork
                      src={entry.track.artwork}
                      alt={entry.track.title}
                      iconClassName="h-4 w-4 text-[var(--text-3)]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void playTrack(entry.track)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="text-xs font-medium text-[var(--text)] truncate">{entry.track.title}</p>
                    <p className="text-[11px] text-[var(--text-2)] truncate">{entry.track.artist}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void playRadio(entry.track)}
                    title="Start Radio from track"
                    aria-label={`Start Radio from ${entry.track.title}`}
                    className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-[var(--accent)] hover:bg-[var(--surface)] cursor-pointer"
                  >
                    <Radio className="h-3.5 w-3.5" />
                  </button>
                  <span className="text-[11px] font-mono text-[var(--text-2)] tabular-nums w-12 text-right">
                    {entry.plays} plays
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 24-Hour Listening Clock + Top Artists */}
        <div className="space-y-6">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
                <Clock className="h-4 w-4 text-[var(--accent)]" />
                <span>24-Hour Listening Clock</span>
              </h2>
              <span className="text-[11px] font-mono text-[var(--text-2)]">
                Peak {String(analytics.peakHour).padStart(2, '0')}:00
              </span>
            </div>
            <div className="h-24 flex items-end gap-1 pt-2">
              {analytics.hourBuckets.map((count, hour) => {
                const heightPct = count > 0 ? Math.max(10, Math.round((count / maxHour) * 100)) : 4;
                return (
                  <div
                    key={hour}
                    title={`${String(hour).padStart(2, '0')}:00 — ${count} plays`}
                    className="flex-1 flex flex-col items-center gap-1 h-full justify-end"
                  >
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t transition-all ${
                        count > 0 ? 'bg-[var(--accent)]/80 hover:bg-[var(--accent)]' : 'bg-[var(--surface)]'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-3)]">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>23:00</span>
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text)]">Top Artists</h2>
            {analytics.topArtists.length === 0 ? (
              <p className="text-xs text-[var(--text-3)]">Listen to tracks to populate top artists.</p>
            ) : (
              <div className="space-y-2">
                {analytics.topArtists.slice(0, 5).map((art, idx) => (
                  <div key={art.artist} className="flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="font-mono text-[var(--text-3)] w-4">{idx + 1}</span>
                      <span className="truncate font-medium text-[var(--text)]">{art.artist}</span>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--text-2)] shrink-0">
                      {art.plays} plays · {formatListeningDuration(art.listenedSec)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Live Scrobble Log + Optional Last.fm Scrobbler Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">Scrobble Milestone Log (50% / 4m)</h2>
            </div>
            {scrobbleLog.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearScrobbleLog();
                  setScrobbleLog([]);
                }}
                className="text-[11px] text-[var(--text-3)] hover:text-rose-300 cursor-pointer"
              >
                Clear log
              </button>
            )}
          </div>

          {currentTrack && (
            <div className="rounded-lg bg-[var(--surface)] px-3 py-2 text-[11px] text-[var(--text-2)] flex items-center justify-between gap-2">
              <span className="truncate">
                Active: <strong>{currentTrack.title}</strong>
              </span>
              <span className="font-mono text-[var(--accent)] shrink-0">
                {formatDuration(sessionListenedSec)} / {formatDuration(sessionThresholdSec)}
              </span>
            </div>
          )}

          {scrobbleLog.length === 0 ? (
            <p className="text-xs text-[var(--text-3)] py-3">
              Scrobbles automatically fire when a track plays past 50% of its duration or 4 minutes.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {scrobbleLog.slice(0, 15).map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg bg-white/[0.03] border border-[var(--border)] px-3 py-2 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-[var(--text)] font-medium truncate">{entry.title}</p>
                    <p className="text-[11px] text-[var(--text-2)] truncate">
                      {entry.artist} · {formatDuration(entry.listenedSec)} /{' '}
                      {formatDuration(entry.thresholdSec)} threshold
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-mono shrink-0 ${
                      entry.remoteStatus === 'sent'
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : entry.remoteStatus === 'failed'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-[var(--surface)] text-[var(--text-2)]'
                    }`}
                  >
                    {entry.remoteStatus}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Optional Last.fm Integration */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Disc3 className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">Last.fm Scrobbling (Optional)</h2>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={lfmConfig.enabled}
              aria-label="Toggle Last.fm scrobbling"
              onClick={() => {
                const next = { ...lfmConfig, enabled: !lfmConfig.enabled };
                setLfmConfig(next);
                saveLastFmConfig(next);
              }}
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                lfmConfig.enabled ? 'bg-[var(--accent)]' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-black transition-transform ${
                  lfmConfig.enabled ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <form onSubmit={handleSaveLfm} className="space-y-2.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                id="lfm-api-key"
                name="lfmApiKey"
                type="text"
                value={lfmConfig.apiKey}
                onChange={(e) => setLfmConfig({ ...lfmConfig, apiKey: e.target.value })}
                placeholder="Last.fm API Key"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              />
              <input
                id="lfm-api-secret"
                name="lfmApiSecret"
                type="password"
                value={lfmConfig.apiSecret}
                onChange={(e) => setLfmConfig({ ...lfmConfig, apiSecret: e.target.value })}
                placeholder="Last.fm API Secret"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                id="lfm-session-key"
                name="lfmSessionKey"
                type="text"
                value={lfmConfig.sessionKey}
                onChange={(e) => setLfmConfig({ ...lfmConfig, sessionKey: e.target.value })}
                placeholder="Session Key (sk) — auto-filled via Auth"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              />
              <input
                id="lfm-username"
                name="lfmUsername"
                type="text"
                value={lfmConfig.username}
                onChange={(e) => setLfmConfig({ ...lfmConfig, username: e.target.value })}
                placeholder="Last.fm Username"
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-3 py-1.5 font-medium text-[var(--text)] cursor-pointer"
                >
                  Save Credentials
                </button>
                {lfmConfig.apiKey && (
                  <a
                    href={getLastFmAuthUrl(lfmConfig.apiKey, window.location.href)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)]/15 border border-[var(--accent)]/30 hover:bg-[var(--accent)]/25 px-3 py-1.5 font-medium text-[var(--accent)]"
                  >
                    <span>Authorize Last.fm</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {playHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearPlayHistory()}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--text-3)] hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Reset Stats History</span>
                </button>
              )}
            </div>
            {lfmStatus && <p className="text-[11px] text-[var(--accent)]">{lfmStatus}</p>}
          </form>
        </section>
      </div>
    </div>
  );
}
