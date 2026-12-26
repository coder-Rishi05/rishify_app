import { useEffect, type ReactNode } from 'react';
import { SakuraPetals } from '../components/theme/SakuraPetals';
import { Snowfall } from '../components/theme/Snowfall';
import { syncNativeStatusBar } from '../lib/nativeShell';
import { applyThemeToDom, useThemeStore } from '../store/theme';
import { getThemeMeta } from './presets';

interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const themeState = useThemeStore();

  useEffect(() => {
    applyThemeToDom(themeState);
    const meta = getThemeMeta(
      themeState.theme === 'custom' && themeState.activeCustomPreset
        ? themeState.activeCustomPreset.baseTheme
        : themeState.theme,
    );
    void syncNativeStatusBar(meta.bgBase, meta.isLight);
  }, [
    themeState.theme,
    themeState.activeCustomPreset,
    themeState.fontPack,
    themeState.density,
    themeState.textSize,
    themeState.motion,
    themeState.surfaceStyle,
    themeState.iconStyle,
  ]);

  return (
    <>
      <div className="rishify-aurora-mesh" aria-hidden="true" />
      <div className="rishify-grain" aria-hidden="true" />
      <SakuraPetals />
      <Snowfall />
      <div className="relative z-10 h-full">{children}</div>
    </>
  );
}
