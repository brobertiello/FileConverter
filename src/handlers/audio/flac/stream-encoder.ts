/**
 * A small FLAC encoder in TypeScript: 16-bit input, fixed predictors (orders 0–4), Rice-coded
 * residuals with partition search, and left/side, right/side, mid/side stereo decorrelation.
 * No LPC, so files come out a few percent larger than libFLAC's, but the output is standard,
 * lossless, and decodes everywhere. Pure code: no DOM, no WASM, testable in Node.
 *
 * Bitstream reference: https://xiph.org/flac/format.html
 */

export const FLAC_BLOCK_SIZE = 4096;
export const FLAC_BITS_PER_SAMPLE = 16;
const MAX_RICE_PARAMETER = 14; // 4-bit parameters; 15 is the escape code
const MAX_PARTITION_ORDER = 8;

export interface FlacFrame {
  data: Uint8Array;
  /** Samples per channel in this frame. */
  samples: number;
}

/* ---------- bit writer ---------- */

class BitWriter {
  private bytes: Uint8Array;
  private length = 0;
  private acc = 0;
  private nbits = 0;

  constructor(capacity: number) {
    this.bytes = new Uint8Array(capacity);
  }

  private push(byte: number): void {
    if (this.length === this.bytes.length) {
      const grown = new Uint8Array(this.bytes.length * 2);
      grown.set(this.bytes);
      this.bytes = grown;
    }
    this.bytes[this.length++] = byte;
  }

  /** Writes the low `n` bits of `value` (0 ≤ n ≤ 32), most significant first. */
  writeBits(n: number, value: number): void {
    while (n > 0) {
      const take = Math.min(8 - this.nbits, n);
      const shift = n - take;
      const chunk = shift >= 32 ? 0 : (value >>> shift) & ((1 << take) - 1);
      this.acc = (this.acc << take) | chunk;
      this.nbits += take;
      n -= take;
      if (this.nbits === 8) {
        this.push(this.acc & 0xff);
        this.acc = 0;
        this.nbits = 0;
      }
    }
  }

  writeSigned(n: number, value: number): void {
    this.writeBits(n, n === 32 ? value >>> 0 : value & ((1 << n) - 1));
  }

  /** `q` zero bits followed by a one bit. */
  writeUnary(q: number): void {
    while (q > 0) {
      const take = Math.min(q, 32);
      this.writeBits(take, 0);
      q -= take;
    }
    this.writeBits(1, 1);
  }

  alignToByte(): void {
    if (this.nbits > 0) this.writeBits(8 - this.nbits, 0);
  }

  get byteLength(): number {
    return this.length;
  }

  view(): Uint8Array {
    return this.bytes.subarray(0, this.length);
  }
}

/* ---------- CRCs ---------- */

const CRC8_TABLE = (() => {
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
    table[i] = c;
  }
  return table;
})();

const CRC16_TABLE = (() => {
  const table = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 8;
    for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff;
    table[i] = c;
  }
  return table;
})();

export function crc8(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0;
  for (let i = start; i < end; i++) c = CRC8_TABLE[c ^ bytes[i]!]!;
  return c;
}

export function crc16(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0;
  for (let i = start; i < end; i++)
    c = (CRC16_TABLE[((c >> 8) ^ bytes[i]!) & 0xff]! ^ (c << 8)) & 0xffff;
  return c;
}

/* ---------- helpers ---------- */

/** FLAC's extended UTF-8 coding for frame numbers (values below 2^31). */
function writeUtf8Number(w: BitWriter, value: number): void {
  if (value < 0x80) {
    w.writeBits(8, value);
    return;
  }
  const continuationBytes =
    value < 0x800 ? 1 : value < 0x10000 ? 2 : value < 0x200000 ? 3 : value < 0x4000000 ? 4 : 5;
  const leadMask = [0, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc][continuationBytes]!;
  w.writeBits(8, leadMask | (value >>> (6 * continuationBytes)));
  for (let i = continuationBytes - 1; i >= 0; i--)
    w.writeBits(8, 0x80 | ((value >>> (6 * i)) & 0x3f));
}

const BLOCK_SIZE_CODES: Readonly<Record<number, number>> = {
  192: 1,
  576: 2,
  1152: 3,
  2304: 4,
  4608: 5,
  256: 8,
  512: 9,
  1024: 10,
  2048: 11,
  4096: 12,
  8192: 13,
  16384: 14,
  32768: 15,
};

