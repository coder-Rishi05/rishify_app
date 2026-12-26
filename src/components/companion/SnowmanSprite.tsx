import type { CompanionEmotion } from '../../companion/manifest';

interface SnowmanSpriteProps {
  emotion: CompanionEmotion;
  scale: number;
  frozen: boolean;
}

/**
 * Crisp animated pixel-art Snowman companion with cozy headphones.
 * Presentation-only SVG (crispEdges), scales identically to Rishi's 32x32 grid.
 */
export function SnowmanSprite({ emotion, scale, frozen }: SnowmanSpriteProps) {
  const size = 32 * scale;
  const isSleep = emotion === 'sleep';
  const isWave = emotion === 'wave';
  const isMusic = emotion === 'listening';
  const isTalk = emotion === 'talk';

  const bounceClass = frozen
    ? ''
    : isMusic
      ? 'animate-bounce'
      : isTalk
        ? 'animate-pulse'
        : '';

  return (
    <div
      className={`relative select-none pointer-events-none ${bounceClass}`}
      style={{
        width: size,
        height: size,
        animationDuration: isMusic ? '0.9s' : isTalk ? '1.2s' : undefined,
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        shapeRendering="crispEdges"
        className="block w-full h-full"
        aria-hidden="true"
      >
        {/* Top hat */}
        <rect x="11" y="2" width="10" height="5" fill="#1e293b" />
        <rect x="11" y="5" width="10" height="1.5" fill="var(--accent)" />
        <rect x="8.5" y="6.5" width="15" height="2" fill="#0f172a" />

        {/* Headphone band over hat/head */}
        <rect x="9" y="8" width="14" height="1.5" fill="var(--accent)" />
        <rect x="8.5" y="9" width="1.5" height="5" fill="var(--accent)" />
        <rect x="22" y="9" width="1.5" height="5" fill="var(--accent)" />

        {/* Head */}
        <rect x="10" y="8.5" width="12" height="9" fill="#f8fafc" />
        <rect x="9.5" y="9.5" width="13" height="7" fill="#ffffff" />
        <rect x="10" y="16.5" width="12" height="1" fill="#cbd5e1" />

        {/* Headphone ear cups */}
        <rect x="7" y="11" width="3" height="4.5" rx="0.5" fill="#0f172a" />
        <rect x="7.5" y="11.5" width="2" height="3.5" fill="var(--accent)" />
        <rect x="22" y="11" width="3" height="4.5" rx="0.5" fill="#0f172a" />
        <rect x="22.5" y="11.5" width="2" height="3.5" fill="var(--accent)" />

        {/* Eyes */}
        {isSleep ? (
          <>
            <rect x="12" y="12" width="2.5" height="1" fill="#0f172a" />
            <rect x="17.5" y="12" width="2.5" height="1" fill="#0f172a" />
          </>
        ) : (
          <>
            <rect x="12.5" y="11" width="2" height="2" fill="#0f172a" />
            <rect x="17.5" y="11" width="2" height="2" fill="#0f172a" />
            <rect x="13" y="11.2" width="0.8" height="0.8" fill="#ffffff" />
            <rect x="18" y="11.2" width="0.8" height="0.8" fill="#ffffff" />
          </>
        )}

        {/* Carrot nose */}
        <rect x="15.5" y="13" width="4.5" height="1.5" fill="#f97316" />
        <rect x="18.5" y="13.5" width="2" height="1" fill="#ea580c" />

        {/* Smile */}
        {isTalk ? (
          <rect x="14" y="15" width="4" height="1.6" fill="#0f172a" />
        ) : (
          <>
            <rect x="13" y="15" width="1" height="1" fill="#0f172a" />
            <rect x="14" y="15.5" width="4" height="1" fill="#0f172a" />
            <rect x="18" y="15" width="1" height="1" fill="#0f172a" />
          </>
        )}

        {/* Rosy cheeks */}
        <rect x="10.5" y="13.8" width="1.8" height="1.2" fill="#fda4af" opacity="0.7" />
        <rect x="19.7" y="13.8" width="1.8" height="1.2" fill="#fda4af" opacity="0.7" />

        {/* Cozy scarf */}
        <rect x="9.5" y="17.5" width="13" height="2.2" fill="#e11d48" />
        <rect x="11" y="17.5" width="2" height="2.2" fill="#fda4af" />
        <rect x="17.5" y="19.7" width="2.5" height="4.5" fill="#be123c" />
        <rect x="17.5" y="23" width="2.5" height="1" fill="#fda4af" />

        {/* Twig arms */}
        <rect x="4" y={isWave ? '16' : '21'} width="5" height="1.2" fill="#78350f" />
        <rect x="3" y={isWave ? '14' : '20'} width="1.5" height="2" fill="#78350f" />
        <rect x="23" y="21" width="5" height="1.2" fill="#78350f" />
        <rect x="27.5" y="20" width="1.5" height="2" fill="#78350f" />

        {/* Body */}
        <rect x="8" y="19.7" width="16" height="10" fill="#f1f5f9" />
        <rect x="7" y="21" width="18" height="7.5" fill="#ffffff" />
        <rect x="8" y="28.5" width="16" height="1.5" fill="#cbd5e1" />

        {/* Coal buttons */}
        <rect x="15" y="21.5" width="2" height="2" fill="#0f172a" />
        <rect x="15" y="25" width="2" height="2" fill="#0f172a" />

        {/* Floating music note when playing */}
        {isMusic && (
          <text
            x="24"
            y="7"
            fontSize="6"
            fill="var(--accent)"
            fontWeight="bold"
          >
            ♪
          </text>
        )}

        {/* Zzz when asleep */}
        {isSleep && (
          <text
            x="22"
            y="7"
            fontSize="5"
            fill="var(--text-3)"
            fontWeight="bold"
          >
            z
          </text>
        )}
      </svg>
    </div>
  );
}
