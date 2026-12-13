// raea cloud's pure parts, checked without a container: node test/units.ts
// (gpu.ts reads vulkaninfo's summary and picks the device; offload.ts plans which project a render sends and how its
// paths read on the worker)

import assert from "node:assert/strict"
import { execSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { parseSummary, pick } from "../server/gpu.ts"
import { CHECK_ARGS, checkRender, otherRaea, plan, projectRoot } from "../server/offload.ts"
import { shellEnv } from "../server/shell-os.ts"
import { claudeStopHook, jobsOf, lastLine, markedEnd, sessionIn, transcriptOf, turnEndOf, watchEnd, watchTurnEnd } from "../server/turn-end.ts"
import { landedAnswer, linkIn, packCredential, unpackCredential } from "../server/google-token.ts"
import { AGY_TOKEN, agyLogin } from "../server/antigravity.ts"
import { localSources } from "../server/media.ts"
import { keepAlive } from "../server/alive.ts"
import { read as readJob } from "../bench/job.ts"
import { answerPermission, ask as askCritic, criticFor, register as registerCritic } from "../server/critic.ts"
import { socketDir } from "../server/agent-env.ts"

const L4 = `Devices:
========
GPU0:
	apiVersion         = 1.3.289
	driverVersion      = 580.95.5.0
	vendorID           = 0x10de
	deviceID           = 0x27b8
	deviceType         = PHYSICAL_DEVICE_TYPE_DISCRETE_GPU
	deviceName         = NVIDIA L4
	driverID           = DRIVER_ID_NVIDIA_PROPRIETARY
	driverName         = NVIDIA
	driverInfo         = 580.95.05
GPU1:
	apiVersion         = 1.4.305
	vendorID           = 0x10005
	deviceType         = PHYSICAL_DEVICE_TYPE_CPU
	deviceName         = llvmpipe (LLVM 19.1.7, 256 bits)
	driverName         = llvmpipe
	driverInfo         = Mesa 25.0.7-2 (LLVM 19.1.7)
`
const gpus = parseSummary(L4)
assert.equal(gpus.length, 2)
assert.deepEqual(gpus[0], { name: "NVIDIA L4", type: "discrete", driver: "NVIDIA 580.95.05", vendor: "0x10de" })
assert.equal(gpus[1].type, "cpu")
assert.deepEqual(pick(gpus), { renders: "gpu", name: "NVIDIA L4" })
assert.deepEqual(pick([gpus[1]]), { renders: "cpu", name: "llvmpipe (LLVM 19.1.7, 256 bits)" })
assert.deepEqual(pick([]), { renders: "cpu", name: "llvmpipe" })
// a Mac renders on its own GPU through Metal, with no Vulkan device listed
assert.deepEqual(pick([], "Apple M5 Pro"), { renders: "gpu", name: "Apple M5 Pro (Metal)" })
assert.deepEqual(pick(gpus, "Apple M5 Pro"), { renders: "gpu", name: "NVIDIA L4" })

const root = mkdtempSync(path.join(os.tmpdir(), "raea-units-"))
try {
  const proj = path.join(root, "work", "card")
  mkdirSync(path.join(proj, "scenes"), { recursive: true })
  writeFileSync(path.join(proj, "package.json"), "{}")
  writeFileSync(path.join(proj, "scenes", "edit.tsx"), "")
  writeFileSync(path.join(proj, "words.json"), "[]")
  writeFileSync(path.join(root, "work", "elsewhere.json"), "[]")
  const work = path.join(root, "work")

  // the composition's project is the nearest folder above it with a project's files
  assert.equal(projectRoot("card/scenes/edit.tsx", work, root), proj)
  // from the workspace root: paths made relative to the project, the flags' values left alone
  assert.deepEqual(plan(["render", "card/scenes/edit.tsx", "-o", "card/out/x.mp4", "--frames", "30"], work), {
    root: proj,
    args: ["render", "scenes/edit.tsx", "-o", "out/x.mp4", "--frames", "30"],
    moves: [],
  })
  // an output outside the project is written at its top as .raea-cloud-out-N-NAME (no folder to make) and moved after
  const p = plan(["render", "scenes/edit.tsx", "-o", "/tmp/x.mp4", "--words", "words.json"], proj)
  assert.ok(typeof p !== "string")
  assert.deepEqual(p.args, ["render", "scenes/edit.tsx", "-o", ".raea-cloud-out-0-x.mp4", "--words", "words.json"])
  assert.deepEqual(p.moves, [{ from: ".raea-cloud-out-0-x.mp4", to: "/tmp/x.mp4" }])
  // an input outside the project can't go
  assert.match(plan(["render", "scenes/edit.tsx", "-o", "x.mp4", "--words", "../elsewhere.json"], proj) as string, /outside the project/)
  // no composition: nothing to send
  assert.match(plan(["render", "--help"], proj) as string, /names no composition/)
  // RAEA_CLOUD_GPU_ROOT widens what's sent
  assert.equal((plan(["render", "card/scenes/edit.tsx", "-o", "x.mp4", "--words", "elsewhere.json"], work, ".") as { root: string }).root, work)
} finally {
  rmSync(root, { recursive: true, force: true })
}

// the box's shell on Windows: its own folder first on PATH, whatever case Windows gave the name; untouched elsewhere
assert.deepEqual(shellEnv({ Path: "C:\\w" }, true, "C:\\g\\usr\\bin\\sh.exe"), { Path: "C:\\g\\usr\\bin;C:\\w" })
assert.deepEqual(shellEnv({ PATH: "C:\\w" }, true, "bash"), { PATH: "C:\\w" })
assert.deepEqual(shellEnv({ PATH: "/usr/bin" }, false, "/bin/bash"), { PATH: "/usr/bin" })
console.log("units: ok")

// google-token.ts: Antigravity's Google sign-in link, what the person pastes back, the credential's files
{
  const out = `Open this link in a browser to log in with Google:\n  https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=x.apps.googleusercontent.com&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=abc123\nThen paste the authorization code, or the full URL of the page you land on, and press Enter:\n`
  const l = linkIn(out)!
  assert.equal(l.back, "https://antigravity.google/oauth-callback")
  assert.equal(l.state, "abc123")
  assert.equal(linkIn("https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=https%3A%2F%2Fevil.example%2F&state=x"), undefined, "a link back anywhere but Antigravity's page is refused")
  assert.equal(linkIn("https://accounts.google.com/o/oauth2/v2/auth?redirect_uri=http%3A%2F%2Fantigravity.google%2Fx&state=x"), undefined, "and one back over plain http")
  const landed = "https://antigravity.google/oauth-callback?state=abc123&code=4/0Ab&scope=email"
  assert.equal(landedAnswer(landed, l), landed)
  assert.equal(landedAnswer("  4/0Ab-just-a-code \n", l), "4/0Ab-just-a-code", "the code the page shows goes too")
  assert.throws(() => landedAnswer("https://antigravity.google/oauth-callback?state=other&code=4/0Ab", l), /another sign-in/)
  assert.throws(() => landedAnswer("https://evil.example/oauth-callback?state=abc123&code=4/0Ab", l), /isn't the page/)
  assert.throws(() => landedAnswer("https://antigravity.google/oauth-callback?state=abc123", l), /no code/)
  assert.throws(() => landedAnswer("https://antigravity.google/oauth-callback?error=access_denied&state=abc123", l), /access_denied/)
  assert.throws(() => landedAnswer("two words", l), /paste the code/)
  assert.throws(() => landedAnswer("", l), /paste the code/)
  // the login names its folder, absolute
  assert.deepEqual(agyLogin("rel/.gemini"), ["acp", "--login", `--gemini-dir=${path.resolve("rel/.gemini")}`])
  const home = mkdtempSync(path.join(os.tmpdir(), "units-gemini-"))
  mkdirSync(path.join(home, "antigravity-cli", "log"), { recursive: true })
  writeFileSync(path.join(home, AGY_TOKEN), '{"token":{"refresh_token":"1//x"},"auth_method":"consumer","id_token_email":"a@b.c"}')
  writeFileSync(path.join(home, "antigravity-cli", "settings.json"), '{"theme":"dark"}')
  writeFileSync(path.join(home, "antigravity-cli", "log", "acp.log"), 'refresh "refresh_token": nothing')
  const c = packCredential(home)!
  assert.ok(c.startsWith("agy1:"))
  assert.deepEqual(Object.keys(JSON.parse(Buffer.from(c.slice(5), "base64").toString())), [AGY_TOKEN], "only the token file goes")
  const other = mkdtempSync(path.join(os.tmpdir(), "units-gemini-"))
  unpackCredential(c, other)
  assert.equal(packCredential(other), c)
  assert.throws(() => unpackCredential(`agy1:${Buffer.from(JSON.stringify({ "../../etc/x": "y" })).toString("base64")}`, other), /outside its folder/)
  rmSync(home, { recursive: true, force: true })
  rmSync(other, { recursive: true, force: true })
  console.log("ok google-token")
}

{
  // a turn's end in Antigravity's transcript: a finished model step that called no tool (turn-end.ts)
  const done = { step_index: 1716, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-02T03:34:18Z", content: "All six cuts are delivered." }
  assert.deepEqual(turnEndOf(JSON.stringify(done)), { step: 1716, at: Date.parse("2026-12-02T03:34:18Z") })
  assert.equal(turnEndOf(JSON.stringify({ ...done, tool_calls: [{ name: "run_command" }] })), null)
  assert.equal(turnEndOf(JSON.stringify({ ...done, status: "RUNNING" })), null)
  assert.equal(turnEndOf(JSON.stringify({ ...done, type: "RUN_COMMAND" })), null)
  assert.equal(turnEndOf("not json"), null)
  const home = mkdtempSync(path.join(os.tmpdir(), "raea-turn-end-"))
  const logs = path.join(home, "antigravity-cli", "brain", "s1", ".system_generated", "logs")
  mkdirSync(logs, { recursive: true })
  const file = path.join(logs, "transcript.jsonl")
  const now = Date.now()
  const line = (o: object) => JSON.stringify(o) + "\n"
  writeFileSync(file, line({ ...done, step_index: 1, created_at: new Date(now - 60_000).toISOString() }))
  assert.equal(transcriptOf(home, "s1"), file)
  assert.equal(transcriptOf(home, "../s1"), null)
  // the session a socket is on, off its own messages: the agent's answer to session/new, a caller's prompt
  assert.equal(sessionIn(JSON.stringify({ jsonrpc: "2.0", id: 2, result: { sessionId: "s1" } })), "s1")
  assert.equal(sessionIn(JSON.stringify({ jsonrpc: "2.0", id: 3, method: "session/prompt", params: { sessionId: "s1", prompt: [] } })), "s1")
  assert.equal(sessionIn(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })), null)
  assert.equal(sessionIn("not json sessionId"), null)
  // another agent on the same sign-in ends its turn beside this one: its transcript is newer, and isn't this turn's
  const other = path.join(home, "antigravity-cli", "brain", "s2", ".system_generated", "logs")
  mkdirSync(other, { recursive: true })
  {
    const heard: string[] = []
    let on: string | null = null
    const stopOther = watchTurnEnd(home, () => on, () => now, (by) => heard.push(by), () => false, 10)
    writeFileSync(path.join(other, "transcript.jsonl"), line({ ...done, step_index: 9, created_at: new Date(now + 5000).toISOString() }))
    await new Promise((ok) => setTimeout(ok, 60))
    // no session known yet: nothing is said, whatever the home holds
    assert.deepEqual(heard, [])
    on = "s1"
    await new Promise((ok) => setTimeout(ok, 60))
    assert.deepEqual(heard, [])
    stopOther()
  }
  assert.equal(JSON.parse(lastLine(file)).step_index, 1)
  // an end from before the agent was last told anything isn't this turn's; one after it is said once
  const said: string[] = []
  let busy = true
  const stop = watchTurnEnd(home, () => "s1", () => now, (by) => said.push(by), () => busy, 10)
  await new Promise((ok) => setTimeout(ok, 60))
  assert.deepEqual(said, [])
  writeFileSync(file, line({ ...done, step_index: 2, tool_calls: [{ name: "x" }], created_at: new Date(now + 1000).toISOString() }) + line({ ...done, step_index: 3, created_at: new Date(now + 2000).toISOString() }))
  // the step ended, but a job the agent started still runs: it's waiting, not done
  await new Promise((ok) => setTimeout(ok, 80))
  assert.deepEqual(said, [])
  busy = false
  await new Promise((ok) => setTimeout(ok, 80))
  stop()
  assert.deepEqual(said, ["its transcript, and nothing of its own running"])
  // an agent's own jobs, from a made-up /proc: its session's and its children's, not its own programs or raea cloud's
  const proc = path.join(home, "proc")
  const put = (pid: number, ppid: number, sid: number, exe: string, cmd: string, cwd = "/") => {
    mkdirSync(path.join(proc, String(pid)), { recursive: true })
    writeFileSync(path.join(proc, String(pid), "stat"), `${pid} (a (odd) name) S ${ppid} ${sid} ${sid} 0 -1`)
    writeFileSync(path.join(proc, String(pid), "cmdline"), cmd.replace(/ /g, "\0"))
    symlinkSync(exe, path.join(proc, String(pid), "exe"))
    symlinkSync(cwd, path.join(proc, String(pid), "cwd"))
  }
  put(100, 1, 100, "/opt/raea-cloud/agents/antigravity-acp/agy", "agy")
  put(101, 100, 100, "/opt/raea-cloud/agents/antigravity-acp/localharness_external", "localharness_external")
  put(50, 1, 50, "/usr/bin/node", "node /opt/raea-cloud/server/main.ts")
  put(60, 50, 50, "/usr/bin/node", "node .raea-cloud/live/live.cjs", "/srv/work/threads/r1")
  assert.deepEqual(jobsOf(100, "/opt/raea-cloud/agents/antigravity-acp", "/srv/work", proc), [])
  put(200, 101, 100, "/opt/raea/bin/raea", "raea render edit.tsx")
  put(300, 1, 300, "/usr/bin/ffmpeg", "ffmpeg -i a.mp4", "/srv/work/threads/r1/out")
  assert.deepEqual(jobsOf(100, "/opt/raea-cloud/agents/antigravity-acp", "/srv/work", proc).sort(), [200, 300])
  // Claude's Stop hook: added to the settings there once, what was there kept; its file's touch is the turn's end
  const cfg = path.join(home, "claude")
  mkdirSync(cfg, { recursive: true })
  writeFileSync(path.join(cfg, "settings.json"), JSON.stringify({ model: "opus", hooks: { Stop: [{ hooks: [{ type: "command", command: "true" }] }] } }))
  const mark = claudeStopHook(cfg)
  claudeStopHook(cfg)
  const set = JSON.parse(readFileSync(path.join(cfg, "settings.json"), "utf8"))
  assert.equal(set.model, "opus")
  assert.deepEqual(set.hooks.Stop.map((g: any) => g.hooks[0].command), ["true", `touch '${mark}'`])
  assert.equal(markedEnd(mark), null)
  const heard: string[] = []
  const stop2 = watchEnd(() => markedEnd(mark), "its Stop hook", () => Date.now() - 500, (by) => heard.push(by), () => false, 10)
  await new Promise((ok) => setTimeout(ok, 40))
  assert.deepEqual(heard, [])
  execSync(set.hooks.Stop[1].hooks[0].command)
  await new Promise((ok) => setTimeout(ok, 80))
  stop2()
  assert.deepEqual(heard, ["its Stop hook, and nothing of its own running"])
  rmSync(home, { recursive: true, force: true })
  console.log("ok turn-end")
}

{
  // a farm render's manifest names its takes by the farm's cache: they're named as the project has them, so the sound
  // check finds each one and checks its edit points (12-03: none of a farm render's were checked)
  const oid = "4defd638ad139af6bbbf5d33345677855654b568447a5c98b06dc5b876482035"
  const m = { sounds: { clips: [{ src: `/__modal/volumes/vo-F8fh/blobs/${oid}` }, { src: "/work/abc/media/music.mp3" }, { src: "f".repeat(64) }] } }
  assert.equal(localSources(m, [{ path: "media/raw/a1_hl1.mov", oid }], "/work/project"), 1)
  assert.deepEqual(m.sounds.clips.map((c) => c.src), ["/work/project/media/raw/a1_hl1.mov", "/work/abc/media/music.mp3", "f".repeat(64)])
  assert.equal(localSources({}, [], "/x"), 0)
  // the farm's blob under the take's own name (blobs/named/OID/NAME) maps back the same
  const named = { sounds: { clips: [{ src: `/__modal/volumes/vo-F8fh/blobs/named/${oid}/a1_hl1.mov` }] } }
  assert.equal(localSources(named, [{ path: "media/raw/a1_hl1.mov", oid }], "/work/project"), 1)
  assert.equal(named.sounds.clips[0].src, "/work/project/media/raw/a1_hl1.mov")
  console.log("ok localSources")
}

{
  // the critic (critic.ts): a session's token names its agent; a fresh session of it answers; reads only
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "critic-")))
  mkdirSync(path.join(root, "proj"))
  const agent = { command: process.execPath, args: [path.join(import.meta.dirname, "echo-agent.mjs")], env: { ...process.env }, root }
  const r = registerCritic(agent, 8080)
  assert.equal(r.env.RAEA_JUDGE_URL, "http://127.0.0.1:8080/host/judge")
  assert.equal(criticFor(r.env.RAEA_JUDGE_TOKEN), agent)
  assert.equal(criticFor("nope"), null)
  const said = await askCritic(agent, "proj", "is the plan complete?")
  assert.match(said, /echo: is the plan complete\?/)
  assert.match(said, new RegExp(`cwd: ${path.join(root, "proj").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`))
  // the echo agent's permission names no kind of tool: refused, as anything but a read is
  assert.match(said, /permission: no/)
  await assert.rejects(askCritic(agent, "../elsewhere", "x"), /isn't in the workspace/)
  assert.equal(answerPermission({ toolCall: { kind: "read" }, options: [{ optionId: "a", kind: "allow_once" }, { optionId: "r", kind: "reject_once" }] }), "a")
  assert.equal(answerPermission({ toolCall: { kind: "edit" }, options: [{ optionId: "a", kind: "allow_once" }, { optionId: "r", kind: "reject_once" }] }), "r")
  r.forget()
  assert.equal(criticFor(r.env.RAEA_JUDGE_TOKEN), null)
  rmSync(root, { recursive: true, force: true })
  console.log("ok critic")
}

