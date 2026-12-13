// The fingerprint's map, for the page's fingerprint graphic: each axis as a direction in one encoder's space, read
// back in words. A head is a line through an encoder's embedding (a logistic over SigLIP 2's picture vector, CLAP's
// sound vector, YAMNet's events or raea's own measures); SigLIP and CLAP also embed text in the same space, so a
// direction can be compared with words: the axis's own words, every other axis's, and the 40 plain scenes and sounds
// of the vocabulary. A learned head that points at "a forest" more than at its own words has learned the scene, not
// the defect, and the map says so. Before an axis has labels its direction is its words. The encoders don't share one
// space: the fingerprint is where they meet, so the map draws one lobe for each and joins them at the core.
import { readFileSync } from "node:fs"
import path from "node:path"

/** the vocabulary words.f16 embeds after the axes: words.json names it (sound_words, picture_words); a fingerprint
 *  made before it did has raea's taxonomy.rs lists of 11-12 */
const SOUND_VOCAB = [
  "a man talking", "a woman talking", "people chatting", "a crowd cheering", "calm electronic music", "a piano", "an acoustic guitar", "drums", "an orchestra", "a pop song",
  "hip hop beats", "ambient synth pads", "birds singing", "wind", "rain", "ocean waves", "a car passing", "footsteps", "a door closing", "typing on a keyboard",
  "a mouse click", "a phone ringing", "a dog barking", "water running", "a city street", "a quiet room", "an engine humming", "a whoosh", "a cinematic impact", "a bell",
  "laughter", "applause", "a fire crackling", "a sci-fi beep", "a swelling string section", "a bass drop", "a clean studio recording", "a voiceover", "a kitchen", "an airplane",
]
const PICTURE_VOCAB = [
  "a person talking to the camera", "a city street at night", "a forest", "an ocean", "a mountain landscape", "an office", "a kitchen", "a living room", "a car on a road",
  "a product on a table", "a phone screen", "a computer screen with an app", "a logo on a plain background", "text on a coloured background", "a crowd of people",
  "a close up of a face", "hands typing", "a dog", "a cat", "food on a plate", "a stage with lights", "a sunset sky", "clouds", "a cathedral interior", "a hallway",
  "a beach", "a desert", "snow", "a 3D animated character", "an illustration", "a chart", "a map", "a bedroom", "a garden", "a corridor with doors", "a painting",
  "a sports game", "a concert", "a train", "a bright clean studio shot",
]
const CLAP = 512
const SIG = 768

export type Encoder = "siglip" | "clap" | "yamnet" | "measures"

export interface MapNode {
  axis: string
  encoder: Encoder
  /** the direction is a trained head's (true) or the axis's words (false) */
  learned: boolean
  /** the words the direction points at most, with their cosines; empty for an encoder with no text tower */
  words: { word: string; own: boolean; cos: number }[]
  /** a plain scene or sound the direction leans toward: for a learned head, more than toward its own words (it learned
   *  the scene, not the defect); for words alone, at 0.3 or more (the words themselves call that scene to mind) */
  confound: string | null
  /** its direction as 16 bits (SimHash: the sign of its projection on 16 fixed random directions), the trained head's
   *  if it has one, else its words'; null with neither. Similar directions share most bits, so a person's mark is theirs */
  bits: string | null
}

export interface FingerprintMap {
  nodes: MapNode[]
  /** pairs of axes in one encoder whose directions agree (cosine over 0.2): they may be judging the same thing */
  links: { a: string; b: string; cos: number }[]
}

const encoderOf = (modality: string): Encoder => (modality === "sound" ? "clap" : modality === "picture" ? "siglip" : modality === "events" ? "yamnet" : "measures")

function f16(b: Buffer): Float32Array {
  const out = new Float32Array(b.length >> 1)
  for (let i = 0; i < out.length; i++) {
    const h = b.readUInt16LE(i * 2)
    const s = h & 0x8000 ? -1 : 1
    const e = (h >> 10) & 0x1f
    const m = h & 0x3ff
    out[i] = e === 0 ? s * 2 ** -14 * (m / 1024) : e === 31 ? (m ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + m / 1024)
  }
  return out
}

/** heads.safetensors' tensors by name (`axis/w`, `axis/std`), all F32 */
function safetensors(file: string): Map<string, Float32Array> {
  const out = new Map<string, Float32Array>()
  let b: Buffer
  try {
    b = readFileSync(file)
  } catch {
    return out
  }
  const n = Number(b.readBigUInt64LE(0))
  const head = JSON.parse(b.subarray(8, 8 + n).toString("utf8")) as Record<string, { dtype?: string; data_offsets?: [number, number] }>
  for (const [k, v] of Object.entries(head)) {
    if (k === "__metadata__" || v.dtype !== "F32" || !v.data_offsets) continue
    const [a, z] = v.data_offsets
    const bytes = b.subarray(8 + n + a, 8 + n + z)
    out.set(k, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)))
  }
  return out
}

/** SimHash bits of a direction: bit k is whether it leans along the k-th fixed random direction, the same for everyone,
 *  each a pseudorandom ±1 per dimension (a hash of k, the dimension and its index) */
