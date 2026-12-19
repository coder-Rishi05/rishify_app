/**
 * Presentation-only event bus for Rishi companion (design.md §11A.1).
 * NEVER import from engine.ts or dispatch playback actions here.
 */
export type CompanionEvent =
  | { type: 'theme-changed'; theme: string }
  | { type: 'playlist-saved' }
  | { type: 'playlist-imported'; count: number }
  | { type: 'download-complete'; title?: string }
  | { type: 'download-error'; message?: string }
  | { type: 'track-unavailable' }
  | { type: 'first-favorite' }
  | { type: 'theme-saved' }
  | { type: 'photo-applied' }
  | { type: 'photo-rejected' }
  | { type: 'eq-used' }
  | { type: 'sleep-timer-set' }
  | { type: 'sleep-timer-done' }
  | { type: 'online' }
  | { type: 'offline' }
  | { type: 'typing' }
  | { type: 'replay-intro' }
  | { type: 'replay-tour' }
  | { type: 'preview-reaction'; emotion: 'wave' | 'success' | 'error' | 'sleep' }
  | { type: 'custom-quip'; text: string; emotion?: 'idle' | 'wave' | 'success' | 'error' | 'sleep' };

type Listener = (event: CompanionEvent) => void;

const listeners = new Set<Listener>();

export const companionBus = {
  emit(event: CompanionEvent): void {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // isolate companion errors
      }
    }
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
