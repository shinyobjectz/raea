// The agent VM's OpenAI agent, Codex (codex-acp): its device-code sign-in is read off what `codex login --device-auth`
// prints, the sign-in goes back as one string and is written into a run's own CODEX_HOME, never the agent VM's, and the
// image installs it with the Codex CLI it drives at pinned versions: node test/codex.ts

import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { codexGiven, socketEnv } from "../server/agent-env.ts"
import { pin, pinned } from "../server/agents.ts"
import { emailIn, OPENAI_KEY, packCredential, renewals, unpackCredential, deviceIn } from "../server/codex-token.ts"

// what Codex 0.177 prints, escapes and all
{
  const out =
    "Welcome to Codex [v\x1b[90m0.177.3\x1b[0m]\n\nFollow these steps to sign in with ChatGPT using device code authorization:\n\n1. Open this link in your browser and sign in to your account\n   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\n\n2. Enter this one-time code \x1b[90m(expires in 15 minutes)\x1b[0m\n   \x1b[94m059D-BAPH7\x1b[0m\n"
  assert.deepEqual(deviceIn(out), { url: "https://auth.openai.com/codex/device", code: "059D-BAPH7" })
  assert.equal(deviceIn(out.slice(0, out.indexOf("2."))), undefined, "no code yet: not started")
  assert.ok(OPENAI_KEY.test("sk-proj-" + "a".repeat(40)))
  assert.ok(!OPENAI_KEY.test("sk-ant-api03-" + "a".repeat(40)), "an Anthropic key is never taken for OpenAI's")
  console.log("ok codex device code")
}

