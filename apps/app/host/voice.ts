// A voice note for the feed's composer (Shane 11-12): recorded, heard, and sent to the agent as its words, with the
// note kept so the person can play it back in the feed. Where the page has a microphone (Chrome, the web dashboard) it
// records there and posts the file to /host/attach; raea's window has none, so the host records it: on a Mac through
// AVAudioRecorder, driven by a short JXA script (osascript ships with macOS, so nothing to install, and the microphone
// is asked for in raea.app's name: tools/raea-app's Info.plist says why). Hearing it is take.ts's transcribe
// (parakeet-mlx, installed by tools/ensure.sh and its model fetched the first time a note is heard).
import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { freeName } from "./attach.ts"
import { projectDir } from "./projects.ts"
import { transcribe, wavOf } from "./take.ts"

/** What a note was heard as: its words, how long it runs, and its loudness as bars for the waveform. */
export interface Heard {
  text: string
  duration: number
  peaks: number[]
  /** the note's file on this computer: a recording made at a timeline is placed by it (raea docs/timeline.feature TL8b) */
  path: string
}

/** How many bars a note's waveform has. */
export const BARS = 48

// The recorder: records the microphone to a WAV file (mono, 16 kHz, 16-bit: what the note is heard at, and what raea's
// ffmpeg reads; it reads no AAC in .m4a) until a stop file shows up, printing the input
// level (dBFS) about twenty times a second so the composer can draw it as it comes.
const JXA = `ObjC.import("AVFoundation")
ObjC.import("Foundation")
function run(argv) {
  const out = argv[0], stop = argv[1]
  const settings = $.NSDictionary.dictionaryWithObjectsForKeys(
    $([$.NSNumber.numberWithInt(1819304813), $.NSNumber.numberWithDouble(16000), $.NSNumber.numberWithInt(1), $.NSNumber.numberWithInt(16), $.NSNumber.numberWithBool(false), $.NSNumber.numberWithBool(false)]),
    $([$("AVFormatIDKey"), $("AVSampleRateKey"), $("AVNumberOfChannelsKey"), $("AVLinearPCMBitDepthKey"), $("AVLinearPCMIsFloatKey"), $("AVLinearPCMIsBigEndianKey")]))
  const err = Ref()
  const rec = $.AVAudioRecorder.alloc.initWithURLSettingsError($.NSURL.fileURLWithPath(out), settings, err)
  if (!rec || rec.isNil()) throw new Error("no recorder: " + (err[0] && !err[0].isNil() ? err[0].localizedDescription.js : "unknown"))
  rec.meteringEnabled = true
  if (!rec.record) throw new Error("the microphone didn't start (is raea allowed to use it? System Settings > Privacy & Security > Microphone)")
  const fm = $.NSFileManager.defaultManager
  const stdout = $.NSFileHandle.fileHandleWithStandardOutput
  while (!fm.fileExistsAtPath(stop)) {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.05))
    rec.updateMeters
    const line = $(String(rec.averagePowerForChannel(0)) + "\\n").dataUsingEncoding($.NSUTF8StringEncoding)
    stdout.writeData(line)
  }
  rec.stop
}
`

// A test's microphone (RAEA_VOICE_FILE, a 16-bit WAV: the window's test runner sets it, blitz/pw.mjs): the file plays as
// the microphone would, its level twenty times a second and looped, and the note is the file. A host a test starts
// never opens the Mac's own microphone, which would ask for it or record the room.
const FAKE_MIC = `const fs = require("node:fs")
const [src, out, stop] = process.argv.slice(1)
const b = fs.readFileSync(src)
let at = 12, data = b.subarray(44)
while (at + 8 <= b.length) {
  const n = b.readUInt32LE(at + 4)
  if (b.toString("ascii", at, at + 4) === "data") { data = b.subarray(at + 8, at + 8 + n); break }
  at += 8 + n + (n % 2)
}
const count = data.length >> 1, step = 800
let i = 0
const tick = setInterval(() => {
  if (fs.existsSync(stop)) { clearInterval(tick); fs.copyFileSync(src, out); return }
  let sum = 0
  for (let k = 0; k < step && count; k++) { const v = data.readInt16LE(((i + k) % count) * 2) / 32768; sum += v * v }
  i = (i + step) % Math.max(1, count)
  const rms = Math.sqrt(sum / step)
  process.stdout.write((rms > 0 ? 20 * Math.log10(rms) : -160).toFixed(1) + "\\n")
}, 50)`

interface Recording {
  child: ChildProcess
  file: string
  name: string
  stop: string
  started: number
  levels: number[]
  error?: string
  done: Promise<void>
}

const recordings = new Map<string, Recording>()
let seq = 0

/** The JXA recorder's script, written once where osascript can read it. */
function script(): string {
  const f = path.join(tmpdir(), "raea-voice-record.js")
  if (!existsSync(f) || readFileSync(f, "utf8") !== JXA) writeFileSync(f, JXA)
  return f
}

