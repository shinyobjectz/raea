// B083: the agent VM's Gemini agent, Antigravity, starts signed in on a run's own home, and an image installs each agent at
// its pinned version: node test/antigravity.ts
// (the registry's antigravity-acp became the Antigravity CLI 1.5.29, which reads no GEMINI_HOME and keeps its token
// elsewhere; every Gemini run on the next image failed at its sign-in, "You are not logged into Antigravity")

import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { PassThrough } from "node:stream"
import { socketEnv } from "../server/agent-env.ts"
import { install, pin, pinned } from "../server/agents.ts"
import { AGY_TOKEN, agentArgs, withAgyToken } from "../server/antigravity.ts"
import { devtoolsPages } from "../server/google-screen.ts"
import { transcriptOf } from "../server/turn-end.ts"

// antigravity.ts: Antigravity 1.5.29 reads no GEMINI_HOME, only an absolute --gemini-dir, and its token is
// antigravity-cli/antigravity-oauth-token; a socket's own sign-in, kept before 1.5.29 as antigravity-acp/acp_token.json,
// is written where it reads now, and the agent is started on that folder
{
  assert.deepEqual(agentArgs({ id: "antigravity-acp", args: ["acp", "--process-per-session"] }, "/h/.agent-homes/c/gemini/.gemini"), ["acp", "--process-per-session", "--gemini-dir=/h/.agent-homes/c/gemini/.gemini"])
  assert.deepEqual(agentArgs({ id: "antigravity-acp", args: ["acp"] }, "rel"), ["acp", `--gemini-dir=${path.resolve("rel")}`], "never a relative folder")
  assert.deepEqual(agentArgs({ id: "antigravity-acp", args: ["acp"] }), ["acp"], "no folder of its own: its default")
  assert.deepEqual(agentArgs({ id: "claude-acp", args: [] }, "/h/g"), [], "any other agent: its own arguments")
  const old = { "antigravity-acp/acp_token.json": JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "1//r", token_uri: "https://oauth2.googleapis.com/token" }), "antigravity-acp/settings.json": '{"auth":{"type":"oauth-personal"}}' }
  const carried = withAgyToken(old)
  const t = JSON.parse(carried[AGY_TOKEN] as string)
  assert.equal(t.auth_method, "consumer")
  assert.equal(t.token.refresh_token, "1//r")
  assert.ok(Date.parse(t.token.expiry) < Date.now(), "left expired, so it's refreshed first")
  assert.equal(withAgyToken({ ...old, [AGY_TOKEN]: "{}" })[AGY_TOKEN], "{}", "a sign-in made by 1.5.29 is its own")
  assert.equal(withAgyToken({ "antigravity-acp/acp_token.json": "{}" })[AGY_TOKEN], undefined)
  const home = mkdtempSync(path.join(os.tmpdir(), "units-home-"))
  const credential = "agy1:" + Buffer.from(JSON.stringify(old)).toString("base64")
  const env = socketEnv({ "x-raea-agent-env": JSON.stringify({ RAEA_GOOGLE_CREDENTIAL: credential }), "x-raea-agent-home": "c1" }, home)!
  assert.ok(path.isAbsolute(env.GEMINI_HOME))
  assert.equal(JSON.parse(readFileSync(path.join(env.GEMINI_HOME, AGY_TOKEN), "utf8")).token.refresh_token, "1//r", "the token is where Antigravity reads it")
  assert.equal(env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, "1")
  assert.equal(env.AGY_ACP_FORCE_FILE_STORAGE, undefined)
  assert.ok(agentArgs({ id: "antigravity-acp", args: ["acp"] }, env.GEMINI_HOME).includes(`--gemini-dir=${env.GEMINI_HOME}`))
  // its transcripts, which say when its turn ends, are in its data folder there
  assert.equal(transcriptOf(env.GEMINI_HOME, "s1"), path.join(env.GEMINI_HOME, "antigravity-cli", "brain", "s1", ".system_generated", "logs", "transcript.jsonl"))
  rmSync(home, { recursive: true, force: true })
  // the sign-in's own browser: the pages it has open, as Chrome's DevTools on its pipe tells them
  const to = new PassThrough()
  const from = new PassThrough()
  const pages = devtoolsPages(to, from)
  assert.deepEqual(JSON.parse(to.read().toString().replace(/\0$/, "")).method, "Target.setDiscoverTargets")
  const tell = (method: string, params: object) => from.write(JSON.stringify({ method, params }) + "\0")
  tell("Target.targetCreated", { targetInfo: { targetId: "p1", type: "page", url: "https://accounts.google.com/o/oauth2/auth" } })
  tell("Target.targetCreated", { targetInfo: { targetId: "w1", type: "service_worker", url: "https://x/sw.js" } })
  tell("Target.targetInfoChanged", { targetInfo: { targetId: "p1", type: "page", url: "https://antigravity.google/oauth-callback?code=c&state=s" } })
  from.write("not json\0")
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(pages(), ["https://antigravity.google/oauth-callback?code=c&state=s"])
  tell("Target.targetDestroyed", { targetId: "p1" })
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(pages(), [])
  console.log("ok antigravity")
}

// agents.ts: an image installs each agent as agents.pin.json pins it, never the registry's latest; a version moves only
// by `pin`
{
  const pins = pinned()
  for (const id of ["antigravity-acp", "claude-acp", "kimi-code"]) {
    const e = pins.find((a) => a.id === id)
    assert.ok(e, `${id} is pinned (the agent image installs it)`)
    const npx = e!.distribution.npx?.package
    if (npx) assert.match(npx, new RegExp(`@${e!.version.replace(/[.]/g, "\\.")}$`), `${id}'s npm package is at its pinned version`)
    for (const b of Object.values(e!.distribution.binary ?? {})) assert.match(b.sha256 ?? "", /^[0-9a-f]{64}$/, `${id}'s archive is checked by sha256`)
  }
  await assert.rejects(install("not-pinned-agent", pins), /isn't pinned in agents\.pin\.json/)
  const dir = mkdtempSync(path.join(os.tmpdir(), "units-pin-"))
  const file = path.join(dir, "pin.json")
  writeFileSync(file, JSON.stringify({ agents: [{ id: "a", name: "A", version: "1", distribution: { npx: { package: "a@1" } } }] }))
  const live = [
    { id: "a", name: "A", version: "2", distribution: { npx: { package: "a@2" } } },
    { id: "b", name: "B", version: "5", distribution: { binary: { "linux-x86_64": { archive: "https://x/b.tgz", cmd: "./b", sha256: "0".repeat(64) }, "darwin-aarch64": { archive: "https://x/b-mac.tgz", cmd: "./b" } } } },
  ]
  await pin(["b"], file, live)
  const after = pinned(file)
  assert.deepEqual(after.map((e) => `${e.id} ${e.version}`), ["a 1", "b 5"], "pinning one leaves the others where they were")
  assert.deepEqual(Object.keys(after[1].distribution.binary!), ["linux-x86_64"], "only what an agent VM runs on is kept")
  rmSync(dir, { recursive: true, force: true })
  console.log("ok agents pin")
}
