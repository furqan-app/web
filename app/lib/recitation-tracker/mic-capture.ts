import type { PreparedMicrophone } from "@tilawa/core/web";
import {
  FastAudioResampler,
  TRACKER_SAMPLE_RATE,
} from "@/app/lib/recitation-tracker/resampler";
import {
  createTrackedError,
  mapUnknownError,
} from "@/app/lib/recitation-tracker/tilawa-mappers";

export { TRACKER_SAMPLE_RATE };

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};

// ~16 ms batch target (256 samples = 2 render quanta at 16 kHz) minimizes capture
// latency while keeping Worker postMessage traffic light (ADR 0080 Addendum 2).
const BATCHED_TAP_WORKLET = `registerProcessor("tilawa-batched-tap", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this._target = Math.max(128, Math.round(sampleRate * 0.016));
    this._buf = new Float32Array(this._target);
    this._offset = 0;
    this.port.onmessage = (ev) => {
      if (ev.data === "flush" && this._offset > 0) {
        const out = this._buf.slice(0, this._offset);
        this._offset = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    };
  }
  process(inputs) {
    const c = inputs[0] && inputs[0][0];
    if (!c || c.length === 0) return true;
    let read = 0;
    while (read < c.length) {
      const space = this._target - this._offset;
      const take = Math.min(space, c.length - read);
      this._buf.set(c.subarray(read, read + take), this._offset);
      this._offset += take;
      read += take;
      if (this._offset >= this._target) {
        const out = this._buf.slice(0);
        this._offset = 0;
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
});`;

function createPreferredAudioContext(
  AudioCtx: typeof AudioContext,
): AudioContext {
  try {
    return new AudioCtx({
      sampleRate: TRACKER_SAMPLE_RATE,
      latencyHint: "interactive",
    });
  } catch {
    try {
      return new AudioCtx({ sampleRate: TRACKER_SAMPLE_RATE });
    } catch {
      return new AudioCtx();
    }
  }
}

/**
 * Acquires AudioContext (preferring native 16 kHz to skip JS resampling) +
 * getUserMedia synchronously inside the caller's tap handler before any `await`,
 * preserving iOS Safari user-gesture activation.
 */
export function acquirePreparedMicrophoneSync(
  prepareFromModule?: () => PreparedMicrophone,
): PreparedMicrophone {
  if (prepareFromModule) {
    return prepareFromModule();
  }

  const nav = globalThis.navigator;
  if (!nav?.mediaDevices?.getUserMedia) {
    if (globalThis.isSecureContext === false) {
      throw createTrackedError(
        "insecure-context",
        "Microphone capture requires a secure context (HTTPS or localhost).",
      );
    }
    throw createTrackedError(
      "mic-unavailable",
      "Microphone capture API is unavailable in this environment.",
    );
  }

  const AudioCtx = globalThis.AudioContext;
  if (!AudioCtx) {
    throw createTrackedError(
      "mic-unavailable",
      "AudioContext is unavailable in this environment.",
    );
  }

  const context = createPreferredAudioContext(AudioCtx);
  void context.resume().catch(() => {});
  const stream = nav.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
  stream.catch(() => {});

  let released = false;
  return {
    context,
    stream,
    release() {
      if (released) return;
      released = true;
      void stream.then(
        (s) => s.getTracks().forEach((t) => t.stop()),
        () => {},
      );
      void context.close().catch(() => {});
    },
  };
}

export type BatchedMicCapture = {
  sampleRate: number;
  setPaused: (paused: boolean) => void;
  /** Disconnects worklet nodes without releasing `MediaStream` / `AudioContext` (for fallback handoff). */
  detach: () => void;
  stop: () => Promise<void>;
};

export type StartBatchedMicCaptureOptions = {
  prepared: PreparedMicrophone;
  startPaused?: boolean;
  onLevel?: (db: number) => void;
  onChunk: (samples: Float32Array, sampleRate: number) => void;
};

