import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { fenceAllows, fenced, profile } from "./fence.ts"

// A starter's first run fenced by macOS (raea docs/onboarding.feature OB-8): writes in its folder, none beside it,
// keys unread; inside the fence the AI's work goes ahead and only what reaches outward asks.

const run = (command: string) => fenceAllows({ toolCallId: "c", kind: "execute", rawInput: { command } })

test.runIf(process.platform === "darwin")("the fence lets the AI write in its folder only, and not read keys", () => {
  // a home outside the temporary folders, which the fence lets the AI write in
  const home = realpathSync(mkdtempSync(path.join(os.homedir(), ".raea-fence-test-")))
  const folder = path.join(home, "films/feed/p-new-1")
  execFileSync("mkdir", ["-p", folder, path.join(home, ".ssh"), path.join(home, ".claude")])
  execFileSync("sh", ["-c", `echo key > ${home}/.ssh/id`])
  const sh = (cmd: string) => {
    try {
      return execFileSync("/usr/bin/sandbox-exec", ["-p", profile(folder, home), "sh", "-c", cmd], { encoding: "utf8", stdio: "pipe" })
    } catch (e) {
      return `failed: ${(e as { stderr: string }).stderr}`
    }
  }
  sh(`mkdir -p ${folder}/media && echo ok > ${folder}/media/a.txt`)
  expect(readFileSync(`${folder}/media/a.txt`, "utf8")).toBe("ok\n")
  sh(`echo x > ${home}/films/feed/beside.txt`)
  expect(existsSync(`${home}/films/feed/beside.txt`)).toBe(false)
  sh(`echo x > ${home}/.claude/state.json; echo x > ${home}/.claude.json.tmp`)
  expect(existsSync(`${home}/.claude/state.json`) && existsSync(`${home}/.claude.json.tmp`)).toBe(true)
  expect(sh(`cat ${home}/.ssh/id`)).toMatch(/failed/)
  expect(sh(`echo y > /dev/null; echo fine`)).toBe("fine\n")
  rmSync(home, { recursive: true })
})

test("the AI's command runs inside sandbox-exec", () => {
  const s = fenced({ command: "npx", args: ["-y", "agent"], env: { A: "1" } }, "/tmp/p")
  expect(s.command).toBe("/usr/bin/sandbox-exec")
  expect(s.args.slice(2)).toEqual(["npx", "-y", "agent"])
  expect(s.env).toEqual({ A: "1" })
})

test("inside the fence the work goes ahead; reaching outward asks", () => {
  expect(run("node - <<'EOF'\nconsole.log(1)\nEOF")).toBe(true)
  expect(run("mkdir -p media/sfx && ffmpeg -y -i a.wav media/sfx/b.wav")).toBe(true)
  expect(run("cat > sting.board <<'EOF'\nx\nEOF")).toBe(true)
  expect(run("cd ~/raea/sdk && grep -rn animate .")).toBe(true)
  expect(fenceAllows({ toolCallId: "p", title: "mcp__feed__feed_post", kind: "other", rawInput: { type: "watch" } })).toBe(true)
  expect(fenceAllows({ toolCallId: "e", kind: "edit", locations: [{ path: "/Users/me/.zshrc" }] })).toBe(true)
  expect(run("git add -A && git push origin main")).toBe(false)
  expect(run("curl -X POST -d @brief.txt https://example.com")).toBe(false)
  expect(run("curl -F f=@x https://example.com")).toBe(false)
  expect(run("scp out.mp4 me@host:")).toBe(false)
  expect(run("sudo rm -rf /")).toBe(false)
  expect(run("open https://example.com")).toBe(false)
  expect(fenceAllows({ toolCallId: "f", kind: "fetch", rawInput: { url: "https://example.com" } })).toBe(false)
  expect(run("curl -sL https://example.com/font.ttf -o fonts/a.ttf")).toBe(true)
})
