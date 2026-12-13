import { execFile } from "node:child_process"
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { tool } from "./tools.ts"

// Voice ready on a Mac that has never used it (Shane 11-15: "parakeet never downloads for them it should be something
// that downloads and shows its downloading the first time they use voice"). On a clean Mac a note's words need
// parakeet-mlx (tools/ensure.sh: uv, its own Python, the package: about 650 MB, 20 s) and its model (2.3 GB from
// Hugging Face, two minutes and more), and all of it used to happen inside the first note's "hearing", one request
// that said nothing and ran past what the window waits for. Now the first press of the mic sets voice up here, with
// what it's doing and how far it has got read off the disk, and the composer shows it; the note is recorded once
// it's ready.
//
// Setup and hearing are tied to one model (VOICE_MODEL): take.ts hears with it named (--model), and offline once it's
// whole here, so neither a PARAKEET_MODEL in the environment nor a parakeet-mlx of the person's own, with its own
// default, hears with a model setup didn't fetch, and a note is never heard over the network.

/** the model parakeet-mlx 0.5.2 hears with when it's given none (its cli.py) */
export const VOICE_MODEL = "mlx-community/parakeet-tdt-0.6b-v3"
const MODEL_FILES = ["config.json", "model.safetensors"]

export interface VoiceSetup {
  /** idle: not asked yet and not ready; installing: parakeet-mlx; downloading: its model */
  phase: "idle" | "installing" | "downloading" | "ready" | "failed"
  /** bytes so far, and of how many when that's known */
  got?: number
  total?: number
  error?: string
}

const hfHub = (env = process.env) => path.join(env.HF_HUB_CACHE ?? path.join(env.HF_HOME ?? path.join(os.homedir(), ".cache/huggingface"), "hub"))
const modelDir = (env = process.env) => path.join(hfHub(env), `models--${VOICE_MODEL.replace("/", "--")}`)
const toolsCache = (env = process.env) => env.RAEA_TOOLS_CACHE ?? path.join(os.homedir(), ".cache/raea-tools")

/** whether the model is whole in Hugging Face's cache: the snapshot its main names (what hf_hub_download reads with no
 *  network, HF_HUB_OFFLINE) with every file it needs */
export function modelHere(env = process.env): boolean {
  let rev = ""
  try {
    rev = readFileSync(path.join(modelDir(env), "refs/main"), "utf8").trim()
  } catch {
    return false
  }
  return !!rev && MODEL_FILES.every((f) => existsSync(path.join(modelDir(env), "snapshots", rev, f)))
}

/** whether parakeet-mlx is here without installing it: raea's own (ensure.sh marks it .ready), or one on PATH */
export function parakeetHere(env = process.env): boolean {
  if (existsSync(path.join(toolsCache(env), "parakeet-mlx/.ready"))) return true
  return (env.PATH ?? "").split(path.delimiter).some((d) => d && existsSync(path.join(d, "parakeet-mlx")))
}

function bytesIn(dir: string): number {
  let n = 0
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return 0
  }
  for (const name of names) {
    const f = path.join(dir, name)
    try {
      const s = lstatSync(f)
      n += s.isDirectory() ? bytesIn(f) : s.isFile() ? s.size : 0
    } catch {
      // moved while it was read
    }
  }
  return n
}

let state: VoiceSetup = { phase: "idle" }
let running: Promise<void> | undefined

/** How voice setup stands: ready when parakeet-mlx and its model are both here (asked of the disk each time it isn't
 *  running, so voice set up by a note before this run counts). */
export function voiceSetupState(): VoiceSetup {
  if (running) return state
  if (state.phase === "failed") return state
  // a setup that ended ready saw the model itself, with the parakeet-mlx ensure.sh gave it, wherever that came from
  return (state.phase === "ready" || parakeetHere()) && modelHere() ? { phase: "ready" } : { phase: "idle" }
}

/** How the model is fetched: by parakeet-mlx's own Python, or (one whose Python can't be found) by the parakeet-mlx */
type Download = (how: { python?: string; bin: string }) => Promise<void>

/** Voice set up, once: parakeet-mlx installed, then its model fetched. A second ask while it runs waits on the same. It
 *  ends ready only with the model here: anything else is a failure that says why, never "ready" with nothing to hear
 *  with (a parakeet-mlx on PATH used to end there, and the composer waited on "Setting up voice" for good). */
export function setupVoice(o: { fetch?: typeof fetch; install?: () => Promise<string>; download?: Download } = {}): Promise<void> {
  if (running) return running
  if (voiceSetupState().phase === "ready") return Promise.resolve()
  running = run(o)
    .then(() => void (state = { phase: "ready" }))
    .catch((e: Error) => void (state = { phase: "failed", error: e.message }))
    .finally(() => (running = undefined))
  return running
}

