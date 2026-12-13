// The .brief format: how a project is defined and started. Plain text that reads as Markdown anywhere, kept in the
// project's Git repo beside its work, written by people and by agents (over ACP) alike. The feed compiles it into the
// project's page; edits made on that page are written back into the text, so the file stays the one source.
// The format is described in BRIEF.md.

/** Unlinked tasks carry their own state; a task linked to an item takes the item's (the work is the truth). */
export type Mark = "todo" | "making" | "review" | "done" | "dropped"

export interface Task {
  /** 0-based line in the source, for edits written back */
  line: number
  text: string
  mark: Mark
  agents: string[]
  /** an item id after → (or ->) */
  item?: string
  tags: string[]
  /** MM-DD or YYYY-MM-DD as written */
  due?: string
  /** the craft verb an agent wrote it as (`quieter: the glows`): agents read it; the page shows the words after it */
  verb?: string
  stage: string
}

export interface Deliverable {
  line: number
  name: string
  specs: string[]
  item?: string
  /** its own brief (a path ending .brief), when it differs from the project in mode, look or audience */
  brief?: string
  /** its storyboard (a path ending .board), an item in the feed */
  board?: string
}

export interface Reference {
  line: number
  target: string
  note?: string
}

export interface AgentLine {
  line: number
  name: string
  role?: string
}

export interface Diagnostic {
  line: number
  severity: "error" | "warning"
  message: string
  /** what the page can do about it */
  fix?: { kind: "make-agent"; name: string } | { kind: "shape" }
}

export interface Brief {
  title: string
  logline?: string
  /** key: value lines under the title. A value ending "(assumed)" was written by an agent and not yet confirmed. */
  facts: { key: string; value: string; line: number; assumed?: boolean }[]
  /** the mode fact read as a list (mode: story, pitch), lowercased */
  modes: string[]
  /** the ## Look section: the project's committed world (palette, type, camera, light) */
  look?: { text: string; line: number }
  /** prose sections other than the structured ones, in order */
  prose: { heading: string; text: string; line: number }[]
  deliver: Deliverable[]
  references: Reference[]
  /** stage names in order; "" for tasks before any ### */
  stages: string[]
  tasks: Task[]
  agents: AgentLine[]
  diagnostics: Diagnostic[]
}

const MARKS: Record<string, Mark> = { " ": "todo", "/": "making", "?": "review", x: "done", X: "done", "-": "dropped" }
const SECTION = { deliver: "deliver", deliverables: "deliver", references: "references", refs: "references", tasks: "tasks", agents: "agents", look: "look" } as const
type Section = (typeof SECTION)[keyof typeof SECTION] | "prose" | "head"

/** The modes raea has a guide for. A starting set: a mode is a guide plus what the checker judges, and more will come. */
export const MODES = ["pitch", "explain", "story", "play", "tool"] as const
/** Modes whose deliverables are planned as a storyboard before anything renders. */
/** The craft verbs: what a note or a task asks for (each a guide: `raea guide VERB`). Under the hood; never a chip. */
export const VERBS = ["critique", "polish", "quieter", "bolder", "distill", "clarify", "retime", "recut", "regrade", "remix", "harden", "layout", "typeset", "animate", "delight", "adapt", "optimize", "extract", "generate"] as const
export const BOARDED: readonly string[] = ["pitch", "explain", "story"]
const ASSUMED = /\s*\(assumed\)\s*$/i

