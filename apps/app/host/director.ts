// The Director's brain on the feed's host, for the dev server (docs/craft-system.md, C and E). It reads the project as
// `raea context` prints it and answers with JSON: a round of shaping questions, the facts once shaped, or a
// storyboard. The model is Kimi (the kimi CLI's login, or KIMI_API_KEY; RAEA_KIMI_MODEL), the feed's one agent model;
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

/** Where the Director reaches Kimi on the kimi CLI's login: the hosts Kimi's own config.toml names for its provider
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

export interface ShapeAnswer {
  key: string
  ask: string
  answer: string
  /** the person kept the Director's guess rather than choosing or writing their own */
  kept: boolean
}

const SHAPE = `You are the Director on this raea project. The brief isn't shaped yet. Your job is to shape it with the person, two or three questions a round, before anything is made.

Answer with JSON only, in this shape:
{"note": "one plain sentence to the person",
 "questions": [{"key": "audience", "fact": "audience", "ask": "Who is it for, and where will they see it?", "options": ["…", "…", "…"], "guess": "…"}],
 "facts": {"audience": {"value": "…", "assumed": false}, "believe": {"value": "…", "assumed": true}, "mode": {"value": "explain", "assumed": false}, "voice": {"value": "…", "assumed": true}},
 "deliver": {"name": "Walkthrough", "specs": ["90 s", "16:9", "with sound"]}}

Rules:
- Ask about what the work can't start without: who it's for (audience), the one thing they should think afterwards (believe), what kind of piece it is (mode: pitch, explain, story, play or tool; two may mix, like "story, pitch"), the narrator and tone (voice), and what it delivers (length, shape, sound) when the brief doesn't say.
- The mode is one of raea's modes by name, nothing else: when you ask it, its options are those names ("story", "pitch", "story, pitch"), and its fact's value is one or two of them. Say what a mode means in the question, not in the option.
- Each question asserts its likely answer as "guess", written as the answer itself, and offers two to four short, specific options. The guess is one of them.
- Never ask for colours, fonts or styles. Never ask what the brief already answers.
- Round 1: two or three questions, and leave "facts" empty. Round 2, only if an answer opened something new: one or two questions. Otherwise, or on any round after 2, ask nothing ("questions": []) and fill "facts" with all four, plus "deliver" when you can.
- A fact the person gave, or a guess they kept, has "assumed": false. A fact you inferred without asking has "assumed": true.
- Write in plain, specific words, for this project. No buzzwords.`

const BOARD = `You are the Director on this raea project. Make the storyboard for the deliverable named below, following the brief, the person's taste and the mode's guide above (one project through one loop for explain; a camera map and shots on a subject for story; the hook in two seconds for pitch). The person approves it before anything renders.

Answer with JSON only:
{"title": "… storyboard", "logline": "one line: who it's for and the one thing they should believe", "scenes": [{"scene": "short name", "screen": "what is on screen, and how the camera or cursor moves", "narration": "the exact words the voice says, or — for none", "payoff": "what the viewer now knows or feels"}]}

Rules: when the brief has a ## Direction, every scene follows it (its palette, type, layout and camera). As many scenes as the length needs (about one per 10 to 15 seconds). Every name the narration says is on screen in that scene. Never invent facts, numbers or quotes. Plain words.`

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
    if (cost) run("antsy", ["spend", String(cost), `Director ${purpose} (${MODEL})`]).catch(() => {})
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

export async function shape(project: string, brief: string, round: number, answers: ShapeAnswer[]): Promise<unknown> {
  const ctx = await context(project, brief)
  const said = answers.length
    ? `Answers so far:\n${answers.map((a) => `- ${a.ask} → ${a.answer}${a.kept ? " (kept your guess)" : ""}`).join("\n")}`
    : "No answers yet."
  return modes((await ask(SHAPE, ctx, `This is round ${round}. ${said}`, `shape round ${round}`)) as Shaped)
}

// raea's modes (src/brief/format.ts MODES): the brief's guides, storyboards and directions follow these names only
const MODES = ["pitch", "explain", "story", "play", "tool"]
/** The mode names a phrase uses, joined ("story, pitch"), or "" when it names none. */
export const modeOf = (text: string) => MODES.filter((m) => new RegExp(`\\b${m}\\b`, "i").test(text)).join(", ")

interface Shaped {
  questions?: { key?: string; fact?: string; options?: string[]; guess?: string }[]
  facts?: Record<string, { value: string; assumed: boolean } | undefined>
}

/** Holds the model to the mode names: a mode option or fact that names none is dropped (the brief then says no mode
 *  is set, rather than carrying a description nothing downstream reads). */
export function modes(out: Shaped): Shaped {
  for (const q of out.questions ?? []) {
    if (q.key !== "mode" && q.fact !== "mode") continue
    const options = [...new Set((q.options ?? []).map(modeOf).filter(Boolean))]
    q.options = options.length >= 2 ? options : ["explain", "story", "pitch"]
    const guess = modeOf(q.guess ?? "")
    q.guess = q.options.includes(guess) ? guess : q.options[0]
  }
  const fact = out.facts?.mode
  if (fact) {
    const value = modeOf(fact.value)
    if (value) fact.value = value
    else delete out.facts!.mode
  }
  return out
}

export async function board(project: string, brief: string, deliverable: string, note?: string, previous?: string): Promise<unknown> {
  const ctx = await context(project, brief)
  const redo = previous ? `\n\nThe last version:\n${previous}\n\nThe person's note on it: ${note ?? "(none)"}\nMake the next version, changing what the note asks and keeping the rest.` : ""
  const user = `The deliverable: ${deliverable}.${redo}`
  const purpose = previous ? "board revision" : "board"
  const b = await ask(BOARD, ctx, user, purpose)
  const wrong = misshapen(b)
  if (!wrong) return b
  // a board missing a field reaches the page and the composer as undefined (CJ run 12: boardText threw): asked again
  // once, told what was wrong
  console.log(`[board] ${wrong}; asking again`)
  const again = await ask(BOARD, ctx, `${user}\n\nYour last answer ${wrong}. Answer with the JSON shape above, every field of every scene a string.`, purpose)
  const still = misshapen(again)
  if (still) throw new Error(`the Director's storyboard ${still}, twice`)
  return again
}

/** What's wrong with a board's JSON, or undefined: a title, and scenes each with scene, screen, narration and payoff as
 *  strings. */
export function misshapen(b: unknown): string | undefined {
  const o = b as { title?: unknown; scenes?: unknown }
  if (typeof o?.title !== "string") return "has no title"
  if (!Array.isArray(o.scenes) || !o.scenes.length) return "has no scenes"
  for (const [i, sc] of o.scenes.entries()) {
    const missing = ["scene", "screen", "narration", "payoff"].filter((k) => typeof (sc as Record<string, unknown>)?.[k] !== "string")
    if (missing.length) return `has scene ${i + 1} without ${missing.join(" or ")} (it has ${Object.keys(sc ?? {}).join(", ") || "nothing"})`
  }
  return undefined
}
