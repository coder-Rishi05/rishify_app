import { useEffect, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Activity,
  Bot,
  Check,
  Download,
  Palette,
  RotateCcw,
  Save,
  Sliders,
  Upload,
  User,
} from 'lucide-react';
import { companionBus } from '../companion/bus';
import { db } from '../lib/db/schema';
import { processAndStoreImage } from '../lib/images/process';
import {
  useCompanionStore,
  type CompanionAnchor,
  type CompanionCharacter,
  type CompanionLanguage,
  type Talkativeness,
  type TypewriterSpeed,
} from '../store/companion';
import { useThemeStore } from '../store/theme';
import { useUiStore } from '../store/ui';
import { getContrastRatio, passesWCAG_AA } from '../theme/contrast';
import {
  BUILT_IN_THEMES,
  CustomThemePresetSchema,
  FONT_PACKS,
  TEXT_SIZES,
  getThemeMeta,
  type BuiltInThemeId,
  type CustomThemePreset,
  type Density,
  type FontPack,
  type MotionLevel,
  type StartupAnimation,
  type SurfaceStyle,
} from '../theme/presets';

type SettingsTab = 'appearance' | 'studio' | 'companion' | 'profile' | 'diagnostics';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Palette }> = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'studio', label: 'Theme Studio', icon: Sliders },
  { id: 'companion', label: 'Companion', icon: Bot },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
];

