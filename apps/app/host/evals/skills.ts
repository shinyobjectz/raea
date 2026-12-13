// The skill evals (raea docs/skills.feature SK7): each task in skill-tasks.ts gives a fresh agent (--agent, no default;
// only kimi so far, on its subscription, so no spend) only the raea skills `raea skills install` puts in place, and a
// fixture workspace whose feed memoryFeed holds. A run's results go to ROOT/DATE/: each task's session.jsonl and result.json, results.json
// for the run, and report.md, which names the skill commits between the last run a task passed and this one when it
// fails now. Run by hand when the skill changes; there is no nightly run (Shane, 11-05).
//   node host/evals/skills.ts [ROOT] --agent kimi [--only id,id] [--minutes 20]
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { Bridge, type BridgeEvent } from "../acp/bridge.ts"
import { allowOnce, memoryFeed } from "../acp/memory.ts"
import { registry, spawnFor } from "../acp/registry.ts"
import { TASKS, type Posted, type Task } from "./skill-tasks.ts"
import { args, opt } from "./args.ts"

const only = opt("--only")?.split(",")
const agentId = opt("--agent")
if (agentId !== "kimi") console.error("usage: node host/evals/skills.ts [ROOT] --agent kimi [--only id,id] [--minutes 20]   (no default; only kimi so far: its login is the one kept outside the run's own HOME)"), process.exit(2)
const minutes = Number(opt("--minutes") ?? 20)
const ROOT = path.resolve(args[0] ?? path.join(homedir(), ".raea/evals/skills"))
const RAEA = process.env.RAEA_BIN ?? "raea"
const TREE = process.env.RAEA_TREE ?? path.join(homedir(), "raea")
const run = path.join(ROOT, new Date().toISOString().slice(0, 10))
mkdirSync(run, { recursive: true })
const raea = (a: string[], cwd: string, env: Record<string, string> = {}) => execFileSync(RAEA, a, { cwd, encoding: "utf8", env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] })

// the skills as installed for this agent, in a home of the run's own (the agent's own login stays where it is)
const skillHome = path.join(run, "skills-home")
rmSync(skillHome, { recursive: true, force: true })
raea(["skills", "install", "--agent", "kimi", "--no-mcp"], run, { KIMI_CODE_HOME: skillHome })
const skillsDir = path.join(skillHome, "skills")
// the agent runs with a HOME of the run's own, so it finds no user-level skills (~/.claude/skills and the like) and no
// taste or settings of the person's; Kimi's login stays in its real home (KIMI_CODE_HOME), never copied
const agentHome = path.join(run, "home")
mkdirSync(agentHome, { recursive: true })
const agentEnv = { HOME: agentHome, KIMI_CODE_HOME: process.env.KIMI_CODE_HOME ?? path.join(homedir(), ".kimi-code") }

const BRIEF = `import { brief } from "raea/brief";

export default brief({
  title: "Acme launch",
  audience: "small-shop owners who sell online",
  believe: "Acme makes shipping a two-minute job",
  mode: ["explain"],
  look: "warm white ground, one orange accent, plain sans type",
  deliver: [{ name: "Launch card", specs: ["9:16", "10 s"] }],
});
`
// the workspace's standing delivery decision, as a taste line (controllers are gone since 11-20)
const DELIVERY = `import { taste } from "raea/brief";

export default taste({
  title: "Evals' house rules",
  sections: [{ heading: "Delivery", rules: [{ text: "Every video is delivered 4:5, with no burned-in captions." }] }],
});
`
const CARD = `import { AbsoluteFill, Composition, interpolate, registerRoot, useCurrentFrame } from "raea";

function Card() {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ background: "#fbf7f0", color: "#222", justifyContent: "center", alignItems: "center", fontSize: 64 }}><span style={{ opacity: o }}>Acme: shipping in two minutes</span></AbsoluteFill>;
}

registerRoot(() => <Composition id="card" width={1080} height={1920} fps={30} durationInFrames={300} component={Card} />);
`

/** A task's fixture: a workspace with project acme, its brief, and the house rules or v1 card the task wants. */
function fixture(t: Task, dir: string): string {
  const studio = path.join(dir, "studio")
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(studio, { recursive: true })
  raea(["workspace", "adopt", studio, "--name", "evals"], dir)
  raea(["project", "new", "acme"], studio)
  const project = path.join(studio, "projects/acme")
  writeFileSync(path.join(project, "brief.ts"), BRIEF)
  if (t.taste === "delivery") writeFileSync(path.join(studio, "taste.ts"), DELIVERY)
  if (t.seeded) {
    writeFileSync(path.join(project, "card.tsx"), CARD)
    raea(["render", "card.tsx", "-o", "out/card.mp4"], project)
  }
  return project
}

