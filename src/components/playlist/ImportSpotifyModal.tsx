import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Disc3, Link2, Loader2, X } from 'lucide-react';
import { companionBus } from '../../companion/bus';
import { api } from '../../lib/api';
import { importYouTubePlaylist } from '../../lib/db/queries';

interface ImportSpotifyModalProps {
  open: boolean;
  onClose: () => void;
}

export function ImportSpotifyModal({ open, onClose }: ImportSpotifyModalProps) {
  const navigate = useNavigate();
  const [url, setUrl] = useState('');
  const [customName, setCustomName] = useState('');
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleClose = () => {
    if (loading) return;
    setError(null);
    setProgress(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError('Please paste a Spotify playlist, album, or track link.');
      return;
    }

    setLoading(true);
    setProgress(null);
    setError(null);
    try {
      const data = await api.importSpotify(trimmed, (done, total) => {
        setProgress({ done, total });
      });
      const playlistId = await importYouTubePlaylist({
        name: customName.trim() || data.title,
        description: data.description || 'Imported from Spotify',
        sourcePlaylistId: data.id,
        sourceUrl: data.sourceUrl,
        tracks: data.tracks,
      });

      setUrl('');
      setCustomName('');
      setProgress(null);
      companionBus.emit({ type: 'playlist-imported', count: data.tracks.length });
      onClose();
      navigate(`/playlist/${playlistId}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to import from Spotify. Make sure the playlist is public.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-spotify-title"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-elev)] p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500">
              <Disc3 className="h-5 w-5" />
            </div>
            <div>
              <h2 id="import-spotify-title" className="text-base font-bold text-[var(--text)]">
                Import from Spotify
              </h2>
              <p className="text-xs text-[var(--text-2)]">
                Paste a public Spotify playlist, album, or track link.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            aria-label="Close Spotify import modal"
            className="p-1.5 rounded-lg text-[var(--text-3)] hover:text-[var(--text)] hover:bg-[var(--surface)] disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="spotify-url" className="block text-xs font-medium text-[var(--text-2)]">
              Spotify Link
            </label>
            <div className="relative">
              <Link2 className="h-4 w-4 text-[var(--text-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="spotify-url"
                name="spotifyUrl"
                type="text"
                autoFocus
                required
                disabled={loading}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://open.spotify.com/playlist/..."
                className="w-full rounded-xl bg-[var(--bg-base)] border border-[var(--border)] pl-9 pr-3 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="spotify-name" className="block text-xs font-medium text-[var(--text-2)]">
              Custom Name <span className="text-[var(--text-3)] font-normal">(optional)</span>
            </label>
            <input
              id="spotify-name"
              name="spotifyName"
              type="text"
              disabled={loading}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Leave blank to use Spotify's title"
              className="w-full rounded-xl bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-50"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400"
            >
              <AlertCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading && progress && (
            <p className="text-xs text-[var(--text-2)]">
              Matching tracks on YouTube Music… {progress.done}/{progress.total}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              disabled={loading}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs text-[var(--text-2)] px-4 py-2.5 disabled:opacity-40 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] font-semibold text-xs px-5 py-2.5 cursor-pointer"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{loading ? 'Importing…' : 'Import Playlist'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
