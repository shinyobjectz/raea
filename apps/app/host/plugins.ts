import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { keys as aiKeys, type Keys } from "./keys.ts"
import { store } from "./secret-store.ts"
import { OS, osWords } from "../src/lib/machine.ts"

// Plugins (the Plugins page): the keyed services raea's tools call, each with as many accounts as the person has (two
// fal keys, a work and a personal Replicate), one of them in use. POST /host/plugins {op, ...}:
//   list                          -> {plugins, accounts, labels}   what can be keyed and its fields, every account (never
//                                    its secret: the last four characters only), and the names given to connections
//   add {plugin, label?, fields}  -> {accounts}   kept in this Mac's Keychain; the first account of a plugin is put in use
//   use {id}                      -> {accounts}   this account is the one raea's tools read
//   rename {id, label}            -> {accounts}
//   remove {id}                   -> {accounts}   its secrets deleted; when it was in use, the newest other one takes over
//   label {connection, label}     -> {labels}     a name of the person's own for a raea-api connection (an account on a
//                                    network: "Work Drive"), kept on this computer; an empty label drops it
// Where the account in use goes is where its tool reads it today: `raea gen` reads FAL_KEY, FISH_API_KEY, ... from the
// environment, then ~/.raea/env (raea io/home's `setting`), so those lines are written there (0600, other lines kept);
// made.app and OpenRouter keys live in the login Keychain that Your AI uses (keys.ts) and reach agents from there.
// A key already in ~/.raea/env or Your AI before any account was added here shows as an account of its own ("env" or
// "keychain"), and is kept as a managed account when another is added, so adding never loses one.

export interface Field {
  env: string
  label: string
  kind: "key" | "url"
  optional?: boolean
}
export interface Keyed {
  id: string
  /** where the account in use goes: ~/.raea/env lines, or Your AI's Keychain entry (keys.ts) under this provider */
  store: "env" | { keychain: string }
  fields: Field[]
}

export const KEYED: Keyed[] = [
  { id: "made", store: { keychain: "made" }, fields: [{ env: "MADE_API_KEY", label: "API key", kind: "key" }] },
  { id: "openrouter", store: { keychain: "openrouter" }, fields: [{ env: "OPENROUTER_API_KEY", label: "API key", kind: "key" }] },
  { id: "fal", store: "env", fields: [{ env: "FAL_KEY", label: "API key", kind: "key" }] },
  { id: "replicate", store: "env", fields: [{ env: "REPLICATE_API_TOKEN", label: "API token", kind: "key" }] },
  { id: "fish", store: "env", fields: [{ env: "FISH_API_KEY", label: "API key", kind: "key" }] },
  { id: "tripo", store: "env", fields: [{ env: "TRIPO_API_KEY", label: "API key", kind: "key" }] },
  {
    id: "modal",
    store: "env",
    fields: [
      { env: "MODAL_KEY", label: "Token ID", kind: "key" },
      { env: "MODAL_SECRET", label: "Token secret", kind: "key" },
    ],
  },
  {
    id: "comfy",
    store: "env",
    fields: [
      { env: "RAEA_COMFY_URL", label: "Server URL", kind: "url" },
      { env: "RAEA_COMFY_TOKEN", label: "Bearer token", kind: "key", optional: true },
    ],
  },
]

export interface Account {
  id: string
  plugin: string
  label: string
  /** "raea": added here; "env": found in ~/.raea/env; "keychain": found in Your AI's Keychain */
  source: "raea" | "env" | "keychain"
  active: boolean
  /** the last four characters of its first field, so two keys can be told apart */
  tail: string
  created: number
}

interface Saved {
  accounts: Omit<Account, "active" | "source">[]
  active: Record<string, string>
  labels: Record<string, string>
}

/** Secrets by name; the Keychain's, or a test's map. */
export interface Secrets {
  get(name: string): Promise<string | null>
  set(name: string, value: string): Promise<void>
  delete(name: string): Promise<void>
}

const SERVICE = () => process.env.RAEA_PLUGINS_KEYCHAIN ?? "raea-plugin-keys"
const FILE = () => process.env.RAEA_PLUGINS_FILE ?? path.join(homedir(), ".raea/plugins.json")
const ENV_FILE = () => process.env.RAEA_ENV_FILE ?? path.join(homedir(), ".raea/env")

// fal keys are "<key id>:<secret>": the colon is part of the key
const KEY = /^[A-Za-z0-9_.:-]{16,400}$/
const URL_RE = /^https?:\/\/[A-Za-z0-9._~:/?&=%+@-]{3,400}$/
const ID = /^[\w-]{1,64}$/

