import { useEffect, useRef, useState } from 'react';

interface AnimatedMascotIconProps {
  size?: number;
  interactive?: boolean;
  playOpening?: boolean;
  className?: string;
}

/**
 * Animated pixel-art Rishify mascot app icon.
 * Preserves the exact uploaded pixel art (`public/icons/mascot-icon.png`),
 * with:
 * - Opening (0-1.5s): pink glow bloom, mascot pop with overshoot, 3 eq bars rise
 * - Idle (loop): gentle float, slow glow pulse, single periodic blink
 * - Tap reaction: snappy squash & stretch, happy closed eyes, 3 music notes float up
 */
export function AnimatedMascotIcon({
  size = 112,
  interactive = true,
  playOpening = true,
  className = '',
}: AnimatedMascotIconProps) {
  const [opened, setOpened] = useState(!playOpening);
  const [tapped, setTapped] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [noteBurst, setNoteBurst] = useState(0);
  const tapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!playOpening) return;
    const t = window.setTimeout(() => setOpened(true), 1500);
    return () => window.clearTimeout(t);
  }, [playOpening]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (tapped) return;
      setBlinking(true);
      window.setTimeout(() => setBlinking(false), 150);
    }, 4200);
    return () => window.clearInterval(interval);
  }, [tapped]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handleTap = () => {
    if (!interactive) return;
    setTapped(true);
    setNoteBurst((n) => n + 1);
    if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => setTapped(false), 950);
  };

  return (
    <div
      onClick={handleTap}
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleTap();
              }
            }
          : undefined
      }
      aria-label={interactive ? 'Tap Rishify mascot' : undefined}
      className={`relative select-none ${interactive ? 'cursor-pointer' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      {/* Opening / idle pink ambient glow */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 rounded-[24%] pointer-events-none ${
          playOpening && !opened ? 'mascot-glow-bloom' : 'mascot-glow-pulse'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(255, 79, 163, 0.6) 0%, rgba(255, 79, 163, 0.16) 45%, transparent 72%)',
        }}
      />

      {/* Mascot frame (exact pixel-art image preserved) */}
      <div
        className={`relative w-full h-full rounded-[24%] overflow-hidden bg-[#110817] border border-pink-500/25 shadow-2xl ${
          tapped
            ? 'mascot-tap-squash'
            : playOpening && !opened
              ? 'mascot-pop-in'
              : 'mascot-idle-float'
        }`}
      >
        <img
          src="/icons/mascot-icon.png"
          alt="Rishify mascot"
          width={size}
          height={size}
          draggable={false}
          className="w-full h-full block object-cover"
          style={{ imageRendering: 'pixelated' }}
        />

        {/* Subtle blink overlay (idle loop) */}
        {blinking && !tapped && (
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <rect x="38" y="34" width="8" height="14" fill="#6f48f5" />
            <rect x="54" y="34" width="8" height="14" fill="#6f48f5" />
            <rect x="38" y="42" width="8" height="3" fill="#180a33" />
            <rect x="54" y="42" width="8" height="3" fill="#180a33" />
          </svg>
        )}

        {/* Happy closed eyes overlay (tap reaction) */}
        {tapped && (
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <rect x="38" y="34" width="8" height="14" fill="#6f48f5" />
            <rect x="54" y="34" width="8" height="14" fill="#6f48f5" />
            <path
              d="M38 43 L42 39 L46 43 M54 43 L58 39 L62 43"
              stroke="#180a33"
              strokeWidth="2.8"
              fill="none"
              strokeLinecap="square"
            />
          </svg>
        )}

        {/* Opening rising 3-bar equalizer highlight overlay */}
        {playOpening && !opened && (
          <div
            aria-hidden="true"
            className="absolute bottom-[7%] left-1/2 -translate-x-1/2 flex items-end gap-[3%] h-[14%] w-[26%] pointer-events-none"
          >
            <span className="flex-1 bg-[#ff4fa3] mascot-eq-rise-1" />
            <span className="flex-1 bg-[#d8d0ff] mascot-eq-rise-2" />
            <span className="flex-1 bg-[#ff4fa3] mascot-eq-rise-3" />
          </div>
        )}
      </div>

      {/* 3 floating music notes on tap */}
      {noteBurst > 0 && tapped && (
        <div key={noteBurst} aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-visible">
          <span
            className="absolute left-[18%] top-[12%] text-[#ff4fa3] font-bold mascot-note-1"
            style={{ fontSize: Math.max(12, Math.round(size * 0.16)) }}
          >
            ♪
          </span>
          <span
            className="absolute left-[48%] top-[4%] text-[#d8d0ff] font-bold mascot-note-2"
            style={{ fontSize: Math.max(14, Math.round(size * 0.19)) }}
          >
            ♫
          </span>
          <span
            className="absolute right-[14%] top-[14%] text-[#ff4fa3] font-bold mascot-note-3"
            style={{ fontSize: Math.max(11, Math.round(size * 0.15)) }}
          >
            ♪
          </span>
        </div>
      )}
    </div>
  );
}
