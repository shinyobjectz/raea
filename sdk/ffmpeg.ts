// The door: everything raea reads or writes as a file of video, sound or pictures goes through FFmpeg, from here.
import {
  type ChildProcess,
  execFile,
  spawn,
  spawnSync,
  type StdioOptions,
} from "node:child_process";
import { accessSync, constants } from "node:fs";
import { promisify } from "node:util";
import { RATE } from "./edit/cut.ts";

/** The original bytes of an imported file, for custom sample decoders. */
export const sampleBytes = (file: string) => Bun.file(file).bytes();

/** The part of the graphics chip that reads and writes video: on a Mac Apple's own, on Linux an Intel's or AMD's.
 *  RAEA_VIDEO_DEVICE= goes without it. */
export const APPLE = process.platform === "darwin" && process.env.RAEA_VIDEO_DEVICE !== "";
export const DEVICE =
  process.env.RAEA_VIDEO_DEVICE ??
  ["/dev/dri/renderD128"].find((d) => {
    try {
      accessSync(d, constants.R_OK | constants.W_OK);
      return true;
    } catch {}
  });

const BIG = { maxBuffer: 2 ** 31 - 1, encoding: "buffer" as const },
  quiet = (args: string[]) => ["-v", "error", "-y", ...args];

/** Runs it to the end, and gives what it wrote to "-". */
export async function ffmpeg(args: string[], input?: Uint8Array): Promise<Buffer> {
  const run = promisify(execFile)("ffmpeg", quiet(args), BIG);
  run.child.stdin!.on("error", () => {}); // it may have all it wants before the end
  run.child.stdin!.end(input);
  return (await run).stdout;
}
/** The same, with nothing else going on meanwhile. */
export function ffmpegNow(args: string[], input?: Uint8Array): Buffer {
  const { status, stdout, stderr } = spawnSync("ffmpeg", quiet(args), { ...BIG, input });
  if (status !== 0) throw new Error(`${stderr}`.trim() || "FFmpeg stopped");
  return stdout;
}
/** For what's read or written as it goes. */
export const ffmpegPipe = (args: string[], stdio: StdioOptions): ChildProcess =>
  spawn("ffmpeg", args, { stdio });

let writes: string[] | undefined;
/** What writes video on this computer: its graphics chip's own part where that works, or else whatever this FFmpeg has. Being
 *  on the list says nothing of the chip, so each is tried on a few frames. A Mac's chip writes only so many videos at once
 *  for all its programs, and FFmpeg asks for it twice for each: one told it may do with software (`-allow_sw`) gets the chip
 *  the first time and not the second, and writes a video nothing can read. So it's the chip alone for whoever `waits` for
 *  it, as raea's own writer does (frames.cpp), and software for the others. */
export function encoder(waits = false): string[] {
  if (APPLE)
    return ["-c:v", "h264_videotoolbox", waits ? "-allow_sw" : "-require_sw", waits ? "0" : "1"];
  const vaapi = `-vaapi_device ${DEVICE} -vf hwupload -c:v h264_vaapi -g 60`,
    // A render node can belong to a driver with no VAAPI encoder. Probe NVENC and
    // software in that case, just as on machines with no render node.
    all = [
      ...(DEVICE ? [`${vaapi} -low_power 1 -compression_level 7`, vaapi] : []),
      ...[
        ...(process.env.RAEA_VIDEO_DEVICE === "" ? [] : ["h264_nvenc"]),
        "libx264",
        "h264_mf",
        "libopenh264",
      ].map((by) => `-c:v ${by}`),
    ];
  writes ??= all
    .map((line) => line.split(" "))
    .find((line) => {
      try {
        const few = "-f rawvideo -pix_fmt nv12 -s 640x360 -i -".split(" ");
        ffmpegNow([...few, ...line, "-f", "null", "-"], Buffer.alloc(640 * 360 * 6, 128));
        return true;
      } catch {}
    });
  if (writes) return writes;
  throw new Error("this FFmpeg can't write H.264 video: it needs libx264, or Windows' own encoder");
}

