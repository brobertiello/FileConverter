import {
  CustomAudioEncoder,
  EncodedPacket,
  registerEncoder,
  type AudioCodec,
  type AudioSample,
} from 'mediabunny';
import { FlacStreamEncoder } from './stream-encoder';

/**
 * Registers the TypeScript FLAC encoder with mediabunny so `Conversion` can target `flac` in
 * browsers that have no native FLAC encoder (all of them, today). Frames become packets; the
 * first packet carries the STREAMINFO description that mediabunny's FLAC muxer expects.
 */
export class FlacEncoder extends CustomAudioEncoder {
  private stream: FlacStreamEncoder | null = null;
  private timestamp: number | null = null;
  private pendingMeta: EncodedAudioChunkMetadata | null = null;

  static supports(codec: AudioCodec, config: AudioEncoderConfig): boolean {
    return (
      codec === 'flac' &&
      config.numberOfChannels >= 1 &&
      config.numberOfChannels <= 8 &&
      config.sampleRate > 0 &&
      config.sampleRate < 1 << 20
    );
  }

  init(): void {
    this.stream = new FlacStreamEncoder(this.config.sampleRate, this.config.numberOfChannels);
    this.pendingMeta = {
      decoderConfig: {
        codec: 'flac',
        sampleRate: this.config.sampleRate,
        numberOfChannels: this.config.numberOfChannels,
        description: this.stream.description(),
      },
    };
  }

  encode(sample: AudioSample): void {
    if (!this.stream) return;
    if (this.timestamp === null) this.timestamp = sample.timestamp;
    const buffer = new ArrayBuffer(sample.allocationSize({ format: 's16', planeIndex: 0 }));
    sample.copyTo(buffer, { format: 's16', planeIndex: 0 });
    this.emit(this.stream.push(new Int16Array(buffer)));
  }

  flush(): void {
    if (this.stream) this.emit(this.stream.flush());
  }

  close(): void {
    this.stream = null;
  }

  private emit(frames: ReturnType<FlacStreamEncoder['push']>): void {
    for (const frame of frames) {
      const duration = frame.samples / this.config.sampleRate;
      const timestamp = this.timestamp ?? 0;
      this.onPacket(
        new EncodedPacket(frame.data, 'key', timestamp, duration),
        this.pendingMeta ?? {}
      );
      this.pendingMeta = null;
      this.timestamp = timestamp + duration;
    }
  }
}

let registered = false;

export function registerFlacEncoder(): void {
  if (registered) return;
  registered = true;
  registerEncoder(FlacEncoder);
}
