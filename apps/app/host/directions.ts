// Directions on the feed's host (docs/craft-system.md, F): for a deliverable whose look is still open, the Director derives
// five to seven different directions from the brief, deals three with a seed (a rerun deals the same three; "deal
// again" moves the seed), and each dealt direction gets a real frame rendered by raea: a still composition in that
// direction's palette, type and layout, carrying the brief's own words. Never a generated image.
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { ask, context } from "./director.ts"
import { RENDERS } from "./make.ts"
import { LOOK_HINT } from "../src/brief/format.ts"

export interface Direction {
  name: string
  /** the idea in one line: what this direction makes the viewer feel, and how */
  idea: string
  /** colours by what they mean */
  palette: { ground: string; ink: string; accent: string }
  /** a Google Fonts family for the headline, and one for the small type */
  type: { display: string; text: string }
  layout: "poster" | "centered" | "split" | "ledger"
  /** how the camera and light behave across the piece, in a few words */
  camera: string
  /** the frame's headline: words from the brief, not invented claims */
  headline: string
  /** the small line under it */
  kicker: string
}

const LAYOUTS = ["poster", "centered", "split", "ledger"] as const
const HEX = /^#[0-9a-f]{6}$/i

/** Seeded choice: the same seed always deals the same `n` of `count` (mulberry32 over a string hash). Indices in `seen`
 *  (the deals before) come last, so dealing again shows what hasn't been shown while it lasts. */
export function deal(count: number, seed: string, n = 3, seen: number[] = []): number[] {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
  let a = h >>> 0
  const rand = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const order = [...Array(count).keys()]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  const fresh = order.filter((i) => !seen.includes(i))
  return [...fresh, ...order.filter((i) => seen.includes(i))].slice(0, Math.min(n, count)).sort((x, y) => x - y)
}

/** A direction as the model wrote it, kept only when every part is usable. */
export function clean(d: Partial<Direction>): Direction | undefined {
  const p = d.palette
  if (!d.name || !d.idea || !d.headline || !p || ![p.ground, p.ink, p.accent].every((c) => HEX.test(c ?? ""))) return undefined
  const font = (f: unknown, or: string) => (typeof f === "string" && /^[A-Za-z0-9 ]{2,40}$/.test(f) ? f : or)
  return {
    name: d.name.trim(),
    idea: d.idea.trim(),
    palette: { ground: p.ground, ink: p.ink, accent: p.accent },
    type: { display: font(d.type?.display, "Inter"), text: font(d.type?.text, "Inter") },
    layout: LAYOUTS.includes(d.layout as Direction["layout"]) ? (d.layout as Direction["layout"]) : "poster",
    camera: (d.camera ?? "").trim(),
    headline: d.headline.trim().slice(0, 90),
    kicker: (d.kicker ?? "").trim().slice(0, 120),
  }
}

const esc = (s: string) => JSON.stringify(s)

// Google Fonts as Chrome asks for them (woff2); raea's page reads only files and data: URLs, so the host fetches
// each family once and the frame carries it inline
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"

/** The @font-face rules for a Google Fonts family (latin, 400 and 700 where it has them) with the fonts inline, or ""
 *  when it can't be fetched (the frame then falls back to the page's sans). */
export async function fontFaces(family: string, dir: string): Promise<string> {
  const q = family.trim().replace(/ /g, "+")
  let css = ""
  for (const url of [`https://fonts.googleapis.com/css2?family=${q}:wght@400;700&display=swap`, `https://fonts.googleapis.com/css2?family=${q}&display=swap`]) {
    const res = await fetch(url, { headers: { "user-agent": UA } }).catch(() => undefined)
    if (res?.ok) {
      css = await res.text()
      break
    }
  }
  const faces: string[] = []
  for (const [, block] of css.matchAll(/\/\* latin \*\/\s*@font-face\s*{([^}]*)}/g)) {
    const src = block.match(/url\((https:[^)]+\.woff2)\)/)?.[1]
    const weight = block.match(/font-weight:\s*(\d+)/)?.[1] ?? "400"
    if (!src) continue
    const file = path.join(dir, `${createHash("sha1").update(src).digest("hex").slice(0, 16)}.woff2`)
    if (!existsSync(file)) {
      const res = await fetch(src).catch(() => undefined)
      if (!res?.ok) continue
      writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    }
    faces.push(`@font-face { font-family: "${family}"; font-weight: ${weight}; src: url(data:font/woff2;base64,${readFileSync(file).toString("base64")}) format("woff2"); }`)
  }
  return faces.join("\n")
}

/** The still composition for a direction: 1920x1080, one frame, the headline set in its type on its palette. `fonts`
 *  is the @font-face CSS that brings its families. */
