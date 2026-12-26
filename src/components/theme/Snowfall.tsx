import { useMemo } from 'react';
import { useThemeStore } from '../../store/theme';

interface FlakeConfig {
  id: number;
  leftPct: number;
  size: number;
  durationSec: number;
  delaySec: number;
  swayDurationSec: number;
  swayPx: number;
  opacity: number;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Ambient falling snowflakes for the Snow theme.
 * GPU-composited (transform + opacity only), pointer-events: none.
 */
export function Snowfall() {
  const theme = useThemeStore((s) => s.theme);
  const customBase = useThemeStore((s) => s.activeCustomPreset?.baseTheme);
  const motion = useThemeStore((s) => s.motion);

  const active = theme === 'snow' || (theme === 'custom' && customBase === 'snow');
  const count = motion === 'reduced' ? 14 : 30;

  const flakes = useMemo<FlakeConfig[]>(() => {
    const rand = seededRandom(20261226);
    return Array.from({ length: count }, (_, id) => ({
      id,
      leftPct: Math.round(rand() * 100),
      size: 4 + Math.round(rand() * 7),
      durationSec: 7 + rand() * 8,
      delaySec: -(rand() * 15),
      swayDurationSec: 2.8 + rand() * 3.2,
      swayPx: 12 + Math.round(rand() * 24),
      opacity: 0.45 + rand() * 0.45,
    }));
  }, [count]);

  if (!active || motion === 'off') return null;

  return (
    <div className="snowfall-layer" aria-hidden="true">
      {flakes.map((f) => (
        <span
          key={f.id}
          className="snowflake-fall"
          style={{
            left: `${f.leftPct}%`,
            animationDuration: `${f.durationSec.toFixed(2)}s`,
            animationDelay: `${f.delaySec.toFixed(2)}s`,
          }}
        >
          <span
            className="snowflake-sway rounded-full bg-white"
            style={{
              width: f.size,
              height: f.size,
              opacity: f.opacity,
              boxShadow: '0 0 6px rgba(125, 195, 255, 0.75)',
              animationDuration: `${f.swayDurationSec.toFixed(2)}s`,
              animationDelay: `${f.delaySec.toFixed(2)}s`,
              ['--sway' as string]: `${f.swayPx}px`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
