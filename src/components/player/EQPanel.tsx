import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Gauge,
  Moon,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Speaker,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../../lib/audioGraph';
import { audioEngine } from '../../lib/engine';
import { formatDuration } from '../../lib/format';
import { usePlayerStore } from '../../store/player';
import { useUiStore } from '../../store/ui';

function formatBandLabel(freq: number): string {
  return freq >= 1000 ? `${freq / 1000}k` : `${freq}`;
}

interface OutputDeviceOption {
  deviceId: string;
  label: string;
}

const SLEEP_MINUTES = [15, 30, 45, 60] as const;
const SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 2] as const;
const SPECTRUM_BAR_COUNT = 28;

function SpectrumCanvas({ eqGains, playing }: { eqGains: number[]; playing: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedRef = useRef<Float32Array>(new Float32Array(SPECTRUM_BAR_COUNT));
  const latestRef = useRef({ eqGains, playing });
  latestRef.current = { eqGains, playing };

  useEffect(() => {
    let rafId = 0;
    let freqData = new Uint8Array(512);

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const { eqGains: gains, playing: isPlaying } = latestRef.current;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const cssW = canvas.clientWidth || 320;
          const cssH = canvas.clientHeight || 88;
          if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
            canvas.width = Math.floor(cssW * dpr);
            canvas.height = Math.floor(cssH * dpr);
          }

          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, cssW, cssH);

          // Center 0 dB grid line
          ctx.strokeStyle = 'rgba(255,255,255,0.08)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(0, cssH * 0.5);
          ctx.lineTo(cssW, cssH * 0.5);
          ctx.stroke();

          const analyser = audioEngine.getAnalyser();
          const smoothed = smoothedRef.current;

          if (analyser && isPlaying) {
            const binCount = analyser.frequencyBinCount;
            if (freqData.length < binCount) {
              freqData = new Uint8Array(binCount);
            }
            const slice = freqData.subarray(0, binCount);
            analyser.getByteFrequencyData(slice);
            const sampleRate = analyser.context.sampleRate || 48000;
            const nyquist = sampleRate / 2;

            for (let b = 0; b < SPECTRUM_BAR_COUNT; b++) {
              const t0 = b / SPECTRUM_BAR_COUNT;
              const t1 = (b + 1) / SPECTRUM_BAR_COUNT;
              const f0 = 28 * Math.pow(17000 / 28, t0);
              const f1 = 28 * Math.pow(17000 / 28, t1);
              const i0 = Math.max(0, Math.floor((f0 / nyquist) * binCount));
              const i1 = Math.min(binCount - 1, Math.max(i0, Math.ceil((f1 / nyquist) * binCount)));

              let peak = 0;
              for (let k = i0; k <= i1; k++) {
                if (slice[k] > peak) peak = slice[k];
              }
              const normalized = peak / 255;
              smoothed[b] = normalized > smoothed[b] ? normalized : smoothed[b] * 0.84 + normalized * 0.16;
            }
          } else {
            for (let b = 0; b < SPECTRUM_BAR_COUNT; b++) {
              smoothed[b] *= 0.88;
            }
          }

          // Draw live spectrum bars
          const gap = 3;
          const barW = Math.max(3, (cssW - gap * (SPECTRUM_BAR_COUNT - 1)) / SPECTRUM_BAR_COUNT);
          for (let b = 0; b < SPECTRUM_BAR_COUNT; b++) {
            const val = smoothed[b];
            const barH = Math.max(2, val * (cssH - 8));
            const x = b * (barW + gap);
            const y = cssH - barH;

            const grad = ctx.createLinearGradient(0, y, 0, cssH);
            const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2383e2';
            const accent2 = getComputedStyle(document.documentElement).getPropertyValue('--accent-2').trim() || '#37352f';
            grad.addColorStop(0, accent2);
            grad.addColorStop(0.55, accent);
            grad.addColorStop(1, 'rgba(30,215,96,0.22)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, [2, 2, 0, 0]);
            ctx.fill();
          }

          // Draw 10-band EQ response curve overlay
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          gains.forEach((db, idx) => {
            const x = (idx / (gains.length - 1)) * (cssW - 12) + 6;
            const y = cssH * 0.5 - (db / 12) * (cssH * 0.38);
            if (idx === 0) {
              ctx.moveTo(x, y);
            } else {
              const prevX = ((idx - 1) / (gains.length - 1)) * (cssW - 12) + 6;
              const prevY = cssH * 0.5 - (gains[idx - 1] / 12) * (cssH * 0.38);
              const midX = (prevX + x) * 0.5;
              ctx.bezierCurveTo(midX, prevY, midX, y, x, y);
            }
          });
          ctx.stroke();

          // Band nodes on EQ curve
          for (let idx = 0; idx < gains.length; idx++) {
            const x = (idx / (gains.length - 1)) * (cssW - 12) + 6;
            const y = cssH * 0.5 - (gains[idx] / 12) * (cssH * 0.38);
            const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2383e2';
            const muted = getComputedStyle(document.documentElement).getPropertyValue('--text-3').trim() || '#8a8985';
            ctx.fillStyle = Math.abs(gains[idx]) > 0.1 ? acc : muted;
            ctx.beginPath();
            ctx.arc(x, y, 2.75, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.restore();
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="relative rounded-xl border border-[var(--border)] bg-[var(--bg-base)] p-2.5 overflow-hidden">
      <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-3)] mb-1.5 px-0.5">
        <span className="inline-flex items-center gap-1.5 text-[var(--text-2)]">
          <Activity className="h-3 w-3 text-[var(--accent)]" />
          <span>Live Spectrum &amp; EQ Curve</span>
        </span>
        <span>+12 / 0 / -12 dB</span>
      </div>
      <canvas
        ref={canvasRef}
        aria-label="Live audio spectrum and EQ response curve"
        className="w-full h-[88px] block"
      />
    </div>
  );
}

export function EQPanel() {
  const { eqOpen, setEqOpen } = useUiStore();
  const {
    queue,
    status,
    eqPreset,
    eqGains,
    fadeSeconds,
    gapless,
    normalization,
    normGainDb,
    normMeasuredRmsDb,
    playbackRate,
    sleepTimerMode,
    sleepRemainingSec,
    sinkId,
    sinkSupported,
    isCrossfading,
    setEQPreset,
    setEQGains,
    resetEQ,
    setFadeSeconds,
    setGapless,
    setNormalization,
    setPlaybackRate,
    startSleepTimer,
    setSleepEndOfTrack,
    clearSleepTimer,
    setOutputDevice,
  } = usePlayerStore();

  const [devices, setDevices] = useState<OutputDeviceOption[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);

  const refreshDevices = useCallback(async () => {
    if (
      !sinkSupported ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      setDevices([]);
      return;
    }

    setDevicesLoading(true);
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const outputs = list
        .filter((d) => d.kind === 'audiooutput')
        .map((d, idx) => ({
          deviceId: d.deviceId || 'default',
          label:
            d.label ||
            (d.deviceId === 'default'
              ? 'System Default Output'
              : `Audio Output ${idx + 1}`),
        }));
      setDevices(outputs);
    } catch {
      setDevices([]);
    } finally {
      setDevicesLoading(false);
    }
  }, [sinkSupported]);

  useEffect(() => {
    if (!eqOpen) return;
    void refreshDevices();
  }, [eqOpen, refreshDevices]);

  if (!eqOpen) return null;

  const isPlaying = status === 'playing';
  const hasQueue = queue.length > 0;

  return (
    <aside
      aria-label="Audio Studio Controls"
      className={`fixed top-0 right-0 z-50 w-full sm:w-[420px] bg-[var(--bg-elev)]/98 backdrop-blur-xl border-l border-[var(--border)] shadow-2xl flex flex-col ${
        hasQueue
          ? 'bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-[88px]'
          : 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))] lg:bottom-0'
      }`}
    >
      {/* Header */}
      <div className="h-14 px-4 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="text-sm font-semibold text-[var(--text)]">Audio Studio &amp; FX</h2>
          {isCrossfading && (
            <span className="rounded-full bg-[var(--accent)]/15 border border-[var(--accent)]/30 px-2 py-0.5 text-[10px] font-medium text-[var(--accent)]">
              Crossfading
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEqOpen(false)}
          aria-label="Close audio controls"
          className="p-1.5 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Live Spectrum + Curve */}
        <SpectrumCanvas eqGains={eqGains} playing={isPlaying} />

        {/* Equalizer Section */}
        <section className="rounded-xl border border-[var(--border)] bg-white/[0.02] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-2)]">
                10-Band Equalizer
              </h3>
              <p className="text-[11px] text-[var(--text-3)]">
                Preset: <span className="text-[var(--accent)] font-medium">{eqPreset}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={resetEQ}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--text-2)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Flat</span>
            </button>
          </div>

          {/* Preset pills */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="EQ Presets">
            {EQ_PRESETS.map((preset) => {
              const active = eqPreset === preset.name;
              return (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => setEQPreset(preset.name, preset.gains)}
                  aria-pressed={active}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] hover:text-[var(--text)]'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>

          {/* 10 Vertical Band Sliders */}
          <div className="grid grid-cols-10 gap-1 pt-1">
            {EQ_FREQUENCIES.map((freq, idx) => {
              const gain = eqGains[idx] ?? 0;
              return (
                <div key={freq} className="flex flex-col items-center gap-1.5">
                  <span className="text-[10px] font-mono tabular-nums text-[var(--text-2)]">
                    {gain > 0 ? `+${gain}` : gain}
                  </span>
                  <div className="h-28 flex items-center justify-center">
                    <input
                      id={`eq-band-${freq}`}
                      name={`eq_band_${freq}`}
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={gain}
                      aria-label={`${formatBandLabel(freq)} Hz EQ band`}
                      onDoubleClick={() => {
                        const next = [...eqGains];
                        next[idx] = 0;
                        setEQGains(next);
                      }}
                      onChange={(e) => {
                        const next = [...eqGains];
                        next[idx] = Number(e.target.value);
                        setEQGains(next);
                      }}
                      style={{
                        writingMode: 'vertical-lr',
                        direction: 'rtl',
                      }}
                      className="h-24 w-5 accent-[var(--accent)] cursor-pointer"
                    />
                  </div>
                  <span className="text-[10px] font-mono text-[var(--text-3)]">
                    {formatBandLabel(freq)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Transitions: Crossfade & Gapless */}
        <section className="rounded-xl border border-[var(--border)] bg-white/[0.02] p-3.5 space-y-3.5">
          <div className="flex items-center gap-2">
            <AudioLines className="h-4 w-4 text-[var(--accent)]" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-2)]">
              Transitions
            </h3>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="crossfade-slider" className="text-[var(--text-2)] font-medium">
                Crossfade Duration
              </label>
              <span className="font-mono tabular-nums text-[var(--accent)]">
                {fadeSeconds > 0 ? `${fadeSeconds.toFixed(1)}s` : 'Off'}
              </span>
            </div>
            <input
              id="crossfade-slider"
              name="crossfadeSeconds"
              type="range"
              min={0}
              max={12}
              step={0.5}
              value={fadeSeconds}
              onChange={(e) => setFadeSeconds(Number(e.target.value))}
              className="w-full accent-[var(--accent)] cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-[var(--text-3)] font-mono">
              <span>0s (Gapless)</span>
              <span>6s</span>
              <span>12s</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--border)]">
            <div>
              <p className="text-xs font-medium text-[var(--text)]">Gapless Playback</p>
              <p className="text-[11px] text-[var(--text-3)]">
                {fadeSeconds > 0
                  ? 'Active when Crossfade is set to 0s'
                  : 'Preloads next track 8s early and swaps cleanly'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={gapless}
              aria-label="Toggle gapless playback"
              onClick={() => setGapless(!gapless)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                gapless ? 'bg-[var(--accent)]' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-black transition-transform ${
                  gapless ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </section>

        {/* Loudness Normalization & Playback Speed */}
        <section className="rounded-xl border border-[var(--border)] bg-white/[0.02] p-3.5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-medium text-[var(--text)]">Volume Normalization</p>
                <p className="text-[11px] text-[var(--text-3)]">
                  {!normalization
                    ? 'Bypassed (0.0 dB pre-gain)'
                    : normMeasuredRmsDb !== null
                      ? `Applied ${normGainDb > 0 ? `+${normGainDb.toFixed(1)}` : normGainDb.toFixed(1)} dB · Track RMS ${normMeasuredRmsDb.toFixed(1)} dBFS`
                      : 'Target -14 dBFS · Analyzing track loudness'}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={normalization}
              aria-label="Toggle volume normalization"
              onClick={() => setNormalization(!normalization)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                normalization ? 'bg-[var(--accent)]' : 'bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-black transition-transform ${
                  normalization ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--border)]">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-2)] font-medium">
                <Gauge className="h-3.5 w-3.5 text-[var(--accent)]" />
                <label htmlFor="speed-slider">Playback Speed</label>
                <span className="rounded bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-2)]">
                  Pitch preserved
                </span>
              </span>
              <span className="font-mono tabular-nums text-[var(--accent)]">
                {playbackRate.toFixed(2)}x
              </span>
            </div>

            <input
              id="speed-slider"
              name="playbackSpeed"
              type="range"
              min={0.5}
              max={2}
              step={0.05}
              value={playbackRate}
              onChange={(e) => setPlaybackRate(Number(e.target.value))}
              className="w-full accent-[var(--accent)] cursor-pointer"
            />

            <div className="flex flex-wrap gap-1.5">
              {SPEED_PRESETS.map((rate) => {
                const active = Math.abs(playbackRate - rate) < 0.01;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-mono transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--on-accent)] font-semibold'
                        : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)]'
                    }`}
                  >
                    {rate}x
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Sleep Timer */}
        <section className="rounded-xl border border-[var(--border)] bg-white/[0.02] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Moon className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-2)]">
                Sleep Timer
              </h3>
            </div>
            {sleepTimerMode !== 'off' && (
              <span className="text-xs font-mono tabular-nums text-[var(--accent)]">
                {sleepTimerMode === 'end-of-track'
                  ? 'End of track'
                  : sleepRemainingSec !== null
                    ? formatDuration(sleepRemainingSec)
                    : 'Active'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={clearSleepTimer}
              className={`rounded-lg px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                sleepTimerMode === 'off'
                  ? 'bg-[var(--surface-hover)] text-[var(--text)] font-medium'
                  : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)] hover:text-[var(--text)]'
              }`}
            >
              Off
            </button>
            {SLEEP_MINUTES.map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => startSleepTimer(mins)}
                className="rounded-lg bg-[var(--surface)] hover:bg-[var(--surface)] px-2.5 py-1 text-[11px] text-[var(--text-2)] cursor-pointer"
              >
                {mins}m
              </button>
            ))}
            <button
              type="button"
              onClick={setSleepEndOfTrack}
              className={`rounded-lg px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                sleepTimerMode === 'end-of-track'
                  ? 'bg-[var(--accent)] text-[var(--on-accent)] font-semibold'
                  : 'bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--surface)]'
              }`}
            >
              End of track
            </button>
          </div>
        </section>

        {/* Audio Output Device */}
        <section className="rounded-xl border border-[var(--border)] bg-white/[0.02] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Speaker className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-2)]">
                Audio Output Device
              </h3>
            </div>
            {sinkSupported && (
              <button
                type="button"
                onClick={() => void refreshDevices()}
                aria-label="Refresh output devices"
                className="p-1 rounded-lg text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--surface)] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${devicesLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          {!sinkSupported ? (
            <div className="flex items-start gap-2 rounded-lg bg-[var(--surface)] px-3 py-2 text-[11px] text-[var(--text-2)]">
              <Volume2 className="h-3.5 w-3.5 text-[var(--text-3)] shrink-0 mt-0.5" />
              <span>
                Audio output routing (<code>setSinkId</code>) is not supported by this browser.
                Playing via System Default output.
              </span>
            </div>
          ) : devices.length === 0 ? (
            <p className="text-[11px] text-[var(--text-3)]">
              No enumerable output devices found — playing through System Default output.
            </p>
          ) : (
            <select
              id="output-device-select"
              name="outputDevice"
              aria-label="Select audio output device"
              value={devices.some((d) => d.deviceId === sinkId) ? sinkId : 'default'}
              onChange={(e) => void setOutputDevice(e.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            >
              {devices.map((dev) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label}
                </option>
              ))}
            </select>
          )}
        </section>
      </div>
    </aside>
  );
}
