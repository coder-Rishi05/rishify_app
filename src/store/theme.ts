import { create } from 'zustand';
import { pickReadableOnColor } from '../theme/contrast';
import {
  getThemeMeta,
  type BuiltInThemeId,
  type CoverShape,
  type CustomThemePreset,
  type Density,
  type FontPack,
  type IconStyle,
  type MotionLevel,
  type StartupAnimation,
  type SurfaceStyle,
  type ThemeId,
  type VisualizerStyle,
} from '../theme/presets';

const STORAGE_KEY = 'rishify_theme_v1';

export interface ThemeStateData {
  theme: ThemeId;
  activeCustomPreset: CustomThemePreset | null;
  fontPack: FontPack;
  density: Density;
  textSize: number; // 0.85 | 1 | 1.15 | 1.3
  motion: MotionLevel;
  surfaceStyle: SurfaceStyle;
  iconStyle: IconStyle;
  coverShape: CoverShape;
  visualizerStyle: VisualizerStyle;
  startupAnimation: StartupAnimation;
  haptics: boolean;
  uiSfx: boolean;
}

const DEFAULT_THEME_STATE: ThemeStateData = {
  theme: 'amoled',
  activeCustomPreset: null,
  fontPack: 'modern',
  density: 'comfortable',
  textSize: 1,
  motion:
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? 'reduced'
      : 'full',
  surfaceStyle: 'solid',
  iconStyle: 'line',
  coverShape: 'square',
  visualizerStyle: 'bars',
  startupAnimation: 'full',
  haptics: true,
  uiSfx: false,
};

function loadThemeState(): ThemeStateData {
  if (typeof window === 'undefined') return DEFAULT_THEME_STATE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_STATE;
    const parsed = JSON.parse(raw) as Partial<ThemeStateData>;
    const theme =
      (parsed.theme as string) === 'signature' || (parsed.theme as string) === 'daylight'
        ? 'amoled'
        : parsed.theme ?? 'amoled';
    return { ...DEFAULT_THEME_STATE, ...parsed, theme };
  } catch {
    return DEFAULT_THEME_STATE;
  }
}

function saveThemeState(state: ThemeStateData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function applyThemeToDom(state: ThemeStateData): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const effectiveThemeId: BuiltInThemeId =
    state.theme === 'custom' && state.activeCustomPreset
      ? state.activeCustomPreset.baseTheme
      : state.theme === 'custom' ||
          (state.theme as string) === 'signature' ||
          (state.theme as string) === 'daylight'
        ? 'amoled'
        : state.theme;

  const meta = getThemeMeta(effectiveThemeId);

  root.setAttribute('data-theme', effectiveThemeId);
  root.setAttribute('data-font', state.fontPack);
  root.setAttribute('data-density', state.density);
  root.setAttribute('data-motion', state.motion);
  root.setAttribute('data-surface', state.surfaceStyle);
  root.setAttribute('data-icons', state.iconStyle);
  root.classList.toggle('dark', !meta.isLight);
  root.style.fontSize = `${Math.round(state.textSize * 100)}%`;

  // Apply custom overrides (cleared when using a built-in theme)
  if (state.theme === 'custom' && state.activeCustomPreset) {
    const p = state.activeCustomPreset;
    root.style.setProperty('--accent', p.accent);
    root.style.setProperty('--accent-hover', p.accent);
    root.style.setProperty('--on-accent', pickReadableOnColor(p.accent));
    root.style.setProperty('--accent-2', p.accent2);
    root.style.setProperty('--radius-sm', `${Math.max(0, Math.round(p.radius * 0.55))}px`);
    root.style.setProperty('--radius-md', `${Math.max(0, Math.round(p.radius * 0.8))}px`);
    root.style.setProperty('--radius-lg', `${p.radius}px`);
    root.style.setProperty('--radius-xl', `${Math.min(28, p.radius + 6)}px`);
    root.style.setProperty('--border-width', `${p.borderWidth}px`);
    root.style.setProperty('--grain-opacity', String(p.grain / 100));
    root.style.setProperty('--glow-strength', String(p.glow / 100));
  } else {
    [
      '--accent',
      '--accent-hover',
      '--on-accent',
      '--accent-2',
      '--radius-sm',
      '--radius-md',
      '--radius-lg',
      '--radius-xl',
      '--border-width',
      '--grain-opacity',
      '--glow-strength',
    ].forEach((prop) => root.style.removeProperty(prop));
  }

  // Update meta theme-color for installed PWA / mobile browser chrome
  const metaTag = document.querySelector('meta[name="theme-color"]');
  if (metaTag) {
    metaTag.setAttribute('content', meta.metaThemeColor);
  }
}

interface ThemeStore extends ThemeStateData {
  setTheme: (theme: BuiltInThemeId, applyThemeDefaults?: boolean) => void;
  applyCustomPreset: (preset: CustomThemePreset) => void;
  updateAppearance: (patch: Partial<ThemeStateData>) => void;
  resetAppearance: () => void;
}

const initial = loadThemeState();

export const useThemeStore = create<ThemeStore>((set, get) => ({
  ...initial,

  setTheme: (theme, applyThemeDefaults = true) => {
    const meta = getThemeMeta(theme);
    const current = get();
    const next: ThemeStateData = {
      theme,
      activeCustomPreset: null,
      fontPack: applyThemeDefaults ? meta.defaultFont : current.fontPack,
      density: current.density,
      textSize: current.textSize,
      motion: current.motion,
      surfaceStyle: applyThemeDefaults ? meta.defaultSurface : current.surfaceStyle,
      iconStyle: applyThemeDefaults ? meta.defaultIcons : current.iconStyle,
      coverShape: applyThemeDefaults ? meta.defaultCover : current.coverShape,
      visualizerStyle: applyThemeDefaults ? meta.defaultVisualizer : current.visualizerStyle,
      startupAnimation: current.startupAnimation,
      haptics: current.haptics,
      uiSfx: current.uiSfx,
    };

    const run = () => {
      applyThemeToDom(next);
      saveThemeState(next);
      set(next);
    };

    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    if (current.motion === 'full' && typeof doc.startViewTransition === 'function') {
      doc.startViewTransition(run);
    } else {
      run();
    }
  },

  applyCustomPreset: (preset) => {
    const current = get();
    const next: ThemeStateData = {
      ...current,
      theme: 'custom',
      activeCustomPreset: preset,
      fontPack: preset.fontPack,
      density: preset.density,
      surfaceStyle: preset.surfaceStyle,
      coverShape: preset.coverShape,
      visualizerStyle: preset.visualizerStyle,
    };
    applyThemeToDom(next);
    saveThemeState(next);
    set(next);
  },

  updateAppearance: (patch) => {
    const current = get();
    const next: ThemeStateData = {
      theme: current.theme,
      activeCustomPreset: current.activeCustomPreset,
      fontPack: current.fontPack,
      density: current.density,
      textSize: current.textSize,
      motion: current.motion,
      surfaceStyle: current.surfaceStyle,
      iconStyle: current.iconStyle,
      coverShape: current.coverShape,
      visualizerStyle: current.visualizerStyle,
      startupAnimation: current.startupAnimation,
      haptics: current.haptics,
      uiSfx: current.uiSfx,
      ...patch,
    };
    applyThemeToDom(next);
    saveThemeState(next);
    set(next);
  },

  resetAppearance: () => {
    applyThemeToDom(DEFAULT_THEME_STATE);
    saveThemeState(DEFAULT_THEME_STATE);
    set(DEFAULT_THEME_STATE);
  },
}));