export function Settings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: SettingsTab =
    rawTab === 'studio' ||
    rawTab === 'companion' ||
    rawTab === 'profile' ||
    rawTab === 'diagnostics'
      ? rawTab
      : 'appearance';

  const setTab = (tab: SettingsTab) => setSearchParams({ tab }, { replace: true });

  const themeStore = useThemeStore();
  const companion = useCompanionStore();
  const health = useUiStore((s) => s.health);

  // Theme Studio draft
  const [studioDraft, setStudioDraft] = useState<CustomThemePreset>(() => ({
    name: themeStore.activeCustomPreset?.name || 'My Custom Theme',
    baseTheme:
      themeStore.activeCustomPreset?.baseTheme ||
      (themeStore.theme === 'custom' ? 'amoled' : themeStore.theme),
    accent:
      themeStore.activeCustomPreset?.accent ||
      getThemeMeta(themeStore.theme).accent,
    accent2:
      themeStore.activeCustomPreset?.accent2 ||
      getThemeMeta(themeStore.theme).accent2,
    radius: themeStore.activeCustomPreset?.radius ?? 14,
    borderWidth: themeStore.activeCustomPreset?.borderWidth ?? 1,
    grain: themeStore.activeCustomPreset?.grain ?? 3,
    glow: themeStore.activeCustomPreset?.glow ?? 30,
    surfaceStyle: themeStore.surfaceStyle,
    fontPack: themeStore.fontPack,
    density: themeStore.density,
    coverShape: themeStore.coverShape,
    visualizerStyle: themeStore.visualizerStyle,
  }));
  const [studioMsg, setStudioMsg] = useState<string | null>(null);

  // Profile
  const profileRow = useLiveQuery(() => db.profile.get('local'), []);
  const [profileName, setProfileName] = useState('');
  const [profileStatus, setProfileStatus] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  useEffect(() => {
    setProfileName(profileRow?.displayName || companion.displayName || '');
    setProfileStatus(profileRow?.statusLine || '');
  }, [profileRow?.displayName, profileRow?.statusLine, companion.displayName]);

  useEffect(() => {
    let url: string | null = null;
    if (profileRow?.avatarMediaId) {
      db.media.get(profileRow.avatarMediaId).then((rec) => {
        if (rec) {
          url = URL.createObjectURL(rec.blob);
          setAvatarUrl(url);
        }
      });
    } else {
      setAvatarUrl(null);
    }
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [profileRow?.avatarMediaId]);

  const baseMeta = getThemeMeta(studioDraft.baseTheme);
  const accentRatio = getContrastRatio(studioDraft.accent, baseMeta.bgBase);
  const accentAa = passesWCAG_AA(studioDraft.accent, baseMeta.bgBase, true);

  const handleSaveStudio = () => {
    const parsed = CustomThemePresetSchema.safeParse(studioDraft);
    if (!parsed.success) {
      setStudioMsg('Invalid theme values. Please check your inputs.');
      return;
    }
    themeStore.applyCustomPreset(parsed.data);
    companionBus.emit({ type: 'theme-saved' });
    setStudioMsg(`Saved "${parsed.data.name}".`);
  };

  const handleExportTheme = () => {
    const blob = new Blob([JSON.stringify(studioDraft, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${studioDraft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'rishify'}.rishify-theme.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportTheme = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const parsed = CustomThemePresetSchema.safeParse(raw);
      if (!parsed.success) {
        setStudioMsg('Rejected: invalid .rishify-theme.json file.');
        return;
      }
      setStudioDraft(parsed.data);
      themeStore.applyCustomPreset(parsed.data);
      companionBus.emit({ type: 'theme-saved' });
      setStudioMsg(`Imported "${parsed.data.name}".`);
    } catch {
      setStudioMsg('Rejected: could not parse theme JSON.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveProfile = async () => {
    await db.profile.put({
      id: 'local',
      displayName: profileName.trim(),
      statusLine: profileStatus.trim(),
      avatarMediaId: profileRow?.avatarMediaId,
      updatedAt: Date.now(),
    });
    companion.update({ displayName: profileName.trim() });
    setProfileMsg('Profile saved.');
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const stored = await processAndStoreImage(file, 'avatar');
      await db.profile.put({
        id: 'local',
        displayName: profileName.trim(),
        statusLine: profileStatus.trim(),
        avatarMediaId: stored.id,
        updatedAt: Date.now(),
      });
      companionBus.emit({ type: 'photo-applied' });
      setProfileMsg(`Avatar updated (${Math.round(stored.size / 1024)} KB WebP, EXIF stripped).`);
    } catch (err) {
      companionBus.emit({ type: 'photo-rejected' });
      setProfileMsg(err instanceof Error ? err.message : 'Failed to process image.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text)]">Settings</h1>
        <p className="text-xs text-[var(--text-2)] mt-0.5">
          Customize themes, typography, Rishi companion, profile, and diagnostics — all stored locally.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'bg-[var(--surface)] text-[var(--text-2)] border border-[var(--border)] hover:bg-[var(--surface-hover)]'
              }`}
              style={{ borderRadius: 'var(--radius-md)' }}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* APPEARANCE TAB */}
      {activeTab === 'appearance' && (
        <div className="space-y-6">
          <section className="rf-panel p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text)]">Themes</h2>
              <button
                type="button"
                onClick={themeStore.resetAppearance}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-3)] hover:text-[var(--text)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset defaults</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {BUILT_IN_THEMES.map((t) => {
                const active = themeStore.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      themeStore.setTheme(t.id);
                      companionBus.emit({ type: 'theme-changed', theme: t.name });
                    }}
                    className={`p-3.5 text-left transition-all cursor-pointer border ${
                      active
                        ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                        : 'border-[var(--border)] hover:border-[var(--text-3)]'
                    }`}
                    style={{
                      backgroundColor: t.bgBase,
                      color: t.text,
                      borderRadius: `${t.defaultRadius}px`,
                    }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold">{t.name}</span>
                      {active && (
                        <span
                          className="h-5 w-5 rounded-full flex items-center justify-center"
                          style={{ backgroundColor: t.accent, color: t.isLight ? '#fff' : '#000' }}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] opacity-75 mb-3">{t.mood}</p>
                    <div className="flex items-center gap-1.5">
                      <span className="h-3.5 w-3.5 rounded-full border border-white/20" style={{ backgroundColor: t.surface }} />
                      <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: t.accent }} />
                      <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: t.accent2 }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rf-panel p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-2)]">Font pack</label>
              <select
                value={themeStore.fontPack}
                onChange={(e) => themeStore.updateAppearance({ fontPack: e.target.value as FontPack })}
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                {FONT_PACKS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} — {f.desc}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-2)]">Text size</label>
              <div className="grid grid-cols-4 gap-2">
                {TEXT_SIZES.map((sz) => (
                  <button
                    key={sz.value}
                    type="button"
                    onClick={() => themeStore.updateAppearance({ textSize: sz.value })}
                    className={`py-2 text-xs font-semibold border cursor-pointer ${
                      themeStore.textSize === sz.value
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border-[var(--border)]'
                    }`}
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-2)]">Density</label>
              <div className="grid grid-cols-3 gap-2">
                {(['compact', 'comfortable', 'spacious'] as Density[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => themeStore.updateAppearance({ density: d })}
                    className={`py-2 text-xs font-semibold capitalize border cursor-pointer ${
                      themeStore.density === d
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border-[var(--border)]'
                    }`}
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-2)]">Surface style</label>
              <div className="grid grid-cols-3 gap-2">
                {(['solid', 'glass', 'pixel'] as SurfaceStyle[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => themeStore.updateAppearance({ surfaceStyle: s })}
                    className={`py-2 text-xs font-semibold capitalize border cursor-pointer ${
                      themeStore.surfaceStyle === s
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border-[var(--border)]'
                    }`}
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-2)]">Motion level</label>
              <div className="grid grid-cols-3 gap-2">
                {(['full', 'reduced', 'off'] as MotionLevel[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => themeStore.updateAppearance({ motion: m })}
                    className={`py-2 text-xs font-semibold capitalize border cursor-pointer ${
                      themeStore.motion === m
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border-[var(--border)]'
                    }`}
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-2)]">Startup animation</label>
              <div className="grid grid-cols-3 gap-2">
                {(['full', 'short', 'off'] as StartupAnimation[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => themeStore.updateAppearance({ startupAnimation: s })}
                    className={`py-2 text-xs font-semibold capitalize border cursor-pointer ${
                      themeStore.startupAnimation === s
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]'
                        : 'bg-[var(--surface)] text-[var(--text-2)] border-[var(--border)]'
                    }`}
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* THEME STUDIO TAB */}
      {activeTab === 'studio' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="rf-panel p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text)]">Customize preset</h2>

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">Preset name</label>
              <input
                type="text"
                value={studioDraft.name}
                onChange={(e) => setStudioDraft((d) => ({ ...d, name: e.target.value }))}
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[var(--text-2)]">Base theme</label>
              <select
                value={studioDraft.baseTheme}
                onChange={(e) =>
                  setStudioDraft((d) => ({ ...d, baseTheme: e.target.value as BuiltInThemeId }))
                }
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                {BUILT_IN_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[var(--text-2)]">
                <span>Accent colour</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={studioDraft.accent}
                    onChange={(e) => setStudioDraft((d) => ({ ...d, accent: e.target.value }))}
                    className="h-9 w-12 rounded cursor-pointer border border-[var(--border)] bg-transparent"
                  />
                  <span className="font-mono text-xs">{studioDraft.accent}</span>
                </div>
              </label>

              <label className="space-y-1 text-xs text-[var(--text-2)]">
                <span>Secondary colour</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={studioDraft.accent2}
                    onChange={(e) => setStudioDraft((d) => ({ ...d, accent2: e.target.value }))}
                    className="h-9 w-12 rounded cursor-pointer border border-[var(--border)] bg-transparent"
                  />
                  <span className="font-mono text-xs">{studioDraft.accent2}</span>
                </div>
              </label>
            </div>

            <p className={`text-xs ${accentAa ? 'text-[var(--success)]' : 'text-amber-400'}`}>
              Contrast vs base: {accentRatio.toFixed(2)}:1 {accentAa ? '· AA Pass' : '· Low contrast warning'}
            </p>

            <div className="space-y-3 pt-1">
              <label className="block space-y-1 text-xs text-[var(--text-2)]">
                <span className="flex justify-between">
                  <span>Corner radius</span>
                  <span className="tabular-nums">{studioDraft.radius}px</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={28}
                  value={studioDraft.radius}
                  onChange={(e) => setStudioDraft((d) => ({ ...d, radius: Number(e.target.value) }))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>

              <label className="block space-y-1 text-xs text-[var(--text-2)]">
                <span className="flex justify-between">
                  <span>Border width</span>
                  <span className="tabular-nums">{studioDraft.borderWidth}px</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={3}
                  step={0.5}
                  value={studioDraft.borderWidth}
                  onChange={(e) => setStudioDraft((d) => ({ ...d, borderWidth: Number(e.target.value) }))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>

              <label className="block space-y-1 text-xs text-[var(--text-2)]">
                <span className="flex justify-between">
                  <span>Film grain</span>
                  <span className="tabular-nums">{studioDraft.grain}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={8}
                  value={studioDraft.grain}
                  onChange={(e) => setStudioDraft((d) => ({ ...d, grain: Number(e.target.value) }))}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={handleSaveStudio}
                className="inline-flex items-center gap-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-4 py-2 cursor-pointer"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <Save className="h-3.5 w-3.5" />
                <span>Apply &amp; save theme</span>
              </button>

              <button
                type="button"
                onClick={handleExportTheme}
                className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs px-3 py-2 cursor-pointer"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export JSON</span>
              </button>

              <label
                className="inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs px-3 py-2 cursor-pointer"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Import JSON</span>
                <input type="file" accept=".json,application/json" className="sr-only" onChange={handleImportTheme} />
              </label>
            </div>

            {studioMsg && <p className="text-xs text-[var(--accent)]">{studioMsg}</p>}
          </section>

          {/* Live Preview Card */}
          <section
            className="p-6 border flex flex-col justify-between gap-6"
            style={{
              backgroundColor: baseMeta.bgBase,
              color: baseMeta.text,
              borderColor: baseMeta.isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)',
              borderWidth: `${studioDraft.borderWidth}px`,
              borderRadius: `${studioDraft.radius}px`,
            }}
          >
            <div className="space-y-3">
              <span className="text-xs uppercase tracking-widest opacity-60">Live Preview</span>
              <h3 className="text-xl font-bold">{studioDraft.name}</h3>
              <div
                className="p-4 flex items-center gap-3"
                style={{
                  backgroundColor: baseMeta.surface,
                  borderRadius: `${Math.max(0, studioDraft.radius - 2)}px`,
                }}
              >
                <div
                  className="h-12 w-12 shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${studioDraft.accent}, ${studioDraft.accent2})`,
                    borderRadius: `${Math.max(0, studioDraft.radius - 4)}px`,
                  }}
                />
                <div>
                  <p className="text-sm font-semibold">Sample Track Title</p>
                  <p className="text-xs opacity-70">Preview Artist · 03:42</p>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span
                className="px-4 py-2 text-xs font-bold"
                style={{
                  backgroundColor: studioDraft.accent,
                  color: baseMeta.isLight ? '#ffffff' : '#0f0d1c',
                  borderRadius: `${studioDraft.radius}px`,
                }}
              >
                Play
              </span>
              <span
                className="px-4 py-2 text-xs font-semibold"
                style={{
                  border: `1px solid ${studioDraft.accent2}`,
                  color: studioDraft.accent2,
                  borderRadius: `${studioDraft.radius}px`,
                }}
              >
                Secondary
              </span>
            </div>
          </section>
        </div>
      )}

      {/* COMPANION TAB */}
      {activeTab === 'companion' && (
        <section className="rf-panel p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Companion Mascot</h2>
              <p className="text-xs text-[var(--text-2)]">
                Presentation-only pixel mascot. Never affects playback or sends data to the server.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={companion.enabled}
                onChange={(e) => companion.update({ enabled: e.target.checked })}
                className="accent-[var(--accent)] h-4 w-4"
              />
              <span>Enabled</span>
            </label>
          </div>

          {/* Character Selector (Snowman is secondary, Rishi stays default) */}
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elev)] p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs text-[var(--text-2)]">
                <span>Active character</span>
                <select
                  value={companion.character}
                  onChange={(e) => companion.update({ character: e.target.value as CompanionCharacter })}
                  className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                  style={{ borderRadius: 'var(--radius-sm)' }}
                >
                  <option value="rishi">Rishi (Default)</option>
                  <option value="snowman">Snowman (Secondary)</option>
                </select>
              </label>

              {companion.character === 'snowman' ? (
                <label className="space-y-1 text-xs text-[var(--text-2)]">
                  <span>Snowman name</span>
                  <input
                    type="text"
                    maxLength={20}
                    value={companion.snowmanName}
                    onChange={(e) => companion.update({ snowmanName: e.target.value })}
                    placeholder="Snowy"
                    className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-3)] focus:outline-none focus:border-[var(--accent)]"
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  />
                </label>
              ) : (
                <div className="space-y-1 text-xs text-[var(--text-2)]">
                  <span>Character name</span>
                  <div
                    className="w-full bg-[var(--bg-base)]/60 border border-[var(--border)] px-3 py-2 text-sm text-[var(--text-3)]"
                    style={{ borderRadius: 'var(--radius-sm)' }}
                  >
                    Rishi (locked)
                  </div>
                </div>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-3)]">
              {companion.character === 'snowman'
                ? 'Snowman has its own frosty dialogues and you can rename it anytime.'
                : 'Rishi is the default mascot with headphones. Switch to Snowman anytime above.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs text-[var(--text-2)]">
              <span>Talkativeness</span>
              <select
                value={companion.talkativeness}
                onChange={(e) => companion.update({ talkativeness: e.target.value as Talkativeness })}
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <option value="chatty">Chatty</option>
                <option value="normal">Normal</option>
                <option value="quiet">Quiet (events only)</option>
                <option value="silent">Silent (poke only)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs text-[var(--text-2)]">
              <span>Dialogue language</span>
              <select
                value={companion.language}
                onChange={(e) => companion.update({ language: e.target.value as CompanionLanguage })}
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <option value="en">English</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </label>

            <label className="space-y-1 text-xs text-[var(--text-2)]">
              <span>Typewriter speed</span>
              <select
                value={companion.typewriterSpeed}
                onChange={(e) => companion.update({ typewriterSpeed: e.target.value as TypewriterSpeed })}
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <option value="slow">Slow</option>
                <option value="normal">Normal</option>
                <option value="fast">Fast</option>
                <option value="instant">Instant</option>
              </select>
            </label>

            <label className="space-y-1 text-xs text-[var(--text-2)]">
              <span>Anchor position</span>
              <select
                value={companion.anchor}
                onChange={(e) => {
                  companion.update({ anchor: e.target.value as CompanionAnchor });
                  companion.resetPosition();
                }}
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <option value="bottom-right">Bottom right</option>
                <option value="bottom-left">Bottom left</option>
                <option value="top-right">Top right</option>
              </select>
            </label>

            <label className="space-y-1 text-xs text-[var(--text-2)]">
              <span>Scale ({companion.scale}x)</span>
              <input
                type="range"
                min={1}
                max={4}
                step={1}
                value={companion.scale}
                onChange={(e) => companion.update({ scale: Number(e.target.value) as 1 | 2 | 3 | 4 })}
                className="w-full accent-[var(--accent)]"
              />
            </label>

            <label className="space-y-1 text-xs text-[var(--text-2)]">
              <span>Opacity ({Math.round(companion.opacity * 100)}%)</span>
              <input
                type="range"
                min={0.4}
                max={1}
                step={0.05}
                value={companion.opacity}
                onChange={(e) => companion.update({ opacity: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => companionBus.emit({ type: 'replay-intro' })}
              className="border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs px-3 py-2 cursor-pointer"
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              Replay intro
            </button>
            <button
              type="button"
              onClick={() => companionBus.emit({ type: 'replay-tour' })}
              className="border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs px-3 py-2 cursor-pointer"
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              Replay tour
            </button>
            <button
              type="button"
              onClick={companion.resetPosition}
              className="border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-hover)] text-xs px-3 py-2 cursor-pointer"
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              Reset position
            </button>
            {(['wave', 'success', 'error', 'sleep'] as const).map((emo) => (
              <button
                key={emo}
                type="button"
                onClick={() => companionBus.emit({ type: 'preview-reaction', emotion: emo })}
                className="border border-[var(--border)] bg-[var(--bg-base)] hover:bg-[var(--surface-hover)] text-xs capitalize px-3 py-2 cursor-pointer"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                Preview {emo}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* PROFILE TAB */}
      {activeTab === 'profile' && (
        <section className="rf-panel p-5 space-y-5 max-w-xl">
          <h2 className="text-sm font-semibold text-[var(--text)]">Local Profile</h2>

          <div className="flex items-center gap-4">
            <div className="h-20 w-20 rounded-full overflow-hidden border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center shrink-0">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
              ) : (
                <User className="h-8 w-8 text-[var(--text-3)]" />
              )}
            </div>
            <div className="space-y-1.5">
              <label
                className="inline-flex items-center gap-1.5 bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-3.5 py-2 cursor-pointer"
                style={{ borderRadius: 'var(--radius-sm)' }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload avatar</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                  className="sr-only"
                  onChange={handleAvatarUpload}
                />
              </label>
              <p className="text-[11px] text-[var(--text-3)]">
                JPEG, PNG, WebP, or GIF up to 10 MB. Converted to WebP, EXIF stripped. SVG rejected.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <label className="block space-y-1 text-xs text-[var(--text-2)]">
              <span>Display name</span>
              <input
                type="text"
                maxLength={24}
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder="Your name"
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              />
            </label>

            <label className="block space-y-1 text-xs text-[var(--text-2)]">
              <span>Status line</span>
              <input
                type="text"
                maxLength={80}
                value={profileStatus}
                onChange={(e) => setProfileStatus(e.target.value)}
                placeholder="Listening to late-night synths..."
                className="w-full bg-[var(--bg-base)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                style={{ borderRadius: 'var(--radius-sm)' }}
              />
            </label>

            <button
              type="button"
              onClick={() => void handleSaveProfile()}
              className="bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold px-4 py-2 cursor-pointer"
              style={{ borderRadius: 'var(--radius-sm)' }}
            >
              Save profile
            </button>

            {profileMsg && <p className="text-xs text-[var(--accent)]">{profileMsg}</p>}
          </div>
        </section>
      )}

      {/* DIAGNOSTICS TAB */}
      {activeTab === 'diagnostics' && (
        <section className="rf-panel p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[var(--text)]">Worker &amp; Client Diagnostics</h2>
          <pre
            className="text-xs overflow-x-auto p-4 bg-[var(--bg-base)] border border-[var(--border)] text-[var(--text-2)]"
            style={{ fontFamily: 'var(--font-mono)', borderRadius: 'var(--radius-sm)' }}
          >
            {JSON.stringify(health ?? { status: 'loading' }, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}
