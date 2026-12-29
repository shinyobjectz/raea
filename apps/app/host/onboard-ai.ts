import { cleanName, lightAsk, NAME_ASK } from "./acp/light.ts"
import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import type * as acp from "@agentclientprotocol/sdk"
import { authFailed, Bridge } from "./acp/bridge.ts"
import { removeDir } from "./acp/command.ts"
import { kimiRegion, saveRegion, type KimiRegion } from "./acp/kimi.ts"
import { type Command, login, loginInput, loginState, stopLogin, terminalCommand } from "./acp/login.ts"
import { errorText, probe, type Models, type Probe } from "./acp/probe.ts"
import { openCodeEnv, openCodeOwnSignIn } from "./acp/opencode.ts"
import type * as Wire from "./wire.ts"
import type { AgentOption } from "../src/model/types.ts"
import { entryFor, installed, kimiBinary, registry, spawnFor, type Spawn } from "./acp/registry.ts"
import { isKeyMethod, KEY_ENV, keyEnv, keyProvider, keys, type Keys } from "./keys.ts"
import { openRouterSignIn } from "./openrouter.ts"
import { plugins as keyedPlugins } from "./plugins.ts"
import { agentKind, setupResult, track } from "./telemetry.ts"
import { AGENT_ORDER } from "../src/plugins/catalog.ts"
import { say } from "../../../zoo/prompts.ts"

// Your AI: the AI someone already pays for, found on this computer or set up from nothing,
// and checked by one fixed question before raea calls it connected. POST /host/onboard {op: ai-...} (onboard.ts):
//   ai-find                  -> {agents: [{id, label, found, probe?}]}   each preset, and for those installed here
//                               whether it's signed in (an ACP session opened with no prompt: acp/probe.ts)
//   ai-connect {id, method?, region?} -> Connect   starts (or answers) getting it ready: install, login, handshake;
//                               region is Kimi's account system as the person picked it (kept as their pick)
//   ai-status {id}           -> Connect
//   ai-cancel {id}           -> {ok}      stops it: its login, the sign-in page it waits on (Back, Start again)
//   ai-region                -> {region?, why}   where a Kimi login signs in with nothing picked (acp/kimi.ts)
//   ai-code {id, code}       -> {ok}      a code pasted back from the AI's sign-in page (Claude's), sent to its login
//   ai-key {provider, key}   -> {ok}      an API key into this Mac's Keychain (keys.ts), never to raea-api
//   ai-models {id}          -> {models?, options?}  the models it can run (its session's model option: acp/probe.ts
//                               Models) and every session option it reports (optionsOf), from its last probe this run,
//                               else a probe now; none when it has no login
//   ai-prefs {id, prefs?}    -> {prefs}  its defaults on this computer (app-prefs.ts providerPrefs), set whole when given
//   images                   -> {made, openrouter, fal, signin?}  which of the services `raea gen` makes pictures with
//                               have a key here, and how an openrouter-signin is going (waiting, signed-in, failed + error)
//   openrouter-signin        -> {url}     OpenRouter's sign-in to open in the browser (openrouter.ts): a key, no paste
//   made-key {key}           -> {ok, models}   a made.app key, tried against made.app's model list, then kept as
//                                         MADE_API_KEY for every agent raea starts. made.app has no sign-in that makes
//                                         one: its OAuth tokens open only its MCP server (aud mcp.made.app/mcp), and its
//                                         REST API, which `raea gen` calls, takes made_sk_ keys only (11-14: "Invalid API
//                                         key." for the opaque token, "Invalid service token." for the MCP JWT)
//   fal-key {key}            -> {ok}      a fal key, tried against fal's pricing API, then added as a Plugins account
//                                         (plugins.ts), so FAL_KEY is in raea's env file where `raea gen` reads it
// A preset's launch is its ACP registry entry; RAEA_AGENT_CMD_<ID> (a JSON array: command and args) replaces it, which
// is how a test gives an agent that's broken on purpose.

