import { useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Command,
  Download,
  ListMusic,
  LogOut,
  Mic2,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  WifiOff,
} from 'lucide-react';
import { isDesktopApp, isStandaloneApp } from '../../lib/nativeExtractor';
import { pwaController } from '../../lib/pwa';
import { usePlayerStore } from '../../store/player';
import { useThemeStore } from '../../store/theme';
import { useUiStore } from '../../store/ui';
import { usePwaState } from '../pwa/InstallBanner';
import { RishifyMark } from '../splash/RishifyMark';

interface TopBarProps {
  onOpenCommandPalette?: () => void;
}

export function TopBar({ onOpenCommandPalette }: TopBarProps) {
  const navigate = useNavigate();
  const {
    health,
    isOnline,
    queueOpen,
    toggleQueueOpen,
    eqOpen,
    toggleEqOpen,
    nowPlayingOpen,
    toggleNowPlayingOpen,
    refreshHealth,
    lock,
  } = useUiStore();
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    void refreshHealth();
    window.setTimeout(() => {
      window.location.reload();
    }, 120);
  };
  const queueLen = usePlayerStore((s) => s.queue.length);
  const isPlaying = usePlayerStore((s) => s.status === 'playing');
  const eqPreset = usePlayerStore((s) => s.eqPreset);
  const fadeSeconds = usePlayerStore((s) => s.fadeSeconds);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const theme = useThemeStore((s) => s.theme);
  const isPixel = theme === 'pixel' || theme === 'pixel-gb';
  const pwa = usePwaState();

  const hasAudioFx =
    eqPreset !== 'Flat' ||
    fadeSeconds > 0 ||
    Math.abs(playbackRate - 1) > 0.01 ||
    sleepTimerMode !== 'off';

  const desktop = isDesktopApp();
  const dragStyle = desktop ? ({ WebkitAppRegion: 'drag' } as CSSProperties) : undefined;
  const noDragStyle = desktop ? ({ WebkitAppRegion: 'no-drag' } as CSSProperties) : undefined;

  return (
    <header
      style={dragStyle}
      onDoubleClick={desktop ? () => void window.rishifyDesktop?.windowMaximize?.() : undefined}
      className="min-h-14 pt-[env(safe-area-inset-top)] shrink-0 border-b border-[var(--border)] bg-[var(--bg-elev)]/80 backdrop-blur-md px-3.5 sm:px-5 lg:px-6 flex items-center justify-between gap-3 max-w-full overflow-hidden"
    >
      <div className="flex items-center gap-3 min-w-0">
        {desktop && (
          <div
            style={noDragStyle}
            className="group/traffic flex items-center gap-2 shrink-0 pr-2 mr-1 border-r border-[var(--border)]/60"
            aria-label="Window controls"
          >
            <button
              type="button"
              onClick={() => void window.rishifyDesktop?.windowClose?.()}
              aria-label="Close window"
              title="Close"
              className="h-3.5 w-3.5 rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] flex items-center justify-center text-[9px] font-bold leading-none text-black/75 cursor-pointer hover:brightness-95 transition-transform active:scale-90"
            >
              <span className="opacity-0 group-hover/traffic:opacity-100 transition-opacity">×</span>
            </button>
            <button
              type="button"
              onClick={() => void window.rishifyDesktop?.windowMinimize?.()}
              aria-label="Minimize window"
              title="Minimize"
              className="h-3.5 w-3.5 rounded-full bg-[#febc2e] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] flex items-center justify-center text-[9px] font-bold leading-none text-black/75 cursor-pointer hover:brightness-95 transition-transform active:scale-90"
            >
              <span className="opacity-0 group-hover/traffic:opacity-100 transition-opacity">−</span>
            </button>
            <button
              type="button"
              onClick={() => void window.rishifyDesktop?.windowMaximize?.()}
              aria-label="Maximize window"
              title="Maximize"
              className="h-3.5 w-3.5 rounded-full bg-[#28c840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] flex items-center justify-center text-[9px] font-bold leading-none text-black/75 cursor-pointer hover:brightness-95 transition-transform active:scale-90"
            >
              <span className="opacity-0 group-hover/traffic:opacity-100 transition-opacity">+</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5 min-w-0 lg:hidden">
          <span className="text-[var(--accent)] flex items-center shrink-0">
            <RishifyMark size={20} live={isPlaying} staticMark={!isPlaying} pixel={isPixel} />
          </span>
          <span className="font-bold text-sm sm:text-base tracking-tight text-[var(--text)] lowercase truncate">
            rishify
          </span>
        </div>

        <div style={noDragStyle} className="hidden lg:flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="inline-flex items-center gap-2 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-3 py-1.5 text-xs text-[var(--text-3)] transition-colors cursor-pointer"
            style={{ borderRadius: 'var(--radius-md)' }}
            aria-label="Open command palette"
          >
            <Command className="h-3.5 w-3.5" />
            <span>Jump, search, switch theme...</span>
            <kbd
              className="ml-2 px-1.5 py-0.5 text-[10px] border border-[var(--border)] bg-[var(--bg-elev)] text-[var(--text-2)]"
              style={{ fontFamily: 'var(--font-mono)', borderRadius: '4px' }}
            >
              Ctrl K
            </kbd>
          </button>
        </div>
      </div>

      <div style={noDragStyle} className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {!isOnline && (
          <div
            className="inline-flex items-center gap-1.5 border border-amber-500/30 bg-amber-500/10 px-2 sm:px-2.5 py-1 text-xs text-amber-500"
            style={{ borderRadius: 'var(--radius-md)' }}
          >
            <WifiOff className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Offline</span>
          </div>
        )}

        {isOnline &&
          health &&
          ((health.staleClients?.length ?? 0) > 0 || health.canaryOk === false) && (
            <div
              className="hidden md:inline-flex items-center gap-1.5 border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-500"
              style={{ borderRadius: 'var(--radius-md)' }}
              title={`Degraded clients: ${health.staleClients?.join(', ') || 'canary failed'}`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Degraded</span>
            </div>
          )}

        <div
          className="hidden xl:inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--text-2)]"
          style={{ borderRadius: 'var(--radius-md)' }}
          title="Worker health"
        >
          <Activity
            className={`h-3.5 w-3.5 ${
              !isOnline
                ? 'text-[var(--text-3)]'
                : health?.ok
                  ? 'text-[var(--success)]'
                  : 'text-amber-500'
            }`}
          />
          <span>{!isOnline ? 'Local' : health?.ok ? 'Online' : 'Checking'}</span>
        </div>

        {pwa.canInstall && !pwa.isStandalone && (
          <button
            type="button"
            onClick={() => void pwaController.promptInstall()}
            aria-label="Install Rishify app"
            className="inline-flex items-center gap-1.5 border border-[var(--accent)]/40 bg-[var(--accent)]/15 hover:bg-[var(--accent)]/25 px-2 sm:px-2.5 py-1 text-xs font-medium text-[var(--accent)] transition-colors cursor-pointer"
            style={{ borderRadius: 'var(--radius-md)' }}
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Install</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigate('/settings?tab=appearance')}
          aria-label="Appearance and themes"
          title="Themes"
          className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-2 sm:px-2.5 py-1 text-xs text-[var(--text-2)] transition-colors cursor-pointer lg:hidden"
          style={{ borderRadius: 'var(--radius-md)' }}
        >
          <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
        </button>

        <button
          type="button"
          onClick={toggleNowPlayingOpen}
          aria-label="Open now playing and lyrics"
          aria-expanded={nowPlayingOpen}
          className={`inline-flex items-center gap-1.5 border px-2 sm:px-2.5 py-1 text-xs transition-colors cursor-pointer ${
            nowPlayingOpen
              ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-2)]'
          }`}
          style={{ borderRadius: 'var(--radius-md)' }}
        >
          <Mic2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Lyrics</span>
        </button>

        <button
          type="button"
          onClick={toggleEqOpen}
          aria-label="Open equalizer and audio effects"
          aria-expanded={eqOpen}
          className={`inline-flex items-center gap-1.5 border px-2 sm:px-2.5 py-1 text-xs transition-colors cursor-pointer ${
            eqOpen || hasAudioFx
              ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-2)]'
          }`}
          style={{ borderRadius: 'var(--radius-md)' }}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">EQ</span>
        </button>

        <button
          type="button"
          onClick={toggleQueueOpen}
          aria-label="Open queue"
          aria-expanded={queueOpen}
          className={`inline-flex items-center gap-1.5 border px-2 sm:px-2.5 py-1 text-xs transition-colors cursor-pointer ${
            queueOpen
              ? 'border-[var(--accent)]/50 bg-[var(--accent)]/15 text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-[var(--text-2)]'
          }`}
          style={{ borderRadius: 'var(--radius-md)' }}
        >
          <ListMusic className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Queue</span>
          {queueLen > 0 && <span className="tabular-nums text-[11px]">{queueLen}</span>}
        </button>

        <button
          type="button"
          onClick={handleRefresh}
          aria-label="Refresh app"
          title="Refresh (Ctrl+R)"
          className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-2 sm:px-2.5 py-1 text-xs text-[var(--text-2)] transition-colors cursor-pointer"
          style={{ borderRadius: 'var(--radius-md)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-[var(--accent)]' : ''}`} />
          <span className="hidden xl:inline">Refresh</span>
        </button>

        {!isStandaloneApp() && (
          <button
            type="button"
            onClick={lock}
            className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] px-2 sm:px-2.5 py-1 text-xs text-[var(--text-2)] transition-colors cursor-pointer"
            style={{ borderRadius: 'var(--radius-md)' }}
            title="Lock session"
            aria-label="Lock session"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </header>
  );
}
