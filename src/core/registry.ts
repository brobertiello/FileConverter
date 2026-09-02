import type { ConversionPair, HandlerManifest } from './types';

/**
 * Holds handler manifests (metadata + lazy loader). Both the main thread and each worker build
 * one from `src/handlers/index.ts`; the main thread only ever reads metadata, the worker calls
 * `load()`. Kept as a class rather than a module singleton so tests can build isolated ones.
 */
export class HandlerRegistry {
  private readonly manifests = new Map<string, HandlerManifest>();

  constructor(manifests: Iterable<HandlerManifest> = []) {
    for (const manifest of manifests) this.register(manifest);
  }

  register(manifest: HandlerManifest): void {
    if (this.manifests.has(manifest.id)) {
      throw new Error(`Duplicate handler id: ${manifest.id}`);
    }
    this.manifests.set(manifest.id, manifest);
  }

  get(id: string): HandlerManifest | undefined {
    return this.manifests.get(id);
  }

  all(): readonly HandlerManifest[] {
    return [...this.manifests.values()];
  }

  /** Every handler whose declared inputs and outputs cover the pair. Unordered. */
  forPair(pair: ConversionPair): HandlerManifest[] {
    return this.all().filter(
      (m) => m.inputs.includes(pair.input) && m.outputs.includes(pair.output)
    );
  }
}
