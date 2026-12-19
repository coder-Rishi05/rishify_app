import { useEffect, useState } from 'react';
import { useThemeStore } from '../../store/theme';
import { RishifyMark } from './RishifyMark';

const SESSION_KEY = 'rishify_splash_shown';

interface SplashProps {
  ready: boolean;
  onDone: () => void;
}

/**
 * Animated boot splash with per-theme personalities (design.md §4.2–§4.3).
 * Never blocks readiness longer than 3s; tap or key skips immediately.
 */
export function Splash({ ready, onDone }: SplashProps) {
  const { theme, startupAnimation, motion } = useThemeStore();
  const [fading, setFading] = useState(false);
  const [minPassed, setMinPassed] = useState(false);
  const [shouldSkip] = useState(() => {
    if (startupAnimation === 'off') return true;
    try {
      return sessionStorage.getItem(SESSION_KEY) === '1' && startupAnimation !== 'full';
    } catch {
      return false;
    }
  });

  const effectiveMode =
    motion !== 'full' || startupAnimation === 'short' ? 'short' : shouldSkip ? 'off' : 'full';

  useEffect(() => {
    if (effectiveMode === 'off') {
      onDone();
      return;
    }

    const minMs = effectiveMode === 'short' ? 350 : 1400;
    const minTimer = window.setTimeout(() => setMinPassed(true), minMs);
    // Hard cap at 3s per design.md §4.2
    const capTimer = window.setTimeout(() => {
      setFading(true);
      window.setTimeout(onDone, 220);
    }, 3000);

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(capTimer);
    };
  }, [effectiveMode, onDone]);

  useEffect(() => {
    if (ready && minPassed && !fading) {
      setFading(true);
      try {
        sessionStorage.setItem(SESSION_KEY, '1');
      } catch {
        // ignore
      }
      const t = window.setTimeout(onDone, 260);
      return () => window.clearTimeout(t);
    }
  }, [ready, minPassed, fading, onDone]);

  useEffect(() => {
    if (effectiveMode === 'off') return;
    const dismiss = () => {
      setFading(true);
      try {
        sessionStorage.setItem(SESSION_KEY, '1');
      } catch {
        // ignore
      }
      window.setTimeout(onDone, 180);
    };
    window.addEventListener('keydown', dismiss, { once: true });
    return () => window.removeEventListener('keydown', dismiss);
  }, [effectiveMode, onDone]);

  if (effectiveMode === 'off') return null;

  const isPixel = theme === 'pixel' || theme === 'pixel-gb';
  const isHacker = theme === 'hacker';

  const tagline = isHacker
    ? '> open indexeddb ... ok | boot audio ... ok'
    : isPixel
      ? 'press any key to start'
      : 'your music, your rules';

  return (
    <div
      onClick={() => {
        setFading(true);
        window.setTimeout(onDone, 180);
      }}
      role="status"
      aria-label="Starting Rishify"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center gap-5 select-none cursor-pointer transition-opacity duration-250 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        backgroundColor: 'var(--bg-base)',
        color: 'var(--text)',
      }}
    >
      <div
        className="flex flex-col items-center gap-3"
        style={{
          transform: fading ? 'scale(0.96)' : 'scale(1)',
          transition: 'transform 260ms var(--ease-out)',
        }}
      >
        <div
          className="flex items-center justify-center p-4"
          style={{
            borderRadius: isPixel ? '0px' : '28%',
            backgroundColor: 'var(--surface)',
            border: 'var(--border-width) solid var(--border)',
            color: 'var(--accent)',
            boxShadow: 'var(--glow)',
          }}
        >
          <RishifyMark
            size={isPixel ? 56 : 64}
            staticMark={false}
            pixel={isPixel}
          />
        </div>

        <span
          className="text-2xl font-bold tracking-tight lowercase"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          rishify
        </span>

        {effectiveMode === 'full' && (
          <p
            className="text-xs tracking-wide"
            style={{
              fontFamily: 'var(--font-mono)',
              color: isHacker ? 'var(--accent)' : 'var(--text-3)',
            }}
          >
            {tagline}
          </p>
        )}

        {isPixel && effectiveMode === 'full' && (
          <div className="flex gap-1.5 pt-1" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className="h-2.5 w-2.5"
                style={{
                  backgroundColor: ready || i < 3 ? 'var(--accent)' : 'var(--surface-hover)',
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