/** What a file is. A phone held upright writes its picture on its side, and says so: that's `turned`. */
export type Probed = {
  seconds: number;
  hears: boolean;
  video?: {
    width: number;
    height: number;
    turned: boolean;
    fps: number;
    codec: string;
    format: string;
    range?: string;
    /** how its colours are written, if it says */
    space?: string;
  };
};
/** Whether a chip's video part reads a file: one held as it was filmed, in the kinds it knows. */
export const fits = (v: NonNullable<Probed["video"]>) =>
  !v.turned && v.range !== "pc" && /^yuv420p/.test(v.format) && /^(h264|hevc)$/.test(v.codec);
/** How FFmpeg has it read, if it can. Its frames stay with the chip until `offChip` has made them small, so only what's
 *  wanted is copied out. */
let vaapi: boolean | undefined;
function canRead() {
  if (vaapi !== undefined) return vaapi;
  try {
    ffmpegNow(
      [
        "-init_hw_device",
        `vaapi=va:${DEVICE}`,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "nv12",
        "-s",
        "16x16",
        "-i",
        "-",
        "-f",
        "null",
        "-",
      ],
      Buffer.alloc(384),
    );
    return (vaapi = true);
  } catch {
    return (vaapi = false);
  }
}
export const chip = (v: NonNullable<Probed["video"]>) =>
  DEVICE && fits(v) && canRead()
    ? `-init_hw_device vaapi=va:${DEVICE} -hwaccel vaapi -hwaccel_device va -hwaccel_output_format vaapi`.split(
        " ",
      )
    : undefined;
/** Its frames at this size, still the chip's. */
export const sized = (w: number, h: number) =>
  APPLE ? `scale_vt=w=${w}:h=${h}` : `scale_vaapi=w=${w}:h=${h}:format=nv12`;
export const offChip = (w: number, h: number) => `${sized(w, h)},hwdownload,format=nv12`;
export async function probe(file: string): Promise<Probed> {
  const { stdout } = await promisify(execFile)("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,width,height,pix_fmt,color_range,color_space,avg_frame_rate,duration:stream_side_data=rotation:format=duration",
      "-of",
      "json",
      file,
    ]),
    { streams, format } = JSON.parse(stdout),
    v = streams.find((s: any) => s.codec_type === "video"),
    turn = v?.side_data_list?.find((d: any) => d.rotation !== undefined)?.rotation ?? 0,
    [a, b] = (v?.avg_frame_rate ?? "0/1").split("/").map(Number);
  return {
    seconds: +(v?.duration ?? format.duration),
    hears: streams.some((s: any) => s.codec_type === "audio"),
    ...(v && {
      video: {
        width: turn % 180 ? v.height : v.width,
        height: turn % 180 ? v.width : v.height,
        turned: turn !== 0,
        fps: b ? a / b : 0,
        codec: v.codec_name,
        format: v.pix_fmt,
        range: v.color_range,
        space: v.color_space,
      },
    }),
  };
}

/** When each frame of a video comes up, in seconds from its first. */
export async function frameTimes(file: string): Promise<Float64Array> {
  const { stdout } = await promisify(execFile)(
      "ffprobe",
      `-v error -select_streams v:0 -show_entries packet=pts_time -of csv=p=0`
        .split(" ")
        .concat(file),
      { maxBuffer: 2 ** 30 },
    ),
    at = Float64Array.from(stdout.match(/^-?[\d.]+/gm) ?? [], Number).sort();
  return at.map((t) => t - at[0]);
}

/** A file's sound, its channels in turn. One that starts late has silence until then. */
export async function samples(
  file: string,
  { rate = RATE, channels = 1, from = 0, seconds = 0 } = {},
): Promise<Float32Array> {
  // from a whole second a little before: a seek goes by the picture, and a codec needs the packet before to get going
  const begin = from < 10 ? 0 : Math.floor(from) - 1,
    skip = Math.round((from - begin) * rate) * channels,
    read = ffmpeg([
      ...(begin ? ["-ss", `${begin}`] : []),
      ...(seconds ? ["-t", `${from - begin + seconds + 0.01}`] : []),
      "-i",
      file,
      "-vn",
      "-af",
      "aresample=async=1:first_pts=0",
      "-ac",
      `${channels}`,
      "-ar",
      `${rate}`,
      "-f",
      "f32le",
      "-",
    ]),
    // one with no sound in it has none to give
    b = await read.catch(async (e) => {
      if ((await probe(file)).hears) throw e;
      return Buffer.alloc(0);
    }),
    all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
  return all.subarray(skip, seconds ? skip + Math.round(seconds * rate) * channels : undefined);
}