export function frameTsx(d: Direction, fonts = ""): string {
  const { ground, ink, accent } = d.palette
  const display = esc(`'${d.type.display}', sans-serif`)
  const text = esc(`'${d.type.text}', sans-serif`)
  const head = (size: number, extra = "") => `<div style={{ fontFamily: ${display}, fontSize: ${size}, lineHeight: 1.02, fontWeight: 700, letterSpacing: "-0.02em", color: ${esc(ink)}${extra} }}>{${esc(d.headline)}}</div>`
  const kick = `<div style={{ fontFamily: ${text}, fontSize: 30, lineHeight: 1.4, color: ${esc(ink)}, opacity: 0.72, marginTop: 36 }}>{${esc(d.kicker)}}</div>`
  const body = {
    poster: `<AbsoluteFill style={{ background: ${esc(ground)}, padding: 120, justifyContent: "flex-end" }}>
      <div style={{ position: "absolute", top: 120, left: 120, width: 220, height: 16, background: ${esc(accent)} }} />
      <div style={{ maxWidth: 1500 }}>${head(150)}${kick}</div>
    </AbsoluteFill>`,
    centered: `<AbsoluteFill style={{ background: ${esc(ground)}, justifyContent: "center", alignItems: "center", textAlign: "center", padding: 160 }}>
      <div style={{ width: 120, height: 4, background: ${esc(accent)}, marginBottom: 56 }} />
      <div style={{ maxWidth: 1400 }}>${head(110)}${kick}</div>
    </AbsoluteFill>`,
    split: `<AbsoluteFill style={{ background: ${esc(ground)}, flexDirection: "row" }}>
      <div style={{ width: 760, height: "100%", background: ${esc(accent)} }} />
      <div style={{ flex: 1, padding: 110, display: "flex", flexDirection: "column", justifyContent: "center" }}>${head(104)}${kick}</div>
    </AbsoluteFill>`,
    ledger: `<AbsoluteFill style={{ background: ${esc(ground)}, padding: 110 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontFamily: ${text}, fontSize: 24, color: ${esc(ink)}, opacity: 0.6, borderBottom: \`2px solid ${accent}\`, paddingBottom: 24 }}><span>{${esc(d.name)}}</span><span>01</span></div>
      <div style={{ marginTop: 150, maxWidth: 1450 }}>${head(124)}${kick}</div>
    </AbsoluteFill>`,
  }[d.layout]
  return `// a direction's frame (docs/craft-system.md, F): ${d.name}, written by the feed's host
import { AbsoluteFill, Composition, registerRoot } from "raea";

const fonts = ${esc(fonts)};

function Frame() {
  return (
    <>
      <style>{fonts}</style>
      ${body}
    </>
  );
}

registerRoot(() => <Composition id="direction" component={Frame} width={1920} height={1080} fps={30} durationInFrames={1} />);
`
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "direction"

/** Renders a direction's frame to public/media/renders/directions/<slug>-<hash>.png, named by what it draws (kept: the
 *  same direction renders once). */
export async function renderFrame(d: Direction): Promise<string> {
  const dir = path.join(RENDERS, "directions")
  const fontDir = path.join(dir, "fonts")
  mkdirSync(fontDir, { recursive: true })
  const families = [...new Set([d.type.display, d.type.text])]
  const fonts = (await Promise.all(families.map((f) => fontFaces(f, fontDir)))).filter(Boolean).join("\n")
  const source = frameTsx(d, fonts)
  const name = `${slug(d.name)}-${createHash("sha1").update(source).digest("hex").slice(0, 10)}`
  const png = path.join(dir, `${name}.png`)
  if (!existsSync(png)) {
    const tsx = path.join(dir, `${name}.tsx`)
    writeFileSync(tsx, source)
    await new Promise<void>((ok, fail) =>
      execFile(process.env.RAEA_BIN ?? "raea", ["render", tsx, "--frame", "0", "-o", png], { maxBuffer: 8 << 20 }, (err, out, e) => (err || /^REFUSED/m.test(out) ? fail(new Error(`raea render: ${out.match(/^REFUSED.*$/m)?.[0] ?? (e || err)}`.slice(0, 400))) : ok())),
    )
  }
  return `renders/directions/${name}.png`
}

const DERIVE = `You are the Director on this raea project. The deliverable named below has no committed look yet. Derive five to seven different directions for it: real alternatives a person would choose between, each a different idea of how the piece looks and moves, not five shades of one idea. Follow the brief (who it's for, what they should believe, the mode, the voice) and the person's taste above; every direction has to suit them.

Answer with JSON only:
{"directions": [{"name": "two or three words", "idea": "one sentence: what it makes the viewer feel, and how", "palette": {"ground": "#rrggbb", "ink": "#rrggbb", "accent": "#rrggbb"}, "type": {"display": "a Google Fonts family for headlines", "text": "a Google Fonts family for small type"}, "layout": "poster|centered|split|ledger", "camera": "how camera and light behave, a few words", "headline": "the frame's headline, a few words taken from the brief", "kicker": "one short line under it, from the brief"}]}

Rules: ink must read on ground (strong contrast). The headline is a line the piece itself could say to its audience, made from the brief's logline and what they should believe; the kicker is a short line of the same kind. Never use the brief's field names, its mode, voice or deliverable, or its instructions as either; never invent a claim, number or name. Vary layout, palette and type across the set.`

/** Five to seven directions for a deliverable, from the brief and taste (the agent model, Kimi). */
export async function derive(project: string, brief: string, deliverable: string): Promise<Direction[]> {
  // the starter's placeholder under ## Look is an instruction to the person, not part of the brief
  const ctx = await context(project, brief.replace(`${LOOK_HINT}\n`, ""))
  const out = (await ask(DERIVE, ctx, `The deliverable: ${deliverable}.`, "directions")) as { directions?: Partial<Direction>[] }
  const all = (out.directions ?? []).map(clean).filter((d): d is Direction => !!d)
  if (all.length < 3) throw new Error(`the Director derived ${all.length} usable directions; it needs at least three`)
  return all.slice(0, 7)
}

/** Deals three of the directions with a seed and renders their frames. */
export async function dealt(directions: Direction[], seed: string, seen: number[] = []): Promise<{ dealt: number[]; frames: Record<number, string> }> {
  const picks = deal(directions.length, seed, 3, seen)
  const frames: Record<number, string> = {}
  for (const i of picks) frames[i] = await renderFrame(directions[i])
  return { dealt: picks, frames }
}