/** Read a brief. Never throws: what it can't read becomes a diagnostic on its line. */
export function parseBrief(src: string): Brief {
  const lines = src.split("\n")
  const b: Brief = { title: "", facts: [], modes: [], prose: [], deliver: [], references: [], stages: [], tasks: [], agents: [], diagnostics: [] }
  let section: Section = "head"
  let stage = ""
  const diag = (line: number, message: string, severity: Diagnostic["severity"] = "warning", fix?: Diagnostic["fix"]) => b.diagnostics.push({ line, severity, message, fix })

  lines.forEach((raw, n) => {
    const line = raw.trimEnd()
    if (!line.trim()) {
      const p = b.prose.at(-1)
      if (section === "prose" && p && p.text) p.text += "\n"
      if (section === "look" && b.look?.text) b.look.text += "\n"
      return
    }
    if (line.startsWith("# ")) {
      if (b.title) diag(n, "a brief has one title; this one is ignored")
      else b.title = line.slice(2).trim()
      return
    }
    if (line.startsWith("## ")) {
      const heading = line.slice(3).trim()
      const known = SECTION[heading.toLowerCase() as keyof typeof SECTION]
      section = known ?? "prose"
      stage = ""
      if (!known) b.prose.push({ heading, text: "", line: n })
      if (known === "look") {
        if (b.look) diag(n, "a brief has one ## Look; this one is ignored")
        else b.look = { text: "", line: n }
      }
      return
    }
    if (line.startsWith("### ")) {
      if (section === "tasks") {
        stage = line.slice(4).trim()
        if (!b.stages.includes(stage)) b.stages.push(stage)
      } else if (section === "prose") b.prose.at(-1)!.text += `${line}\n`
      else if (section === "look") b.look!.text += `${line}\n`
      else diag(n, "### groups tasks into stages; it only means something under ## Tasks")
      return
    }
    switch (section) {
      case "head": {
        if (line.startsWith("> ")) {
          b.logline = (b.logline ? `${b.logline} ` : "") + line.slice(2).trim()
          return
        }
        const fact = /^([a-z][\w -]*):\s*(.*)$/i.exec(line)
        if (!fact) return diag(n, "under the title: a > logline or key: value facts; this line isn't either")
        const raw = fact[2].trim()
        const assumed = ASSUMED.test(raw)
        const value = raw.replace(ASSUMED, "")
        const key = fact[1].trim()
        b.facts.push({ key, value, line: n, ...(assumed && { assumed }) })
        if (key.toLowerCase() === "mode") {
          b.modes = value.split(/[,+&]|\band\b/).map((m) => m.trim().toLowerCase()).filter(Boolean)
          for (const m of b.modes) if (!(MODES as readonly string[]).includes(m)) diag(n, `raea has no guide for the mode "${m}" yet: ${MODES.join(", ")}`)
        }
        return
      }
      case "prose":
        b.prose.at(-1)!.text += `${line}\n`
        return
      case "look":
        b.look!.text += `${line}\n`
        return
      case "tasks": {
        const m = /^\s*[-*] \[(.)\]\s+(.*)$/.exec(line)
        if (!m) return diag(n, "a task is - [ ] what, with @agent, → item, #tag or due MM-DD after it")
        const mark = MARKS[m[1]]
        if (!mark) diag(n, `[${m[1]}] isn't a task mark: [ ] to do, [/] making, [?] to review, [x] done, [-] dropped`, "error")
        if (!b.stages.includes(stage)) b.stages.push(stage)
        b.tasks.push({ line: n, mark: mark ?? "todo", stage, ...taskBody(m[2]) })
        return
      }
      case "deliver": {
        const m = /^\s*[-*]\s+(.*)$/.exec(line)
        if (!m) return diag(n, "a deliverable is - Name · spec · spec")
        const { rest, item } = linkOf(m[1])
        const parts = rest.split("·").map((s) => s.trim()).filter(Boolean)
        const brief = parts.find((s) => /^\S+\.brief$/.test(s))
        const board = parts.find((s) => /^\S+\.board$/.test(s))
        const [name, ...specs] = parts.filter((s) => s !== brief && s !== board)
        b.deliver.push({ line: n, name: name ?? "", specs, item, ...(brief && { brief }), ...(board && { board }) })
        return
      }
      case "references": {
        const m = /^\s*[-*]\s+(\S+)(?:\s+[—–-]\s+(.*))?$/.exec(line)
        if (!m) return diag(n, "a reference is - path-or-url — what to take from it")
        b.references.push({ line: n, target: m[1], note: m[2]?.trim() })
        return
      }
      case "agents": {
        const m = /^\s*[-*]\s+@([\w-]+)(?:\s+[—–-]\s+(.*))?$/.exec(line)
        if (!m) return diag(n, "an agent is - @name — what it does")
        b.agents.push({ line: n, name: m[1], role: m[2]?.trim() })
        return
      }
    }
  })
  if (!b.title) diag(0, "a brief starts with # its title", "error")
  for (const p of b.prose) p.text = p.text.trim()
  if (b.look) b.look.text = b.look.text.trim()
  return b
}

