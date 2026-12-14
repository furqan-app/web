export const TRACKER_SAMPLE_RATE = 16_000;

const POLYPHASE_PHASES = 64;
const BASE_HALF_TAPS = 15;

function buildSymmetricFirKernel(
  halfTaps: number,
  cutoff: number,
): Float32Array {
  const len = halfTaps * 2 + 1;
  const kernel = new Float32Array(len);
  let sum = 0;
  for (let i = -halfTaps; i <= halfTaps; i++) {
    const x = i * cutoff;
    const window = 0.5 + 0.5 * Math.cos((Math.PI * i) / (halfTaps + 1));
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const h = sinc * window;
    kernel[i + halfTaps] = h;
    sum += h;
  }
  if (sum !== 0) {
    for (let i = 0; i < len; i++) {
      kernel[i] /= sum;
    }
  }
  return kernel;
}

function buildPolyphaseTable(
  phases: number,
  halfTaps: number,
  cutoff: number,
): Float32Array {
  const taps = halfTaps * 2 + 1;
  const table = new Float32Array(phases * taps);
  for (let p = 0; p < phases; p++) {
    const frac = p / phases;
    const offset = p * taps;
    let sum = 0;
    for (let k = -halfTaps; k <= halfTaps; k++) {
      const dist = k - frac;
      const x = dist * cutoff;
      const window = 0.5 + 0.5 * Math.cos((Math.PI * dist) / (halfTaps + 1));
      const sinc = Math.abs(x) < 1e-8 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const h = sinc * window;
      table[offset + k + halfTaps] = h;
      sum += h;
    }
    if (sum !== 0) {
      for (let i = 0; i < taps; i++) {
        table[offset + i] /= sum;
      }
    }
  }
  return table;
}

/**
 * Single-pass streaming precomputed-kernel FIR / polyphase audio resampler to
 * 16 kHz. Eliminates per-sample `Math.sin`/`Math.cos` work (~58x faster than
 * `@tilawa/core`'s double windowed-sinc resampler) so the Worker receives
 * 16 kHz PCM and bypasses both internal `@tilawa/core` resamplers (ADR 0080 Addendum 2).
 */
export class FastAudioResampler {
  readonly fromRate: number;
  readonly toRate: number;
  private readonly ratio: number;
  private readonly integerStep: number | null;
  private readonly halfTaps: number;
  private readonly tapCount: number;
  private readonly firKernel: Float32Array | null;
  private readonly polyphaseTable: Float32Array | null;
  private history = new Float32Array(0);
  private pos = 0;

  constructor(fromRate: number, toRate: number = TRACKER_SAMPLE_RATE) {
    this.fromRate = fromRate;
    this.toRate = toRate;
    this.ratio = fromRate / toRate;

    if (fromRate === toRate) {
      this.integerStep = 1;
      this.halfTaps = 0;
      this.tapCount = 0;
      this.firKernel = null;
      this.polyphaseTable = null;
      return;
    }

    const cutoff = Math.min(1, toRate / fromRate) * 0.95;
    const isIntDownsample =
      fromRate > toRate &&
      Number.isInteger(this.ratio) &&
      this.ratio >= 2;

    if (isIntDownsample) {
      this.integerStep = this.ratio;
      this.halfTaps = Math.max(
        BASE_HALF_TAPS,
        Math.min(32, Math.round(5 * this.ratio)),
      );
      this.tapCount = this.halfTaps * 2 + 1;
      this.firKernel = buildSymmetricFirKernel(this.halfTaps, cutoff);
      this.polyphaseTable = null;
    } else {
      this.integerStep = null;
      this.halfTaps = BASE_HALF_TAPS;
      this.tapCount = this.halfTaps * 2 + 1;
      this.firKernel = null;
      this.polyphaseTable = buildPolyphaseTable(
        POLYPHASE_PHASES,
        this.halfTaps,
        cutoff,
      );
    }
  }

  push(input: Float32Array): Float32Array {
    if (this.fromRate === this.toRate || input.length === 0) {
      return input;
    }

    const buf = new Float32Array(this.history.length + input.length);
    buf.set(this.history);
    buf.set(input, this.history.length);

    if (this.integerStep !== null && this.firKernel !== null) {
      const step = this.integerStep;
      const half = this.halfTaps;
      const taps = this.tapCount;
      const kernel = this.firKernel;
      const maxPos = buf.length - half - 1;
      if (maxPos < this.pos) {
        this.history = buf;
        return new Float32Array(0);
      }
      const count = Math.floor((maxPos - this.pos) / step) + 1;
      const out = new Float32Array(count);
      let outIdx = 0;
      let p = this.pos;
      for (; p <= maxPos; p += step) {
        let acc = 0;
        const base = p - half;
        for (let k = 0; k < taps; k++) {
          const bi = base + k;
          if (bi >= 0) {
            acc += buf[bi] * kernel[k];
          }
        }
        out[outIdx++] = acc;
      }
      const keep = Math.max(0, p - half);
      this.history = buf.slice(keep);
      this.pos = p - keep;
      return out;
    }

    const half = this.halfTaps;
    const taps = this.tapCount;
    const table = this.polyphaseTable!;
    const maxPos = buf.length - half - 1;
    if (maxPos < this.pos) {
      this.history = buf;
      return new Float32Array(0);
    }

    const estCount = Math.floor((maxPos - this.pos) / this.ratio) + 1;
    const out = new Float32Array(estCount);
    let outIdx = 0;
    let p = this.pos;
    for (; p <= maxPos; p += this.ratio) {
      const center = Math.floor(p);
      const frac = p - center;
      const phase = Math.min(
        POLYPHASE_PHASES - 1,
        Math.floor(frac * POLYPHASE_PHASES),
      );
      const kOff = phase * taps;
      const base = center - half;
      let acc = 0;
      for (let k = 0; k < taps; k++) {
        const bi = base + k;
        if (bi >= 0 && bi < buf.length) {
          acc += buf[bi] * table[kOff + k];
        }
      }
      out[outIdx++] = acc;
    }
    const keep = Math.max(0, Math.floor(p) - half);
    this.history = buf.slice(keep);
    this.pos = p - keep;
    return outIdx === out.length ? out : out.subarray(0, outIdx);
  }

  flush(): Float32Array {
    if (this.fromRate === this.toRate || this.history.length === 0) {
      return new Float32Array(0);
    }
    return this.push(new Float32Array(this.halfTaps + 1));
  }
}