{
  // a caller that answers pings keeps its socket; one that answers none is ended, which stops its agent (alive.ts)
  const { WebSocketServer, WebSocket } = await import("ws")
  const wss = new WebSocketServer({ port: 0 })
  const port = (wss.address() as { port: number }).port
  const ended: boolean[] = []
  wss.on("connection", (ws) => {
    const beat = keepAlive(ws, "test", 120, 20)
    ws.on("close", () => (clearInterval(beat), ended.push(true)))
  })
  const live = new WebSocket(`ws://127.0.0.1:${port}`)
  await new Promise((ok) => live.on("open", ok))
  await new Promise((ok) => setTimeout(ok, 400))
  assert.equal(live.readyState, WebSocket.OPEN, "a caller that answers pings was ended")
  live.close()
  await new Promise((ok) => setTimeout(ok, 50))
  // autoPong off: this caller answers nothing, as one whose half stayed open after it went away
  const gone = new WebSocket(`ws://127.0.0.1:${port}`, { autoPong: false } as never)
  await new Promise((ok) => gone.on("open", ok))
  const closed = await new Promise<boolean>((ok) => (gone.on("close", () => ok(true)), setTimeout(() => ok(false), 1000)))
  assert.ok(closed, "a caller that answered no ping wasn't ended")
  wss.close()
  console.log("ok an agent socket's caller gone is ended")
}

