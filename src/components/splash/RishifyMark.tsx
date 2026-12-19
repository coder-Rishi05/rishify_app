interface RishifyMarkProps {
  className?: string;
  size?: number;
  live?: boolean;
  staticMark?: boolean;
  pixel?: boolean;
}

/**
 * The Rishify mark (design.md §4.1):
 * Lowercase "r" stroke followed by two equalizer bars.
 */
export function RishifyMark({
  className = '',
  size = 28,
  live = false,
  staticMark = true,
  pixel = false,
}: RishifyMarkProps) {
  const classes = [
    'rishify-mark',
    staticMark && !live ? 'static' : '',
    live ? 'live' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (pixel) {
    return (
      <svg
        width={size}
        height={Math.round((size * 64) / 72)}
        viewBox="0 0 8 8"
        className={classes}
        aria-label="Rishify"
        style={{ imageRendering: 'pixelated' }}
      >
        <rect x="1" y="1" width="1" height="6" fill="currentColor" />
        <rect x="2" y="2" width="1" height="1" fill="currentColor" />
        <rect x="3" y="1" width="1" height="1" fill="currentColor" />
        <rect className="bar b1" x="5" y="4" width="1" height="3" fill="currentColor" />
        <rect className="bar b2" x="7" y="2" width="1" height="5" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={Math.round((size * 64) / 72)}
      viewBox="0 0 72 64"
      className={classes}
      aria-label="Rishify"
    >
      <path
        className="r"
        pathLength="1"
        d="M18 50V18M18 30C18 20 34 16 38 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <line
        className="bar b1"
        x1="50"
        y1="50"
        x2="50"
        y2="34"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <line
        className="bar b2"
        x1="62"
        y1="50"
        x2="62"
        y2="24"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
      />
    </svg>
  );
}
