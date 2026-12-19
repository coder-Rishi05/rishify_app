import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Command,
  Home,
  Library,
  Palette,
  Pause,
  Play,
  Search,
  Settings,
  SlidersHorizontal,
} from 'lucide-react';
import { companionBus } from '../../companion/bus';
import { usePlayerStore } from '../../store/player';
import { useThemeStore } from '../../store/theme';
import { useUiStore } from '../../store/ui';
import { BUILT_IN_THEMES } from '../../theme/presets';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: typeof Home;
  action: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const { status, togglePlay } = usePlayerStore();
  const { setTheme, theme } = useThemeStore();
  const { toggleEqOpen, toggleQueueOpen, toggleNowPlayingOpen } = useUiStore();

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: 'nav-home', group: 'Navigate', label: 'Go to Home', icon: Home, action: () => navigate('/') },
      { id: 'nav-search', group: 'Navigate', label: 'Go to Search', icon: Search, action: () => navigate('/search') },
      { id: 'nav-library', group: 'Navigate', label: 'Go to Library', icon: Library, action: () => navigate('/library') },
      { id: 'nav-stats', group: 'Navigate', label: 'Go to Stats', icon: BarChart3, action: () => navigate('/stats') },
      { id: 'nav-settings', group: 'Navigate', label: 'Go to Settings', icon: Settings, action: () => navigate('/settings') },
      { id: 'nav-studio', group: 'Navigate', label: 'Open Theme Studio', icon: Palette, action: () => navigate('/settings?tab=studio') },
      {
        id: 'act-play',
        group: 'Playback',
        label: status === 'playing' ? 'Pause playback' : 'Resume playback',
        hint: 'Space',
        icon: status === 'playing' ? Pause : Play,
        action: () => void togglePlay(),
      },
      { id: 'act-eq', group: 'Playback', label: 'Toggle Equalizer', icon: SlidersHorizontal, action: toggleEqOpen },
      { id: 'act-queue', group: 'Playback', label: 'Toggle Queue', icon: Library, action: toggleQueueOpen },
      { id: 'act-lyrics', group: 'Playback', label: 'Toggle Now Playing & Lyrics', icon: Command, action: toggleNowPlayingOpen },
    ];

    const themeItems: CommandItem[] = BUILT_IN_THEMES.map((t) => ({
      id: `theme-${t.id}`,
      group: 'Themes',
      label: `Switch theme: ${t.name}`,
      hint: theme === t.id ? 'Active' : t.mood,
      icon: Palette,
      action: () => {
        setTheme(t.id);
        companionBus.emit({ type: 'theme-changed', theme: t.name });
      },
    }));

    return [...base, ...themeItems];
  }, [navigate, status, togglePlay, toggleEqOpen, toggleQueueOpen, toggleNowPlayingOpen, setTheme, theme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        (i.hint && i.hint.toLowerCase().includes(q)),
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        filtered[selectedIndex].action();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, filtered, selectedIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[14vh] px-4"
      style={{ backgroundColor: 'var(--scrim)', backdropFilter: 'blur(6px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rf-panel overflow-hidden rishify-surface-enter"
        style={{
          backgroundColor: 'var(--surface-container-high)',
          boxShadow: 'var(--shadow-2)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border)]">
          <Search className="h-4 w-4 text-[var(--accent)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Type a command, screen, or theme..."
            className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] px-2 py-0.5 border border-[var(--border)] text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
            style={{ borderRadius: 'var(--radius-sm)' }}
          >
            Esc
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <p className="text-xs text-[var(--text-3)] text-center py-8">
              No matching commands found.
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    item.action();
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'text-[var(--text)] hover:bg-[var(--surface-hover)]'
                  }`}
                  style={{ borderRadius: 'var(--radius-sm)' }}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  {item.hint && (
                    <span
                      className={`text-[11px] shrink-0 ${
                        active ? 'opacity-80' : 'text-[var(--text-3)]'
                      }`}
                    >
                      {item.hint}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
