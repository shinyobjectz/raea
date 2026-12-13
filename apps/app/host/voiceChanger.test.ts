import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, test } from "vitest"
import { fileOfUrl } from "./colour.ts"
import { changeVoice, RATE } from "./voiceChanger.ts"

// A sound clip's noise reduced and its voice changed (raea docs/timeline.feature TL8d): a file of the project's, made
// once from the clip's own sound.

let dir = "", media = ""
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "raea-voice-"))
  media = path.join(dir, "feed-media")
  mkdirSync(path.join(dir, "attachments"), { recursive: true })
  mkdirSync(media)
  writeFileSync(path.join(dir, "attachments", "take.webm"), "a recording")
  mkdirSync(path.join(dir, "media"))
  writeFileSync(path.join(dir, "media", "line.mp3"), "a line")
  writeFileSync(path.join(media, "film.mp4"), "a film")
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const dirOf = async (w: string, p: string) => (w === "Raea" && p === "p1" ? dir : null)
const ask = (url: string, more: Record<string, unknown>) => ({ workspace: "Raea", project: "p1", url, ...more })
const recording = "/host/attachment?workspace=Raea&project=p1&name=take.webm"

test("a recording's URL is its file in attachments/, by name only", async () => {
  expect(await fileOfUrl(recording, media, dirOf)).toBe(path.join(dir, "attachments", "take.webm"))
  expect(await fileOfUrl("/host/attachment?workspace=Raea&project=p1&name=../media/line.mp3", media, dirOf)).toBeNull()
  expect(await fileOfUrl("/host/attachment?workspace=Raea&project=p1&name=gone.webm", media, dirOf)).toBeNull()
  expect(await fileOfUrl("/host/attachment?workspace=Raea&project=p1&name=", media, dirOf)).toBeNull()
  expect(await fileOfUrl("/host/attachment?workspace=Other&project=p1&name=take.webm", media, dirOf)).toBeNull()
  // through the web's relay to this computer, the same file
  expect(await fileOfUrl(`https://api.raea.io/v1/nodes/n1${recording}`, media, dirOf)).toBe(path.join(dir, "attachments", "take.webm"))
  expect(await fileOfUrl("https://api.raea.io/v1/nodes/n1/media/film.mp4", media, dirOf)).toBe(path.join(media, "film.mp4"))
})

test("the client's voices are the host's", async () => {
  const { VOICES: client } = await import("../src/timeline/voices.ts")
  const { VOICES: host } = await import("./dsp.ts")
  expect(client.map((v) => [v.kind, v.title])).toEqual(host.map((v) => [v.kind, v.title]))
})

