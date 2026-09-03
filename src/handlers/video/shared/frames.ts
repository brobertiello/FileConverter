import { CanvasSink, EncodedPacketSink } from 'mediabunny';
import { LIMITS } from '../../../config/limits';
import { ConversionError, formatBytes } from '../../../core/errors';
import { formatClock } from '../../../core/time';
import type {
  ConvertInput,
  ConvertOptions,
  ConvertResult,
  MimeType,
  ProgressCallback,
  SheetOptions,
} from '../../../core/types';
import { encodeImage } from '../../image/shared/encoders';
import { fromImageData } from '../../image/shared/pixels';
import { fitDimensions } from '../../image/shared/resize';
import { inspectMedia, openInput } from './inspect';
import { codecLabel, displaySize } from './plan';

/**
 * Video → still image. Two products from one decoder: a single frame at a chosen time (the
 * poster frame), or a contact sheet of evenly spaced frames tiled into one picture with the
 * time under each. Frames come through mediabunny's CanvasSink, which already applies the
 * rotation flag and scales, and leave through the image encoders every other picture uses.
 */

export const SHEET_DEFAULTS: Required<SheetOptions> = {
  layout: 'grid',
  count: 12,
  columns: 4,
  thumbWidth: 320,
  timestamps: true,
  header: true,
  keyframesOnly: false,
};

export const SHEET_MAX_FRAMES = 100;

/** Grid geometry for a sheet: how many columns and rows the frames fill. */
export function sheetGrid(layout: SheetOptions['layout'], count: number, columns: number) {
  if (layout === 'row') return { columns: count, rows: 1 };
  if (layout === 'column') return { columns: 1, rows: count };
  const cols = Math.max(1, Math.min(columns, count));
  return { columns: cols, rows: Math.ceil(count / cols) };
}

/** Evenly spaced sample times that avoid the very first and very last frame. */
export function sampleTimes(duration: number, count: number): number[] {
  const times: number[] = [];
  for (let i = 0; i < count; i++) times.push(((i + 0.5) * duration) / count);
  return times;
}

function assertSheetSize(width: number, height: number): void {
  if (width * height > LIMITS.maxImageMegapixels * 1e6) {
    throw new ConversionError(
      'too-large',
      `A ${width}×${height} contact sheet is more than a browser can hold. Use fewer frames or a smaller thumbnail width.`
    );
  }
}

function fitText(ctx: OffscreenCanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text.length;
  while (cut > 1 && ctx.measureText(`${text.slice(0, cut)}…`).width > maxWidth) cut -= 1;
  return `${text.slice(0, cut)}…`;
}

