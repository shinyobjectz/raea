// The cut packs (docs/goal.feature MK25-MK27, MK38; Rust's cut gates until 11-29, now here alone): a client's brief as rules
// (`goal: cut({ cut: {...} })`), held from what's on disk and heard, never from what the agent says.
//   quotes   every rule's `from` is in the brief's text, word for word
//   count    as many cuts as the brief asks for, or an `open` item about "count" a person answered
//   open     each open item answered, with who answered it
//   shape    each delivered cut in its format and length
//   say      every phrase each cut must say, heard or shown; `every: false` phrases once across the cuts
//   never    no banned phrase heard or shown
//   cta      each cut ends on the CTA (in its last `within` seconds, 8 by default), heard or shown
import { interviewFindings } from "./interview.ts"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { check, type Finding, found, readFinding } from "raea/check"
import type { CutGoal, CutPlan } from "raea/brief.gen"
import type { FileFacts, Job, Manifest } from "../facts.ts"
import { has, inOrder, joined, norm, SAY_GAP, saidAt } from "../text.ts"
import { quote } from "../text.ts"
import { fileOf, formatsOf } from "../cut-files.ts"
export { deliverables, fileOf } from "../cut-files.ts"
import { asDigits } from "./numbers.ts"

const CTA_WITHIN = 8
/** how much of the CTA a run of words must have, in order */
const CTA_SHARE = 0.85

export const ratio = (f: string): [number, number] | null => {
  const [w, h] = f.split(":").map((x) => Number(x.trim()))
  return w > 0 && h > 0 ? [w, h] : null
}
export const secondsOf = (c: CutGoal, p: CutPlan) => p.seconds ?? c.seconds ?? null

/** every rule and the brief's words it quotes */
export function quotes(c: CutGoal): [string, string][] {
  const q: [string, string][] = []
  if (c.count) q.push(["count", c.count.from])
  for (const [what, list] of [["say", c.say ?? []], ["never", c.never ?? []]] as const) for (const p of list) q.push([`${what} "${p.text}"`, p.from])
  if (c.cta) {
    q.push(["cta", c.cta.from])
    for (const line of c.cta.also ?? []) q.push([`cta "${line}"`, line])
  }
  for (const o of c.open ?? []) q.push([`open "${o.question}"`, o.from])
  return q
}

/** the cut a delivered file is, and its format, when it's one of the brief's */
export function cutOf(c: CutGoal, rel: string): { plan: CutPlan; format: string } | null {
  for (const p of c.cuts ?? []) for (const format of formatsOf(c, p)) if (fileOf(p, format) === rel) return { plan: p, format }
  return null
}

/** what a file shows: each text of its render manifest, normed, and the second it's first on screen */
export function shown(m: Manifest | null): [string, number][] {
  if (!m) return []
  const fps = m.fps && m.fps > 0 ? m.fps : 30
  const out: [string, number][] = []
  for (const fr of m.frames ?? [])
    for (const t of fr.text ?? []) {
      const s = norm(t.text ?? "")
      if (s && (t.opacity ?? 1) > 0.05 && !out.some(([o]) => o === s)) out.push([s, fr.frame / fps])
    }
  return out
}

/** what each frame from `from` (s) on shows, its texts read together in the order drawn: an end card draws its CTA as
 *  lines (12-04, client E run 4: "Make your Wishlist and organize your Gift Exchange on client E." over "It's free.", each
 *  alone under the CTA's share, and a cut ending on its CTA was failed for none) */
function shownTogether(m: Manifest | null, from: number): string[] {
  if (!m) return []
  const fps = m.fps && m.fps > 0 ? m.fps : 30
  const out = new Set<string>()
  for (const fr of m.frames ?? []) {
    if (fr.frame / fps < from) continue
    const s = (fr.text ?? []).filter((t) => (t.opacity ?? 1) > 0.05).map((t) => norm(t.text ?? "")).filter(Boolean).join(" ")
    if (s) out.add(s)
  }
  return [...out]
}

const cutJob = (j: Job) => (j.contract?.kind === "cut" ? (j.contract.cut ?? null) : null)
const cutFile = (f: FileFacts) => {
  const c = f.contract?.kind === "cut" ? f.contract.cut : undefined
  const at = c ? cutOf(c, f.path) : null
  return c && at ? { c, ...at } : null
}

