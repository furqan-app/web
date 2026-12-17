"use client";

import { useEffect, useRef, useState } from "react";

interface AudioPipeline {
  context: AudioContext;
  analyser: AnalyserNode;
  bins: Uint8Array;
}

// A single <audio> element can only be bound to one MediaElementAudioSourceNode
// for its lifetime (Web Audio spec throws InvalidStateError on a second call).
// Keeping the pipeline in a WeakMap guarantees idempotency across re-renders
// and route transitions while letting GC reclaim detached elements cleanly.
const audioPipelines = new WeakMap<HTMLAudioElement, AudioPipeline>();

function getAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function attachMediaSource(
  audio: HTMLAudioElement,
  context: AudioContext,
): AudioPipeline | null {
  const existing = audioPipelines.get(audio);
  if (existing) return existing;
  try {
    const source = context.createMediaElementSource(audio);
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    source.connect(analyser);
    analyser.connect(context.destination);
    const bins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    const pipeline: AudioPipeline = { context, analyser, bins };
    audioPipelines.set(audio, pipeline);
    return pipeline;
  } catch {
    return null;
  }
}

function closeContextQuietly(context: AudioContext) {
  try {
    if (typeof context.close === "function") {
      void context.close().catch(() => {});
    }
  } catch {
    // Ignore teardown failures on unsupported/mock contexts.
  }
}

function readOrnamentColor(): string {
  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return "#5ac09f";
  }
  const raw = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue("--mushaf-ornament")
    .trim();
  return raw || "#5ac09f";
}

function syncCanvasSize(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
): number {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssH = canvas.clientHeight || window.innerHeight || 600;
  const targetW = Math.round(WAVE_CANVAS_WIDTH * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return cssH;
}

function buildWavePoints(
  height: number,
  baselineX: number,
  maxExcursion: number,
  bands: readonly number[],
  phase: number,
  envelopePower: number,
  sampleCount: number,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const y = t * height;
    // Raised-cosine envelope tapers the wave cleanly to 0 at top and bottom of
    // the rail so it rises organically around the centered controls.
    const env = Math.pow(Math.sin(Math.PI * t), envelopePower);
    // Combine 5 vocal harmonics weighted by live voice-band energy so real
    // crests and troughs undulate visibly along the rail edge.
    const h1 = Math.sin(t * Math.PI * 6 + phase * 1.15) * (0.4 + 0.6 * bands[0]);
    const h2 = Math.sin(t * Math.PI * 10 - phase * 1.65) * (0.35 + 0.65 * bands[1]);
    const h3 = Math.sin(t * Math.PI * 14 + phase * 2.1) * (0.3 + 0.7 * bands[2]);
    const h4 = Math.sin(t * Math.PI * 19 - phase * 2.55) * (0.25 + 0.75 * bands[3]);
    const h5 = Math.sin(t * Math.PI * 24 + phase * 3.0) * (0.2 + 0.8 * bands[4]);
    const waveShape =
      0.5 + 0.5 * (h1 * 0.36 + h2 * 0.27 + h3 * 0.18 + h4 * 0.12 + h5 * 0.07);
    // Overall voice energy drives how far the wave breathes away from the hairline.
    const energy =
      bands[0] * 0.32 +
      bands[1] * 0.28 +
      bands[2] * 0.19 +
      bands[3] * 0.13 +
      bands[4] * 0.08;
    const displacement = env * energy * (0.14 + 0.86 * waveShape) * maxExcursion;
    pts.push({ x: baselineX - displacement, y });
  }
  return pts;
}

function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<{ x: number; y: number }>,
) {
  if (pts.length < 2) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) * 0.5;
    const midY = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

export interface RailAudioWaveProps {
  /** True while recitation audio is actively playing. */
  isPlaying: boolean;
  /** True whenever a recitation session is active (playing, paused, or loading). */
  isActive: boolean;
  /** Read-only ref to the shared <audio> element from RecitationContext. */
  audioElementRef?: React.RefObject<HTMLAudioElement | null>;
}

