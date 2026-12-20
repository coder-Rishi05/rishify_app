import { create } from 'zustand';
import {
  api,
  ApiError,
  clearStoredPassphrase,
  getStoredPassphrase,
  setStoredPassphrase,
  type HealthResponse,
} from '../lib/api';

import { isStandaloneApp } from '../lib/nativeExtractor';

type AuthStatus = 'checking' | 'locked' | 'authenticated';

interface UiState {
  authStatus: AuthStatus;
  authError: string | null;
  oauthEnabled: boolean;
  isOnline: boolean;
  queueOpen: boolean;
  eqOpen: boolean;
  nowPlayingOpen: boolean;
  health: HealthResponse | null;
  initAuth: () => Promise<void>;
  unlock: (passphrase: string) => Promise<boolean>;
  lock: () => void;
  refreshHealth: () => Promise<void>;
  setOnline: (online: boolean) => void;
  setQueueOpen: (open: boolean) => void;
  toggleQueueOpen: () => void;
  setEqOpen: (open: boolean) => void;
  toggleEqOpen: () => void;
  setNowPlayingOpen: (open: boolean) => void;
  toggleNowPlayingOpen: () => void;
  closeAllOverlays: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  // Zero-login standalone app (Android APK & Windows EXE): start authenticated!
  authStatus: isStandaloneApp()
    ? 'authenticated'
    : getStoredPassphrase()
      ? 'checking'
      : 'locked',
  authError: null,
  oauthEnabled: false,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  queueOpen: false,
  eqOpen: false,
  nowPlayingOpen: false,
  health: null,

  initAuth: async () => {
    if (isStandaloneApp()) {
      set({ authStatus: 'authenticated', authError: null });
      return;
    }
    const token = getStoredPassphrase();
    if (!token) {
      set({ authStatus: 'locked', authError: null });
      return;
    }

    // If already offline on reload, trust locally saved passphrase so Dexie Library works offline
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      set({ authStatus: 'authenticated', isOnline: false, authError: null });
      return;
    }

    set({ authStatus: 'checking', authError: null });
    try {
      const res = await api.verifyAuth();
      set({ authStatus: 'authenticated', oauthEnabled: res.oauthEnabled, authError: null });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredPassphrase();
        set({ authStatus: 'locked', authError: 'Saved passphrase was rejected.' });
      } else {
        // Network failure/offline: keep local session unlocked so offline Library remains accessible
        set({ authStatus: 'authenticated', authError: null });
      }
    }
  },

  unlock: async (passphrase: string) => {
    const trimmed = passphrase.trim();
    if (!trimmed) {
      set({ authError: 'Enter your passphrase.' });
      return false;
    }

    setStoredPassphrase(trimmed);
    set({ authStatus: 'checking', authError: null });
    try {
      const res = await api.verifyAuth();
      set({ authStatus: 'authenticated', oauthEnabled: res.oauthEnabled, authError: null });
      return true;
    } catch (err) {
      clearStoredPassphrase();
      const message =
        err instanceof ApiError && err.status === 401
          ? 'Incorrect passphrase.'
          : err instanceof Error
            ? err.message
            : 'Verification failed.';
      set({ authStatus: 'locked', authError: message });
      return false;
    }
  },

  lock: () => {
    clearStoredPassphrase();
    set({ authStatus: 'locked', authError: null });
  },

  refreshHealth: async () => {
    try {
      const health = await api.checkHealth();
      set({ health });
    } catch {
      set({ health: null });
    }
  },

  setOnline: (online: boolean) => set({ isOnline: online }),
  setQueueOpen: (open: boolean) =>
    set((s) => ({
      queueOpen: open,
      eqOpen: open ? false : s.eqOpen,
      nowPlayingOpen: open ? false : s.nowPlayingOpen,
    })),
  toggleQueueOpen: () =>
    set((s) => {
      const next = !s.queueOpen;
      return {
        queueOpen: next,
        eqOpen: next ? false : s.eqOpen,
        nowPlayingOpen: next ? false : s.nowPlayingOpen,
      };
    }),
  setEqOpen: (open: boolean) =>
    set((s) => ({
      eqOpen: open,
      queueOpen: open ? false : s.queueOpen,
      nowPlayingOpen: open ? false : s.nowPlayingOpen,
    })),
  toggleEqOpen: () =>
    set((s) => {
      const next = !s.eqOpen;
      return {
        eqOpen: next,
        queueOpen: next ? false : s.queueOpen,
        nowPlayingOpen: next ? false : s.nowPlayingOpen,
      };
    }),
  setNowPlayingOpen: (open: boolean) =>
    set((s) => ({
      nowPlayingOpen: open,
      queueOpen: open ? false : s.queueOpen,
      eqOpen: open ? false : s.eqOpen,
    })),
  toggleNowPlayingOpen: () =>
    set((s) => {
      const next = !s.nowPlayingOpen;
      return {
        nowPlayingOpen: next,
        queueOpen: next ? false : s.queueOpen,
        eqOpen: next ? false : s.eqOpen,
      };
    }),
  closeAllOverlays: () =>
    set({
      queueOpen: false,
      eqOpen: false,
      nowPlayingOpen: false,
    }),
}));
