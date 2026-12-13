// Ideate's brain tried on an agent of this computer's: node --experimental-strip-types host/ideate/probe.ts [ID...]
// With no id it lists the registry's agents and whether each is installed here. With ids, each is asked one turn of
// an ideation session (two rounds: its words and calls, then what its call gave) and the timings are printed, so a
// new agent can be checked against the calls-as-text protocol (brain.ts) before anyone relies on it. LOOK=1 also has
// each look something up on the web (brain.ts look).
import { acpBrain, type Msg, type Tool } from "./brain.ts"
import { entryFor, registry, spawnFor } from "../acp/registry.ts"

const tools: Tool[] = [
  { type: "function", function: { name: "set_making", description: "Say what this session makes", parameters: { type: "object", properties: { making: { type: "string", enum: ["brief", "deck"] }, why: { type: "string" } }, required: ["making"] } } },
  { type: "function", function: { name: "write_section", description: "Write or replace a section of the brief", parameters: { type: "object", properties: { heading: { type: "string" }, markdown: { type: "string" } }, required: ["heading", "markdown"] } } },
  { type: "function", function: { name: "search_workspace", description: "Search the workspace's projects, library and references", parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } } },
]
const system = "You are running an ideation session: a creative producer on a voice call, helping someone shape the brief for a project. How you talk: you are heard, not read. One or two short sentences a turn, plain words. When they tell you something for the brief, write it down with write_section as you answer.\nThe brief now: (empty)"

async function read(res: Response) {
  const t0 = Date.now()
  let first = 0
  let text = ""
  const calls: { name: string; args: string }[] = []
  let model = ""
  let error = ""
  let buf = ""
  const dec = new TextDecoder()
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true })
    const parts = buf.split("\n\n")
    buf = parts.pop() ?? ""
    for (const p of parts) {
      if (!p.startsWith("data: ") || p === "data: [DONE]") continue
      const j = JSON.parse(p.slice(6))
      if (j.error) error = j.error.message
      if (j.model) model = j.model
      const d = j.choices?.[0]?.delta
      if (d?.content) {
        if (!first) first = Date.now() - t0
        text += d.content
      }
      for (const c of d?.tool_calls ?? []) calls.push({ name: c.function.name, args: c.function.arguments })
    }
  }
  return { first, whole: Date.now() - t0, text, calls, model, error }
}

const ids = process.argv.slice(2)
const all = await registry()
if (!ids.length) {
  for (const a of all) console.log(`${a.id}\t${a.name}`)
  process.exit(0)
}
for (const id of ids) {
  const a = entryFor(all, id)
  if (!a) {
    console.log(`${id}: not in the registry`)
    continue
  }
  const t0 = Date.now()
  const brain = acpBrain({ spawn: async () => (await spawnFor(a))!, log: (l) => console.log(`  ${id}: ${l}`) })
  try {
    await brain.warm()
    console.log(`${id} (${a.name}): session up in ${Date.now() - t0} ms`)
    const said: Msg = { role: "user", content: "It's a thirty second launch film for a trail running shoe, the Ridge Two, for weekend runners." }
    const r1 = await read(await brain.complete({ messages: [{ role: "system", content: system }, said], tools, stream: true }))
    console.log(`  round 1: first words ${r1.first} ms, whole ${r1.whole} ms, on ${r1.model}${r1.error ? `, ERROR ${r1.error}` : ""}`)
    console.log(`    said: ${JSON.stringify(r1.text.slice(0, 220))}`)
    console.log(`    calls: ${r1.calls.map((c) => `${c.name}(${c.args.slice(0, 80)})`).join(" | ") || "(none)"}`)
    const valid = r1.calls.every((c) => { try { JSON.parse(c.args); return tools.some((t) => t.function.name === c.name) } catch { return false } })
    console.log(`    calls well formed: ${valid}; a tag left in the words: ${/<\/?call/.test(r1.text)}`)
    if (r1.calls.length) {
      const asked = r1.calls.map((c, i) => ({ id: `c${i}`, function: { name: c.name, arguments: c.args } }))
      const msgs: Msg[] = [said, { role: "assistant", content: r1.text, tool_calls: asked }, ...asked.map((c) => ({ role: "tool", tool_call_id: c.id, content: "Done." }))]
      const r2 = await read(await brain.complete({ messages: [{ role: "system", content: system }, ...msgs], tools, tool_choice: "none", stream: true }))
      console.log(`  round 2: first words ${r2.first} ms, whole ${r2.whole} ms; said ${JSON.stringify(r2.text.slice(0, 160))}; calls ${r2.calls.length}${r2.error ? `, ERROR ${r2.error}` : ""}`)
    }
    if (process.env.LOOK) {
      const t = Date.now()
      const got = await brain.look("What is the current stable version of the Bevy game engine, and when was it released?")
      console.log(`  look: ${Date.now() - t} ms; ${JSON.stringify(got.slice(0, 400))}`)
    }
  } catch (e) {
    console.log(`${id}: FAILED ${(e as Error).message.slice(0, 300)}`)
  }
  await brain.close()
}
process.exit(0)
