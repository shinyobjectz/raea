// A sound's spectrogram for the review player (raea docs/fingerprint.feature FP11c): its pitches over time on a mel
// scale, low at the bottom, so a reviewer can box the part of a sound they mean (a hiss up high, a hum down low) and
// the note keeps that band. Made from the file's sound at 22.05 kHz, a column every 25 ms (fewer on a long file), each
// band's loudness in dB mapped onto 0-255 over the loudest 80 dB.
import { pcm } from "./media.ts"

export const RATE = 22050
/** the highest frequency drawn: the top of the mel scale (src/detail/marks.ts SOUND_TOP is the same) */
export const TOP = RATE / 2
export const BANDS = 64
const WINDOW = 1024
const PER_SECOND = 40
/** a long file's columns are spread out to keep the image this wide at most */
const MOST = 4000
const RANGE = 80
/** a band this loud (dB of windowed power) or quieter is a whisper: about -60 dBFS */
const QUIET = -30

export interface Spectrum {
  bands: number
  cols: number
  /** columns a second */
  perSecond: number
  /** Hz at the top band's top */
  top: number
  /** cols × bands bytes, column after column, band 0 the lowest; base64 */
  data: string
}

export const mel = (hz: number) => 2595 * Math.log10(1 + hz / 700)
export const hzOfMel = (m: number) => 700 * (10 ** (m / 2595) - 1)

/** In-place radix-2 FFT of (re, im), length a power of two */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const tr = re[b] * cr - im[b] * ci
        const ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

/** Triangular mel filters over the FFT's bins: for each band, its [bin, weight] pairs */
function filters(rate: number, bands: number, size: number): [number, number][][] {
  const top = mel(rate / 2)
  const edges = Array.from({ length: bands + 2 }, (_, i) => (hzOfMel((top * i) / (bands + 1)) / (rate / 2)) * (size / 2))
  return Array.from({ length: bands }, (_, b) => {
    const [lo, mid, hi] = [edges[b], edges[b + 1], edges[b + 2]]
    const out: [number, number][] = []
    for (let k = Math.floor(lo); k <= Math.ceil(hi) && k <= size / 2; k++) {
      const w = k <= mid ? (k - lo) / Math.max(1e-9, mid - lo) : (hi - k) / Math.max(1e-9, hi - mid)
      if (w > 0) out.push([k, w])
    }
    // a band narrower than a bin still reads its nearest one
    return out.length ? out : [[Math.min(size / 2, Math.round(mid)), 1]]
  })
}

/** The mel spectrogram of mono samples: `cols` × `bands` bytes, band 0 the lowest */
export function melSpectrogram(samples: Float32Array, rate: number, perSecond = PER_SECOND, bands = BANDS): Omit<Spectrum, "data"> & { bytes: Uint8Array } {
  const secs = samples.length / rate
  const per = Math.min(perSecond, MOST / Math.max(secs, 1e-9))
  const cols = Math.max(1, Math.round(secs * per))
  const hop = samples.length / cols
  const hann = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))
  const bank = filters(rate, bands, WINDOW)
  const db = new Float64Array(cols * bands)
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  let loudest = -Infinity
  for (let c = 0; c < cols; c++) {
    const mid = Math.round((c + 0.5) * hop)
    for (let i = 0; i < WINDOW; i++) {
      const s = mid - WINDOW / 2 + i
      re[i] = s >= 0 && s < samples.length ? samples[s] * hann[i] : 0
      im[i] = 0
    }
    fft(re, im)
    for (let b = 0; b < bands; b++) {
      let p = 0
      for (const [k, w] of bank[b]) p += w * (re[k] * re[k] + im[k] * im[k])
      const v = 10 * Math.log10(p + 1e-12)
      db[c * bands + b] = v
      if (v > loudest) loudest = v
    }
  }
  // the loudest 80 dB, but never louder than a whisper: silence stays dark
  const floor = Math.max(loudest, QUIET) - RANGE
  const bytes = new Uint8Array(cols * bands)
  for (let i = 0; i < db.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, (db[i] - floor) / RANGE)) * 255)
  return { bands, cols, perSecond: cols / Math.max(secs, 1e-9), top: rate / 2, bytes }
}

/** A media file's spectrogram, for /host/spectrogram */
export async function spectrogram(file: string): Promise<Spectrum> {
  const s = melSpectrogram(await pcm(file, RATE), RATE)
  return { bands: s.bands, cols: s.cols, perSecond: s.perSecond, top: s.top, data: Buffer.from(s.bytes).toString("base64") }
}
