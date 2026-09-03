import type { AudioCodec } from 'mediabunny';
import { LEGAL_GATES, isGateOpen } from '../../../config/legal';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type { ConvertOptions, LegalGate, MimeType } from '../../../core/types';
import type { AudioTrackInfo } from '../../video/shared/inspect';
import { codecLabel } from '../../video/shared/plan';

/**
 * Pure planning for an audio conversion: copy the packets when the target container can hold
 * the source codec untouched, otherwise decode and re-encode with the codec the target implies.
 * Unit-tested against synthetic track descriptions; nothing here touches the browser.
 */

export interface AudioPlan {
  /** Packets copied as they are (no decode, no generation loss). */
  copy: boolean;
  codec: AudioCodec;
  /** Bits per second, lossy codecs only. */
  bitrate?: number;
  /** Only present when the rate changes. */
  sampleRate?: number;
  /** Only present when the channel count changes. */
  numberOfChannels?: number;
  warnings: string[];
}

export const AUDIO_TARGETS: readonly MimeType[] = [
  'audio/mpeg',
  'audio/wav',
  'audio/flac',
  'audio/mp4',
  'audio/aac',
  'audio/opus',
  'audio/aiff',
];

const LOSSY: ReadonlySet<string> = new Set(['mp3', 'aac', 'opus', 'vorbis', 'ac3', 'eac3', 'dts']);
const GATED: Partial<Record<string, LegalGate>> = { aac: 'aac-encode' };

/** Sample rates an MP3 stream can carry (MPEG-1, -2, and -2.5). */
export const MP3_SAMPLE_RATES = [
  48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000,
] as const;

/** Default bitrates per quality band, in kbps. */
const BITRATES: Readonly<
  Record<string, readonly [low: number, medium: number, high: number, veryHigh: number]>
> = {
  mp3: [128, 160, 192, 320],
  aac: [128, 160, 192, 256],
  opus: [64, 96, 128, 192],
};

export function defaultBitrateKbps(codec: AudioCodec, quality: number | undefined): number {
  const bands = BITRATES[codec] ?? [128, 160, 192, 256];
  if (quality === undefined || !Number.isFinite(quality)) return bands[2];
  if (quality <= 0.3) return bands[0];
  if (quality <= 0.6) return bands[1];
  if (quality <= 0.85) return bands[2];
  return bands[3];
}

function pcmCodec(output: MimeType, options: ConvertOptions, warnings: string[]): AudioCodec {
  const format = options.pcmFormat ?? 's16';
  if (output === 'audio/aiff' && format === 'f32') {
    warnings.push(
      'AIFF cannot hold floating-point samples; 24-bit integer samples were written instead.'
    );
    return 'pcm-s24';
  }
  return format === 's24' ? 'pcm-s24' : format === 'f32' ? 'pcm-f32' : 'pcm-s16';
}

/** The codec a target format implies when re-encoding. */
export function targetCodec(
  output: MimeType,
  options: ConvertOptions,
  warnings: string[]
): AudioCodec {
  switch (output) {
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
    case 'audio/aiff':
      return pcmCodec(output, options, warnings);
    case 'audio/flac':
      return 'flac';
    case 'audio/mp4':
    case 'audio/aac':
      return 'aac';
    case 'audio/opus':
      return 'opus';
    default:
      throw new ConversionError(
        'no-handler',
        `No audio codec is defined for ${labelForMime(output)}.`
      );
  }
}

export function planAudioConversion(
  source: AudioTrackInfo | null,
  output: MimeType,
  options: ConvertOptions,
  support: ReadonlySet<AudioCodec>,
  encodable: ReadonlySet<AudioCodec>,
  gates: Readonly<Record<LegalGate, boolean>> = LEGAL_GATES
): AudioPlan {
  const warnings: string[] = [];
  const label = labelForMime(output);
  if (!source) throw new ConversionError('decode-failed', 'No audio track was found in this file.');
  if (!source.codec)
    throw new ConversionError(
      'unsupported-here',
      'The audio track uses a codec this browser does not recognise.'
    );

  const codec = targetCodec(output, options, warnings);
  const lossyTarget = LOSSY.has(codec);
  const wantsRate = options.sampleRate !== undefined && options.sampleRate !== source.sampleRate;
  const wantsChannels = options.channels !== undefined && options.channels !== source.channels;
  const wantsBitrate =
    lossyTarget && (options.bitrateKbps !== undefined || options.quality !== undefined);
  const wantsChange = wantsRate || wantsChannels || wantsBitrate;

  // Copy the packets untouched when the target is exactly the source codec (or PCM stays PCM at
  // its native bit depth) and the container can hold it: nothing to decode, nothing lost.
  const sourceIsPcm = source.codec.startsWith('pcm');
  const targetIsPcm = codec.startsWith('pcm');
  const keepPcm =
    targetIsPcm &&
    sourceIsPcm &&
    options.pcmFormat === undefined &&
    !(output === 'audio/aiff' && source.codec.startsWith('pcm-f'));
  if (!wantsChange && support.has(source.codec) && (source.codec === codec || keepPcm)) {
    return { copy: true, codec: source.codec, warnings };
  }

  if (!source.canDecode) {
    throw new ConversionError(
      'unsupported-here',
      `This browser cannot decode ${codecLabel(source.codec)} audio, so it cannot re-encode this file.`
    );
  }
  const gate = GATED[codec];
  if (!isGateOpen(gate, gates)) {
    throw new ConversionError(
      'legal-gate-closed',
      `${codecLabel(codec)} encoding is switched off in this build, so ${label} output is unavailable.`
    );
  }
  if (!codec.startsWith('pcm') && !encodable.has(codec)) {
    throw new ConversionError(
      'unsupported-here',
      `This browser cannot encode ${codecLabel(codec)} audio.`
    );
  }

  const plan: AudioPlan = { copy: false, codec, warnings };

  let sampleRate = options.sampleRate;
  let channels: number | undefined = options.channels;
  if (codec === 'mp3') {
    const rate = sampleRate ?? source.sampleRate;
    if (!MP3_SAMPLE_RATES.includes(rate as (typeof MP3_SAMPLE_RATES)[number])) {
      sampleRate = rate > 48000 ? 48000 : 44100;
      warnings.push(`MP3 cannot use ${rate} Hz; the audio was resampled to ${sampleRate} Hz.`);
    }
    if ((channels ?? source.channels) > 2) {
      channels = 2;
      warnings.push('MP3 holds at most two channels; the audio was mixed down to stereo.');
    }
  }
  if (sampleRate !== undefined && sampleRate !== source.sampleRate) plan.sampleRate = sampleRate;
  if (channels !== undefined && channels !== source.channels) plan.numberOfChannels = channels;

  if (lossyTarget) {
    const kbps =
      options.bitrateKbps !== undefined && options.bitrateKbps > 0
        ? options.bitrateKbps
        : defaultBitrateKbps(codec, options.quality);
    plan.bitrate = Math.round(kbps * 1000);
    if (LOSSY.has(source.codec)) {
      warnings.push(
        `Re-encoded from ${codecLabel(source.codec)} to ${codecLabel(codec)}. Lossy-to-lossy conversion loses a little more quality each time; keep the original if you can.`
      );
    }
  }
  return plan;
}