export function simhash(vec: ArrayLike<number>, bits = 16): string {
  let out = ""
  for (let k = 0; k < bits; k++) {
    let s = 0
    for (let i = 0; i < vec.length; i++) {
      let h = Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(i + 1, 0x85ebca77) ^ Math.imul(vec.length, 0xc2b2ae3d)
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
      h ^= h >>> 13
      s += h & 1 ? vec[i] : -vec[i]
    }
    out += s > 0 ? "1" : "0"
  }
  return out
}

const unit = (v: Float32Array | number[]): number[] => {
  const n = Math.hypot(...v) || 1
  return Array.from(v, (x) => x / n)
}
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0)

export function fingerprintMap(dir: string, modalities: Record<string, string>): FingerprintMap {
  let head: { axes: [string, string][]; sound_vocab: number; picture_vocab: number; sound_words?: string[]; picture_words?: string[] }
  let v: Float32Array
  try {
    head = JSON.parse(readFileSync(path.join(dir, "words.json"), "utf8"))
    v = f16(readFileSync(path.join(dir, "words.f16")))
  } catch {
    return { nodes: [], links: [] }
  }
  // words.f16: each axis's words (CLAP for sound, SigLIP otherwise), then the sound vocabulary, then the picture's
  let at = 0
  const take = (n: number) => unit(v.subarray(at, (at += n)))
  const worded = head.axes.map(([axis, m]) => ({ axis, space: m.toLowerCase() === "sound" ? "clap" : "siglip", vec: take(m.toLowerCase() === "sound" ? CLAP : SIG) }))
  const vocab = {
    clap: Array.from({ length: head.sound_vocab }, (_, i) => ({ word: (head.sound_words ?? SOUND_VOCAB)[i] ?? `sound ${i + 1}`, vec: take(CLAP) })),
    siglip: Array.from({ length: head.picture_vocab }, (_, i) => ({ word: (head.picture_words ?? PICTURE_VOCAB)[i] ?? `scene ${i + 1}`, vec: take(SIG) })),
  }
  // a text tower's vectors share one large common part (SigLIP's sit near 0.9 to each other whatever they say), so
  // each space's text is centred on its own mean before directions are compared: what's left is what differs
  for (const space of ["clap", "siglip"] as const) {
    const all = [...worded.filter((x) => x.space === space).map((x) => x.vec), ...vocab[space].map((x) => x.vec)]
    if (!all.length) continue
    const mean = all[0].map((_, i) => all.reduce((s, v) => s + v[i], 0) / all.length)
    const centre = (v: number[]) => unit(v.map((x, i) => x - mean[i]))
    for (const x of worded) if (x.space === space) x.vec = centre(x.vec)
    for (const x of vocab[space]) x.vec = centre(x.vec)
  }
  const heads = safetensors(path.join(dir, "heads.safetensors"))

  const nodes: (MapNode & { vec: number[] | null })[] = Object.entries(modalities).map(([axis, modality]) => {
    const encoder = encoderOf(modality)
    const w = heads.get(`${axis}/w`)
    const std = heads.get(`${axis}/std`)
    const dim = encoder === "clap" ? CLAP : encoder === "siglip" ? SIG : 0
    // a learned head's weights are over scaled columns: back in the encoder's own space they are w / std
    const learned = !!(w && std && dim)
    // its bits: a trained head's direction in whatever columns it reads (a measure's too), else its words'
    const raw = w && std ? Array.from(w, (x, i) => x / (std[i] || 1)) : null
    const vec = learned ? unit(Array.from({ length: dim }, (_, i) => w![i] / (std![i] || 1))) : (dim ? worded.find((x) => x.axis === axis)?.vec ?? null : null)
    const space = encoder === "clap" || encoder === "siglip" ? encoder : null
    const bits = raw ? simhash(raw) : vec ? simhash(vec) : null
    if (!vec || !space) return { axis, encoder, learned, words: [], confound: null, bits, vec: null }
    const own = worded.filter((x) => x.space === space).map((x) => ({ word: x.axis, own: x.axis === axis, cos: dot(vec, x.vec) }))
    const scenes = vocab[space].map((x) => ({ word: x.word, own: false, cos: dot(vec, x.vec) }))
    const words = [...own, ...scenes].sort((a, b) => b.cos - a.cos).slice(0, 6)
    // an axis with no words of its own (a measure's) has nothing to compare: only a strong lean is said
    const mine = own.find((x) => x.own)?.cos ?? 0.3
    const top = scenes.sort((a, b) => b.cos - a.cos)[0]
    return { axis, encoder, learned, words, confound: top && (learned ? top.cos > mine : top.cos >= 0.3) ? top.word : null, bits, vec }
  })
  const links: FingerprintMap["links"] = []
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const [a, b] = [nodes[i], nodes[j]]
      if (!a.vec || !b.vec || a.encoder !== b.encoder) continue
      const cos = dot(a.vec, b.vec)
      if (cos > 0.2) links.push({ a: a.axis, b: b.axis, cos: Math.round(cos * 100) / 100 })
    }
  return { nodes: nodes.map(({ vec: _, ...n }) => ({ ...n, words: n.words.map((w) => ({ ...w, cos: Math.round(w.cos * 1000) / 1000 })) })), links }
}
