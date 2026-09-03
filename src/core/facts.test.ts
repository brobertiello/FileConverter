import { describe, expect, it } from 'vitest';
import { METADATA_CAPABLE } from '../handlers/image/shared/metadata';
import {
  IMAGE_METADATA_TARGETS,
  describeProperties,
  toggleToOptions,
  type ImageFacts,
  type MediaFacts,
  type PropertyRow,
} from './facts';

const photo: ImageFacts = {
  kind: 'image',
  alpha: 'absent',
  animated: false,
  exif: true,
  gps: true,
  icc: true,
  thumbnail: true,
  orientation: 6,
};

const png: ImageFacts = {
  kind: 'image',
  alpha: 'present',
  animated: false,
  exif: false,
  gps: false,
  icc: false,
  thumbnail: false,
  orientation: 1,
};

const song: MediaFacts = {
  kind: 'media',
  duration: 61,
  video: null,
  audio: [{ codec: 'mp3', channels: 2, sampleRate: 44100 }],
  otherTracks: 0,
  tags: ['title', 'artist'],
  artwork: 1,
};

const clip: MediaFacts = {
  kind: 'media',
  duration: 2,
  video: { codec: 'avc', width: 320, height: 240, rotation: 90 },
  audio: [{ codec: 'aac', channels: 2, sampleRate: 48000 }],
  otherTracks: 1,
  tags: ['title'],
  artwork: 0,
};

const byId = (rows: PropertyRow[], id: string) => rows.find((row) => row.id === id)!;

describe('describeProperties for images', () => {
  it('mirrors the pipeline constants', () => {
    expect([...IMAGE_METADATA_TARGETS].sort()).toEqual([...METADATA_CAPABLE].sort());
  });

  it('strips EXIF by default, keeps it on request, and gates GPS behind it', () => {
    const strip = describeProperties(photo, { target: 'image/png', options: {}, stripAll: false });
    expect(byId(strip, 'exif').after.state).toBe('removed');
    expect(byId(strip, 'exif').toggle).toMatchObject({
      key: 'metadata',
      on: false,
      disabled: false,
    });
    expect(byId(strip, 'gps').toggle).toMatchObject({ key: 'keepGps', on: false, disabled: true });
    expect(byId(strip, 'icc').after.state).toBe('kept');
    expect(byId(strip, 'orientation').after.state).toBe('changed');
    expect(byId(strip, 'thumbnail').after.state).toBe('removed');

    const keep = describeProperties(photo, {
      target: 'image/png',
      options: { metadata: 'keep' },
      stripAll: false,
    });
    expect(byId(keep, 'exif').after.state).toBe('kept');
    expect(byId(keep, 'gps').after.state).toBe('removed');
    expect(byId(keep, 'gps').toggle).toMatchObject({ on: false, disabled: false });

    const gps = describeProperties(photo, {
      target: 'image/png',
      options: { metadata: 'keep', keepGps: true },
      stripAll: false,
    });
    expect(byId(gps, 'gps').after.state).toBe('kept');
  });

  it('explains what the target cannot hold', () => {
    const rows = describeProperties(png, { target: 'image/jpeg', options: {}, stripAll: false });
    expect(byId(rows, 'alpha').before.state).toBe('present');
    expect(byId(rows, 'alpha').after).toMatchObject({ state: 'removed' });
    expect(byId(rows, 'alpha').after.detail).toContain('white');
    const gif = describeProperties(png, { target: 'image/gif', options: {}, stripAll: false });
    expect(byId(gif, 'alpha').after.state).toBe('changed');
    const bmp = describeProperties(photo, {
      target: 'image/bmp',
      options: { metadata: 'keep' },
      stripAll: false,
    });
    expect(byId(bmp, 'exif').after.state).toBe('removed');
    expect(byId(bmp, 'exif').toggle?.disabled).toBe(true);
    expect(byId(bmp, 'icc').after.state).toBe('changed');
  });

  it('lets the privacy switch win and the profile be dropped', () => {
    const rows = describeProperties(photo, {
      target: 'image/jpeg',
      options: { metadata: 'keep', keepGps: true, keepIcc: false },
      stripAll: true,
    });
    expect(byId(rows, 'exif').after.state).toBe('removed');
    expect(byId(rows, 'exif').toggle?.disabled).toBe(true);
    expect(byId(rows, 'gps').after.state).toBe('removed');
    expect(byId(rows, 'icc').after.state).toBe('changed');
    expect(byId(rows, 'icc').toggle?.on).toBe(false);
  });
});

