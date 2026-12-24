import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"

// EmbeddingGemma 2 on this device (apps/app/docs/libraries.feature, "Embeddings"): text, images, video and audio into one
// 768-d space, through transformers.js on onnxruntime-node, q8 weights (cosine 0.9997 to fp32 per the model card;
// measured on this computer 11-04: a query ~20 ms, 11 s of audio 0.37 s, 10 frames of video ~5 s, 3.3 GB at peak). The
// weights download once on first use into ~/.raea/models (850 MB), never bundled. Text gets the model's own task
// prefixes; media gets none. Vectors come back normalized.

export const MODEL_ID = "onnx-community/embeddinggemma-2-ONNX"
export const MODEL = "embeddinggemma-2@768"
export const DIMS = 768

/** A query: what the person typed into search. */
export const asQuery = (q: string) => `task: search result | query: ${q}`
/** A document: a segment's words, with the file's name as its title. */
export const asDocument = (text: string, title = "none") => `title: ${title.replace(/\|/g, "/") || "none"} | text: ${text}`

type TF = typeof import("@huggingface/transformers")
type Model = { (inputs: unknown): Promise<{ sentence_embedding: { tolist(): number[][] } }> }
type Processor = { (...inputs: unknown[]): Promise<unknown> }

let loading: Promise<{ tf: TF; model: Model; processor: Processor }> | undefined
let state: { phase: "idle" | "loading" | "ready" | "failed"; error?: string } = { phase: "idle" }

export const modelState = () => state

const cacheDir = () => process.env.RAEA_MODELS ?? path.join(os.homedir(), ".raea/models")
/** Whether the weights are on this machine already, so loading them is seconds, not a download. */
export const modelCached = () => existsSync(path.join(cacheDir(), MODEL_ID, "onnx"))

function load() {
  loading ??= (async () => {
    state = { phase: "loading" }
    const tf = await import("@huggingface/transformers")
    tf.env.cacheDir = cacheDir()
    // leave cores for everything else on the machine: indexing is background work
    const threads = Number(process.env.RAEA_LIBRARY_THREADS) || Math.max(2, Math.min(6, Math.floor(os.availableParallelism() / 3)))
    const processor = (await tf.AutoProcessor.from_pretrained(MODEL_ID)) as unknown as Processor
    const device = process.env.RAEA_LIBRARY_DEVICE ?? "cpu"
    const dtype = process.env.RAEA_LIBRARY_DTYPE ?? "q8"
    const model = (await tf.AutoModel.from_pretrained(MODEL_ID, { dtype, device, session_options: { intraOpNumThreads: threads } } as never)) as unknown as Model
    state = { phase: "ready" }
    return { tf, model, processor }
  })().catch((e: Error) => {
    state = { phase: "failed", error: e.message }
    loading = undefined
    throw e
  })
  return loading
}

async function run(...inputs: unknown[]): Promise<number[][]> {
  const { model, processor } = await load()
  return (await model(await processor(...inputs))).sentence_embedding.tolist()
}

/** Texts, already prefixed (asQuery, asDocument). */
export const texts = (t: string[]) => run(t)

/** Still images by file path, one vector each. */
export async function images(files: string[]): Promise<number[][]> {
  const { tf } = await load()
  const imgs = await Promise.all(files.map((f) => tf.RawImage.read(f)))
  return run(null, imgs.map((i) => [i]))
}

/** One video from its frames (1 a second, at most 32 used by the model), as one vector. */
export async function video(frames: string[], seconds: number): Promise<number[]> {
  const { tf } = await load()
  const imgs = await Promise.all(frames.map((f) => tf.RawImage.read(f)))
  return (await run(null, null, null, new tf.RawVideo(imgs, seconds)))[0]
}

/** Sound, mono 16 kHz samples, as one vector. */
export const audio = async (pcm16k: Float32Array) => (await run(null, null, pcm16k))[0]

/** A thumbnail: `src` scaled to `width` px across, written as WebP (or by `out`'s extension). */
/** A poster `width` wide; gives the source's own size (an image's width and height come from here). */
export async function thumbnail(src: string, out: string, width: number): Promise<{ width: number; height: number }> {
  const { tf } = await load()
  const img = await tf.RawImage.read(src)
  const h = Math.max(1, Math.round((img.height * width) / img.width))
  const small = await img.resize(width, h)
  await small.save(out)
  return { width: img.width, height: img.height }
}

/** A sound's poster: its waveform, light on dark, `width` × width/3.5, as WebP. */
export async function waveform(pcm: Float32Array, out: string, width: number): Promise<void> {
  const { tf } = await load()
  const h = Math.round(width / 3.5)
  const px = new Uint8ClampedArray(width * h * 3).fill(18)
  const per = Math.max(1, Math.floor(pcm.length / width))
  let top = 1e-6
  const peaks = Array.from({ length: width }, (_, x) => {
    let m = 0
    for (let i = x * per; i < Math.min(pcm.length, (x + 1) * per); i++) m = Math.max(m, Math.abs(pcm[i]))
    top = Math.max(top, m)
    return m
  })
  peaks.forEach((p, x) => {
    const half = Math.max(1, Math.round(((p / top) * (h - 8)) / 2))
    for (let y = h / 2 - half; y < h / 2 + half; y++) px.fill(170, (Math.floor(y) * width + x) * 3, (Math.floor(y) * width + x) * 3 + 3)
  })
  await new tf.RawImage(px, width, h, 3).save(out)
}

/** f16 little-endian, base64: the fragment's form. */
export function f16(v: number[]): string {
  const b = Buffer.alloc(v.length * 2)
  const f = new Float32Array(1), u = new Uint32Array(f.buffer)
  v.forEach((x, i) => {
    f[0] = x
    const bits = u[0], s = (bits >>> 16) & 0x8000, e = ((bits >>> 23) & 0xff) - 127 + 15, m = bits & 0x7fffff
    let h: number
    if (e <= 0) h = e < -10 ? s : s | ((m | 0x800000) >> (1 - e + 13))
    else if (e >= 31) h = s | 0x7c00
    else h = s | (e << 10) | (m >> 13)
    b.writeUInt16LE(h, i * 2)
  })
  return b.toString("base64")
}

export const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0)
