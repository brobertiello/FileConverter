import { registerMp3Encoder } from '@mediabunny/mp3-encoder';
import {
  AUDIO_CODECS,
  AdtsOutputFormat,
  Conversion,
  FlacOutputFormat,
  Mp3OutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  WavOutputFormat,
  canEncodeAudio,
  type AudioCodec,
  type ConversionAudioOptions,
  type OutputFormat,
} from 'mediabunny';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  MimeType,
  ProgressCallback,
} from '../../../core/types';
import { describeDiscard } from '../../video/shared/convert';
import { inspectMedia, openInput } from '../../video/shared/inspect';
import { createOutputSink } from '../../video/shared/output-target';
import { codecLabel } from '../../video/shared/plan';
import { registerFlacEncoder } from '../flac/encoder';
import { aiffToWav, wavToAiff } from './aiff';
import { MP3_SAMPLE_RATES, planAudioConversion, targetCodec } from './plan';

const AUDIO_SET: ReadonlySet<string> = new Set(AUDIO_CODECS);

export function audioOutputFormatFor(mime: MimeType): OutputFormat {
  switch (mime) {
    case 'audio/mpeg':
      return new Mp3OutputFormat();
    case 'audio/wav':
    case 'audio/aiff':
      // ID3 inside WAV is the only way to keep artwork; readers skip chunks they do not know.
      return new WavOutputFormat({ metadataFormat: 'id3' });
    case 'audio/flac':
      return new FlacOutputFormat();
    case 'audio/mp4':
      return new Mp4OutputFormat({ fastStart: 'in-memory' });
    case 'audio/aac':
      return new AdtsOutputFormat();
    case 'audio/opus':
      return new OggOutputFormat();
    default:
      throw new ConversionError('no-handler', `No muxer for ${labelForMime(mime)}.`);
  }
}

export type ExpectedMode = 'remux' | 'any';

/**
 * Audio conversion on mediabunny's Conversion API, with two additions: the TypeScript FLAC
 * encoder and the LAME MP3 encoder are registered as custom encoders, and AIFF is bridged
 * through WAV on the way in and out. Video inputs contribute their primary audio track only.
 */
export async function convertAudio(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback,
  expected: ExpectedMode
): Promise<ConvertResult> {
  registerMp3Encoder();
  registerFlacEncoder();
  onProgress({ phase: 'decoding', ratio: Number.NaN });

  let blob = input.blob;
  if (input.mime === 'audio/aiff') {
    const { wav } = aiffToWav(new Uint8Array(await input.blob.arrayBuffer()));
    blob = new Blob([wav], { type: 'audio/wav' });
  }
  const mbInput = await openInput(blob);
  const info = await inspectMedia(mbInput);
  const source = info.audio[0] ?? null;

  const format = audioOutputFormatFor(output);
  const support = new Set(
    format.getSupportedCodecs().filter((c): c is AudioCodec => AUDIO_SET.has(c))
  );
  const encodable = new Set<AudioCodec>();
  if (source) {
    // Probe only the codec this target implies, at the rate and channel count the plan will use.
    const codec = targetCodec(output, options, []);
    const channels =
      codec === 'mp3'
        ? Math.min(2, options.channels ?? source.channels)
        : (options.channels ?? source.channels);
    const requested = options.sampleRate ?? source.sampleRate;
    const sampleRate =
      codec === 'mp3' && !MP3_SAMPLE_RATES.includes(requested as (typeof MP3_SAMPLE_RATES)[number])
        ? requested > 48000
          ? 48000
          : 44100
        : requested;
    if (
      codec.startsWith('pcm') ||
      (await canEncodeAudio(codec, { numberOfChannels: channels, sampleRate }).catch(() => false))
    ) {
      encodable.add(codec);
    }
  }
  const plan = planAudioConversion(source, output, options, support, encodable);
  if (expected === 'remux' && !plan.copy) {
    throw new ConversionError(
      'unsupported-here',
      'This file needs re-encoding, which the copy-only path does not do.'
    );
  }

  const sink = await createOutputSink(input.blob.size);
  try {
    const warnings = [...plan.warnings];
    if (info.video) warnings.push('Only the audio track was kept.');

    const audio: ConversionAudioOptions = plan.copy
      ? { forceTranscode: false }
      : {
          codec: plan.codec,
          forceTranscode: true,
          ...(plan.bitrate !== undefined ? { bitrate: plan.bitrate } : {}),
          ...(plan.sampleRate !== undefined ? { sampleRate: plan.sampleRate } : {}),
          ...(plan.numberOfChannels !== undefined
            ? { numberOfChannels: plan.numberOfChannels }
            : {}),
        };

    const trim: { start?: number; end?: number } = {};
    if (options.trim?.start !== undefined && options.trim.start > 0)
      trim.start = options.trim.start;
    if (options.trim?.end !== undefined && options.trim.end > 0) trim.end = options.trim.end;
    if (trim.start !== undefined && trim.end !== undefined && trim.end <= trim.start) {
      throw new ConversionError('unsupported-here', 'The trim end must be after the trim start.');
    }

    let droppedArtwork = false;
    const mbOutput = new Output({ format, target: sink.target });
    const conversion = await Conversion.init({
      input: mbInput,
      output: mbOutput,
      tracks: 'primary',
      video: { discard: true },
      audio,
      ...(Object.keys(trim).length ? { trim } : {}),
      // Audio tags and artwork are kept by default (handoff §6); the privacy switch strips them.
      tags: (inputTags) => {
        if (options.metadata === 'strip') return {};
        if (options.keepArtwork === false && inputTags.images?.length) {
          droppedArtwork = true;
          const rest = { ...inputTags };
          delete rest.images;
          return rest;
        }
        return inputTags;
      },
    });
    for (const discarded of conversion.discardedTracks) {
      if (discarded.track.isVideoTrack()) continue;
      const note = describeDiscard(discarded);
      if (note && !warnings.includes(note)) warnings.push(note);
    }
    if (!conversion.isValid) {
      throw new ConversionError(
        'unsupported-here',
        `This browser cannot write the audio of this file as ${labelForMime(output)}.`
      );
    }

    conversion.onProgress = (progress) =>
      onProgress({ phase: plan.copy ? 'muxing' : 'converting', ratio: progress });
    await conversion.execute();
    onProgress({ phase: 'finalizing', ratio: 1 });

    let result = await sink.finish(output === 'audio/aiff' ? 'audio/wav' : output);
    if (output === 'audio/aiff') {
      const { aiff } = wavToAiff(new Uint8Array(await result.arrayBuffer()));
      result = new Blob([aiff], { type: 'audio/aiff' });
      if (options.metadata !== 'strip')
        warnings.push(
          'AIFF has no standard place for tags or artwork, so they were not carried over.'
        );
    }
    if (droppedArtwork) warnings.push('Album art was dropped as requested.');
    if (plan.copy)
      warnings.unshift(`Audio copied without re-encoding (${codecLabel(plan.codec)}).`);
    const duration = Math.max(0, (trim.end ?? info.duration) - (trim.start ?? 0));
    return { blob: result, mime: output, warnings, duration };
  } catch (error) {
    await sink.discard();
    throw error;
  }
}
