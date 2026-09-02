/**
 * Types shared by every image handler. Structural rather than DOM classes so the pure parts
 * (orientation, metadata, pixel maths) run and test in Node.
 */

/** Structural `ImageData`: 8-bit RGBA, row-major, non-premultiplied. */
export interface RgbaImage {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

export interface ImageMetadata {
  /** Raw TIFF-structured EXIF payload (without the `Exif\0\0` prefix), if present. */
  exif: Uint8Array | null;
  /** Raw ICC profile bytes, if present. */
  icc: Uint8Array | null;
  /** EXIF orientation 1–8; 1 when absent or unreadable. */
  orientation: number;
  hasGps: boolean;
  /** True when the container signals more than one frame. */
  animated: boolean;
}

export const EMPTY_METADATA: ImageMetadata = {
  exif: null,
  icc: null,
  orientation: 1,
  hasGps: false,
  animated: false,
};

export interface DecodedImage extends RgbaImage {
  /**
   * `source`: pixel values are exactly what the file stores, so the source ICC profile still
   * describes them. `srgb`: the browser converted them to sRGB, so no profile should be attached.
   */
  colorSpace: 'source' | 'srgb';
  /** True when the decoder already applied the EXIF orientation. */
  oriented: boolean;
  warnings: string[];
}

/** `managed` = browser decode (colour-managed, oriented). `raw` = codec decode, pixels untouched. */
export type DecodeMode = 'managed' | 'raw';
