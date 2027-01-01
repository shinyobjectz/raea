// Files of video and sound, taken apart by Mediabunny in the browser and decoded by its own codecs. Only the parts of a file
// that are played are read.
import {
  ADTS,
  AudioSampleSink,
  CustomSource,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  VideoSampleSink,
  WAVE,
  WEBM,
} from "mediabunny";
import { read, size } from "./files";

export type Opened = Awaited<ReturnType<typeof open>>;
async function open(file: string) {
  const input = new Input({
      formats: [MP4, QTFF, WEBM, MATROSKA, WAVE, MP3, OGG, FLAC, ADTS],
      source: new CustomSource({
        getSize: () => size(file),
        read: (from, to) => read(file, from, to),
        maxCacheSize: 32 << 20,
        prefetchProfile: "network",
      }),
    }),
    [picture, sound] = await Promise.all([
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
    ]);
  return {
    video: picture && {
      sink: new VideoSampleSink(picture),
      width: await picture.getDisplayWidth(),
      height: await picture.getDisplayHeight(),
      decodes: await picture.canDecode(),
      space: (await picture.getColorSpace()).matrix,
    },
    audio: sound && { sink: new AudioSampleSink(sound), decodes: await sound.canDecode() },
  };
}
const files = new Map<string, Promise<Opened>>();
export const opened = (file: string) => files.get(file) ?? files.set(file, open(file)).get(file)!;