async function run(o: { fetch?: typeof fetch; install?: () => Promise<string>; download?: Download }) {
  const cache = toolsCache()
  // parakeet-mlx: what ensure.sh puts in raea's tools cache as it goes (its size isn't known ahead: no end on the bar)
  state = { phase: "installing", got: 0 }
  const before = bytesIn(path.join(cache, "parakeet-mlx")) + bytesIn(path.join(cache, "uv"))
  const tick = setInterval(() => {
    // the most it has had: uv unpacks into its cache and deletes what it unpacked from (a clean home's bar went
    // 1,210 MB, then 691 MB)
    if (state.phase === "installing") state = { phase: "installing", got: Math.max(state.got ?? 0, bytesIn(path.join(cache, "parakeet-mlx")) + bytesIn(path.join(cache, "uv")) - before) }
    else if (state.phase === "downloading") state = { ...state, got: Math.min(state.total ?? Infinity, Math.max(state.got ?? 0, bytesIn(modelDir()) - modelBefore)) }
  }, 500)
  let modelBefore = 0
  try {
    const bin = await (o.install ?? (() => tool("parakeet-mlx")))()
    if (modelHere()) return
    // the model's size from Hugging Face, for a bar with an end; then fetched by parakeet-mlx's own Python, into the
    // cache it reads from
    const total = await sizeOf(o.fetch ?? fetch).catch(() => undefined)
    modelBefore = bytesIn(modelDir())
    state = { phase: "downloading", got: 0, total }
    await (o.download ?? download)({ python: pythonOf(bin), bin })
    if (!modelHere()) throw new Error(`the speech model (${VOICE_MODEL}) didn't arrive`)
  } finally {
    clearInterval(tick)
  }
}

/** the Python a parakeet-mlx runs in: raea's (its .venv beside the wrapper ensure.sh writes), or the one a pip install's
 *  script names on its first line; none for anything else */
export function pythonOf(bin: string): string | undefined {
  const own = path.join(path.dirname(bin), ".venv/bin/python")
  if (existsSync(own)) return own
  let first = ""
  try {
    first = readFileSync(bin, "utf8").slice(0, 400).split("\n")[0]
  } catch {
    return undefined
  }
  const py = /^#!\s*(\S*python[\d.]*)\s*$/.exec(first)?.[1]
  return py && existsSync(py) ? py : undefined
}

/** the model's files' sizes, as Hugging Face lists them (a bar with no end when it doesn't answer in time) */
async function sizeOf(go: typeof fetch): Promise<number | undefined> {
  const r = await go(`https://huggingface.co/api/models/${VOICE_MODEL}?blobs=true`, { signal: AbortSignal.timeout(15_000) })
  if (!r.ok) return undefined
  const m = (await r.json()) as { siblings?: { rfilename: string; size?: number }[] }
  const sizes = (m.siblings ?? []).filter((s) => MODEL_FILES.includes(s.rfilename)).map((s) => s.size ?? 0)
  const n = sizes.reduce((a, b) => a + b, 0)
  return n > 0 ? n : undefined
}

/** the model fetched by huggingface_hub (parakeet-mlx's own dependency) in its Python; with no Python to hand, by the
 *  parakeet-mlx itself hearing half a second of silence with the model named, which fetches it as a first note would */
function download({ python, bin }: { python?: string; bin: string }): Promise<void> {
  const env = { ...process.env, HF_HUB_DISABLE_PROGRESS_BARS: "1", HF_HUB_OFFLINE: "" }
  const why = (e: Error, err: string) => new Error(`the speech model couldn't be fetched: ${err.trim().split("\n").pop() || e.message}`)
  if (python) {
    const code = `from huggingface_hub import hf_hub_download\nfor f in ${JSON.stringify(MODEL_FILES)}: hf_hub_download(${JSON.stringify(VOICE_MODEL)}, f)`
    return new Promise((ok, fail) => execFile(python, ["-c", code], { env, maxBuffer: 1 << 20, timeout: 60 * 60_000 }, (e, _out, err) => (e ? fail(why(e, err)) : ok())))
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-voice-fetch-"))
  const wav = path.join(dir, "silence.wav")
  writeFileSync(wav, silence(0.5))
  return new Promise<void>((ok, fail) =>
    execFile(bin, ["--model", VOICE_MODEL, wav, "--output-format", "json", "--output-dir", dir], { env, maxBuffer: 1 << 20, timeout: 60 * 60_000 }, (e, _out, err) =>
      // what it heard doesn't matter, only that the model came: a parakeet-mlx that fetched it and then couldn't read the
      // silence (no ffmpeg) still set voice up
      e && !modelHere() ? fail(why(e, err)) : ok()),
  ).finally(() => rmSync(dir, { recursive: true, force: true }))
}

/** a 16 kHz mono 16-bit WAV of silence */
function silence(seconds: number): Buffer {
  const n = Math.round(16000 * seconds) * 2
  const b = Buffer.alloc(44 + n)
  b.write("RIFF", 0, "ascii")
  b.writeUInt32LE(36 + n, 4)
  b.write("WAVEfmt ", 8, "ascii")
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(16000, 24)
  b.writeUInt32LE(32000, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write("data", 36, "ascii")
  b.writeUInt32LE(n, 40)
  return b
}
