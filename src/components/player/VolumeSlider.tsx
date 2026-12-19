import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { clamp } from '../../lib/format';

interface VolumeSliderProps {
  volume: number;
  muted: boolean;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
}

export function VolumeSlider({
  volume,
  muted,
  onVolumeChange,
  onToggleMute,
}: VolumeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const effectivePct = muted ? 0 : Math.round(clamp(volume, 0, 1) * 100);

  const volumeFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return volume;
    const rect = el.getBoundingClientRect();
    return clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    onVolumeChange(volumeFromClientX(e.clientX));
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    onVolumeChange(volumeFromClientX(e.clientX));
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    onVolumeChange(volumeFromClientX(e.clientX));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const base = muted ? 0 : volume;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onVolumeChange(clamp(base + 0.05, 0, 1));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onVolumeChange(clamp(base - 0.05, 0, 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onVolumeChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onVolumeChange(1);
    }
  };

  const VolumeIcon = muted || effectivePct === 0 ? VolumeX : effectivePct < 50 ? Volume1 : Volume2;

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? 'Unmute' : 'Mute'}
        title={muted ? 'Unmute (M)' : 'Mute (M)'}
        className="text-[var(--text-2)] hover:text-[var(--text)] transition-colors p-1 cursor-pointer"
      >
        <VolumeIcon className="h-4 w-4" />
      </button>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={effectivePct}
        aria-valuetext={`${effectivePct}%`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onKeyDown={handleKeyDown}
        className="w-24 h-4 flex items-center cursor-pointer touch-none group focus:outline-none"
      >
        <div className="relative w-full h-1 group-hover:h-1.5 transition-[height] rounded-full bg-[var(--surface-hover)]">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-white group-hover:bg-[var(--accent)] transition-colors"
            style={{ width: `${effectivePct}%` }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-white shadow opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
            style={{ left: `${effectivePct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
