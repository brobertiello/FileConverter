/**
 * The explanations behind every "i" on the page. Written for the person using the converter,
 * not for whoever maintains it: what the control does for them, and why a limit is there. Two
 * or three short sentences each; keep the wording consistent across places.
 */
export const HELP = {
  experimental:
    'Turns on the conversions we are still refining: contact sheets, waveform and spectrogram pictures, and turning a set of photos into a video. They work, but their options may still change. Your choice is remembered on this device.',
  stripAll:
    'Removes camera details, location, tags and album art from every file you convert, whatever each file’s own switches say. Photos still come out the right way up.',
  properties:
    'Left: what your file contains. Right: what the converted file will contain with the chosen format and switches. Flip a switch to keep or drop an item for this file; the eye shows you the details.',
  formats:
    'Pick a format to see every format it can become here. The coloured dot shows how the conversion is done: copied without re-encoding, by your browser’s own codecs, by a codec built into this page, or by the ffmpeg fallback.',
  measure:
    'Runs a short test conversion on this device, a few seconds of video and one large picture, to estimate how long real conversions will take. Nothing is uploaded.',
  targetExperimental:
    'This conversion is still being refined. It works end to end, but its options and its output may change.',
  convertAll: 'Converts every file that is ready, several at a time.',
  memory:
    'How much memory this tab is using right now, converters included, against what the browser allows it. A conversion that needs more than that fails, so keep an eye on it with large files. Chrome reports this; other browsers do not.',
  plan: 'How this file will be converted: copied into the new container as it is, re-encoded by your browser’s own codecs, by a codec built into this page, or by the ffmpeg fallback. The limits are checked here first, so a file that cannot be converted says so before you start.',
  combineImages:
    'Turns the ticked images into one job that becomes a timelapse, a slideshow or an animated GIF. Tick two or more first. The single images leave the list; add them again to convert them one by one.',
  downloadAll: 'One ZIP with every finished file, built right here in your browser.',

  group: {
    video:
      'Leave everything as it is and the video and audio are copied into the new container untouched: fast, with no loss of quality. Change anything here and the video is re-encoded.',
    videoDrawn:
      'This video is created from scratch, so there is no original stream to copy. The codec and quality always apply.',
    animation:
      'Every frame keeps the timing the GIF gives it. Repeating helps with sites that want a few seconds of video. Frames with no timing of their own are shown for a tenth of a second, as browsers do.',
    still:
      'A single picture shown for the whole length of the audio. Cover art comes from the file itself; a picture you choose stays on this device.',
    frame:
      'Saves one frame from the chosen moment as a picture. A contact sheet lays out several evenly spaced frames instead.',
    sequence:
      'Your images are put in order, fitted to one frame size and played back to back. A timelapse shows each for a single frame; a slideshow holds each for a few seconds.',
    audioPicture:
      'Draws the sound as a picture, entirely on this device. Long recordings work just as well as short ones.',
    image:
      'Quality and effort control the encoder. Resizing keeps the proportions and never enlarges.',
    audio:
      'Bitrate applies to compressed formats only. Sample rate and channels stay as they are unless you change them.',
    gif: 'GIF files grow very quickly, so they are limited to 30 seconds and 720 pixels wide. Fewer frames per second means a smaller file.',
  },

  field: {
    codec:
      'The default is the first codec this browser can produce that the chosen format accepts. H.264 plays everywhere; AV1 makes the smallest files but needs newer players.',
    reencode:
      'Off: the video is copied untouched. On: it is decoded and encoded again, so you can change quality, size and frame rate.',
    quality:
      'Higher means a sharper picture and a larger file. 70 is a good balance; 100 is close to lossless and very large.',
    bitrate:
      'Sets the video bitrate directly, in kilobits per second, instead of the quality slider.',
    frameRate: 'Drops frames to stay under this rate. Leave it empty to keep the original rate.',
    trim: 'Seconds from the start of the file. When the video is copied rather than re-encoded, the cut lands on the nearest earlier keyframe, so it may start slightly early.',
    resize:
      'Fit within a box or scale by a percentage. The proportions are always kept and nothing is enlarged.',
    background:
      'The colour that fills transparent areas, because this format cannot store transparency.',
    effort: 'More effort means a smaller file at the same quality, at the cost of time.',
    lossless: 'Keeps every pixel exactly as it is. The quality slider no longer applies.',
    repeat:
      'Once keeps the GIF’s own length. Repeating until a minimum length suits sites that reject very short clips.',
    stillSource:
      'Cover art is taken from the file itself. A picture of your choice is read on this device and never uploaded.',
    fit: 'Fit shows the whole picture with bars in the background colour. Fill crops the edges. The blurred copy fills the frame behind the whole picture.',
    framePreset: 'The size of the video frame. The presets match what video sites expect.',
    titleOverlay: 'Writes the title and artist stored in the file onto the picture.',
    frameTime: 'The moment to take the frame from. Past the end, the last frame is used.',
    frameMode: 'One frame, or a sheet of several evenly spaced frames with the time under each.',
    keyframesOnly:
      'Keyframes can be grabbed instantly; exact moments take longer but are spaced evenly.',
    sequenceOrder:
      'Name order counts numbers naturally, so IMG_2 comes before IMG_10. Capture time comes from the photos themselves; images without one fall back to name order.',
    sequenceMode:
      'Timelapse: one frame per image at the chosen rate. Slideshow: each image held for a number of seconds, with an optional dissolve between them.',
    pictureKind:
      'A waveform draws loudness over time. A spectrogram draws pitch over time, brighter where louder.',
    imageSize:
      'The size of the picture in pixels. Each column of pixels stands for a slice of time.',
    channels: 'Mixed draws one shape for all channels. Stacked gives each channel its own lane.',
    normalize:
      'Stretches the loudest moment to the full height, so quiet recordings are still readable.',
    window:
      'Larger windows show pitch more precisely; smaller ones show timing more precisely. 2048 suits most music and speech.',
    colorMap: 'The colours used from quiet (dark) to loud (bright).',
    logFrequency:
      'Gives more room to the low notes the ear cares about. Off gives an evenly spaced axis.',
    audioBitrate:
      'Higher means better sound and a larger file. 192 kbps is hard to tell from the original for most music.',
    sampleRate:
      'Keep the original rate unless a player needs a specific one. MP3 supports only a fixed set of rates.',
    pcm: 'Bits per sample for WAV and AIFF. 16-bit is CD quality; 24-bit and float keep more headroom for editing.',
    icoSizes:
      'The pixel sizes included in the icon. Windows uses 16, 32 and 48; 256 covers high-resolution displays.',
    rasterWidth: 'The width in pixels to draw the SVG at. The height follows the proportions.',
    fileName:
      'The name the result is saved under. The extension follows the format you pick. Characters a file system refuses are dropped; empty means the original name.',
  },
} as const;
