import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

export async function syncNativeStatusBar(bgHex: string, isLight: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await StatusBar.setBackgroundColor({ color: bgHex });
    await StatusBar.setStyle({ style: isLight ? Style.Light : Style.Dark });
  } catch {
    // ignore on unsupported devices
  }
}

export async function hideNativeSplash(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await SplashScreen.hide();
  } catch {
    // ignore
  }
}

export async function triggerHaptic(style: 'light' | 'medium' = 'light'): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Haptics.impact({
      style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
    });
  } catch {
    // ignore
  }
}

export function bindAndroidBackButton(onCloseOverlay: () => boolean): () => void {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;

  void CapApp.addListener('backButton', ({ canGoBack }) => {
    if (onCloseOverlay()) return;
    if (canGoBack) {
      window.history.back();
    } else {
      void CapApp.minimizeApp();
    }
  }).then((h) => {
    if (removed) void h.remove();
    else handle = h;
  });

  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}
