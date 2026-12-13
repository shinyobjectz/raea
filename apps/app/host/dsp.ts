// The sound work behind a clip's noise reduction and voice changer (raea docs/timeline.feature TL8d): mono samples in,
// the same number out, so a processed copy keeps its place against the picture. Noise reduction is spectral gating
// (each frequency's noise floor read from the quietest tenth of the sound, and what doesn't rise above it turned
// down); the voices are CapCut's kinds: a pitch moved up or down with the length kept (a phase vocoder, then
// resampled), a robot (each frame's phases zeroed), a telephone and a megaphone (bands of the voice, the megaphone
// driven), and an echo.

/** An in-place radix-2 FFT of `re` and `im` (their length a power of two); `inverse` for the inverse, unscaled. */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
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
    const a = ((inverse ? 2 : -2) * Math.PI) / len
    const wr = Math.cos(a), wi = Math.sin(a)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr
        re[q] = re[p] - tr
        im[q] = im[p] - ti
        re[p] += tr
        im[p] += ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))

/** The spectrum of the frame `size` long from sample `at` (windowed by `w`; past the sound's ends is silence): its
 *  magnitudes and phases, `size / 2 + 1` bins, into `mag` and `ph`. */
function spectrumAt(x: Float32Array, at: number, w: Float64Array, re: Float64Array, im: Float64Array, mag: Float64Array, ph: Float64Array) {
  const size = w.length
  for (let i = 0; i < size; i++) {
    const s = at + i
    re[i] = s >= 0 && s < x.length ? x[s] * w[i] : 0
    im[i] = 0
  }
  fft(re, im)
  for (let k = 0; k <= size / 2; k++) {
    mag[k] = Math.hypot(re[k], im[k])
    ph[k] = Math.atan2(im[k], re[k])
  }
}

/** Each frame's spectrum changed by `each` (its magnitudes and phases, a frame `size` long every `hop` samples, the
 *  first a frame before the sound) and put back by overlap-add with the window's sum divided out: the same length out
 *  as in. A frame at a time, so a long sound takes only its own length again. */
function spectral(x: Float32Array, size: number, hop: number, each: (mag: Float64Array, phase: Float64Array, frame: number) => void): Float32Array {
  const w = hann(size)
  const pad = size
  const frames = Math.ceil((x.length + pad) / hop) + 1
  const out = new Float32Array(x.length + 2 * pad + size), norm = new Float32Array(out.length)
  const re = new Float64Array(size), im = new Float64Array(size)
  const mag = new Float64Array(size / 2 + 1), ph = new Float64Array(size / 2 + 1)
  for (let f = 0; f < frames; f++) {
    spectrumAt(x, f * hop - pad, w, re, im, mag, ph)
    each(mag, ph, f)
    for (let k = 0; k <= size / 2; k++) {
      re[k] = mag[k] * Math.cos(ph[k])
      im[k] = mag[k] * Math.sin(ph[k])
      if (k > 0 && k < size / 2) {
        re[size - k] = re[k]
        im[size - k] = -im[k]
      }
    }
    fft(re, im, true)
    const at = f * hop
    for (let i = 0; i < size; i++) {
      out[at + i] += (re[i] / size) * w[i]
      norm[at + i] += w[i] * w[i]
    }
  }
  const y = new Float32Array(x.length)
  for (let i = 0; i < x.length; i++) {
    const n = norm[i + pad]
    y[i] = n > 1e-9 ? out[i + pad] / n : 0
  }
  return y
}

/** The sound with its steady noise turned down: each frequency's floor is its level in the quietest tenth of the
 *  frames, and a frequency within `over` times its floor is turned down to `floor` of itself, its change smoothed
 *  across neighbours and over time so it doesn't warble. */
