// What an agent's steps say about the work, for the working view's desktop (workos.js). Read from the live stream's
// tool calls (their commands, files and edits) and what the commands printed back (rawOutput): which cut it's on and
// where in it, the words spoken and shown in that cut, what raea's checks found, the parts of the project it reads and
// changes, and how a render went.
//
// Nothing here is put on the page as it came: a command, a path or a file name never is (11-25, Shane: "too much cruft
// and technical jargon everywhere"). A cut is named by the naming convention (deliver.js partsOf: client_concept_
// variant_v#_size, so mewlington_angle1_vetbill_pickle_hooka_hostlines_v2_9x16 is "Angle 1 · Vetbill · Pickle · Hook A ·
// Hostlines"), a part by its words (components/BrackenvoleUI.tsx is "Brackenvole UI"), a finding by the sentence raea wrote
// for it (“Book for your dog or cat.” covers a person), and the words in a cut by its own transcript.
//
// Plain functions with no imports, so test/workread.test.ts runs them on the real streams' shapes: Gemini's
// rawInput.command_line and rawOutput {commandLine, exitCode, combinedOutput}; Claude Code's rawInput.command and its
// edits' old_string / new_string.
//
//   readCall(u)            -> what one tool call is doing (act, cut, time, parts, stills it asked for, an edit's words)
//   readOutput(text, call) -> what its command printed (words with times, findings, a check's totals, stills written,
//                             a render's end)
//   cutOf(name)            -> { key, name, v, size } for a cut's file or composition name, or null

/* ---------- names ---------- */