{
  // a cloud render's check (offload.ts): an ERROR in the cut fails the render, and a check that can't run fails it too.
  // The stand-in raea answers as the CLI does: `check FILE --at render` exits 1 on a cut with an error, and any
  // other verb (`make check`, the old call) is refused with exit 2, which once let every cloud render pass unchecked
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea-check-"))
  const raea = path.join(dir, "raea")
  writeFileSync(raea, `#!/bin/sh
[ "$1 $3 $4" = "check --at render" ] || { echo "raea: raea $1 is refused" >&2; exit 2; }
grep -q ERROR "$2" && { echo "ERROR floor: clipped text"; exit 1; }
exit 0
`)
  chmodSync(raea, 0o755)
  const [bad, good] = [path.join(dir, "bad.mp4"), path.join(dir, "good.mp4")]
  writeFileSync(bad, "ERROR")
  writeFileSync(good, "fine")
  assert.deepEqual(CHECK_ARGS(bad), ["check", bad, "--at", "render"])
  assert.equal(checkRender(raea, bad, "pipe"), 1)
  assert.equal(checkRender(raea, good, "pipe"), 0)
  // a raea that refuses the call (as `make check` was refused) fails the render, never passes it
  const old = path.join(dir, "old-raea")
  writeFileSync(old, "#!/bin/sh\necho refused >&2\nexit 2\n")
  chmodSync(old, 0o755)
  assert.equal(checkRender(old, good, "pipe"), 2)
  rmSync(dir, { recursive: true, force: true })
  console.log("ok a cloud render's check")
}