async function one(t: Task, spawnArgs: Awaited<ReturnType<typeof spawnFor>>): Promise<{ id: string; pass: boolean | "skipped"; why: string; seconds: number; source?: string[] }> {
  const t0 = Date.now()
  const dir = path.join(run, t.id)
  if (t.skip) return { id: t.id, pass: "skipped", why: t.skip, seconds: 0 }
  const project = fixture(t, dir)
  const feed = memoryFeed(`eval-${t.id}`, BRIEF, project)
  const posted: Posted[] = []
  if (t.seeded) {
    feed.items.push({ id: "i-1", type: "watch", title: "Acme title card", media: "card.mp4" })
  }
  const tools = async (name: string, input: Record<string, unknown>) => {
    const out = (await feed.tools(name, input)) as { item?: string }
    if (name === "feed_post" && out?.item) posted.push({ id: out.item, type: String(input.type), title: String(input.title), file: String(input.file), replaces: input.replaces as string | undefined })
    return out
  }
  let ran = ""
  let said = ""
  const sp = { ...spawnArgs, args: ["--skills-dir", skillsDir, ...spawnArgs.args], env: { ...spawnArgs.env, ...agentEnv } }
  const b = await Bridge.open({ spawn: sp, cwd: project, permit: allowOnce, tools, record: path.join(dir, "session.jsonl") })
  b.subscribe((e: BridgeEvent) => {
    if (e.kind !== "update") return
    const u = e.update as { sessionUpdate: string; title?: string; rawInput?: unknown; content?: { text?: string } }
    if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") ran += `${u.title ?? ""} ${u.rawInput ? JSON.stringify(u.rawInput) : ""}\n`
    // a line per tool call, so a watcher (antsy's stall check) sees the agent working
    if (u.sessionUpdate === "tool_call") console.log(`[skills] ${t.id}: ${(u.title ?? "tool").slice(0, 100)}`)
    if (u.sessionUpdate === "agent_message_chunk") said += u.content?.text ?? ""
  })
  const ask = `${t.ask}\n\nYou're working in this project's folder (${project}). The person is away until tomorrow and has said to go ahead without waiting for their approval on a storyboard or anything else this asks for.`
  let why: string | true
  try {
    const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error(`timed out after ${minutes} min`)), minutes * 60_000))
    await Promise.race([b.prompt([{ type: "text", text: ask }]), timeout])
    why = t.pass({ dir: project, posted, ran, said })
  } catch (e) {
    await b.cancel().catch(() => undefined)
    why = (e as Error).message
  } finally {
    b.close()
  }
  // raea's own source the agent opened (its guides are fine: `raea guide` and `raea context` print them): what the
  // skill's references should have told it
  const source = [...new Set(ran.match(new RegExp(`${TREE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(?:sdk/raea/src|core|engine|apps|io|runtime)/[\\w./-]+`, "g")) ?? [])]
  const r = { id: t.id, pass: why === true, why: why === true ? "passed" : why, seconds: Math.round((Date.now() - t0) / 1000), source }
  writeFileSync(path.join(dir, "result.json"), JSON.stringify({ ...r, posted }, null, 1))
  console.log(`[skills] ${r.pass ? "PASS" : "FAIL"} ${t.id} (${r.seconds} s): ${r.why}`)
  return r
}

const a = (await registry()).find((x) => x.id === agentId)
if (!a) throw new Error(`${agentId} isn't in the ACP registry`)
const spawnArgs = await spawnFor(a)
const results = []
for (const t of TASKS.filter((x) => !only || only.includes(x.id))) results.push(await one(t, spawnArgs).catch((e: Error) => ({ id: t.id, pass: false, why: `fixture: ${e.message}`, seconds: 0, source: [] })))

// what changed in the skill since the last run each task passed, for each that fails now (skills holds
// the raea skill and its guides; apps/cli the commands they name)
const git = (a: string[]) => execFileSync("git", ["-C", TREE, ...a], { encoding: "utf8" }).trim()
const rev = git(["log", "-1", "--format=%H", "--", "skills", "apps/cli"])
const earlier = readdirSync(ROOT).filter((d) => d < path.basename(run) && existsSync(path.join(ROOT, d, "results.json"))).sort()
const newest = [...earlier].reverse()
const last = (id: string) => newest.map((d) => JSON.parse(readFileSync(path.join(ROOT, d, "results.json"), "utf8")) as { rev: string; tasks: { id: string; pass: boolean }[] }).find((n) => n.tasks.some((x) => x.id === id && x.pass === true))
const read = (r: { source?: string[] }) => (r.source?.length ? `\n  read raea's source (the skill should have said): ${r.source.slice(0, 5).join(", ")}` : "")
const lines = results.map((r) => {
  if (r.pass !== false) return `- ${r.pass === "skipped" ? "skipped" : "pass"} ${r.id}: ${r.why}${read(r)}`
  const before = last(r.id)
  const since = before ? git(["log", "--oneline", `${before.rev}..${rev}`, "--", "skills", "apps/cli"]) : ""
  return `- FAIL ${r.id}: ${r.why}${read(r)}${before ? `\n  passed at ${before.rev.slice(0, 9)}; skill changes since:\n${since.split("\n").filter(Boolean).map((l) => `    ${l}`).join("\n") || "    (none)"}` : ""}`
})
const passed = results.filter((r) => r.pass === true).length
const ran = results.filter((r) => r.pass !== "skipped").length
writeFileSync(path.join(run, "results.json"), JSON.stringify({ date: path.basename(run), rev, agent: agentId, tasks: results }, null, 1))
writeFileSync(path.join(run, "report.md"), `# raea skill evals, ${path.basename(run)}\n\n${passed} of ${ran} passed (skill at ${rev.slice(0, 9)}, ${agentId} on its subscription: no spend).\n\n${lines.join("\n")}\n`)
console.log(`[skills] ${passed} of ${ran} passed; ${path.join(run, "report.md")}`)
process.exit(passed === ran ? 0 : 1)
