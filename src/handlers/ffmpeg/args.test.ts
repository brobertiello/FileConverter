import { describe, expect, it } from 'vitest';
import type { ConversionError } from '../../core/errors';
import type { LegalGate } from '../../core/types';
import { buildFfmpegArgs, crfFor, scaleFilter } from './args';

const OPEN: Record<LegalGate, boolean> = {
  'hevc-encode': true,
  'aac-encode': true,
  'heic-encode': false,
};

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as ConversionError).code;
  }
  return null;
};

describe('buildFfmpegArgs', () => {
  it('re-encodes AVI to a fast-start H.264/AAC MP4 with metadata stripped by default', () => {
    const plan = buildFfmpegArgs('input.avi', 'video/mp4', {}, OPEN);
    expect(plan.outputName).toBe('output.mp4');
    expect(plan.args.join(' ')).toBe(
      '-hide_banner -nostdin -y -i input.avi -map 0:v:0 -map 0:a:0? -sn -dn -map_metadata -1 -c:v libx264 -preset veryfast -crf 24 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart output.mp4'
    );
  });

  it('maps quality to CRF and honours bitrate, size, frame rate, trim and codec choices', () => {
    expect(crfFor(undefined)).toBe(24);
    expect(crfFor(0)).toBe(30);
    expect(crfFor(1)).toBe(17);
    expect(crfFor(0.5)).toBe(24);

    const plan = buildFfmpegArgs(
      'input.avi',
      'video/webm',
      { quality: 0.8, resize: { maxWidth: 640 }, frameRate: 24, trim: { start: 1, end: 3 } },
      OPEN
    );
    const args = plan.args.join(' ');
    expect(args).toContain('-ss 1 -t 2');
    expect(args).toContain('-c:v libvpx -crf 28 -b:v 0');
    expect(plan.warnings.join(' ')).toContain('VP8');
    expect(args).toContain(
      '-vf scale=min(iw\\,640):ih:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2'
    );
    expect(args).toContain('-r 24');
    expect(args).toContain('-c:a libopus -b:a 128k');

    const bitrate = buildFfmpegArgs(
      'in.avi',
      'video/mp4',
      { videoBitrateKbps: 1500, videoCodec: 'hevc' },
      OPEN
    ).args.join(' ');
    expect(bitrate).toContain('-c:v libx265 -preset fast -b:v 1500k -tag:v hvc1');
    expect(bitrate).not.toContain('-crf');
  });

  it('caps decoder and encoder threads when a budget is given', () => {
    const args = buildFfmpegArgs('a.avi', 'video/mp4', {}, OPEN, 2).args.join(' ');
    expect(args).toContain('-y -threads 2 -i a.avi');
    expect(args).toMatch(/-threads 2 output.mp4$/);
    expect(buildFfmpegArgs('a.avi', 'image/gif', {}, OPEN, 1).args.join(' ')).toMatch(
      /-threads 1 output.gif$/
    );
    expect(buildFfmpegArgs('a.wma', 'audio/mpeg', {}, OPEN, 3).args.join(' ')).toMatch(
      /-threads 3 output.mp3$/
    );
    expect(buildFfmpegArgs('a.avi', 'video/mp4', {}, OPEN).args.join(' ')).not.toContain(
      '-threads'
    );
    // libvpx stays single-threaded whatever the budget.
    expect(buildFfmpegArgs('a.avi', 'video/webm', {}, OPEN, 4).args.join(' ')).toMatch(
      /-threads 4 -i a.avi .* -threads 1 output.webm$/
    );
    expect(buildFfmpegArgs('a.avi', 'video/webm', {}, OPEN, 4).args.join(' ')).not.toContain(
      '-row-mt'
    );
  });

  it('builds scale expressions for percent and fit modes', () => {
    expect(scaleFilter({ resize: { scale: 0.5 } })).toBe(
      'scale=trunc(iw*0.5/2)*2:trunc(ih*0.5/2)*2'
    );
    expect(scaleFilter({ resize: { maxHeight: 720 } })).toBe(
      'scale=iw:min(ih\\,720):force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2'
    );
    expect(scaleFilter({})).toBeNull();
  });

  it('writes audio outputs with the right encoders, keeps tags by default, and applies rate/channels', () => {
    const mp3 = buildFfmpegArgs(
      'song.wma',
      'audio/mpeg',
      { sampleRate: 22050, channels: 1, bitrateKbps: 96 },
      OPEN
    );
    expect(mp3.args.join(' ')).toBe(
      '-hide_banner -nostdin -y -i song.wma -map 0:a:0 -vn -sn -dn -map_metadata 0 -c:a libmp3lame -b:a 96k -ar 22050 -ac 1 output.mp3'
    );
    expect(mp3.warnings.join(' ')).toContain('Album art');
    expect(buildFfmpegArgs('a.wma', 'audio/ogg', { quality: 0.7 }, OPEN).args.join(' ')).toContain(
      '-c:a libvorbis -q:a 7'
    );
    expect(
      buildFfmpegArgs('a.wma', 'audio/ogg', { bitrateKbps: 128 }, OPEN).args.join(' ')
    ).toContain('-c:a libvorbis -b:a 128k');
    expect(
      buildFfmpegArgs('a.wma', 'audio/aiff', { pcmFormat: 's24' }, OPEN).args.join(' ')
    ).toContain('-c:a pcm_s24be');
    expect(
      buildFfmpegArgs(
        'a.wma',
        'audio/wav',
        { pcmFormat: 'f32', metadata: 'strip' },
        OPEN
      ).args.join(' ')
    ).toContain('-map_metadata -1 -c:a pcm_f32le');
    expect(buildFfmpegArgs('a.wma', 'audio/aac', {}, OPEN).args.join(' ')).toContain(
      '-c:a aac -b:a 192k -f adts'
    );
  });

  it('builds a palette-optimised GIF with fps, width and length caps', () => {
    const plan = buildFfmpegArgs(
      'clip.avi',
      'image/gif',
      { gifFps: 10, resize: { maxWidth: 320 }, trim: { start: 2 } },
      OPEN
    );
    expect(plan.args.join(' ')).toBe(
      '-hide_banner -nostdin -y -i clip.avi -ss 2 -t 30 -an -vf fps=10,scale=min(iw\\,320):-2:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse -loop 0 output.gif'
    );
    expect(plan.warnings.join(' ')).toContain('capped at 30 seconds');
  });

  it('writes legacy AVI as MPEG-4 part 2 + MP3 unless a codec is chosen', () => {
    const avi = buildFfmpegArgs('a.mov', 'video/x-msvideo', {}, OPEN).args.join(' ');
    expect(avi).toContain('-c:v mpeg4 -q:v 4 -vtag xvid');
    expect(avi).toContain('-c:a libmp3lame -b:a 192k');
    expect(avi).toMatch(/output.avi$/);
    expect(
      buildFfmpegArgs('a.mov', 'video/x-msvideo', { videoCodec: 'avc' }, OPEN).args.join(' ')
    ).toContain('-c:v libx264');
  });

  it('respects the legal gates and refuses what it cannot do', () => {
    expect(
      code(() =>
        buildFfmpegArgs(
          'a.avi',
          'video/mp4',
          { videoCodec: 'hevc' },
          { ...OPEN, 'hevc-encode': false }
        )
      )
    ).toBe('legal-gate-closed');
    expect(
      code(() => buildFfmpegArgs('a.avi', 'audio/mp4', {}, { ...OPEN, 'aac-encode': false }))
    ).toBe('legal-gate-closed');
    expect(code(() => buildFfmpegArgs('a.avi', 'video/mp4', { videoCodec: 'av1' }, OPEN))).toBe(
      'unsupported-here'
    );
    expect(code(() => buildFfmpegArgs('a.avi', 'image/png', {}, OPEN))).toBe('no-handler');
    expect(
      code(() => buildFfmpegArgs('a.avi', 'video/mp4', { trim: { start: 5, end: 2 } }, OPEN))
    ).toBe('unsupported-here');
  });

  it('refuses VP9 (unstable in this build) and encodes WebM as VP8', () => {
    expect(code(() => buildFfmpegArgs('a.avi', 'video/webm', { videoCodec: 'vp9' }, OPEN))).toBe(
      'unsupported-here'
    );
    expect(
      code(() => buildFfmpegArgs('a.avi', 'video/x-matroska', { videoCodec: 'vp9' }, OPEN))
    ).toBe('unsupported-here');
    const explicit = buildFfmpegArgs('a.avi', 'video/webm', { videoCodec: 'vp8' }, OPEN);
    expect(explicit.args.join(' ')).toContain('-c:v libvpx');
    expect(explicit.warnings).toHaveLength(0);
  });
});
