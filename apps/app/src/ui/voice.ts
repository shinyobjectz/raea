// A voice note in the composer (Shane 11-12): press the mic, talk, stop; the note is heard (host/voice.ts, parakeet-mlx
// on this computer) and goes out as its words, with the note itself kept for the feed to play back. A page with a microphone
// (Chrome, the web dashboard) records it itself, as 16 kHz WAV through Web Audio (raea's ffmpeg reads WAV; it doesn't
// read the Opus a MediaRecorder writes), and posts it to the project's attachments/; raea's window has no microphone,
// so there the host records it. Either way the composer sees the level as it comes, for its waveform.
import { useEffect, useRef, useState } from "react"
import { workspaceNameOf } from "@/model/workspace"

/** A note as it's sent: what it said, its file in the project's attachments/, how long it runs and its waveform. */
export interface VoiceNote {
  text: string
  name: string
  duration: number
  peaks: number[]
  /** its file on this computer */
  path?: string
}

export type VoiceState =
  | { kind: "idle" }
  | { kind: "recording"; seconds: number; levels: number[] }
  | { kind: "hearing" }
  /** voice being set up on a Mac that hasn't used it (host/voice-setup.ts): parakeet-mlx installed, then its model
   *  downloaded; bytes so far, and of how many when that's known */
  | { kind: "setup"; phase: "installing" | "downloading"; got?: number; total?: number }
  | { kind: "error"; error: string }

/** How voice setup stands, as the host says it (host/voice-setup.ts VoiceSetup) */
type Setup = { phase: "idle" | "installing" | "downloading" | "ready" | "failed"; got?: number; total?: number; error?: string }

const RATE = 16000

async function host<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/host/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return r.json() as Promise<T>
}

/** Whether this page can record by itself. */
// (the Tauri app's webview has getUserMedia too, but each system's webview asks for the microphone its own way, per
// page address, and the host's port is a new one each start: there the host records, as it did for raea's window)
const pageMic = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined" && !(globalThis as { __TAURI__?: unknown }).__TAURI__

/** One recorder, page or host: start, and stop with its file's name (or cancel). `onLevel` hears each level, 0-1. */
interface Recorder {
  stop(): Promise<string>
  cancel(): void
}

async function pageRecorder(workspace: string, project: string, onLevel: (l: number[]) => void): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const ctx = new AudioContext()
  const source = ctx.createMediaStreamSource(stream)
  // ScriptProcessor is old but everywhere, and a worklet would need a module file of its own
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  proc.onaudioprocess = (e) => {
    const data = new Float32Array(e.inputBuffer.getChannelData(0))
    chunks.push(data)
    let sum = 0
    for (const v of data) sum += v * v
    const db = 20 * Math.log10(Math.sqrt(sum / data.length) || 1e-6)
    onLevel([Math.max(0, Math.min(1, (db + 50) / 50))])
  }
  source.connect(proc)
  proc.connect(ctx.destination)
  const close = () => {
    proc.disconnect()
    source.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
  }
  return {
    async stop() {
      close()
      const wav = toWav(chunks, ctx.sampleRate)
      const name = `voice-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.wav`
      const q = new URLSearchParams({ workspace, project, name })
      const r = await fetch(`/host/attach?${q}`, { method: "POST", body: wav })
      if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
      return ((await r.json()) as { name: string }).name
    },
    cancel: close,
  }
}

/** Float samples at the context's rate as a mono 16-bit WAV at 16 kHz. */
export function toWav(chunks: Float32Array[], rate: number): Blob {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const ratio = rate / RATE
  const n = Math.floor(total / ratio)
  const pcm = new Int16Array(n)
  let ci = 0
  let pos = 0
  for (let i = 0; i < n; i++) {
    // nearest sample; speech at 16 kHz doesn't need better
    const want = Math.floor(i * ratio)
    while (ci < chunks.length && want >= pos + chunks[ci].length) {
      pos += chunks[ci].length
      ci++
    }
    if (ci >= chunks.length) break
    const v = Math.max(-1, Math.min(1, chunks[ci][want - pos]))
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff
  }
  const head = new DataView(new ArrayBuffer(44))
  const str = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)))
  str(0, "RIFF")
  head.setUint32(4, 36 + pcm.byteLength, true)
  str(8, "WAVE")
  str(12, "fmt ")
  head.setUint32(16, 16, true)
  head.setUint16(20, 1, true)
  head.setUint16(22, 1, true)
  head.setUint32(24, RATE, true)
  head.setUint32(28, RATE * 2, true)
  head.setUint16(32, 2, true)
  head.setUint16(34, 16, true)
  str(36, "data")
  head.setUint32(40, pcm.byteLength, true)
  return new Blob([head.buffer, pcm.buffer], { type: "audio/wav" })
}

