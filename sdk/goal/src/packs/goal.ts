// The rule packs (MK29, MK38; Rust's goal gates until 11-29, now here alone): any goal held to its rules,
// from what's on disk and what a fresh critic said, never from the agent that did the work (11-26, Shane: "it can't
// stop unless all the goals pass").
//   run    the command exits 0 in the brief's folder, within its timeout (300 s by default), run again each time
//   says   a fresh critic (`raea goal judge`) found it true of the work, after the work's last change
//   (file rules are deliverables: the deliverables pack holds them)
// The critic's verdict is review/judge/NAME.json (the goal's name): {at, by, goal, rules: {ID: {pass, why}}}.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { check, found } from "raea/check"
import { type Contract, nameOf, type Said, saysOf } from "../contract.ts"
import type { Job } from "../facts.ts"
import { RAEA } from "../media.ts"

/** where a goal's critic verdict is kept, relative to the brief */
export const verdictPath = (g: Contract) => `review/judge/${nameOf(g)}.json`
export const TIMEOUT = 300
/** folders that aren't the work: what the job writes about itself, and what tools keep */
const NOT_WORK = new Set(["review", ".git", "node_modules", ".raea", "target", ".cache", ".raea-cloud"])

/** what a check keeps beside a file it read (its report, its words, its scene): a reading of the work, not a change
 *  to it. A done check that heard a cut's words wrote them beside it, and the critic's verdict of a minute before read
 *  as older than the work (12-01) */
const READING = /\.(check|words|scene|floor|montage)\.json$/

/** when the work last changed (ms): the newest file under dir, its own bookkeeping left out (a bounded walk) */
export function newest(dir: string): number | null {
  let best: number | null = null
  const stack = [dir]
  let seen = 0
  while (stack.length) {
    const d = stack.pop()!
    let names: string[] = []
    try {
      names = readdirSync(d)
    } catch {
      continue
    }
    for (const name of names) {
      if (++seen > 20_000) return best
      const p = path.join(d, name)
      let st
      try {
        st = statSync(p)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        if (!(d === dir && NOT_WORK.has(name)) && name !== "node_modules" && name !== ".git") stack.push(p)
      } else if (st.isFile() && name !== "NOTES.md" && !READING.test(name)) best = Math.max(best ?? 0, st.mtimeMs)
    }
  }
  return best
}

type Verdict = { at: number; by: string; goal?: string; rules: Record<string, { pass: boolean; why: string } | undefined> }
export function verdict(dir: string, g: Contract): Verdict | null {
  try {
    return JSON.parse(readFileSync(path.join(dir, verdictPath(g)), "utf8")) as Verdict
  } catch {
    return null
  }
}

const goalOf = (j: Job): Contract | null => j.contract

export const runPack = check<Job>({ id: "run", text: "each command rule exits 0", over: "job", at: ["done"] }, async (j) => {
  for (const r of goalOf(j)?.rules ?? []) {
    if (!r.run) continue
    const { ok, said } = await j.run(r.run, r.timeout ?? TIMEOUT)
    if (!ok) found({ says: `${r.id}: \`${r.run}\` ${said}`, about: [r.id] })
  }
})

export const saysPack = check<Job>({ id: "says", text: "each `says` rule found true by a fresh critic after the work's last change", over: "job", at: ["done"] }, async (j) => {
  const says = saysOf(goalOf(j) ?? null)
  if (!says.length) return
  const v = verdict(j.root, j.contract!)
  const changed = newest(j.root)
  // at whole seconds, as the verdict keeps its time: work saved in the second the critic was asked counts as judged
  const fresh = !!v && (changed === null || v.at >= Math.floor(changed / 1000))
  for (const r of says) {
    const one = v?.rules?.[r.id]
    const fix = `raea goal judge${j.contract?.name ? ` --goal ${j.contract.name}` : ""}`
    if (!v) found({ says: `${r.id}: not judged yet`, about: [r.id], fix })
    else if (!one) found({ says: `${r.id}: the last judging didn't cover it`, about: [r.id], fix })
    else if (!fresh) found({ says: `${r.id}: the work changed after the critic judged it`, about: [r.id], fix })
    else if (!one.pass) found({ says: `${r.id}: a fresh critic found it not true yet: ${one.why}`, about: [r.id] })
  }
})

