// A quick ask of a provider's smallest model (raea docs/agents.feature: a chat's name): start the agent, open a
// session in an empty folder with no tools of raea's, put it on the lightest model it lists, ask once, take what it
// says, and stop it. Nothing is kept: no session file of raea's, no thread. For short jobs a chat shouldn't spend its
// own turn on (naming a chat from its first message).
import { removeDir, start, stop } from "./command.ts"
import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable, Writable } from "node:stream"
import * as acp from "@agentclientprotocol/sdk"
import { INIT, type Models, modelsOf } from "./probe.ts"
import type { Spawn } from "./registry.ts"

/** light models by what providers call them, lightest first */
const LIGHT = [/haiku/i, /flash[- ]?lite/i, /\bnano\b/i, /\bmini\b/i, /\blite\b/i, /flash/i, /\bsmall\b/i, /\bfast\b/i, /turbo/i, /instant/i]

/** The lightest model the agent lists, by name: undefined when none reads as light (it then answers on its own). */
export function lightest(m: Models | undefined): string | undefined {
  if (!m) return undefined
  for (const re of LIGHT) {
    const hit = m.options.find((o) => re.test(o.value) || re.test(o.name))
    if (hit) return hit.value
  }
  return undefined
}

/** What the agent says to `ask`, on its lightest model. Refuses every permission: a quick ask uses no tools. */
export async function lightAsk(s: Spawn, ask: string, o: { timeout?: number; env?: Record<string, string> } = {}): Promise<{ text: string; model?: string }> {
  const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-light-"))
  const child = start(s.command, s.args, { cwd, env: { ...process.env, ...s.env, ...o.env }, stdio: ["pipe", "pipe", "ignore"] })
  let text = ""
  const gone = new Promise<never>((_, no) => {
    child.once("error", (e) => no(e))
    child.once("exit", (code) => no(new Error(`it stopped (exit ${code}) before answering`)))
  })
  const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("no answer in time")), o.timeout ?? 45_000).unref())
  const conn = new acp.ClientSideConnection(
    () => ({
      sessionUpdate: async (u) => {
        const up = u.update
        if (up.sessionUpdate === "agent_message_chunk" && up.content.type === "text") text += up.content.text
      },
      requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
    }),
    acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>),
  )
  const asked = (async () => {
    await conn.initialize(INIT)
    const session = await conn.newSession({ cwd, mcpServers: [] })
    const models = modelsOf(session.configOptions)
    const model = lightest(models)
    if (models && model && model !== models.current) await conn.setSessionConfigOption({ sessionId: session.sessionId, configId: models.option, value: model }).catch(() => {})
    await conn.prompt({ sessionId: session.sessionId, prompt: [{ type: "text", text: ask }] })
    return { text: text.trim(), ...(model ? { model } : {}) }
  })()
  try {
    return await Promise.race([asked, gone, late])
  } finally {
    await stop(child)
    removeDir(cwd)
  }
}

/** A chat's name as the model gave it, made fit to show: its first line, no quotes or closing stop, eight words and
 *  sixty letters at most. Empty when it gave nothing usable (a refusal, a paragraph). */
export function cleanName(said: string): string {
  const line = (said.split("\n").map((l) => l.trim()).find(Boolean) ?? "").replace(/^(?:title|name)\s*:\s*/i, "").replace(/^["'“‘`*#\s]+|["'”’`*\s.]+$/g, "")
  const words = line.split(/\s+/).filter(Boolean)
  if (!words.length || words.length > 10 || /^(i |i'm|sorry|sure|here)/i.test(line)) return ""
  return words.slice(0, 8).join(" ").slice(0, 60)
}

export const NAME_ASK = (first: string) =>
  `Name this conversation from its first message, in two to five words, as a short title a person would recognise in a list. Answer with the title only: no quotes, no full stop, no other words.\n\nFirst message:\n${first.slice(0, 1200)}`
