/**
 * Procedural storybook foley for /village.
 *
 * Zero-dependency WebAudio synthesis: soft filtered oscillators and short
 * noise bursts, kept quiet and warm. The AudioContext is created lazily on the
 * first user-triggered sound and the module safely no-ops during SSR or when
 * WebAudio is unavailable.
 */

import type { BuildingKind } from "./resolve";

export interface VillageAudio {
  playBuild(kind?: BuildingKind): void;
  playErase(): void;
  playBrush(): void;
  playTree(): void;
  playPostcard(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  dispose(): void;
}

const MASTER_GAIN = 0.22;

type OscillatorKind = OscillatorType;

interface ToneOptions {
  type?: OscillatorKind;
  startFreq: number;
  endFreq?: number;
  startTime?: number;
  duration: number;
  peak: number;
  attack?: number;
}

interface NoiseOptions {
  filterType: BiquadFilterType;
  frequency: number;
  endFrequency?: number;
  q?: number;
  startTime?: number;
  duration: number;
  peak: number;
  attack?: number;
}

export function createVillageAudio(): VillageAudio {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let muted = false;
  let disposed = false;

  function ensureContext(): AudioContext | null {
    if (disposed) return null;

    if (context) {
      if (context.state === "suspended") {
        void context.resume().catch(() => {});
      }
      return context;
    }

    if (typeof window === "undefined") return null;
    const Ctor: typeof AudioContext | undefined =
      window.AudioContext ??
      (window as typeof window & {
        webkitAudioContext?: typeof AudioContext;
      }).webkitAudioContext;
    if (typeof Ctor !== "function") return null;

    try {
      const created = new Ctor();
      const gain = created.createGain();
      gain.gain.value = MASTER_GAIN;
      gain.connect(created.destination);
      context = created;
      master = gain;
      if (created.state === "suspended") {
        void created.resume().catch(() => {});
      }
      return created;
    } catch {
      context = null;
      master = null;
      return null;
    }
  }

  function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
      return noiseBuffer;
    }
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Simple deterministic-ish loose noise; amplitude kept low.
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buffer;
    return buffer;
  }

  function playTone(ctx: AudioContext, options: ToneOptions): void {
    if (!master) return;
    const {
      type = "sine",
      startFreq,
      endFreq = startFreq,
      startTime = 0,
      duration,
      peak,
      attack = 0.008,
    } = options;

    const now = ctx.currentTime + startTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, startFreq), now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(1, endFreq),
        now + duration
      );
    }

    const safeAttack = Math.min(attack, duration * 0.5);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  }

  function playNoise(ctx: AudioContext, options: NoiseOptions): void {
    if (!master) return;
    const {
      filterType,
      frequency,
      endFrequency = frequency,
      q = 0.8,
      startTime = 0,
      duration,
      peak,
      attack = 0.006,
    } = options;

    const now = ctx.currentTime + startTime;
    const source = ctx.createBufferSource();
    source.buffer = getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(20, frequency), now);
    if (endFrequency !== frequency) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(20, endFrequency),
        now + duration
      );
    }

    const gain = ctx.createGain();
    const safeAttack = Math.min(attack, duration * 0.5);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(now);
    source.stop(now + duration + 0.02);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  function playThock(ctx: AudioContext): void {
    // Warm wooden "thock": downward triangle body + tiny soft pop.
    playTone(ctx, {
      type: "triangle",
      startFreq: 220,
      endFreq: 130,
      duration: 0.17,
      peak: 0.3,
      attack: 0.006,
    });
    playNoise(ctx, {
      filterType: "lowpass",
      frequency: 900,
      q: 0.6,
      duration: 0.035,
      peak: 0.08,
      attack: 0.003,
    });
  }

  function playPlop(ctx: AudioContext): void {
    // Gentle water plop.
    playTone(ctx, {
      type: "sine",
      startFreq: 320,
      endFreq: 540,
      duration: 0.18,
      peak: 0.26,
      attack: 0.01,
    });
  }

  function playChime(ctx: AudioContext, startTime: number): void {
    // Quiet warm harmonic bell chime with a long gentle decay.
    playTone(ctx, {
      type: "sine",
      startFreq: 523.25,
      duration: 0.65,
      peak: 0.12,
      attack: 0.02,
      startTime,
    });
    playTone(ctx, {
      type: "sine",
      startFreq: 783.99,
      duration: 0.65,
      peak: 0.07,
      attack: 0.025,
      startTime: startTime + 0.015,
    });
  }

  function playMarimba(ctx: AudioContext): void {
    // Warm marimba-like ascending fifth.
    playTone(ctx, {
      type: "sine",
      startFreq: 330,
      duration: 0.26,
      peak: 0.22,
      attack: 0.008,
    });
    playTone(ctx, {
      type: "triangle",
      startFreq: 330,
      duration: 0.16,
      peak: 0.05,
      attack: 0.008,
    });
    playTone(ctx, {
      type: "sine",
      startFreq: 495,
      duration: 0.34,
      peak: 0.2,
      attack: 0.008,
      startTime: 0.09,
    });
    playTone(ctx, {
      type: "triangle",
      startFreq: 495,
      duration: 0.2,
      peak: 0.045,
      attack: 0.008,
      startTime: 0.09,
    });
  }

  return {
    playBuild(kind?: BuildingKind): void {
      if (muted) return;
      const ctx = ensureContext();
      if (!ctx) return;

      if (kind === "bridge" || kind === "dock") {
        playPlop(ctx);
        return;
      }
      if (kind === "chapel" || kind === "lighthouse") {
        playThock(ctx);
        playChime(ctx, 0.08);
        return;
      }
      if (kind === "bakery" || kind === "market" || kind === "inn") {
        playMarimba(ctx);
        return;
      }
      playThock(ctx);
    },

    playErase(): void {
      if (muted) return;
      const ctx = ensureContext();
      if (!ctx) return;
      playNoise(ctx, {
        filterType: "lowpass",
        frequency: 1600,
        endFrequency: 480,
        q: 0.7,
        duration: 0.16,
        peak: 0.14,
        attack: 0.012,
      });
      playTone(ctx, {
        type: "sine",
        startFreq: 190,
        endFreq: 120,
        duration: 0.18,
        peak: 0.14,
        attack: 0.012,
      });
    },

    playBrush(): void {
      if (muted) return;
      const ctx = ensureContext();
      if (!ctx) return;
      playNoise(ctx, {
        filterType: "bandpass",
        frequency: 900,
        q: 1.1,
        duration: 0.07,
        peak: 0.11,
        attack: 0.014,
      });
    },

    playTree(): void {
      if (muted) return;
      const ctx = ensureContext();
      if (!ctx) return;
      playNoise(ctx, {
        filterType: "highpass",
        frequency: 2400,
        q: 0.7,
        duration: 0.085,
        peak: 0.08,
        attack: 0.01,
      });
      playTone(ctx, {
        type: "sine",
        startFreq: 440,
        endFreq: 560,
        duration: 0.06,
        peak: 0.06,
        attack: 0.008,
      });
    },

    playPostcard(): void {
      if (muted) return;
      const ctx = ensureContext();
      if (!ctx) return;
      // Two tiny crisp clicks 35ms apart, like a soft vintage shutter.
      playNoise(ctx, {
        filterType: "bandpass",
        frequency: 1900,
        q: 1.4,
        duration: 0.022,
        peak: 0.13,
        attack: 0.0015,
      });
      playNoise(ctx, {
        filterType: "bandpass",
        frequency: 2500,
        q: 1.5,
        startTime: 0.035,
        duration: 0.02,
        peak: 0.09,
        attack: 0.0015,
      });
    },

    setMuted(value: boolean): void {
      muted = value;
    },

    isMuted(): boolean {
      return muted;
    },

    dispose(): void {
      disposed = true;
      if (context) {
        const closing = context;
        context = null;
        master = null;
        noiseBuffer = null;
        void closing.close().catch(() => {});
      } else {
        master = null;
        noiseBuffer = null;
      }
    },
  };
}