export function denoise(x: Float32Array, { over = 2, floor = 0.1 }: { over?: number; floor?: number } = {}): Float32Array {
  const size = 1024, hop = 256
  const n = noiseFloor(x, size, hop)
  let last: Float64Array | undefined
  return spectral(
    x,
    size,
    hop,
    (mag) => {
      const g = new Float64Array(mag.length)
      for (let k = 0; k < mag.length; k++) {
        const r = mag[k] / (over * n[k] + 1e-12)
        // turned down below the floor, through as it rises past it
        g[k] = Math.max(floor, Math.min(1, (r * r - 1) / (r * r + 1e-12)))
      }
      // across neighbours, then over time: up at once, down slowly
      const s = g.map((_, k) => (g[Math.max(0, k - 1)] + g[k] + g[Math.min(g.length - 1, k + 1)]) / 3)
      for (let k = 0; k < s.length; k++) {
        if (last) s[k] = s[k] > last[k] ? s[k] : last[k] * 0.6 + s[k] * 0.4
        mag[k] *= s[k]
      }
      last = s
    },
  )
}

/** Each frequency's noise floor: its mean magnitude over the frames in the quietest tenth by energy, of the frames
 *  wholly inside the sound (past its ends is silence, not its noise). A frame's energy is read in time (the windowed
 *  samples' squares), so only the quiet frames are transformed. */
function noiseFloor(x: Float32Array, size: number, hop: number): Float64Array {
  const w = hann(size)
  const starts: number[] = []
  for (let at = 0; at + size <= x.length; at += hop) starts.push(at)
  if (!starts.length) starts.push(0)
  const energy = starts.map((at) => {
    let e = 0
    for (let i = 0; i < size; i++) e += (x[at + i] ?? 0) ** 2 * w[i] * w[i]
    return e
  })
  const cut = [...energy].sort((a, b) => a - b)[Math.floor(energy.length * 0.1)]
  const re = new Float64Array(size), im = new Float64Array(size)
  const mag = new Float64Array(size / 2 + 1), ph = new Float64Array(size / 2 + 1)
  const floor = new Float64Array(size / 2 + 1)
  let n = 0
  starts.forEach((at, f) => {
    if (energy[f] > cut) return
    spectrumAt(x, at, w, re, im, mag, ph)
    for (let k = 0; k < mag.length; k++) floor[k] += mag[k]
    n++
  })
  return floor.map((v) => v / Math.max(1, n))
}

/** The sound `r` times faster, linearly resampled: `r` above 1 is higher and shorter. */
function resample(x: Float32Array, r: number, length = Math.floor(x.length / r)): Float32Array {
  const y = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const s = i * r, a = Math.floor(s), t = s - a
    y[i] = a + 1 < x.length ? x[a] * (1 - t) + x[a + 1] * t : a < x.length ? x[a] : 0
  }
  return y
}

/** The sound stretched to `k` times its length, its pitch kept: a phase vocoder, frames read every `hop` samples and
 *  written every `hop * k`. */
function stretch(x: Float32Array, k: number): Float32Array {
  const size = 2048, ha = 512, hs = Math.round(ha * k)
  const w = hann(size)
  const n = Math.ceil(x.length / ha) + 1
  const out = new Float32Array(Math.ceil(x.length * k) + 2 * size), norm = new Float32Array(out.length)
  const re = new Float64Array(size), im = new Float64Array(size)
  const was = new Float64Array(size / 2 + 1), sum = new Float64Array(size / 2 + 1)
  for (let f = 0; f < n; f++) {
    for (let i = 0; i < size; i++) {
      const s = f * ha + i - size / 2
      re[i] = s >= 0 && s < x.length ? x[s] * w[i] : 0
      im[i] = 0
    }
    fft(re, im)
    for (let b = 0; b <= size / 2; b++) {
      const mag = Math.hypot(re[b], im[b]), ph = Math.atan2(im[b], re[b])
      // the bin's true frequency from its phase's advance, and its phase carried on at the written hop
      const expected = (2 * Math.PI * b * ha) / size
      let d = ph - was[b] - expected
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI))
      was[b] = ph
      sum[b] = f === 0 ? ph : sum[b] + ((expected + d) * hs) / ha
      re[b] = mag * Math.cos(sum[b])
      im[b] = mag * Math.sin(sum[b])
      if (b > 0 && b < size / 2) {
        re[size - b] = re[b]
        im[size - b] = -im[b]
      }
    }
    fft(re, im, true)
    for (let i = 0; i < size; i++) {
      const at = f * hs + i
      out[at] += (re[i] / size) * w[i]
      norm[at] += w[i] * w[i]
    }
  }
  const y = new Float32Array(Math.round(x.length * k))
  for (let i = 0; i < y.length; i++) {
    const at = i + size / 2
    y[i] = norm[at] > 1e-9 ? out[at] / norm[at] : 0
  }
  return y
}