/** Starts recording a note into the project's attachments/: its id, to stop it by. */
export async function startRecording(workspace: string, project: string, dirOf = projectDir): Promise<{ id: string }> {
  const fake = process.env.RAEA_VOICE_FILE
  if (process.platform !== "darwin" && !fake) throw new Error("recording on this machine needs a page with a microphone: open raea in a browser")
  if (!project) throw new Error("which project the note is for")
  const base = await dirOf(workspace, project)
  if (!base) throw new Error(`no folder for ${project}`)
  const dir = path.join(base, "attachments")
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const name = freeName(dir, `voice-${stamp}.wav`)
  const file = path.join(dir, name)
  const id = `v${Date.now().toString(36)}${++seq}`
  const stop = path.join(tmpdir(), `raea-voice-${id}.stop`)
  const child = fake
    ? spawn(process.execPath, ["-e", FAKE_MIC, fake, file, stop], { stdio: ["ignore", "pipe", "pipe"] })
    : spawn("/usr/bin/osascript", ["-l", "JavaScript", script(), file, stop], { stdio: ["ignore", "pipe", "pipe"] })
  const r: Recording = { child, file, name, stop, started: Date.now(), levels: [], done: Promise.resolve() }
  let err = ""
  child.stdout!.setEncoding("utf8")
  let rest = ""
  child.stdout!.on("data", (s: string) => {
    const lines = (rest + s).split("\n")
    rest = lines.pop() ?? ""
    for (const l of lines) {
      const db = Number(l)
      if (Number.isFinite(db)) r.levels.push(level(db))
    }
  })
  child.stderr!.on("data", (s) => (err += s))
  r.done = new Promise((ok) =>
    child.on("close", (code) => {
      if (code) r.error = err.trim().split("\n").pop()?.replace(/^.*Error:\s*/, "") || `the recorder stopped (${code})`
      ok()
    }),
  )
  recordings.set(id, r)
  // a recorder that fails at once (no microphone, refused): say so now rather than at stop
  await Promise.race([r.done, new Promise((ok) => setTimeout(ok, 400))])
  if (r.error) {
    recordings.delete(id)
    rmSync(file, { force: true })
    throw new Error(r.error)
  }
  return { id }
}

/** dBFS as a share of full scale for the waveform: -50 dB and below is silence. */
const level = (db: number) => Math.max(0, Math.min(1, (db + 50) / 50))

/** The levels heard since the last ask, and how long it has run: the composer draws them as they come. */
export function recordingLevels(id: string): { levels: number[]; seconds: number; error?: string } {
  const r = recordings.get(id)
  if (!r) throw new Error("no such recording")
  const levels = r.levels.splice(0)
  return { levels, seconds: (Date.now() - r.started) / 1000, error: r.error }
}

/** Stops the note and closes its file: its name in the project's attachments/. */
export async function stopRecording(id: string): Promise<{ name: string; path: string; seconds: number }> {
  const r = recordings.get(id)
  if (!r) throw new Error("no such recording")
  recordings.delete(id)
  writeFileSync(r.stop, "")
  const killer = setTimeout(() => r.child.kill(), 5000)
  await r.done
  clearTimeout(killer)
  rmSync(r.stop, { force: true })
  if (r.error || !existsSync(r.file)) throw new Error(r.error ?? "the note wasn't written")
  return { name: r.name, path: r.file, seconds: (Date.now() - r.started) / 1000 }
}

/** Stops the note and throws it away. */
export async function cancelRecording(id: string): Promise<{ cancelled: boolean }> {
  const r = recordings.get(id)
  if (!r) return { cancelled: false }
  await stopRecording(id).catch(() => undefined)
  rmSync(r.file, { force: true })
  return { cancelled: true }
}

/** What a note in the project's attachments/ says, how long it runs, and its waveform. */
export async function hear(workspace: string, project: string, name: string, dirOf = projectDir): Promise<Heard> {
  const base = await dirOf(workspace, project)
  const file = base && path.join(base, "attachments", path.basename(name))
  if (!file || !existsSync(file)) throw new Error(`no note ${name} in ${project}`)
  const sentences = await transcribe(file)
  const wav = readFileSync(await wavOf(file))
  const samples = pcm16(wav)
  return { text: sentences.map((s) => s.text).join(" ").replace(/\s+/g, " ").trim(), duration: +(samples.length / 16000).toFixed(2), peaks: peaksOf(samples, BARS), path: file }
}

/** A 16-bit PCM WAV's samples, from its data chunk. */
export function pcm16(wav: Buffer): Int16Array {
  let at = 12
  while (at + 8 <= wav.length) {
    const id = wav.toString("ascii", at, at + 4)
    const size = wav.readUInt32LE(at + 4)
    if (id === "data") {
      const end = Math.min(wav.length, at + 8 + size)
      const bytes = wav.subarray(at + 8, end - ((end - at - 8) % 2))
      return new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
    }
    at += 8 + size + (size % 2)
  }
  return new Int16Array(0)
}

/** The loudest sample in each of `bars` stretches, as shares of the loudest overall (so a quiet note still shows its
 *  shape), each at least a sliver. */
export function peaksOf(samples: Int16Array, bars: number): number[] {
  const out: number[] = []
  const step = samples.length / bars
  for (let b = 0; b < bars; b++) {
    let max = 0
    for (let i = Math.floor(b * step); i < Math.min(samples.length, Math.floor((b + 1) * step)); i++) max = Math.max(max, Math.abs(samples[i]))
    out.push(max)
  }
  const top = Math.max(1, ...out)
  return out.map((v) => +Math.max(0.06, v / top).toFixed(3))
}
