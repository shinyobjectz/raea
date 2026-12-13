// The colours an avatar comes in (docs/avatars.md): a tone is one colour in OKLCH, and every colour a face is drawn
// with is worked out from it (paints), so a collection names a tone and gets a lit, shaded, furred face in it. raea's
// eight are the default; a collection may bring its own, or none (its drawing keeps its own colours).

export interface Tone {
  id: string
  name: string
  /** OKLCH lightness 0-1, chroma 0-0.4, hue 0-360 */
  l: number
  c: number
  h: number
}

export const TONES: Tone[] = [
  { id: "snow", name: "Snow", l: 0.93, c: 0.012, h: 80 },
  { id: "periwinkle", name: "Periwinkle", l: 0.73, c: 0.13, h: 275 },
  { id: "tabby", name: "Tabby", l: 0.75, c: 0.14, h: 55 },
  { id: "mint", name: "Mint", l: 0.79, c: 0.12, h: 160 },
  { id: "rose", name: "Rose", l: 0.75, c: 0.13, h: 10 },
  { id: "butter", name: "Butter", l: 0.87, c: 0.12, h: 95 },
  { id: "sky", name: "Sky", l: 0.77, c: 0.11, h: 235 },
  { id: "slate", name: "Slate", l: 0.62, c: 0.03, h: 260 },
]

export const toneOf = (id: string | undefined, tones: Tone[] = TONES): Tone => tones.find((t) => t.id === id) ?? tones[0] ?? TONES[0]

const ok = (l: number, c: number, h: number) => `oklch(${Math.min(0.99, Math.max(0, l)).toFixed(3)} ${Math.max(0, c).toFixed(3)} ${h})`

/** A tone's colours: the swatch, the head's light, base and shade, the ears', the dark of a nose, the lighter fur, a
 *  pink and the eyes'. An svg avatar names them as {base}, {light} and so on (svg/parse.ts). */
export const paints = (t: Tone) => ({
  swatch: ok(t.l, t.c, t.h),
  light: ok(t.l + 0.07, t.c * 0.85, t.h),
  base: ok(t.l, t.c, t.h),
  shade: ok(t.l - 0.2, t.c * 1.05, t.h),
  ear: ok(t.l - 0.05, t.c, t.h),
  earDark: ok(t.l - 0.25, t.c, t.h),
  /** a dog's flaps on a solid head: dark enough to read in front of it, still its tone */
  flap: ok(t.l - 0.14, t.c * 1.05, t.h),
  deep: ok(t.l - 0.45, t.c * 0.8, t.h),
  belly: ok(t.l + 0.1, t.c * 0.3, t.h),
  bellyShade: ok(t.l - 0.04, t.c * 0.35, t.h),
  pink: ok(0.8, 0.08, 12),
  eye: ok(0.19, 0.015, t.h),
})

export type Paints = ReturnType<typeof paints>
export const PAINT_NAMES = Object.keys(paints(TONES[0])) as (keyof Paints)[]
