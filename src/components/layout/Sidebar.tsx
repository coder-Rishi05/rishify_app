import { useState, type FormEvent } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  Heart,
  Home,
  Library,
  ListMusic,
  Palette,
  Plus,
  Search,
  Settings,
  Youtube,
} from 'lucide-react';
import { createPlaylist } from '../../lib/db/queries';
import { db } from '../../lib/db/schema';
import { usePlayerStore } from '../../store/player';
import { useThemeStore } from '../../store/theme';
import { useUiStore } from '../../store/ui';
import { ImportYouTubePlaylistModal } from '../playlist/ImportYouTubePlaylistModal';
import { RishifyMark } from '../splash/RishifyMark';

const navItems = [
  { to: '/', label: 'Home', icon: Home, tour: 'nav-home' },
  { to: '/search', label: 'Search', icon: Search, tour: 'nav-search' },
  { to: '/library', label: 'Library', icon: Library, tour: 'nav-library' },
  { to: '/stats', label: 'Stats', icon: BarChart3, tour: 'nav-stats' },
  { to: '/settings', label: 'Settings', icon: Settings, tour: 'nav-settings' },
];

export function Sidebar() {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [importingYt, setImportingYt] = useState(false);
  const [name, setName] = useState('');
  const isPlaying = usePlayerStore((s) => s.status === 'playing');
  const theme = useThemeStore((s) => s.theme);
  const isPixel = theme === 'pixel' || theme === 'pixel-gb';

  const playlists = useLiveQuery(
    () => db.playlists.orderBy('updatedAt').reverse().toArray(),
    [],
  );
  const favCount = useLiveQuery(() => db.favorites.count(), []) ?? 0;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const id = await createPlaylist(trimmed);
    setName('');
    setCreating(false);
    navigate(`/playlist/${id}`);
  };

  return (
    <aside
      className="hidden lg:flex lg:flex-col lg:shrink-0 rf-panel p-3.5 gap-5 m-2 mr-0"
      style={{ width: 'var(--sidebar-w)' }}
    >
      <div className="flex items-center justify-between px-1.5 pt-0.5">
        <div className="flex items-center gap-2.5">
          <div
            className="h-9 w-9 flex items-center justify-center text-[var(--accent)]"
            style={{
              borderRadius: isPixel ? '0px' : '28%',
              backgroundColor: 'var(--surface)',
              border: 'var(--border-width) solid var(--border)',
            }}
          >
            <RishifyMark size={22} live={isPlaying} staticMark={!isPlaying} pixel={isPixel} />
          </div>
          <div>
            <span className="font-bold tracking-tight text-[var(--text)] text-base lowercase block leading-none">
              rishify
            </span>
            <span
              className="block text-[10px] text-[var(--text-3)] mt-1"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {isPlaying ? 'playing' : 'personal deck'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => navigate('/settings?tab=appearance')}
          aria-label="Open Theme Studio"
          title="Theme Studio"
          data-tour="theme-studio"
          className="p-2 rounded-lg text-[var(--text-3)] hover:text-[var(--accent)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          <Palette className="h-4 w-4" />
        </button>
      </div>

      <nav className="space-y-1">
        {navItems.map(({ to, label, icon: Icon, tour }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            data-tour={tour}
            onClick={() => useUiStore.getState().closeAllOverlays()}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-[var(--surface-hover)] text-[var(--text)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
              }`
            }
            style={{ borderRadius: 'var(--radius-md)' }}
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={`h-[18px] w-[18px] ${isActive ? 'text-[var(--accent)]' : ''}`}
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="flex-1 flex flex-col min-h-0 border-t border-[var(--border)] pt-3.5">
        <div className="flex items-center justify-between px-2 mb-2.5">
          <span className="text-xs font-medium text-[var(--text-3)]">Playlists</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setImportingYt(true)}
              aria-label="Import YouTube playlist"
              title="Import YouTube playlist"
              className="p-1.5 rounded-md text-[var(--text-3)] hover:text-red-400 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <Youtube className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              aria-label="New playlist"
              title="New playlist"
              className="p-1.5 rounded-md text-[var(--text-3)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {creating && (
          <form onSubmit={handleCreate} className="mb-2.5 px-1 flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Playlist name..."
              className="flex-1 min-w-0 bg-[var(--bg-base)] border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
              style={{ borderRadius: 'var(--radius-sm)' }}
            />
            <button
              type="submit"
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-2.5 py-1.5 cursor-pointer"
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              Add
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
          <NavLink
            to="/library?tab=favorites"
            className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] transition-colors"
            style={{ borderRadius: 'var(--radius-sm)' }}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <span
                className="h-6 w-6 flex items-center justify-center shrink-0"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)',
                }}
              >
                <Heart className="h-3.5 w-3.5 text-[var(--accent)] fill-current" />
              </span>
              <span className="truncate font-medium">Favorites</span>
            </span>
            <span className="text-[11px] tabular-nums text-[var(--text-3)]">{favCount}</span>
          </NavLink>

          {playlists?.map((pl) => (
            <NavLink
              key={pl.id}
              to={`/playlist/${pl.id}`}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? 'bg-[var(--surface-hover)] text-[var(--text)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)]'
                }`
              }
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <ListMusic className="h-4 w-4 shrink-0 text-[var(--text-3)]" />
                <span className="truncate">{pl.name}</span>
              </span>
              <span className="text-[11px] tabular-nums text-[var(--text-3)] shrink-0">
                {pl.tracks.length}
              </span>
            </NavLink>
          ))}

          {playlists && playlists.length === 0 && !creating && (
            <p className="px-2.5 py-2 text-[11px] text-[var(--text-3)]">
              No playlists yet. Create one or import from YouTube.
            </p>
          )}
        </div>
      </div>

      <ImportYouTubePlaylistModal open={importingYt} onClose={() => setImportingYt(false)} />
    </aside>
  );
}