describe('describeProperties for audio and video', () => {
  it('keeps audio tags and artwork by default and drops them where the target cannot hold them', () => {
    const mp3 = describeProperties(song, { target: 'audio/mpeg', options: {}, stripAll: false });
    expect(byId(mp3, 'tags').after.state).toBe('kept');
    expect(byId(mp3, 'artwork').after.state).toBe('kept');
    expect(byId(mp3, 'tags').toggle).toMatchObject({ key: 'metadata', on: true });
    expect(byId(mp3, 'artwork').toggle).toMatchObject({ key: 'keepArtwork', on: true });

    const strip = describeProperties(song, {
      target: 'audio/mpeg',
      options: { metadata: 'strip' },
      stripAll: false,
    });
    expect(byId(strip, 'tags').after.state).toBe('removed');
    expect(byId(strip, 'artwork').toggle?.disabled).toBe(true);

    const aiff = describeProperties(song, { target: 'audio/aiff', options: {}, stripAll: false });
    expect(byId(aiff, 'tags').after.state).toBe('removed');
    expect(byId(aiff, 'tags').toggle?.disabled).toBe(true);

    const ogg = describeProperties(song, {
      target: 'audio/ogg',
      options: {},
      stripAll: false,
      engine: 'ffmpeg',
    });
    expect(byId(ogg, 'tags').after.state).toBe('kept');
    expect(byId(ogg, 'artwork').after.state).toBe('removed');
    expect(byId(ogg, 'artwork').toggle?.disabled).toBe(true);
  });

  it('describes video targets, audio extraction and GIF', () => {
    const mp4 = describeProperties(clip, { target: 'video/mp4', options: {}, stripAll: false });
    expect(byId(mp4, 'video').after.state).toBe('kept');
    expect(byId(mp4, 'rotation').after.state).toBe('kept');
    expect(byId(mp4, 'subtitles').after.state).toBe('removed');
    expect(byId(mp4, 'tags').after.state).toBe('removed');
    expect(byId(mp4, 'tags').toggle).toMatchObject({ on: false, disabled: false });

    const reencode = describeProperties(clip, {
      target: 'video/webm',
      options: { quality: 0.5 },
      stripAll: false,
    });
    expect(byId(reencode, 'video').after.state).toBe('changed');

    const mp3 = describeProperties(clip, { target: 'audio/mpeg', options: {}, stripAll: false });
    expect(byId(mp3, 'video').after.state).toBe('removed');
    expect(byId(mp3, 'audio').after.state).toBe('kept');

    const gif = describeProperties(clip, {
      target: 'image/gif',
      options: { gifFps: 10 },
      stripAll: false,
    });
    expect(byId(gif, 'video').after.detail).toContain('10 fps');
    expect(byId(gif, 'audio').after.state).toBe('removed');
    expect(byId(gif, 'tags').toggle?.disabled).toBe(true);
  });

  it('returns nothing while probing and unknown-but-togglable rows for uninspectable files', () => {
    expect(describeProperties(null, { target: 'video/mp4', options: {}, stripAll: false })).toEqual(
      []
    );
    const rows = describeProperties(
      { kind: 'none' },
      { target: 'video/mp4', options: {}, stripAll: false }
    );
    expect(rows.map((row) => row.id)).toEqual(['tags']);
    expect(rows[0]!.before.state).toBe('unknown');
    expect(rows[0]!.toggle).toMatchObject({ key: 'metadata', disabled: false });
    const image = describeProperties(
      { kind: 'none' },
      { target: 'image/jpeg', options: {}, stripAll: false }
    );
    expect(image.map((row) => row.id)).toEqual(['alpha', 'exif', 'gps', 'icc']);
  });
});

describe('toggleToOptions', () => {
  it('maps switches onto the options contract per category', () => {
    expect(toggleToOptions('metadata', true, 'image')).toEqual({
      metadata: 'keep',
      keepGps: undefined,
    });
    expect(toggleToOptions('metadata', false, 'image')).toEqual({
      metadata: undefined,
      keepGps: undefined,
    });
    expect(toggleToOptions('metadata', false, 'audio')).toEqual({
      metadata: 'strip',
      keepArtwork: undefined,
    });
    expect(toggleToOptions('metadata', true, 'audio')).toEqual({
      metadata: undefined,
      keepArtwork: undefined,
    });
    expect(toggleToOptions('keepGps', true, 'image')).toEqual({ keepGps: true });
    expect(toggleToOptions('keepIcc', false, 'image')).toEqual({ keepIcc: false });
    expect(toggleToOptions('keepArtwork', false, 'audio')).toEqual({ keepArtwork: false });
  });
});
