// One feed run on a brief with an ACP agent, the path the feed's evals move to: the agent gets the brief and makes the
// deliverable with its own craft (the raea skill and CLI), in OUT, and posts the render with feed_post. The feed then
// critiques what was posted as run-brief.ts does (raea check, clef, the write-up), and when a P0 or P1 holds it sends
// the findings to the agent as a note, in the same session, and critiques the next post. OUT gets compose.json (what
// was posted), critique-v1.json, polish.json and critique-v2.json, so host/evals/tally.ts reads it as any run; the
// session's messages go to OUT/session.jsonl. The brief stays where it is (~/Studio/internal/projects/NAME/), never in the repo.
// --pin DIR runs on a pinned export instead of the live tree, for a before/after pair: DIR/bin's raea first on PATH, with
// RAEA_HOME=DIR/share/raea and RAEA_NO_TREE=1, for the agent and the critique alike, and the agent's skills from
// DIR/skills. Run it from DIR/app, apps/app at the pair's commit, so the critique is the same on both sides. --judge DIR
// runs the critique on that export instead (default: the pin), so an after set's agent can run on its own pin and be
// judged by the before set's raea, check and rubric.
//   node host/evals/run-acp.ts BRIEF.md OUT --agent ID (an ACP registry id, no default) [--pin DIR] [--judge DIR] [--deliverable "Reel · 9:16 · 20-25 s"] [--project NAME]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Bridge, type BridgeEvent } from "../acp/bridge.ts"
import { allowOnce, memoryFeed } from "../acp/memory.ts"
import { registry, spawnFor } from "../acp/registry.ts"
import { critique } from "../critique.ts"
import { resolve, RENDERS } from "../make.ts"
import { args, opt } from "./args.ts"