const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`
const auth = (account: string, refreshed: string, access: string) => JSON.stringify({ OPENAI_API_KEY: null, auth_mode: "chatgpt", last_refresh: refreshed, tokens: { id_token: jwt({ email: "a@example.com" }), access_token: access, refresh_token: "r", account_id: account } })

// a sign-in's folder packs to one string and unpacks into a run's own CODEX_HOME; a folder that renewed the same
// account later keeps its own (each renewal retires the one before)
{
  const dir = mkdtempSync(path.join(os.tmpdir(), "units-codex-"))
  const from = path.join(dir, "signin")
  mkdirSync(from)
  assert.equal(packCredential(from), undefined, "no auth.json: nothing to hand back")
  writeFileSync(path.join(from, "auth.json"), auth("acct-1", "2026-12-01T00:00:00Z", "old"))
  const credential = packCredential(from)!
  assert.match(credential, /^cdx1:[A-Za-z0-9+/=]+$/)
  assert.equal(emailIn(credential), "a@example.com")

  const root = path.join(dir, "root")
  const env = socketEnv({ "x-raea-agent-env": JSON.stringify({ RAEA_CODEX_CREDENTIAL: credential }), "x-raea-agent-home": "c1" }, root)!
  assert.equal(env.CODEX_HOME, path.join(root, ".agent-homes", "c1", "codex"))
  assert.equal(env.RAEA_CODEX_CREDENTIAL, undefined, "the string itself never reaches the agent")
  assert.equal(JSON.parse(readFileSync(path.join(env.CODEX_HOME, "auth.json"), "utf8")).tokens.access_token, "old")
  assert.match(readFileSync(path.join(env.CODEX_HOME, "config.toml"), "utf8"), /cli_auth_credentials_store = "file"/)
  assert.ok(!existsSync(path.join(root, ".codex")), "never the computer's own Codex folder")

  writeFileSync(path.join(env.CODEX_HOME, "auth.json"), auth("acct-1", "2026-12-10T00:00:00Z", "renewed"))
  unpackCredential(credential, env.CODEX_HOME)
  assert.equal(JSON.parse(readFileSync(path.join(env.CODEX_HOME, "auth.json"), "utf8")).tokens.access_token, "renewed", "its own renewal is kept")
  const other = packCredential((writeFileSync(path.join(from, "auth.json"), auth("acct-2", "2026-12-01T00:00:00Z", "other")), from))!
  unpackCredential(other, env.CODEX_HOME)
  assert.equal(JSON.parse(readFileSync(path.join(env.CODEX_HOME, "auth.json"), "utf8")).tokens.account_id, "acct-2", "another account replaces it")
  assert.throws(() => unpackCredential("agy1:e30=", env.CODEX_HOME), /isn't a ChatGPT sign-in/)

  // an API key's socket: the key goes to the agent, its folder is ready for the sign-in codex-acp writes
  const k = socketEnv({ "x-raea-agent-env": JSON.stringify({ OPENAI_API_KEY: "sk-proj-" + "a".repeat(40), RAEA_STEP: "cut" }), "x-raea-agent-home": "c2" }, root)!
  assert.equal(k.OPENAI_API_KEY, "sk-proj-" + "a".repeat(40))
  // the step its run is in goes with it (record.rs step), a step's name and nothing else, never in place of a key
  assert.deepEqual([k.RAEA_STEP, socketEnv({ "x-raea-agent-env": JSON.stringify({ OPENAI_API_KEY: "sk-x", RAEA_STEP: "cut; rm -rf /" }), "x-raea-agent-home": "c2" }, root)!.RAEA_STEP], ["cut", undefined])
  assert.throws(() => socketEnv({ "x-raea-agent-env": JSON.stringify({ RAEA_STEP: "cut" }), "x-raea-agent-home": "c2" }, root), /names none of/)
  assert.ok(!existsSync(path.join(k.CODEX_HOME, "auth.json")))
  rmSync(dir, { recursive: true, force: true })
  console.log("ok codex sign-in per run")
}

// a renewal Codex writes in a run's folder goes back once (each renewal retires the one before, so raea cloud keeps the
// new one); a folder that kept a later renewal than the socket was given hands it back as the socket opens
{
  const dir = mkdtempSync(path.join(os.tmpdir(), "units-codex-renew-"))
  const from = path.join(dir, "signin")
  mkdirSync(from)
  writeFileSync(path.join(from, "auth.json"), auth("acct-1", "2026-12-01T00:00:00Z", "old"))
  const given = packCredential(from)!
  const headers = { "x-raea-agent-env": JSON.stringify({ RAEA_CODEX_CREDENTIAL: given }), "x-raea-agent-home": "r1" }
  assert.equal(codexGiven(headers), given)
  assert.equal(codexGiven({ "x-raea-agent-env": JSON.stringify({ OPENAI_API_KEY: "sk-proj-" + "a".repeat(40) }) }), "", "an API key's socket has none to hand back")
  const env = socketEnv(headers, dir)!
  const next = renewals(env.CODEX_HOME, given)
  assert.equal(next(), undefined, "unchanged: nothing goes back")
  writeFileSync(path.join(env.CODEX_HOME, "auth.json"), auth("acct-1", "2026-12-09T00:00:00Z", "renewed"))
  const back = next()!
  assert.match(back, /^cdx1:/)
  assert.equal(JSON.parse(Buffer.from(back.slice(5), "base64").toString("utf8")).tokens.access_token, "renewed")
  assert.equal(next(), undefined, "handed back once")

  // the socket closed before it went back: the next socket on this folder, given the old one, hands it back at once
  const again = socketEnv(headers, dir)!
  assert.equal(JSON.parse(readFileSync(path.join(again.CODEX_HOME, "auth.json"), "utf8")).tokens.access_token, "renewed", "the folder's later renewal is kept")
  assert.equal(renewals(again.CODEX_HOME, given)(), back)
  assert.equal(renewals(again.CODEX_HOME, back)(), undefined, "given the renewed one: nothing to hand back")
  rmSync(dir, { recursive: true, force: true })
  console.log("ok codex renewal handed back")
}

// the image installs codex-acp at its pin, and the Codex CLI it drives at an exact version (its package names a range);
// re-pinning from the registry keeps that
{
  const e = pinned().find((a) => a.id === "codex-acp")!
  assert.match(e.distribution.npx!.package, new RegExp(`@${e.version.replace(/[.]/g, "\\.")}$`))
  assert.ok(e.with?.some((p) => /^@openai\/codex@\d+\.\d+\.\d+$/.test(p)), "the Codex CLI is pinned to one version")
  const dockerfile = readFileSync(new URL("../deploy/host/agent/Dockerfile", import.meta.url), "utf8")
  assert.match(/ARG AGENTS="([^"]*)"/.exec(dockerfile)![1], /\bcodex-acp\b/, "the agent image installs it")
  const dir = mkdtempSync(path.join(os.tmpdir(), "units-codex-pin-"))
  const file = path.join(dir, "pin.json")
  writeFileSync(file, JSON.stringify({ agents: [{ id: "c", name: "C", version: "1", distribution: { npx: { package: "c@1" } }, with: ["d@2.0.0"] }] }))
  await pin(["c"], file, [{ id: "c", name: "C", version: "3", distribution: { npx: { package: "c@3" } } }])
  assert.deepEqual(pinned(file)[0].with, ["d@2.0.0"])
  rmSync(dir, { recursive: true, force: true })
  console.log("ok codex pinned")
}
