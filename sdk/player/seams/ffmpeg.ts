// What the engine asks of FFmpeg, answered by the browser: a file's sound. Footage has its own way in (footage.ts), and what
// writes files isn't in a player.
import { RATE } from "../../edit/cut.ts";
import { opened } from "./media";
import { read } from "./files";

export const sampleBytes = (file: string) => read(file, 0);

/** A file's sound, left and right in turn. One that starts late has silence until then. */
export async function samples(
  file: string,
  { from = 0, seconds = 0 }: { channels?: number; from?: number; seconds?: number } = {},
): Promise<Float32Array> {
  try {
    return await streamed(file, from, seconds);
  } catch (error) {
    // Some browsers report codec support but reject the container's
    // configuration when the first packet arrives. For audio-only sources
    // their native file decoder can still read the recording.
    if (!/\.(flac|ogg|opus|aac|wav|m4a|mp3)$/i.test(file)) throw error;
    const bytes = await read(file, 0);
    const audio = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(bytes.buffer);
    const start = Math.round(from * RATE);
    const frames = seconds ? Math.round(seconds * RATE) : Math.max(0, audio.length - start);
    const pair = new Float32Array(frames * 2);
    for (let c = 0; c < 2; c++) {
      const channel = audio.getChannelData(Math.min(c, audio.numberOfChannels - 1));
      for (let i = 0; i < frames; i++) pair[2 * i + c] = channel[start + i] ?? 0;
    }
    return pair;
  }
}

async function streamed(file: string, from: number, seconds: number) {
  const { audio } = await opened(file);
  if (!audio) return new Float32Array(Math.round(seconds * RATE) * 2);
  if (!audio.decodes) throw new Error(`this browser can't play the sound of ${file}`);
  const parts: { at: number; rate: number; sides: Float32Array[] }[] = [];
  // a codec needs the packet before to get going
  for await (const s of audio.sink.samples(
    Math.max(0, from - 0.1),
    seconds ? from + seconds + 0.05 : undefined,
  )) {
    parts.push({
      at: s.timestamp,
      rate: s.sampleRate,
      sides: [0, Math.min(1, s.numberOfChannels - 1)].map((planeIndex) => {
        const side = new Float32Array(s.numberOfFrames);
        s.copyTo(side, { planeIndex, format: "f32-planar" });
        return side;
      }),
    });
    s.close();
  }
  const last = parts.at(-1);
  if (!last) return new Float32Array(Math.round(seconds * RATE) * 2);
  const { rate } = last,
    long = seconds || last.at + last.sides[0].length / rate - from,
    all = [0, 1].map(() => new Float32Array(Math.ceil(long * rate)));
  for (const p of parts)
    p.sides.forEach((side, c) => {
      const at = Math.round((p.at - from) * rate),
        skip = Math.max(0, -at);
      if (skip < side.length && at + skip < all[c].length)
        all[c].set(side.subarray(skip, all[c].length - at), at + skip);
    });
  const [l, r] = rate === RATE ? all : await resampled(all, rate, Math.round(long * RATE)),
    out = new Float32Array(Math.round(long * RATE) * 2);
  for (let i = 0; i < l.length && i * 2 < out.length; i++) {
    out[i * 2] = l[i];
    out[i * 2 + 1] = r[i];
  }
  return out;
}
async function resampled(sides: Float32Array[], rate: number, length: number) {
  const by = new OfflineAudioContext(2, length, RATE),
    was = by.createBuffer(2, sides[0].length, rate);
  sides.forEach((s, c) => was.copyToChannel(s as Float32Array<ArrayBuffer>, c));
  const source = by.createBufferSource();
  source.buffer = was;
  source.connect(by.destination);
  source.start();
  const done = await by.startRendering();
  return [0, 1].map((c) => done.getChannelData(c));
}

const none = (): never => {
  throw new Error("a player has no FFmpeg");
};
export {
  none as APPLE,
  none as chip,
  none as DEVICE,
  none as ffmpeg,
  none as ffmpegPipe,
  none as fits,
  none as frameTimes,
  none as offChip,
  none as probe,
  none as read,
  none as sized,
};
