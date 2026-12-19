import { clamp } from './format';
import { isStandaloneApp } from './nativeExtractor';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export interface EQPreset {
  name: string;
  gains: number[];
}

export const EQ_PRESETS: EQPreset[] = [
  { name: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { name: 'Bass Boost', gains: [6, 5, 4, 2, 0, 0, 0, 0, 1, 1] },
  { name: 'Vocal', gains: [-3, -2, -1, 1, 4, 5, 4, 2, 0, -1] },
  { name: 'Electronic', gains: [5, 4, 2, 0, -2, 1, 2, 4, 5, 4] },
  { name: 'Rock', gains: [4, 3, 1, -1, -2, 1, 3, 4, 4, 3] },
  { name: 'Treble Boost', gains: [-1, -1, 0, 0, 1, 2, 4, 6, 7, 7] },
  { name: 'Late Night', gains: [3, 2, 0, -1, 2, 3, 2, 1, -1, -2] },
];

export type DeckId = 'A' | 'B';

/**
 * Web Audio graph:
 * MediaElementSource (A/B) -> deckGain (A/B) -> rawAnalyser -> preGain -> biquad[10] EQ -> compressor -> outGain -> analyser -> destination
 */
export class AudioGraph {
  private ctx: AudioContext | null = null;
  private sources = new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>();
  private deckGains: Partial<Record<DeckId, GainNode>> = {};
  private rawAnalyser: AnalyserNode | null = null;
  private rawSampleBuf: Float32Array<ArrayBuffer> | null = null;
  private preGain: GainNode | null = null;
  private eqBands: BiquadFilterNode[] = [];
  private compressor: DynamicsCompressorNode | null = null;
  private outGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private masterVolume = 0.8;
  private muted = false;
  private preGainDb = 0;
  private eqGainsDb: number[] = new Array(EQ_FREQUENCIES.length).fill(0);
  private sinkId = 'default';

  public static isSinkSelectionSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx && 'setSinkId' in AudioCtx.prototype) return true;
    if (typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype) {
      return true;
    }
    return false;
  }

  public attachDecks(deckA: HTMLAudioElement, deckB: HTMLAudioElement): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.rawAnalyser = this.ctx.createAnalyser();
      this.rawAnalyser.fftSize = 2048;
      this.rawSampleBuf = new Float32Array(new ArrayBuffer(this.rawAnalyser.fftSize * 4));

      this.preGain = this.ctx.createGain();
      this.preGain.gain.value = this.dbToLinear(this.preGainDb);

      this.eqBands = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.ctx!.createBiquadFilter();
        filter.frequency.value = freq;
        if (idx === 0) {
          filter.type = 'lowshelf';
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        filter.gain.value = this.eqGainsDb[idx] ?? 0;
        return filter;
      });

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.15;

      this.outGain = this.ctx.createGain();
      this.outGain.gain.value = this.muted ? 0 : this.masterVolume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.78;
      this.analyser.minDecibels = -95;
      this.analyser.maxDecibels = -15;

      // Wire chain: rawAnalyser -> preGain -> eq[0..9] -> compressor -> outGain -> analyser -> destination
      this.rawAnalyser.connect(this.preGain);
      let prev: AudioNode = this.preGain;
      for (const band of this.eqBands) {
        prev.connect(band);
        prev = band;
      }
      prev.connect(this.compressor);
      this.compressor.connect(this.outGain);
      this.outGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      if (this.sinkId && this.sinkId !== 'default') {
        void this.applySinkIdToContext(this.sinkId);
      }
    }

    this.ensureDeckAttached('A', deckA, 1);
    this.ensureDeckAttached('B', deckB, 0);
  }

  private ensureDeckAttached(id: DeckId, el: HTMLAudioElement, initialGain: number): void {
    // In standalone APK/Desktop, direct googlevideo.com streams lack CORS headers.
    // Routing them through createMediaElementSource would silence output in WebView/Chromium.
    if (isStandaloneApp()) return;
    if (!this.ctx || !this.rawAnalyser) return;
    if (this.sources.has(el)) return;

    // Create MediaElementSource at most once per HTMLAudioElement
    const source = this.ctx.createMediaElementSource(el);
    const gain = this.ctx.createGain();
    gain.gain.value = initialGain;

    source.connect(gain);
    gain.connect(this.rawAnalyser);

    this.sources.set(el, source);
    this.deckGains[id] = gain;
  }

  public async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore if called outside user gesture; next gesture will resume
      }
    }
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  public setMasterVolume(volume: number, muted: boolean): void {
    this.masterVolume = clamp(volume, 0, 1);
    this.muted = muted;
    if (this.ctx && this.outGain) {
      const target = this.muted ? 0 : this.masterVolume;
      this.outGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  public setEQGains(gains: number[]): void {
    this.eqGainsDb = EQ_FREQUENCIES.map((_, i) => clamp(gains[i] ?? 0, -12, 12));
    if (this.ctx) {
      for (let i = 0; i < this.eqBands.length; i++) {
        this.eqBands[i].gain.setTargetAtTime(this.eqGainsDb[i], this.ctx.currentTime, 0.02);
      }
    }
  }

  public setPreGainDb(db: number, timeConstant = 0.04): void {
    this.preGainDb = clamp(db, -12, 12);
    if (this.ctx && this.preGain) {
      this.preGain.gain.setTargetAtTime(
        this.dbToLinear(this.preGainDb),
        this.ctx.currentTime,
        timeConstant,
      );
    }
  }

  /**
   * Computes unweighted RMS amplitude of raw input PCM (pre-EQ / pre-gain / pre-volume).
   */
  public getRawTimeDomainRms(): number | null {
    if (!this.rawAnalyser || !this.rawSampleBuf || !this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    this.rawAnalyser.getFloatTimeDomainData(this.rawSampleBuf);
    let sq = 0;
    for (let i = 0; i < this.rawSampleBuf.length; i++) {
      const s = this.rawSampleBuf[i];
      sq += s * s;
    }
    return Math.sqrt(sq / this.rawSampleBuf.length);
  }

  /**
   * Schedules equal-power (constant-energy) or instant gain transitions on a deck
   * to guarantee smooth crossfades without volume dips or clicks.
   */
  public setDeckGain(
    deck: DeckId,
    value: number,
    rampSeconds = 0,
    curveMode: 'linear' | 'fade-in' | 'fade-out' = 'linear',
  ): void {
    const node = this.deckGains[deck];
    if (!this.ctx || !node) return;
    const now = this.ctx.currentTime;
    const clamped = clamp(value, 0, 1);
    node.gain.cancelScheduledValues(now);

    if (rampSeconds <= 0.005) {
      node.gain.setValueAtTime(clamped, now);
      return;
    }

    const startVal = clamp(node.gain.value, 0, 1);
    if (curveMode === 'fade-in' || curveMode === 'fade-out') {
      const steps = 48;
      const curve = new Float32Array(steps);
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const shaped =
          curveMode === 'fade-in'
            ? Math.sin(t * Math.PI * 0.5)
            : Math.cos(t * Math.PI * 0.5);
        curve[i] = curveMode === 'fade-in' ? startVal + (clamped - startVal) * shaped : clamped + (startVal - clamped) * shaped;
      }
      node.gain.setValueCurveAtTime(curve, now, rampSeconds);
      return;
    }

    node.gain.setValueAtTime(startVal, now);
    node.gain.linearRampToValueAtTime(clamped, now + rampSeconds);
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  private async applySinkIdToContext(deviceId: string): Promise<boolean> {
    const ctxWithSink = this.ctx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!ctxWithSink || typeof ctxWithSink.setSinkId !== 'function') {
      return false;
    }
    const target = !deviceId || deviceId === 'default' ? '' : deviceId;
    try {
      await ctxWithSink.setSinkId(target);
      return true;
    } catch {
      return false;
    }
  }

  public async setSinkId(
    deviceId: string,
    decks?: [HTMLAudioElement, HTMLAudioElement],
  ): Promise<boolean> {
    this.sinkId = deviceId || 'default';

    if (this.ctx) {
      const ctxOk = await this.applySinkIdToContext(this.sinkId);
      if (ctxOk) return true;
    }

    if (decks) {
      const results = await Promise.all(
        decks.map(async (el) => {
          const mediaEl = el as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
          if (typeof mediaEl.setSinkId !== 'function') return false;
          try {
            await mediaEl.setSinkId(this.sinkId === 'default' ? '' : this.sinkId);
            return true;
          } catch {
            return false;
          }
        }),
      );
      if (results.some(Boolean)) return true;
    }

    return false;
  }

  private dbToLinear(db: number): number {
    return Math.pow(10, db / 20);
  }
}
