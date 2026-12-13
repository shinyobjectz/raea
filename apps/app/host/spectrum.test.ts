import { describe, expect, it } from "vitest"
import { BANDS, hzOfMel, mel, melSpectrogram, RATE } from "./spectrum.ts"

// FP11c: the spectrogram a box is drawn on. A tone lands in the band its pitch is in (band 0 the lowest), and a sound
// that moves from low to high climbs the bands over time.

const tone = (hz: number, secs: number) => Float32Array.from({ length: Math.round(RATE * secs) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE))
/** the band a frequency is in, on the same scale */
const bandOf = (hz: number) => Math.floor((mel(hz) / mel(RATE / 2)) * (BANDS + 1)) - 1

const loudestBand = (bytes: Uint8Array, col: number, bands: number) => {
  let best = 0
  for (let b = 1; b < bands; b++) if (bytes[col * bands + b] > bytes[col * bands + best]) best = b
  return best
}

describe("the mel spectrogram (FP11c)", () => {
  it("puts a tone in its own band, and keeps the columns per second", () => {
    const s = melSpectrogram(tone(1000, 2), RATE)
    expect(s.cols).toBe(80)
    expect(s.perSecond).toBeCloseTo(40)
    expect(s.top).toBe(RATE / 2)
    expect(Math.abs(loudestBand(s.bytes, 40, s.bands) - bandOf(1000))).toBeLessThanOrEqual(1)
    expect(Math.abs(loudestBand(melSpectrogram(tone(6000, 1), RATE).bytes, 20, BANDS) - bandOf(6000))).toBeLessThanOrEqual(1)
  })

  it("follows a sound that moves from low to high", () => {
    const s = melSpectrogram(Float32Array.from([...tone(200, 1), ...tone(4000, 1)]), RATE)
    expect(loudestBand(s.bytes, 10, s.bands)).toBeLessThan(loudestBand(s.bytes, 70, s.bands))
    expect(hzOfMel(mel(4000))).toBeCloseTo(4000)
  })

  it("spreads a long file's columns out", () => {
    const s = melSpectrogram(new Float32Array(RATE * 200), RATE)
    expect(s.cols).toBe(4000)
    expect(s.bytes.every((v) => v === 0), "silence stays dark").toBe(true)
  })
})
