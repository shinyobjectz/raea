// The feed host's model: one call, answered as text or JSON, for what the host asks a model itself: a note's move
// (notes.ts), the taste loop (taste.ts), a channel's name (suggest.ts) and a version revised from its critique (make.ts,
// revise-play.ts, write.ts). The model is Kimi (the kimi CLI's login, or KIMI_API_KEY; RAEA_KIMI_MODEL);
// RAEA_FEED_PROVIDER=openrouter sends it to a model on OpenRouter instead (RAEA_FEED_MODEL). The key stays here, never
// in the page.
import { execFile } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { kimiConfig, kimiHome } from "./acp/kimi.ts"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { parseBrief } from "../src/brief/format.ts"
import { briefSpec, specModule } from "../src/brief/spec.ts"

const MODEL = process.env.RAEA_FEED_MODEL ?? "z-ai/glm-5.3-flash"
const KIMI = process.env.RAEA_FEED_PROVIDER !== "openrouter"
const KIMI_MODEL = process.env.RAEA_KIMI_MODEL ?? "k3.1-pro"
// the kimi CLI's OAuth client, whose login this reuses
const KIMI_CLIENT = "17e5f671-d194-4dfb-9706-5516cb48c098"

/** Where the host reaches Kimi on the kimi CLI's login: the hosts Kimi's own config.toml names for its provider
 *  (base_url, and its login's oauth_host), so a kimi.ai login calls kimi.ai and a kimi.com one kimi.com; kimi.com's
 *  when it names none, as before. Its token file is the one the config keeps the login under, else the first there. */
export function kimiEndpoints(home = kimiHome()): { messages: string; token: string; credentials: string } {
  const cfg = kimiConfig(home)
  const dir = path.join(home, "credentials")
  const named = cfg.oauthKey ? path.join(dir, `${path.basename(cfg.oauthKey)}.json`) : undefined
  let credentials = named && existsSync(named) ? named : ""
  if (!credentials) {
    try {
      const name = readdirSync(dir).find((f) => f.startsWith("kimi-code") && f.endsWith(".json"))
      credentials = name ? path.join(dir, name) : ""
    } catch {
      credentials = ""
    }
  }
  const base = (cfg.baseUrl ?? "https://api.kimi.com/coding/v1").replace(/\/+$/, "")
  const auth = (cfg.oauthHost ?? "https://auth.kimi.com").replace(/\/+$/, "")
  return { messages: `${base}/messages`, token: `${auth}/api/oauth/token`, credentials }
}

/** Kimi's auth header: KIMI_API_KEY if set, else the kimi CLI's login (`kimi login`). Its access token lasts 15 minutes;
 *  a stale one is refreshed and written back to the CLI's file, so the CLI and the feed keep holding the same token. */
async function kimiAuth(at = kimiEndpoints()): Promise<Record<string, string>> {
  const key = setting("KIMI_API_KEY")
  if (key) return { "x-api-key": key }
  const file = at.credentials
  if (!file) throw new Error("no Kimi login: run `~/.kimi-code/bin/kimi login`, or set KIMI_API_KEY in ~/.raea/env")
  const cred = JSON.parse(readFileSync(file, "utf8")) as { access_token: string; refresh_token: string; expires_at: number }
  if (cred.expires_at - Date.now() / 1000 > 60) return { authorization: `Bearer ${cred.access_token}` }
  const res = await fetch(at.token, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: KIMI_CLIENT, grant_type: "refresh_token", refresh_token: cred.refresh_token }).toString(),
  })
  if (!res.ok) throw new Error(`Kimi's login refresh answered ${res.status}: run \`~/.kimi-code/bin/kimi login\``)
  const fresh = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }
  const next = { ...cred, ...fresh, refresh_token: fresh.refresh_token ?? cred.refresh_token, expires_at: Date.now() / 1000 + fresh.expires_in }
  writeFileSync(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
  return { authorization: `Bearer ${next.access_token}` }
}

