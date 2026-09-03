import {
  ALL_FORMATS,
  BlobSource,
  Input,
  type AudioCodec,
  type InputAudioTrack,
  type InputVideoTrack,
  type Rotation,
  type VideoCodec,
} from 'mediabunny';
import { ConversionError } from '../../../core/errors';

export interface VideoTrackInfo {
  codec: VideoCodec | null;
  /** Stored frame size in square pixels, before the rotation flag is applied. */
  width: number;
  height: number;
  rotation: Rotation;
  canDecode: boolean;
}

export interface AudioTrackInfo {
  codec: AudioCodec | null;
  channels: number;
  sampleRate: number;
  canDecode: boolean;
}

export interface MediaInfo {
  /** Seconds. */
  duration: number;
  video: VideoTrackInfo | null;
  audio: AudioTrackInfo[];
}

export async function openInput(blob: Blob): Promise<Input> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    await input.getFormat();
  } catch (error) {
    throw new ConversionError(
      'decode-failed',
      'This file could not be read as a media container. It may be corrupt or use an unsupported container.',
      error instanceof Error ? error.message : String(error)
    );
  }
  return input;
}

async function describeVideo(track: InputVideoTrack): Promise<VideoTrackInfo> {
  const codec = await track.getCodec();
  // mediabunny's display size is what the viewer sees, i.e. after rotation; store the frame size.
  const rotation = track.rotation;
  const swapped = rotation === 90 || rotation === 270;
  return {
    codec,
    width: swapped ? track.displayHeight : track.displayWidth,
    height: swapped ? track.displayWidth : track.displayHeight,
    rotation,
    canDecode: codec !== null && (await track.canDecode()),
  };
}

async function describeAudio(track: InputAudioTrack): Promise<AudioTrackInfo> {
  const codec = await track.getCodec();
  return {
    codec,
    channels: track.numberOfChannels,
    sampleRate: track.sampleRate,
    canDecode: codec !== null && (await track.canDecode()),
  };
}

/** Cheap survey of the container: codecs, sizes, rotation, decodability, duration. */
export async function inspectMedia(input: Input): Promise<MediaInfo> {
  const videoTrack = await input.getPrimaryVideoTrack();
  const audioTracks = await input.getAudioTracks();
  const [video, audio, duration] = await Promise.all([
    videoTrack ? describeVideo(videoTrack) : Promise.resolve(null),
    Promise.all(audioTracks.map(describeAudio)),
    input.computeDuration(),
  ]);
  return { duration, video, audio };
}