/** what the critic is asked: the goal, each `says` rule by id, and the answer's shape. It reads; it changes nothing */
export function prompt(g: Contract, dir: string): string {
  const rules = saysOf(g).map((r) => `- ${r.id}: ${r.says}`)
  return `You are a fresh critic. You did none of this work and owe it nothing. The work is in ${dir}: read whatever you need there (its files, its renders, NOTES.md), and change nothing.\n\nThe goal, as the person said it: ${g.aim ?? nameOf(g)}\n\nFor each rule below, decide whether it is true of the work as it is on disk now. Count it true only when you have seen it hold; if you can't tell, it isn't true yet. Say why in one sentence, naming what you looked at.\n\n${rules.join("\n")}\n\nAnswer last with one JSON object and nothing after it: {"rules": {"ID": {"pass": true, "why": "..."}}}`
}

/** the verdict: the object around the text's last "rules" key (a critic may think aloud, or quote the shape, first) */
export function lastVerdict(text: string): Verdict | null {
  const key = text.lastIndexOf('"rules"')
  if (key < 0) return null
  for (let open = text.lastIndexOf("{", key); open >= 0; open = text.lastIndexOf("{", open - 1)) {
    let depth = 0
    let inStr = false
    for (let i = open; i < text.length; i++) {
      const ch = text[i]
      if (inStr) {
        if (ch === "\\") i++
        else if (ch === '"') inStr = false
        continue
      }
      if (ch === '"') inStr = true
      else if (ch === "{") depth++
      else if (ch === "}" && --depth === 0) {
        try {
          const v = JSON.parse(text.slice(open, i + 1))
          if (v && typeof v.rules === "object") return v
        } catch {}
        break
      }
    }
  }
  return null
}

export const BY = ["claude", "kimi", "clef"] as const
/** the critic when none is named: clef where an agent key is set (a raea cloud box, whose shell has no Claude
 *  sign-in: 12-01, every judging there answered "Not logged in"), else Claude Code */
export const critic = () => (process.env.RAEA_AGENT_KEY && process.env.RAEA_API ? "clef" : "claude")

const PIECE = /[\w@./-]+\.(?:mp4|mov|webm|m4v|png|jpe?g|webp|wav|mp3|m4a)\b/gi
const VIDEO = /\.(?:mp4|mov|webm|m4v)$/i
/** the videos under out/, newest first */
function made(dir: string): string[] {
  const out: { f: string; at: number }[] = []
  const walk = (d: string) => {
    for (const e of existsSync(d) ? readdirSync(d, { withFileTypes: true }) : []) {
      const f = path.join(d, e.name)
      if (e.isDirectory()) walk(f)
      else if (VIDEO.test(e.name)) out.push({ f, at: statSync(f).mtimeMs })
    }
  }
  walk(path.join(dir, "out"))
  return out.sort((x, y) => y.at - x.at).map((x) => path.relative(dir, x.f))
}
/** clef-omni as the critic (`raea ask`, paid as ask is): it watches and hears a piece, and reads no folder. A rule is
 *  asked of the files it names, in its "from A s to B s" window if it has one, else of every video under out/ (the
 *  newest CLEF_PIECES), and passes when it's true of each; the rules about one piece go in one call */