/**
 * Connects a prepared microphone stream through an AudioWorklet and emits
 * ~16 ms 16 kHz Float32Array PCM batches (downsampling once via a precomputed
 * FIR/polyphase filter whenever the hardware rate is not 16 kHz) so the Worker
 * bypasses `@tilawa/core`'s double internal windowed-sinc resampler.
 */
export async function startBatchedMicCapture(
  options: StartBatchedMicCaptureOptions,
): Promise<BatchedMicCapture> {
  const { prepared, onLevel, onChunk } = options;
  const ctx = prepared.context;
  let stream: MediaStream;
  let source: MediaStreamAudioSourceNode;
  let tap: AudioWorkletNode;
  let mute: GainNode;
  let paused = options.startPaused === true;
  let connected = false;
  let detached = false;
  let resampler: FastAudioResampler | null = null;

  const ensureConnected = () => {
    if (connected || detached) return;
    source.connect(tap);
    tap.connect(mute).connect(ctx.destination);
    connected = true;
  };

  try {
    stream = await prepared.stream;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    const url = URL.createObjectURL(
      new Blob([BATCHED_TAP_WORKLET], { type: "application/javascript" }),
    );
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }

    const inputRate =
      typeof ctx.sampleRate === "number" && ctx.sampleRate > 0
        ? ctx.sampleRate
        : TRACKER_SAMPLE_RATE;
    resampler =
      inputRate !== TRACKER_SAMPLE_RATE
        ? new FastAudioResampler(inputRate, TRACKER_SAMPLE_RATE)
        : null;

    source = ctx.createMediaStreamSource(stream);
    tap = new AudioWorkletNode(ctx, "tilawa-batched-tap");
    mute = ctx.createGain();
    mute.gain.value = 0;

    let levelAcc = 0;
    let levelN = 0;

    tap.port.onmessage = (ev: MessageEvent<Float32Array>) => {
      if (paused || detached) return;
      const chunk = ev.data;
      if (!chunk || chunk.length === 0) return;

      if (onLevel) {
        for (let i = 0; i < chunk.length; i++) {
          levelAcc += chunk[i] * chunk[i];
        }
        levelN += chunk.length;
        if (levelN >= inputRate / 50) {
          onLevel(10 * Math.log10(levelAcc / levelN + 1e-12));
          levelAcc = 0;
          levelN = 0;
        }
      }

      if (resampler) {
        const pcm16k = resampler.push(chunk);
        if (pcm16k.length > 0) {
          onChunk(pcm16k, TRACKER_SAMPLE_RATE);
        }
        return;
      }

      onChunk(chunk, TRACKER_SAMPLE_RATE);
    };

    // Defer wiring the audio graph when starting paused so the audio render
    // thread does not run process() while the Worker compiles WASM / loads weights.
    if (!paused) {
      ensureConnected();
    }
  } catch (err) {
    prepared.release();
    throw mapUnknownError(err);
  }

  const detach = () => {
    if (detached) return;
    detached = true;
    paused = true;
    tap.port.onmessage = null;
    if (connected) {
      connected = false;
      try {
        source.disconnect();
        tap.disconnect();
        mute.disconnect();
      } catch {
        // Ignore disconnect errors if nodes were already torn down.
      }
    }
  };

  let stopping: Promise<void> | null = null;
  const stop = () => {
    stopping ??= (async () => {
      const wasActive = !paused && !detached;
      try {
        tap.port.postMessage("flush");
      } catch {
        // Ignore if port is already closed.
      }
      if (wasActive && resampler) {
        const tail = resampler.flush();
        if (tail.length > 0) {
          onChunk(tail, TRACKER_SAMPLE_RATE);
        }
      }
      detach();
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
    })();
    return stopping;
  };

  return {
    sampleRate: TRACKER_SAMPLE_RATE,
    setPaused(nextPaused: boolean) {
      if (detached) return;
      paused = nextPaused;
      if (!nextPaused) {
        ensureConnected();
      }
    },
    detach,
    stop,
  };
}
