import { Bridge, type BridgeEvent } from "./bridge.ts"
import { allowOnce, memoryFeed } from "./memory.ts"
import { registry, spawnFor } from "./registry.ts"

// Drives one ACP agent through the bridge with no page: node host/acp/drive.ts AGENT CWD PROMPT [--record FILE]
// [--brief FILE]. AGENT is a registry id (kimi, claude-acp). The feed's tools answer from an in-memory feed, every
// permission is allowed once, and each event is printed as a line. What it records is what the replay tests replay.

const [id, cwd, text, ...rest] = process.argv.slice(2)
const flag = (f: string) => (rest.includes(f) ? rest[rest.indexOf(f) + 1] : undefined)
const brief = flag("--brief") ? (await import("node:fs")).readFileSync(flag("--brief")!, "utf8") : "# Brief\n\nNo brief yet."
const { items, tools } = memoryFeed(id, brief)

const a = (await registry()).find((x) => x.id === id)
if (!a) throw new Error(`${id} isn't in the ACP registry`)
const t0 = Date.now()
const b = await Bridge.open({
  spawn: await spawnFor(a),
  cwd,
  record: flag("--record"),
  permit: allowOnce,
  tools,
})
const line = (e: BridgeEvent) => {
  const s = ((Date.now() - t0) / 1000).toFixed(1).padStart(6)
  if (e.kind === "update") {
    const u = e.update as { sessionUpdate: string; content?: { text?: string }; title?: string; status?: string }
    if (u.sessionUpdate.endsWith("_chunk")) return process.stdout.write(u.sessionUpdate === "agent_message_chunk" ? (u.content?.text ?? "") : "")
    return console.log(`\n${s} ${u.sessionUpdate} ${u.title ?? ""} ${u.status ?? ""}`)
  }
  console.log(`\n${s} ${e.kind} ${JSON.stringify(e).slice(0, 300)}`)
}
b.events.forEach(line)
b.subscribe(line)
const stop = await b.prompt([{ type: "text", text }])
console.log(`\n\nstop: ${stop}; ${((Date.now() - t0) / 1000).toFixed(0)} s`)
console.log(`posted: ${JSON.stringify(items)}`)
b.close()
process.exit(0)
