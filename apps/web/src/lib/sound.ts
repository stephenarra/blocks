/**
 * Zero-dependency procedural WebAudio foley for tactile toybox feedback.
 * Safely no-ops in SSR, test environments, or when muted.
 */

let audioCtx: AudioContext | null = null;
let soundEnabled = true;

export const setSoundEnabled = (enabled: boolean) => {
  soundEnabled = enabled;
};

export const isSoundEnabled = () => soundEnabled;

const getAudioContext = (): AudioContext | null => {
  if (!soundEnabled || typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
};

const playTone = (
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  type: OscillatorType = "sine",
  gainPeak = 0.08,
  delaySec = 0
) => {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, freqEnd),
      now + durationSec
    );

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  } catch {
    // Ignore audio context autoplay errors
  }
};

export const playPlaceSound = (pitchStep = 0) => {
  const mult = Math.pow(1.06, Math.min(12, Math.max(0, pitchStep)));
  playTone(260 * mult, 420 * mult, 0.065, "triangle", 0.09);
};

export const playStampSound = () => {
  playTone(320, 480, 0.08, "triangle", 0.09, 0);
  playTone(480, 680, 0.09, "sine", 0.08, 0.055);
};

export const playEraseSound = () => {
  playTone(260, 110, 0.09, "sine", 0.08);
};

export const playPaintSound = () => {
  playTone(420, 520, 0.05, "sine", 0.06);
};

export const playRotateSound = () => {
  playTone(540, 660, 0.04, "triangle", 0.05);
};

export const playUndoSound = () => {
  playTone(360, 220, 0.075, "sine", 0.06);
};

export const playSnapSound = () => {
  playTone(310, 560, 0.055, "triangle", 0.09, 0);
  playTone(620, 740, 0.045, "sine", 0.05, 0.035);
};

export const playWarningSound = () => {
  playTone(220, 180, 0.09, "sawtooth", 0.05, 0);
};

export const playLaunchSound = () => {
  playTone(140, 420, 0.24, "sawtooth", 0.07, 0);
  playTone(280, 760, 0.28, "triangle", 0.08, 0.08);
};

export const playLaserSound = () => {
  playTone(980, 260, 0.08, "sawtooth", 0.055);
};

export const playExplosionSound = () => {
  playTone(140, 42, 0.26, "sawtooth", 0.11, 0);
  playTone(95, 36, 0.32, "triangle", 0.09, 0.03);
};

export const playBreakSound = () => {
  playTone(190, 65, 0.09, "triangle", 0.11);
  playTone(640, 180, 0.045, "square", 0.025);
};
