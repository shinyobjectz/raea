// The real check that a conversation opened again is the agent's own session (Shane 11-09): the live agent named (no
// default) is told a word, the bridge closes, opens again with the kept session, and is asked for the word. Uses the
// agent's own login and a turn or two of its model.
//   node host/acp/resume-live.ts AGENT [CWD]
import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Bridge, type BridgeEvent } from "./bridge.ts"
import { registry, spawnFor } from "./registry.ts"

const id = process.argv[2] || (console.error("usage: node host/acp/resume-live.ts AGENT [CWD]   (AGENT: an ACP registry id: claude-acp, codex-acp, kimi, gemini...)"), process.exit(2))
const cwd = process.argv[3] ?? mkdtempSync(path.join(os.tmpdir(), "raea-resume-live-"))
const a = (await registry()).find((x) => x.id === id)
if (!a) throw new Error(`no agent ${id} in the registry`)
const spawn = await spawnFor(a)
const open = (resume?: string) => Bridge.open({ spawn, cwd, tools: async () => ({}), permit: (o) => o.find((x) => x.kind.startsWith("allow"))?.optionId ?? o[0].optionId, resume })
async function ask(b: Bridge, text: string) {
  let said = ""
  const off = b.subscribe((e: BridgeEvent) => {
    if (e.kind === "update" && e.update.sessionUpdate === "agent_message_chunk" && e.update.content.type === "text") said += e.update.content.text
  })
  await b.prompt([{ type: "text", text }])
  off()
  return said.trim()
}
const word = ["marigold", "tangerine", "cobalt", "juniper"][Math.floor(Math.random() * 4)]
const first = await open()
console.log("opened", first.session, "caps", JSON.stringify(first.events.find((e) => e.kind === "ready")))
console.log("1>", await ask(first, `Remember this word for later: ${word}. Reply with just "ok".`))
first.close()
const again = await open(first.session)
console.log("reopened", again.session, "resumed", again.resumed)
const answer = await ask(again, "What was the word I asked you to remember? Reply with just the word.")
console.log("2>", answer)
again.close()
const ok = again.resumed && again.session === first.session && answer.toLowerCase().includes(word)
console.log(ok ? `RESUME OK (${word})` : `RESUME FAILED (wanted ${word})`)
process.exit(ok ? 0 : 1)