const DESKTOP_RAIL_QUERY = "(min-width: 1367px)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const WAVE_CANVAS_WIDTH = 48;
const WAVE_MAX_EXCURSION = 38;
const SAMPLE_COUNT = 52;

/**
 * Calm vertical audio wave mounted along the inner left edge of the desktop
 * recitation rail (>=1367px). Reacts to live reciter voice frequencies via
 * Web Audio AnalyserNode (only binding a running AudioContext so playback can
 * never be muted by a suspended context), decays smoothly to a flat hairline
 * when paused (stopping rAF completely), and degrades to a static accent edge
 * under prefers-reduced-motion. Hidden below 1367px via CSS (.fq-rail-audio-wave).
 */
export const RailAudioWave = ({
  isPlaying,
  isActive,
  audioElementRef,
}: RailAudioWaveProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const smoothedBandsRef = useRef<number[]>([0, 0, 0, 0, 0]);
  const phaseRef = useRef(0);
  const colorRef = useRef("#5ac09f");

  const [isDesktop, setIsDesktop] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [ornamentColor, setOrnamentColor] = useState("#5ac09f");

  // Subscribe to desktop breakpoint and reduced-motion queries so viewport
  // resizes or accessibility preference changes mid-playback start/stop cleanly.
  useEffect(() => {
    if (!isActive || typeof window === "undefined" || typeof window.matchMedia !== "function") {
      setIsDesktop(false);
      setReducedMotion(false);
      return;
    }

    const desktopMql = window.matchMedia(DESKTOP_RAIL_QUERY);
    const motionMql = window.matchMedia(REDUCED_MOTION_QUERY);

    const syncQueries = () => {
      setIsDesktop(Boolean(desktopMql?.matches));
      setReducedMotion(Boolean(motionMql?.matches));
    };

    syncQueries();
    desktopMql?.addEventListener?.("change", syncQueries);
    motionMql?.addEventListener?.("change", syncQueries);
    return () => {
      desktopMql?.removeEventListener?.("change", syncQueries);
      motionMql?.removeEventListener?.("change", syncQueries);
    };
  }, [isActive]);

  // Keep stroke color synchronized with theme switches (.theme-light/gold/dark).
  useEffect(() => {
    if (!isActive || typeof window === "undefined") return;
    const syncColor = () => {
      const next = readOrnamentColor();
      colorRef.current = next;
      setOrnamentColor(next);
    };
    syncColor();
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(syncColor);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, [isActive]);

  // Static accent hairline under prefers-reduced-motion; repaints on theme or play changes.
  useEffect(() => {
    if (!isActive || !isDesktop || !reducedMotion || typeof window === "undefined") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const h = syncCanvasSize(canvas, ctx);
    ctx.clearRect(0, 0, WAVE_CANVAS_WIDTH, h);
    if (!isPlaying) return;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "transparent");
    grad.addColorStop(0.22, ornamentColor);
    grad.addColorStop(0.78, ornamentColor);
    grad.addColorStop(1, "transparent");
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(WAVE_CANVAS_WIDTH - 1.5, h * 0.14);
    ctx.lineTo(WAVE_CANVAS_WIDTH - 1.5, h * 0.86);
    ctx.stroke();
    ctx.restore();
  }, [isActive, isDesktop, reducedMotion, isPlaying, ornamentColor]);

  // Animated silk wave on desktop when motion is allowed.
  useEffect(() => {
    if (!isActive || !isDesktop || reducedMotion || typeof window === "undefined") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    let cancelled = false;
    let pipeline: AudioPipeline | null = null;
    let resumeCleanup: (() => void) | null = null;

    const registerResumeGuards = (
      audio: HTMLAudioElement,
      bound: AudioPipeline,
    ) => {
      if (resumeCleanup) return;
      const resumeIfSuspended = () => {
        if (!cancelled && bound.context.state === "suspended") {
          void bound.context.resume().catch(() => {});
        }
      };
      resumeIfSuspended();
      audio.addEventListener?.("play", resumeIfSuspended);
      audio.addEventListener?.("playing", resumeIfSuspended);
      bound.context.addEventListener?.("statechange", resumeIfSuspended);
      window.addEventListener?.("pointerdown", resumeIfSuspended, { passive: true });
      window.addEventListener?.("keydown", resumeIfSuspended, { passive: true });
      resumeCleanup = () => {
        audio.removeEventListener?.("play", resumeIfSuspended);
        audio.removeEventListener?.("playing", resumeIfSuspended);
        bound.context.removeEventListener?.("statechange", resumeIfSuspended);
        window.removeEventListener?.("pointerdown", resumeIfSuspended);
        window.removeEventListener?.("keydown", resumeIfSuspended);
      };
    };

    // Only bind MediaElementAudioSourceNode once the AudioContext is actually
    // running. If the browser keeps a fresh context suspended (autoplay policy
    // or interrupted audio session), we close it and fall back to the synthetic
    // wave rather than rerouting <audio> through a silent suspended graph.
    const audio = audioElementRef?.current ?? null;
    if (isPlaying && audio) {
      const existing = audioPipelines.get(audio);
      if (existing) {
        pipeline = existing;
        registerResumeGuards(audio, existing);
      } else {
        const Ctor = getAudioContextCtor();
        if (Ctor) {
          try {
            const context = new Ctor();
            if (context.state === "running") {
              pipeline = attachMediaSource(audio, context);
              if (pipeline) {
                registerResumeGuards(audio, pipeline);
              } else {
                closeContextQuietly(context);
              }
            } else if (typeof context.resume === "function") {
              void context
                .resume()
                .then(() => {
                  if (cancelled || context.state !== "running") {
                    closeContextQuietly(context);
                    return;
                  }
                  const bound = attachMediaSource(audio, context);
                  if (bound) {
                    pipeline = bound;
                    registerResumeGuards(audio, bound);
                  } else {
                    closeContextQuietly(context);
                  }
                })
                .catch(() => {
                  closeContextQuietly(context);
                });
            } else {
              closeContextQuietly(context);
            }
          } catch {
            // Fall back to organic synthetic wave below.
          }
        }
      }
    }

    let rafId: number | null = null;
    let silentFrames = 0;

    const renderFrame = () => {
      if (cancelled) return;
      const h = syncCanvasSize(canvas, ctx!);
      const baselineX = WAVE_CANVAS_WIDTH - 1.25;
      const targetBands = [0, 0, 0, 0, 0];

      if (isPlaying) {
        let gotLiveEnergy = false;
        if (pipeline && pipeline.context.state === "running") {
          pipeline.analyser.getByteFrequencyData(pipeline.bins);
          // Focus on human recitation voice bands (~150Hz–3500Hz across 5 slices).
          const slices: ReadonlyArray<[number, number]> = [
            [2, 6],
            [6, 12],
            [12, 20],
            [20, 32],
            [32, 46],
          ];
          let sumAll = 0;
          for (let b = 0; b < 5; b++) {
            const [start, end] = slices[b];
            let acc = 0;
            const len = Math.max(1, end - start);
            for (let k = start; k < end && k < pipeline.bins.length; k++) {
              acc += pipeline.bins[k];
            }
            const rawNorm = Math.min(1, acc / (len * 145));
            // Gentle power-law lift so natural speech spreads visibly without harsh spikes.
            const normalized = rawNorm > 0 ? Math.pow(rawNorm, 0.72) : 0;
            targetBands[b] = normalized;
            sumAll += normalized;
          }
          if (sumAll > 0.02) {
            gotLiveEnergy = true;
            silentFrames = 0;
          } else {
            silentFrames += 1;
          }
        } else {
          silentFrames += 1;
        }

        // Graceful fallback when Web Audio is unavailable, suspended before
        // binding, or returns silence: synthesize a calm, voice-like cadence.
        if (!gotLiveEnergy && (!pipeline || silentFrames > 35)) {
          const p = phaseRef.current;
          const breath = 0.52 + 0.36 * Math.sin(p * 0.42) * Math.cos(p * 0.19);
          targetBands[0] = Math.max(0.12, breath * (0.65 + 0.25 * Math.sin(p * 0.9)));
          targetBands[1] = Math.max(0.1, breath * (0.58 + 0.28 * Math.cos(p * 1.15)));
          targetBands[2] = Math.max(0.08, breath * (0.5 + 0.24 * Math.sin(p * 1.4 + 1.1)));
          targetBands[3] = Math.max(0.06, breath * (0.4 + 0.22 * Math.cos(p * 1.75 + 2.0)));
          targetBands[4] = Math.max(0.05, breath * (0.32 + 0.18 * Math.sin(p * 2.1 + 0.6)));
        }
      }

      const smoothed = smoothedBandsRef.current;
      let peakEnergy = 0;
      for (let b = 0; b < 5; b++) {
        const rate = targetBands[b] > smoothed[b] ? 0.26 : 0.09;
        smoothed[b] += (targetBands[b] - smoothed[b]) * rate;
        if (smoothed[b] > peakEnergy) peakEnergy = smoothed[b];
      }

      phaseRef.current += isPlaying ? 0.048 : 0.02;

      ctx!.clearRect(0, 0, WAVE_CANVAS_WIDTH, h);

      if (peakEnergy > 0.012) {
        const strokeColor = colorRef.current;
        const grad = ctx!.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, "transparent");
        grad.addColorStop(0.14, strokeColor);
        grad.addColorStop(0.5, strokeColor);
        grad.addColorStop(0.86, strokeColor);
        grad.addColorStop(1, "transparent");

        const primaryPts = buildWavePoints(
          h,
          baselineX,
          WAVE_MAX_EXCURSION,
          smoothed,
          phaseRef.current,
          1.05,
          SAMPLE_COUNT,
        );
        const echoPts = buildWavePoints(
          h,
          baselineX,
          WAVE_MAX_EXCURSION * 0.68,
          smoothed,
          phaseRef.current * 0.78 + 1.6,
          1.25,
          SAMPLE_COUNT,
        );

        // 1. Subtle liquid-silk fill between the primary wave and the rail edge.
        ctx!.save();
        ctx!.globalAlpha = 0.13;
        ctx!.fillStyle = grad;
        ctx!.beginPath();
        traceSmoothCurve(ctx!, primaryPts);
        ctx!.lineTo(baselineX, h);
        ctx!.lineTo(baselineX, 0);
        ctx!.closePath();
        ctx!.fill();
        ctx!.restore();

        // 2. Secondary whisper echo line for gentle acoustic depth.
        ctx!.save();
        ctx!.globalAlpha = 0.34;
        ctx!.strokeStyle = grad;
        ctx!.lineWidth = 1.1;
        ctx!.lineCap = "round";
        ctx!.beginPath();
        traceSmoothCurve(ctx!, echoPts);
        ctx!.stroke();
        ctx!.restore();

        // 3. Primary crisp voice curve.
        ctx!.save();
        ctx!.globalAlpha = 0.85;
        ctx!.strokeStyle = grad;
        ctx!.lineWidth = 1.9;
        ctx!.lineCap = "round";
        ctx!.beginPath();
        traceSmoothCurve(ctx!, primaryPts);
        ctx!.stroke();
        ctx!.restore();
      }

      // Stop animation loop completely once paused and decayed to zero.
      if (isPlaying || peakEnergy > 0.012) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        rafId = null;
      }
    };

    const hasResidualEnergy = smoothedBandsRef.current.some((v) => v > 0.012);
    if (isPlaying || hasResidualEnergy) {
      rafId = window.requestAnimationFrame(renderFrame);
    } else {
      const h = syncCanvasSize(canvas, ctx);
      ctx.clearRect(0, 0, WAVE_CANVAS_WIDTH, h);
    }

    return () => {
      cancelled = true;
      resumeCleanup?.();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [isActive, isDesktop, reducedMotion, isPlaying, audioElementRef]);

  if (!isActive) return null;

  return (
    <span
      className="fq-rail-audio-wave"
      aria-hidden="true"
      data-testid="rail-audio-wave"
      data-playing={isPlaying ? "true" : "false"}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </span>
  );
};
