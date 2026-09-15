import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDeflate } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import type * as Mediabunny from 'mediabunny';
import type { AudioCodec, VideoCodec } from 'mediabunny';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import * as utifModule from 'utif';
import { wavToAiff } from '../../src/handlers/audio/shared/aiff';
import { encodeBmp } from '../../src/handlers/image/shared/encoders/bmp';
import { buildIco } from '../../src/handlers/image/shared/encoders/ico';
import { injectJpegMetadata } from '../../src/handlers/image/shared/metadata/jpeg';
import { choose, inspect as openInspector, row } from '../e2e/ui';
import { buildDisplayP3Profile } from '../support/icc';
import { buildTiff, bytesEntry, rational, short, text, TIFF_TAGS } from '../support/tiff-builder';

/**
 * The hand-testing pack under `samples/`: bigger and more varied than `fixtures/` (which stays
 * tiny for the unit tests), made entirely from synthetic scenes, music and motion so nothing in
 * it carries a licence or a face. Pictures and clips are drawn on a canvas and encoded by the
 * browser's own codecs (via mediabunny, served into the page for the generation only); BMP,
 * TIFF, ICO, AIFF, the metadata and the oversized PNG come from this repo's writers in Node;
 * MP3, FLAC, AVIF and the legacy AVI are converted by the app itself so they are exactly what it
 * ships. `npm run samples` regenerates everything; see `samples/README.md` for what each file
 * is for.
 */
const root = fileURLToPath(new URL('../../samples/', import.meta.url));
const dirs = {
  images: join(root, 'images'),
  audio: join(root, 'audio'),
  video: join(root, 'video'),
  sequence: join(root, 'sequence'),
  edge: join(root, 'edge'),
};
const fixtures = fileURLToPath(new URL('../../fixtures/', import.meta.url));
const bundles = {
  mediabunny: fileURLToPath(
    new URL('../../node_modules/mediabunny/dist/bundles/mediabunny.mjs', import.meta.url)
  ),
  gifenc: fileURLToPath(new URL('../../node_modules/gifenc/dist/gifenc.esm.js', import.meta.url)),
};

/* CommonJS under Node ESM: the named exports may only exist on `default`. */
const UTIF = ((utifModule as { default?: typeof utifModule }).default ??
  utifModule) as typeof utifModule;

const fromB64 = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const save = async (dir: string, name: string, bytes: Uint8Array | string) => {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), bytes);
};

type ImageKind = 'scene' | 'graphic' | 'logo' | 'cover';
type Variant = 'music' | 'beeps' | 'voice';

interface AudioSpec {
  container: 'wav' | 'mp4' | 'ogg';
  codec: AudioCodec;
  bitrate?: number;
  rate: number;
  channels: number;
  seconds: number;
  variant: Variant;
  tags?: boolean;
  /** Base64 JPEG to embed as the front cover. */
  art?: string;
}

interface ClipSpec {
  container: 'mp4' | 'mov' | 'webm' | 'mkv';
  video: VideoCodec;
  width: number;
  height: number;
  fps: number;
  seconds: number;
  bitrate: number;
  audio: Array<{
    codec: AudioCodec;
    bitrate: number;
    channels: number;
    variant: Variant;
    name?: string;
    language?: string;
  }>;
  rotation?: 0 | 90 | 180 | 270;
  title: string;
}

interface GifSpec {
  kind: 'still' | 'ball' | 'spinner';
  width: number;
  height: number;
  frames: number;
  delay: number;
}

/** What `install()` puts on `window.__samples`; the byte-producing methods return base64. */
interface Lib {
  image(
    kind: ImageKind,
    width: number,
    height: number,
    type: string,
    quality?: number
  ): Promise<string>;
  /** Raw RGBA of a picture, for the encoders that run in Node. */
  pixels(kind: ImageKind, width: number, height: number): Promise<string>;
  gif(spec: GifSpec): Promise<string>;
  /** One frame of the motion scene, as the video clips draw it. */
  frame(
    width: number,
    height: number,
    t: number,
    index: number,
    total: number,
    type: string,
    quality?: number
  ): Promise<string>;
  audio(spec: AudioSpec): Promise<string>;
  clip(spec: ClipSpec): Promise<string>;
  canEncode(): Promise<{ avc: boolean; hevc: boolean; av1: boolean; aac: boolean }>;
}

async function call<K extends keyof Lib>(
  page: Page,
  method: K,
  ...args: Parameters<Lib[K]>
): Promise<Awaited<ReturnType<Lib[K]>>> {
  const result = await page.evaluate(
    async ([name, list]) => {
      const lib = (window as unknown as { __samples: Record<string, (...a: unknown[]) => unknown> })
        .__samples;
      return lib[name as string]!(...(list as unknown[]));
    },
    [method, args] as const
  );
  return result as Awaited<ReturnType<Lib[K]>>;
}