{
  // a job's files (jobs.ts): read as often as asked, the same each time, and gone only once dropped. GET out removed
  // the job before its answer was sent, so an answer lost on the way lost the render. Needs GNU tar (the server's)
  if (!execSync("tar --version", { encoding: "utf8" }).includes("GNU")) console.log("skipped a job's files: needs GNU tar")
  else {
    const home = mkdtempSync(path.join(os.tmpdir(), "raea-jobs-"))
    const was = process.env.HOME
    process.env.HOME = home
    const jobs = await import("../server/jobs.ts")
    process.env.HOME = was
    const src = path.join(home, "src")
    mkdirSync(src)
    writeFileSync(path.join(src, "kept.txt"), "in")
    const job = jobs.start(["-c", "echo made > made.txt"], execSync(`tar -cf - -C ${src} .`), "/bin/sh", process.env)
    let f = await jobs.follow(job.id, 0)
    while (f && f.exit === undefined) f = await jobs.follow(job.id, f.next)
    assert.equal(f?.exit, 0)
    const [a, b] = [jobs.out(job.id, "tar"), jobs.out(job.id, "tar")]
    assert.ok(a && b && a.equals(b), "a second read of a job's files differs from the first")
    assert.match(a.toString("latin1"), /made\.txt/)
    assert.doesNotMatch(a.toString("latin1"), /kept\.txt/, "a file the run didn't touch came back")
    assert.equal(jobs.drop(job.id), true)
    assert.equal(jobs.out(job.id, "tar"), undefined, "a dropped job's files are still read")
    assert.equal(jobs.drop(job.id), false)
    rmSync(home, { recursive: true, force: true })
    console.log("ok a job's files")
  }
}

