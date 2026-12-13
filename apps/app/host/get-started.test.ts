import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

// Get Started (get-started.ts, Shane 11-14): a new studio's first project, its feed a lesson in order. The real raea
// makes the studio and the project in a throwaway raea.root; nothing is rendered here (the video's render is
// renderVideo's, after the studio is made). Skipped where this machine has no raea.

const raea = process.env.RAEA_TEST_BIN ?? "raea"
const has = spawnSync(raea, ["--version"], { encoding: "utf8" }).status === 0

describe.skipIf(!has)("Get Started", () => {
  it("is made in a new studio: its files, and its steps as items that read top down, each editable", async () => {
    const home = mkdtempSync(path.join(tmpdir(), "get-started-"))
    const root = path.join(home, "root")
    mkdirSync(root)
    const gitconfig = path.join(home, ".gitconfig")
    writeFileSync(gitconfig, `[user]\n\tname = t\n\temail = t@t\n[raea]\n\troot = ${root}\n`)
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: gitconfig, RAEA_BIN: raea })
    execFileSync(raea, ["workspace", "init", "Acme Films"], { cwd: root, env: process.env })
    const ws = path.join(root, "acme-films")
    const { makeGetStarted, GET_STARTED, STEPS } = await import("./get-started.ts")
    const { listItems } = await import("./feed-items.ts")

    const video = await makeGetStarted(ws, "Acme Films", Date.parse("2026-11-14T12:00:00Z"))
    const dir = path.join(ws, "projects", GET_STARTED)
    // its files, as the starter has them, and its title
    for (const s of STEPS) expect(existsSync(path.join(dir, s.file)), s.file).toBe(true)
    expect(readFileSync(path.join(dir, "brief.ts"), "utf8")).toContain('title: "Get Started"')

    // the steps as items, step 1 newest so a feed (newest first) reads them in order
    const items = (listItems(dir) as { id: string; title: string; type: string; when: string; status: string; source?: string; by?: { inbox?: string } }[]).sort((a, b) => b.when.localeCompare(a.when))
    expect(items.map((i) => i.title)).toEqual(STEPS.map((s) => `${s.n} · ${s.title}`))
    expect(items.map((i) => i.type)).toEqual(["read", "watch", "play", "scene", "artifact", "read"])
    // each points at its own file in the project, so a hand edit or a sent note changes that file
    expect(items.find((i) => i.type === "play")?.source).toBe(path.join(dir, "compositions/catch.tsx"))
    // a note sent on one goes to the person's own AI: the poster's inbox is one nobody reads
    expect(items.every((i) => i.by?.inbox === "get-started")).toBe(true)
    // the video is made after: said as being made, and handed back to render
    expect(items.find((i) => i.type === "watch")?.status).toBe("making")
    expect(video?.tsx).toBe(path.join(dir, "compositions/hello.tsx"))

    // made once: a studio that has it (or had it, and the person deleted it on purpose) isn't given another
    expect(await makeGetStarted(ws, "Acme Films")).toBeNull()
  })
})
