export type NatureSoundMode = 'off' | 'rain' | 'ocean';

const DEFAULT_GAIN_SCALE = 0.38;

function createSeamlessNoiseBuffer(
  ctx: AudioContext,
  durationSec: number,
  color: 'pink' | 'brown'
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const fadeSamples = Math.floor(sampleRate * 0.6);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    const raw = new Float32Array(length + fadeSamples);

    if (color === 'pink') {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < raw.length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.075;
        b6 = white * 0.115926;
      }
    } else {
      let lastOut = 0;
      for (let i = 0; i < raw.length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        raw[i] = lastOut * 2.2;
      }
    }

    // Equal-power crossfade tail into head so looping has no seam click.
    for (let i = 0; i < length; i++) {
      if (i < fadeSamples) {
        const t = i / fadeSamples;
        const fadeIn = Math.sin(t * Math.PI * 0.5);
        const fadeOut = Math.cos(t * Math.PI * 0.5);
        out[i] = raw[i] * fadeIn + raw[length + i] * fadeOut;
      } else {
        out[i] = raw[i];
      }
    }
  }

  return buffer;
}

class NatureSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeMode: NatureSoundMode = 'off';
  private volume = 0.45;
  private cleanupNodes: (() => void) | null = null;
  private stopTimer: number | null = null;
  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private teardownActiveGraph(): void {
    if (this.cleanupNodes) {
      this.cleanupNodes();
      this.cleanupNodes = null;
    }
  }

  public start(mode: Exclude<NatureSoundMode, 'off'>, volume = this.volume): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    if (this.activeMode === mode && this.cleanupNodes) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.volume * DEFAULT_GAIN_SCALE, now, 0.12);
      return;
    }

    this.teardownActiveGraph();
    this.activeMode = mode;

    const stoppableSources: (AudioBufferSourceNode | OscillatorNode)[] = [];
    const disconnectNodes: AudioNode[] = [];

    if (mode === 'rain') {
      if (!this.pinkBuffer) {
        this.pinkBuffer = createSeamlessNoiseBuffer(ctx, 6, 'pink');
      }

      // Layer 1: Warm steady drizzle bed
      const baseSrc = ctx.createBufferSource();
      baseSrc.buffer = this.pinkBuffer;
      baseSrc.loop = true;

      const baseLp = ctx.createBiquadFilter();
      baseLp.type = 'lowpass';
      baseLp.frequency.value = 980;
      baseLp.Q.value = 0.6;

      const baseHp = ctx.createBiquadFilter();
      baseHp.type = 'highpass';
      baseHp.frequency.value = 120;

      const baseGain = ctx.createGain();
      baseGain.gain.value = 0.85;

      baseSrc.connect(baseHp);
      baseHp.connect(baseLp);
      baseLp.connect(baseGain);
      baseGain.connect(this.masterGain);

      // Layer 2: Soft patter on leaves / windowpane with gentle swell LFO
      const patterSrc = ctx.createBufferSource();
      patterSrc.buffer = this.pinkBuffer;
      patterSrc.loop = true;

      const patterBp = ctx.createBiquadFilter();
      patterBp.type = 'bandpass';
      patterBp.frequency.value = 2600;
      patterBp.Q.value = 0.9;

      const patterGain = ctx.createGain();
      patterGain.gain.value = 0.24;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.16;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.08;
      lfo.connect(lfoDepth);
      lfoDepth.connect(patterGain.gain);

      patterSrc.connect(patterBp);
      patterBp.connect(patterGain);
      patterGain.connect(this.masterGain);

      baseSrc.start(now);
      patterSrc.start(now, 2.1);
      lfo.start(now);

      stoppableSources.push(baseSrc, patterSrc, lfo);
      disconnectNodes.push(baseHp, baseLp, baseGain, patterBp, patterGain, lfoDepth);
    } else {
      if (!this.brownBuffer) {
        this.brownBuffer = createSeamlessNoiseBuffer(ctx, 8, 'brown');
      }
      if (!this.pinkBuffer) {
        this.pinkBuffer = createSeamlessNoiseBuffer(ctx, 6, 'pink');
      }

      // Layer 1: Deep rolling surf swell
      const surfSrc = ctx.createBufferSource();
      surfSrc.buffer = this.brownBuffer;
      surfSrc.loop = true;

      const surfLp = ctx.createBiquadFilter();
      surfLp.type = 'lowpass';
      surfLp.frequency.value = 340;
      surfLp.Q.value = 0.7;

      const surfGain = ctx.createGain();
      surfGain.gain.value = 0.65;

      const waveLfo = ctx.createOscillator();
      waveLfo.type = 'sine';
      waveLfo.frequency.value = 0.115; // ~8.7s calm ocean wave cycle

      const waveFilterDepth = ctx.createGain();
      waveFilterDepth.gain.value = 210;
      waveLfo.connect(waveFilterDepth);
      waveFilterDepth.connect(surfLp.frequency);

      const waveAmpDepth = ctx.createGain();
      waveAmpDepth.gain.value = 0.34;
      waveLfo.connect(waveAmpDepth);
      waveAmpDepth.connect(surfGain.gain);

      surfSrc.connect(surfLp);
      surfLp.connect(surfGain);
      surfGain.connect(this.masterGain);

      // Layer 2: Soft receding sea foam shimmer
      const foamSrc = ctx.createBufferSource();
      foamSrc.buffer = this.pinkBuffer;
      foamSrc.loop = true;

      const foamBp = ctx.createBiquadFilter();
      foamBp.type = 'bandpass';
      foamBp.frequency.value = 1350;
      foamBp.Q.value = 0.7;

      const foamGain = ctx.createGain();
      foamGain.gain.value = 0.14;

      const foamLfo = ctx.createOscillator();
      foamLfo.type = 'sine';
      foamLfo.frequency.value = 0.115;
      const foamDepth = ctx.createGain();
      foamDepth.gain.value = 0.11;
      foamLfo.connect(foamDepth);
      foamDepth.connect(foamGain.gain);

      foamSrc.connect(foamBp);
      foamBp.connect(foamGain);
      foamGain.connect(this.masterGain);

      surfSrc.start(now);
      foamSrc.start(now, 1.4);
      waveLfo.start(now);
      foamLfo.start(now);

      stoppableSources.push(surfSrc, foamSrc, waveLfo, foamLfo);
      disconnectNodes.push(
        surfLp,
        surfGain,
        waveFilterDepth,
        waveAmpDepth,
        foamBp,
        foamGain,
        foamDepth
      );
    }

    this.cleanupNodes = () => {
      for (const s of stoppableSources) {
        try {
          s.stop();
          s.disconnect();
        } catch {
          // already stopped
        }
      }
      for (const n of disconnectNodes) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
    };

    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.setTargetAtTime(this.volume * DEFAULT_GAIN_SCALE, now, 0.35);
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.ctx && this.masterGain && this.activeMode !== 'off') {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(this.volume * DEFAULT_GAIN_SCALE, this.ctx.currentTime, 0.08);
    }
  }

  public stop(): void {
    if (this.activeMode === 'off' && !this.cleanupNodes) return;
    this.activeMode = 'off';
    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0, now, 0.14);
      this.stopTimer = window.setTimeout(() => {
        this.teardownActiveGraph();
        this.stopTimer = null;
      }, 650);
    } else {
      this.teardownActiveGraph();
    }
  }
}

export const natureSoundEngine = new NatureSoundEngine();