/** Residual of the fixed predictor of `order` over `x`, written into `out` (length n - order). */
function fixedResidual(x: Int32Array, order: number, out: Int32Array): number {
  const n = x.length;
  let sum = 0;
  switch (order) {
    case 0:
      for (let i = 0; i < n; i++) {
        const e = x[i]!;
        out[i] = e;
        sum += e < 0 ? -e : e;
      }
      break;
    case 1:
      for (let i = 1; i < n; i++) {
        const e = x[i]! - x[i - 1]!;
        out[i - 1] = e;
        sum += e < 0 ? -e : e;
      }
      break;
    case 2:
      for (let i = 2; i < n; i++) {
        const e = x[i]! - 2 * x[i - 1]! + x[i - 2]!;
        out[i - 2] = e;
        sum += e < 0 ? -e : e;
      }
      break;
    case 3:
      for (let i = 3; i < n; i++) {
        const e = x[i]! - 3 * x[i - 1]! + 3 * x[i - 2]! - x[i - 3]!;
        out[i - 3] = e;
        sum += e < 0 ? -e : e;
      }
      break;
    default:
      for (let i = 4; i < n; i++) {
        const e = x[i]! - 4 * x[i - 1]! + 6 * x[i - 2]! - 4 * x[i - 3]! + x[i - 4]!;
        out[i - 4] = e;
        sum += e < 0 ? -e : e;
      }
  }
  return sum;
}

/** Best Rice parameter for one partition and the bits it would cost. */
function bestRiceParameter(
  residual: Int32Array,
  start: number,
  end: number
): { k: number; bits: number } {
  const count = end - start;
  if (count === 0) return { k: 0, bits: 0 };
  let sum = 0;
  for (let i = start; i < end; i++) {
    const r = residual[i]!;
    sum += r < 0 ? -2 * r - 1 : 2 * r;
  }
  const mean = sum / count;
  const guess = mean < 1 ? 0 : Math.min(MAX_RICE_PARAMETER, Math.floor(Math.log2(mean)));
  let best = { k: guess, bits: Number.POSITIVE_INFINITY };
  for (let k = Math.max(0, guess - 1); k <= Math.min(MAX_RICE_PARAMETER, guess + 1); k++) {
    let bits = count * (k + 1);
    for (let i = start; i < end; i++) {
      const r = residual[i]!;
      const u = r < 0 ? -2 * r - 1 : 2 * r;
      bits += u >>> k;
    }
    if (bits < best.bits) best = { k, bits };
  }
  return best;
}

interface ResidualPlan {
  order: number;
  parameters: number[];
  bits: number;
}

function planResidual(
  residual: Int32Array,
  blockSize: number,
  predictorOrder: number
): ResidualPlan {
  let best: ResidualPlan | null = null;
  for (let order = 0; order <= MAX_PARTITION_ORDER; order++) {
    const partitions = 1 << order;
    if (blockSize % partitions !== 0) break;
    const perPartition = blockSize >> order;
    if (perPartition <= predictorOrder) break;
    const parameters: number[] = [];
    let bits = 4 * partitions;
    for (let p = 0; p < partitions; p++) {
      const start = p === 0 ? 0 : p * perPartition - predictorOrder;
      const end = (p + 1) * perPartition - predictorOrder;
      const choice = bestRiceParameter(residual, start, end);
      parameters.push(choice.k);
      bits += choice.bits;
    }
    if (!best || bits < best.bits) best = { order, parameters, bits };
  }
  return best ?? { order: 0, parameters: [0], bits: Number.POSITIVE_INFINITY };
}

function writeResidual(
  w: BitWriter,
  residual: Int32Array,
  blockSize: number,
  predictorOrder: number,
  plan: ResidualPlan
): void {
  w.writeBits(2, 0); // Rice coding with 4-bit parameters
  w.writeBits(4, plan.order);
  const partitions = 1 << plan.order;
  const perPartition = blockSize >> plan.order;
  for (let p = 0; p < partitions; p++) {
    const k = plan.parameters[p]!;
    w.writeBits(4, k);
    const start = p === 0 ? 0 : p * perPartition - predictorOrder;
    const end = (p + 1) * perPartition - predictorOrder;
    const mask = (1 << k) - 1;
    for (let i = start; i < end; i++) {
      const r = residual[i]!;
      const u = r < 0 ? -2 * r - 1 : 2 * r;
      w.writeUnary(u >>> k);
      if (k > 0) w.writeBits(k, u & mask);
    }
  }
}

/* ---------- subframes ---------- */

interface SubframeChoice {
  kind: 'constant' | 'verbatim' | 'fixed';
  order: number;
  residual: Int32Array | null;
  plan: ResidualPlan | null;
  bits: number;
}

