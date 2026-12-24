import { execFile } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { transcribe, type Sentence } from "../take.ts"

// What's said in a file, for its words rows (apps/app/docs/libraries.feature, step 7): parakeet-mlx on a Mac (take.ts, kept per
// file); Whisper base through transformers.js on another desktop or with RAEA_LIBRARY_WORDS=whisper (q8 on the CPU, on
// the 16 kHz sound already decoded); with =groq, the cloud indexer image's, Whisper large-v3 on Groq, the cloud's only
// transcriber (12-06, Shane: one that fails fails the job, with Groq's own words). RAEA_LIBRARY_WORDS=0: no words.

export const WHISPER_ID = "onnx-community/whisper-base"
type Chunk = { timestamp: [number, number | null]; text: string }
type Asr = (audio: Float32Array, o: Record<string, unknown>) => Promise<{ text: string; chunks?: Chunk[] }>

let asr: Promise<Asr> | undefined
function whisper(): Promise<Asr> {
  asr ??= (async () => {
    const tf = await import("@huggingface/transformers")
    tf.env.cacheDir = process.env.RAEA_MODELS ?? path.join(os.homedir(), ".raea/models")
    const threads = Math.max(2, Math.min(6, Math.floor(os.availableParallelism() / 3)))
    return (await tf.pipeline("automatic-speech-recognition", WHISPER_ID, { dtype: "q8", device: "cpu", session_options: { intraOpNumThreads: threads } } as never)) as unknown as Asr
  })().catch((e: Error) => {
    asr = undefined
    throw e
  })
  return asr
}

export const wordsMode = (): "off" | "parakeet" | "whisper" | "groq" => {
  const w = process.env.RAEA_LIBRARY_WORDS
  if (w && !["0", "groq", "whisper", "parakeet"].includes(w)) throw new Error(`RAEA_LIBRARY_WORDS=${w} isn't a words mode: 0, groq, whisper or parakeet`)
  if (w === "0") return "off"
  if (w === "groq" && !groqKey()) throw new Error("RAEA_LIBRARY_WORDS=groq needs GROQ_API_KEY")
  if (w === "groq") return "groq"
  if (w === "whisper" || process.platform !== "darwin") return "whisper"
  return "parakeet"
}

/** Sentences with their times; `sound` is the file's 16 kHz mono samples (Whisper reads those, not the file). */
export async function sentencesOf(file: string, sound: Float32Array | null): Promise<Sentence[]> {
  const mode = wordsMode()
  if (mode === "off") return []
  if (mode === "parakeet") return transcribe(file)
  if (!sound || sound.length < 16000) return []
  if (mode === "groq") return groq(file, sound.length / 16000)
  const out = await (await whisper())(sound, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 })
  const chunks = out.chunks ?? [{ timestamp: [0, sound.length / 16000], text: out.text }]
  return chunks
    .map((c, i) => ({ i, start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? sound.length / 16000, text: c.text.trim(), words: [] }))
    .filter((s) => s.text && !/^\[.*\]$|^\(.*\)$/.test(s.text))
}

const PIECE_S = 600
/** Groq's key; or a pass, where a workspace's own server is heard through a door (RAEA_LIBRARY_WORDS_URL, sdk/cloud/deploy/host/door.ts) */
const groqKey = () => process.env.RAEA_LIBRARY_WORDS_PASS || process.env.GROQ_API_KEY
const GROQ_MODEL = process.env.RAEA_GROQ_WHISPER ?? "whisper-large-v3"
const run = (cmd: string, args: string[]) => new Promise<void>((ok, fail) => execFile(cmd, args, { maxBuffer: 1 << 20 }, (e) => (e ? fail(e) : ok())))

/** one piece heard by Groq; its rate limit and 5xx asked again up to three times, as long as it says to wait */
async function groqPiece(mp3: string): Promise<{ segments?: { start: number; end: number; text: string }[]; text?: string }> {
  for (let n = 0; ; n++) {
    const form = new FormData()
    form.set("model", GROQ_MODEL)
    form.set("response_format", "verbose_json")
    form.set("file", new Blob([readFileSync(mp3)], { type: "audio/mpeg" }), "piece.mp3")
    const r = await fetch(process.env.RAEA_LIBRARY_WORDS_URL || "https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${groqKey()}` }, body: form, signal: AbortSignal.timeout(120_000) })
    if (r.ok) return (await r.json()) as { segments?: { start: number; end: number; text: string }[]; text?: string }
    const said = (await r.text()).slice(0, 300)
    if (![429, 500, 502, 503].includes(r.status) || n === 3) throw new Error(`Groq Whisper said ${r.status}: ${said}`)
    const wait = Math.min(Math.max(Number(r.headers.get("retry-after")) || 0, 2 ** n), 20)
    await new Promise((ok) => setTimeout(ok, wait * 1000))
  }
}

/** what's said, by Whisper large-v3 on Groq: each 10-minute piece of the sound as a 16 kHz mono MP3 */
async function groq(file: string, seconds: number): Promise<Sentence[]> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-words-"))
  try {
    const out: Sentence[] = []
    for (let at = 0; at < seconds; at += PIECE_S) {
      const mp3 = path.join(dir, `p${at}.mp3`)
      await run("ffmpeg", ["-v", "error", "-y", "-ss", String(at), "-t", String(PIECE_S), "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", mp3])
      const b = await groqPiece(mp3)
      const segs = b.segments?.length ? b.segments : b.text ? [{ start: 0, end: Math.min(PIECE_S, seconds - at), text: b.text }] : []
      for (const g of segs) out.push({ i: out.length, start: at + g.start, end: at + g.end, text: g.text.trim(), words: [] })
    }
    return out.filter((x) => x.text && !/^\[.*\]$|^\(.*\)$/.test(x.text))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
