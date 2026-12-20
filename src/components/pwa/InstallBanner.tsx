import { useEffect, useState } from 'react';
import { Download, RefreshCw, X } from 'lucide-react';
import { pwaController, type PwaSnapshot } from '../../lib/pwa';

export function usePwaState(): PwaSnapshot {
  const [snap, setSnap] = useState<PwaSnapshot>(() => pwaController.getSnapshot());

  useEffect(() => {
    return pwaController.subscribe(setSnap);
  }, []);

  return snap;
}

export function InstallBanner() {
  const pwa = usePwaState();

  if (pwa.updateReady) {
    return (
      <div
        role="status"
        className="fixed left-4 sm:left-auto right-4 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] lg:bottom-24 z-50 flex items-center justify-between gap-3 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--accent)]/40 bg-[var(--surface-container-high)]/95 backdrop-blur px-3.5 py-2.5 text-xs text-[var(--text)] shadow-2xl"
      >
        <RefreshCw className="h-4 w-4 text-[var(--accent)] shrink-0" />
        <span>New version ready</span>
        <button
          type="button"
          onClick={() => pwaController.applyUpdate()}
          className="rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold px-2.5 py-1 cursor-pointer"
        >
          Reload
        </button>
      </div>
    );
  }

  if (!pwa.canInstall || pwa.isStandalone || pwa.dismissed) {
    return null;
  }

  return (
    <div
      role="region"
      aria-label="Install Rishify app"
      className="fixed inset-x-4 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] lg:inset-x-auto lg:right-4 lg:bottom-6 z-40 flex items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--surface-container-high)]/95 backdrop-blur px-3.5 py-2.5 text-xs text-[var(--text)] shadow-2xl"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <Download className="h-4 w-4 text-[var(--accent)] shrink-0" />
        <div className="min-w-0">
          <p className="font-semibold text-[var(--text)] truncate">Install Rishify</p>
          <p className="text-[11px] text-[var(--text-2)] truncate">
            Full-screen app with offline shell
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void pwaController.promptInstall()}
          className="rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] font-semibold px-3 py-1.5 cursor-pointer"
        >
          Install
        </button>
        <button
          type="button"
          onClick={() => pwaController.dismissInstallPrompt()}
          aria-label="Dismiss install prompt"
          className="p-1 text-[var(--text-2)] hover:text-[var(--text)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