function chooseSubframe(x: Int32Array, bps: number, scratch: Int32Array[]): SubframeChoice {
  const n = x.length;
  let constant = true;
  for (let i = 1; i < n; i++) {
    if (x[i] !== x[0]) {
      constant = false;
      break;
    }
  }
  if (constant) return { kind: 'constant', order: 0, residual: null, plan: null, bits: 8 + bps };

  let best: SubframeChoice = {
    kind: 'verbatim',
    order: 0,
    residual: null,
    plan: null,
    bits: 8 + n * bps,
  };
  const maxOrder = Math.min(4, n - 1);
  let bestOrder = 0;
  let bestSum = Number.POSITIVE_INFINITY;
  for (let order = 0; order <= maxOrder; order++) {
    const sum = fixedResidual(x, order, scratch[order]!);
    if (sum < bestSum) {
      bestSum = sum;
      bestOrder = order;
    }
  }
  const residual = scratch[bestOrder]!.subarray(0, n - bestOrder);
  const plan = planResidual(residual, n, bestOrder);
  const bits = 8 + bestOrder * bps + 6 + plan.bits;
  if (bits < best.bits) best = { kind: 'fixed', order: bestOrder, residual, plan, bits };
  return best;
}

function writeSubframe(w: BitWriter, x: Int32Array, bps: number, choice: SubframeChoice): void {
  w.writeBits(1, 0);
  if (choice.kind === 'constant') {
    w.writeBits(6, 0);
    w.writeBits(1, 0);
    w.writeSigned(bps, x[0]!);
    return;
  }
  if (choice.kind === 'verbatim') {
    w.writeBits(6, 1);
    w.writeBits(1, 0);
    for (let i = 0; i < x.length; i++) w.writeSigned(bps, x[i]!);
    return;
  }
  w.writeBits(6, 0b001000 | choice.order);
  w.writeBits(1, 0);
  for (let i = 0; i < choice.order; i++) w.writeSigned(bps, x[i]!);
  writeResidual(w, choice.residual!, x.length, choice.order, choice.plan!);
}

/* ---------- the encoder ---------- */

export class FlacStreamEncoder {
  private readonly pending: Int16Array;
  private filled = 0;
  private frameNumber = 0;
  private readonly channelBuffers: Int32Array[];
  private readonly midBuffer: Int32Array;
  private readonly sideBuffer: Int32Array;
  private readonly scratch: Int32Array[];

  constructor(
    readonly sampleRate: number,
    readonly channels: number,
    readonly blockSize = FLAC_BLOCK_SIZE
  ) {
    if (channels < 1 || channels > 8) throw new Error('FLAC supports 1 to 8 channels');
    if (sampleRate < 1 || sampleRate >= 1 << 20) throw new Error('Unsupported sample rate');
    this.pending = new Int16Array(blockSize * channels * 2);
    this.channelBuffers = Array.from({ length: channels }, () => new Int32Array(blockSize));
    this.midBuffer = new Int32Array(blockSize);
    this.sideBuffer = new Int32Array(blockSize);
    this.scratch = Array.from({ length: 5 }, () => new Int32Array(blockSize));
  }

  /** The 42-byte WebCodecs description: `fLaC`, block header, STREAMINFO with unknown totals. */
  description(): Uint8Array {
    const w = new BitWriter(42);
    w.writeBits(8, 0x66);
    w.writeBits(8, 0x4c);
    w.writeBits(8, 0x61);
    w.writeBits(8, 0x43);
    w.writeBits(8, 0x80); // last metadata block, type STREAMINFO
    w.writeBits(24, 34);
    w.writeBits(16, this.blockSize);
    w.writeBits(16, this.blockSize);
    w.writeBits(24, 0);
    w.writeBits(24, 0);
    w.writeBits(20, this.sampleRate);
    w.writeBits(3, this.channels - 1);
    w.writeBits(5, FLAC_BITS_PER_SAMPLE - 1);
    w.writeBits(4, 0); // total samples (36 bits): unknown
    w.writeBits(32, 0);
    for (let i = 0; i < 16; i++) w.writeBits(8, 0); // MD5 unset
    return w.view().slice();
  }

  /** Feeds interleaved 16-bit samples; returns the frames completed by this call. */
  push(samples: Int16Array): FlacFrame[] {
    const frames: FlacFrame[] = [];
    let offset = 0;
    while (offset < samples.length) {
      const space = this.pending.length - this.filled;
      const take = Math.min(space, samples.length - offset);
      this.pending.set(samples.subarray(offset, offset + take), this.filled);
      this.filled += take;
      offset += take;
      while (this.filled >= this.blockSize * this.channels) {
        frames.push(this.encodeBlock(this.blockSize));
      }
    }
    return frames;
  }

