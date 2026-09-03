import {
  AudioSampleSink,
  AudioSampleSource,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  canEncodeAudio,
  type AudioCodec,
  type AudioSource,
  type MetadataTags,
} from 'mediabunny';
import { ConversionError } from '../../../core/errors';
import { labelForMime, normalizeMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  InputPart,
  MimeType,
  ProgressCallback,
} from '../../../core/types';
import { aiffToWav } from '../../audio/shared/aiff';
import { defaultBitrateKbps } from '../../audio/shared/plan';
import { decodeImage } from '../../image/shared/decode';
import { readImageMetadata } from '../../image/shared/metadata';
import { toImageData } from '../../image/shared/pixels';
import { fitDimensions } from '../../image/shared/resize';
import type { RgbaImage } from '../../image/shared/types';
import { createComposer, presetSize } from './compose';
import { containerSupport } from './convert';
import { inspectMedia, openInput } from './inspect';
import { codecLabel, planConversion } from './plan';

/**
 * Audio → video: a still picture (the embedded cover art by default, else a colour or a picture
 * the user attached) held for the length of the audio, with the audio copied packet by packet
 * when the container accepts its codec and re-encoded otherwise. Two frames a second is enough
 * for a still and keeps every player happy.
 */

const STILL_FPS = 2;
/** Long edge for a picture used at its own size, so cover art does not become a 3000 px video. */
const SOURCE_LONG_EDGE = 1920;

