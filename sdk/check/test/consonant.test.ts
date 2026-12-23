import { expect, test } from "bun:test"
import { clipCheck, gapsOf } from "../src/points.ts"
import { sampleLevels } from "../src/media.ts"

const words = [
  { text: "Yes.", start: .3, end: .9 },
  { text: "Absolutely.", start: .98, end: 1.65 },
]
const src = "dialogue.wav"
const pcm = new Int16Array(32000)
for (let n = 0; n < pcm.length; n++) {
  const t = n / 16000
  if ((t >= .3 && t < .88) || (t >= .98 && t < 1.65)) pcm[n] = Math.round(12000 * Math.sin(t * 1200))
}

test("an unvoiced consonant extends through the apparent silence on both sides of the join", () => {
  for (const hz of [4800, 6200]) {
    const voice = pcm.slice()
    for (let n = .88 * 16000; n < .94 * 16000; n++) voice[n] = Math.round(550 * Math.sin(2 * Math.PI * hz * n / 16000))
    const sound = sampleLevels(voice)
    expect(clipCheck(src, .1, .9, words, sound).cuts?.end).toBe(true)
    expect(clipCheck(src, .92, 1.9, words, sound).cuts?.start).toBe(true)
    const points = gapsOf(src, words, sound)
    for (const spans of [points.in, points.out]) expect(spans.some(([a,b]) => a <= .94 && b >= .88)).toBe(false)
    expect(clipCheck(src, .1, 1.9, words, sound).cuts).toBeNull()
  }
})

test("a real pause, steady background hiss and a short tick still permit an edit", () => {
  for (const length of [0, .01, 2]) {
    const voice = pcm.slice()
    for (let i = 0; i < voice.length; i++) {
      if (length === 2 || (i >= 14400 && i < 14400 + length*16000)) voice[i] += Math.round(550 * Math.sin(2 * Math.PI * 6000 * i / 16000))
    }
    expect(clipCheck(src, .1, .93, words, sampleLevels(voice)).cuts).toBeNull()
  }
})