  /** Encodes whatever is left (a final short block), if anything. */
  flush(): FlacFrame[] {
    const remaining = Math.floor(this.filled / this.channels);
    if (remaining === 0) {
      this.filled = 0;
      return [];
    }
    return [this.encodeBlock(remaining)];
  }

  private encodeBlock(n: number): FlacFrame {
    const { channels } = this;
    for (let c = 0; c < channels; c++) {
      const buf = this.channelBuffers[c]!;
      for (let i = 0; i < n; i++) buf[i] = this.pending[i * channels + c]!;
    }
    const consumed = n * channels;
    this.pending.copyWithin(0, consumed, this.filled);
    this.filled -= consumed;

    const w = new BitWriter(Math.max(64, n * channels * 2 + 64));
    const views = this.channelBuffers.map((b) => b.subarray(0, n));
    const scratch = this.scratch;

    // Pick the channel assignment for stereo by estimated residual cost.
    let assignment = channels - 1;
    let toWrite: Array<{ data: Int32Array; bps: number; choice: SubframeChoice }>;
    if (channels === 2) {
      const [left, right] = views as [Int32Array, Int32Array];
      const mid = this.midBuffer.subarray(0, n);
      const side = this.sideBuffer.subarray(0, n);
      for (let i = 0; i < n; i++) {
        mid[i] = (left[i]! + right[i]!) >> 1;
        side[i] = left[i]! - right[i]!;
      }
      const l = chooseSubframe(left, 16, scratch);
      const lRes = l.residual?.slice() ?? null;
      const r = chooseSubframe(right, 16, scratch);
      const rRes = r.residual?.slice() ?? null;
      const m = chooseSubframe(mid, 16, scratch);
      const mRes = m.residual?.slice() ?? null;
      const s = chooseSubframe(side, 17, scratch);
      const sRes = s.residual?.slice() ?? null;
      const withResidual = (c: SubframeChoice, res: Int32Array | null): SubframeChoice => ({
        ...c,
        residual: res,
      });
      const candidates: Array<
        [number, Array<{ data: Int32Array; bps: number; choice: SubframeChoice }>, number]
      > = [
        [
          1,
          [
            { data: left, bps: 16, choice: withResidual(l, lRes) },
            { data: right, bps: 16, choice: withResidual(r, rRes) },
          ],
          l.bits + r.bits,
        ],
        [
          8,
          [
            { data: left, bps: 16, choice: withResidual(l, lRes) },
            { data: side, bps: 17, choice: withResidual(s, sRes) },
          ],
          l.bits + s.bits,
        ],
        [
          9,
          [
            { data: side, bps: 17, choice: withResidual(s, sRes) },
            { data: right, bps: 16, choice: withResidual(r, rRes) },
          ],
          s.bits + r.bits,
        ],
        [
          10,
          [
            { data: mid, bps: 16, choice: withResidual(m, mRes) },
            { data: side, bps: 17, choice: withResidual(s, sRes) },
          ],
          m.bits + s.bits,
        ],
      ];
      let best = candidates[0]!;
      for (const candidate of candidates) if (candidate[2] < best[2]) best = candidate;
      assignment = best[0];
      toWrite = best[1];
    } else {
      toWrite = views.map((data) => {
        const choice = chooseSubframe(data, 16, scratch);
        return { data, bps: 16, choice: { ...choice, residual: choice.residual?.slice() ?? null } };
      });
    }

    // Frame header.
    w.writeBits(14, 0x3ffe);
    w.writeBits(1, 0);
    w.writeBits(1, 0); // fixed block size: frame number follows
    const sizeCode = BLOCK_SIZE_CODES[n] ?? (n <= 256 ? 6 : 7);
    w.writeBits(4, sizeCode);
    w.writeBits(4, 0); // sample rate: from STREAMINFO
    w.writeBits(4, assignment);
    w.writeBits(3, 0b100); // 16 bits per sample
    w.writeBits(1, 0);
    writeUtf8Number(w, this.frameNumber);
    if (sizeCode === 6) w.writeBits(8, n - 1);
    else if (sizeCode === 7) w.writeBits(16, n - 1);
    w.writeBits(8, crc8(w.view()));

    for (const { data, bps, choice } of toWrite) writeSubframe(w, data, bps, choice);

    w.alignToByte();
    w.writeBits(16, crc16(w.view()));
    this.frameNumber += 1;
    return { data: w.view().slice(), samples: n };
  }
}
