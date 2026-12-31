// A film's whole sound, mixed on a thread of its own: it takes most of a second, and the picture goes on meanwhile.
import { type Heard } from "../scene";
import { mix } from "../sound";
import { got } from "./seams/mixed";

type Mixing = { heard: Heard[]; fps: number; frames: number; lufs?: number };
onmessage = async ({ data }: MessageEvent<Mixing | { id: number; sound: Float32Array }>) => {
  if ("id" in data) return got(data.id, data.sound);
  const { heard, fps, frames, lufs } = data;
  try {
    const sides = await mix(heard, fps, frames, lufs);
    postMessage({ sides }, { transfer: sides.map((c) => c.buffer) });
  } catch (e: any) {
    postMessage({ error: `${e.message}` });
  }
};