/** The plugins' keys kept on this computer under raea-plugin-keys (secret-store.ts); a test passes its own map. Values
 *  are checked first (check(): no spaces). */
export function keychain(memory?: Map<string, string>): Secrets {
  if (memory) return { get: async (n) => memory.get(n) ?? null, set: async (n, v) => void memory.set(n, v), delete: async (n) => void memory.delete(n) }
  return store(SERVICE())
}

function check(f: Field, v: string | undefined): string | undefined {
  const s = (v ?? "").trim()
  if (!s) {
    if (f.optional) return undefined
    throw new Error(`${f.label} is needed.`)
  }
  if (f.kind === "url" ? !URL_RE.test(s) : !KEY.test(s)) throw new Error(f.kind === "url" ? `${f.label} should be a whole address, like https://you--comfy.modal.run.` : `That ${f.label.toLowerCase()} doesn't look right. Copy the whole value from the provider's page and paste it again.`)
  return s
}

// ~/.raea/env: NAME=value lines; ours are set or taken out, every other line kept as it was
function readEnv(file: string): string[] {
  try {
    return readFileSync(file, "utf8").split("\n")
  } catch {
    return []
  }
}
function envValue(lines: string[], name: string): string | undefined {
  const l = lines.find((x) => !x.trimStart().startsWith("#") && x.split("=")[0]?.trim() === name)
  const v = l?.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")
  return v || undefined
}
function writeEnv(file: string, values: Record<string, string | undefined>) {
  let lines = readEnv(file)
  for (const [name, v] of Object.entries(values)) {
    const at = lines.findIndex((x) => !x.trimStart().startsWith("#") && x.split("=")[0]?.trim() === name)
    if (v === undefined) {
      if (at >= 0) lines = lines.filter((_, i) => i !== at)
    } else if (at >= 0) lines[at] = `${name}=${v}`
    else {
      if (lines.length && lines.at(-1) === "") lines.pop()
      lines.push(`${name}=${v}`, "")
    }
  }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, lines.join("\n"), { mode: 0o600 })
  renameSync(`${file}.tmp`, file)
}

