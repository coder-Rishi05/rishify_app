import { create } from 'zustand';

export type Talkativeness = 'chatty' | 'normal' | 'quiet' | 'silent';
export type CompanionLanguage = 'en' | 'hinglish';
export type TypewriterSpeed = 'slow' | 'normal' | 'fast' | 'instant';
export type CompanionAnchor = 'bottom-right' | 'bottom-left' | 'top-right';
export type CompanionCharacter = 'rishi' | 'snowman';

const SETTINGS_KEY = 'rishify_companion_v1';

export interface CompanionSettings {
  enabled: boolean;
  character: CompanionCharacter;
  snowmanName: string;
  displayName: string;
  talkativeness: Talkativeness;
  language: CompanionLanguage;
  typewriterSpeed: TypewriterSpeed;
  anchor: CompanionAnchor;
  scale: 1 | 2 | 3 | 4;
  opacity: number;
  reactToEvents: boolean;
  introSeen: boolean;
  tourSeen: boolean;
  offsetX: number;
  offsetY: number;
  pokeCount: number;
}

const DEFAULT_COMPANION: CompanionSettings = {
  enabled: true,
  character: 'rishi',
  snowmanName: 'Snowy',
  displayName: '',
  talkativeness: 'normal',
  language: 'en',
  typewriterSpeed: 'normal',
  anchor: 'bottom-right',
  scale: 2,
  opacity: 0.92,
  reactToEvents: true,
  introSeen: false,
  tourSeen: false,
  offsetX: 0,
  offsetY: 0,
  pokeCount: 0,
};

function load(): CompanionSettings {
  if (typeof window === 'undefined') return DEFAULT_COMPANION;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_COMPANION;
    return { ...DEFAULT_COMPANION, ...(JSON.parse(raw) as Partial<CompanionSettings>) };
  } catch {
    return DEFAULT_COMPANION;
  }
}

function save(s: CompanionSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

interface CompanionStore extends CompanionSettings {
  update: (patch: Partial<CompanionSettings>) => void;
  resetPosition: () => void;
}

export const useCompanionStore = create<CompanionStore>((set, get) => ({
  ...load(),
  update: (patch) => {
    const current = get();
    const next: CompanionSettings = {
      enabled: current.enabled,
      character: current.character,
      snowmanName: current.snowmanName,
      displayName: current.displayName,
      talkativeness: current.talkativeness,
      language: current.language,
      typewriterSpeed: current.typewriterSpeed,
      anchor: current.anchor,
      scale: current.scale,
      opacity: current.opacity,
      reactToEvents: current.reactToEvents,
      introSeen: current.introSeen,
      tourSeen: current.tourSeen,
      offsetX: current.offsetX,
      offsetY: current.offsetY,
      pokeCount: current.pokeCount,
      ...patch,
    };
    save(next);
    set(next);
  },
  resetPosition: () => {
    const current = get();
    const next = { ...current, offsetX: 0, offsetY: 0 };
    save(next);
    set({ offsetX: 0, offsetY: 0 });
  },
}));
