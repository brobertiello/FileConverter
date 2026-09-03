import { LIMITS } from '../../../config/limits';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  MimeType,
  ProgressCallback,
} from '../../../core/types';
import { decodeAnimation } from '../../image/shared/animation';
import { animationSeconds, playCount, shownDelay, walkGif } from '../../image/shared/gif-walk';
import { toImageData } from '../../image/shared/pixels';
import { fitDimensions } from '../../image/shared/resize';
import { codecLabel } from './plan';
import { createComposer } from './compose';

/**
 * Animated GIF → video. Frames keep their own delays (a GIF is rarely a fixed frame rate), the
 * animation can be repeated so the clip is not over in a blink, transparency is flattened onto
 * a colour because video has none, and the picture is scaled to even dimensions because H.264
 * insists on them.
 */
export async function animatedImageToVideo(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
  onProgress({ phase: 'decoding', ratio: Number.NaN });
  const bytes = new Uint8Array(await input.blob.arrayBuffer());
  const info = walkGif(bytes);
  if (!info || info.frameCount === 0) {
    throw new ConversionError('decode-failed', 'No frames were found in this GIF.');
  }
  const warnings: string[] = [];
  const onePlay = animationSeconds(info.delaysMs);
  let plays = playCount(onePlay, options);
  if (onePlay * plays > LIMITS.animatedMaxSeconds) {
    plays = Math.max(1, Math.floor(LIMITS.animatedMaxSeconds / onePlay));
    warnings.push(
      `Capped at ${plays} ${plays === 1 ? 'play' : 'plays'}: converted animations are limited to ${LIMITS.animatedMaxSeconds / 60} minutes.`
    );
  }
  if (info.delaysMs.some((delay) => shownDelay(delay) !== delay)) {
    warnings.push('Frames with no delay of their own are shown for 100 ms each, as browsers do.');
  }
  if (info.frameCount === 1) warnings.push('This GIF has a single frame; the video is a still.');

  const fitted = fitDimensions(info.width, info.height, options.resize);
  const composer = await createComposer({
    output,
    width: fitted.width,
    height: fitted.height,
    options,
    inputBytes: bytes.byteLength,
  });
  const { width, height, ctx } = composer;
  if (width !== info.width || height !== info.height) {
    warnings.push(
      `Scaled to ${width}×${height}${options.resize ? '' : ' (video frames need even sizes)'}.`
    );
  }
  if (info.hasTransparency) {
    warnings.push(
      `${labelForMime(output)} has no transparency; transparent areas were filled with ${options.background ?? 'white'}.`
    );
  }

  const background = options.background ?? '#ffffff';
  const scratch = new OffscreenCanvas(info.width, info.height);
  const scratchCtx = scratch.getContext('2d');
  if (!scratchCtx)
    throw new ConversionError('decode-failed', 'Could not create a drawing context.');
  const total = info.frameCount * plays;
  let done = 0;
  let clock = 0;

  try {
    await composer.start();
    for (let play = 0; play < plays; play++) {
      for await (const frame of decodeAnimation(input.blob, input.mime)) {
        const duration = shownDelay(frame.durationMs) / 1000;
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
        if (frame.kind === 'frame') {
          ctx.drawImage(frame.frame, 0, 0, width, height);
        } else {
          scratchCtx.putImageData(toImageData(frame.image), 0, 0);
          ctx.drawImage(scratch, 0, 0, width, height);
        }
        frame.close();
        await composer.addFrame(clock, duration);
        clock += duration;
        done += 1;
        onProgress({ phase: 'encoding', ratio: Math.min(1, done / total) });
      }
    }
    if (done === 0) throw new ConversionError('decode-failed', 'No frames could be decoded.');
    onProgress({ phase: 'finalizing', ratio: 1 });
    const blob = await composer.finish(output);
    warnings.unshift(
      `Encoded as ${codecLabel(composer.codec)}, ${done} ${done === 1 ? 'frame' : 'frames'}, ${plays === 1 ? 'played once' : `played ${plays} times`}.`
    );
    return { blob, mime: output, warnings, dimensions: { width, height }, duration: clock };
  } catch (error) {
    await composer.discard();
    throw error;
  }
}