{
  // the client's jobFiles against a farm that cuts its first answer off: asked again, and the job dropped (DELETE) only
  // after the files arrived whole; a 404 is not asked again. Its media list and send, on a farm whose volume is busy,
  // are asked again too
  const http = await import("node:http")
  const { RaeaCloud } = await import("../src/index.ts")
  const seen: string[] = []
  let outs = 0
  const busy = new Set<string>()
  const srv = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`)
    if (req.url?.startsWith("/v1/jobs/gone/")) return void res.writeHead(404).end("no such finished job")
    if (req.url === "/v1/jobs/j1/media") {
      // the farm's volume busy at the first of each: a 503 the client asks again on (farm.py's reloaded())
      if (!busy.has(req.method!)) return void (busy.add(req.method!), res.writeHead(503).end("the farm's volume is busy: try again"))
      return void res.writeHead(200).end(req.method === "GET" ? '{"objects":[{"path":"a.mp4"}]}' : '{"uploaded":1,"bytes":3}')
    }
    if (req.method === "DELETE") return void res.writeHead(405).end()
    if (outs++ === 0) {
      res.writeHead(200, { "content-length": "100" }).write("cut")
      return void res.destroy()
    }
    res.writeHead(200).end("files")
  })
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok))
  const cloud = new RaeaCloud({ url: `http://127.0.0.1:${(srv.address() as { port: number }).port}`, token: "t" })
  assert.equal(Buffer.from(await cloud.jobFiles("j1", "tar")).toString(), "files")
  assert.deepEqual(seen, ["GET /v1/jobs/j1/out?as=tar", "GET /v1/jobs/j1/out?as=tar", "DELETE /v1/jobs/j1"])
  seen.length = 0
  await assert.rejects(cloud.jobFiles("gone", "tar"), /404/)
  assert.deepEqual(seen, ["GET /v1/jobs/gone/out?as=tar"])
  seen.length = 0
  assert.deepEqual(await cloud.jobMedia("j1"), [{ path: "a.mp4" }])
  assert.deepEqual(await cloud.sendMedia("j1", []), { uploaded: 1, bytes: 3 })
  assert.deepEqual(seen, ["GET /v1/jobs/j1/media", "GET /v1/jobs/j1/media", "POST /v1/jobs/j1/media", "POST /v1/jobs/j1/media"])
  srv.close()
  console.log("ok the client reads a job's files and media again on a busy farm, and drops the job after")
}