/** a setting from the environment, else ~/.raea/env (KEY=value lines) */
export function setting(name: string): string | undefined {
  if (process.env[name]) return process.env[name]
  try {
    const line = readFileSync(path.join(homedir(), ".raea/env"), "utf8")
      .split("\n")
      .find((l) => l.startsWith(`${name}=`))
    return line?.slice(name.length + 1).replace(/^["']|["']$/g, "")
  } catch {
    return undefined
  }
}

export const run = (cmd: string, args: string[]) =>
  new Promise<string>((ok, fail) => execFile(cmd, args, { maxBuffer: 4 << 20 }, (err, out, errOut) => (err ? fail(new Error(errOut || String(err))) : ok(out))))

/** `raea context` for a brief as it stands: the page's text written to a scratch folder as brief.ts, the module raea
 *  reads (raea docs/projects.feature PJ0; the feed keeps brief.ts itself at PJ3) */
export function context(project: string, brief: string): Promise<string> {
  const dir = mkdtempSync(path.join(tmpdir(), `raea-context-${project.replace(/[^\w-]/g, "")}-`))
  writeFileSync(path.join(dir, "brief.ts"), specModule("brief", briefSpec(parseBrief(brief))))
  return run(process.env.RAEA_BIN ?? "raea", ["context", dir])
}

/** One model call, answered as JSON. Logs the cost with antsy (never the key). */
export async function ask(system: string, ctx: string, user: string, purpose: string): Promise<unknown> {
  const text = await askText(system, ctx, user, purpose, true)
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
  return JSON.parse(json)
}

/** One model call, answered as plain text (a whole file reads better in a fenced block than escaped inside JSON). The
 *  answer is streamed, so a long think shows as progress (a line every 30 s) rather than silence, and a stream that
 *  goes quiet for IDLE is a hang: it's dropped and asked again, once. Thinking itself is never capped. */
export async function askText(system: string, ctx: string, user: string, purpose: string, json = false, temperature?: number): Promise<string> {
  try {
    return await streamed(system, ctx, user, purpose, json, temperature)
  } catch (e) {
    if (!(e instanceof Quiet)) throw e
    console.log(`[model] ${purpose}: ${e.message}; asking again`)
    return streamed(system, ctx, user, purpose, json, temperature)
  }
}

/** the longest a model's stream may go without a byte before it counts as hung */
const IDLE = 180_000
class Quiet extends Error {}

async function streamed(system: string, ctx: string, user: string, purpose: string, json: boolean, temperature?: number): Promise<string> {
  if (KIMI) return kimi(system, ctx, user, purpose)
  const key = setting("OPENROUTER_API_KEY")
  if (!key) throw new Error("no OPENROUTER_API_KEY in the environment or ~/.raea/env")
  const abort = new AbortController()
  let idle = setTimeout(() => abort.abort(), IDLE)
  const alive = () => { clearTimeout(idle); idle = setTimeout(() => abort.abort(), IDLE) }
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: abort.signal,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        // thinking is never capped, so the answer needs room after it: a game's first version thought 50k tokens and
        // ran out at 65536 with nothing said (a reasoning model can take up to 943717)
        max_tokens: 262144,
        stream: true,
        usage: { include: true },
        ...(json ? { response_format: { type: "json_object" } } : {}),
        ...(temperature !== undefined ? { temperature } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: ctx ? [{ type: "text", text: ctx }, { type: "text", text: user }] : user },
        ],
      }),
    })
    if (!res.ok || !res.body) throw new Error(`the model answered ${res.status}: ${(await res.text()).slice(0, 300)}`)
    let text = ""
    let thought = 0
    let cost = 0
    let finish = ""
    let said = Date.now()
    let rest = ""
    const decoder = new TextDecoder()
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      alive()
      rest += decoder.decode(chunk, { stream: true })
      const lines = rest.split("\n")
      rest = lines.pop() ?? ""
      for (const line of lines) {
        if (!line.startsWith("data: ") || line === "data: [DONE]") continue
        const j = JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string; reasoning?: string }; finish_reason?: string | null }[]; usage?: { cost?: number }; error?: { message?: string } }
        if (j.error) throw new Error(`the model failed mid-answer: ${j.error.message ?? "no message"}`)
        const d = j.choices?.[0]?.delta
        text += d?.content ?? ""
        thought += d?.reasoning?.length ?? 0
        cost = j.usage?.cost ?? cost
        finish = j.choices?.[0]?.finish_reason ?? finish
      }
      if (Date.now() - said > 30_000) {
        console.log(`[model] ${purpose}: thinking ${thought} chars, answer ${text.length} chars so far`)
        said = Date.now()
      }
    }
    if (cost) run("antsy", ["spend", String(cost), `feed ${purpose} (${MODEL})`]).catch(() => {})
    // an empty answer after a long think: say why the stream ended (length is max_tokens)
    if (!text.trim()) console.log(`[model] ${purpose}: no answer after thinking ${thought} chars (finish: ${finish || "none given"})`)
    return text
  } catch (e) {
    if (abort.signal.aborted) throw new Quiet(`no reply for ${IDLE / 1000} s`)
    throw e
  } finally {
    clearTimeout(idle)
  }
}