export function plugins(o: { secrets?: Secrets; keys?: Keys; file?: string; envFile?: string; now?: () => number } = {}) {
  const secrets = o.secrets ?? keychain()
  const ai = o.keys ?? aiKeys()
  const file = () => o.file ?? FILE()
  const envFile = () => o.envFile ?? ENV_FILE()
  const now = o.now ?? Date.now

  const load = (): Saved => {
    try {
      const j = JSON.parse(readFileSync(file(), "utf8")) as Partial<Saved>
      return { accounts: j.accounts ?? [], active: j.active ?? {}, labels: j.labels ?? {} }
    } catch {
      return { accounts: [], active: {}, labels: {} }
    }
  }
  const save = (s: Saved) => {
    mkdirSync(path.dirname(file()), { recursive: true })
    writeFileSync(`${file()}.tmp`, JSON.stringify(s, null, 2), { mode: 0o600 })
    renameSync(`${file()}.tmp`, file())
  }
  const keyed = (id: unknown): Keyed => {
    const k = KEYED.find((x) => x.id === id)
    if (!k) throw new Error(`raea doesn't keep keys for ${String(id)}.`)
    return k
  }
  const secretName = (account: string, f: Field) => `${account}/${f.env}`

  /** The value in use outside this store: what raea's tools read now for this plugin. */
  async function current(k: Keyed): Promise<Record<string, string | undefined>> {
    if (k.store === "env") {
      const lines = readEnv(envFile())
      return Object.fromEntries(k.fields.map((f) => [f.env, envValue(lines, f.env)]))
    }
    return { [k.fields[0].env]: (await ai.get(k.store.keychain)) ?? undefined }
  }
  async function put(k: Keyed, values: Record<string, string | undefined>) {
    if (k.store === "env") return writeEnv(envFile(), Object.fromEntries(k.fields.map((f) => [f.env, values[f.env]])))
    const v = values[k.fields[0].env]
    if (v) await ai.set(k.store.keychain, v)
    else await ai.delete(k.store.keychain)
  }
  const tail = (v: string | undefined) => (v ? v.slice(-4) : "")

  /** A key found outside the store, with no account here in use: shown as an account of its own. */
  async function found(k: Keyed, s: Saved): Promise<Account | null> {
    if (s.active[k.id]) return null
    const cur = await current(k)
    const first = cur[k.fields[0].env]
    if (!first) return null
    const source = k.store === "env" ? "env" : "keychain"
    return { id: `${source}:${k.id}`, plugin: k.id, label: source === "env" ? "From ~/.raea/env" : "From Your AI", source, active: true, tail: tail(first), created: 0 }
  }

  async function accounts(s = load()): Promise<Account[]> {
    const own: Account[] = s.accounts.map((a) => ({ ...a, source: "raea", active: s.active[a.plugin] === a.id }))
    const outside = (await Promise.all(KEYED.map((k) => found(k, s)))).filter((a): a is Account => !!a)
    return [...outside, ...own]
  }

  async function activate(s: Saved, k: Keyed, id: string | undefined) {
    if (!id) {
      delete s.active[k.id]
      return put(k, {})
    }
    const values: Record<string, string | undefined> = {}
    for (const f of k.fields) values[f.env] = (await secrets.get(secretName(id, f))) ?? undefined
    if (!values[k.fields[0].env]) throw new Error(`That account's key isn't ${OS === "windows" ? "kept on this PC" : osWords("in this Mac's Keychain")} any more. Remove it and add it again.`)
    await put(k, values)
    s.active[k.id] = id
  }

  /** A key found outside, kept as an account here before another is added, so it isn't lost. */
  async function adopt(s: Saved, k: Keyed) {
    const f = await found(k, s)
    if (!f) return
    const cur = await current(k)
    const id = randomUUID()
    for (const fl of k.fields) if (cur[fl.env]) await secrets.set(secretName(id, fl), cur[fl.env]!)
    s.accounts.push({ id, plugin: k.id, label: f.label, tail: f.tail, created: now() - 1 })
    s.active[k.id] = id
  }

  const mine = (s: Saved, id: unknown) => {
    const a = s.accounts.find((x) => x.id === id)
    if (!a) throw new Error("That account isn't here any more.")
    return a
  }

  return {
    accounts,
    async ask(b: Record<string, unknown>) {
      switch (b.op) {
        case "list": {
          const s = load()
          return { plugins: KEYED.map(({ id, fields }) => ({ id, fields })), accounts: await accounts(s), labels: s.labels }
        }
        case "add": {
          const k = keyed(b.plugin)
          const given = (b.fields ?? {}) as Record<string, string>
          const values: Record<string, string | undefined> = {}
          for (const f of k.fields) values[f.env] = check(f, given[f.env])
          const s = load()
          await adopt(s, k)
          const id = randomUUID()
          for (const f of k.fields) if (values[f.env]) await secrets.set(secretName(id, f), values[f.env]!)
          const n = s.accounts.filter((a) => a.plugin === k.id).length
          const label = typeof b.label === "string" && b.label.trim() ? b.label.trim().slice(0, 60) : n ? `Account ${n + 1}` : "Personal"
          s.accounts.push({ id, plugin: k.id, label, tail: tail(values[k.fields[0].env]), created: now() })
          // the first account is put in use; another waits until the person picks it
          if (!s.active[k.id]) await activate(s, k, id)
          save(s)
          return { accounts: await accounts(s), id }
        }
        case "use": {
          const s = load()
          const a = mine(s, b.id)
          await activate(s, keyed(a.plugin), a.id)
          save(s)
          return { accounts: await accounts(s) }
        }
        case "rename": {
          const s = load()
          const a = mine(s, b.id)
          const label = String(b.label ?? "").trim().slice(0, 60)
          if (!label) throw new Error("A name is needed.")
          a.label = label
          save(s)
          return { accounts: await accounts(s) }
        }
        case "remove": {
          const s = load()
          const id = String(b.id ?? "")
          // a key found outside (env:fal, keychain:made): taken out of where it was found
          const outside = /^(env|keychain):([\w-]+)$/.exec(id)
          if (outside) {
            const k = keyed(outside[2])
            if (!s.active[k.id]) await put(k, {})
            return { accounts: await accounts(s) }
          }
          const a = mine(s, id)
          const k = keyed(a.plugin)
          for (const f of k.fields) await secrets.delete(secretName(a.id, f))
          s.accounts = s.accounts.filter((x) => x.id !== a.id)
          if (s.active[k.id] === a.id) {
            const next = s.accounts.filter((x) => x.plugin === k.id).sort((x, y) => y.created - x.created)[0]
            await activate(s, k, next?.id)
          }
          save(s)
          return { accounts: await accounts(s) }
        }
        case "label": {
          const s = load()
          const c = String(b.connection ?? "")
          if (!ID.test(c)) throw new Error("Which connection? An id is needed.")
          const label = String(b.label ?? "").trim().slice(0, 60)
          if (label) s.labels[c] = label
          else delete s.labels[c]
          save(s)
          return { labels: s.labels }
        }
        default:
          throw new Error(`plugins: no op ${String(b.op)}`)
      }
    },
  }
}
