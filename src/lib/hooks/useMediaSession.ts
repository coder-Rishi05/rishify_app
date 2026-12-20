import { useEffect, useRef } from 'react';
import { usePlayerStore } from '../../store/player';
import { isNativeApk, RishifyExtractor } from '../nativeExtractor';

export function useMediaSession(): void {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const playbackRate = usePlayerStore((s) => s.playbackRate);
  const resume = usePlayerStore((s) => s.resume);
  const pause = usePlayerStore((s) => s.pause);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);
  const seek = usePlayerStore((s) => s.seek);

  // Register MediaSession metadata when track changes
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    const artwork: MediaImage[] = currentTrack.artwork
      ? [
          { src: currentTrack.artwork, sizes: '96x96', type: 'image/jpeg' },
          { src: currentTrack.artwork, sizes: '256x256', type: 'image/jpeg' },
          { src: currentTrack.artwork, sizes: '512x512', type: 'image/jpeg' },
        ]
      : [];

    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album ?? 'Rishify',
      artwork,
    });
  }, [currentTrack]);

  // Register MediaSession transport handlers
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Unsupported action on this browser
      }
    };

    safeSetHandler('play', () => {
      void resume();
    });
    safeSetHandler('pause', () => {
      pause();
    });
    safeSetHandler('nexttrack', () => {
      void next();
    });
    safeSetHandler('previoustrack', () => {
      void prev();
    });
    safeSetHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seek(details.seekTime);
      }
    });
    safeSetHandler('seekbackward', (details) => {
      const offset = details.seekOffset ?? 10;
      seek(Math.max(0, usePlayerStore.getState().currentTime - offset));
    });
    safeSetHandler('seekforward', (details) => {
      const offset = details.seekOffset ?? 10;
      const dur = usePlayerStore.getState().duration;
      seek(Math.min(dur || Infinity, usePlayerStore.getState().currentTime + offset));
    });
    safeSetHandler('stop', () => {
      pause();
    });

    return () => {
      safeSetHandler('play', null);
      safeSetHandler('pause', null);
      safeSetHandler('nexttrack', null);
      safeSetHandler('previoustrack', null);
      safeSetHandler('seekto', null);
      safeSetHandler('seekbackward', null);
      safeSetHandler('seekforward', null);
      safeSetHandler('stop', null);
    };
  }, [resume, pause, next, prev, seek]);

  // Native Android MediaStyle notification + lockscreen/headset controls
  useEffect(() => {
    if (!isNativeApk() || !RishifyExtractor.addListener) return;
    let removed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    void RishifyExtractor.addListener('mediaAction', (ev) => {
      switch (ev.action) {
        case 'play':
          void resume();
          break;
        case 'pause':
          pause();
          break;
        case 'next':
          void next();
          break;
        case 'prev':
          void prev();
          break;
        case 'seek':
          if (typeof ev.position === 'number') seek(ev.position);
          break;
      }
    }).then((h) => {
      if (removed) void h.remove();
      else handle = h;
    });

    return () => {
      removed = true;
      if (handle) void handle.remove();
    };
  }, [resume, pause, next, prev, seek]);

  const lastNativeSyncRef = useRef<{ trackId: string; isPlaying: boolean; timeSec: number }>({
    trackId: '',
    isPlaying: false,
    timeSec: -1,
  });

  useEffect(() => {
    if (!isNativeApk()) return;
    if (!currentTrack) {
      if (lastNativeSyncRef.current.trackId) {
        lastNativeSyncRef.current = { trackId: '', isPlaying: false, timeSec: -1 };
        void RishifyExtractor.clearMediaNotification?.().catch(() => undefined);
      }
      return;
    }

    const isPlaying = status === 'playing' || status === 'loading' || status === 'resolving';
    const timeSec = Math.floor(currentTime);
    const prevSync = lastNativeSyncRef.current;

    // Update immediately on track/state change, or throttle position sync to every 5s
    const changedState = prevSync.trackId !== currentTrack.id || prevSync.isPlaying !== isPlaying;
    const seekJumped = Math.abs(timeSec - prevSync.timeSec) >= 5;
    if (!changedState && !seekJumped) return;

    lastNativeSyncRef.current = { trackId: currentTrack.id, isPlaying, timeSec };
    void RishifyExtractor.updateMediaNotification?.({
      title: currentTrack.title,
      artist: currentTrack.artist,
      album: currentTrack.album ?? 'Rishify',
      artwork: currentTrack.artwork,
      isPlaying,
      duration: Number.isFinite(duration) ? duration : 0,
      position: Math.max(0, currentTime),
    }).catch(() => undefined);
  }, [currentTrack, status, currentTime, duration]);

  // Sync playback state & position state every tick
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;

    if (status === 'playing' || status === 'loading' || status === 'resolving') {
      navigator.mediaSession.playbackState = 'playing';
    } else if (status === 'paused') {
      navigator.mediaSession.playbackState = 'paused';
    } else {
      navigator.mediaSession.playbackState = 'none';
    }

    if (
      typeof navigator.mediaSession.setPositionState === 'function' &&
      Number.isFinite(duration) &&
      duration > 0
    ) {
      try {
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: playbackRate || 1,
          position: Math.min(Math.max(0, currentTime), duration),
        });
      } catch {
        // Ignore transient invalid state
      }
    }
  }, [status, currentTime, duration, playbackRate]);
}