export async function videoToImage(
  input: ConvertInput,
  output: MimeType,
  options: ConvertOptions,
  onProgress: ProgressCallback
): Promise<ConvertResult> {
  onProgress({ phase: 'decoding', ratio: Number.NaN });
  const mbInput = await openInput(input.blob);
  const track = await mbInput.getPrimaryVideoTrack();
  if (!track) throw new ConversionError('decode-failed', 'This file has no video track.');
  const info = await inspectMedia(mbInput);
  const video = info.video;
  if (!video || !video.canDecode) {
    throw new ConversionError(
      'unsupported-here',
      `This browser cannot decode ${codecLabel(video?.codec ?? null)} video, so it cannot pull frames from this file.`
    );
  }
  const shown = displaySize(video);
  const warnings: string[] = [];

  if ((options.frameMode ?? 'single') === 'single') {
    const last = Math.max(0, info.duration - 0.001);
    const at = Math.min(Math.max(0, options.frameTime ?? 0), last);
    if (options.frameTime !== undefined && options.frameTime > last) {
      warnings.push(`${options.frameTime.toFixed(1)} s is past the end; the last frame was used.`);
    }
    const size = fitDimensions(shown.width, shown.height, options.resize);
    const sink = new CanvasSink(track, { width: size.width, height: size.height, fit: 'fill' });
    const wrapped = await sink.getCanvas(at);
    if (!wrapped) throw new ConversionError('decode-failed', 'No frame could be decoded there.');
    const ctx = (wrapped.canvas as OffscreenCanvas).getContext('2d');
    if (!ctx) throw new ConversionError('decode-failed', 'Could not read the decoded frame.');
    const image = fromImageData(ctx.getImageData(0, 0, size.width, size.height));
    onProgress({ phase: 'encoding', ratio: Number.NaN });
    const encoded = await encodeImage(image, output, options);
    warnings.unshift(`Frame at ${formatClock(wrapped.timestamp)}.`);
    return {
      blob: new Blob([encoded], { type: output }),
      mime: output,
      warnings,
      dimensions: { width: size.width, height: size.height },
    };
  }

  const sheet: Required<SheetOptions> = { ...SHEET_DEFAULTS, ...compactSheet(options.sheet) };
  const count = Math.max(1, Math.min(SHEET_MAX_FRAMES, Math.round(sheet.count)));
  if (count !== sheet.count) warnings.push(`Sheets hold up to ${SHEET_MAX_FRAMES} frames.`);
  const grid = sheetGrid(sheet.layout, count, Math.max(1, Math.round(sheet.columns)));
  const thumbWidth = Math.max(32, Math.round(sheet.thumbWidth));
  const thumbHeight = Math.max(1, Math.round((thumbWidth * shown.height) / shown.width));
  const gap = 8;
  const padding = 16;
  const labelHeight = sheet.timestamps ? 18 : 0;
  const headerHeight = sheet.header ? 30 : 0;
  const width = padding * 2 + grid.columns * thumbWidth + (grid.columns - 1) * gap;
  const height =
    padding * 2 + headerHeight + grid.rows * (thumbHeight + labelHeight) + (grid.rows - 1) * gap;
  assertSheetSize(width, height);

  let times = sampleTimes(info.duration, count);
  if (sheet.keyframesOnly) {
    const packets = new EncodedPacketSink(track);
    const keyTimes: number[] = [];
    for (const t of times) {
      const packet = await packets.getKeyPacket(t, { verifyKeyPackets: true });
      keyTimes.push(packet ? packet.timestamp : t);
    }
    times = keyTimes;
    warnings.push('Frames are the nearest keyframes, so their spacing is only roughly even.');
  }

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ConversionError('encode-failed', 'Could not create a drawing context.');
  ctx.fillStyle = options.background ?? '#0f172a';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#e2e8f0';
  ctx.textBaseline = 'middle';
  if (sheet.header) {
    ctx.font = '600 14px system-ui, sans-serif';
    const meta = [
      formatClock(info.duration),
      `${shown.width}×${shown.height}`,
      codecLabel(video.codec),
      formatBytes(input.blob.size),
    ].join(' · ');
    const metaWidth = ctx.measureText(meta).width;
    const name = fitText(ctx, input.name, width - padding * 2 - metaWidth - 16);
    ctx.fillText(name, padding, padding + headerHeight / 2);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(meta, width - padding - ctx.measureText(meta).width, padding + headerHeight / 2);
  }

  const sink = new CanvasSink(track, {
    width: thumbWidth,
    height: thumbHeight,
    fit: 'fill',
    poolSize: 2,
  });
  let index = 0;
  for await (const wrapped of sink.canvasesAtTimestamps(times)) {
    const col = index % grid.columns;
    const row = Math.floor(index / grid.columns);
    const x = padding + col * (thumbWidth + gap);
    const y = padding + headerHeight + row * (thumbHeight + labelHeight + gap);
    if (wrapped) {
      ctx.drawImage(wrapped.canvas, x, y, thumbWidth, thumbHeight);
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(x, y, thumbWidth, thumbHeight);
    }
    if (sheet.timestamps) {
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(
        formatClock(wrapped?.timestamp ?? times[index]!),
        x,
        y + thumbHeight + labelHeight / 2
      );
    }
    index += 1;
    onProgress({ phase: 'converting', ratio: index / count });
  }
  if (index === 0) throw new ConversionError('decode-failed', 'No frames could be decoded.');

  onProgress({ phase: 'encoding', ratio: Number.NaN });
  const image = fromImageData(ctx.getImageData(0, 0, width, height));
  const encoded = await encodeImage(image, output, options);
  warnings.unshift(
    `${index} ${index === 1 ? 'frame' : 'frames'} tiled ${grid.columns}×${grid.rows}, ${thumbWidth} px wide each.`
  );
  return {
    blob: new Blob([encoded], { type: output }),
    mime: output,
    warnings,
    dimensions: { width, height },
  };
}

/** Drops undefined sheet fields so defaults apply under exactOptionalPropertyTypes. */
function compactSheet(sheet: SheetOptions | undefined): Partial<Required<SheetOptions>> {
  const out: Partial<Required<SheetOptions>> = {};
  if (!sheet) return out;
  if (sheet.layout !== undefined) out.layout = sheet.layout;
  if (sheet.count !== undefined) out.count = sheet.count;
  if (sheet.columns !== undefined) out.columns = sheet.columns;
  if (sheet.thumbWidth !== undefined) out.thumbWidth = sheet.thumbWidth;
  if (sheet.timestamps !== undefined) out.timestamps = sheet.timestamps;
  if (sheet.header !== undefined) out.header = sheet.header;
  if (sheet.keyframesOnly !== undefined) out.keyframesOnly = sheet.keyframesOnly;
  return out;
}
