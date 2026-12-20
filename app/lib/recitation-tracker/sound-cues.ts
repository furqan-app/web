export type MemorizationCueKind =
  | "start"
  | "stop"
  | "mistake"
  | "corrected"
  | "hint";

type ToneStep = {
  freqHz: number;
  offsetSec: number;
  durationSec: number;
  peakGain: number;
  attackSec?: number;
  wave?: OscillatorType;
};

const CUE_TONES: Record<MemorizationCueKind, readonly ToneStep[]> = {
  start: [
    { freqHz: 392, offsetSec: 0, durationSec: 0.12, peakGain: 0.085, attackSec: 0.02 },
    { freqHz: 523.25, offsetSec: 0.095, durationSec: 0.18, peakGain: 0.08, attackSec: 0.022 },
  ],
  stop: [
    { freqHz: 493.88, offsetSec: 0, durationSec: 0.11, peakGain: 0.075, attackSec: 0.018 },
    { freqHz: 392, offsetSec: 0.09, durationSec: 0.16, peakGain: 0.07, attackSec: 0.022 },
  ],
  mistake: [
    { freqHz: 329.63, offsetSec: 0, durationSec: 0.09, peakGain: 0.065, attackSec: 0.018 },
    { freqHz: 293.66, offsetSec: 0.075, durationSec: 0.13, peakGain: 0.055, attackSec: 0.02 },
  ],
  corrected: [
    { freqHz: 440, offsetSec: 0, durationSec: 0.08, peakGain: 0.055, attackSec: 0.018 },
    { freqHz: 587.33, offsetSec: 0.07, durationSec: 0.13, peakGain: 0.05, attackSec: 0.02 },
  ],
  hint: [
    { freqHz: 493.88, offsetSec: 0, durationSec: 0.085, peakGain: 0.05, attackSec: 0.016 },
  ],
};

const CUE_COOLDOWN_MS: Record<MemorizationCueKind, number> = {
  start: 0,
  stop: 0,
  mistake: 900,
  corrected: 900,
  hint: 250,
};

let sharedAudioCtx: AudioContext | null = null;
const lastPlayedAtMs: Partial<Record<MemorizationCueKind, number>> = {};

function getAudioContextConstructor():
  | (new () => AudioContext)
  | undefined {
  if (typeof globalThis === "undefined") return undefined;
  const g = globalThis as typeof globalThis & {
    webkitAudioContext?: new () => AudioContext;
  };
  return g.AudioContext ?? g.webkitAudioContext;
}

function getOrCreateAudioContext(): AudioContext | null {
  try {
    if (sharedAudioCtx && sharedAudioCtx.state !== "closed") {
      return sharedAudioCtx;
    }
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return null;
    sharedAudioCtx = new Ctor();
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Warms/resumes Web Audio inside the user tap gesture so later async
 * start/stop transitions play cleanly on iOS Safari and Android WebView.
 */
export function primeMemorizationCueAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // Web Audio must never block memorization playback.
  }
}

function scheduleCueTones(
  ctx: AudioContext,
  tones: readonly ToneStep[],
): void {
  const now = ctx.currentTime;
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startAt = now + tone.offsetSec;
    const attackEnd = startAt + (tone.attackSec ?? 0.018);
    const endAt = startAt + tone.durationSec;

    osc.type = tone.wave ?? "sine";
    osc.frequency.setValueAtTime(tone.freqHz, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(tone.peakGain, attackEnd);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(endAt + 0.01);
  }
}

/**
 * Plays a gentle two-tone synthesized chime when memorization listening
 * starts or stops, avoiding external audio assets and click artifacts.
 */
export function playMemorizationCue(kind: MemorizationCueKind): void {
  const cooldown = CUE_COOLDOWN_MS[kind];
  const nowMs = Date.now();
  const prevMs = lastPlayedAtMs[kind];
  if (cooldown > 0 && prevMs !== undefined && nowMs - prevMs < cooldown) {
    return;
  }

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  lastPlayedAtMs[kind] = nowMs;

  try {
    const tones = CUE_TONES[kind];
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().then(
        () => {
          try {
            if (ctx.state !== "closed") {
              scheduleCueTones(ctx, tones);
            }
          } catch {
            // Ignore audio playback errors.
          }
        },
        () => {},
      );
      return;
    }

    if (ctx.state !== "closed") {
      scheduleCueTones(ctx, tones);
    }
  } catch {
    // Web Audio failures must never disrupt tracker state transitions.
  }
}

/** Resets cached Web Audio context and cooldown timestamps for isolated unit tests. */
export function resetMemorizationCueAudioForTest(): void {
  sharedAudioCtx = null;
  for (const key of Object.keys(lastPlayedAtMs) as MemorizationCueKind[]) {
    delete lastPlayedAtMs[key];
  }
}