/** Serves mediabunny and gifenc into the page and defines the scene, music and encoders. */
async function install(page: Page) {
  await page.route('**/mediabunny.mjs', (route) =>
    route.fulfill({ path: bundles.mediabunny, contentType: 'text/javascript' })
  );
  await page.route('**/gifenc.mjs', (route) =>
    route.fulfill({ path: bundles.gifenc, contentType: 'text/javascript' })
  );
  await page.goto('/');
  await page.evaluate(async () => {
    // Variable specifiers keep TypeScript from resolving the routed URLs as modules.
    const mbUrl = '/mediabunny.mjs';
    const gifUrl = '/gifenc.mjs';
    const mb = (await import(/* @vite-ignore */ mbUrl)) as typeof Mediabunny;
    const gifenc = (await import(/* @vite-ignore */ gifUrl)) as {
      GIFEncoder: () => {
        writeFrame(index: Uint8Array, w: number, h: number, opts: Record<string, unknown>): void;
        finish(): void;
        bytes(): Uint8Array;
      };
      quantize: (rgba: Uint8ClampedArray, max: number, opts: Record<string, unknown>) => number[][];
      applyPalette: (rgba: Uint8ClampedArray, palette: number[][], format: string) => Uint8Array;
    };

    const FONT = 'system-ui, "Segoe UI", Roboto, sans-serif';
    const MONO = 'ui-monospace, Consolas, monospace';

    const toB64 = (bytes: Uint8Array) => {
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return btoa(s);
    };
    const fromB64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const encode = async (canvas: OffscreenCanvas, type: string, quality?: number) => {
      const blob = await canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
      return toB64(new Uint8Array(await blob.arrayBuffer()));
    };
    const canvas2d = (width: number, height: number) => {
      const canvas = new OffscreenCanvas(width, height);
      return { canvas, ctx: canvas.getContext('2d')! };
    };
    /** mulberry32: the same seed draws the same picture on every run. */
    const rng = (seed: number) => {
      let s = seed >>> 0;
      return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    /** A lake at dusk: gradients, ridges, a sun and its reflection, trees, a little grain. */
    function scene(W: number, H: number): OffscreenCanvas {
      const { canvas, ctx } = canvas2d(W, H);
      const rand = rng(7);
      const u = W / 1600;
      const sky = ctx.createLinearGradient(0, 0, 0, H * 0.7);
      sky.addColorStop(0, '#0a1738');
      sky.addColorStop(0.45, '#3a4d8c');
      sky.addColorStop(0.8, '#d98a63');
      sky.addColorStop(1, '#f6c48d');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 500; i++) {
        ctx.globalAlpha = 0.25 + rand() * 0.75;
        ctx.beginPath();
        ctx.arc(rand() * W, rand() * H * 0.42, (0.3 + rand() * 1.4) * u, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      const sx = W * 0.66;
      const sy = H * 0.6;
      const sr = 48 * u;
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 6);
      glow.addColorStop(0, 'rgba(255,224,170,0.95)');
      glow.addColorStop(0.25, 'rgba(255,185,120,0.45)');
      glow.addColorStop(1, 'rgba(255,150,90,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff3d0';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
      const ridge = (base: number, amp: number, color: string, seed: number, steps: number) => {
        const r = rng(seed);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, H);
        let y = H * base;
        for (let i = 0; i <= steps; i++) {
          const target = H * base - (0.5 + 0.5 * Math.sin(i * 0.9 + seed) + (r() - 0.5)) * H * amp;
          y = y * 0.45 + target * 0.55;
          ctx.lineTo((i / steps) * W, y);
        }
        ctx.lineTo(W, H);
        ctx.closePath();
        ctx.fill();
      };
      ridge(0.55, 0.2, '#6b6a9c', 3, 60);
      ridge(0.61, 0.14, '#474770', 5, 80);
      ridge(0.66, 0.08, '#2b2b4d', 9, 110);
      const lakeTop = H * 0.7;
      const lake = ctx.createLinearGradient(0, lakeTop, 0, H);
      lake.addColorStop(0, '#e9a878');
      lake.addColorStop(0.35, '#5e5488');
      lake.addColorStop(1, '#0d1730');
      ctx.fillStyle = lake;
      ctx.fillRect(0, lakeTop, W, H - lakeTop);
      ctx.fillStyle = '#ffe3b4';
      for (let i = 0; i < 90; i++) {
        const y = lakeTop + rand() * (H - lakeTop) * 0.55;
        const fade = 1 - (y - lakeTop) / (H - lakeTop);
        const w = (0.4 + rand() * 0.8) * sr * 2.2 * fade;
        ctx.globalAlpha = 0.15 + 0.35 * fade;
        ctx.fillRect(sx - w / 2, y, w, Math.max(1, 1.5 * u));
      }
      ctx.globalAlpha = 1;
      const hillY = (x: number) =>
        H * 0.87 - Math.sin((x / W) * 21) * H * 0.05 - Math.sin((x / W) * 72 + 1) * H * 0.02;
      ctx.fillStyle = '#060d1c';
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let i = 0; i <= 120; i++) ctx.lineTo((i / 120) * W, hillY((i / 120) * W));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();
      const trees = rng(21);
      for (let i = 0; i < 40; i++) {
        const x = trees() * W;
        const base = hillY(x) + 6 * u;
        const h = (30 + trees() * 50) * u;
        ctx.beginPath();
        ctx.moveTo(x, base - h);
        ctx.lineTo(x + h * 0.35, base);
        ctx.lineTo(x - h * 0.35, base);
        ctx.closePath();
        ctx.fill();
      }
      const tile = canvas2d(256, 256);
      const grain = tile.ctx.createImageData(256, 256);
      const g = rng(99);
      for (let i = 0; i < grain.data.length; i += 4) {
        const v = 128 + (g() - 0.5) * 200;
        grain.data[i] = v;
        grain.data[i + 1] = v;
        grain.data[i + 2] = v;
        grain.data[i + 3] = 255;
      }
      tile.ctx.putImageData(grain, 0, 0);
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = 0.07;
      ctx.fillStyle = ctx.createPattern(tile.canvas, 'repeat')!;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      return canvas;
    }

    /** A flat dashboard: the kind of picture PNG is for. */
    function graphic(W: number, H: number): OffscreenCanvas {
      const { canvas, ctx } = canvas2d(W, H);
      const u = H / 1080;
      const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
      const card = (x: number, y: number, w: number, h: number) => {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 20 * u);
        ctx.fill();
      };
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#111c34';
      ctx.fillRect(0, 0, W, 96 * u);
      ctx.fillStyle = colors[0]!;
      ctx.beginPath();
      ctx.arc(64 * u, 48 * u, 18 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f8fafc';
      ctx.font = `600 ${34 * u}px ${FONT}`;
      ctx.fillText('Weekly throughput', 104 * u, 48 * u);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `${22 * u}px ${FONT}`;
      ctx.textAlign = 'right';
      ctx.fillText('Sample graphic · flat colour, text and charts', W - 48 * u, 48 * u);
      ctx.textAlign = 'left';
      const stats: Array<[string, string]> = [
        ['Files', '12,480'],
        ['Converted', '11,902'],
        ['Failed', '31'],
        ['Median time', '2.4 s'],
      ];
      stats.forEach(([label, value], i) => {
        const x = 48 * u + i * 300 * u;
        card(x, 128 * u, 276 * u, 140 * u);
        ctx.fillStyle = '#94a3b8';
        ctx.font = `${20 * u}px ${FONT}`;
        ctx.fillText(label, x + 24 * u, 168 * u);
        ctx.fillStyle = colors[i % colors.length]!;
        ctx.font = `700 ${44 * u}px ${FONT}`;
        ctx.fillText(value, x + 24 * u, 222 * u);
      });
      card(48 * u, 300 * u, 1120 * u, 700 * u);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `600 ${24 * u}px ${FONT}`;
      ctx.fillText('Conversions per day', 80 * u, 344 * u);
      const bars = [62, 80, 74, 91, 58, 97, 88, 70, 84, 95, 66, 79, 90, 73];
      const bx = 100 * u;
      const by = 940 * u;
      const bw = 56 * u;
      const gap = 20 * u;
      const maxH = 520 * u;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = u;
      for (let i = 0; i < 5; i++) {
        const y = by - (i / 4) * maxH;
        ctx.beginPath();
        ctx.moveTo(bx, y);
        ctx.lineTo(bx + bars.length * (bw + gap), y);
        ctx.stroke();
      }
      bars.forEach((v, i) => {
        const h = (v / 100) * maxH;
        ctx.fillStyle = i % 7 === 5 ? colors[1]! : colors[0]!;
        ctx.beginPath();
        ctx.roundRect(bx + i * (bw + gap), by - h, bw, h, 8 * u);
        ctx.fill();
      });
      card(1200 * u, 300 * u, 672 * u, 700 * u);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = `600 ${24 * u}px ${FONT}`;
      ctx.fillText('By engine', 1232 * u, 344 * u);
      const parts = [0.46, 0.27, 0.19, 0.08];
      const cx = 1536 * u;
      const cy = 640 * u;
      let angle = -Math.PI / 2;
      parts.forEach((p, i) => {
        ctx.strokeStyle = colors[i]!;
        ctx.lineWidth = 56 * u;
        ctx.beginPath();
        ctx.arc(cx, cy, 200 * u, angle + 0.03, angle + p * Math.PI * 2 - 0.03);
        ctx.stroke();
        angle += p * Math.PI * 2;
      });
      ctx.fillStyle = '#f8fafc';
      ctx.font = `700 ${56 * u}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('95%', cx, cy);
      ctx.textAlign = 'left';
      ['stream copy', 'browser codecs', 'built-in codec', 'ffmpeg'].forEach((name, i) => {
        const x = 1232 * u + i * 160 * u;
        const y = 930 * u;
        ctx.fillStyle = colors[i]!;
        ctx.beginPath();
        ctx.roundRect(x, y - 8 * u, 16 * u, 16 * u, 4 * u);
        ctx.fill();
        ctx.fillStyle = '#94a3b8';
        ctx.font = `${16 * u}px ${FONT}`;
        ctx.fillText(name, x + 24 * u, y);
      });
      return canvas;
    }

    /** An app-icon-like mark on a transparent background, with a soft shadow. */
    function logo(S: number): OffscreenCanvas {
      const { canvas, ctx } = canvas2d(S, S);
      const u = S / 1024;
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 40 * u;
      ctx.shadowOffsetY = 20 * u;
      const g = ctx.createLinearGradient(0, 0, S, S);
      g.addColorStop(0, '#38bdf8');
      g.addColorStop(1, '#8b5cf6');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(120 * u, 120 * u, 784 * u, 784 * u, 200 * u);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.beginPath();
      ctx.arc(512 * u, 512 * u, 300 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(430 * u, 340 * u);
      ctx.lineTo(700 * u, 512 * u);
      ctx.lineTo(430 * u, 684 * u);
      ctx.closePath();
      ctx.fill();
      return canvas;
    }

    /** Album art for the tagged audio. */
    function cover(S: number): OffscreenCanvas {
      const { canvas, ctx } = canvas2d(S, S);
      const u = S / 600;
      const bg = ctx.createLinearGradient(0, 0, S, S);
      bg.addColorStop(0, '#1e1b4b');
      bg.addColorStop(1, '#0f172a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 12; i++) {
        ctx.strokeStyle = `hsla(${250 + i * 8}, 70%, ${55 - i * 2}%, 0.5)`;
        ctx.lineWidth = 6 * u;
        ctx.beginPath();
        ctx.arc(300 * u, 300 * u, (60 + i * 18) * u, 0, Math.PI * 2);
        ctx.stroke();
      }
      const disc = ctx.createRadialGradient(300 * u, 300 * u, 0, 300 * u, 300 * u, 60 * u);
      disc.addColorStop(0, '#fbbf24');
      disc.addColorStop(1, '#f472b6');
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(300 * u, 300 * u, 60 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f8fafc';
      ctx.font = `700 ${40 * u}px ${FONT}`;
      ctx.fillText('Sample Session', 300 * u, 520 * u);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `${22 * u}px ${FONT}`;
      ctx.fillText('Convert · synthetic music', 300 * u, 556 * u);
      return canvas;
    }

    const picture = (kind: ImageKind, width: number, height: number) =>
      kind === 'scene'
        ? scene(width, height)
        : kind === 'graphic'
          ? graphic(width, height)
          : kind === 'logo'
            ? logo(width)
            : cover(width);

    /** The motion scene: a drifting gradient, three balls, a spinner, a timecode and a counter. */
    function drawFrame(
      ctx: OffscreenCanvasRenderingContext2D,
      W: number,
      H: number,
      t: number,
      index: number,
      total: number,
      title: string
    ) {
      const u = H / 720;
      const hue = (t * 12) % 360;
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, `hsl(${hue}, 45%, 14%)`);
      bg.addColorStop(1, `hsl(${(hue + 60) % 360}, 45%, 26%)`);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = u;
      for (let x = 0; x < W; x += 80 * u) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y < H; y += 80 * u) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
      const balls = [
        { hue: 200, r: 70, wx: 0.9, wy: 1.3, px: 0, py: 1 },
        { hue: 280, r: 55, wx: 1.4, wy: 0.8, px: 2, py: 0.5 },
        { hue: 40, r: 45, wx: 0.6, wy: 1.9, px: 4, py: 2.5 },
      ];
      for (const b of balls) {
        const x = W * (0.5 + 0.38 * Math.sin(t * b.wx + b.px));
        const y = H * (0.5 + 0.34 * Math.cos(t * b.wy + b.py));
        const r = b.r * u;
        const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        g.addColorStop(0, `hsl(${b.hue}, 90%, 80%)`);
        g.addColorStop(1, `hsl(${b.hue}, 80%, 45%)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.save();
      ctx.translate(W - 120 * u, 120 * u);
      ctx.rotate(t * 1.5);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(-40 * u, -40 * u, 80 * u, 80 * u);
      ctx.restore();
      const pad = (n: number) => String(n).padStart(2, '0');
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${40 * u}px ${FONT}`;
      ctx.fillText(title, 40 * u, 70 * u);
      ctx.font = `600 ${32 * u}px ${MONO}`;
      const clock = `${pad(Math.floor(t / 60))}:${pad(Math.floor(t % 60))}.${pad(Math.floor((t % 1) * 100))}`;
      ctx.fillText(clock, 40 * u, H - 50 * u);
      ctx.textAlign = 'right';
      ctx.fillText(`frame ${index + 1} / ${total}`, W - 40 * u, H - 50 * u);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(0, H - 8 * u, W, 8 * u);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(0, H - 8 * u, (W * (index + 1)) / total, 8 * u);
    }

    const audioCache = new Map<string, Float32Array>();

    /**
     * Interleaved float samples. `music` is four bars of C–G–Am–F at 100 bpm with a pad, a
     * bass, a kick, a hat and an arpeggio that alternates sides; `beeps` is a tick every
     * second (a commentary track); `voice` is a syllable-like buzz for the mono clip.
     */
    function synth(seconds: number, rate: number, channels: number, variant: Variant) {
      const key = `${seconds}/${rate}/${channels}/${variant}`;
      const cached = audioCache.get(key);
      if (cached) return cached;
      const n = Math.floor(seconds * rate);
      const out = new Float32Array(n * channels);
      const put = (i: number, L: number, R: number) => {
        if (channels === 1) out[i] = (L + R) / 2;
        else {
          out[i * channels] = L;
          out[i * channels + 1] = R;
        }
      };
      if (variant === 'beeps') {
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          const phase = t % 1;
          const env = phase < 0.12 ? Math.min(1, phase / 0.01) * (1 - phase / 0.12) : 0;
          const v = Math.sin(2 * Math.PI * 660 * t) * 0.35 * env;
          put(i, v, v);
        }
      } else if (variant === 'voice') {
        const r = rng(5);
        let syllable = 0;
        let end = 0;
        let amp = 0;
        let f0 = 110;
        let formant = 700;
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          if (t >= end) {
            syllable++;
            end = t + 0.09 + r() * 0.14 + (syllable % 6 === 0 ? 0.35 : 0.02);
            amp = 0.3 + r() * 0.6;
            f0 = 95 + r() * 60;
            formant = 400 + r() * 1200;
          }
          const left = end - t;
          const env = Math.min(1, left / 0.03);
          let v = 0;
          for (let h = 1; h <= 12; h++) {
            const f = f0 * h;
            const w = Math.exp(-(((f - formant) / 350) ** 2));
            v += (Math.sin(2 * Math.PI * f * t) * (0.15 + w)) / h;
          }
          v = v * amp * env * 0.35 + (r() - 0.5) * 0.02;
          put(i, v, v);
        }
      } else {
        const beat = 60 / 100;
        const bar = beat * 4;
        const chords = [
          [0, 4, 7],
          [7, 11, 14],
          [9, 12, 16],
          [5, 9, 12],
        ];
        const hz = (semi: number, octave: number) => 261.63 * Math.pow(2, semi / 12 + octave);
        const r = rng(3);
        for (let i = 0; i < n; i++) {
          const t = i / rate;
          const chord = chords[Math.floor(t / bar) % chords.length]!;
          const tb = t % beat;
          const beatIndex = Math.floor(t / beat);
          let padL = 0;
          let padR = 0;
          for (const semi of chord) {
            const f = hz(semi, -1);
            for (let h = 1; h <= 6; h++) {
              padL += Math.sin(2 * Math.PI * f * 0.998 * h * t) / h;
              padR += Math.sin(2 * Math.PI * f * 1.002 * h * t) / h;
            }
          }
          const padEnv = Math.min(1, (t % bar) / 0.6) * 0.06;
          const bass = Math.sin(2 * Math.PI * hz(chord[0]!, -2) * t) * 0.35 * Math.exp(-tb * 3);
          let kick = 0;
          if (beatIndex % 2 === 0 && tb < 0.25) {
            kick = Math.sin(2 * Math.PI * (40 + 100 * Math.exp(-tb * 30)) * tb) * Math.exp(-tb * 12);
          }
          const th = (t + beat / 2) % beat;
          const hat = th < 0.05 ? (r() - 0.5) * Math.exp(-th * 120) * 0.5 : 0;
          const eighth = Math.floor(t / (beat / 2));
          const te = t % (beat / 2);
          const fa = hz(chord[eighth % 3]!, 1);
          const arp =
            (Math.sin(2 * Math.PI * fa * t) + 0.3 * Math.sin(2 * Math.PI * fa * 3 * t)) *
            Math.exp(-te * 6) *
            0.18;
          const pan = eighth % 2 === 0 ? 0.3 : 0.7;
          const fade = Math.min(1, t / 0.5, (seconds - t) / 1.5);
          const L = padL * padEnv + bass + kick * 0.9 + hat * 0.6 + arp * (1 - pan) * 2;
          const R = padR * padEnv + bass + kick * 0.9 + hat + arp * pan * 2;
          put(i, Math.tanh(L * 1.2) * fade, Math.tanh(R * 1.2) * fade);
        }
      }
      audioCache.set(key, out);
      return out;
    }

    async function feed(
      source: Mediabunny.AudioSampleSource,
      data: Float32Array,
      rate: number,
      channels: number
    ) {
      const chunk = Math.floor(rate / 4) * channels;
      for (let offset = 0; offset < data.length; offset += chunk) {
        const sample = new mb.AudioSample({
          data: data.subarray(offset, Math.min(offset + chunk, data.length)),
          format: 'f32',
          numberOfChannels: channels,
          sampleRate: rate,
          timestamp: offset / channels / rate,
        });
        await source.add(sample);
        sample.close();
      }
    }

    const tags = (art?: string): Mediabunny.MetadataTags => ({
      title: 'Sample Session',
      artist: 'Convert Samples',
      album: 'Synthetic Sessions',
      albumArtist: 'Convert Samples',
      trackNumber: 1,
      tracksTotal: 3,
      genre: 'Electronic',
      date: new Date('2026-09-03T00:00:00Z'),
      comment: 'Generated by tests/samples/make-samples.spec.ts',
      ...(art
        ? { images: [{ data: fromB64(art), mimeType: 'image/jpeg', kind: 'coverFront' as const }] }
        : {}),
    });

    async function audio(spec: AudioSpec) {
      const target = new mb.BufferTarget();
      const format =
        spec.container === 'wav'
          ? new mb.WavOutputFormat(spec.tags ? { metadataFormat: 'id3' } : {})
          : spec.container === 'mp4'
            ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' })
            : new mb.OggOutputFormat();
      const output = new mb.Output({ format, target });
      const source = new mb.AudioSampleSource(
        spec.codec.startsWith('pcm')
          ? { codec: spec.codec }
          : { codec: spec.codec, bitrate: spec.bitrate ?? 128_000 }
      );
      output.addAudioTrack(source, { languageCode: 'eng' });
      if (spec.tags) output.setMetadataTags(tags(spec.art));
      await output.start();
      await feed(source, synth(spec.seconds, spec.rate, spec.channels, spec.variant), spec.rate, spec.channels);
      source.close();
      await output.finalize();
      return toB64(new Uint8Array(target.buffer!));
    }

    async function clip(spec: ClipSpec) {
      const target = new mb.BufferTarget();
      const format =
        spec.container === 'mp4'
          ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' })
          : spec.container === 'mov'
            ? new mb.MovOutputFormat({ fastStart: 'in-memory' })
            : spec.container === 'webm'
              ? new mb.WebMOutputFormat()
              : new mb.MkvOutputFormat();
      const output = new mb.Output({ format, target });
      const { canvas, ctx } = canvas2d(spec.width, spec.height);
      const videoSource = new mb.CanvasSource(canvas, {
        codec: spec.video,
        bitrate: spec.bitrate,
        keyFrameInterval: 2,
      });
      output.addVideoTrack(videoSource, { rotation: spec.rotation ?? 0, frameRate: spec.fps });
      const audioSources = spec.audio.map((a) => {
        const source = new mb.AudioSampleSource({ codec: a.codec, bitrate: a.bitrate });
        output.addAudioTrack(source, {
          languageCode: a.language ?? 'eng',
          ...(a.name ? { name: a.name } : {}),
        });
        return source;
      });
      output.setMetadataTags({
        title: spec.title,
        comment: 'Generated by tests/samples/make-samples.spec.ts',
      });
      await output.start();
      const total = Math.round(spec.fps * spec.seconds);
      for (let f = 0; f < total; f++) {
        drawFrame(ctx, spec.width, spec.height, f / spec.fps, f, total, spec.title);
        await videoSource.add(f / spec.fps, 1 / spec.fps);
      }
      videoSource.close();
      const RATE = 48000;
      for (const [i, source] of audioSources.entries()) {
        const a = spec.audio[i]!;
        await feed(source, synth(spec.seconds, RATE, a.channels, a.variant), RATE, a.channels);
        source.close();
      }
      await output.finalize();
      return toB64(new Uint8Array(target.buffer!));
    }

    function gif(spec: GifSpec) {
      const { ctx } = canvas2d(spec.width, spec.height);
      const encoder = gifenc.GIFEncoder();
      const transparent = spec.kind === 'spinner';
      const format = transparent ? 'rgba4444' : 'rgb565';
      const W = spec.width;
      const H = spec.height;
      for (let f = 0; f < spec.frames; f++) {
        const t = f / spec.frames;
        ctx.clearRect(0, 0, W, H);
        if (spec.kind === 'still') {
          ctx.drawImage(scene(W, H), 0, 0);
        } else if (spec.kind === 'ball') {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(0, 0, W, H);
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 2;
          for (let x = 0; x < W; x += 40) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
            ctx.stroke();
          }
          const r = H * 0.12;
          const x = r + (W - 2 * r) * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
          const y = H - r - Math.abs(Math.sin(t * Math.PI * 4)) * (H - 2 * r) * 0.8;
          ctx.fillStyle = '#334155';
          ctx.beginPath();
          ctx.ellipse(x, H - 6, r * (1 - (H - r - y) / H), 5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `hsl(${(t * 360) | 0}, 85%, 60%)`;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const cx = W / 2;
          const cy = H / 2;
          for (let i = 0; i < 12; i++) {
            const a = ((i + f) % 12) / 12;
            ctx.strokeStyle = `rgba(56,189,248,${0.15 + 0.85 * a})`;
            ctx.lineWidth = W * 0.06;
            ctx.lineCap = 'round';
            const angle = (i / 12) * Math.PI * 2;
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(angle) * W * 0.25, cy + Math.sin(angle) * W * 0.25);
            ctx.lineTo(cx + Math.cos(angle) * W * 0.4, cy + Math.sin(angle) * W * 0.4);
            ctx.stroke();
          }
        }
        const rgba = ctx.getImageData(0, 0, W, H).data;
        const palette = gifenc.quantize(rgba, 256, { format, oneBitAlpha: transparent });
        const index = gifenc.applyPalette(rgba, palette, format);
        const transparentIndex = transparent ? palette.findIndex((p) => p[3] === 0) : -1;
        encoder.writeFrame(index, W, H, {
          palette,
          delay: spec.delay,
          repeat: 0,
          transparent: transparentIndex >= 0,
          transparentIndex: Math.max(0, transparentIndex),
          dispose: transparent ? 2 : -1,
        });
      }
      encoder.finish();
      return toB64(encoder.bytes());
    }

    const lib: Lib = {
      image: (kind, width, height, type, quality) =>
        encode(picture(kind, width, height), type, quality),
      pixels: async (kind, width, height) => {
        const ctx = picture(kind, width, height).getContext('2d')!;
        return toB64(new Uint8Array(ctx.getImageData(0, 0, width, height).data.buffer));
      },
      gif: async (spec) => gif(spec),
      frame: (width, height, t, index, total, type, quality) => {
        const { canvas, ctx } = canvas2d(width, height);
        drawFrame(ctx, width, height, t, index, total, 'Sample sequence');
        return encode(canvas, type, quality);
      },
      audio,
      clip,
      canEncode: async () => ({
        avc: await mb.canEncodeVideo('avc', { width: 1280, height: 720 }),
        hevc: await mb.canEncodeVideo('hevc', { width: 1280, height: 720 }),
        av1: await mb.canEncodeVideo('av1', { width: 640, height: 360 }),
        aac: await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 }),
      }),
    };
    (window as unknown as { __samples: Lib }).__samples = lib;
  });
}

/** A camera-like EXIF block; GPS only when asked, so the strip-by-default policy has something to strip. */
function cameraExif(orientation: number, gps: boolean): Uint8Array {
  const le = true;
  return buildTiff(
    le,
    [
      text(TIFF_TAGS.MAKE, 'Convert Samples'),
      text(TIFF_TAGS.MODEL, 'Synthetic camera'),
      short(le, TIFF_TAGS.ORIENTATION, orientation),
      text(TIFF_TAGS.SOFTWARE, 'make-samples'),
      text(TIFF_TAGS.DATETIME, '2026:09:03 09:30:00'),
    ],
    [
      rational(le, TIFF_TAGS.EXPOSURE_TIME, [[1, 125]]),
      text(TIFF_TAGS.DATETIME_ORIGINAL, '2026:09:03 09:30:00'),
    ],
    gps
      ? [
          bytesEntry(TIFF_TAGS.GPS_VERSION, [2, 3, 0, 0]),
          text(TIFF_TAGS.GPS_LATITUDE_REF, 'N'),
          rational(le, TIFF_TAGS.GPS_LATITUDE, [
            [51, 1],
            [30, 1],
            [2640, 100],
          ]),
          // GPSLongitudeRef and GPSLongitude (0x0003, 0x0004).
          text(0x0003, 'W'),
          rational(le, 0x0004, [
            [0, 1],
            [7, 1],
            [3900, 100],
          ]),
        ]
      : null,
    true
  );
}

/**
 * A real, decodable 8-bit RGB PNG of horizontal colour bands, streamed through deflate so an
 * 81-megapixel picture costs a few hundred kilobytes on disk and no memory to speak of here.
 */
async function bandedPng(
  width: number,
  height: number,
  bands: ReadonlyArray<readonly [number, number, number]>
): Promise<Uint8Array> {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  const crc32 = (...parts: Uint8Array[]) => {
    let c = -1;
    for (const part of parts) for (const b of part) c = table[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const name = Buffer.from(type, 'latin1');
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(name, data));
    return Buffer.concat([length, name, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  const deflate = createDeflate({ level: 9 });
  const parts: Buffer[] = [];
  deflate.on('data', (d: Buffer) => parts.push(d));
  const finished = new Promise<void>((resolve, reject) => {
    deflate.on('end', resolve);
    deflate.on('error', reject);
  });
  const rowsPerBand = Math.ceil(height / bands.length);
  for (const [i, [r, g, b]] of bands.entries()) {
    const line = Buffer.alloc(1 + width * 3); // filter byte 0, then RGB
    for (let x = 0; x < width; x++) {
      line[1 + x * 3] = r;
      line[2 + x * 3] = g;
      line[3 + x * 3] = b;
    }
    const rows = Math.min(rowsPerBand, height - i * rowsPerBand);
    for (let y = 0; y < rows; y++) {
      if (!deflate.write(line)) await new Promise((resolve) => deflate.once('drain', resolve));
    }
  }
  deflate.end();
  await finished;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', Buffer.concat(parts)),
      chunk('IEND', new Uint8Array(0)),
    ])
  );
}

async function convertThroughApp(
  page: Page,
  file: string | { name: string; mimeType: string; buffer: Buffer },
  target: string,
  index: number
): Promise<{ bytes: Uint8Array; handler: string }> {
  await page.getByTestId('file-input').setInputFiles(file);
  const card = row(page, index);
  await expect(card).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
  await choose(card.getByTestId('target-select'), target);
  const inspector = await openInspector(page, card);
  await inspector.getByTestId('convert-button').click();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 300_000 });
  const href = (await card.getByTestId('download-link').getAttribute('href')) ?? '';
  const b64 = await page.evaluate(async (url) => {
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }, href);
  return { bytes: fromB64(b64), handler: (await card.getAttribute('data-handler')) ?? '' };
}

test.describe.configure({ mode: 'serial' });

test('pictures', async ({ page }) => {
  test.setTimeout(600_000);
  await install(page);
  const p3 = buildDisplayP3Profile();
  const jpeg = async (
    name: string,
    width: number,
    height: number,
    quality: number,
    meta: { orientation: number; gps: boolean; p3?: boolean }
  ) => {
    const bytes = fromB64(await call(page, 'image', 'scene', width, height, 'image/jpeg', quality));
    const exif = cameraExif(meta.orientation, meta.gps);
    await save(
      dirs.images,
      name,
      injectJpegMetadata(bytes, { exif, ...(meta.p3 ? { icc: p3 } : {}) }).bytes
    );
  };

  await jpeg('photo-12mp.jpg', 4032, 3024, 0.88, { orientation: 1, gps: false });
  await jpeg('photo-24mp.jpg', 6000, 4000, 0.85, { orientation: 1, gps: false });
  await jpeg('photo-web.jpg', 1600, 1200, 0.85, { orientation: 1, gps: false });
  // Landscape pixels tagged orientation 6: shown as a portrait, rotated 90° clockwise.
  await jpeg('photo-portrait-gps-p3.jpg', 2000, 1500, 0.9, { orientation: 6, gps: true, p3: true });
  await save(
    dirs.images,
    'photo.webp',
    fromB64(await call(page, 'image', 'scene', 2000, 1500, 'image/webp', 0.85))
  );
  await save(
    dirs.images,
    'graphic-1080p.png',
    fromB64(await call(page, 'image', 'graphic', 1920, 1080, 'image/png'))
  );
  const logoPng = fromB64(await call(page, 'image', 'logo', 1024, 1024, 'image/png'));
  await save(dirs.images, 'logo-alpha.png', logoPng);
  await save(
    dirs.images,
    'logo-alpha.webp',
    fromB64(await call(page, 'image', 'logo', 1024, 1024, 'image/webp', 0.9))
  );

  const bmpPixels = fromB64(await call(page, 'pixels', 'scene', 640, 480));
  await save(
    dirs.images,
    'photo-640.bmp',
    encodeBmp({ data: new Uint8ClampedArray(bmpPixels), width: 640, height: 480 })
  );
  const tiffPixels = fromB64(await call(page, 'pixels', 'scene', 512, 384));
  await save(dirs.images, 'photo-512.tif', new Uint8Array(UTIF.encodeImage(tiffPixels, 512, 384)));

  const icoEntries = [];
  for (const size of [16, 32, 48, 256]) {
    icoEntries.push({
      size,
      png: fromB64(await call(page, 'image', 'logo', size, size, 'image/png')),
    });
  }
  await save(dirs.images, 'icon.ico', buildIco(icoEntries));

  await save(
    dirs.images,
    'photo-256-colours.gif',
    fromB64(await call(page, 'gif', { kind: 'still', width: 800, height: 600, frames: 1, delay: 0 }))
  );
  await save(
    dirs.images,
    'bouncing-ball.gif',
    fromB64(await call(page, 'gif', { kind: 'ball', width: 320, height: 240, frames: 60, delay: 50 }))
  );
  await save(
    dirs.images,
    'spinner-transparent.gif',
    fromB64(
      await call(page, 'gif', { kind: 'spinner', width: 160, height: 160, frames: 24, delay: 60 })
    )
  );

  await save(
    dirs.images,
    'illustration.svg',
    `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0a1738"/>
      <stop offset="0.7" stop-color="#3a4d8c"/>
      <stop offset="1" stop-color="#f6c48d"/>
    </linearGradient>
    <radialGradient id="sun">
      <stop offset="0" stop-color="#fff3d0"/>
      <stop offset="1" stop-color="#f59e0b"/>
    </radialGradient>
  </defs>
  <rect width="800" height="600" fill="url(#sky)"/>
  <circle cx="540" cy="330" r="70" fill="url(#sun)"/>
  <polygon points="0,420 140,300 260,380 400,260 540,360 660,300 800,400 800,600 0,600" fill="#2b2b4d"/>
  <polygon points="0,500 120,440 240,480 380,420 520,470 640,430 800,490 800,600 0,600" fill="#060d1c"/>
  <text x="40" y="80" font-family="system-ui, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Vector sample</text>
  <text x="40" y="120" font-family="system-ui, sans-serif" font-size="20" fill="#cbd5e1">Gradients, polygons and text · rasterised on the main thread</text>
</svg>
`
  );
  await save(
    dirs.images,
    'icon-viewbox-only.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#38bdf8"/><path d="M9 7l8 5-8 5z" fill="#ffffff"/></svg>
`
  );

  // Real HEIC files: nothing in a browser can write one, so these come from libheif's test data.
  await mkdir(dirs.images, { recursive: true });
  await copyFile(
    join(fixtures, 'images', 'rainbow-451x461.heic'),
    join(dirs.images, 'heic-opaque.heic')
  );
  await copyFile(
    join(fixtures, 'images', 'with-alpha-512x512.heic'),
    join(dirs.images, 'heic-alpha.heic')
  );

  // Two seconds of the motion scene at 12 fps, as JPEGs (PNGs of these gradients run to 160 KB each).
  for (let i = 0; i < 24; i++) {
    await save(
      dirs.sequence,
      `frame-${String(i + 1).padStart(2, '0')}.jpg`,
      fromB64(await call(page, 'frame', 480, 270, i / 12, i, 24, 'image/jpeg', 0.82))
    );
  }

  await save(
    dirs.edge,
    'png-named-as.jpg',
    fromB64(await call(page, 'image', 'logo', 256, 256, 'image/png'))
  );
  await save(
    dirs.edge,
    '81-megapixels.png',
    await bandedPng(9000, 9000, [
      [15, 23, 42],
      [56, 189, 248],
      [139, 92, 246],
      [244, 114, 182],
      [251, 191, 36],
      [52, 211, 153],
    ])
  );
  await save(
    dirs.edge,
    'not-media.txt',
    'Not a picture, a sound or a clip: the app should say it cannot convert this file.\n'
  );
});

test('sounds', async ({ page }) => {
  test.setTimeout(600_000);
  await install(page);
  const art = await call(page, 'image', 'cover', 600, 600, 'image/jpeg', 0.85);
  await save(dirs.audio, 'cover-art.jpg', fromB64(art));

  const wav = async (spec: AudioSpec) => fromB64(await call(page, 'audio', spec));
  await save(
    dirs.audio,
    'music-tagged.wav',
    await wav({
      container: 'wav',
      codec: 'pcm-s16',
      rate: 44100,
      channels: 2,
      seconds: 8,
      variant: 'music',
      tags: true,
      art,
    })
  );
  await save(
    dirs.audio,
    'music-24bit-48k.wav',
    await wav({
      container: 'wav',
      codec: 'pcm-s24',
      rate: 48000,
      channels: 2,
      seconds: 4,
      variant: 'music',
    })
  );
  await save(
    dirs.audio,
    'voice-mono-22k.wav',
    await wav({
      container: 'wav',
      codec: 'pcm-s16',
      rate: 22050,
      channels: 1,
      seconds: 6,
      variant: 'voice',
    })
  );
  const plain = await wav({
    container: 'wav',
    codec: 'pcm-s16',
    rate: 44100,
    channels: 2,
    seconds: 6,
    variant: 'music',
  });
  await save(dirs.audio, 'music.aiff', wavToAiff(plain).aiff);
  await save(
    dirs.audio,
    'music.m4a',
    await wav({
      container: 'mp4',
      codec: 'aac',
      bitrate: 128_000,
      rate: 44100,
      channels: 2,
      seconds: 24,
      variant: 'music',
      tags: true,
      art,
    })
  );
  await save(
    dirs.audio,
    'music.opus',
    await wav({
      container: 'ogg',
      codec: 'opus',
      bitrate: 96_000,
      rate: 48000,
      channels: 2,
      seconds: 24,
      variant: 'music',
      tags: true,
      art,
    })
  );
});

test('clips', async ({ page }) => {
  test.setTimeout(1_500_000);
  await install(page);
  const can = await call(page, 'canEncode');
  expect(can.avc, 'H.264 encoder needed for the MP4/MOV samples; run in Chrome').toBe(true);
  expect(can.aac, 'AAC encoder needed for the MP4/MOV samples; run in Chrome').toBe(true);
  process.stdout.write(`SAMPLES encoders ${JSON.stringify(can)}\n`);

  const clip = async (name: string, spec: ClipSpec) =>
    save(dirs.video, name, fromB64(await call(page, 'clip', spec)));
  const music = (codec: AudioCodec, bitrate = 128_000) => ({
    codec,
    bitrate,
    channels: 2,
    variant: 'music' as const,
  });

  await clip('clip-720p-h264-aac.mp4', {
    container: 'mp4',
    video: 'avc',
    width: 1280,
    height: 720,
    fps: 30,
    seconds: 10,
    bitrate: 1_500_000,
    audio: [music('aac')],
    title: 'Sample clip · 720p',
  });
  await clip('clip-480p-vp9-opus.webm', {
    container: 'webm',
    video: 'vp9',
    width: 854,
    height: 480,
    fps: 30,
    seconds: 10,
    bitrate: 700_000,
    audio: [music('opus', 96_000)],
    title: 'Sample clip · VP9',
  });
  if (can.av1) {
    await clip('clip-360p-av1.mp4', {
      container: 'mp4',
      video: 'av1',
      width: 640,
      height: 360,
      fps: 24,
      seconds: 5,
      bitrate: 400_000,
      audio: [music('aac', 96_000)],
      title: 'Sample clip · AV1',
    });
  }
  if (can.hevc) {
    await clip('clip-720p-hevc.mp4', {
      container: 'mp4',
      video: 'hevc',
      width: 1280,
      height: 720,
      fps: 30,
      seconds: 5,
      bitrate: 1_200_000,
      audio: [music('aac')],
      title: 'Sample clip · HEVC',
    });
  }
  await clip('clip-rotated-90.mov', {
    container: 'mov',
    video: 'avc',
    width: 1280,
    height: 720,
    fps: 30,
    seconds: 5,
    bitrate: 1_200_000,
    audio: [music('aac')],
    rotation: 90,
    title: 'Sample clip · rotation flag',
  });
  await clip('clip-portrait-9x16.webm', {
    container: 'webm',
    video: 'vp9',
    width: 540,
    height: 960,
    fps: 30,
    seconds: 5,
    bitrate: 700_000,
    audio: [music('opus', 96_000)],
    title: 'Portrait',
  });
  await clip('clip-two-audio-tracks.mkv', {
    container: 'mkv',
    video: 'vp9',
    width: 854,
    height: 480,
    fps: 30,
    seconds: 8,
    bitrate: 700_000,
    audio: [
      { ...music('opus', 96_000), name: 'Music' },
      { codec: 'opus', bitrate: 64_000, channels: 1, variant: 'beeps', name: 'Commentary', language: 'spa' },
    ],
    title: 'Sample clip · two audio tracks',
  });
  await clip('clip-silent.mp4', {
    container: 'mp4',
    video: 'avc',
    width: 854,
    height: 480,
    fps: 30,
    seconds: 5,
    bitrate: 600_000,
    audio: [],
    title: 'Sample clip · no audio',
  });
  await clip('clip-45s-360p.mp4', {
    container: 'mp4',
    video: 'avc',
    width: 640,
    height: 360,
    fps: 24,
    seconds: 45,
    bitrate: 350_000,
    audio: [music('aac', 96_000)],
    title: 'Sample clip · 45 s',
  });
  await clip('clip-tiny-2s.mp4', {
    container: 'mp4',
    video: 'avc',
    width: 320,
    height: 240,
    fps: 15,
    seconds: 2,
    bitrate: 200_000,
    // 64 kbps stereo AAC is refused by the platform encoder; 96 is the floor that works.
    audio: [music('aac', 96_000)],
    title: 'Tiny',
  });
});

test('through the app: MP3, FLAC, AVIF and a legacy AVI', async ({ page }) => {
  test.setTimeout(1_200_000);
  await install(page);
  const longWav = fromB64(
    await call(page, 'audio', {
      container: 'wav',
      codec: 'pcm-s16',
      rate: 44100,
      channels: 2,
      seconds: 24,
      variant: 'music',
      tags: true,
      art: await call(page, 'image', 'cover', 600, 600, 'image/jpeg', 0.85),
    })
  );
  const mp3 = await convertThroughApp(
    page,
    { name: 'music.wav', mimeType: 'audio/wav', buffer: Buffer.from(longWav) },
    'audio/mpeg',
    0
  );
  expect(Buffer.from(mp3.bytes.subarray(0, 3)).toString('latin1')).toBe('ID3');
  await save(dirs.audio, 'music.mp3', mp3.bytes);

  const flac = await convertThroughApp(page, join(dirs.audio, 'music-tagged.wav'), 'audio/flac', 1);
  expect(Buffer.from(flac.bytes.subarray(0, 4)).toString('latin1')).toBe('fLaC');
  await save(dirs.audio, 'music-tagged.flac', flac.bytes);

  const avif = await convertThroughApp(page, join(dirs.images, 'photo-web.jpg'), 'image/avif', 2);
  expect(Buffer.from(avif.bytes.subarray(4, 12)).toString('latin1')).toBe('ftypavif');
  await save(dirs.images, 'photo-web.avif', avif.bytes);

  const avi = await convertThroughApp(
    page,
    join(dirs.video, 'clip-480p-vp9-opus.webm'),
    'video/x-msvideo',
    3
  );
  expect(avi.handler).toBe('ffmpeg-wasm');
  expect(Buffer.from(avi.bytes.subarray(8, 12)).toString('latin1')).toBe('AVI ');
  await save(dirs.video, 'clip-legacy-mpeg4-mp3.avi', avi.bytes);

  // Two more audio containers the browser cannot write itself.
  const ogg = await convertThroughApp(page, join(dirs.audio, 'music-tagged.wav'), 'audio/ogg', 4);
  expect(Buffer.from(ogg.bytes.subarray(0, 4)).toString('latin1')).toBe('OggS');
  await save(dirs.audio, 'music-vorbis.ogg', ogg.bytes);
  const aac = await convertThroughApp(page, join(dirs.audio, 'music-tagged.wav'), 'audio/aac', 5);
  // ADTS frames, with the ID3v2 tag the app keeps in front of them.
  const head = Buffer.from(aac.bytes.subarray(0, 3)).toString('latin1');
  expect(head === 'ID3' || aac.bytes[0] === 0xff, `AAC starts with ${head}`).toBe(true);
  await save(dirs.audio, 'music-raw.aac', aac.bytes);
});

test('read every sample back', async ({ page }) => {
  test.setTimeout(600_000);
  await page.goto('/');
  const lines: string[] = [];
  for (const dir of Object.values(dirs)) {
    for (const name of (await readdir(dir)).sort()) {
      const path = join(dir, name);
      const size = (await stat(path)).size;
      expect(size, name).toBeGreaterThan(0);
      const bytes = new Uint8Array(await readFile(path));
      let detail = '';
      const magic = (offset: number, length: number) =>
        Buffer.from(bytes.subarray(offset, offset + length)).toString('latin1');
      if (/\.(aiff|avi)$/.test(name)) {
        // Formats mediabunny does not read: the app bridges AIFF itself and hands AVI to ffmpeg.
        detail = `${name.endsWith('.aiff') ? 'AIFF' : 'ffmpeg-only'} (${magic(0, 4)} … ${magic(8, 4)})`;
      } else if (/\.(mp4|mov|webm|mkv|wav|m4a|opus|mp3|flac|ogg|aac)$/.test(name)) {
        try {
          const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
          const video = await input.getPrimaryVideoTrack();
          const audio = await input.getAudioTracks();
          const tags = await input.getMetadataTags();
          const duration = await input.computeDuration();
          const parts = [(await input.getFormat()).name, `${duration.toFixed(2)} s`];
          if (video) {
            parts.push(
              `video ${await video.getCodec()} ${video.displayWidth}×${video.displayHeight} rot ${video.rotation}`
            );
          }
          for (const track of audio) {
            parts.push(
              `audio ${await track.getCodec()} ${track.sampleRate} Hz ×${track.numberOfChannels}${track.name ? ` "${track.name}"` : ''}`
            );
          }
          if (tags.title) parts.push(`title "${tags.title}"`);
          if (tags.images?.length) parts.push(`${tags.images.length} picture(s)`);
          detail = parts.join(' | ');
        } catch (error) {
          detail = `mediabunny cannot read it (${(error as Error).message})`;
        }
      } else if (/\.(png|jpg|webp|gif|bmp|ico|avif|svg)$/.test(name) && size < 50_000_000) {
        const probed = await page.evaluate(async (b64) => {
          try {
            const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]);
            const bitmap = await createImageBitmap(blob);
            return `${bitmap.width}×${bitmap.height}`;
          } catch {
            return null;
          }
        }, Buffer.from(bytes).toString('base64'));
        detail = probed ?? 'the browser cannot decode it directly';
      }
      lines.push(`SAMPLE ${name.padEnd(30)} ${String(size).padStart(9)} B  ${detail}`);
    }
  }
  process.stdout.write(`\n${lines.join('\n')}\n`);
});