// OpenCode is an AI of its own (acp/opencode.ts): signed in with the person's OpenCode account (OpenCode Go, Zen, a
// provider they added there), or run on an OpenRouter key raea keeps — which it reads as OPENROUTER_API_KEY only when
// it has no sign-in of its own. It's here when its command is. Listed in the catalog's one order.
export const PRESETS: readonly { id: string; label: string; bin: string }[] = [
  { id: "claude-acp", label: "Claude", bin: "claude" },
  { id: "codex-acp", label: "ChatGPT", bin: "codex" },
  { id: "kimi", label: "Kimi", bin: "kimi" },
  // Google's AI runs Antigravity (registry.ts SUCCESSORS): it's here when Antigravity's CLI is, whose sign-in it shares
  { id: "gemini", label: "Google Gemini", bin: "agy" },
  { id: "opencode", label: "OpenCode", bin: "opencode" },
].sort((a, b) => AGENT_ORDER.indexOf(a.id) - AGENT_ORDER.indexOf(b.id))

/** the connect state machine, shared with the onboarding screen (wire.ts) */
export type Connect = Wire.Connect

const override = (id: string): Spawn | undefined => {
  const v = process.env[`RAEA_AGENT_CMD_${id.toUpperCase().replace(/-/g, "_")}`]
  if (!v) return undefined
  const [command, ...args] = JSON.parse(v) as string[]
  return { command, args }
}

