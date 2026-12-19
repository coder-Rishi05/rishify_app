import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { useThemeStore } from '../../store/theme';
import { useUiStore } from '../../store/ui';
import { RishifyMark } from '../splash/RishifyMark';

export function PassphraseGate() {
  const [passphrase, setPassphrase] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { authError, unlock } = useUiStore();
  const theme = useThemeStore((s) => s.theme);
  const isPixel = theme === 'pixel' || theme === 'pixel-gb';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    await unlock(passphrase);
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-[var(--bg-base)] flex items-center justify-center p-4">
      <div
        className="w-full max-w-sm rf-panel p-7"
        style={{ boxShadow: 'var(--shadow-2)' }}
      >
        <div className="flex items-center gap-3.5 mb-6">
          <div
            className="h-12 w-12 flex items-center justify-center text-[var(--accent)]"
            style={{
              borderRadius: isPixel ? '0px' : '28%',
              backgroundColor: 'var(--surface)',
              border: 'var(--border-width) solid var(--border)',
              boxShadow: 'var(--glow)',
            }}
          >
            <RishifyMark size={30} staticMark={false} pixel={isPixel} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text)] lowercase">
              rishify
            </h1>
            <p className="text-xs text-[var(--text-3)]" style={{ fontFamily: 'var(--font-mono)' }}>
              your music, your rules
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="passphrase"
              className="block text-xs font-medium text-[var(--text-2)] mb-2"
            >
              Access passphrase
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-3)]" />
              <input
                id="passphrase"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter passphrase"
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] pl-10 pr-4 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] transition-colors"
                style={{ borderRadius: 'var(--radius-md)' }}
              />
            </div>
          </div>

          {authError && (
            <p
              className="text-xs px-3 py-2 border"
              style={{
                color: 'var(--danger)',
                borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)',
                backgroundColor: 'color-mix(in srgb, var(--danger) 10%, transparent)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-[var(--on-accent)] font-semibold text-sm py-2.5 transition-colors cursor-pointer"
            style={{ borderRadius: 'var(--radius-md)' }}
          >
            {submitting ? 'Verifying...' : 'Unlock'}
          </button>
        </form>
      </div>
    </div>
  );
}