/** The ## Direction section: the direction picked for the work (docs/craft-system.md, F), which the build honours. */
export function direction(b: Brief): string | undefined {
  return b.prose.find((p) => p.heading.toLowerCase() === "direction")?.text || undefined
}

/** Writes the ## Direction section, replacing one that's there; a new one goes after ## Look, else before the first of
 *  ## Deliver and ## Tasks, else at the end. */
export function setDirection(src: string, text: string): string {
  const lines = src.replace(/\n+$/, "").split("\n")
  const head = (l: string) => l.startsWith("## ")
  const at = lines.findIndex((l) => l.trim().toLowerCase() === "## direction")
  const block = ["## Direction", ...text.trim().split("\n"), ""]
  if (at >= 0) {
    let end = at + 1
    while (end < lines.length && !head(lines[end])) end++
    lines.splice(at, end - at, ...block)
    return lines.join("\n").replace(/\n+$/, "") + "\n"
  }
  const look = lines.findIndex((l) => l.trim().toLowerCase() === "## look")
  // the starter's placeholder look is replaced: the direction is what settles it
  let lookEnd = look + 1
  while (look >= 0 && lookEnd < lines.length && !head(lines[lookEnd])) lookEnd++
  if (look >= 0 && lines.slice(look + 1, lookEnd).join("\n").trim() === LOOK_HINT) {
    lines.splice(look, lookEnd - look, ...block)
    return lines.join("\n").replace(/\n+$/, "") + "\n"
  }
  let where = -1
  if (look >= 0) {
    where = look + 1
    while (where < lines.length && !head(lines[where])) where++
  } else where = lines.findIndex((l) => /^## (deliver|deliverables|tasks)\s*$/i.test(l.trim()))
  if (where < 0) return `${lines.join("\n")}\n\n${block.join("\n")}`
  lines.splice(where, 0, ...block)
  return lines.join("\n").replace(/\n+$/, "") + "\n"
}

/** A fact's value by key (any case), or undefined. */
export function fact(b: Brief, key: string): string | undefined {
  return b.facts.find((f) => f.key.toLowerCase() === key)?.value || undefined
}

function linkOf(s: string): { rest: string; item?: string } {
  const m = /\s*(?:→|->)\s*([\w-]+)/.exec(s)
  return m ? { rest: `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`.trim(), item: m[1] } : { rest: s.trim() }
}

export function taskBody(s: string): Omit<Task, "line" | "mark" | "stage"> {
  const { rest, item } = linkOf(s)
  const agents: string[] = []
  const tags: string[] = []
  let due: string | undefined
  const text = rest
    .replace(/(^|\s)@([\w-]+)/g, (_, sp, a) => (agents.push(a.toLowerCase()), sp))
    .replace(/(^|\s)#([\w-]+)/g, (_, sp, t) => (tags.push(t), sp))
    .replace(/(^|\s)due\s+(\d{4}-\d{2}-\d{2}|\d{2}-\d{2})\b/i, (_, sp, d) => ((due = d), sp))
    .replace(/\s+/g, " ")
    .trim()
  const v = /^([a-z]+):\s+(.+)$/.exec(text)
  if (v && (VERBS as readonly string[]).includes(v[1])) return { text: v[2].charAt(0).toUpperCase() + v[2].slice(1), agents, item, tags, due, verb: v[1] }
  return { text, agents, item, tags, due }
}

// ---------- compiling against the project ----------

export interface Context {
  /** the workspace's agents, by name: a channel can call any of them */
  agents: { id: string; name: string }[]
  /** the project's items: id, its status, and what replaced it */
  items: { id: string; status: string; replaces?: string; type?: string }[]
}

/** A deliverable that plays out over time as picture (a video), so it is planned as a storyboard: its linked item is one
 *  to watch, or, unlinked, its specs give a length and a frame (90 s · 16:9). */
function timed(d: Deliverable, ctx: Context): boolean {
  const it = d.item ? ctx.items.find((i) => i.id === d.item) : undefined
  if (it?.type) return it.type === "watch"
  const s = d.specs.join(" ")
  return /\b\d+(\.\d+)?\s*s\b|\b\d+:\d{2}\b/.test(s) && /\b(16:9|9:16|4:5|1:1)\b/.test(s)
}

/** The newest version of an item: what replaced it, and what replaced that. */
export function latest(id: string, items: Context["items"]): string {
  let cur = id
  for (let guard = 0; guard < 50; guard++) {
    const next = items.find((i) => i.replaces === cur)
    if (!next) return cur
    cur = next.id
  }
  return cur
}

/** Diagnostics only the project can answer: agents that aren't connected, items that don't exist. */
export function check(b: Brief, ctx: Context): Diagnostic[] {
  const out = [...b.diagnostics]
  // @raea is raea itself, the brief's planner (raea docs/agents.feature A2b); @director is what briefs called it before 11-09
  const names = new Set([...ctx.agents.map((a) => a.name.toLowerCase()), "raea", "director"])
  const ids = new Set(ctx.items.map((i) => i.id))
  const asked = new Set<string>()
  const agentRef = (line: number, name: string) => {
    if (names.has(name.toLowerCase()) || asked.has(name.toLowerCase())) return
    asked.add(name.toLowerCase())
    out.push({ line, severity: "warning", message: `@${name} isn't an agent in this workspace`, fix: { kind: "make-agent", name } })
  }
  for (const a of b.agents) agentRef(a.line, a.name)
  for (const t of b.tasks) {
    t.agents.forEach((a) => agentRef(t.line, a))
    if (t.item && !ids.has(t.item)) out.push({ line: t.line, severity: "error", message: `→ ${t.item}: no such item in this project` })
    if (t.item && ids.has(t.item) && t.mark === "done") {
      const s = ctx.items.find((i) => i.id === latest(t.item!, ctx.items))!.status
      if (s !== "done") out.push({ line: t.line, severity: "warning", message: `marked done, but its item is ${s}` })
    }
  }
  for (const d of b.deliver) if (d.item && !ids.has(d.item)) out.push({ line: d.line, severity: "error", message: `→ ${d.item}: no such item in this project` })
  // what the work can't start without: who it's for is in the brief, but not what they should come away believing, or
  // what kind of piece it is; and a piece that's planned as a storyboard with none to plan from. The fix is shaping it.
  const head = b.facts.at(-1)?.line ?? 0
  if (b.title && !fact(b, "believe")) out.push({ line: head, severity: "warning", message: "no believe: the one thing someone should think afterwards", fix: { kind: "shape" } })
  if (b.title && !b.modes.length) out.push({ line: head, severity: "warning", message: `no mode: what kind of piece this is (${MODES.join(", ")})`, fix: { kind: "shape" } })
  if (b.modes.some((m) => BOARDED.includes(m)))
    for (const d of b.deliver) if (timed(d, ctx) && !d.board && !d.brief) out.push({ line: d.line, severity: "warning", message: `${d.name || "this deliverable"} has no storyboard (· name.board)`, fix: { kind: "shape" } })
  return out.sort((x, y) => x.line - y.line)
}

// ---------- edits written back ----------

const MARK_CHAR: Record<Mark, string> = { todo: " ", making: "/", review: "?", done: "x", dropped: "-" }

/** The source with one task's mark changed. */
export function setMark(src: string, line: number, mark: Mark): string {
  const lines = src.split("\n")
  lines[line] = lines[line].replace(/\[(.)\]/, `[${MARK_CHAR[mark]}]`)
  return lines.join("\n")
}

/** The source with one task's line rewritten from its fields (a card's details edited on the Board): its mark and
 *  indent kept, the rest written the way BRIEF.md reads it back. */
export function setTask(src: string, line: number, t: Pick<Task, "text" | "agents" | "tags" | "due" | "item" | "verb">): string {
  const lines = src.split("\n")
  const m = /^(\s*[-*]\s+\[.\]\s+)/.exec(lines[line] ?? "")
  if (!m) return src
  const text = t.verb ? `${t.verb}: ${t.text.charAt(0).toLowerCase()}${t.text.slice(1)}` : t.text
  lines[line] = [m[1] + text.trim(), ...t.agents.map((a) => `@${a}`), ...t.tags.map((x) => `#${x}`), t.due ? `due ${t.due}` : "", t.item ? `→ ${t.item}` : ""].filter(Boolean).join(" ")
  return lines.join("\n")
}

/** The source without one task's line (the to-do list's Remove, src/feed/TodoPanel.tsx). */
export function removeTask(src: string, line: number): string {
  const lines = src.split("\n")
  if (!/^\s*[-*]\s+\[.\]\s/.test(lines[line] ?? "")) return src
  lines.splice(line, 1)
  return lines.join("\n")
}

/** The source with one task's line moved to sit just before the task at line `before`, or after the last task when
 *  there is none (the to-do list's reorder). It joins the stage of the task it lands beside. */
export function moveTask(src: string, line: number, before: number | null): string {
  const lines = src.split("\n")
  const tasks = parseBrief(src).tasks
  if (!tasks.some((t) => t.line === line) || before === line) return src
  const to = before ?? (tasks.at(-1)!.line + 1)
  if (before !== null && !tasks.some((t) => t.line === before)) return src
  const [moved] = lines.splice(line, 1)
  lines.splice(to > line ? to - 1 : to, 0, moved)
  return lines.join("\n")
}

/** The source with an assumed fact confirmed: its "(assumed)" dropped, and its value replaced when one is given. */
export function confirmFact(src: string, line: number, value?: string): string {
  const lines = src.split("\n")
  const m = /^([a-z][\w -]*):\s*(.*)$/i.exec(lines[line] ?? "")
  if (!m) return src
  lines[line] = `${m[1]}: ${value?.trim() || m[2].replace(ASSUMED, "")}`
  return lines.join("\n")
}

/** The source with a task added at the end of a stage ("" for tasks outside any ###), making ## Tasks if needed. */
/** Writes a head fact: replaces `key:`'s line, or adds one after the last fact. An assumed value ends `(assumed)`. */
export function setFact(src: string, key: string, value: string, assumed = false): string {
  const lines = src.split("\n")
  const b = parseBrief(src)
  const entry = `${key}: ${value.trim()}${assumed ? " (assumed)" : ""}`
  const at = lines.findIndex((l, i) => i < headEnd(lines) && new RegExp(`^${key}:`, "i").test(l))
  if (at >= 0) lines[at] = entry
  else {
    const last = b.facts.at(-1)?.line ?? lines.findIndex((l) => l.startsWith("> "))
    lines.splice(last + 1, 0, entry)
  }
  return lines.join("\n")
}
const headEnd = (lines: string[]) => {
  const i = lines.findIndex((l) => l.startsWith("## "))
  return i < 0 ? lines.length : i
}

/** Rewrites one Deliver line (its name and specs), keeping its links. */
export function setDeliverable(src: string, line: number, name: string, specs: string[]): string {
  const lines = src.split("\n")
  const link = /\s*(→|->)\s*\S+\s*$/.exec(lines[line] ?? "")?.[0] ?? ""
  lines[line] = `- ${[name, ...specs].map((s) => s.trim()).filter(Boolean).join(" · ")}${link}`
  return lines.join("\n")
}

/** Names a deliverable's storyboard on its Deliver line (` · name.board`, before any → link). */
export function linkBoard(src: string, line: number, file: string): string {
  const lines = src.split("\n")
  const m = /^(.*?)(\s*(?:→|->)\s*\S+)?\s*$/.exec(lines[line] ?? "")
  if (!m || lines[line].includes(file)) return src
  lines[line] = `${m[1]} · ${file}${m[2] ?? ""}`
  return lines.join("\n")
}

/** Stages held by a gate: every stage after one with a #gate task that isn't done. `done` says whether a task is
 *  done, since a linked task's state comes from its item. */
export function heldStages(b: Brief, done: (t: Task) => boolean): Set<string> {
  const held = new Set<string>()
  let gate = false
  for (const stage of b.stages) {
    if (gate) held.add(stage)
    if (b.tasks.some((t) => t.stage === stage && t.mark !== "dropped" && t.tags.includes("gate") && !done(t))) gate = true
  }
  return held
}

export function addTask(src: string, stage: string, text: string): string {
  const lines = src.split("\n")
  const b = parseBrief(src)
  const inStage = b.tasks.filter((t) => t.stage === stage)
  const entry = `- [ ] ${text.trim()}`
  if (inStage.length) {
    lines.splice(inStage.at(-1)!.line + 1, 0, entry)
    return lines.join("\n")
  }
  const tasksAt = lines.findIndex((l) => /^##\s+tasks\s*$/i.test(l.trim()))
  if (tasksAt < 0) return `${src.trimEnd()}\n\n## Tasks\n${stage ? `### ${stage}\n` : ""}${entry}\n`
  if (!stage) {
    lines.splice(tasksAt + 1, 0, entry)
    return lines.join("\n")
  }
  const stageAt = lines.findIndex((l, i) => i > tasksAt && l.trim() === `### ${stage}`)
  if (stageAt >= 0) lines.splice(stageAt + 1, 0, entry)
  else {
    const end = lines.findIndex((l, i) => i > tasksAt && l.startsWith("## "))
    lines.splice(end < 0 ? lines.length : end, 0, `### ${stage}`, entry)
  }
  return lines.join("\n")
}

/** The channel calls an agent: it joins the About's ## Agents (the channel's roster), once. */
export function addAgentLine(src: string, name: string, role: string): string {
  if (parseBrief(src).agents.some((a) => a.name.toLowerCase() === name.toLowerCase())) return src
  const entry = `- @${name.toLowerCase()} — ${role}`
  const lines = src.split("\n")
  const at = lines.findIndex((l) => /^##\s+agents\s*$/i.test(l.trim()))
  if (at < 0) return `${src.trimEnd()}\n\n## Agents\n${entry}\n`
  let end = lines.findIndex((l, i) => i > at && l.startsWith("## "))
  if (end < 0) end = lines.length
  while (end > at + 1 && !lines[end - 1].trim()) end--
  lines.splice(end, 0, entry)
  return lines.join("\n")
}

/** A new project's first brief. */
/** The starter brief's placeholder under ## Look: a look that still says only this is open. */
export const LOOK_HINT = "The world it lives in: palette by what each colour means, type, camera, light."

/** The brief's settled look, if it has one (the starter's placeholder doesn't count). */
export const settledLook = (b: Brief) => (b.look?.text && b.look.text !== LOOK_HINT ? b.look.text : undefined)

export function starterBrief(name: string, logline: string): string {
  return `# ${name}
> ${logline || "One line on what this is and who it's for."}

for:
due:
audience:
believe:
mode:
voice:

## Goal
What this project has to be when it's done, and how you'll know.

## Look
${LOOK_HINT}

## Deliver
- The first thing it makes · format · length

## References
- ./refs/ — what to take from it
`
}