/** The pitch moved by `semitones`, the length kept: stretched by the pitch's ratio, then played back that much faster. */
export function pitch(x: Float32Array, semitones: number): Float32Array {
  const r = 2 ** (semitones / 12)
  return resample(stretch(x, r), r, x.length)
}

/** A robot: each frame's phases zeroed, so the voice buzzes at the frame rate (`rate` / `hop`, about 94 Hz). */
export function robot(x: Float32Array): Float32Array {
  return spectral(x, 1024, 512, (_, ph) => ph.fill(0))
}

/** A biquad filter (RBJ's): a high pass or a low pass at `hz`, of the sound at `rate`. */
function biquad(x: Float32Array, kind: "high" | "low", hz: number, rate: number, q = Math.SQRT1_2): Float32Array {
  const w = (2 * Math.PI * hz) / rate, a = Math.sin(w) / (2 * q), c = Math.cos(w)
  const [b0, b1, b2] = kind === "low" ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : [(1 + c) / 2, -(1 + c), (1 + c) / 2]
  const [a0, a1, a2] = [1 + a, -2 * c, 1 - a]
  const y = new Float32Array(x.length)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1
    x1 = x[i]
    y2 = y1
    y1 = v
    y[i] = v
  }
  return y
}

/** Only the band from `low` to `high` Hz, each side two filters steep. */
function band(x: Float32Array, low: number, high: number, rate: number): Float32Array {
  return biquad(biquad(biquad(biquad(x, "high", low, rate), "high", low, rate), "low", high, rate), "low", high, rate)
}

/** A telephone's voice: 300 to 3,400 Hz, a little worn. */
export function telephone(x: Float32Array, rate: number): Float32Array {
  return band(x, 300, 3400, rate).map((v) => Math.tanh(v * 1.5) / Math.tanh(1.5))
}

/** A megaphone's: 500 to 4,000 Hz, driven hard into its limit. */
export function megaphone(x: Float32Array, rate: number): Float32Array {
  const y = band(x, 500, 4000, rate)
  const peak = y.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9)
  return y.map((v) => (0.8 * Math.tanh((4 * v) / peak)) / Math.tanh(4))
}

/** An echo: the sound again every `delay` seconds, `feedback` as loud each time, `mix` of it laid under. */
export function echo(x: Float32Array, rate: number, { delay = 0.25, feedback = 0.4, mix = 0.35 } = {}): Float32Array {
  const d = Math.round(delay * rate)
  const wet = new Float32Array(x.length)
  for (let i = d; i < x.length; i++) wet[i] = x[i - d] + feedback * wet[i - d]
  return x.map((v, i) => v + mix * wet[i])
}

/** CapCut's voice changer's kinds that raea makes. */
export const VOICES = [
  { kind: "chipmunk", title: "Chipmunk" },
  { kind: "deep", title: "Deep" },
  { kind: "robot", title: "Robot" },
  { kind: "telephone", title: "Telephone" },
  { kind: "megaphone", title: "Megaphone" },
  { kind: "echo", title: "Echo" },
] as const
export type VoiceKind = (typeof VOICES)[number]["kind"]

/** The voice changed to `kind`, the same length. */
export function voice(x: Float32Array, kind: VoiceKind, rate: number): Float32Array {
  switch (kind) {
    case "chipmunk":
      return pitch(x, 7)
    case "deep":
      return pitch(x, -5)
    case "robot":
      return robot(x)
    case "telephone":
      return telephone(x, rate)
    case "megaphone":
      return megaphone(x, rate)
    case "echo":
      return echo(x, rate)
  }
}

/** Mono samples as a 16-bit WAV, each clipped to -1..1. */
export function wav(x: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + x.length * 2)
  b.write("RIFF", 0, "latin1")
  b.writeUInt32LE(36 + x.length * 2, 4)
  b.write("WAVEfmt ", 8, "latin1")
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write("data", 36, "latin1")
  b.writeUInt32LE(x.length * 2, 40)
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2)
  return b
}
