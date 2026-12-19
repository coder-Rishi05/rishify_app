import { z } from 'zod';

export type BuiltInThemeId =
  | 'signature'
  | 'daylight'
  | 'amoled'
  | 'cozy'
  | 'sakura'
  | 'pixel'
  | 'pixel-gb'
  | 'hacker'
  | 'aurora';

export type ThemeId = BuiltInThemeId | 'custom';
export type FontPack = 'modern' | 'cozy' | 'editorial' | 'rounded' | 'pixel' | 'arcade' | 'terminal';
export type Density = 'compact' | 'comfortable' | 'spacious';
export type MotionLevel = 'full' | 'reduced' | 'off';
export type SurfaceStyle = 'solid' | 'glass' | 'pixel';
export type IconStyle = 'line' | 'filled' | 'pixel';
export type CoverShape = 'rounded' | 'square' | 'vinyl';
export type VisualizerStyle = 'bars' | 'wave' | 'circular' | 'pixel' | 'matrix' | 'petals' | 'off';
export type StartupAnimation = 'full' | 'short' | 'off';

export interface ThemeMeta {
  id: BuiltInThemeId;
  name: string;
  mood: string;
  isLight: boolean;
  bgBase: string;
  surface: string;
  text: string;
  accent: string;
  accent2: string;
  defaultFont: FontPack;
  defaultIcons: IconStyle;
  defaultSurface: SurfaceStyle;
  defaultCover: CoverShape;
  defaultVisualizer: VisualizerStyle;
  defaultRadius: number;
  defaultBorderWidth: number;
  defaultGrain: number;
  metaThemeColor: string;
}

export const BUILT_IN_THEMES: readonly ThemeMeta[] = [
  {
    id: 'signature',
    name: 'Signature',
    mood: 'Indigo-ink night, pink accent',
    isLight: false,
    bgBase: '#0f0d1c',
    surface: '#1f1b35',
    text: '#f4f1ff',
    accent: '#ff7eb0',
    accent2: '#ffd166',
    defaultFont: 'modern',
    defaultIcons: 'line',
    defaultSurface: 'glass',
    defaultCover: 'rounded',
    defaultVisualizer: 'bars',
    defaultRadius: 14,
    defaultBorderWidth: 1,
    defaultGrain: 3,
    metaThemeColor: '#0f0d1c',
  },
  {
    id: 'daylight',
    name: 'Daylight',
    mood: 'Cool paper light',
    isLight: true,
    bgBase: '#f3f4f8',
    surface: '#e9ebf3',
    text: '#15162b',
    accent: '#d6246e',
    accent2: '#3b5bdb',
    defaultFont: 'modern',
    defaultIcons: 'line',
    defaultSurface: 'solid',
    defaultCover: 'rounded',
    defaultVisualizer: 'wave',
    defaultRadius: 12,
    defaultBorderWidth: 1,
    defaultGrain: 0,
    metaThemeColor: '#f3f4f8',
  },
  {
    id: 'amoled',
    name: 'AMOLED',
    mood: 'True black, battery friendly',
    isLight: false,
    bgBase: '#000000',
    surface: '#141414',
    text: '#fafafa',
    accent: '#f4f4f4',
    accent2: '#a1a1a1',
    defaultFont: 'modern',
    defaultIcons: 'line',
    defaultSurface: 'solid',
    defaultCover: 'square',
    defaultVisualizer: 'bars',
    defaultRadius: 12,
    defaultBorderWidth: 1,
    defaultGrain: 0,
    metaThemeColor: '#000000',
  },
  {
    id: 'cozy',
    name: 'Cozy',
    mood: 'Lamplit cafe, warm & grainy',
    isLight: false,
    bgBase: '#1b1410',
    surface: '#30231b',
    text: '#f6e9d6',
    accent: '#f2b04c',
    accent2: '#8fae8b',
    defaultFont: 'cozy',
    defaultIcons: 'filled',
    defaultSurface: 'solid',
    defaultCover: 'vinyl',
    defaultVisualizer: 'wave',
    defaultRadius: 18,
    defaultBorderWidth: 1,
    defaultGrain: 5,
    metaThemeColor: '#1b1410',
  },
  {
    id: 'sakura',
    name: 'Sakura',
    mood: 'Dark blossom night, falling petals',
    isLight: false,
    bgBase: '#160b12',
    surface: '#2c1624',
    text: '#ffeaf1',
    accent: '#ff7aa8',
    accent2: '#95c5a3',
    defaultFont: 'rounded',
    defaultIcons: 'line',
    defaultSurface: 'glass',
    defaultCover: 'rounded',
    defaultVisualizer: 'petals',
    defaultRadius: 20,
    defaultBorderWidth: 1,
    defaultGrain: 2,
    metaThemeColor: '#160b12',
  },
  {
    id: 'pixel',
    name: 'Pixel',
    mood: 'Arcade 8-bit, hard edges',
    isLight: false,
    bgBase: '#0a1628',
    surface: '#13244a',
    text: '#fffcf0',
    accent: '#ffd23f',
    accent2: '#ff4d6d',
    defaultFont: 'pixel',
    defaultIcons: 'pixel',
    defaultSurface: 'pixel',
    defaultCover: 'square',
    defaultVisualizer: 'pixel',
    defaultRadius: 0,
    defaultBorderWidth: 2,
    defaultGrain: 0,
    metaThemeColor: '#0a1628',
  },
  {
    id: 'pixel-gb',
    name: 'Game Boy',
    mood: 'Classic four greens',
    isLight: false,
    bgBase: '#0f380f',
    surface: '#306230',
    text: '#9bbc0f',
    accent: '#9bbc0f',
    accent2: '#8bac0f',
    defaultFont: 'pixel',
    defaultIcons: 'pixel',
    defaultSurface: 'pixel',
    defaultCover: 'square',
    defaultVisualizer: 'pixel',
    defaultRadius: 0,
    defaultBorderWidth: 2,
    defaultGrain: 0,
    metaThemeColor: '#0f380f',
  },
  {
    id: 'hacker',
    name: 'Hacker',
    mood: 'Terminal green on black',
    isLight: false,
    bgBase: '#020a04',
    surface: '#0a1c0f',
    text: '#b6ffc7',
    accent: '#39ff6a',
    accent2: '#5fd97f',
    defaultFont: 'terminal',
    defaultIcons: 'line',
    defaultSurface: 'solid',
    defaultCover: 'square',
    defaultVisualizer: 'matrix',
    defaultRadius: 2,
    defaultBorderWidth: 1,
    defaultGrain: 0,
    metaThemeColor: '#020a04',
  },
  {
    id: 'aurora',
    name: 'Aurora',
    mood: 'Glass over artwork mesh',
    isLight: false,
    bgBase: '#0b0f14',
    surface: 'rgba(255,255,255,0.06)',
    text: '#f5f7fa',
    accent: '#8ab4ff',
    accent2: '#c4a7ff',
    defaultFont: 'modern',
    defaultIcons: 'line',
    defaultSurface: 'glass',
    defaultCover: 'rounded',
    defaultVisualizer: 'circular',
    defaultRadius: 20,
    defaultBorderWidth: 1,
    defaultGrain: 2,
    metaThemeColor: '#0b0f14',
  },
];

