import { labelForMime } from '../../../core/formats';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  MimeType,
  ProgressCallback,
} from '../../../core/types';
import { canDecodeRaw, decodeImage } from './decode';
import { NO_ALPHA_OUTPUTS, ONE_BIT_ALPHA_OUTPUTS, encodeImage } from './encoders';
import {
  METADATA_CAPABLE,
  injectImageMetadata,
  prepareExifForOutput,
  readImageMetadata,
} from './metadata';
import { applyOrientation } from './orientation';
import { binarizeAlpha, flattenAlpha, hasAlpha } from './pixels';
import { fitDimensions, resizeImage } from './resize';
import type { RgbaImage } from './types';

/**
 * The image conversion pipeline shared by every codec-based handler:
 *
 *   bytes → metadata → decode (managed or raw) → orientation → resize → alpha policy
 *         → encode → metadata policy (EXIF minus GPS, ICC when the pixels still match it)
 *
 * Every deviation from "what the user might expect" ends up in `warnings`.
 */
export async function convertImage(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
  const warnings: string[] = [];
  const outputLabel = labelForMime(output);

  onProgress({ phase: 'decoding', ratio: 0.05 });
  const bytes = new Uint8Array(await input.blob.arrayBuffer());
  const metadata = readImageMetadata(bytes, input.mime);
  const outputCarriesMetadata = METADATA_CAPABLE.has(output);

  // Decode raw (colour-unmanaged) only when there is a profile worth carrying and somewhere to put it.
  const keepIcc = options.keepIcc !== false;
  const wantRaw =
    metadata.icc !== null && keepIcc && outputCarriesMetadata && canDecodeRaw(input.mime);
  const decoded = await decodeImage({
    bytes,
    blob: input.blob,
    mime: input.mime,
    metadata,
    mode: wantRaw ? 'raw' : 'managed',
  });
  warnings.push(...decoded.warnings);
  onProgress({ phase: 'converting', ratio: 0.35 });

  let image: RgbaImage = decoded;
  if (!decoded.oriented && metadata.orientation > 1) {
    image = applyOrientation(image, metadata.orientation);
  }
  if (metadata.animated) warnings.push('Only the first frame of the animation was kept.');

  // ICC: carry it only when the pixels are still in the profile's colour space.
  let iccForOutput: Uint8Array | null = null;
  if (metadata.icc) {
    if (!keepIcc) {
      warnings.push('The colour profile was dropped as requested; colours were converted to sRGB.');
    } else if (outputCarriesMetadata && decoded.colorSpace === 'source') {
      iccForOutput = metadata.icc;
    } else if (decoded.colorSpace === 'srgb') {
      warnings.push('The embedded colour profile was applied and the image converted to sRGB.');
    } else {
      warnings.push(
        `${outputLabel} cannot carry the embedded colour profile; colours may look slightly different.`
      );
    }
  }

  const target = fitDimensions(image.width, image.height, options.resize);
  if (target.width !== image.width || target.height !== image.height) {
    image = await resizeImage(image, target.width, target.height);
  }

  const alpha = hasAlpha(image);
  let pixels = image;
  if (alpha && NO_ALPHA_OUTPUTS.has(output)) {
    pixels = flattenAlpha(image, options.background);
    warnings.push(
      `${outputLabel} has no transparency; transparent areas were filled with ${options.background ?? 'white'}.`
    );
  } else if (alpha && ONE_BIT_ALPHA_OUTPUTS.has(output)) {
    const result = binarizeAlpha(image, options.background);
    pixels = result.image;
    if (result.hadPartialAlpha) {
      warnings.push(
        `${outputLabel} supports only fully transparent pixels; semi-transparent areas were flattened onto ${options.background ?? 'white'}.`
      );
    }
  }

  onProgress({ phase: 'encoding', ratio: Number.NaN });
  let encoded = await encodeImage(pixels, output, options);
  onProgress({ phase: 'finalizing', ratio: 0.95 });

  const keepMetadata = options.metadata === 'keep';
  if (outputCarriesMetadata) {
    let exifForOutput: Uint8Array | null = null;
    if (keepMetadata && metadata.exif) {
      exifForOutput = prepareExifForOutput(metadata.exif, options.keepGps === true);
      if (!exifForOutput) warnings.push('The EXIF data could not be read, so it was not kept.');
      else if (metadata.hasGps && options.keepGps !== true)
        warnings.push('Location data (GPS) was removed.');
    }
    const injected = injectImageMetadata(encoded, output, {
      exif: exifForOutput,
      icc: iccForOutput,
      width: pixels.width,
      height: pixels.height,
      hasAlpha: alpha && !NO_ALPHA_OUTPUTS.has(output),
    });
    encoded = injected.bytes as Uint8Array<ArrayBuffer>;
    if (exifForOutput && !injected.exifWritten)
      warnings.push('The EXIF data was too large to embed and was dropped.');
    if (iccForOutput && !injected.iccWritten)
      warnings.push('The colour profile could not be embedded.');
  } else if (keepMetadata && metadata.exif) {
    warnings.push(`${outputLabel} cannot carry EXIF metadata; it was dropped.`);
  }

  return {
    blob: new Blob([encoded], { type: output }),
    mime: output,
    warnings,
    dimensions: { width: pixels.width, height: pixels.height },
  };
}