interface Picture {
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

async function decodePicture(part: InputPart): Promise<Picture> {
  const bytes = new Uint8Array(await part.blob.arrayBuffer());
  const decoded = await decodeImage({
    bytes,
    blob: part.blob,
    mime: part.mime,
    metadata: readImageMetadata(bytes, part.mime),
    mode: 'managed',
  });
  const image: RgbaImage = decoded;
  const bitmap = await createImageBitmap(toImageData(image), { premultiplyAlpha: 'none' });
  return { bitmap, width: image.width, height: image.height };
}

async function loadPicture(
  input: ConvertInput,
  options: ConvertOptions,
  tags: MetadataTags,
  warnings: string[]
): Promise<Picture | null> {
  const cover = tags.images?.[0];
  const wanted = options.stillSource ?? (input.attachment ? 'image' : cover ? 'artwork' : 'color');
  if (wanted === 'color') return null;
  if (wanted === 'image') {
    if (!input.attachment) {
      warnings.push('No picture was attached, so a solid colour was used.');
      return null;
    }
    return decodePicture(input.attachment);
  }
  if (!cover) {
    warnings.push('This file has no cover art, so a solid colour was used.');
    return null;
  }
  const mime = normalizeMime(cover.mimeType) ?? 'image/jpeg';
  try {
    const picture = await decodePicture({
      blob: new Blob([cover.data as Uint8Array<ArrayBuffer>], { type: mime }),
      mime,
      name: 'cover',
    });
    warnings.push('The embedded cover art is the picture.');
    return picture;
  } catch {
    warnings.push('The cover art could not be decoded, so a solid colour was used.');
    return null;
  }
}

/** Draws the picture into the frame: cropped to fill, letterboxed, or over a blurred copy. */
function paintPicture(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  picture: Picture | null,
  fit: ConvertOptions['stillFit'],
  background: string
): void {
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  if (!picture) return;
  const { bitmap } = picture;
  const scaleCover = Math.max(width / picture.width, height / picture.height);
  const scaleContain = Math.min(width / picture.width, height / picture.height);
  const draw = (scale: number) => {
    const w = picture.width * scale;
    const h = picture.height * scale;
    ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  };
  if (fit === 'cover') {
    draw(scaleCover);
    return;
  }
  if (fit === 'blur') {
    // A cheap blur: shrink hard, then let the upscale smooth it, twice.
    const small = new OffscreenCanvas(
      Math.max(1, Math.round(width / 24)),
      Math.max(1, Math.round(height / 24))
    );
    const smallCtx = small.getContext('2d');
    if (smallCtx) {
      const w = picture.width * scaleCover;
      const h = picture.height * scaleCover;
      const sx = small.width / width;
      const sy = small.height / height;
      smallCtx.drawImage(bitmap, ((width - w) / 2) * sx, ((height - h) / 2) * sy, w * sx, h * sy);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(small, 0, 0, width, height);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(0, 0, width, height);
    }
  }
  draw(scaleContain);
}

function paintTitle(
  ctx: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  tags: MetadataTags
): boolean {
  const title = tags.title?.trim();
  if (!title) return false;
  const size = Math.round(Math.max(16, height / 22));
  const pad = Math.round(size * 0.9);
  const artist = tags.artist?.trim();
  const band = artist ? size * 2.9 + pad : size * 1.8 + pad;
  const gradient = ctx.createLinearGradient(0, height - band * 1.6, 0, height);
  gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0.7)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, height - band * 1.6, width, band * 1.6);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  ctx.fillText(title, pad, height - pad - (artist ? size * 1.3 : 0), width - pad * 2);
  if (artist) {
    ctx.font = `${Math.round(size * 0.8)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText(artist, pad, height - pad, width - pad * 2);
  }
  return true;
}

function frameSizeFor(
  options: ConvertOptions,
  picture: Picture | null,
  warnings: string[]
): { width: number; height: number } {
  const preset = presetSize(options.framePreset ?? (picture ? 'source' : '720p'));
  if (preset) return preset;
  if (!picture) return { width: 1280, height: 720 };
  const fitted = fitDimensions(picture.width, picture.height, {
    maxWidth: SOURCE_LONG_EDGE,
    maxHeight: SOURCE_LONG_EDGE,
  });
  if (fitted.width !== picture.width)
    warnings.push(`The picture was scaled to ${fitted.width}×${fitted.height} for video.`);
  return fitted;
}

export async function audioToVideo(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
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
  const tags = await mbInput.getMetadataTags();
  const warnings: string[] = [];

  const start = Math.min(Math.max(0, options.trim?.start ?? 0), info.duration);
  const end = Math.min(options.trim?.end ?? info.duration, info.duration);
  if (end <= start)
    throw new ConversionError('unsupported-here', 'The trim end must be after the trim start.');
  const length = end - start;

  const picture = await loadPicture(input, options, tags, warnings);
  const size = frameSizeFor(options, picture, warnings);
  const composer = await createComposer({
    output,
    width: size.width,
    height: size.height,
    options: { ...options, quality: options.quality ?? 0.6 },
    inputBytes: blob.size,
    fps: STILL_FPS,
  });
  const { width, height, ctx } = composer;

  try {
    const support = containerSupport(composer.format);
    const encodable = new Set<AudioCodec>();
    for (const codec of support.audio) {
      const ok = await canEncodeAudio(codec, {
        numberOfChannels: source.channels,
        sampleRate: source.sampleRate,
      }).catch(() => false);
      if (ok) encodable.add(codec);
    }
    const plan = planConversion(
      { duration: info.duration, video: null, audio: [source] },
      output,
      options,
      support,
      { video: new Set(), audio: encodable }
    );
    const audioPlan = plan.audio[0];
    if (!audioPlan || 'discard' in audioPlan) {
      throw new ConversionError(
        'unsupported-here',
        audioPlan?.reason ??
          `This browser cannot write the audio of this file into ${labelForMime(output)}.`
      );
    }
    warnings.push(...plan.warnings);

    let packetSource: EncodedAudioPacketSource | null = null;
    let sampleSource: AudioSampleSource | null = null;
    if (audioPlan.copy) {
      packetSource = new EncodedAudioPacketSource(audioPlan.codec);
      warnings.unshift(`Audio copied without re-encoding (${codecLabel(audioPlan.codec)}).`);
    } else {
      sampleSource = new AudioSampleSource({
        codec: audioPlan.codec,
        bitrate: defaultBitrateKbps(audioPlan.codec, options.quality) * 1000,
      });
    }
    const audioSource: AudioSource = packetSource ?? sampleSource!;
    composer.output.addAudioTrack(audioSource, {});
    if (options.metadata === 'keep') {
      if (options.keepArtwork === false && tags.images?.length) {
        const rest = { ...tags };
        delete rest.images;
        composer.output.setMetadataTags(rest);
        warnings.push('Album art was dropped from the tags as requested.');
      } else {
        composer.output.setMetadataTags(tags);
      }
    }

    paintPicture(
      ctx,
      width,
      height,
      picture,
      options.stillFit ?? 'contain',
      options.background ?? '#0f172a'
    );
    if (options.titleOverlay && paintTitle(ctx, width, height, tags))
      warnings.push('The title from the tags is drawn onto the picture.');
    picture?.bitmap.close();

    await composer.start();

    // Frame times are fixed up front: regular ticks, then one last frame placed so that a full
    // frame interval ends exactly where the audio does. Matroska gives the final block the
    // track's default duration whatever we say, so this keeps WebM and MP4 the same length.
    const frameDuration = 1 / STILL_FPS;
    const starts: number[] = [];
    for (let t = 0; t + frameDuration < length - 1e-6; t += frameDuration) starts.push(t);
    const lastStart = Math.max(0, length - frameDuration);
    if (starts.length === 0 || lastStart > starts[starts.length - 1]! + 1e-6)
      starts.push(lastStart);
    let frameIndex = 0;
    const paintUntil = async (time: number) => {
      while (frameIndex < starts.length && starts[frameIndex]! < time) {
        const at = starts[frameIndex]!;
        const next =
          starts[frameIndex + 1] ?? Math.max(length, at + Math.min(frameDuration, length));
        await composer.addFrame(at, next - at);
        frameIndex += 1;
        onProgress({ phase: 'encoding', ratio: Math.min(1, frameIndex / starts.length) });
      }
    };

    if (packetSource) {
      const packets = new EncodedPacketSink(track);
      const config = await track.getDecoderConfig();
      let first = true;
      for await (const packet of packets.packets()) {
        if (packet.timestamp + packet.duration <= start) continue;
        if (packet.timestamp >= end) break;
        const shifted =
          start > 0
            ? new EncodedPacket(
                packet.data,
                packet.type,
                packet.timestamp - start,
                packet.duration,
                packet.sequenceNumber
              )
            : packet;
        await paintUntil(shifted.timestamp);
        await packetSource.add(shifted, first && config ? { decoderConfig: config } : undefined);
        first = false;
      }
    } else if (sampleSource) {
      const samples = new AudioSampleSink(track);
      for await (const sample of samples.samples(start, end)) {
        let piece = sample;
        if (piece.timestamp < start) {
          const skip = Math.round((start - piece.timestamp) * piece.sampleRate);
          piece = piece.trim(skip);
        }
        if (piece.timestamp + piece.duration > end) {
          const keep = Math.round((end - piece.timestamp) * piece.sampleRate);
          if (keep <= 0) {
            piece.close();
            continue;
          }
          piece = piece.trim(0, keep);
        }
        piece.setTimestamp(Math.max(0, piece.timestamp - start));
        await paintUntil(piece.timestamp);
        await sampleSource.add(piece);
        piece.close();
        if (piece !== sample) sample.close();
      }
    }
    await paintUntil(length);

    onProgress({ phase: 'finalizing', ratio: 1 });
    const result = await composer.finish(output);
    return {
      blob: result,
      mime: output,
      warnings,
      dimensions: { width, height },
      duration: length,
    };
  } catch (error) {
    await composer.discard();
    throw error;
  }
}