{
  // a box hands its renders only to a worker on its own raea (offload.ts): an rc box against a full-release farm stops,
  // naming both, unless RAEA_CLOUD_GPU_ANY_VERSION=1; a worker still reading its version goes
  const why = otherRaea("0.1.17-rc4", "0.1.16", false)
  assert.ok(why && why.includes("0.1.17-rc4") && why.includes("0.1.16"), `not both named: ${why}`)
  assert.equal(otherRaea("0.1.16", "0.1.16", false), undefined)
  assert.equal(otherRaea("0.1.17-rc4", "0.1.16", true), undefined)
  assert.equal(otherRaea("0.1.16", "reading", false), undefined)
  console.log("ok a box refuses a worker on another raea")
}

// the box image and the farm install one commit's main build whole (deploy/fly/Dockerfile, deploy/modal/farm.py): nothing
// lays files over a release any more (12-10), so a box and the farm can't run different SDKs
{
  for (const f of ["../deploy/fly/Dockerfile", "../deploy/modal/farm.py"]) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8")
    assert.doesNotMatch(text, /sdk-overlay|engine-overlay|overlay:/, `${f} lays files over raea again`)
  }
  assert.ok(!existsSync(new URL("../image/sdk-overlay", import.meta.url)), "image/sdk-overlay is back")
  console.log("ok the box image and the farm run one build, with nothing laid over it")
}