/** One streamed call to Kimi Code's Anthropic-style endpoint, on the subscription (no per-call spend to log). Thinking
 *  is adaptive and never capped; temperature isn't sent, since a thinking call refuses it, and JSON is asked for by the
 *  prompt (ask() takes the outermost braces). */
async function kimi(system: string, ctx: string, user: string, purpose: string): Promise<string> {
  const at = kimiEndpoints()
  const auth = await kimiAuth(at)
  const abort = new AbortController()
  let idle = setTimeout(() => abort.abort(), IDLE)
  const alive = () => { clearTimeout(idle); idle = setTimeout(() => abort.abort(), IDLE) }
  try {
    const res = await fetch(at.messages, {
      method: "POST",
      signal: abort.signal,
      headers: { ...auth, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: KIMI_MODEL,
        max_tokens: 131072,
        stream: true,
        thinking: { type: "adaptive" },
        system,
        messages: [{ role: "user", content: ctx ? [{ type: "text", text: ctx }, { type: "text", text: user }] : user }],
      }),
    })
    if (!res.ok || !res.body) throw new Error(`the model answered ${res.status}: ${(await res.text()).slice(0, 300)}`)
    let text = ""
    let thought = 0
    let finish = ""
    let said = Date.now()
    let rest = ""
    const decoder = new TextDecoder()
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      alive()
      rest += decoder.decode(chunk, { stream: true })
      const lines = rest.split("\n")
      rest = lines.pop() ?? ""
      for (const line of lines) {
        // Kimi writes "data:" with no space
        if (!line.startsWith("data:")) continue
        const j = JSON.parse(line.slice(5)) as { type?: string; delta?: { type?: string; text?: string; thinking?: string; stop_reason?: string }; error?: { message?: string } }
        if (j.type === "error") throw new Error(`the model failed mid-answer: ${j.error?.message ?? "no message"}`)
        if (j.delta?.type === "text_delta") text += j.delta.text ?? ""
        if (j.delta?.type === "thinking_delta") thought += j.delta.thinking?.length ?? 0
        if (j.type === "message_delta") finish = j.delta?.stop_reason ?? finish
      }
      if (Date.now() - said > 30_000) {
        console.log(`[model] ${purpose}: thinking ${thought} chars, answer ${text.length} chars so far`)
        said = Date.now()
      }
    }
    if (!text.trim()) console.log(`[model] ${purpose}: no answer after thinking ${thought} chars (finish: ${finish || "none given"})`)
    return text
  } catch (e) {
    if (abort.signal.aborted) throw new Quiet(`no reply for ${IDLE / 1000} s`)
    throw e
  } finally {
    clearTimeout(idle)
  }
}
