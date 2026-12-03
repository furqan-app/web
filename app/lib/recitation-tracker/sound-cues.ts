export type MemorizationCueKind = "start" | "stop";

type ToneStep = {
  freqHz: number;
  offsetSec: number;
  durationSec: number;
  peakGain: number;
};

const CUE_TONES: Record<MemorizationCueKind, readonly ToneStep[]> = {
  start: [
    { freqHz: 523.25, offsetSec: 0, durationSec: 0.09, peakGain: 0.14 },
    { freqHz: 659.25, offsetSec: 0.085, durationSec: 0.12, peakGain: 0.14 },
  ],
  stop: [
    { freqHz: 587.33, offsetSec: 0, durationSec: 0.09, peakGain: 0.12 },
    { freqHz: 440, offsetSec: 0.085, durationSec: 0.12, peakGain: 0.12 },
  ],
};

let sharedAudioCtx: AudioContext | null = null;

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
    const attackEnd = startAt + 0.012;
    const endAt = startAt + tone.durationSec;

    osc.type = "sine";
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
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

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

/** Resets cached Web Audio context for isolated unit tests. */
export function resetMemorizationCueAudioForTest(): void {
  sharedAudioCtx = null;
}