/** what a cut says and shows */
async function heardOf(f: FileFacts) {
  // numbers said in words as the brief writes them ("save sixty" is SAVE60, "sixty dollars" $60): 12-05, client D run 10
  // one word heard can be two as the brief writes it, and the brief's line is split on its spaces: "example.com" is "example
  // com", "$60" is "60 dollars" (12-06, client D: the whole CTA said, read as 73% of it, so every such cut was an ERROR)
  const words = asDigits(await f.words()).flatMap((w) => norm(w.text).split(" ").filter(Boolean).map((text) => ({ ...w, text })))
  return { spoken: words.map((w) => w.text), times: words, screen: shown(f.manifest) }
}
const onScreen = (s: string, p: string, gap: number) => saidAt(s.split(" "), p, gap) !== null

export const quotesPack = check<Job>({ id: "quotes", text: "every rule quotes the brief's own words", over: "job", at: ["edit", "done"] }, async (j) => {
  const c = cutJob(j)
  if (!c) return
  const file = path.resolve(j.root, c.brief)
  if (!existsSync(file)) return found({ says: `no brief text at ${c.brief}: pdftotext -layout BRIEF.pdf ${c.brief}`, fix: `pdftotext -layout BRIEF.pdf ${c.brief}` })
  const text = norm(readFileSync(file, "utf8"))
  const unfound = quotes(c).filter(([, from]) => !has(text, norm(from)))
  if (unfound.length) found({ says: `not in the brief's text, word for word: ${unfound.map(([what, from]) => `${what} ("${quote(from, 60)}")`).join("; ")}` })
})

export const countPack = check<Job>({ id: "count", text: "as many cuts as the brief asks for, or a person's answer saying why not", over: "job", at: ["edit", "done"] }, async (j) => {
  const c = cutJob(j)
  if (!c?.count) return
  const have = c.cuts?.length ?? 0
  if (have >= c.count.value) return
  // answered: it holds nothing here, but it's said, so raea cloud can show a person a brief made smaller by an answer
  // the agent may have written itself (the brief is gospel: only a person lowers its numbers)
  const answer = (c.open ?? []).find((o) => o.about === "count" && o.answer?.trim())
  if (answer) return found({ level: "note", says: `${have} of the brief's ${c.count.value} cuts, as answered: ${answer.answer}${answer.by ? ` (${answer.by})` : ""}` })
  found({ says: `${have} cuts planned; the brief asks for ${c.count.value} ("${c.count.from}"): plan them, or add an \`open\` item about "count" with no answer and ask it at the stop as a [TO CONFIRM] line: only a person's reply, in their words and with who gave it, answers it, never one you write for them` })
})

export const openPack = check<Job>({ id: "open", text: "every open item answered by a person", over: "job", at: ["publish", "done"] }, async (j) => {
  for (const o of cutJob(j)?.open ?? []) if (!o.answer?.trim()) found({ says: `unanswered: ${o.question} (brief: "${o.from}"): ask it at the stop as a [TO CONFIRM] line, and write its answer only from a person's reply, in their words and with who gave it, never one you write for them`, about: o.about ? [o.about] : [] })
})

export const shapePack = check<FileFacts>({ id: "shape", text: "each cut in its format and length", over: "file", at: ["render", "publish", "done"] }, async (f) => {
  const at = cutFile(f)
  if (!at) return
  if (f.manifest && f.made && f.kind === "video") {
    const file = path.resolve(f.root, at.c.brief)
    const source = file.startsWith(f.root + path.sep) && existsSync(file) ? readFileSync(file, "utf8") : ""
    for (const issue of interviewFindings([source, f.contract?.aim, at.plan.angle, at.plan.hook].join("\n"), f.manifest)) found(issue)
  }
  const want = ratio(at.format)
  if (!f.width || !f.height) return found({ says: "not an MP4 or MOV with a video track" })
  const wrong: string[] = []
  if (want && Math.abs(f.width / f.height / (want[0] / want[1]) - 1) > 0.02) wrong.push(`${f.width}x${f.height} isn't ${at.format}`)
  const len = secondsOf(at.c, at.plan)
  if (len && f.seconds !== null && (f.seconds + 0.05 < len[0] || f.seconds > len[1] + 0.05)) wrong.push(`${f.seconds.toFixed(1)} s isn't ${len[0]}-${len[1]} s`)
  if (wrong.length) found({ says: wrong.join("; ") })
})

