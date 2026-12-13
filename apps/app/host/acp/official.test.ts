import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { installOfficial, OFFICIAL } from "./official.ts"

// The makers' script stood in by a local one (curl reads file:// as it reads https://): what installOfficial does
// around it, not the makers' download.
function maker(body: string) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "official-"))
  const script = path.join(dir, "install.sh")
  writeFileSync(script, `#!/bin/bash\nset -e\n${body}\n`)
  chmodSync(script, 0o755)
  return `file://${script}`
}

describe("an agent installed by its makers' script", () => {
  it("runs it headless with the person's home, says how far its download has got, and gives the command it put there", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "official-home-"))
    // a download of 300 kB that grows in the TMPDIR raea gives it, then a command under the home
    OFFICIAL["test-agent"] = {
      script: maker(`for i in 1 2 3; do head -c 100000 /dev/zero >> "$TMPDIR/agent.part"; sleep 0.5; done\nmkdir -p "$HOME/.test-agent/bin"\nprintf '#!/bin/sh\\n' > "$HOME/.test-agent/bin/agent"\nchmod +x "$HOME/.test-agent/bin/agent"\necho "Installed"`),
      bin: (h) => path.join(h, ".test-agent/bin/agent"),
      size: async () => 300_000,
    }
    const seen: [number, number | undefined][] = []
    const bin = await installOfficial("test-agent", { home, progress: (got, total) => seen.push([got, total]) })
    expect(bin).toBe(path.join(home, ".test-agent/bin/agent"))
    expect(existsSync(bin)).toBe(true)
    expect(seen.every(([, t]) => t === 300_000)).toBe(true)
    expect(seen.some(([g]) => g > 0 && g < 300_000)).toBe(true)
    expect(seen.at(-1)).toEqual([300_000, 300_000])
    delete OFFICIAL["test-agent"]
  })

  it("asks nothing when the command is there already", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "official-home-"))
    mkdirSync(path.join(home, ".test-here/bin"), { recursive: true })
    writeFileSync(path.join(home, ".test-here/bin/agent"), "")
    OFFICIAL["test-here"] = { script: "file:///nonexistent/install.sh", bin: (h) => path.join(h, ".test-here/bin/agent") }
    expect(await installOfficial("test-here", { home })).toBe(path.join(home, ".test-here/bin/agent"))
    delete OFFICIAL["test-here"]
  })

  it("says the script's last words when it fails, and that it put nothing there when it didn't", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "official-home-"))
    OFFICIAL["test-fails"] = { script: maker(`echo "Downloading"\necho "Platform plan9-mips not found in manifest" >&2\nexit 1`), bin: (h) => path.join(h, "bin/agent") }
    await expect(installOfficial("test-fails", { home })).rejects.toThrow(/stopped \(1\): Platform plan9-mips not found in manifest/)
    OFFICIAL["test-nothing"] = { script: maker(`echo "done"`), bin: (h) => path.join(h, "bin/agent") }
    await expect(installOfficial("test-nothing", { home })).rejects.toThrow(/put nothing at/)
    delete OFFICIAL["test-fails"]
    delete OFFICIAL["test-nothing"]
  })

  it("keeps a slow install going while its download grows, and stops one where nothing more comes (no fixed limit: 380 MB of Claude Code took 5 min on a PC)", async () => {
    const home = mkdtempSync(path.join(os.tmpdir(), "official-home-"))
    // slow but coming: 3.5 s of download, longer than the stall, a piece every half second
    OFFICIAL["test-slow"] = {
      script: maker(`for i in 1 2 3 4 5 6 7; do head -c 10000 /dev/zero >> "$TMPDIR/agent.part"; sleep 0.5; done\nmkdir -p "$HOME/bin"\ntouch "$HOME/bin/agent"`),
      bin: (h) => path.join(h, "bin/agent"),
    }
    expect(await installOfficial("test-slow", { home, stall: 2000 })).toBe(path.join(home, "bin/agent"))
    // stuck: one piece, then nothing and not a word
    OFFICIAL["test-stuck"] = { script: maker(`head -c 10000 /dev/zero > "$TMPDIR/agent.part"\nsleep 30`), bin: (h) => path.join(h, "bin/stuck") }
    const t0 = Date.now()
    await expect(installOfficial("test-stuck", { home, stall: 2000 })).rejects.toThrow(/nothing more came/)
    expect(Date.now() - t0).toBeLessThan(10_000)
    delete OFFICIAL["test-slow"]
    delete OFFICIAL["test-stuck"]
  }, 30_000)
})

it("Kimi's download is sized as its script sizes it: the latest version's tarball for this Mac, by its HEAD", async () => {
  const asked: { url: string; method?: string }[] = []
  const go = (async (url: string, init?: RequestInit) => {
    asked.push({ url, method: init?.method })
    if (url.endsWith("/latest")) return new Response("2.5.3\n")
    return new Response(null, { headers: { "content-length": "54809155" } })
  }) as typeof fetch
  expect(await OFFICIAL.kimi.size!(go)).toBe(54809155)
  expect(asked[1].method).toBe("HEAD")
  expect(asked[1].url).toMatch(/^https:\/\/code\.kimi\.com\/kimi-code\/binaries\/2\.5\.3\/kimi-code-(darwin|linux)-(arm64|x64)\.tar\.gz$/)
  expect(OFFICIAL.kimi.bareMktemp).toBe(true)
})