async function hostRecorder(workspace: string, project: string, onLevel: (l: number[]) => void): Promise<Recorder> {
  const { id } = await host<{ id: string }>({ op: "start", workspace, project })
  let on = true
  const poll = async () => {
    while (on) {
      const r = await host<{ levels: number[] }>({ op: "levels", id }).catch(() => ({ levels: [] }))
      if (on && r.levels.length) onLevel(r.levels)
      await new Promise((ok) => setTimeout(ok, 100))
    }
  }
  void poll()
  return {
    async stop() {
      on = false
      return (await host<{ name: string }>({ op: "stop", id })).name
    },
    cancel() {
      on = false
      void host({ op: "cancel", id }).catch(() => {})
    },
  }
}

/** How many level bars the recording shows as it runs. */
export const LIVE_BARS = 40

/** The composer's voice note for a project: start, stop (then it's heard and handed to `onNote`), cancel. */
export function useVoice(project: string, onNote: (note: VoiceNote) => void, o: { /** a recording with no words in it is still one (a timeline's: a sound, a hum) */ quiet?: boolean } = {}) {
  const [state, setState] = useState<VoiceState>({ kind: "idle" })
  const rec = useRef<Recorder | null>(null)
  const started = useRef(0)
  const levels = useRef<number[]>([])
  const tick = useRef<number | undefined>(undefined)
  useEffect(() => () => (rec.current?.cancel(), window.clearInterval(tick.current)), [])
  const workspace = workspaceNameOf(project)
  const onLevel = (l: number[]) => {
    levels.current = [...levels.current, ...l].slice(-LIVE_BARS * 3)
  }
  // set while the first press waits on voice setup: cancel stops the wait (the download goes on)
  const waiting = useRef(false)
  const start = async () => {
    if (state.kind === "recording" || state.kind === "hearing" || state.kind === "setup") return
    // the first time on this Mac: parakeet-mlx and its model fetched first, with how far it has got shown (Shane
    // 11-15: "it should be something that downloads and shows its downloading the first time they use voice"), then
    // the note is recorded. A host from before setup answers "no voice op": as before
    let s = await host<Setup>({ op: "setup-state" }).catch(() => ({ phase: "ready" }) as Setup)
    if (s.phase !== "ready") {
      waiting.current = true
      s = await host<Setup>({ op: "setup" }).catch((e: Error) => ({ phase: "failed", error: e.message }) as Setup)
      while (s.phase !== "ready") {
        if (!waiting.current) return
        if (s.phase === "failed") return (waiting.current = false), setState({ kind: "error", error: `Voice couldn't be set up: ${s.error ?? "it stopped"}` })
        // neither running nor ready (it ended and the model went, or a host restarted under it): asked again, rather than
        // waiting on a setup that isn't running
        if (s.phase === "idle") s = await host<Setup>({ op: "setup" }).catch((e: Error) => ({ phase: "failed", error: e.message }) as Setup)
        setState({ kind: "setup", phase: s.phase === "downloading" ? "downloading" : "installing", got: s.got, total: s.total })
        await new Promise((r) => setTimeout(r, 500))
        s = await host<Setup>({ op: "setup-state" }).catch((e: Error) => ({ phase: "failed", error: e.message }) as Setup)
      }
      if (!waiting.current) return
      waiting.current = false
    }
    levels.current = []
    setState({ kind: "recording", seconds: 0, levels: [] })
    try {
      rec.current = pageMic() ? await pageRecorder(workspace, project, onLevel) : await hostRecorder(workspace, project, onLevel)
    } catch (e) {
      rec.current = null
      return setState({ kind: "error", error: micError(e as Error) })
    }
    started.current = Date.now()
    tick.current = window.setInterval(() => setState({ kind: "recording", seconds: (Date.now() - started.current) / 1000, levels: bars(levels.current) }), 100)
  }
  const stop = async () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    window.clearInterval(tick.current)
    setState({ kind: "hearing" })
    try {
      const name = await r.stop()
      const heard = await host<{ text: string; duration: number; peaks: number[]; path?: string }>({ op: "hear", workspace, project, name })
      if (!heard.text && !o.quiet) return setState({ kind: "error", error: "Nothing was heard in that note. Try again a little closer to the mic." })
      setState({ kind: "idle" })
      onNote({ ...heard, name })
    } catch (e) {
      setState({ kind: "error", error: (e as Error).message })
    }
  }
  const cancel = () => {
    waiting.current = false
    rec.current?.cancel()
    rec.current = null
    window.clearInterval(tick.current)
    setState({ kind: "idle" })
  }
  return { state, start, stop, cancel, dismiss: () => setState({ kind: "idle" }) }
}

/** The last few levels, smoothed into the bars a recording shows. */
function bars(levels: number[]): number[] {
  const per = Math.max(1, Math.floor(levels.length / LIVE_BARS))
  const out: number[] = []
  for (let i = Math.max(0, levels.length - LIVE_BARS * per); i < levels.length; i += per) out.push(Math.max(...levels.slice(i, i + per)))
  return out.slice(-LIVE_BARS)
}

const micError = (e: Error) =>
  /NotAllowed|Permission|denied/i.test(e.name + e.message) ? "raea isn't allowed to use the microphone. Allow it in System Settings → Privacy & Security → Microphone, then try again." : e.message
