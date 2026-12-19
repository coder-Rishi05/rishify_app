import { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { useUiStore } from '../../store/ui';

const failedArtworkUrls = new Set<string>();

interface TrackArtworkProps {
  src?: string;
  alt: string;
  unavailable?: boolean;
  className?: string;
  iconClassName?: string;
  lazy?: boolean;
}

export function TrackArtwork({
  src,
  alt,
  unavailable = false,
  className = 'w-full h-full object-cover',
  iconClassName = 'h-5 w-5 text-[var(--text-3)]',
  lazy = false,
}: TrackArtworkProps) {
  const isOnline = useUiStore((s) => s.isOnline);
  const [failed, setFailed] = useState(() => Boolean(src && failedArtworkUrls.has(src)));

  useEffect(() => {
    setFailed(Boolean(src && failedArtworkUrls.has(src)));
  }, [src]);

  const isLocalUrl = Boolean(src && (src.startsWith('blob:') || src.startsWith('data:')));
  const shouldSkipRemote = unavailable || (!isOnline && !isLocalUrl);

  if (!src || failed || shouldSkipRemote) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        <Disc3 className={iconClassName} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => {
        failedArtworkUrls.add(src);
        setFailed(true);
      }}
      className={className}
    />
  );
}