const agentId = opt("--agent")
const pin = opt("--pin")
const judge = opt("--judge") ?? pin
const named = opt("--deliverable")
const projectArg = opt("--project")
const [briefAt, outAt] = args
if (!briefAt || !outAt || !agentId) {
  console.error('usage: node host/evals/run-acp.ts BRIEF.md OUT --agent ID [--pin DIR] [--judge DIR] [--deliverable "Reel · 9:16 · 20-25 s"] [--project NAME]   (ID: an ACP registry id, e.g. claude-acp, codex-acp, kimi, gemini)')
  process.exit(2)
}
const brief = readFileSync(resolve(briefAt), "utf8")
const first = brief.split(/^## Deliverables\s*$/m)[1]?.match(/^- (.+)$/m)?.[1]
const deliverable = named ?? first?.split(" · ").slice(0, 3).join(" · ")
if (!deliverable) throw new Error(`${briefAt}: no deliverable (a "## Deliverables" list, or --deliverable)`)
const project = projectArg ?? path.basename(path.dirname(resolve(briefAt)))
const OUT = resolve(outAt)
mkdirSync(OUT, { recursive: true })

const t0 = Date.now()
const at = () => `${((Date.now() - t0) / 1000).toFixed(0)} s`
const log = (k: string, v: unknown) => {
  console.log(`[run] ${at()} ${k}`, typeof v === "string" ? v : JSON.stringify(v, null, 1).slice(0, 3000))
  writeFileSync(path.join(OUT, `${k}.json`), JSON.stringify(v, null, 1))
}
const fail = (step: string, e: unknown) => {
  log("failed", { step, error: e instanceof Error ? e.message : String(e) })
  bridge?.close()
  process.exit(1)
}

// an agent's own flag for where its skills come from; one without it would read the live ~/.claude/skills
const SKILLS: Record<string, (dir: string) => string[]> = { kimi: (d) => ["--skills-dir", d] }
const pinned = (dir: string) => {
  const at = path.resolve(dir)
  return { PATH: `${at}/bin:${process.env.PATH}`, RAEA_HOME: `${at}/share/raea`, RAEA_NO_TREE: "1", RAEA_BIN: `${at}/bin/raea` }
}
if (pin && !SKILLS[agentId]) throw new Error(`--pin: ${agentId} has no way to take its skills from the pin`)
// the agent's raea is the pin's (its spawn env); the critique's, in this process, is the judge's
const agentEnv = pin ? pinned(pin) : undefined
if (judge) Object.assign(process.env, pinned(judge))
const a = (await registry()).find((x) => x.id === agentId)
if (!a) throw new Error(`${agentId} isn't in the ACP registry`)
// posts are named by run, so runs side by side never write the same file in public/media/renders
const feed = memoryFeed(`${agentId}-${path.basename(OUT)}`, brief)
let bridge: Bridge | undefined
try {
  const sp = await spawnFor(a)
  if (pin) {
    sp.args = [...SKILLS[agentId](path.join(path.resolve(pin), "skills")), ...sp.args]
    sp.env = { ...sp.env, ...agentEnv }
  }
  bridge = await Bridge.open({ spawn: sp, cwd: OUT, permit: allowOnce, tools: feed.tools, record: path.join(OUT, "session.jsonl") })
} catch (e) {
  fail("open", e)
}
const b = bridge!
// a line per tool call and its end, so a long turn shows it's moving
b.subscribe((e: BridgeEvent) => {
  if (e.kind !== "update") return
  const u = e.update as { sessionUpdate: string; title?: string; status?: string }
  if (u.sessionUpdate === "tool_call") console.log(`[agent] ${at()} ${u.title ?? ""}`)
  else if (u.sessionUpdate === "tool_call_update" && (u.status === "completed" || u.status === "failed")) console.log(`[agent] ${at()} … ${u.status}`)
})

const watchPosts = () => feed.items.filter((i) => i.type === "watch" && i.media)
/** A turn, and the render it posted: the turn must end with a new watch item. */
async function turn(step: string, text: string) {
  const before = watchPosts().length
  try {
    const stop = await b.prompt(step === "compose" ? [{ type: "resource", resource: { uri: `raea://brief/${project}`, text: brief, mimeType: "text/markdown" } }, { type: "text", text }] : [{ type: "text", text }])
    const posted = watchPosts().slice(before).pop()
    if (!posted) throw new Error(`the turn ended (${stop}) with no render posted`)
    return { stop, posted, seconds: (Date.now() - t0) / 1000 }
  } catch (e) {
    return fail(step, e)
  }
}

type Finding = { id: string; name: string; pass: boolean; rank?: string; at?: number; fix?: string; verb?: string; cause?: string }
const crit = async (name: string, media: string) => {
  const video = path.join(path.dirname(RENDERS), media)
  const side = (ext: string) => video.replace(/\.mp4$/, ext)
  try {
    const c = (await critique({ project, brief, title: name, video, manifest: existsSync(side(".render.json")) ? side(".render.json") : undefined, words: existsSync(side(".words.json")) ? side(".words.json") : undefined })) as { findings: Finding[]; strongest?: string }
    log(`critique-${name}`, c)
    return c
  } catch (e) {
    return fail(`critique-${name}`, e)
  }
}

const v1 = await turn(
  "compose",
  `You're working for the person in this project's feed. The brief is above. Make its deliverable "${deliverable}" with raea: read the raea skill first and use the \`raea\` CLI on this machine for everything (cutting the take, parts, sound, the render). Work in ${OUT}. When the piece is finished, render it with its manifest (raea render … --manifest) and post the .mp4 to the feed with feed_post as a watch item. Post only the finished piece, once. Then say in one line what you made.`,
)
log("compose", v1)
const c1 = await crit("v1", String(v1.posted.media))
const held = c1.findings.filter((f) => !f.pass && (f.rank === "P0" || f.rank === "P1"))
if (held.length) {
  // the findings as the person's note would carry them: what's wrong and the move, never a score to aim at
  const note = held.map((f) => `- ${f.name}${f.at !== undefined ? ` (at ${f.at} s)` : ""}: ${f.cause ?? f.fix ?? ""}`).join("\n")
  const v2 = await turn("polish", `Notes on "${v1.posted.title}" (item ${v1.posted.id}):\n${note}\n\nMake the next version for these notes with raea, keeping what works${c1.strongest ? ` (strongest: ${c1.strongest})` : ""}, and post it with feed_post as a watch item that replaces ${v1.posted.id}.`)
  log("polish", v2)
  await crit("v2", String(v2.posted.media))
}
console.log(`[run] done in ${at()}`)
b.close()
process.exit(0)
