import type { HandlerStrategy } from '../core/types';
import type { GlyphName } from './icons';

/**
 * How each engine is named and coloured everywhere it appears: the format map, the "Becomes"
 * options, the plan line in the inspector. One table so the words never drift apart.
 */
export const ENGINES: readonly HandlerStrategy[] = ['remux', 'native', 'wasm', 'ffmpeg'];

export const ENGINE: Record<
  HandlerStrategy,
  { short: string; long: string; note: string; dot: string; text: string; icon: GlyphName }
> = {
  remux: {
    short: 'copy',
    long: 'stream copy',
    note: 'the streams are copied into the new container, no quality loss.',
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
    icon: 'route',
  },
  native: {
    short: 'native',
    long: 'browser codecs',
    note: 're-encoded by your browser’s own codecs.',
    dot: 'bg-sky-400',
    text: 'text-sky-300',
    icon: 'cpu',
  },
  wasm: {
    short: 'wasm',
    long: 'built-in codec',
    note: 're-encoded by a codec built into this page.',
    dot: 'bg-violet-400',
    text: 'text-violet-300',
    icon: 'code',
  },
  ffmpeg: {
    short: 'ffmpeg',
    long: 'ffmpeg fallback',
    note: 'the ffmpeg fallback (32 MB, fetched once).',
    dot: 'bg-amber-400',
    text: 'text-amber-300',
    icon: 'bolt',
  },
};
