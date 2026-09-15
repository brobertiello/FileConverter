import * as Comlink from 'comlink';
import { HANDLER_MANIFESTS } from '../../handlers';
import { probeCapabilities } from '../capabilities';
import { ConversionError, serializeError } from '../errors';
import { HandlerRegistry } from '../registry';
import type { ConvertProgress, FormatHandler } from '../types';
import type { ConvertWorkerApi } from './api';

/**
 * Worker entry. Owns a registry built from the worker-safe manifests, and this is the only place
 * `manifest.load()` runs for them, so codec bundles are fetched here and never on the UI thread.
 * One instance per pool slot; handlers stay cached for the worker's lifetime.
 */

const registry = new HandlerRegistry(HANDLER_MANIFESTS);
const loaded = new Map<string, Promise<FormatHandler>>();

function loadHandler(id: string): Promise<FormatHandler> {
  const manifest = registry.get(id);
  if (!manifest) {
    return Promise.reject(new ConversionError('no-handler', `Unknown converter "${id}".`));
  }
  let pending = loaded.get(id);
  if (!pending) {
    pending = manifest.load();
    loaded.set(id, pending);
    pending.catch(() => loaded.delete(id));
  }
  return pending;
}

type RemoteProgress = Comlink.Remote<(progress: ConvertProgress) => void>;

const api: ConvertWorkerApi = {
  async isSupported(handlerId, pair) {
    try {
      const handler = await loadHandler(handlerId);
      return await handler.isSupported(pair);
    } catch {
      return false;
    }
  },

  async convert(handlerId, input, output, options, onProgress) {
    const report = (progress: ConvertProgress) => {
      void onProgress(progress);
    };
    try {
      report({ phase: 'loading', ratio: 0 });
      const handler = await loadHandler(handlerId);
      const result = await handler.convert(input, output, options, report);
      return { ok: true, result };
    } catch (error) {
      return { ok: false, error: serializeError(error) };
    } finally {
      (onProgress as RemoteProgress)[Comlink.releaseProxy]();
    }
  },

  probeCapabilities,

  async probeFacts(input) {
    const { probeFacts } = await import('../probe');
    return probeFacts(input);
  },

  async preview(input, facts) {
    const { makePreview } = await import('../preview');
    return makePreview(input, facts);
  },

  async benchmark() {
    const { runBenchmark } = await import('../bench');
    return runBenchmark();
  },
};

Comlink.expose(api);
