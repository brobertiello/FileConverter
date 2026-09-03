import { AudioSampleSink } from 'mediabunny';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  MimeType,
  ProgressCallback,
} from '../../../core/types';
import { encodeImage } from '../../image/shared/encoders';
import { flattenAlpha, hasAlpha } from '../../image/shared/pixels';
import { inspectMedia, openInput } from '../../video/shared/inspect';
import { codecLabel } from '../../video/shared/plan';
import { aiffToWav } from './aiff';
import { PeakAccumulator, SpectrogramAccumulator } from './peaks';
import {
  SPECTROGRAM_DEFAULTS,
  WAVEFORM_DEFAULTS,
  renderSpectrogram,
  renderWaveform,
  waveformSvg,
} from './render';

/**
 * Audio → picture: a waveform (PNG, JPEG, WebP or SVG) or a spectrogram (raster only). Samples
 * stream through the accumulators one decoded chunk at a time, so an hour of audio needs no more
 * memory than a minute.
 */

export const PICTURE_DEFAULT_SIZE = { width: 1600, height: 400 };
const MAX_WIDTH = 8192;
const MAX_HEIGHT = 4096;

function pictureSize(options: ConvertOptions): { width: number; height: number } {
  const width = Math.round(options.imageSize?.width ?? PICTURE_DEFAULT_SIZE.width);
  const height = Math.round(options.imageSize?.height ?? PICTURE_DEFAULT_SIZE.height);
  return {
    width: Math.min(MAX_WIDTH, Math.max(16, width)),
    height: Math.min(MAX_HEIGHT, Math.max(16, height)),
  };
}

export async function audioToImage(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
  const kind = options.audioImage ?? 'waveform';
  if (output === 'image/svg+xml' && kind !== 'waveform') {
    throw new ConversionError(
      'unsupported-here',
      'A spectrogram is a raster picture; choose PNG, JPEG or WebP for it.'
    );
  }
  onProgress({ phase: 'decoding', ratio: Number.NaN });
  let blob = input.blob;
  if (input.mime === 'audio/aiff') {
    const { wav } = aiffToWav(new Uint8Array(await input.blob.arrayBuffer()));
    blob = new Blob([wav], { type: 'audio/wav' });
  }
  const mbInput = await openInput(blob);
  const info = await inspectMedia(mbInput);
  const track = await mbInput.getPrimaryAudioTrack();
  const source = info.audio[0];
  if (!track || !source) {
    throw new ConversionError('decode-failed', 'No audio track was found in this file.');
  }
  if (!source.canDecode) {
    throw new ConversionError(
      'unsupported-here',
      `This browser cannot decode ${codecLabel(source.codec)} audio, so it cannot draw it.`
    );
  }
  const warnings: string[] = [];
  const start = Math.min(Math.max(0, options.trim?.start ?? 0), info.duration);
  const end = Math.min(options.trim?.end ?? info.duration, info.duration);
  if (end <= start)
    throw new ConversionError('unsupported-here', 'The trim end must be after the trim start.');
  const length = end - start;
  const size = pictureSize(options);
  const totalFrames = Math.max(1, Math.round(length * source.sampleRate));
  const sink = new AudioSampleSink(track);

  const stacked = kind === 'waveform' && (options.waveform?.channels ?? 'mixed') === 'stacked';
  const laneCount = stacked ? source.channels : 1;
  const peaks =
    kind === 'waveform' ? new PeakAccumulator(laneCount, size.width, totalFrames) : null;
  const spectrum =
    kind === 'spectrogram'
      ? new SpectrogramAccumulator(
          options.spectrogram?.window ?? SPECTROGRAM_DEFAULTS.window,
          size.width,
          totalFrames
        )
      : null;

  let planes: Float32Array[] = [];
  let mono = new Float32Array(0);
  for await (const sample of sink.samples(start, end)) {
    const frames = sample.numberOfFrames;
    const channels = sample.numberOfChannels;
    if (planes.length !== channels || (planes[0]?.length ?? 0) < frames) {
      planes = Array.from({ length: channels }, () => new Float32Array(frames));
    }
    for (let c = 0; c < channels; c++) {
      sample.copyTo(planes[c]!, { planeIndex: c, format: 'f32-planar', frameCount: frames });
    }
    sample.close();
    if (stacked) {
      peaks!.push(planes, frames);
    } else {
      if (mono.length < frames) mono = new Float32Array(frames);
      const view = mono.subarray(0, frames);
      view.fill(0);
      for (let c = 0; c < channels; c++) {
        const plane = planes[c]!;
        for (let i = 0; i < frames; i++) view[i] = view[i]! + plane[i]! / channels;
      }
      if (peaks) peaks.push([view], frames);
      else spectrum!.push(view);
    }
    onProgress({ phase: 'converting', ratio: Math.min(1, (sample.timestamp - start) / length) });
  }

  onProgress({ phase: 'encoding', ratio: Number.NaN });
  if (peaks) {
    const loudest = peaks.finish();
    if (loudest === 0) warnings.push('The audio is silent, so the picture is empty.');
    const waveform = { ...WAVEFORM_DEFAULTS, ...options.waveform };
    if (output === 'image/svg+xml') {
      const svg = waveformSvg(size.width, size.height, peaks.channels, loudest, options.waveform);
      warnings.unshift(`Waveform of ${length.toFixed(1)} s as vector paths.`);
      return {
        blob: new Blob([svg], { type: 'image/svg+xml' }),
        mime: output,
        warnings,
        dimensions: size,
      };
    }
    const { image, gain } = renderWaveform(
      size.width,
      size.height,
      peaks.channels,
      loudest,
      options.waveform
    );
    let pixels = image;
    if (output === 'image/jpeg' && waveform.background === 'transparent' && hasAlpha(image)) {
      pixels = flattenAlpha(image, '#000000');
      warnings.push(`${labelForMime(output)} has no transparency; the background is black.`);
    }
    const encoded = await encodeImage(pixels, output, options);
    warnings.unshift(
      `Waveform of ${length.toFixed(1)} s${gain !== 1 ? `, normalised ×${gain.toFixed(2)}` : ''}.`
    );
    return {
      blob: new Blob([encoded], { type: output }),
      mime: output,
      warnings,
      dimensions: size,
    };
  }

  spectrum!.finish();
  const image = renderSpectrogram(
    size.width,
    size.height,
    spectrum!.data,
    spectrum!.bins,
    source.sampleRate,
    options.spectrogram
  );
  const encoded = await encodeImage(image, output, options);
  warnings.unshift(
    `Spectrogram of ${length.toFixed(1)} s, ${options.spectrogram?.window ?? SPECTROGRAM_DEFAULTS.window}-point windows, up to ${Math.round(source.sampleRate / 2000)} kHz.`
  );
  return { blob: new Blob([encoded], { type: output }), mime: output, warnings, dimensions: size };
}
