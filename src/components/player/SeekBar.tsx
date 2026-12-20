import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { clamp, formatDuration } from '../../lib/format';

interface SeekBarProps {
  currentTime: number;
  duration: number;
  buffered?: number;
  onSeek: (seconds: number) => void;
  variant?: 'full' | 'strip';
}

export function SeekBar({
  currentTime,
  duration,
  buffered = 0,
  onSeek,
  variant = 'full',
}: SeekBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const activeTime = dragging ? previewTime : clamp(currentTime, 0, safeDuration || currentTime);
  const pct = safeDuration > 0 ? clamp((activeTime / safeDuration) * 100, 0, 100) : 0;
  const bufPct = safeDuration > 0 ? clamp((buffered / safeDuration) * 100, 0, 100) : 0;

  const timeFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el || safeDuration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return ratio * safeDuration;
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (safeDuration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const next = timeFromClientX(e.clientX);
    setDragging(true);
    setPreviewTime(next);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setPreviewTime(timeFromClientX(e.clientX));
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const committed = timeFromClientX(e.clientX);
    setDragging(false);
    onSeek(committed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (safeDuration <= 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onSeek(clamp(currentTime + 5, 0, safeDuration));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onSeek(clamp(currentTime - 5, 0, safeDuration));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSeek(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onSeek(safeDuration);
    }
  };

  if (variant === 'strip') {
    return (
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(activeTime)}
        aria-valuetext={`${formatDuration(activeTime)} of ${formatDuration(safeDuration)}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
        className="w-full h-1.5 bg-[var(--surface)] cursor-pointer touch-none relative group focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
      >
        <div
          className="absolute inset-y-0 left-0 bg-[var(--surface-hover)] transition-[width] duration-75"
          style={{ width: `${bufPct}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 bg-[var(--accent)]"
          style={{ width: `${pct}%` }}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 w-full">
      <span className="text-[11px] tabular-nums text-[var(--text-2)] w-10 text-right select-none">
        {formatDuration(activeTime)}
      </span>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(safeDuration)}
        aria-valuenow={Math.round(activeTime)}
        aria-valuetext={`${formatDuration(activeTime)} of ${formatDuration(safeDuration)}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
        className="flex-1 h-4 flex items-center cursor-pointer touch-none group focus:outline-none"
      >
        <div className="relative w-full h-1 group-hover:h-1.5 transition-[height] rounded-full bg-[var(--surface-hover)] overflow-visible">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-[var(--surface-hover)]"
            style={{ width: `${bufPct}%` }}
          />
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-white group-hover:bg-[var(--accent)] transition-colors"
            style={{ width: `${pct}%` }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-white shadow opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
            style={{ left: `${pct}%` }}
          />
        </div>
      </div>

      <span className="text-[11px] tabular-nums text-[var(--text-2)] w-10 select-none">
        {formatDuration(safeDuration)}
      </span>
    </div>
  );
}