export const sayPack = check<FileFacts>({ id: "say", text: "every phrase the brief says each cut says, heard or shown", over: "file", at: ["render", "publish", "done"], needs: "words" }, async (f) => {
  const at = cutFile(f)
  if (!at?.c.say?.length) return
  const { spoken } = await heardOf(f)
  const together = shownTogether(f.manifest, 0)
  const on = (p: string) => saidAt(spoken, p, SAY_GAP) !== null || together.some((s) => onScreen(s, p, SAY_GAP))
  let missing = at.c.say.filter((p) => p.every !== false && !on(norm(p.text)))
  // what no manifest text holds is read off the frames: a 3D shot's lettering (a Text3d, a logo on a mug) is drawn, not
  // laid out (12-07, round 53: "ACME" across the mug, in full view at 7.5 s, was "never says or shows"). Only when a
  // phrase is still missing, from the reading the frames and place packs keep beside the file
  if (missing.length) {
    const read = [...drawn3d(f.manifest), ...(await readOf(f))]
    missing = missing.filter((p) => !read.some((r) => r.includes(lettersOf(p.text)) && lettersOf(p.text).length > 0))
  }
  if (missing.length) found({ says: `never says or shows: ${missing.map((m) => `"${m.text}"`).join(", ")}` })
})

/** the words of each Text3D the render found in view (its type checks name the mesh by its shape, text3d("WORDS", ...)),
 *  as letters: 12-08, round 86, cream "ACME" raised on a cream mug wasn't read off the frames, and a cut that ends on it
 *  was sent back as "never says or shows" */
export function drawn3d(m: Manifest | null): string[] {
  const out = new Set<string>()
  const typed = (m?.findings ?? []).map((x) => readFinding(x)).filter((x): x is Finding => !!x?.source.startsWith("type-") && x.source !== "type-hidden")
  for (const x of typed) for (const g of x.what.matchAll(/text3d\(\\?"((?:[^"\\]|\\.)+?)\\?"/g)) out.add(lettersOf(g[1]))
  return [...out].filter(Boolean)
}

/** a line's letters and digits, as the frame reader gives them (it drops spaces: "ACMEMUG") */
const lettersOf = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "")
/** each frame's text read off the export, as letters; none when nothing here reads frames */
async function readOf(f: FileFacts): Promise<string[]> {
  try {
    const sc = await f.scene()
    return sc.scenes.map((x) => lettersOf(((x as { texts?: unknown[][] } | null)?.texts ?? []).map((l) => String(l[4] ?? "")).join(" ")))
  } catch {
    return []
  }
}

export const neverPack = check<FileFacts>({ id: "never", text: "no banned phrase heard or shown", over: "file", at: ["render", "publish", "done"], needs: "words" }, async (f) => {
  const at = cutFile(f)
  if (!at?.c.never?.length) return
  const { spoken, times, screen } = await heardOf(f)
  for (const p of at.c.never) {
    const n = norm(p.text)
    const i = saidAt(spoken, n, 1)
    if (i !== null) {
      found({ says: `"${p.text}" heard at ${times[i].start.toFixed(1)} s (brief: ${p.from})`, seconds: times[i].start })
      continue
    }
    const s = screen.find(([s]) => onScreen(s, n, 1))
    if (s) found({ says: `"${p.text}" on screen at ${s[1].toFixed(1)} s (brief: ${p.from})`, seconds: s[1] })
  }
})

