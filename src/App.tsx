import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { PassphraseGate } from './components/auth/PassphraseGate';
import { Companion } from './components/companion/Companion';
import { CommandPalette } from './components/layout/CommandPalette';
import { MobileNav } from './components/layout/MobileNav';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { EQPanel } from './components/player/EQPanel';
import { NowPlaying } from './components/player/NowPlaying';
import { PlayerBar } from './components/player/PlayerBar';
import { QueueDrawer } from './components/player/QueueDrawer';
import { InstallBanner } from './components/pwa/InstallBanner';
import { RishifyMark } from './components/splash/RishifyMark';
import { Splash } from './components/splash/Splash';
import { useMediaSession } from './lib/hooks/useMediaSession';
import { useShortcuts } from './lib/hooks/useShortcuts';
import { isDesktopApp } from './lib/nativeExtractor';
import { bindAndroidBackButton, hideNativeSplash } from './lib/nativeShell';
import { CatalogPlaylist } from './routes/CatalogPlaylist';
import { Home } from './routes/Home';
import { Library } from './routes/Library';
import { Playlist } from './routes/Playlist';
import { Search } from './routes/Search';
import { Settings } from './routes/Settings';
import { Stats } from './routes/Stats';
import { Video } from './routes/Video';
import { usePlayerStore } from './store/player';
import { useUiStore } from './store/ui';
import { ThemeProvider } from './theme/ThemeProvider';

function RouteOverlayGuard() {
  const location = useLocation();
  useEffect(() => {
    useUiStore.getState().closeAllOverlays();
  }, [location.pathname, location.search]);
  return null;
}

function AuthenticatedDeck() {
  useMediaSession();
  useShortcuts();
  const hasQueue = usePlayerStore((s) => s.queue.length > 0);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Ctrl/Cmd + K opens Command Palette; Escape closes active overlays
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === 'Escape') {
        if (paletteOpen) {
          setPaletteOpen(false);
        } else {
          useUiStore.getState().closeAllOverlays();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen]);

  // Android hardware Back button closes active sheets before exiting
  useEffect(() => {
    return bindAndroidBackButton(() => {
      if (paletteOpen) {
        setPaletteOpen(false);
        return true;
      }
      const ui = useUiStore.getState();
      if (ui.nowPlayingOpen) {
        ui.setNowPlayingOpen(false);
        return true;
      }
      if (ui.eqOpen) {
        ui.setEqOpen(false);
        return true;
      }
      if (ui.queueOpen) {
        ui.setQueueOpen(false);
        return true;
      }
      return false;
    });
  }, [paletteOpen]);

  const Router = isDesktopApp() ? HashRouter : BrowserRouter;

  return (
    <Router>
      <RouteOverlayGuard />
      <div className="h-screen bg-[var(--bg-base)] text-[var(--text)] flex overflow-hidden">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 lg:m-2 lg:rf-panel overflow-hidden">
          <TopBar onOpenCommandPalette={() => setPaletteOpen(true)} />
          <main
            id="main-scroll"
            className={`flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-4 lg:p-7 ${
              hasQueue ? 'pb-40 lg:pb-28' : 'pb-24 lg:pb-8'
            }`}
          >
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/search" element={<Search />} />
              <Route path="/library" element={<Library />} />
              <Route path="/playlist/:id" element={<Playlist />} />
              <Route path="/catalog/:playlistId" element={<CatalogPlaylist />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/video" element={<Video />} />
              <Route path="/video/:videoId" element={<Video />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
        <QueueDrawer />
        <EQPanel />
        <NowPlaying />
        <InstallBanner />
        <PlayerBar />
        <MobileNav />
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <Companion appReady={true} />
      </div>
    </Router>
  );
}

export function App() {
  const { authStatus, initAuth, refreshHealth, setOnline } = useUiStore();
  const [splashDone, setSplashDone] = useState(false);
  const handleSplashDone = useCallback(() => setSplashDone(true), []);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void refreshHealth();
    };
    const onOffline = () => {
      setOnline(false);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void refreshHealth();
    void initAuth();
    void hideNativeSplash();

    const healthInterval = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void refreshHealth();
      }
    }, 5 * 60 * 1000);

    return () => {
      window.clearInterval(healthInterval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [initAuth, refreshHealth, setOnline]);

  return (
    <ThemeProvider>
      {!splashDone && (
        <Splash ready={authStatus !== 'checking'} onDone={handleSplashDone} />
      )}

      {authStatus === 'checking' ? (
        <div className="min-h-screen bg-[var(--bg-base)] flex items-center justify-center text-[var(--text-2)]">
          <div className="flex items-center gap-3 text-sm text-[var(--accent)]">
            <RishifyMark size={28} live={true} staticMark={false} />
            <span className="text-[var(--text-2)]">Connecting to deck...</span>
          </div>
        </div>
      ) : authStatus === 'locked' ? (
        <PassphraseGate />
      ) : (
        <AuthenticatedDeck />
      )}
    </ThemeProvider>
  );
}

export default App;
