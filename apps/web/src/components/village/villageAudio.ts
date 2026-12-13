/**
 * Cozy procedural Web Audio soundscape & tactile Foley for the Village.
 *
 * Zero external audio assets: synthesizes a soft filtered-noise brook &
 * afternoon breeze plus warm wooden/stone placement Foley and gentle
 * pentatonic delivery chimes. Safe in SSR and jsdom (no-ops when
 * AudioContext is unavailable).
 */

const PENTATONIC_HZ = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99];

class VillageAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceRunning = false;
  private muted = false;
  private chimeIndex = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    }

    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.45;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.masterGain = master;
      return ctx;
    } catch {
      return null;
    }
  }

  /** Initialize the audio device during scene setup. No sources start here. */
  prepare(): void {
    if (!this.ctx && !this.muted) this.ensureContext();
  }

  /** Unlock audio on the first user gesture and fade in gentle ambience. */
  unlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (!this.ambienceRunning) {
      this.startAmbience();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : 0.45,
        this.ctx.currentTime,
        0.08,
      );
    }
  }

  private startAmbience(): void {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || this.ambienceRunning) return;

    try {
      // 3-second looping pink-ish noise buffer for soft breeze + brook murmur
      const length = Math.floor(ctx.sampleRate * 3);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.015) * 0.45;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      // Soft warm low-pass for gentle wind & distant brook
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 460;
      filter.Q.value = 0.65;

      // Slow LFO gently breathing the breeze frequency
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 140;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const ambGain = ctx.createGain();
      ambGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      ambGain.gain.exponentialRampToValueAtTime(0.075, ctx.currentTime + 1.4);

      source.connect(filter);
      filter.connect(ambGain);
      ambGain.connect(master);

      source.start();
      lfo.start();
      this.ambienceRunning = true;
    } catch {
      // Ignore Web Audio failures in restricted environments
    }
  }

  /** Warm hollow wooden "thock" + soft fifth harmonic when placing a building. */
  playPlaceBuilding(): void {
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;

    const now = ctx.currentTime;
    // Low wooden thud
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.11);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + 0.15);

    // Warm marimba-like overtone chime
    const note = PENTATONIC_HZ[this.chimeIndex % PENTATONIC_HZ.length]!;
    this.chimeIndex += 1;
    const bell = ctx.createOscillator();
    const bellGain = ctx.createGain();
    bell.type = "sine";
    bell.frequency.setValueAtTime(note, now + 0.02);
    bellGain.gain.setValueAtTime(0.001, now);
    bellGain.gain.linearRampToValueAtTime(0.11, now + 0.03);
    bellGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    bell.connect(bellGain);
    bellGain.connect(master);
    bell.start(now + 0.01);
    bell.stop(now + 0.4);
  }

  /** Crisp, light stone "clink" when laying cobbles, bridges, or garden walls. */
  playPlacePath(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;

    const now = ctx.currentTime;
    const pitch = 520 + Math.random() * 140;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.72, now + 0.065);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /** Gentle pentatonic sparkle on villager delivery or village milestone. */
  playDeliveryChime(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    const master = this.masterGain;
    if (!ctx || !master || this.muted) return;

    const now = ctx.currentTime;
    const base = PENTATONIC_HZ[this.chimeIndex % PENTATONIC_HZ.length]!;
    this.chimeIndex += 1;

    [base, base * 1.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.065;
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.075, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + 0.35);
    });
  }

  dispose(): void {
    // Closing stops the looping noise and LFO as well as the audible output.
    // A later visit unlocks a new context on its first gesture.
    const ctx = this.ctx;
    this.ctx = null;
    this.masterGain = null;
    this.ambienceRunning = false;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
  }
}

export const villageAudio = new VillageAudioEngine();