export const ctaPack = check<FileFacts>({ id: "cta", text: "each cut ends on the CTA", over: "file", at: ["render", "publish", "done"], needs: "words" }, async (f) => {
  const at = cutFile(f)
  const cta = at?.c.cta
  if (!cta) return
  const { times } = await heardOf(f)
  const within = cta.within ?? CTA_WITHIN
  const end = f.seconds ?? times[times.length - 1]?.end ?? 0
  const last = times.filter((w) => w.end >= end - within).map((w) => norm(w.text))
  const share = (line: string, got: string[]) => {
    const want = norm(line).split(" ")
    return inOrder(want, joined(got, want).map(([w]) => w))
  }
  const lines = [cta.text, ...(cta.also ?? [])]
  const heard = lines.map((l) => share(l, last))
  const best = Math.max(0, ...heard)
  const line = best > 0 ? lines[heard.indexOf(best)] : cta.text
  // said and shown together: 12-05, client D run 10, the host said "use code SAVE60 for sixty dollars off your first" as the
  // end card showed "Code SAVE60: $60 off your first year", and neither alone was 85% of the line
  const late = shownTogether(f.manifest, end - within)
  const shownLate = late.some((s) => lines.some((l) => share(l, s.split(" ")) >= CTA_SHARE || share(l, [...last, ...s.split(" ")]) >= CTA_SHARE || share(l, [...s.split(" "), ...last]) >= CTA_SHARE))
  if (best < CTA_SHARE && !shownLate) {
    // the takes that say it, so the fix is one `raea cut` away (12-05, a street interview run: every cut ended on a host take
    // that says "download the app", while two other takes say the brief's "Go to the site" line word for word)
    const takes = takesSaying(f.root, lines)
    const where = takes.length ? `; said in ${takes.map((t) => `${t.take} at ${t.at.toFixed(1)} s`).join(", ")}: cut it from there` : "; no take says it: show it on the end card"
    found({ says: `no CTA in its last ${within.toFixed(0)} s (${(best * 100).toFixed(0)}% of the nearest one's words heard there): "${line}"${where}`, seconds: [Math.max(0, end - within), end] })
  }
})

/** the takes in footage/ whose words say one of `lines` (CTA_SHARE of its words in order, inside a window a little longer
 *  than it), the closest first, three at most */
export function takesSaying(root: string, lines: string[]): { take: string; at: number; share: number }[] {
  const dir = path.join(root, "footage")
  if (!existsSync(dir)) return []
  const out: { take: string; at: number; share: number }[] = []
  let names: string[] = []
  try {
    names = readdirSync(dir).filter((n) => n.endsWith(".words.json"))
  } catch {
    return []
  }
  const wants = lines.map((l) => norm(l).split(" ").filter(Boolean)).filter((w) => w.length)
  for (const n of names) {
    let ws: { text: string; start_ms: number; end_ms?: number }[] = []
    try {
      ws = JSON.parse(readFileSync(path.join(dir, n), "utf8"))
    } catch {
      continue
    }
    if (!Array.isArray(ws)) continue
    const heard = asDigits(ws.map((w) => ({ text: String(w.text ?? ""), start: w.start_ms / 1000, end: (w.end_ms ?? w.start_ms) / 1000 })))
    // one token per word of norm's (it makes "acme.com" two), each at its word's time
    const flat = heard.flatMap((w) => norm(w.text).split(" ").filter(Boolean).map((t) => ({ t, start: w.start })))
    const toks = flat.map((x) => x.t)
    let best: { at: number; share: number } | null = null
    for (const want of wants)
      for (let i = 0; i < toks.length; i++) {
        if (!want.includes(toks[i])) continue
        const win = toks.slice(i, i + want.length + 3)
        const sh = inOrder(want, joined(win, want).map(([w]) => w))
        if (sh >= CTA_SHARE && (!best || sh > best.share)) best = { at: flat[i].start, share: sh }
      }
    if (best) out.push({ take: n.replace(/\.words\.json$/, ""), ...best })
  }
  return out.sort((a, b) => b.share - a.share).slice(0, 3)
}

/** a phrase one cut is enough for (`every: false`): some delivered cut says or shows it */
export const sayOncePack = check<Job>({ id: "say-once", text: "each phrase one cut is enough for, said or shown by one", over: "job", at: ["publish", "done"], needs: "words" }, async (j) => {
  const c = cutJob(j)
  const once = (c?.say ?? []).filter((p) => p.every === false)
  if (!c || !once.length) return
  const cuts = j.files.filter((f) => cutOf(c, f.path))
  const heard = await Promise.all(cuts.map(async (f) => ({ ...(await heardOf(f)), together: shownTogether(f.manifest, 0) })))
  for (const p of once) {
    const n = norm(p.text)
    const by = heard.some(({ spoken, together }) => saidAt(spoken, n, SAY_GAP) !== null || together.some((s) => onScreen(s, n, SAY_GAP)))
    if (!by) found({ says: `no cut says or shows "${p.text}" (brief: "${p.from}")` })
  }
})
