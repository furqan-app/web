import type { PreparedMicrophone } from "@tilawa/core/web";
import { createTrackedError, mapUnknownError } from "@/app/lib/recitation-tracker/tilawa-mappers";

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  },
};

const BATCHED_TAP_WORKLET = `registerProcessor("tilawa-batched-tap", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this._target = Math.max(128, Math.round(sampleRate * 0.04));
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

/**
 * Acquires AudioContext + getUserMedia synchronously inside the caller's tap
 * handler before any `await`, preserving iOS Safari user-gesture activation.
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

  const context = new AudioCtx();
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
  stop: () => Promise<void>;
};

export type StartBatchedMicCaptureOptions = {
  prepared: PreparedMicrophone;
  onLevel?: (db: number) => void;
  onChunk: (samples: Float32Array, sampleRate: number) => void;
};

/**
 * Connects a prepared microphone stream through an AudioWorklet and emits
 * ~40 ms Float32Array PCM batches so Worker postMessage traffic stays light.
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

    source = ctx.createMediaStreamSource(stream);
    tap = new AudioWorkletNode(ctx, "tilawa-batched-tap");
    mute = ctx.createGain();
    mute.gain.value = 0;

    let levelAcc = 0;
    let levelN = 0;

    tap.port.onmessage = (ev: MessageEvent<Float32Array>) => {
      const chunk = ev.data;
      if (!chunk || chunk.length === 0) return;

      if (onLevel) {
        for (let i = 0; i < chunk.length; i++) {
          levelAcc += chunk[i] * chunk[i];
        }
        levelN += chunk.length;
        if (levelN >= ctx.sampleRate / 50) {
          onLevel(10 * Math.log10(levelAcc / levelN + 1e-12));
          levelAcc = 0;
          levelN = 0;
        }
      }

      onChunk(chunk, ctx.sampleRate);
    };

    source.connect(tap);
    tap.connect(mute).connect(ctx.destination);
  } catch (err) {
    prepared.release();
    throw mapUnknownError(err);
  }

  let stopping: Promise<void> | null = null;
  const stop = () => {
    stopping ??= (async () => {
      try {
        tap.port.postMessage("flush");
      } catch {
        // Ignore if port is already closed.
      }
      tap.port.onmessage = null;
      try {
        source.disconnect();
        tap.disconnect();
        mute.disconnect();
      } catch {
        // Ignore disconnect errors if nodes were already torn down.
      }
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
    })();
    return stopping;
  };

  return {
    sampleRate: ctx.sampleRate,
    stop,
  };
}
