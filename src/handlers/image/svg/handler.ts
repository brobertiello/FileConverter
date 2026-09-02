import { probeCanvasEncode } from '../../../core/capabilities';
import { ConversionError } from '../../../core/errors';
import { labelForMime } from '../../../core/formats';
import type { FormatHandler } from '../../../core/types';
import { svgRasterMeta } from './manifest';

const DEFAULT_WIDTH = 1024;
const MAX_SIDE = 16_384;

/** Intrinsic size from the root element's width/height, else the viewBox, else nothing. */
export function readSvgSize(svgText: string): { width: number; height: number } | null {
  const root = /<svg\b[^>]*>/i.exec(svgText)?.[0];
  if (!root) return null;
  const attr = (name: string) => {
    const match = new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(root);
    return match?.[1]?.trim() ?? null;
  };
  const length = (value: string | null) => {
    if (!value || /%$/.test(value)) return null;
    const n = parseFloat(value);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const width = length(attr('width'));
  const height = length(attr('height'));
  if (width && height) return { width, height };
  const viewBox = attr('viewBox')
    ?.split(/[\s,]+/)
    .map(Number);
  if (viewBox && viewBox.length === 4 && viewBox[2]! > 0 && viewBox[3]! > 0) {
    const vw = viewBox[2]!;
    const vh = viewBox[3]!;
    if (width) return { width, height: (width * vh) / vw };
    if (height) return { width: (height * vw) / vh, height };
    return { width: vw, height: vh };
  }
  return null;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The browser could not render this SVG.'));
    img.src = url;
  });
}

export const svgRasterHandler: FormatHandler = {
  ...svgRasterMeta,

  isSupported: ({ output }) => probeCanvasEncode(output),

  async convert(input, output, options, onProgress) {
    onProgress({ phase: 'decoding', ratio: 0.1 });
    const text = await input.blob.text();
    const intrinsic = readSvgSize(text);
    const aspect = intrinsic ? intrinsic.width / intrinsic.height : 1;
    const warnings: string[] = [];

    let width = Math.round(options.rasterWidth ?? intrinsic?.width ?? DEFAULT_WIDTH);
    if (!intrinsic && options.rasterWidth === undefined) {
      warnings.push(`The SVG declares no size; it was rendered ${DEFAULT_WIDTH} px wide.`);
    }
    width = Math.max(1, Math.min(MAX_SIDE, width));
    const height = Math.max(1, Math.min(MAX_SIDE, Math.round(width / aspect)));
    if (options.resize) {
      const scale = options.resize.scale ?? 1;
      const byWidth = options.resize.maxWidth ? options.resize.maxWidth / width : 1;
      const byHeight = options.resize.maxHeight ? options.resize.maxHeight / height : 1;
      const ratio = Math.min(1, scale, byWidth, byHeight);
      if (ratio < 1) {
        width = Math.max(1, Math.round(width * ratio));
      }
    }
    const finalHeight = Math.max(1, Math.round(width / aspect));

    // Serve the SVG as a blob URL: the <img> sandbox runs no scripts and, under the CSP, loads
    // nothing external, so a hostile SVG can neither execute nor phone home.
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
    let img: HTMLImageElement;
    try {
      img = await loadImage(url);
    } catch (error) {
      throw new ConversionError(
        'decode-failed',
        'The browser could not render this SVG. It may be malformed.',
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      URL.revokeObjectURL(url);
    }

    onProgress({ phase: 'encoding', ratio: 0.6 });
    const canvas = new OffscreenCanvas(width, finalHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ConversionError('encode-failed', 'Could not create a drawing context.');
    if (output === 'image/jpeg') {
      ctx.fillStyle = options.background ?? '#ffffff';
      ctx.fillRect(0, 0, width, finalHeight);
      warnings.push(
        `JPEG has no transparency; transparent areas were filled with ${options.background ?? 'white'}.`
      );
    }
    ctx.drawImage(img, 0, 0, width, finalHeight);
    const blob = await canvas.convertToBlob(
      options.quality !== undefined && output !== 'image/png'
        ? { type: output, quality: options.quality }
        : { type: output }
    );
    if (blob.type !== output) {
      throw new ConversionError(
        'unsupported-here',
        `Your browser cannot encode ${labelForMime(output)}.`
      );
    }
    onProgress({ phase: 'finalizing', ratio: 1 });
    return { blob, mime: output, warnings, dimensions: { width, height: finalHeight } };
  },
};
