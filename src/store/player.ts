import { create } from 'zustand';
import { audioEngine, type EngineSnapshot } from '../lib/engine';
import type { RepeatMode, TrackDTO } from '../types/track';

interface PlayerStore extends EngineSnapshot {
  playTrack: (track: TrackDTO) => Promise<void>;
  playQueue: (tracks: TrackDTO[], startIndex?: number) => Promise<void>;
  playShuffled: (tracks: TrackDTO[]) => Promise<void>;
  enqueue: (track: TrackDTO) => void;
  playNextInQueue: (track: TrackDTO) => void;
  moveQueueItem: (fromIndex: number, toIndex: number) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  jumpToQueueIndex: (index: number) => Promise<void>;
  setTrackUnavailable: (track: TrackDTO, unavailable?: boolean) => void;
  togglePlay: () => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  seek: (seconds: number) => void;
  next: () => Promise<void>;
  prev: () => Promise<void>;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setRepeat: (mode: RepeatMode) => void;
  cycleRepeat: () => void;
  toggleShuffle: () => void;
  setEQPreset: (name: string, gains: number[]) => void;
  setEQGains: (gains: number[], presetName?: string) => void;
  resetEQ: () => void;
  setFadeSeconds: (seconds: number) => void;
  setGapless: (enabled: boolean) => void;
  setNormalization: (enabled: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  startSleepTimer: (minutes: number) => void;
  setSleepEndOfTrack: () => void;
  clearSleepTimer: () => void;
  setOutputDevice: (deviceId: string) => Promise<boolean>;
  setAutoplayRadio: (enabled: boolean) => void;
  playRadio: (seedTrack: TrackDTO) => Promise<void>;
  clearError: () => void;
}

export const usePlayerStore = create<PlayerStore>(() => ({
  ...audioEngine.getSnapshot(),
  playTrack: (track) => audioEngine.playTrack(track),
  playQueue: (tracks, startIndex) => audioEngine.playQueue(tracks, startIndex),
  playShuffled: (tracks) => audioEngine.playShuffled(tracks),
  enqueue: (track) => audioEngine.enqueue(track),
  playNextInQueue: (track) => audioEngine.playNextInQueue(track),
  moveQueueItem: (fromIndex, toIndex) => audioEngine.moveQueueItem(fromIndex, toIndex),
  removeFromQueue: (index) => audioEngine.removeFromQueue(index),
  clearQueue: () => audioEngine.clearQueue(),
  jumpToQueueIndex: (index) => audioEngine.jumpToQueueIndex(index),
  setTrackUnavailable: (track, unavailable) => audioEngine.setTrackUnavailable(track, unavailable),
  togglePlay: () => audioEngine.togglePlay(),
  pause: () => audioEngine.pause(),
  resume: () => audioEngine.resume(),
  seek: (seconds) => audioEngine.seek(seconds),
  next: () => audioEngine.next(),
  prev: () => audioEngine.prev(),
  setVolume: (volume) => audioEngine.setVolume(volume),
  toggleMute: () => audioEngine.toggleMute(),
  setRepeat: (mode) => audioEngine.setRepeat(mode),
  cycleRepeat: () => audioEngine.cycleRepeat(),
  toggleShuffle: () => audioEngine.toggleShuffle(),
  setEQPreset: (name, gains) => audioEngine.setEQPreset(name, gains),
  setEQGains: (gains, presetName) => audioEngine.setEQGains(gains, presetName),
  resetEQ: () => audioEngine.resetEQ(),
  setFadeSeconds: (seconds) => audioEngine.setFadeSeconds(seconds),
  setGapless: (enabled) => audioEngine.setGapless(enabled),
  setNormalization: (enabled) => audioEngine.setNormalization(enabled),
  setPlaybackRate: (rate) => audioEngine.setPlaybackRate(rate),
  startSleepTimer: (minutes) => audioEngine.startSleepTimer(minutes),
  setSleepEndOfTrack: () => audioEngine.setSleepEndOfTrack(),
  clearSleepTimer: () => audioEngine.clearSleepTimer(),
  setOutputDevice: (deviceId) => audioEngine.setOutputDevice(deviceId),
  setAutoplayRadio: (enabled) => audioEngine.setAutoplayRadio(enabled),
  playRadio: (seedTrack) => audioEngine.playRadio(seedTrack),
  clearError: () => audioEngine.clearError(),
}));

audioEngine.subscribe((snapshot) => {
  usePlayerStore.setState(snapshot);
});