// a run on a box is not root: its user is no sudoer (B068), and its agent starts in the folder its session names
{
  assert.doesNotMatch(readFileSync(new URL("../deploy/fly/Dockerfile", import.meta.url), "utf8"), /NOPASSWD|sudoers/, "the box's user is a sudoer again")
  const work = realpathSync(mkdtempSync(path.join(os.tmpdir(), "raea-dir-")))
  assert.equal(socketDir({}, work), work)
  assert.equal(socketDir({ "x-raea-agent-cwd": "threads/resp_1" }, work), path.join(work, "threads", "resp_1"))
  assert.ok(existsSync(path.join(work, "threads", "resp_1")))
  assert.equal(socketDir({ "x-raea-agent-cwd": path.join(work, "threads", "resp_1") }, work), path.join(work, "threads", "resp_1"))
  for (const out of ["../x", "/etc", "threads/../../x"]) assert.throws(() => socketDir({ "x-raea-agent-cwd": out }, work), /outside the workspace/)
  rmSync(work, { recursive: true, force: true })
  console.log("ok a box's user is no sudoer, and an agent starts in its session's own folder, never out of the workspace")
}

// the farm's renders fetch every font family a cut names from Google Fonts, so a brand kit's family is drawn, not DejaVu
// Sans (12-06)
{
  const farm = readFileSync(new URL("../deploy/modal/farm.py", import.meta.url), "utf8")
  assert.match(farm, /"RAEA_PAGE_GOOGLE_FONTS": "1"/)
  console.log("ok the farm's renders fetch the fonts a cut names")
}

// a failed farm job's reading says why: the farm's last line (farm_plan.last_word), the step that failed and raea's words
{
  const why = "the first run (frames 0-7 on a T4, timed before the rest go out) failed (exit 1): REFUSED  frame 0: no two readbacks with its tag agreed in 240 updates; no frame was written"
  const o = readJob([
    [40.1, "raea farm: 12 frames at 1280x720, 30.0 fps; frame 0 on a T4 in 12.9 s"],
    [47.0, "raea farm: billed about $0.005: 1 GPU containers up 27 s in all; at most 1.5 of 2 cores busy and 1.9 of 8 GB in one process"],
    [47.0, `raea farm: the job failed, exit 1: ${why}`],
  ])
  assert.equal(o.why, why)
  assert.equal(o.billed_usd, 0.005)
  assert.equal(readJob([[1, "raea farm: joined out/a.mp4 in 0.2 s"]]).why, undefined)
  console.log("ok a failed farm job's reading says the step that failed and why")
}
