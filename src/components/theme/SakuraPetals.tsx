import { useMemo } from 'react';
import { useThemeStore } from '../../store/theme';

interface PetalConfig {
  id: number;
  leftPct: number;
  size: number;
  durationSec: number;
  delaySec: number;
  swayDurationSec: number;
  swayPx: number;
  opacity: number;
  rotateStart: number;
  tint: string;
}

const PETAL_TINTS = ['#ff9ec4', '#ffb7d5', '#ff7aa8', '#ffd6e6'];

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Ambient falling cherry-blossom petals for the Sakura theme.
 * GPU-composited (transform + opacity only), pointer-events: none, capped <= 22 petals
 * so mid-range mobile stays smooth (design.md §17).
 */
export function SakuraPetals() {
  const theme = useThemeStore((s) => s.theme);
  const customBase = useThemeStore((s) => s.activeCustomPreset?.baseTheme);
  const motion = useThemeStore((s) => s.motion);

  const active = theme === 'sakura' || (theme === 'custom' && customBase === 'sakura');
  const count = motion === 'reduced' ? 10 : 22;

  const petals = useMemo<PetalConfig[]>(() => {
    const rand = seededRandom(20261219);
    return Array.from({ length: count }, (_, id) => ({
      id,
      leftPct: Math.round(rand() * 100),
      size: 10 + Math.round(rand() * 10),
      durationSec: 8 + rand() * 8,
      delaySec: -(rand() * 16),
      swayDurationSec: 3 + rand() * 3,
      swayPx: 18 + Math.round(rand() * 28),
      opacity: 0.35 + rand() * 0.45,
      rotateStart: Math.round(rand() * 360),
      tint: PETAL_TINTS[Math.floor(rand() * PETAL_TINTS.length)],
    }));
  }, [count]);

  if (!active || motion === 'off') return null;

  return (
    <div
      className="sakura-petals-layer"
      aria-hidden="true"
    >
      {petals.map((p) => (
        <span
          key={p.id}
          className="sakura-petal-fall"
          style={{
            left: `${p.leftPct}%`,
            animationDuration: `${p.durationSec.toFixed(2)}s`,
            animationDelay: `${p.delaySec.toFixed(2)}s`,
          }}
        >
          <svg
            width={p.size}
            height={Math.round(p.size * 1.25)}
            viewBox="0 0 24 30"
            className="sakura-petal-sway"
            style={{
              opacity: p.opacity,
              animationDuration: `${p.swayDurationSec.toFixed(2)}s`,
              animationDelay: `${p.delaySec.toFixed(2)}s`,
              ['--sway' as string]: `${p.swayPx}px`,
              ['--rot' as string]: `${p.rotateStart}deg`,
            }}
          >
            <path
              d="M12 1C7 7 2 12 2 19c0 5.5 4.2 9.5 10 10 5.8-.5 10-4.5 10-10C22 12 17 7 12 1Z"
              fill={p.tint}
            />
            <path
              d="M12 1c-1.4 3.5-2.2 6.8-2.2 10 1.2-1.1 2.2-1.7 2.2-1.7s1 .6 2.2 1.7c0-3.2-.8-6.5-2.2-10Z"
              fill="rgba(255,255,255,0.38)"
            />
          </svg>
        </span>
      ))}
    </div>
  );
}
