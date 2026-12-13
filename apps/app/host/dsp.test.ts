import { describe, expect, test } from "vitest"
import { denoise, echo, fft, pitch, robot, telephone, voice, VOICES, wav } from "./dsp.ts"

// A clip's noise reduction and voice changer (raea docs/timeline.feature TL8d): measured on made sounds.

const RATE = 48000
const sine = (hz: number, seconds: number, amp = 0.3) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE))
const rms = (x: Float32Array, from = 0, to = x.length) => Math.sqrt(x.slice(from, to).reduce((a, v) => a + v * v, 0) / Math.max(1, to - from))
const db = (a: number, b: number) => 20 * Math.log10(a / b)
// a seeded noise, so a run is the run before
const noise = (n: number, amp: number) => {
  let s = 12345
  return Float32Array.from({ length: n }, () => ((s = (s * 1103515245 + 12345) & 0x7fffffff), (s / 0x7fffffff - 0.5) * 2 * amp))
}
/** the main frequency in the middle half, by its rising zero crossings */
const hz = (x: Float32Array) => {
  const a = Math.floor(x.length / 4), b = Math.floor((3 * x.length) / 4)
  let n = 0
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) n++
  return n / ((b - a) / RATE)
}

test("the FFT and its inverse give back what went in", () => {
  const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.7) + (i % 5) * 0.1), im = new Float64Array(64)
  const was = Float64Array.from(re)
  fft(re, im)
  fft(re, im, true)
  for (let i = 0; i < 64; i++) expect(re[i] / 64).toBeCloseTo(was[i], 9)
})

describe("noise reduction", () => {
  // a tone on for half a second, off for half, over a steady hiss
  const seconds = 4
  const tone = sine(440, seconds).map((v, i) => (Math.floor(i / (RATE / 2)) % 2 ? 0 : v))
  const hiss = noise(tone.length, 0.03)
  const x = tone.map((v, i) => v + hiss[i])
  const y = denoise(x)
  const gaps = [1, 3, 5, 7].map((h) => [Math.round((h * 0.5 + 0.1) * RATE), Math.round((h * 0.5 + 0.4) * RATE)] as const)
  const ons = [2, 4].map((h) => [Math.round((h * 0.5 + 0.1) * RATE), Math.round((h * 0.5 + 0.4) * RATE)] as const)

  test("keeps the sound's length", () => expect(y.length).toBe(x.length))
  test("turns the hiss down by more than 12 dB where nothing else sounds", () => {
    for (const [a, b] of gaps) expect(db(rms(x, a, b), rms(y, a, b))).toBeGreaterThan(12)
  })
  test("leaves the tone within 1.5 dB of its level", () => {
    for (const [a, b] of ons) expect(Math.abs(db(rms(y, a, b), rms(tone, a, b)))).toBeLessThan(1.5)
  })
})

describe("the voice changer", () => {
  const x = sine(220, 1.5)
  test("a chipmunk is seven semitones up and a deep voice five down, each as long as it was", () => {
    const up = pitch(x, 7), down = pitch(x, -5)
    expect(up.length).toBe(x.length)
    expect(down.length).toBe(x.length)
    expect(hz(up) / (220 * 2 ** (7 / 12))).toBeCloseTo(1, 1)
    expect(hz(down) / (220 * 2 ** (-5 / 12))).toBeCloseTo(1, 1)
    // and about as loud
    expect(Math.abs(db(rms(up, 10000, 60000), rms(x)))).toBeLessThan(3)
  })
  test("a robot buzzes at the frame rate whatever the voice's pitch", () => {
    const y = robot(sine(310, 1))
    expect(y.length).toBe(RATE)
    expect(rms(y, 5000, 40000)).toBeGreaterThan(0.01)
  })
  test("a telephone keeps the voice's band and drops what is under and over it", () => {
    const gain = (f: number) => {
      const s = sine(f, 0.5, 0.05)
      return rms(telephone(s, RATE), 6000, 20000) / rms(s, 6000, 20000)
    }
    expect(db(gain(1000), gain(80))).toBeGreaterThan(12)
    expect(db(gain(1000), gain(9000))).toBeGreaterThan(12)
  })
  test("an echo is the sound again a quarter second on, quieter each time", () => {
    const click = new Float32Array(RATE)
    click[0] = 1
    const y = echo(click, RATE)
    expect(y[0]).toBe(1)
    expect(y[RATE / 4]).toBeCloseTo(0.35, 6)
    expect(y[RATE / 2]).toBeCloseTo(0.35 * 0.4, 6)
  })
  test("every kind keeps the length", () => {
    for (const v of VOICES) expect(voice(x, v.kind, RATE).length).toBe(x.length)
  })
})

test("a WAV is 16-bit mono at its rate, its samples clipped", () => {
  const b = wav(Float32Array.from([0, 0.5, -2]), 48000)
  expect(b.toString("latin1", 0, 4)).toBe("RIFF")
  expect(b.readUInt16LE(22)).toBe(1)
  expect(b.readUInt32LE(24)).toBe(48000)
  expect(b.readUInt32LE(40)).toBe(6)
  expect([b.readInt16LE(44), b.readInt16LE(46), b.readInt16LE(48)]).toEqual([0, 16384, -32767])
})