export function yourAI(o: { keys?: Keys; timeout?: number; fetch?: typeof fetch; signIn?: typeof openRouterSignIn; plugins?: ReturnType<typeof keyedPlugins> } = {}) {
  const k = o.keys ?? keys()
  const keyed = o.plugins ?? keyedPlugins({ keys: k })
  const runs = new Map<string, Connect>()
  /** each run's Kimi system as asked (it shows on the run as `region` once its login starts), and its stop */
  const asked = new WeakMap<Connect, KimiRegion | undefined>()
  const stops = new WeakMap<Connect, AbortController>()
  const stop = (id: string) => {
    const c = runs.get(id)
    if (c) stops.get(c)?.abort()
    // a login it waits on goes too: the next one starts afresh (a chat waiting on the same login asks for a new one)
    stopLogin(id)
    runs.delete(id)
  }
  /** OpenRouter's sign-in from Images and video or Plugins: how it's going, and its stop */
  let orSignIn: Wire.Link | null = null
  let orCancel: (() => void) | null = null
  const label = (id: string) => PRESETS.find((p) => p.id === id)?.label ?? id
  /** each agent's models and session options from its last probe that opened a session, kept for this run (New chat's
   *  picker and the settings pages ask often) */
  type Offered = { models?: Models; options?: AgentOption[] }
  const models = new Map<string, Promise<Offered | undefined>>()
  const offered = (r: Probe): Offered | undefined => (r.state === "ready" ? { ...(r.models ? { models: r.models } : {}), ...(r.options ? { options: r.options } : {}) } : undefined)
  const keep = (id: string, r: Probe) => (r.state === "ready" ? void models.set(id, Promise.resolve(offered(r))) : undefined)

  async function spawnOf(id: string, progress?: (got: number, total?: number) => void): Promise<Spawn> {
    const own = override(id)
    if (own) return own
    const a = entryFor(await registry(), id)
    if (!a) throw new Error(`${label(id)} isn't in the list of AIs raea can start right now.`)
    return spawnFor(a, { progress })
  }

  /** The keys an agent is started with. OpenCode's own sign-in decides whether an OpenRouter key raea keeps goes with
   *  them (acp/opencode.ts): its own default model stands when it is signed in to its own account. */
  const envFor = (id: string, spawn: Spawn): Promise<Record<string, string>> => (id === "opencode" ? openCodeEnv(k, async () => spawn, o.timeout) : keyEnv(k))

  /** each AI raea can start (or only those `ids` names): here or not, and signed in or not */
  async function find(ids?: string[]) {
    const agents = await Promise.all(
      PRESETS.filter((p) => !ids || ids.includes(p.id)).map(async (p) => {
        // Claude on Windows counts as here only as its claude.exe, the one the adapter can run (registry.ts): npm's
        // claude.cmd alone counted, and the look then fetched Claude Code's own installer unasked.
        // Kimi counts as here only as a Kimi raea runs (registry.ts kimiBinary): the old Kimi CLI alone is fetched over
        const found = !!override(p.id) || !!(p.id === "kimi" ? kimiBinary() : installed(p.id, process.platform === "win32" && p.id === "claude-acp" ? "claude.exe" : p.bin))
        if (!found) return { id: p.id, label: p.label, found }
        // an install it needs (an npx package, an archive) goes on, but the list doesn't wait on it past the probe's own
        // timeout: it says so, and the next look or Connect finds the install it started (npx.ts, one at a time)
        const wait = o.timeout ?? 60_000
        const still = new Promise<"still">((ok) => setTimeout(() => ok("still"), wait).unref())
        const s = await Promise.race([spawnOf(p.id), still]).catch((e: Error) => e)
        const r: Probe =
          s === "still"
            ? { state: "failed", part: "start", error: `still being fetched after ${Math.round(wait / 1000)} s`, ms: wait }
            : s instanceof Error
              ? { state: "failed", part: "start", error: s.message, ms: 0 }
              : await envFor(p.id, s).then((env) => probe(s, { env, timeout: o.timeout }))
        keep(p.id, r)
        return { id: p.id, label: p.label, found, probe: r }
      }),
    )
    return { agents }
  }

  /** The agent's terminal login (Kimi's device code, Claude's page), run here and shown in the page until it's done:
   *  false when it failed or was stopped (said on `c` already, or nothing to say once stopped). */
  async function terminalLogin(c: Connect, term: Command, kimi: KimiRegion | undefined, live: () => boolean): Promise<boolean> {
    const fail = (error: string) => (live() && Object.assign(c, { phase: "failed", part: "login", error }), false)
    const l = await login(c.id, term, { region: kimi })
    if (!live()) return false
    if (l.state === "failed") return fail(l.error ?? "the login stopped")
    const shown = () => ({ url: l.url, code: l.code, expires: l.expires, opened: l.opened, paste: l.paste })
    Object.assign(c, { phase: "login", login: shown(), ...(l.region ? { region: l.region } : {}) })
    while (loginState(c.id) === l && l.state === "waiting") {
      if (!live()) return false
      if (l.expires && Date.now() > l.expires) return fail("expired")
      // what it printed after its link (Claude's "Paste code here") reaches the page too
      Object.assign(c, { login: shown() })
      await new Promise((ok) => setTimeout(ok, 1000))
    }
    if (!live()) return false
    if (l.state !== "done") return fail(l.error ?? "the login stopped")
    return true
  }

  async function run(c: Connect, signal: AbortSignal, method?: string, kimi?: KimiRegion) {
    // a run stopped (Back, or the person starting it again) says nothing more: the one after it speaks
    const live = () => !signal.aborted
    // usage statistics: the run's end, once, as agent_setup {agent: its kind, result, part,
    // ms}; the error's words stay here, only their class goes
    const t0 = Date.now()
    let told = false
    const tell = (p: Partial<Connect>) => {
      if (told || (p.phase !== "ready" && p.phase !== "failed")) return
      told = true
      const failed = p.phase === "failed" ? setupResult(p.error ?? "") : undefined
      const result = !failed ? "ok" : failed.result !== "other" ? failed.result : p.part === "login" ? "auth_failed" : p.part === "answer" ? "no_answer" : "other"
      track("agent_setup", { agent: agentKind(c.id), result, ...(p.part ? { part: p.part } : {}), ...(failed ? { error: failed.error, ...(failed.command ? { command: failed.command } : {}) } : {}), ms: Date.now() - t0 })
    }
    const set = (p: Partial<Connect>) => void (live() && (Object.assign(c, p), tell(p)))
    const fail = (part: Connect["part"], error: string) => set({ phase: "failed", part, error })
    let spawn: Spawn
    try {
      spawn = await spawnOf(c.id, (got, total) => set({ got, total }))
    } catch (e) {
      return fail("install", (e as Error).message)
    }
    // OpenCode with no sign-in of its own and no OpenRouter key kept here: OpenRouter's sign-in in the browser
    // (openrouter.ts) gives it models, as before, and the page opens login.url. Signed in to OpenCode (OpenCode Go,
    // Zen, a provider added there) it keeps its own account, and no browser sign-in is opened for it.
    if (c.id === "opencode" && !(await k.get("openrouter")) && !(await openCodeOwnSignIn(async () => spawn, o.timeout))) {
      const s = await (o.signIn ?? openRouterSignIn)({ fetch: o.fetch }).catch((e: Error) => e)
      if (s instanceof Error) return fail("login", s.message)
      set({ phase: "login", browser: true, login: { url: s.url, expires: s.expires } })
      const key = await s.done.catch((e: Error) => e)
      if (key instanceof Error) return fail("login", key.message === "cancelled" ? "the sign-in was stopped" : key.message)
      await k.set("openrouter", key)
      set({ phase: "install", login: undefined, browser: undefined })
    }
    const env = await envFor(c.id, spawn)
    let p = await probe(spawn, { env, timeout: o.timeout, method, signal })
    if (!live()) return
    if (p.state === "login") {
      const methods = p.methods as (acp.AuthMethod & { type?: string; _meta?: Record<string, unknown> | null })[]
      const term = methods.map((m) => terminalCommand(m, spawn)).find(Boolean)
      const keyed = methods.find(isKeyMethod)
      const provider = keyed && keyProvider(keyed)
      // a sign-in of its own in the browser, not a cloud account's (Vertex, now Agent Platform, or a gateway)
      const browser = methods.find((m) => !isKeyMethod(m) && !terminalCommand(m, spawn) && !/vertex|gateway|agent-platform/i.test(m.id))
      if (term) {
        // the agent's own device code or page, run here and shown in the page (Kimi, Claude): wait for it, look again
        if (!(await terminalLogin(c, term, kimi, live))) return
        p = await probe(spawn, { env, timeout: o.timeout, signal })
      } else if (keyed && provider && (await k.get(provider))) {
        p = await probe(spawn, { env, timeout: o.timeout, method: keyed.id, signal })
      } else if (browser) {
        // ChatGPT's or Google's sign-in: the agent opens its own page in the browser and answers when it's done. Its
        // page can't be opened again from here, so the page offers Start again (ai-cancel, then ai-connect): the
        // agent is stopped and a new one opens a new page
        set({ phase: "login", browser: true })
        p = await probe(spawn, { env, timeout: 15 * 60_000, method: browser.id, signal })
      } else {
        return set({ phase: "failed", part: "login", needsKey: provider, error: "needs an API key" })
      }
    }
    if (!live()) return
    if (p.state === "login") return fail("login", "it still says it isn't signed in")
    if (p.state === "failed") return fail(p.part, p.error)
    set({ phase: "handshake", name: p.name, login: undefined, browser: undefined })
    const full = { ...spawn, env: { ...spawn.env, ...env } }
    const h = await handshake(c, full, live)
    // its login ran out, or it never had one and said nothing until asked: its login, then the question once more
    if (h && live()) {
      if (!(await terminalLogin(c, h, kimi, live))) return
      set({ phase: "handshake", login: undefined })
      const again = await handshake(c, full, live)
      if (again) fail("login", "it still says it isn't signed in")
    }
  }

  /** The test question. Answers the agent's login command when it turned out not to be signed in (auth_required, a
   *  -32000 on the turn or the session) and has a login a terminal runs; anything else is said on `c`. */
  async function handshake(c: Connect, spawn: Spawn, live: () => boolean): Promise<Command | undefined> {
    const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-handshake-"))
    const t0 = Date.now()
    const set = (p: Partial<Connect>) => void (live() && Object.assign(c, p))
    let b: Bridge | undefined
    try {
      b = await Bridge.open({ spawn, cwd, tools: async () => Promise.reject(new Error("not during the handshake")) })
      let text = ""
      b.subscribe((e) => {
        const u = e.kind === "update" ? (e.update as { sessionUpdate: string; content?: { text?: string } }) : undefined
        if (u?.sessionUpdate === "agent_message_chunk") text += u.content?.text ?? ""
      })
      const stop = await Promise.race([b.prompt([{ type: "text", text: say("probe.ready") }]), new Promise<string>((ok) => setTimeout(() => ok("timeout"), o.timeout ?? 90_000).unref())])
      if (stop === "timeout") return void set({ phase: "failed", part: "answer", error: `no answer in ${Math.round((o.timeout ?? 90_000) / 1000)} s` })
      if (!/\bready\b/i.test(text)) return void set({ phase: "failed", part: "answer", error: text.trim() ? `it answered "${text.trim().slice(0, 80)}"` : "it answered with nothing" })
      set({ phase: "ready", seconds: Math.max(1, Math.round((Date.now() - t0) / 1000)) })
    } catch (e) {
      const err = e as Error & { code?: number; data?: unknown; login?: Command }
      const term = err.login ?? (authFailed(err) ? b?.needsLogin : undefined)
      if (term) return term
      set({ phase: "failed", part: authFailed(err) ? "login" : "answer", error: errorText(err).slice(0, 300) })
    } finally {
      // the agent's process gone before its folder is removed: Windows refuses to remove a folder a process is in
      await b?.close()
      removeDir(cwd)
    }
  }

  /** The models the agent can run and every session option it has: its last probe's, else one probe now (shared by asks
   *  that arrive together). */
  function modelsFor(id: string): Promise<Offered> {
    let m = models.get(id)
    if (!m) {
      m = spawnOf(id)
        .then((s) => envFor(id, s).then((env) => probe(s, { env, timeout: o.timeout })))
        .then((r) => (r.state === "ready" ? offered(r) : (models.delete(id), undefined)), () => (models.delete(id), undefined))
      models.set(id, m)
    }
    return m.then((v) => v ?? {})
  }

  /** A chat's name from its first message, asked of the provider's lightest model (acp/light.ts); empty when it gave
   *  nothing fit to show. One at a time for each provider, so a burst of new chats doesn't start a burst of agents. */
  const naming = new Map<string, Promise<unknown>>()
  function nameChat(id: string, first: string): Promise<{ name: string; model?: string }> {
    const run = (naming.get(id) ?? Promise.resolve())
      .catch(() => {})
      .then(() => spawnOf(id))
      .then((s) => envFor(id, s).then((env) => lightAsk(s, NAME_ASK(first), { env, timeout: o.timeout })))
      .then((r) => ({ name: cleanName(r.text), ...(r.model ? { model: r.model } : {}) }))
    naming.set(id, run)
    return run
  }

  return {
    find,
    models: modelsFor,
    nameChat,
    /** Starts getting `id` ready, or answers the run already under way. `kimi` is the account system the person said
     *  theirs is on (Your AI's question, Plugins' choice): kept as their pick, and a run waiting at the other one is
     *  stopped and this one started, so switching takes at once. */
    connect(id: string, method?: string, kimi?: KimiRegion): Connect {
      const had = runs.get(id)
      if (kimi) saveRegion(kimi)
      if (had && had.phase !== "failed" && had.phase !== "ready") {
        const at = asked.get(had) ?? had.region
        if (!kimi || kimi === at) return had
        stop(id)
      }
      const c: Connect = { id, label: label(id), phase: "install" }
      const ctl = new AbortController()
      runs.set(id, c)
      asked.set(c, kimi)
      stops.set(c, ctl)
      void run(c, ctl.signal, method, kimi).catch((e: Error) => void (ctl.signal.aborted || Object.assign(c, { phase: "failed", part: "start", error: e.message })))
      return c
    },
    /** Stops getting `id` ready (Back, or Start again): its login, a sign-in page it waits on, its run. */
    cancel(id: string) {
      stop(id)
      return { ok: true }
    },
    /** Where a Kimi login would sign in now with nothing picked, and why (kimi.ts kimiRegion): what Plugins starts on. */
    region: () => kimiRegion(),
    /** A code pasted back from the AI's sign-in page (Claude's), for its login waiting on it. */
    code: (id: string, text: string) => {
      if (!text.trim()) throw new Error("Paste the code from the sign-in page.")
      if (!loginInput(id, text)) throw new Error("That sign-in isn't waiting for a code any more. Start it again.")
      return { ok: true }
    },
    status: (id: string): Connect => runs.get(id) ?? { id, label: label(id), phase: "failed", part: "start", error: "not started" },
    async key(provider: string, key: string) {
      if (!KEY_ENV[provider]) throw new Error(`raea doesn't know where ${provider} keys go.`)
      await k.set(provider, key)
      return { ok: true }
    },
    images: async () => {
      const fal = (await keyed.accounts()).some((x) => x.plugin === "fal" && x.active)
      return { made: !!(await k.get("made")), openrouter: !!(await k.get("openrouter")), fal, signin: orSignIn }
    },
    /** Signing in to OpenRouter in the browser (openrouter.ts) for its image models: its page to open; images() says how
     *  it went. The key is Your AI's OpenRouter key, so an OpenRouter AI and its pictures share one. */
    async openRouterStart() {
      orCancel?.()
      const s = await (o.signIn ?? openRouterSignIn)({ fetch: o.fetch })
      const mine = { state: "waiting" as const }
      orSignIn = mine
      orCancel = s.cancel
      s.done.then((key) => k.set("openrouter", key)).then(
        () => void (orSignIn === mine && (orSignIn = { state: "signed-in" })),
        (e: Error) => void (orSignIn === mine && e.message !== "cancelled" && (orSignIn = { state: "failed", error: e.message })),
      )
      return { url: s.url }
    },
    /** A fal key, tried first against fal's pricing API (free, needs the key), then kept the way Plugins keeps one. */
    async falKey(key: string) {
      const base = process.env.FAL_API ?? "https://api.fal.ai"
      const r = await (o.fetch ?? fetch)(`${base}/v1/models/pricing?endpoint_id=fal-ai/nano-banana-2`, { headers: { authorization: `Key ${key.trim()}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
      if (!r) throw new Error("fal couldn't be reached. Check your connection and try again.")
      if (r.status === 401 || r.status === 403) throw new Error("fal didn't accept that key. Copy it again from fal's API keys page.")
      if (!r.ok) throw new Error(`fal answered ${r.status}. Try again in a moment.`)
      await keyed.ask({ op: "add", plugin: "fal", fields: { FAL_KEY: key.trim() } })
      return { ok: true }
    },
    /** A made.app key, tried first: its model list is free and needs the key. */
    async madeKey(key: string) {
      const base = process.env.MADE_API ?? "https://www.made.app/api"
      const r = await (o.fetch ?? fetch)(`${base}/v1/models`, { headers: { authorization: `Bearer ${key.trim()}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null)
      if (!r) throw new Error("made.app couldn't be reached. Check your connection and try again.")
      if (r.status === 401 || r.status === 403) throw new Error("made.app didn't accept that key. Copy it again from made.app's API keys page.")
      if (!r.ok) throw new Error(`made.app answered ${r.status}. Try again in a moment.`)
      const j = (await r.json().catch(() => ({}))) as { data?: unknown[]; models?: unknown[] } | unknown[]
      const models = Array.isArray(j) ? j.length : (j.data ?? j.models ?? []).length
      await k.set("made", key.trim())
      return { ok: true, models }
    },
  }
}