test("the sound is worked once into the project's media/voice, by its source and what was done", async () => {
  const read: string[] = []
  const samples = async (file: string, rate: number) => {
    read.push(`${path.basename(file)}@${rate}`)
    return Float32Array.from({ length: RATE / 2 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  }
  const got = await changeVoice(ask(recording, { voice: "chipmunk" }), media, { dirOf, samples })
  expect(got.path).toMatch(/^media\/voice\/take-chipmunk-[0-9a-f]{10}\.wav$/)
  expect(got.file).toBe(path.join(dir, got.path))
  expect(got.seconds).toBeCloseTo(0.5, 6)
  const w = readFileSync(got.file)
  expect(w.toString("latin1", 0, 4)).toBe("RIFF")
  expect(w.readUInt32LE(24)).toBe(RATE)
  // again: the kept file, the sound not read twice
  expect(await changeVoice(ask(recording, { voice: "chipmunk" }), media, { dirOf, samples })).toEqual(got)
  expect(read).toEqual(["take.webm@48000"])
  // another setting is another file
  const both = await changeVoice(ask(recording, { voice: "chipmunk", denoise: true }), media, { dirOf, samples })
  expect(both.path).toMatch(/^media\/voice\/take-clean-chipmunk-[0-9a-f]{10}\.wav$/)
  // the source changed: its copy is made again
  utimesSync(path.join(dir, "attachments", "take.webm"), new Date(), new Date(Date.now() + 5000))
  expect((await changeVoice(ask(recording, { voice: "chipmunk" }), media, { dirOf, samples })).path).not.toBe(got.path)
  expect(read.length).toBe(3)
})

test("each voice's copy is as loud as the line it was made from, short of clipping", async () => {
  const { VOICES } = await import("./dsp.ts")
  // a line said: syllables of 140 Hz and its harmonics with pauses between, over a little hiss
  const line = Float32Array.from({ length: RATE * 2 }, (_, i) => {
    const t = i / RATE
    return ((t % 0.25) < 0.16 ? 0.25 * (Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * 280 * t) + 0.3 * Math.sin(2 * Math.PI * 420 * t)) : 0) + 0.004 * Math.sin(i * 12.9898)
  })
  const db = (a: Float32Array) => 10 * Math.log10(a.reduce((s, v) => s + v * v, 0) / a.length)
  for (const v of VOICES) {
    const got = await changeVoice(ask(recording, { voice: v.kind }), media, { dirOf, samples: async () => line })
    const w = readFileSync(got.file)
    const y = Float32Array.from({ length: (w.length - 44) / 2 }, (_, i) => w.readInt16LE(44 + i * 2) / 32768)
    // (16-bit, so within a tenth of a dB; one that would clip is as loud as it can be without)
    const peak = y.reduce((m, s) => Math.max(m, Math.abs(s)), 0)
    if (peak < 0.98) expect(Math.abs(db(y) - db(line)), v.kind).toBeLessThan(0.1)
    else expect(db(y), v.kind).toBeLessThan(db(line))
    expect(peak, v.kind).toBeLessThanOrEqual(0.99)
  }
})

test("a project's file and the film's own sound are read too", async () => {
  const samples = async () => new Float32Array(RATE / 10)
  expect((await changeVoice(ask("/host/asset?workspace=Raea&project=p1&path=media/line.mp3", { denoise: true }), media, { dirOf, samples })).path).toMatch(/^media\/voice\/line-clean-/)
  expect((await changeVoice(ask("/media/film.mp4", { voice: "robot" }), media, { dirOf, samples })).path).toMatch(/^media\/voice\/film-robot-/)
})

test("a composition's sound is read from its media folder, and its copy kept there under voice/ (TL8d)", async () => {
  mkdirSync(path.join(dir, "films", "media", "audio"), { recursive: true })
  const tsx = path.join(dir, "films", "spot.tsx")
  writeFileSync(tsx, "export default null")
  writeFileSync(path.join(dir, "films", "media", "audio", "line.wav"), "a line")
  const read: string[] = []
  const samples = async (file: string) => (read.push(path.relative(dir, file)), new Float32Array(RATE / 10))
  const got = await changeVoice({ workspace: "Raea", project: "p1", tsx, file: "audio/line.wav", voice: "deep", denoise: true }, media, { dirOf, samples })
  // a path the composition's staticFile takes, the file in its media folder
  expect(got.path).toMatch(/^voice\/line-clean-deep-[0-9a-f]{10}\.wav$/)
  expect(got.file).toBe(path.join(dir, "films", "media", got.path))
  expect(read).toEqual([path.join("films", "media", "audio", "line.wav")])
  // a composition outside the project, or a file outside its media folder, isn't read
  await expect(changeVoice({ workspace: "Raea", project: "p1", tsx: path.join(tmpdir(), "elsewhere.tsx"), file: "audio/line.wav", voice: "deep" }, media, { dirOf, samples })).rejects.toThrow(/isn't a composition of this project/)
  await expect(changeVoice({ workspace: "Raea", project: "p1", tsx, file: "../../attachments/take.webm", voice: "deep" }, media, { dirOf, samples })).rejects.toThrow(/isn't a sound on this Mac/)
  await expect(changeVoice({ workspace: "Raea", project: "p1", tsx, file: "audio/gone.wav", voice: "deep" }, media, { dirOf, samples })).rejects.toThrow(/isn't a sound on this Mac/)
})

test("what can't be done is said, and nothing is made", async () => {
  const samples = async () => new Float32Array(RATE)
  await expect(changeVoice(ask(recording, {}), media, { dirOf, samples })).rejects.toThrow(/nothing to do/)
  await expect(changeVoice(ask(recording, { voice: "goat" }), media, { dirOf, samples })).rejects.toThrow(/isn't one/)
  await expect(changeVoice({ ...ask(recording, { voice: "deep" }), project: "p2" }, media, { dirOf, samples })).rejects.toThrow(/project's folder/)
  await expect(changeVoice(ask("https://example.com/a.mp3", { voice: "deep" }), media, { dirOf, samples })).rejects.toThrow(/isn't a sound/)
  await expect(changeVoice(ask(recording, { voice: "deep" }), media, { dirOf, samples: async () => new Float32Array(0) })).rejects.toThrow(/no sound/)
  await expect(changeVoice(ask(recording, { voice: "deep" }), media, { dirOf, samples: async () => ({ length: 21 * 60 * RATE }) as Float32Array })).rejects.toThrow(/20/)
  expect(existsSync(path.join(dir, "media", "voice"))).toBe(false)
})
