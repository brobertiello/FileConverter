import { isLikelyMobile } from '../config/limits';
import type { PreflightDevice } from './preflight';

/**
 * What the browser will say about the machine, for the capabilities page. Everything here is
 * read locally and stays on the page; nothing is sent anywhere (there is nowhere to send it).
 * Browsers deliberately round or hide some of these, so every field can be null.
 */

export interface DeviceStats {
  /** Logical CPU cores as reported (Safari caps this). */
  cores: number | null;
  /** Approximate RAM in GB (Chromium only, rounded to 0.25/0.5/1/2/4/8). */
  memoryGb: number | null;
  platform: string;
  mobile: boolean;
  /** GPU renderer string when the browser exposes it. */
  gpu: string | null;
  isolated: boolean;
  /** Storage quota available to this origin (OPFS and caches), in GB. */
  storageQuotaGb: number | null;
  storageUsedMb: number | null;
  /** Estimated downlink in Mbps (Chromium's Network Information API). */
  downlinkMbps: number | null;
  screen: { width: number; height: number; dpr: number };
}

interface NavigatorExtras {
  deviceMemory?: number;
  userAgentData?: { platform?: string; mobile?: boolean };
  connection?: { downlink?: number };
}

function gpuRenderer(): string | null {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ??
      canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return null;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug
      ? (gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) as string)
      : (gl.getParameter(gl.RENDERER) as string);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return renderer ? String(renderer) : null;
  } catch {
    return null;
  }
}

function platformName(nav: Navigator & NavigatorExtras): string {
  const hinted = nav.userAgentData?.platform;
  if (hinted) return hinted;
  const ua = nav.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'unknown';
}

/** The three facts the pre-flight checks need, read synchronously: no GPU, no storage query. */
export function quickDevice(): PreflightDevice {
  const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & NavigatorExtras);
  return {
    memoryGb: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
    mobile: nav ? (nav.userAgentData?.mobile ?? isLikelyMobile(nav.userAgent)) : false,
    isolated: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
  };
}

export async function describeDevice(): Promise<DeviceStats> {
  const nav = navigator as Navigator & NavigatorExtras;
  let storageQuotaGb: number | null = null;
  let storageUsedMb: number | null = null;
  try {
    const estimate = await nav.storage?.estimate?.();
    if (estimate?.quota) storageQuotaGb = estimate.quota / 1024 ** 3;
    if (estimate?.usage !== undefined) storageUsedMb = estimate.usage / 1024 ** 2;
  } catch {
    // Storage estimates are optional.
  }
  return {
    cores: nav.hardwareConcurrency || null,
    memoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    platform: platformName(nav),
    mobile: nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent),
    gpu: gpuRenderer(),
    isolated: typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated,
    storageQuotaGb,
    storageUsedMb,
    downlinkMbps: typeof nav.connection?.downlink === 'number' ? nav.connection.downlink : null,
    screen: {
      width: window.screen.width,
      height: window.screen.height,
      dpr: window.devicePixelRatio,
    },
  };
}
