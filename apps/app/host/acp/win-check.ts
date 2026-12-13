// The agents on a real Windows PC (raea 0.1.7: on a Windows 10 PC no agent connected, "open code, chat gpt or any
// other"). Each one named is found and started as the app starts it (registry.ts spawnFor, from the ACP registry as it
// is today) and opened over ACP as Your AI opens it (probe.ts: initialize, then a session or the login it asks for);
// OpenCode's chat is opened too, as a project's chat opens it (bridge.ts, with the feed's MCP server). An agent passes
// when it answers: ready, or asking for its login. Run it on Windows with the app's Node and no other Node on PATH,
// as the app runs (launch.ps1 puts its node\ first), so npx can only be the app's:
//   npx esbuild host/acp/win-check.ts --bundle --platform=node --format=esm --outfile=win-check.mjs (and feed-mcp.ts
//   as feed-mcp.mjs, beside it), then on the PC: node win-check.mjs [opencode codex-acp claude-acp]
// RAEA_CHECK_HOME: the home an agent's makers' installer installs into (Claude Code's, Kimi Code's), else a new one.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Bridge } from "./bridge.ts"
import { start } from "./command.ts"
import { probe } from "./probe.ts"
import { registry, spawnFor } from "./registry.ts"

// "cmd": an agent that's a .cmd (an npm global install's opencode.cmd, in a home with a space in it) gets its arguments
// as they were given, through cmd.exe as command.ts quotes them: a plain .cmd and an npm shim (node_modules\.bin, whose
// %* cmd reads twice), each in a folder with spaces
async function cmdCheck(): Promise<number> {
  const dir = mkdtempSync(path.join(os.tmpdir(), "raea cmd check "))
  writeFileSync(path.join(dir, "echo.js"), "console.log(JSON.stringify(process.argv.slice(2)))\n")
  const node = process.execPath
  const plain = path.join(dir, "echo args.cmd")
  writeFileSync(plain, `@echo off\r\n"${node}" "%~dp0echo.js" %*\r\n`)
  mkdirSync(path.join(dir, "node_modules", ".bin"), { recursive: true })
  const shim = path.join(dir, "node_modules", ".bin", "echo-shim.cmd")
  // as npm's cmd-shim writes one
  writeFileSync(shim, `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"${node}" "%dp0%\\..\\..\\echo.js" %*\r\n`)
  const args = ["plain", "two words", 'a "quote"', "amp & pipe | lt < gt >", "100%", "caret^", "bang!", "paren (x)", "trailing\\", "C:\\Users\\NAME NAME\\x"]
  let bad = 0
  for (const file of [plain, shim]) {
    const child = start(file, args, { stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    let err = ""
    child.stdout!.on("data", (d) => (out += d))
    child.stderr!.on("data", (d) => (err += d))
    const code = await new Promise<number | null>((ok) => child.on("close", ok).on("error", () => ok(null)))
    let got: unknown
    try {
      got = JSON.parse(out)
    } catch {
      got = out.trim() || err.trim()
    }
    const ok = code === 0 && JSON.stringify(got) === JSON.stringify(args)
    if (!ok) bad++
    console.log(`${ok ? "ok" : "FAIL"} ${path.basename(file)} got its arguments${ok ? "" : `: ${JSON.stringify(got)} (exit ${code})`}`)
  }
  return bad
}

const asked = process.argv.slice(2)
const ids = (asked.length ? asked : ["opencode", "codex-acp", "claude-acp"]).filter((id) => id !== "cmd")
const home = process.env.RAEA_CHECK_HOME ?? mkdtempSync(path.join(os.tmpdir(), "raea-check-home-"))
const agents = await registry()
let failed = asked.includes("cmd") ? await cmdCheck() : 0
console.log(`node ${process.version} on ${process.platform} ${os.release()}; npx from ${process.execPath}`)
for (const id of ids) {
  const a = agents.find((x) => x.id === id)
  if (!a) {
    console.log(`FAIL ${id}: not in the ACP registry`)
    failed++
    continue
  }
  const t0 = Date.now()
  try {
    // how far an install has got, every 15 s at most: a 200 MB download on a slow line is minutes with nothing else said
    let said = 0
    const progress = (got: number, total?: number) => {
      if (Date.now() - said < 15_000) return
      said = Date.now()
      console.log(`… ${id}: ${Math.round(got / 1e6)}${total ? ` of ${Math.round(total / 1e6)}` : ""} MB`)
    }
    const s = await spawnFor(a, { home, progress })
    const p = await probe(s, { timeout: 300_000 })
    const ok = p.state === "ready" || p.state === "login"
    if (!ok) failed++
    console.log(`${ok ? "ok" : "FAIL"} ${id} ${a.version}: ${p.state}${p.state === "failed" ? ` (${p.part}: ${p.error})` : ""} in ${Math.round((Date.now() - t0) / 1000)} s · ${path.basename(s.command)} ${s.args.slice(0, 3).join(" ")}`)
    if (id === "opencode" && p.state === "ready") {
      const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-check-chat-"))
      const b = await Bridge.open({ spawn: s, cwd, tools: async () => "", mcp: process.env.RAEA_FEED_MCP ?? path.join(path.dirname(process.argv[1]), "feed-mcp.mjs") })
      console.log(`ok ${id}: a chat opened, session ${b.session.slice(0, 12)}…`)
      await b.close()
    }
    // RAEA_CHECK_ASK=1: an agent that says it's ready is asked Your AI's question (onboard-ai.ts handshake), and what
    // it answers, or the whole error it gives, is printed: a ready that fails its first prompt shows here
    if (process.env.RAEA_CHECK_ASK === "1" && p.state === "ready") {
      const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-check-ask-"))
      let b: Bridge | undefined
      let text = ""
      try {
        b = await Bridge.open({ spawn: s, cwd, tools: async () => "" })
        b.subscribe((e) => {
          const u = e.kind === "update" ? (e.update as { sessionUpdate: string; content?: { text?: string } }) : undefined
          if (u?.sessionUpdate === "agent_message_chunk") text += u.content?.text ?? ""
          if (e.kind === "exit") console.log(`  ${id} exited (${e.code}): ${e.stderr.trim().slice(-1500)}`)
        })
        const stop = await Promise.race([b.prompt([{ type: "text", text: "raea is checking that it can reach you. Reply with only the word: ready" }]), new Promise<string>((ok) => setTimeout(() => ok("timeout"), 120_000).unref())])
        console.log(`${/\bready\b/i.test(text) ? "ok" : "FAIL"} ${id} asked: ${stop} "${text.trim().slice(0, 80)}"`)
        if (!/\bready\b/i.test(text)) failed++
      } catch (e) {
        failed++
        const err = e as Error & { code?: number; data?: unknown }
        console.log(`FAIL ${id} asked: ${err.message} (code ${err.code}) data ${JSON.stringify(err.data ?? null).slice(0, 1500)}`)
        console.log(`  ${id}'s stderr: ${((b as unknown as { stderr?: string })?.stderr ?? "").trim().slice(-2500)}`)
      } finally {
        await b?.close()
      }
    }
  } catch (e) {
    failed++
    console.log(`FAIL ${id}: ${(e as Error).message.split("\n")[0]} after ${Math.round((Date.now() - t0) / 1000)} s`)
  }
}
console.log(failed ? `${failed} of ${ids.length} failed` : `all ${ids.length} answered`)
process.exit(failed ? 1 : 0)
