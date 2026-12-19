import { useEffect, useRef, useState } from 'react';
import type { TrackDTO } from '../../types/track';
import { TrackRow } from './TrackRow';

const ROW_HEIGHT = 64;
const OVERSCAN = 8;
const VIRTUALIZE_THRESHOLD = 100;

interface VirtualizedTrackListProps {
  items: TrackDTO[];
  activeTrackId?: string | null;
  isPlaying?: boolean;
  unavailableIds?: Record<string, boolean>;
  onPlay: (item: TrackDTO, index: number) => void;
  onPlayNext?: (item: TrackDTO) => void;
  onEnqueue?: (item: TrackDTO) => void;
}

export function VirtualizedTrackList({
  items,
  activeTrackId,
  isPlaying = false,
  unavailableIds = {},
  onPlay,
  onPlayNext,
  onEnqueue,
}: VirtualizedTrackListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ start: 0, end: 30 });
  const shouldVirtualize = items.length > VIRTUALIZE_THRESHOLD;

  useEffect(() => {
    if (!shouldVirtualize) return;

    const updateWindow = () => {
      const container = containerRef.current;
      if (!container) return;

      const rect = container.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 800;
      const topOffset = Math.max(0, -rect.top);
      const visibleBottom = topOffset + viewportHeight;

      const start = Math.max(0, Math.floor(topOffset / ROW_HEIGHT) - OVERSCAN);
      const end = Math.min(items.length, Math.ceil(visibleBottom / ROW_HEIGHT) + OVERSCAN);

      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    updateWindow();
    const scrollParent = document.getElementById('main-scroll') ?? window;
    scrollParent.addEventListener('scroll', updateWindow, { passive: true });
    window.addEventListener('resize', updateWindow, { passive: true });

    return () => {
      scrollParent.removeEventListener('scroll', updateWindow);
      window.removeEventListener('resize', updateWindow);
    };
  }, [shouldVirtualize, items.length]);

  if (!shouldVirtualize) {
    return (
      <div role="listbox" aria-label="Track list" className="space-y-0.5">
        {items.map((item, idx) => (
          <TrackRow
            key={`${item.id}-${idx}`}
            item={unavailableIds[item.id] ? { ...item, unavailable: true } : item}
            index={idx}
            isActive={activeTrackId === item.id}
            isPlaying={isPlaying}
            onPlay={onPlay}
            onPlayNext={onPlayNext}
            onEnqueue={onEnqueue}
          />
        ))}
      </div>
    );
  }

  const totalHeight = items.length * ROW_HEIGHT;
  const visibleItems = items.slice(range.start, range.end);

  return (
    <div
      ref={containerRef}
      role="listbox"
      aria-label="Virtualized track list"
      data-virtualized="true"
      className="relative w-full"
      style={{ height: totalHeight }}
    >
      <div
        className="absolute inset-x-0 top-0"
        style={{ transform: `translateY(${range.start * ROW_HEIGHT}px)` }}
      >
        {visibleItems.map((item, offset) => {
          const idx = range.start + offset;
          return (
            <TrackRow
              key={`${item.id}-${idx}`}
              item={unavailableIds[item.id] ? { ...item, unavailable: true } : item}
              index={idx}
              isActive={activeTrackId === item.id}
              isPlaying={isPlaying}
              onPlay={onPlay}
              onPlayNext={onPlayNext}
              onEnqueue={onEnqueue}
            />
          );
        })}
      </div>
    </div>
  );
}
