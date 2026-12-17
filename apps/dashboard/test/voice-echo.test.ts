// Ideate's voice hearing itself (board-simple voicelive.js; Shane 11-28: "the ideation voice chat keeps interrupting
// itself"): its own words coming back through the microphone are no barge-in and no turn of the person's; the
// person's own words still are, even when they're made of the agent's words.
import { afterEach, expect, test } from "bun:test"
import { echoOf, isBargeIn, isEcho, theirsOf, voice, wordsOf } from "../voicelive.js"

const SAID = wordsOf("Do you want the warm look, or the cool one? I can also try it at night.")

test("its own sentence heard back, misheard here and there, is an echo; an answer in its words isn't", () => {
  expect(isEcho("do you want the warm look or the cool one", SAID)).toBe(true)
  expect(isEcho("you want the warm book or the cool", SAID)).toBe(true) // one word misheard
  expect(isEcho("I can also try it at night", SAID)).toBe(true)
  expect(isEcho("the warm one", SAID)).toBe(false) // their answer, its words in a new order
  expect(isEcho("try the cool one at night", SAID)).toBe(false)
  expect(isEcho("yes", SAID)).toBe(false)
  expect(isEcho("let's go with something brighter", SAID)).toBe(false)
  expect(echoOf("Warm, LOOK!", SAID)).toMatchObject({ words: 2, theirs: 0, pairs: 1 })
})

test("a barge-in needs words it never said: its echo never stops it, the person talking over it does", () => {
  expect(isBargeIn("do you want the warm", SAID)).toBe(false)
  expect(isBargeIn("want the warm book", SAID)).toBe(false) // one misheard word
  expect(isBargeIn("wait hold on", SAID)).toBe(true)
  expect(isBargeIn("the warm look or the actually stop", SAID)).toBe(true) // echo, then them
})

test("a turn that runs on from its echo is only what they said after it", () => {
  expect(theirsOf("do you want the warm look hang on, make it brighter", SAID)).toBe("hang on, make it brighter")
  expect(theirsOf("the warm one", SAID)).toBe("the warm one") // two of its words: theirs
  expect(theirsOf("make it brighter", SAID)).toBe("make it brighter")
})

/* ---------- a whole session, on stand-in sockets and audio ---------- */

const sockets: FakeWs[] = []
class FakeWs {
  static OPEN = 1
  readyState = 1
  binaryType = ""
  sent: unknown[] = []
  onopen?: () => void
  onmessage?: (e: { data: string }) => void
  onclose?: () => void
  constructor(public url: string) { sockets.push(this); queueMicrotask(() => this.onopen?.()) }
  send(d: unknown) { this.sent.push(d) }
  close() { this.readyState = 3 }
  addEventListener() {}
  hear(m: object) { this.onmessage?.({ data: JSON.stringify(m) }) }
}
class FakeAudio {
  state = "running"
  currentTime = 0
  destination = {}
  audioWorklet = { addModule: async () => {} }
  async resume() {}
  async close() {}
  createAnalyser() { return { fftSize: 512, connect() {}, getByteTimeDomainData() {} } }
  createGain() { return { gain: { value: 1 }, connect: () => ({ connect() {} }) } }
  createMediaStreamSource() { return { connect() {}, disconnect() {} } }
  createBuffer(_c: number, n: number, rate: number) { return { duration: n / rate, copyToChannel() {} } }
  createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {}, onended: null } }
}
const g = globalThis as any
const saved = { window: g.window, navigator: g.navigator, WebSocket: g.WebSocket, AudioWorkletNode: g.AudioWorkletNode }
afterEach(() => { Object.assign(g, saved); sockets.length = 0 })

async function session() {
  let audio: FakeAudio | null = null
  g.window = { AudioContext: class extends FakeAudio { constructor() { super(); audio = this } } }
  g.navigator = { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } }
  g.WebSocket = FakeWs
  g.AudioWorkletNode = class { port = { onmessage: null }; connect() { return { connect() {} } }; disconnect() {} }
  const turns: string[] = [], barged: number[] = [], hearing: string[] = []
  const config = { stt: { url: "wss://stt" }, tts: { url: "wss://tts", model: "sonic", voice: "v", encoding: "pcm_f32le", sample_rate: 24000 } }
  const v = voice({ config, onTurn: (t: string) => turns.push(t), onBargeIn: () => barged.push(1), onHearing: (t: string) => hearing.push(t) })
  await v.start()
  const [tts, stt] = [sockets.find((s) => s.url === "wss://tts")!, sockets.find((s) => s.url === "wss://stt")!]
  // its sentence goes to Sonic, and a second of it plays
  v.say("Do you want the warm look, or the cool one? I can also try it at night. ")
  v.end()
  const ctx = JSON.parse(String(tts.sent[0])).context_id
  tts.hear({ type: "chunk", context_id: ctx, data: btoa(String.fromCharCode(...new Uint8Array(new Float32Array(24000).buffer))) })
  return { v, stt, audio: audio!, turns, barged, hearing }
}

test("speaking, its own voice in the microphone neither stops it nor answers it; the person still does both", async () => {
  const { v, stt, audio, turns, barged, hearing } = await session()
  expect(v.speaking()).toBe(true)
  stt.hear({ type: "turn.update", transcript: "do you want the warm look" })
  expect(barged).toHaveLength(0)
  expect(hearing.at(-1)).toBe("") // its own words aren't shown as theirs
  expect(v.speaking()).toBe(true)
  stt.hear({ type: "turn.end", transcript: "do you want the warm look or the cool one" })
  expect(turns).toEqual([])

  // they talk over it: it stops, and what they said is their turn
  stt.hear({ type: "turn.update", transcript: "hang on actually" })
  expect(barged).toHaveLength(1)
  expect(hearing.at(-1)).toBe("hang on actually")
  expect(v.speaking()).toBe(false)
  stt.hear({ type: "turn.end", transcript: "the cool one I can also hang on actually make it brighter" })
  expect(turns).toEqual(["hang on actually make it brighter"])

  // just after it stops: an answer in its own words is theirs; its sentence still coming back isn't
  stt.hear({ type: "turn.end", transcript: "the warm one" })
  stt.hear({ type: "turn.end", transcript: "I can also try it at night" })
  expect(turns).toEqual(["hang on actually make it brighter", "the warm one"])
  // long after, the same words are theirs (they read its line back)
  audio.currentTime = 60
  stt.hear({ type: "turn.end", transcript: "I can also try it at night" })
  expect(turns.at(-1)).toBe("I can also try it at night")
  v.close()
})

test("leaving during microphone permission releases a late stream before attaching it", async () => {
  let stopped = 0, attached = false
  g.window = { AudioContext: FakeAudio }
  g.navigator = { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => stopped++ }] }) } }
  g.WebSocket = FakeWs
  g.AudioWorkletNode = class { port = {}; constructor() { attached = true }; connect() { return { connect() {} } } }
  const v = voice({ config: { tts: { url: "wss://tts" }, stt: { url: "wss://stt" } } })
  const starting = v.start()
  v.close()
  try {
    await starting
    expect(stopped).toBe(1)
    expect(attached).toBe(false)
  } finally { v.close() }
})
