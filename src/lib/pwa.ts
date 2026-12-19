interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export interface PwaSnapshot {
  canInstall: boolean;
  isStandalone: boolean;
  dismissed: boolean;
  updateReady: boolean;
  swRegistered: boolean;
}

type Listener = (snapshot: PwaSnapshot) => void;

const DISMISSED_KEY = 'rishify_pwa_install_dismissed_v1';

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

class PwaController {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private waitingWorker: ServiceWorker | null = null;
  private listeners = new Set<Listener>();
  private initialized = false;
  private snapshot: PwaSnapshot = {
    canInstall: false,
    isStandalone: detectStandalone(),
    dismissed: typeof window !== 'undefined' && localStorage.getItem(DISMISSED_KEY) === '1',
    updateReady: false,
    swRegistered: false,
  };

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.update({ canInstall: true, isStandalone: false });
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.update({ canInstall: false, isStandalone: true, dismissed: false });
    });

    const mql = window.matchMedia?.('(display-mode: standalone)');
    mql?.addEventListener?.('change', (e) => {
      this.update({ isStandalone: e.matches, canInstall: e.matches ? false : this.snapshot.canInstall });
    });

    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      window.addEventListener('load', () => {
        void this.registerServiceWorker();
      });
    }
  }

  private async registerServiceWorker(): Promise<void> {
    try {
      // On the very first visit clientsClaim() fires controllerchange when the new worker
      // takes control. Only a worker replacing an existing controller should reload the page.
      const hadController = Boolean(navigator.serviceWorker.controller);
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      this.update({ swRegistered: true });

      if (registration.waiting && navigator.serviceWorker.controller) {
        this.waitingWorker = registration.waiting;
        this.update({ updateReady: true });
      }

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            this.waitingWorker = installing;
            this.update({ updateReady: true });
          }
        });
      });

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing || !hadController) return;
        refreshing = true;
        window.location.reload();
      });
    } catch {
      // Service worker registration failure is non-fatal (e.g. restricted dev context)
    }
  }

  public async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!this.deferredPrompt) return 'unavailable';
    const promptEvent = this.deferredPrompt;
    this.deferredPrompt = null;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    this.update({
      canInstall: false,
      dismissed: choice.outcome === 'dismissed' ? true : this.snapshot.dismissed,
    });
    if (choice.outcome === 'dismissed') {
      try {
        localStorage.setItem(DISMISSED_KEY, '1');
      } catch {
        // ignore storage errors
      }
    }
    return choice.outcome;
  }

  public dismissInstallPrompt(): void {
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
    this.update({ dismissed: true });
  }

  public applyUpdate(): void {
    if (!this.waitingWorker) {
      window.location.reload();
      return;
    }
    this.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  }

  public getSnapshot(): PwaSnapshot {
    return this.snapshot;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private update(patch: Partial<PwaSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}

export const pwaController = new PwaController();
