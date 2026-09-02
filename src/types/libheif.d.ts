/**
 * Hand-written surface of libheif-js's bundled build. The package ships only emscripten's
 * auto-generated declarations, which do not describe the JS wrapper classes we actually use.
 */
declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  export interface HeifImageData {
    data: Uint8ClampedArray;
    width: number;
    height: number;
  }

  export interface HeifImage {
    get_width(): number;
    get_height(): number;
    is_primary(): boolean;
    display(target: HeifImageData, callback: (result: HeifImageData | null) => void): void;
    free(): void;
  }

  export interface HeifDecoderInstance {
    decode(data: Uint8Array): HeifImage[];
  }

  export interface LibHeif {
    HeifDecoder: new () => HeifDecoderInstance;
    heif_get_version(): string;
  }

  const factory: () => LibHeif;
  export default factory;
}
