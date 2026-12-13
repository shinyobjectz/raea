// What `raea fingerprint score` prints, read back (apps/fingerprint in raea): per piece a line with its file, length,
// the fingerprint that judged it, how many moments to look at and how many hold a post back, then a line per moment
// ("  0:04-0:17  clip: "harsh clipped distorted audio" (strong, gating; the clipping check found none)"); with --was,
// how many of the cut before's flags this one fixed; "judged by NAME: why"; and raea check's count. An agent often cuts
// the output short (| tail, | grep -v), so every part is optional. Pure. The host counts the verbs a command ran with
// fingerprintVerbs (host/fingerprint-uses.ts).

export interface Flag {
  from: number
  to: number
  axis: string
  words?: string
  /** strong or weak, when raea says */
  strength?: string
  /** the axis holds a post back (gating), or only says (advice, or its words alone) */
  gating: boolean
}

export interface Piece {
  file: string
  length?: string
  fp: string
  moments: number
  gating: number
  flags: Flag[]
}

export interface Score {
  pieces: Piece[]
  judged?: { fp: string; why: string }
  against?: { fixed: number; of: number }
  /** raea check's findings, when the run printed its count */
  checks?: number
  /** `raea fingerprint which`'s answer */
  which?: { fp: string; why?: string }
}

/** "1:05" or "0:04.5" in seconds. */
export const secs = (t: string) => {
  const [m, s] = t.split(":")
  return Number(m) * 60 + Number(s)
}

/** Seconds as the feed writes a moment: 0:06. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

const HEAD = /^(.+?) \((\d+:\d\d(?::\d\d)?)\), fingerprint ([\w-]+): (\d+) moments? to look at(?:, (\d+) gating)?/
const FLAG = /^\s+(\d+:\d\d(?:\.\d+)?)(?:-(\d+:\d\d(?:\.\d+)?))?\s+([a-z][a-z -]*?): "([^"]*)" \(([^)]*)\)/
const JUDGED = /^judged by ([\w-]+): (.+)$/
const AGAINST = /^against the cut before: (\d+) of (\d+) flags? fixed/
const CHECKS = /^checks: (\d+|no) findings?/

export function readScore(text: string): Score {
  const out: Score = { pieces: [] }
  const lines = text.split("\n")
  let piece: Piece | undefined
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/\r$/, "")
    const h = HEAD.exec(l.trim())
    if (h) {
      piece = { file: h[1], length: h[2], fp: h[3], moments: Number(h[4]), gating: Number(h[5] ?? 0), flags: [] }
      out.pieces.push(piece)
      continue
    }
    const f = FLAG.exec(l)
    if (f && piece) {
      const how = f[5]
      piece.flags.push({ from: secs(f[1]), to: secs(f[2] ?? f[1]), axis: f[3], words: f[4], strength: /\b(strong|weak)\b/.exec(how)?.[1], gating: /\bgating\b/.test(how) })
      continue
    }
    const j = JUDGED.exec(l.trim())
    if (j) out.judged = { fp: j[1], why: j[2] }
    const a = AGAINST.exec(l.trim())
    if (a) out.against = { fixed: Number(a[1]), of: Number(a[2]) }
    const c = CHECKS.exec(l.trim())
    if (c) out.checks = c[1] === "no" ? 0 : Number(c[1])
    // `raea fingerprint which`: the name alone on a line, then "  why: …"
    const w = /^\s+why: (.+)$/.exec(l)
    if (w && i > 0 && /^[\w-]+\s*$/.test(lines[i - 1])) out.which = { fp: lines[i - 1].trim(), why: w[1] }
  }
  return out
}

/** A command with its quoted strings blanked, except a `sh -c "…"`'s, so a grep for "raea fingerprint score" or an
 *  antsy run's --for "…" isn't read as a run of it. */
const unquoted = (cmd: string) => cmd.replace(/(?<!-c\s)(["'])(?:(?!\1)[^\\]|\\.)*\1/g, (q) => " ".repeat(q.length))

const VALUED = /^(--was|--sheet|--profile|--as|-o|--out|--project|--axis|--at|--words|--box|--fp)$/

/** The fingerprint verbs a shell command ran (through cd, &&, antsy run … --, a loop), each with the file after it
 *  when it names one; a verb's --help is reading its usage, not running it. */
export function fingerprintVerbs(cmd: string): { verb: string; file?: string }[] {
  const bare = unquoted(cmd)
  return [...bare.matchAll(/\braea fingerprint ([a-z][\w-]*)((?:[ \t]+[^\s|;&]*)*)/g)].flatMap((m): { verb: string; file?: string }[] => {
    // the words after the verb, as the command wrote them (quoted file names too)
    const rest = cmd.slice(m.index! + m[0].length - m[2].length, m.index! + m[0].length)
    const words = (rest.match(/"[^"]*"|'[^']*'|[^\s|;&]+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, ""))
    if (words.some((w) => w === "--help" || w === "-h")) return []
    // the piece itself: not a flag, nor a flag's value (--was the cut before, --sheet where the boxes go)
    const file = words.find((w, i) => !w.startsWith("-") && !w.startsWith("$") && !VALUED.test(words[i - 1] ?? "") && /\.[a-z0-9]{2,4}$/i.test(w))
    return [{ verb: m[1], ...(file ? { file } : {}) }]
  })
}

/** The axes a piece's flags would hold a post back on, strongest first, each once. */
export function holdsBack(p: Piece): string[] {
  const held = p.flags.filter((f) => f.gating && f.strength !== "weak")
  return [...new Set(held.map((f) => f.axis))]
}