export const THEME_MAP: Record<BuiltInThemeId, ThemeMeta> = Object.fromEntries(
  BUILT_IN_THEMES.map((t) => [t.id, t]),
) as Record<BuiltInThemeId, ThemeMeta>;

export function getThemeMeta(id: string | undefined): ThemeMeta {
  if (id && id in THEME_MAP) {
    return THEME_MAP[id as BuiltInThemeId];
  }
  return THEME_MAP.signature;
}

export const CustomThemePresetSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  name: z.string().min(1).max(48),
  baseTheme: z.enum([
    'signature',
    'daylight',
    'amoled',
    'cozy',
    'sakura',
    'pixel',
    'pixel-gb',
    'hacker',
    'aurora',
  ]),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accent2: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  radius: z.number().min(0).max(28),
  borderWidth: z.number().min(0).max(3),
  grain: z.number().min(0).max(8),
  glow: z.number().min(0).max(100),
  surfaceStyle: z.enum(['solid', 'glass', 'pixel']),
  fontPack: z.enum(['modern', 'cozy', 'editorial', 'rounded', 'pixel', 'arcade', 'terminal']),
  density: z.enum(['compact', 'comfortable', 'spacious']),
  coverShape: z.enum(['rounded', 'square', 'vinyl']),
  visualizerStyle: z.enum(['bars', 'wave', 'circular', 'pixel', 'matrix', 'petals', 'off']),
});

export type CustomThemePreset = z.infer<typeof CustomThemePresetSchema>;

export const FONT_PACKS: Array<{ id: FontPack; label: string; desc: string }> = [
  { id: 'modern', label: 'Modern', desc: 'Plus Jakarta Sans + Inter + JetBrains Mono' },
  { id: 'cozy', label: 'Cozy', desc: 'Fraunces serif + Nunito warm sans' },
  { id: 'editorial', label: 'Editorial', desc: 'Instrument Serif + Inter' },
  { id: 'rounded', label: 'Rounded', desc: 'Baloo 2 + Quicksand soft rounded' },
  { id: 'pixel', label: 'Pixel (8-bit)', desc: 'Press Start 2P + Silkscreen + VT323' },
  { id: 'arcade', label: 'Arcade CRT', desc: 'Silkscreen headings + VT323 retro body' },
  { id: 'terminal', label: 'Terminal', desc: 'JetBrains Mono everywhere' },
];

export const TEXT_SIZES: Array<{ value: number; label: string }> = [
  { value: 0.85, label: '85%' },
  { value: 1, label: '100%' },
  { value: 1.15, label: '115%' },
  { value: 1.3, label: '130%' },
];