const CLEF_PIECES = 12
export function clefVerdict(g: Contract, dir: string, ask = askClef): Verdict["rules"] {
  const all = made(dir)
  const groups = new Map<string, { file: string; from?: string; to?: string; rules: Said[] }>()
  const pieces = new Map<string, string[]>()
  for (const r of saysOf(g)) {
    const named = [...new Set(r.says.match(PIECE) ?? [])].filter((f) => existsSync(path.join(dir, f)))
    const files = named.length ? named : all.slice(0, CLEF_PIECES)
    const w = /from (\d+(?:\.\d+)?) s to (?:(\d+(?:\.\d+)?) s|its end)/.exec(r.says)
    pieces.set(r.id, files)
    for (const file of files) {
      const key = [file, w?.[1], w?.[2]].join("\u001f")
      const at = groups.get(key) ?? { file, from: w?.[1], to: w?.[2], rules: [] }
      at.rules.push(r)
      groups.set(key, at)
    }
  }
  const got = new Map<string, { pass: boolean; why: string }[]>()
  for (const k of groups.values()) {
    const answers = ask(dir, k.file, k.rules.map((r) => r.says), k.from, k.to)
    k.rules.forEach((r, i) => got.set(r.id, [...(got.get(r.id) ?? []), { pass: answers[i]?.choice === "true" && !answers[i]?.problem, why: `${k.file}: ${answers[i]?.problem ?? answers[i]?.says ?? "no answer"}` }]))
  }
  const rules: Verdict["rules"] = {}
  for (const r of saysOf(g)) {
    const a = got.get(r.id) ?? []
    const open = a.filter((x) => !x.pass)
    rules[r.id] = !pieces.get(r.id)?.length
      ? { pass: false, why: "clef watches and hears a piece, and this rule names no file on disk while out/ holds no video: name the file in the rule, or judge it --by claude where Claude Code is signed in" }
      : { pass: !open.length, why: (open.length ? open : a).map((x) => x.why).join("; ") }
  }
  return rules
}
type Answer = { choice?: string; says?: string; problem?: string | null }
function askClef(dir: string, file: string, says: string[], from?: string, to?: string): Answer[] {
  const r = spawnSync(RAEA, ["ask", file, ...says, "--choose", "true,false", "--json", ...(from ? ["--from", from] : []), ...(to ? ["--to", to] : [])], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 })
  if (r.error) throw new Error(`couldn't run raea ask: ${r.error.message}`)
  const rows = String(r.stdout ?? "").split("\n").flatMap((l) => { try { const o = JSON.parse(l); return o.answer ? [o as Answer] : [] } catch { return [] } })
  if (rows.length !== says.length) throw new Error(`raea ask answered ${rows.length} of ${says.length} about ${file}: ${String(r.stderr ?? "").trim().slice(-300) || String(r.stdout ?? "").trim().slice(-300)}`)
  return rows
}

/** one fresh critic over a goal's `says` rules (`raea goal judge`): its verdict kept at review/judge/NAME.json,
 *  stamped with when it was asked (so work changed while it judged counts as changed after) */
export function judge(g: Contract, dir: string, by: string): Verdict {
  if (!saysOf(g).length) throw new Error(`goal ${nameOf(g)} has no \`says\` rules; its \`run\` and \`file\` rules are held by raea goal check`)
  if (!(BY as readonly string[]).includes(by)) throw new Error(`--by ${by}: the critics are ${BY.join(", ")}`)
  const asked = Math.floor(Date.now() / 1000)
  if (by === "clef") return keep(g, dir, { at: asked, by, goal: g.aim ?? nameOf(g), rules: clefVerdict(g, dir) })
  const p = prompt(g, dir)
  const r = by === "claude" ? spawnSync("claude", ["-p", p, "--allowedTools", "Read Grep Glob", "--output-format", "json"], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 }) : spawnSync("kimi", ["-p", p], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 26 })
  if (r.error) throw new Error(`couldn't run ${by}: ${r.error.message} (is its CLI installed and signed in?)`)
  let words = String(r.stdout ?? "")
  try {
    const o = JSON.parse(words)
    if (typeof o.result === "string") words = o.result
  } catch {}
  const v = lastVerdict(words)
  if (!v) throw new Error(`${by} answered no verdict: ${words.slice(-300).trim()}`)
  return keep(g, dir, { ...v, at: asked, by, goal: g.aim ?? nameOf(g) })
}
function keep(g: Contract, dir: string, out: Verdict): Verdict {
  const file = path.join(dir, verdictPath(g))
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`)
  return out
}

export const hasVerdict = (dir: string, g: Contract) => existsSync(path.join(dir, verdictPath(g)))