// the words a project uses (its brief, its title), so a name written run together ("buttervsyogurt", "nycpetparents")
// is read as the words it was made of ("Butter vs yogurt", "NYC pet parents"); learnWords(lexiconOf(p)) before reading
// (11-30, the critic: "Cut names are run-together words, such as Buttervsyogurt and Nycpetparents")
const BASE_WORDS = "the an of and or vs to for your my our you we he she it is in on at by with no not off new old first last best more less how why what who when where this that one two day night year host hook line lines text response reaction demo product question organic sound bite stack mashup trend edible scent battle fake face gift wrong vote voted secret santa wish wishlist exchange butter yogurt pet parents dog cat vet bill roast price drop surprise story interview video clip cut final short long cold open end card call action testimonial review unboxing challenge tutorial before after split screen street hot take tip hack routine morning love hate real honest test taste blind judge pick winner caption captions title intro outro anxiety walkthrough browse search item phone app onboarding closeup mockup payoff voiceover wishlists confirmation add cute"
const BASE = new Set(BASE_WORDS.split(" "))
const LEX = new Set(BASE)
const CAPS = new Set() // words only ever written in capitals (NYC, UI)
const KEEP = new Set() // names written in mixed case as one word (HeartGard)
const CLIENT = new Set() // the client's words, which a file's name starts with
const lowerSeen = new Set()
const PROPER = new Set() // words only ever written with a capital (Bianca, Gigi): a name
export function learnWords(text, client = "") {
  // (a file's or a cut's name in the text, brackenvole_a1_fakeface_v1, is the run-together words themselves: not words)
  for (const w of String(text ?? "").replace(/\S*[_/\\]\S*/g, " ").match(/[A-Za-z][A-Za-z']*[A-Za-z]|[A-Za-z]{2,}/g) ?? []) {
    const l = w.toLowerCase().replace(/'s$/, "")
    if (l.length < 2) continue
    LEX.add(l)
    if (/^[A-Z]{2,5}$/.test(w)) { if (!lowerSeen.has(l)) CAPS.add(l) } else if (/^[A-Z][a-z]/.test(w)) { if (!lowerSeen.has(l) && !BASE.has(l)) PROPER.add(l) } else { lowerSeen.add(l); CAPS.delete(l); PROPER.delete(l) }
    if (/^[A-Z][a-z]+[A-Z][a-z]+/.test(w)) KEEP.add(w)
  }
  // (its plain words, "the", "body", "pet", aren't capitalised as its name is)
  // (one project's client at a time: the page shows one project)
  CLIENT.clear()
  const c = String(client).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  for (const w of c) if (!BASE.has(w)) CLIENT.add(w)
  if (c.length > 1) { CLIENT.add(c.join("")); CLIENT.add(c.filter((w) => w !== "the").join("")) }
}
/** the words worth knowing in a project: its title, its brief's rows and cuts, its sent-back notes */
export function lexiconOf(p) {
  const out = [p?.title ?? ""]
  const walk = (x) => { if (typeof x === "string") out.push(x); else if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") Object.values(x).forEach(walk) }
  for (const r of p?.reports ?? []) walk(r?.brief)
  for (const e of p?.events ?? []) if (e?.kind === "changes") out.push(e.text ?? "")
  return out.join(" ")
}
/** the client, by the project's title ("Brackenvole — Street Interview Brief R1" is Brackenvole) */
export const clientOf = (p) => String(p?.title ?? "").split(/\s+[—–-]\s+|:/)[0].replace(/[()]/g, " ").trim()

/** a word run together, as its words: the fewest pieces the project's words make of it, an unknown stretch (three
 *  letters at least) costing a point a letter */
export function splitWord(w) {
  const t = String(w).toLowerCase()
  // (a run-together name the project's notes wrote bare, "hosthook", is still split: only a word it knows as a
  // word, or a name it saw written with capitals, is kept whole)
  if (t.length < 6 || /[^a-z]/.test(t) || BASE.has(t) || PROPER.has(t) || CAPS.has(t)) return [w]
  const best = Array(t.length + 1).fill(null)
  best[0] = { cost: 0, cuts: [] }
  for (let i = 1; i <= t.length; i++) for (let j = 0; j < i; j++) {
    if (!best[j]) continue
    // only words it knows, so a word it doesn't (confirmation) is never cut into ones it does (confirm, at)
    const piece = t.slice(j, i)
    if ((j === 0 && i === t.length) || !LEX.has(piece) || (piece.length < 3 && !SHORT_WORDS.has(piece))) continue
    const cost = best[j].cost + 1
    if (!best[i] || cost < best[i].cost) best[i] = { cost, cuts: [...best[j].cuts, piece] }
  }
  const b = best[t.length]
  return b && b.cuts.length > 1 ? b.cuts : [w]
}
const SHORT_WORDS = new Set(["vs", "of", "my", "to", "on", "in", "at", "an", "or", "is", "it", "no", "up", "we", "me", "ai", "tv", "ui"])
const cased = (w, first) => (/^[A-Z]{2,3}$/.test(w) ? w : CAPS.has(w.toLowerCase()) ? w.toUpperCase() : first || CLIENT.has(w.toLowerCase()) || PROPER.has(w.toLowerCase()) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())

// a word with a letter or number after it, as people say them: "hooka" is Hook A, "angle1" is Angle 1 (deliver.js tagOf);
// the short forms footage is named with, too: a1 is Angle 1, i5 or int5 Interview 5, hl3 Hostline 3
const SERIES = /^(hook|alt|angle|cut|take|var|variant|option|opt|concept|version|scene|shot|ad|edit|int|interview|story|look|video|hostline|clip|cam|camera)([a-h]|\d+[a-z]?)$/i
const LONG = { int: "interview", var: "variant", opt: "option", cam: "camera" }
const SHORT = { a: "Angle", i: "Interview", int: "Interview", hl: "Hostline", v: "Video", c: "Cut" }
export function tag(w) {
  const br = /^b-?roll(\d+[a-z]?)?$/i.exec(w)
  if (br) return br[1] ? `B-roll ${br[1].toUpperCase()}` : "B-roll"
  const s = isSeries(w) ? SERIES.exec(w) : null
  if (s) { const t = `${LONG[s[1].toLowerCase()] ?? s[1]} ${s[2].toUpperCase()}`; return t.charAt(0).toUpperCase() + t.slice(1) }
  const a = /^(a|i|int|hl)(\d+[a-z]?)$/i.exec(w)
  if (a) return `${SHORT[a[1].toLowerCase()]} ${a[2].toUpperCase()}`
  if (/^[a-z]+\d+$/i.test(w)) return cased(w.replace(/^([a-z]+)(\d+)$/i, "$1 $2"), true)
  return splitWord(w).map((x, i) => cased(x, i === 0)).join(" ")
}
// (a word that's a word, "add" or "take", isn't Ad D or Take ...)
const isSeries = (w) => /^b-?roll(\d+[a-z]?)?$/i.test(w) || (SERIES.test(w) && !(/[a-h]$/i.test(w) && LEX.has(w.toLowerCase()))) || /^(a|i|int|hl)\d+[a-z]?$/i.test(w)
const FINISH = new Set(["master", "final", "hq", "lq", "proxy", "export", "sheet", "contact", "thumb", "poster"])
/** a name's words, version and size, as deliver.js partsOf reads them */
function parts(base) {
  const words = []
  let v = 0, size = ""
  for (const w of String(base).split(/[-_ .]+/).filter(Boolean)) {
    let m
    if ((m = /^(\d{1,4})x(\d{1,4})$/i.exec(w))) { size = `${m[1]}:${m[2]}`; continue }
    if ((m = /^v(\d{1,3})$/i.exec(w))) { v = Number(m[1]); continue }
    if (FINISH.has(w.toLowerCase())) continue
    words.push(w)
  }
  return { words, v, size }
}
const base = (p) => String(p || "").replace(/\/+$/, "").split("/").pop() || ""
// a cut's own files: its video, its contact sheet, and what raea writes beside it
const CUT_EXT = /\.((?:sheet\.labels|sheet|render|words|check|seen|perception|faces|place|labels|frames)\.json|sheet\.jpe?g|lines\.txt|mp4|mov|m4v|webm)$/i
/** a name's own words, without the client's in front: the client's when it's known, else the first of three or more */
const ownWords = (words, min = 2) => {
  if (words.length > 1 && (CLIENT.has(words[0].toLowerCase()) || /^(19|20)\d\d$/.test(words[0]))) return words.slice(1)
  return !CLIENT.size && words.length > min && !isSeries(words[0]) ? words.slice(1) : words
}

/** a cut, by its file's or its composition's name: its key (its words, without version or size, so v1 and v2 are one
 *  cut), its plain name (without the client's word in front) and version */
export function cutOf(name) {
  const stem = base(name).replace(CUT_EXT, "")
  const { words, v, size } = parts(stem)
  if (!words.length || (!v && !size)) return null
  return { key: words.join("_").toLowerCase(), name: ownWords(words).map(tag).join(" · "), v, size }
}
const MEDIA_EXT = /\.(mov|mp4|m4v|mxf|webm|wav|mp3|m4a)$/i
/** a name's words as said: a tag stands apart ("Angle 1 · Interview 5"), plain words run together ("Share relief") */
function spoken(words, mid = false) {
  const out = []
  let run = []
  const flush = () => { if (run.length) out.push(run.map((w, i) => splitWord(w).map((x, k) => cased(x, (!mid || out.length > 0) && i === 0 && k === 0)).join(" ")).join(" ")); run = [] }
  for (const w of words) { if (isSeries(w)) { flush(); out.push(tag(w)) } else run.push(w) }
  flush()
  return out.join(" · ")
}
/** footage the agent was given (media/refs, media/raw, its b-roll and clips; a sheet or a transcript of one is that
 *  footage too): "Angle 1 · Video 2", "Wishlist site walkthrough" */
export function footageOf(path) {
  const p = String(path || "")
  const of = /\.(mov|mp4|m4v|mxf)\.(words\.json|jpe?g|png|webp)$/i.test(p)
  // footage under media/, its sheets (media/refs/sheets/X.jpg) and transcripts too
  const sheet = /(^|\/)media\/(.+\/)?sheets?\/[^/]+\.(jpe?g|png|webp)$/i.test(p)
  if (!of && !sheet && !(/(^|\/)media\//i.test(p) && MEDIA_EXT.test(p))) return null
  const stem = base(p).replace(/\.(words\.json|jpe?g|png|webp)$/i, "").replace(/\.[a-z0-9]{2,4}$/i, "")
  const { words } = parts(stem)
  // a clip's time in its source (a1_i5_1520) isn't part of its name
  const own = ownWords(words, 1).filter((w, i, a) => !(a.length > 1 && /^\d{3,}$/.test(w)))
  if (!own.length) return null
  return { key: `f:${own.join("_").toLowerCase()}`, name: spoken(own) }
}

/** words for a part's name: BrackenvoleUI is "Brackenvole UI", build_cuts_data "Cut list" */
export function humanize(stem) {
  const ws = String(stem).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[-_ .]+/).filter(Boolean)
  const keep = ws.filter((w, i) => !(i === 0 && /^(build|make|gen|generate|create|render|run|do)$/i.test(w)) && !/^(v\d+|data|tmp|test)$/i.test(w))
  const out = (keep.length ? keep : ws).flatMap((w) => (/^[a-z]+$/.test(w) ? splitWord(w) : [w.replace(/^([a-z]+)(\d+)$/i, "$1 $2")])).map((w, i) => (/^[A-Z0-9]{2,}$/.test(w) ? w : cased(w, i === 0))).join(" ")
  return /^cuts?$/i.test(out) ? "Cut list" : out
}

// the agent's own scratch and raea's install: never a part of the client's project
const NOT_THEIRS = /(\/\.agent-homes\/|\/\.gemini\/|\/\.claude\/|\/\.codex\/|\.system_generated|\/opt\/raea\/|^\/tmp\/|\/node_modules\/|\/\.git\/)/
const inProject = (p) => String(p).replace(/^.*\/(threads|work|project|projects)\/[^/]+\//, "").replace(/^\.\//, "")
const BRIEF = [[/^brief\.(ts|md|txt|json)$/i, "The brief"], [/^plan\.(ts|md)$/i, "The plan"], [/^notes?\.md$/i, "Notes"], [/^workflow\.ts$/i, "The workflow"], [/^media\/brief/i, "The client's brief"], [/^review\/goal\.json$/i, "Check results"], [/^readme\.md$/i, "Notes"]]

/** where a file sits in the project, in words: { id, label, group } (group: brief, footage, edit, cuts), or null for
 *  what isn't the client's (the agent's scratch, raea's own files, test frames) */
export function partOf(path) {
  const raw = String(path || "")
  if (!raw || NOT_THEIRS.test(raw)) return null
  const p = inProject(raw)
  if (p.startsWith("/")) return null
  for (const [re, label] of BRIEF) if (re.test(p)) return { id: `b:${label}`, label, group: "brief" }
  // raea's own judging and notes beside the project (review/judge, review/seen.json)
  if (/^review\//i.test(p)) return null
  const f = footageOf(p)
  if (f) return { id: f.key, label: f.name, group: "footage" }
  if (/^(out|renders?|exports?)\//i.test(p) || CUT_EXT.test(p)) {
    const c = cutOf(p)
    if (c) return { id: `c:${c.key}`, label: c.name, group: "cuts" }
    // a list of a cut's words or checks with no cut's name on it (cut1.words.json) is raea's working, not a part
    if (/\.json$/i.test(p)) return null
  }
  if (/^(previews?|scratch|tmp|frames|cache|logs?)\//i.test(p) || SCRATCH.test(base(p))) return null
  // a cut's script (brackenvole_a1_2am.script.ts): the cut's name, then "script"
  const sc = /^(.+?)\.script\.(tsx?|md|json)$/i.exec(base(p))
  if (sc) {
    const own = ownWords(parts(sc[1]).words)
    return own.length ? { id: `s:${own.join("_").toLowerCase()}`, label: `${own.map(tag).join(" · ")} script`, group: "edit" } : null
  }
  if (/\.(tsx?|jsx?|py|json|css|html)$/i.test(p)) {
    const label = humanize(base(p).replace(/\.[a-z]+$/i, ""))
    return label ? { id: `e:${label.toLowerCase()}`, label: /^edit$/i.test(label) ? "The edit" : label, group: "edit" } : null
  }
  if (/^media\/(?!captions|transcripts|sheets|cache)/i.test(p) && !/\.(json|txt)$/i.test(p)) {
    const label = humanize(base(p).replace(/\.[a-z0-9]+$/i, ""))
    return label ? { id: `m:${label.toLowerCase()}`, label, group: "footage" } : null
  }
  return null
}
// the agent's own tooling, by its name: a farm's manifest, a cache, a probe, a test
const SCRATCH = /(^|[-_.])(farm|manifest|cache|coalesce|bust|debug|probe|tmp|temp|scratch|test|tests|orient|orientation|check_?\w*|inspect|dump|log)([-_.]|$)/i

/* ---------- a tool call ---------- */

export const commandOf = (u) => {
  const i = u?.rawInput ?? {}
  const c = i.command ?? i.command_line ?? i.commandLine ?? i.cmd
  return String(Array.isArray(c) ? c.join(" ") : c ?? (u?.kind === "execute" ? u?.title ?? "" : ""))
}
const FILE_IN_CMD = /(?:^|[\s"'=(])((?:\.{0,2}\/)?[\w@%+~-][\w./@%+~-]*\.(?:mp4|mov|m4v|webm|jpe?g|png|webp|tsx?|jsx?|py|json|md|txt|wav))(?=$|[\s"'),;|&])/g
/** the files a call touches: its own fields, then the files its command names */
export function pathsOf(u) {
  const i = u?.rawInput ?? {}
  const own = [...(u?.locations ?? []).map((l) => l?.path), i.file_path, i.path, i.notebook_path, i.filePath].filter((x) => typeof x === "string" && x)
  const cmd = commandOf(u)
  // a file a command names counts when it's in a folder or is the brief's (a bare name in an echo is only words)
  const named = cmd ? [...cmd.matchAll(FILE_IN_CMD)].map((m) => m[1]).filter((f) => f.includes("/") || CUT_EXT.test(f) || BRIEF.some(([re]) => re.test(f))) : []
  return [...new Set([...own, ...named])]
}
const num = (s) => (s == null || s === "" || Number.isNaN(Number(s)) ? null : Number(s))
const IMG = /\.(png|jpe?g|webp|gif|avif)$/i

/** a string as a person would read it on screen, or "" for one that's code (a path, a tag, a call, a number alone) */
export function plainText(s) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim()
  if (t.length < 2 || t.length > 120) return ""
  if (/[\\{}<>=;]|\$\{|\/\w|\w\.(tsx?|jsx?|py|json|mp4|mov|png|jpe?g|css)\b|^\s*-{1,2}\w|=>|\(\)|\b(const|let|return|import|export|function|className|style)\b/.test(t)) return ""
  if (!/[A-Za-z]{2,}/.test(t)) return ""
  // a single word in code's own cases (camelCase, snake_case, CONSTANT) isn't on-screen words
  if (!/\s/.test(t) && /[a-z][A-Z]|_|^[A-Z0-9_]+$/.test(t)) return ""
  return t
}
/** the quoted strings and JSX text in some code, as a person would read them */
function shown(code) {
  const out = []
  for (const m of String(code ?? "").matchAll(/"((?:[^"\\\n]|\\.){2,120})"|'((?:[^'\\\n]|\\.){2,120})'|`([^`$\n]{2,120})`|>\s*([^<>{}\n]{2,120}?)\s*</g)) {
    const t = plainText((m[1] ?? m[2] ?? m[3] ?? m[4] ?? "").replace(/\\(.)/g, "$1"))
    if (t && /\s/.test(t) && !out.includes(t)) out.push(t)
  }
  return out
}
/** an edit's words, before and after: the on-screen words it changed (Claude Code sends the strings; Gemini doesn't) */
export function changesOf(u) {
  const i = u?.rawInput ?? {}
  const pairs = [...(Array.isArray(i.edits) ? i.edits : []), i].filter((e) => e && (typeof e.old_string === "string" || typeof e.new_string === "string" || typeof e.content === "string"))
  const out = []
  for (const e of pairs) {
    const was = shown(e.old_string), now = shown(e.new_string ?? e.content)
    const gone = was.filter((t) => !now.includes(t)), came = now.filter((t) => !was.includes(t))
    for (let k = 0; k < Math.max(gone.length, came.length) && out.length < 3; k++) if (came[k] || gone[k]) out.push({ from: gone[k] ?? "", to: came[k] ?? "" })
  }
  return out
}

/** the commands joined by && || ; and newlines, one at a time (a quoted string is never split) */
function pieces(cmd) {
  const out = []
  let cur = "", quote = ""
  const t = String(cmd).replace(/\\\n/g, " ")
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (quote) { cur += ch; if (ch === quote && t[i - 1] !== "\\") quote = ""; continue }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue }
    const two = t.slice(i, i + 2)
    if (two === "&&" || two === "||" || ch === ";" || ch === "\n") { if (cur.trim()) out.push(cur.trim()); cur = ""; if (two === "&&" || two === "||") i++; continue }
    cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
const flag = (s, f) => new RegExp(`(?:^|\\s)${f}[ =]("[^"]*"|'[^']*'|\\S+)`).exec(s)?.[1]?.replace(/^["']|["']$/g, "")

/**
 * What one tool call is doing, from its kind, its command and its files:
 *   { act, cut: {key,name,v}|null, src: {kind:"cut"|"footage", key, name}|null, t, frames, stills: [{out, src, at}],
 *     parts: [{id,label,group,how}], verdict, changes: [{from,to}], shots, image }
 *   act: render | frames | still | sheet | check | seen | listen | edit | read | look | search | web | think | run
 */
export function readCall(u) {
  const kind = u?.kind ?? ""
  const tool = String(u?._meta?.claudeCode?.toolName ?? "")
  const cmd = commandOf(u)
  const paths = pathsOf(u)
  const r = { act: "run", cut: null, src: null, t: null, frames: null, stills: [], parts: [], verdict: "", changes: [], shots: null, image: "" }
  const how = kind === "edit" || kind === "delete" || kind === "move" || /^(write|edit|multiedit)$/i.test(tool) ? "edit" : "read"
  const seenParts = new Set()
  for (const p of paths) {
    const part = partOf(p)
    if (part && !seenParts.has(part.id)) { seenParts.add(part.id); r.parts.push({ ...part, how: kind === "execute" ? "read" : how }) }
  }
  const cutIn = (s) => { const c = cutOf(s); return c && (CUT_EXT.test(s) || !/\.\w+$/.test(s)) ? c : null }
  for (const s of pieces(cmd)) {
    let m
    // raea's render anywhere in the command, or any other tool's `render` as the command's own verb
    if (/\braea\s+render\b|^\s*(?:\w+=\S*\s+)*(?:(?:npx|bunx)\s+)?[\w@./-]+\s+render\b/.test(s)) {
      const comp = flag(s, "--composition") ?? flag(s, "-c")
      const out = flag(s, "-o") ?? flag(s, "--out") ?? ""
      const at = flag(s, "--at")
      r.cut = cutOf(out) ?? (comp ? cutOf(comp) : null) ?? r.cut
      if (at && !/\.(mp4|mov|webm)$/i.test(out)) { r.act = "frames"; r.frames = { dir: out.replace(/\/+$/, ""), at: at.split(",").map(num).filter((x) => x != null) } }
      else r.act = "render"
    } else if ((m = /\braea\s+goal\s+seen\s+(\S+)\s+("([^"]*)"|'([^']*)')/.exec(s))) {
      // a verdict beside a render (seen, then rendered again) leaves the render the thing it's doing
      if (r.act === "run" || r.act === "check") r.act = "seen"
      r.cut = r.cut ?? cutOf(m[1]); r.verdict = cleanVerdict(m[3] ?? m[4] ?? "")
    } else if (/\braea\s+(goal\s+check|check|frames\s+check|scene\s+faults)\b/.test(s)) {
      if (r.act === "run") r.act = "check"
      const f = [...s.matchAll(FILE_IN_CMD)].map((x) => x[1]).find((x) => cutOf(x))
      if (f) r.cut = cutOf(f)
    } else if ((m = /\braea\s+media\s+(still|sheet|frames?)\s+(\S+)/.exec(s))) {
      const src = srcOf(m[2]), at = num(flag(s, "--at")), out = flag(s, "-o") ?? ""
      if (m[1] === "sheet") { if (r.act === "run") r.act = "sheet"; r.src = src ?? r.src }
      else { if (r.act === "run" || r.act === "look") r.act = "still"; r.src = src ?? r.src; if (at != null) r.t = at; if (out) r.stills.push({ out: base(out), src, at }) }
    } else if ((m = /\bffmpeg\b/.exec(s)) && /\s-ss\s/.test(s) && /-frames:v\s+1|-vframes\s+1|\.(jpe?g|png)\b/.test(s)) {
      const src = srcOf(flag(s, "-i") ?? ""), at = num(flag(s, "-ss")), out = (s.match(/(\S+\.(?:jpe?g|png))\s*$/) ?? [])[1] ?? ""
      if (r.act === "run") r.act = "still"
      r.src = src ?? r.src
      if (at != null) r.t = at
      if (out) r.stills.push({ out: base(out), src, at })
    } else if (/\braea\s+(words|hear|listen)\b|\bwhisper\b/.test(s)) {
      if (r.act === "run") r.act = "listen"
    } else if (/\bpython3?\b|\bnode\b|\bbun\b/.test(s) && /words\.json|start_ms|transcripts?/.test(cmd)) {
      if (r.act === "run") r.act = "listen"
    }
  }
  // the first cut or footage its command or files name, when the command didn't say which
  if (!r.cut) for (const p of paths) { const c = cutIn(p); if (c) { r.cut = c; break } }
  if (!r.src && r.cut) r.src = { kind: "cut", key: r.cut.key, name: r.cut.name, v: r.cut.v }
  if (!r.src) for (const p of paths) { const f = footageOf(p); if (f) { r.src = { kind: "footage", ...f }; break } }
  const shots = /shot_?cuts?["']?\s*[:=]\s*\[([\d.,\s]+)\]/i.exec(cmd)
  if (shots) r.shots = shots[1].split(",").map(num).filter((x) => x != null)
  if (r.act === "run" && kind !== "execute") {
    const img = paths.find((p) => IMG.test(p))
    if (img) { r.act = /\.sheet\.jpe?g$/i.test(img) || /sheet/i.test(base(img)) ? "sheet" : "look"; r.image = base(img); const c = cutIn(img.replace(/\.sheet\.jpe?g$/i, ".mp4")); if (c) { r.cut = c; r.src = { kind: "cut", key: c.key, name: c.name, v: c.v } } }
    else if (how === "edit") r.act = "edit"
    else if (kind === "read") r.act = "read"
    else if (kind === "search" || /grep|glob/i.test(tool)) r.act = "search"
    else if (kind === "fetch" || /web|fetch/i.test(tool)) r.act = "web"
    else if (kind === "think" || /todo/i.test(tool)) r.act = "think"
  } else if (r.act === "run" && /\b(grep|rg|find|ls)\b/.test(cmd.split(/\s/)[0] ?? "")) r.act = "search"
  if (r.act === "edit") r.changes = changesOf(u)
  return r
}
const srcOf = (path) => {
  const c = cutOf(path)
  if (c && CUT_EXT.test(path)) return { kind: "cut", key: c.key, name: c.name, v: c.v }
  const f = footageOf(path)
  return f ? { kind: "footage", ...f } : null
}
/** a verdict the agent wrote for a cut it watched, in its words without sizes and pixels; "" when what's left doesn't
 *  read as a sentence (a broken one is worse than none: 11-30, the critic) */
export function cleanVerdict(s) {
  const t = String(s).replace(/\b\d{3,4}\s?x\s?\d{3,4}\b/gi, "").replace(/\(\s*[^)]*\d+\s*px[^)]*\)/gi, "").replace(/\([^)]*=[^)]*\)/g, "").replace(/\b\d+\s?px\b/gi, "").replace(/\s+/g, " ").trim()
  const after = /\bverified:\s*(.+)$/i.exec(t)?.[1] ?? t
  let one = plainSentence(after.split(/;\s/)[0].replace(/^[-–—:,\s]+/, "").replace(/^(R\d+\s+)?(master|final|v\d+)\s*:\s*/i, "").replace(/^\d+-tile (contact )?sheet (confirms|shows)\s+/i, "").replace(/^0 (\w)/, (m, c) => `No ${c}`))
  // a long one ends at a word, said to go on
  if (one.length > 150) one = `${one.slice(0, 148).replace(/[\s,;:(]+\S*$/, "")}…`
  one = one.charAt(0).toUpperCase() + one.slice(1)
  if (one.length < 12 || /[=_`{}<>]|\d+-line|\bverbatim\b|\bR\d\b|\(\s*\)/.test(one)) return ""
  if (/\b(is|of|from|to|and|by|at|the|a|an|its|in|on|with|clear)$/i.test(one) || (one.match(/\(/g) ?? []).length !== (one.match(/\)/g) ?? []).length) return ""
  return one
}
/** a sentence with any path, flag or file name in it taken out */
function plainSentence(s) {
  return String(s).replace(/(?:\.{0,2}\/)?[\w-]+(?:\/[\w.-]+)+/g, "").replace(/\S+\.(tsx?|jsx?|py|json|mp4|mov|png|jpe?g|txt|md)\b/gi, "").replace(/\s-{1,2}[a-z][\w-]*/gi, "").replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").trim()
}

/* ---------- what a command printed ---------- */

const PACKS = { place: "On-screen text", floor: "On-screen text", words: "Spoken words", frames: "Framing", faces: "Framing", sound: "Sound", loud: "Loudness", loudness: "Loudness", naming: "File names", brand: "Brand", captions: "Captions", cut: "The cut", timing: "Timing", length: "Length", safe: "On-screen text", rules: "Brief rules", cta: "Call to action", montage: "Pacing", say: "What it says", count: "Brief rules" }
const packName = (p) => PACKS[String(p).toLowerCase()] ?? humanize(p)
// what each kind of finding is about, by the sentence raea wrote: on-screen text, framing, the words heard, pacing,
// colour, the call to action, sound and the brief's rules (the checklist's "what was asked" is matched by these)
export const KIND = { text: "On-screen text", frame: "Framing", words: "Spoken words", pace: "Pacing", tone: "Colour and light", cta: "Call to action", sound: "Sound", rules: "Brief rules" }
const PACK_KIND = { place: "text", floor: "text", safe: "text", captions: "text", brand: "text", frames: "frame", faces: "frame", words: "words", sound: "sound", loud: "sound", loudness: "sound", montage: "pace", timing: "pace", cta: "cta", say: "rules", count: "rules", rules: "rules" }
const callToAction = (s) => s.replace(/\bCTAs?\b/g, "call to action")
/**
 * A finding as a person reads it: { says, kind, quote } in a sentence raea's own words would give, with the fix's
 * coordinates, sizes and seconds left out; null for one that's about raea's machine rather than the cut ("a clip
 * isn't on this machine"). A sentence it can't put plainly comes back with says "" (it still marks the timeline).
 */
export function readFinding(msg, pack = "") {
  const m = String(msg).replace(/\s+/g, " ").trim()
  const quote = (/[“"]([^”"]{1,120})[”"]/.exec(m) ?? [])[1] ?? ""
  const Q = quote ? `“${quote.replace(/\.{3}$|…$/, "…")}”` : "It"
  const k0 = PACK_KIND[String(pack).toLowerCase()] ?? ""
  let r
  if (/isn't on this machine|not on this machine|couldn't (read|open)|no such file/i.test(m)) return null
  if (/ is on for [\d.]+ ?s; \d+ words? need/.test(m)) return { says: `${Q} isn't on screen long enough to read`, kind: "text", quote }
  if (/ is \d+ ?px \(in a \d+-wide frame\)/.test(m)) return { says: `${Q} is too small to read on a phone`, kind: "text", quote }
  if (/ is \d+ ?px: small/.test(m)) return { says: `${Q} is small for a caption`, kind: "text", quote }
  if ((r = /sits in the app's UI zone at the (top|bottom|left|right)/.exec(m))) return { says: `${Q} sits under the app's buttons at the ${r[1]}`, kind: "text", quote }
  if ((r = /\bcovers (.+?)(?:,? and no place of its size.*)?(?: from [\d.]+ ?s| at [\d.]+ ?s|:|$)/.exec(m)) && quote) {
    const what = r[1].replace(/ in the shot,?/g, ",").replace(/\s*,\s*/g, ", ").replace(/,\s*$/, "").replace(/\s*\([^)]*\)/g, "").trim()
    return { says: `${Q} covers ${what}`, kind: "text", quote }
  }
  if ((r = /^[“"]([^”"]+)[”"] heard as [“"]([^”"]+)[”"]/.exec(m))) return { says: `“${r[1]}” sounds like “${r[2]}”`, kind: "words", quote }
  if (/^[“"][^”"]+[”"] isn't heard/.test(m)) return { says: `${Q} isn't heard`, kind: "words", quote }
  if ((r = /\ba face is cut by the (left|right|top|bottom) edge/i.exec(m))) return { says: `A face is cut by the ${r[1]} edge`, kind: "frame", quote: "" }
  if (/split screen/i.test(m) && /face in only one half/.test(m)) return { says: "A split screen shows a face in only one half", kind: "frame", quote: "" }
  if ((r = /jumps (cooler|warmer|brighter|darker)\b/.exec(m))) return { says: /cool|warm/.test(r[1]) ? `The colour jumps ${r[1]} between two shots` : `The light jumps ${r[1]} between two shots`, kind: "tone", quote: "" }
  if (/cuts break tone/.test(m)) return { says: "Many cuts jump in colour or light", kind: "tone", quote: "" }
  if ((r = /^beat (\d+) \(([^)]+)\):.*too (slow|fast)/.exec(m))) return { says: `Beat ${r[1]}, ${callToAction(r[2])}: ${r[3] === "slow" ? "its shots run long" : "its shots go by too fast"}`, kind: "pace", quote: "" }
  if ((r = /^nothing changes for ([\d.]+) ?s/.exec(m))) return { says: `Nothing changes for ${Math.round(Number(r[1]))} seconds`, kind: "pace", quote: "" }
  if ((r = /^no CTA in its last (\d+) ?s/.exec(m))) return { says: `The call to action isn't heard in the last ${r[1]} seconds`, kind: "cta", quote: "" }
  if (/\bnever\b.*\b(said|shows?)\b/.test(m) && quote) return { says: `${Q} is never said or shown`, kind: "rules", quote: "" }
  if ((r = /^(\d+) cuts planned; the brief asks for (\d+)/.exec(m))) return { says: `${r[1]} cuts planned; the brief asks for ${r[2]}`, kind: "rules", quote: "" }
  const says = callToAction(plainFinding(m))
  // what's left, only when it reads as a sentence: no pixels, signs, code or a sentence cut off mid-way
  const plain = says.length > 8 && !/\d\s?px|[=_`\\{}<>]|-\d|\d\.\d{2,}|\(\s*\d|\bisn't on\b/.test(says) && !/\b(is|of|from|to|and|by|at|the|a|an|its|in|on|with)$/i.test(says)
  return { says: plain ? says.charAt(0).toUpperCase() + says.slice(1) : "", kind: k0 || "rules", quote: k0 === "text" ? quote : "" }
}
/** a finding's sentence, without the fix's coordinates and the times the page shows by themselves */
export function plainFinding(msg) {
  let s = String(msg)
  const q = /[“"]([^”"]{1,120})[”"]/.exec(s)
  // the part before the fix ("covers a person in the shot from 32.5 s to 33.5 s: move it to left 43 px ...")
  const cut = q ? s.indexOf(":", q.index + q[0].length) : s.indexOf(": ")
  if (cut > 0) s = s.slice(0, cut)
  s = s.replace(/\s*(in the shot\s*)?(at|from)\s+[\d.]+\s*s(\s*to\s*[\d.]+\s*s)?/gi, "").replace(/\(\s*[^)]*\d+\s*px[^)]*\)/gi, "").replace(/\bits letters\b.*$/i, "").replace(/\b\d+\s?px\b/gi, "").replace(/\s+/g, " ").trim()
  return plainSentence(s).replace(/[,:;]\s*$/, "")
}
const WORD_LINE = /^\s*(?:\d{1,4}\s+)?(\d{1,4}\.\d{1,3})\s*-\s*(\d{1,4}\.\d{1,3})\s*(?:\([^)]*\))?\s*(?:len=\s*\d+)?\s*[:|]?\s+(\S.{0,80}?)\s*$/
const WORD_DICT = /['"]text['"]\s*:\s*(['"])((?:(?!\1).){1,40})\1\s*,\s*['"]start_ms['"]\s*:\s*(\d+)\s*,\s*['"]end_ms['"]\s*:\s*(\d+)/
const FINDING = /^(ERROR|WARN(?:ING)?|FAIL)\s+(\S+?)\/(\S+)\s+(\S+)\s+(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?\s*s\s+(.+)$/
// "PASSED  raea check --at ..." (sdk/goal run.ts); "goal check" is how a raea before the one check (12-05) said it, in runs kept from then
const SUMMARY = /(PASSED|FAILED)\s+(?:raea|goal) check[^:\n]*:\s*(?:(\d+)\s+files?,\s*)?(\d+)\s+checks?,\s*(\d+)\s+errors?,\s*(\d+)\s+warnings?/

/**
 * What a command printed, in the work's terms:
 *   { words: [{key, t0, t1, text}], findings: [{level, pack, key, t0, t1, quote, says}], summary: {ok, checks, errors,
 *     warnings}|null, wrote: [{out, at}], refused: "", seconds: n|null }
 * key: the cut (or footage) the lines are about: a "==== name ====" heading before them, a finding's file, or the
 * call's own cut.
 */
export function readOutput(text, call = null) {
  const out = { words: [], findings: [], summary: null, wrote: [], refused: "", seconds: null }
  const t = String(text ?? "").replace(/\r/g, "")
  if (!t) return out
  let key = call?.cut?.key ?? (call?.src?.kind === "footage" ? call.src.key : null)
  let c2
  for (const line of t.split("\n")) {
    let m
    if ((m = /^\s*={2,}\s*(.+?)\s*={2,}\s*$/.exec(line)) || (m = /^\s*-{3,}\s*(.+?)\s*-{3,}\s*$/.exec(line))) {
      const name = m[1].split(/\s/)[0]
      const c = cutOf(name), f = footageOf(`media/refs/${name}`)
      if (c) key = c.key
      else if (/\.(mp4|mov|m4v)/i.test(name) && f) key = f.key
      // "=== CUT 3 GENERATED CAPTIONS ===": the cut by its number (the page knows which that is: cutNumbers)
      else if ((c2 = /\bcut\s+(\d{1,2})\b/i.exec(m[1]))) key = `n:${c2[1]}`
      continue
    }
    if ((m = FINDING.exec(line))) {
      const c = cutOf(m[4])
      const f = readFinding(m[7], m[3])
      if (!f) continue
      const t0 = Number(m[5]), level = /^E|^F/.test(m[1]) ? "error" : "warn", k = c?.key ?? key
      // a line of words not heard is printed a word at a time, all at the moment they were due: one finding of them
      const prev = out.findings.at(-1)
      if (f.kind === "words" && /isn't heard$/.test(f.says) && prev && prev.kind === "words" && prev.key === k && prev.t0 === t0 && /isn't heard$/.test(prev.says) && prev.words.length < 40) {
        prev.words.push(f.quote)
        const line = prev.words.join(" ")
        prev.says = `“${line.length > 48 ? `${line.slice(0, 46).replace(/\s+\S*$/, "").replace(/[.,;:!?]+$/, "")}…` : line}” isn't heard`
        continue
      }
      out.findings.push({ level, pack: KIND[f.kind] ?? packName(m[3]), kind: f.kind, key: k, t0, t1: m[6] ? Number(m[6]) : t0, quote: plainText(f.quote) || "", says: f.says, words: f.kind === "words" ? [f.quote] : undefined })
      continue
    }
    if ((m = SUMMARY.exec(line))) { out.summary = { ok: m[1] === "PASSED", checks: Number(m[3]), errors: Number(m[4]), warnings: Number(m[5]) }; continue }
    if ((m = /\{\s*"wrote"\s*:\s*"([^"]+)"\s*,\s*"at"\s*:\s*(-?[\d.]+)/.exec(line))) { out.wrote.push({ out: base(m[1]), at: Number(m[2]) }); continue }
    if ((m = /^REFUSED\s+(.+)$/.exec(line))) { out.refused = plainSentence(m[1]).slice(0, 140); continue }
    if ((m = /done on the GPU worker in ([\d.]+)\s*s/.exec(line)) || (m = /\bin ([\d.]+)s\s*$/.exec(line))) { out.seconds = Number(m[1]); continue }
    if ((m = WORD_DICT.exec(line))) { if (key) out.words.push({ key, t0: Number(m[3]) / 1000, t1: Number(m[4]) / 1000, text: m[2] }); continue }
    if ((m = WORD_LINE.exec(line)) && key) {
      const t0 = Number(m[1]), t1 = Number(m[2])
      const words = m[3].replace(/^["']|["']$/g, "")
      // one word as a person says it, or a line of them that's plain words
      if (t1 > 0 && t1 >= t0 && (/\s/.test(words) ? plainText(words) : /^[\p{L}\p{N}'’.,?!:;-]{1,30}$/u.test(words))) out.words.push({ key, t0, t1, text: words })
    }
  }
  return out
}

/** words with times, as the lines a person hears: a new line at a sentence's end, a pause, or about 42 letters */
export function linesOf(words) {
  // a word printed alone and inside a printed line at the same moment is the line's (some prints mix the two)
  const phrases = words.filter((w) => /\s/.test(w.text))
  const inLine = (w) => !/\s/.test(w.text) && phrases.some((p) => w.t0 >= p.t0 - 0.15 && w.t1 <= p.t1 + 0.15 && p.text.toLowerCase().includes(w.text.toLowerCase().replace(/[.,?!]+$/, "")))
  const ws = words.filter((w) => !inLine(w)).sort((a, b) => a.t0 - b.t0)
  const lines = []
  let cur = null
  for (const w of ws) {
    if (cur && (w.t0 - cur.t1 > 0.7 || cur.text.length + w.text.length > 42 || /[.?!]$/.test(cur.text))) { lines.push(cur); cur = null }
    if (!cur) cur = { t0: w.t0, t1: w.t1, text: w.text }
    else { cur.text += /^[,.?!]/.test(w.text) ? w.text : ` ${w.text}`; cur.t1 = Math.max(cur.t1, w.t1) }
  }
  if (cur) lines.push(cur)
  // the same line read twice (it printed a cut's words, then the same span again) is kept once
  return lines.filter((l, i) => !lines.slice(0, i).some((o) => o.text === l.text && Math.abs(o.t0 - l.t0) < 0.3))
}

/** a note's fix without its pixel numbers: "sit at about y 225-294 px of 1920, inside Reels' top 14% (269 px)" says
 *  "sit inside Reels' top 14%" */
function dePx(s) {
  return String(s)
    .replace(/\s*\(\s*[^)]*\d+\s*px[^)]*\)/gi, "")
    .replace(/\s*(?:at\s+)?(?:about\s+)?\by\s*=?\s*\d+(?:\s*[-–]\s*\d+)?(?:\s*px)?(?:\s+of\s+\d+)?/gi, "")
    .replace(/\binside\s*(?=[.,;])/gi, "inside the safe band")
    .replace(/\btop \d+\s*px\b/gi, "top band").replace(/\bbottom \d+\s*px\b/gi, "bottom band")
    .replace(/\s*\b\d+\s*px\b/gi, "")
    .replace(/\s+([,.;:])/g, "$1").replace(/,\s*,/g, ",").replace(/\s+/g, " ").trim()
}
/** fixes asked for in a sent-back note: "(1) ... (2) ..." or "1. ... 2. ..." as a list, else the note's sentences */
export function askedOf(text) {
  // what comes before the fixes: the stop it was sent back at ("Changes at Client sign-off: Approve before it
  // delivers:"), who it's from, and what was kept or thanked for
  let t = String(text || "").replace(/^Changes at [^:]+:\s*/, "")
  for (let i = 0; i < 3; i++) t = t.replace(/^[^.:]{3,60}:\s+(?=[A-Z])/, "").replace(/^From [^:.]{0,140}?(?:\([^)]*\))?[^:.]{0,60}[:.]\s*/, "")
  // numbered when it has two marks or more: what's before the first only introduces the list
  const marks = (t.match(/(?:^|\s)\(\d{1,2}\)\s+/g) ?? []).length >= 2 ? /(?:^|\s*)\(\d{1,2}\)\s+/ : (t.match(/(?:^|\s)\d{1,2}\.\s+[A-Z]/g) ?? []).length >= 2 ? /(?:^|\s+)(?=\d{1,2}\.\s+[A-Z])/ : null
  const items = (marks ? t.split(marks).slice(1) : t.split(/(?<=[.!?])\s+(?=[A-Z])/)).map((s) => s.replace(/^\d{1,2}\.\s+/, "").trim()).filter((s) => s.length > 8)
  // a cut named as its file (brackenvole_a2_voted_v1, or "(brackenvole_a2_voted_v1)") is named in words, once; an item that
  // only introduces the list goes
  const named = (s) => s.replace(/\(?\b([a-z0-9]+(?:_[a-z0-9]+){2,})(?:\.(?:mp4|mov|m4v|webm))?\b\)?/gi, (m, f) => (cutOf(f) ? `(${cutOf(f).name})` : m)).replace(/\b_(v\d+)_\b|\b_(v\d+)_/gi, (m, a, b) => a ?? b).replace(/\s*\b[\w.-]+\.(json|tsx?|jsx?|py|txt|md)\b/gi, "").replace(/\s+([,;)])/g, "$1")
  return items.filter((s) => !/:\s*$/.test(s) && !/^(Kept|Thank|Keep everything|Measured|Very close|Great|Nice|Good)\b/i.test(s)).map((s) => s.replace(/^(?:One|Two|Three|Four|A few|\d+) (?:more )?fix(?:es)? (?:before|left)[^:]*:\s*/i, "")).map((s) => s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 5).map((s) => dePx(named(s))).map((s) => (s.length > 150 ? `${s.slice(0, 147).replace(/\s+\S*$/, "")}…` : s))
}

/** which cut each "Cut N" is, where a stop's words or a note say so ("Cut 1 (`sudsmarrow_buttervsyogurt_hosthook_v1_9x16.mp4`",
 *  "Cut 3 brackenvole_a2_voted_v1"): Map N -> cut key */
export function cutNumbers(texts) {
  const out = new Map()
  for (const t of texts ?? []) for (const m of String(t ?? "").matchAll(/\bCut\s+(\d{1,2})\b[^\n]{0,24}?\b([a-z0-9]+(?:_[a-z0-9]+){2,})/gi)) {
    const between = m[0].slice(0, m[0].length - m[2].length)
    if (/\bCuts?\s+\d+\b.*\bCuts?\b/i.test(between.slice(4))) continue
    const c = cutOf(m[2].replace(/(_\d+x\d+)?(\.\w+)?$/, "")) ?? cutOf(`${m[2]}_v1`)
    if (c && !out.has(Number(m[1]))) out.set(Number(m[1]), c.key)
  }
  return out
}
/** what a fix asked for is about: the kinds of finding that answer it, and the cuts it names (by number or file) */
export function askedLinks(item, numbers = new Map()) {
  const t = String(item)
  const kinds = []
  if (/caption|subtitle|on-screen|text|title|pill|band|safe|lower third|small|read/i.test(t)) kinds.push("text")
  if (/face|frame|crop|edge|framing|head|eyes/i.test(t)) kinds.push("frame")
  if (/heard|spoken|mispron|voice|says?\b|word/i.test(t) && !/caption/i.test(t)) kinds.push("words")
  if (/sound|music|audio|loud|mix|sfx/i.test(t)) kinds.push("sound")
  if (/end card|ending|ends? on|cta|call to action/i.test(t)) kinds.push("cta")
  if (/pace|pacing|slow|fast|beat|shots|hold/i.test(t)) kinds.push("pace")
  if (/colou?r|light|grade|tone/i.test(t)) kinds.push("tone")
  const keys = new Set()
  for (const m of t.matchAll(/\bCuts?\s+((?:\d{1,2}(?:\s*(?:,|and|&)\s*)?)+)/gi)) for (const n of m[1].match(/\d{1,2}/g) ?? []) if (numbers.has(Number(n))) keys.add(numbers.get(Number(n)))
  return { kinds, keys: [...keys] }
}

/**
 * What an edit changed, in words, from the line its tool printed (Gemini's edits print one: "Update CaptionBar in
 * BrackenvoleUI.tsx", "Fine-tune Cut 1 Beat 5 scale to 1.60->1.42", "Simplify BrackenvoleEndCard to wordmark + pill + sparkles"):
 * file names and constants out, names put into words, "Cut N · Beat N" and "a → b" kept. "" for a change to the agent's
 * own tooling ("Bust stale farm bundle cache", "Add zoom type") or one with nothing left to say.
 */
export function changeLine(text) {
  let s = String(text ?? "").split("\n")[0].trim()
  if (!s || s.length > 160 || /^(Create|Write|Read|Delete|Remove)\s+\S+\.\w+$/i.test(s) && !/\.(tsx?|jsx?|py)$/i.test(s)) return ""
  if (/\b(cache|farm|bundle|orientation|tests?|debug|probe|types?|interface|emit|lint|logs?|tmp|scratch|stale|bust|imports?|refactor|scope|array|contract|keys?|bind|kind|schema|malformed|unable)\b/i.test(s) || /[={}]|:\s|\b[a-z]+\.[a-z]+\b(?!\.?(tsx?|jsx?|py|json|css|md|txt)\b)/i.test(s.replace(/\S+\.(tsx?|jsx?|py|json|css|md|txt)\b/gi, ""))) return ""
  s = s.replace(/(\d+(?:\.\d+)?)\s*-+>\s*(\d+(?:\.\d+)?)/g, "$1 → $2")
  // a file named after "in" or "to" goes; a file that's what was changed is said in words
  s = s.replace(/\s+(?:in|of|from|inside)\s+(?:[\w./-]+\/)?[\w.-]+\.(?:tsx?|jsx?|py|json|css|md|txt)\b/gi, "")
  // ("the" only where the file is what's changed: "Update the brief", but "Write 4-composition edit")
  s = s.replace(/(?:[\w.-]+\/)*([\w.-]+)\.(?:tsx?|jsx?|py|json|css|md|txt)\b/gi, (m, stem, off, all) => { const w = fileWords(stem); return /^\S+\s+$/.test(all.slice(0, off)) && FILE_THE.has(w) ? `the ${w}` : w })
  s = callToAction(s.replace(/\[[\d.,\s]+\]/g, ""))
  // CONSTANT_NAMES in words, unless they end in a letter alone (TOP_BAND_Y)
  s = s.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (m) => (/_[A-Z]$/.test(m) ? "" : m.toLowerCase().replace(/_/g, " ")))
  // a clip's name (a1_int1a, a2_hl7) or a snake_name (surprise_price_drop) in words
  s = s.replace(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g, (m) => spoken(m.split("_"), true))
  // camelCase and PascalCase in words (capMaxWidth: caption max width; pillY: pill position); a brand stays as written
  s = s.replace(/\b[a-zA-Z]+[a-z][A-Z][a-zA-Z0-9]*\b/g, (m) => (KEEP.has(m) ? m : camelWords(m)))
  s = s.replace(/\bcx\d*\b/gi, "framing").replace(/\bcap\b/gi, "caption").replace(/(\w) [XY]\b/g, "$1 position")
  // numbers on their own (a pixel, a time in the source) go; a number with an arrow or a size stays
  s = s.replace(/\s(?:to|at)\s(\d+(?:\.\d+)?)(?![\d.:]|\s*→)/g, "").replace(/(^|\s)\d+\.\d+(?![\d.]|\s*→)(?<!→\s\d+\.\d+)/g, (m, sp, off, all) => (/→\s*$/.test(all.slice(0, off)) ? m : ""))
  s = s.replace(/^(\S+)\s+(?:and|&)\s+/i, "$1 ").replace(/\s*&\s*$/, "").replace(/\s+/g, " ").replace(/\s+([,.])/g, "$1").trim().replace(/\s+(to|in|for|and|&|of|with)$/i, "")
  if (s.split(" ").length < 2) return ""
  return s.charAt(0).toUpperCase() + s.slice(1)
}
const FILE_WORDS = { brief: "brief", workflow: "workflow", plan: "plan", notes: "notes", readme: "notes", edit: "edit", cuts: "cut list", build_cuts: "cut list", build_cuts_data: "cut list", captions: "captions", lines: "lines", script: "script" }
const FILE_THE = new Set(["brief", "workflow", "plan", "notes", "edit", "cut list"])
const fileWords = (stem) => FILE_WORDS[stem.toLowerCase()] ?? humanize(stem).replace(/^Cut list$/, "cut list")
const CAMEL = { cap: "caption", y: "position", x: "position", sec: "time", ms: "time", w: "width", h: "height", px: "", cx: "framing" }
function camelWords(m) {
  const ws = m.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(" ")
  return ws.map((w) => CAMEL[w.toLowerCase()] ?? (/^[A-Z]{2,}$/.test(w) ? w : CLIENT.has(w.toLowerCase()) ? w : w.toLowerCase())).filter(Boolean).join(" ")
}
