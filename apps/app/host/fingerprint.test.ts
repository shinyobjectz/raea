import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { beforeAll, describe, expect, it } from "vitest"

// Many fingerprints on the host (raea docs/fingerprint.feature FP14a, FP14e): the page lists them, shows the one asked
// for, makes one the default and makes a new one through `raea fingerprint new` with what it's for and builds on.

const home = mkdtempSync(path.join(tmpdir(), "fp-host-"))
const calls = path.join(home, "calls.txt")
const fake = path.join(home, "raea")

const write = (name: string, fp: object, report?: object) => {
  mkdirSync(path.join(home, name), { recursive: true })
  writeFileSync(path.join(home, name, "fingerprint.json"), JSON.stringify(fp))
  if (report) writeFileSync(path.join(home, name, "report.json"), JSON.stringify(report))
}

beforeAll(() => {
  process.env.RAEA_FINGERPRINTS = home
  process.env.RAEA_BIN = fake
  // a raea that writes down how it was called, and has the verb
  writeFileSync(fake, `#!/bin/sh\necho "$@" >> ${calls}\necho "raea fingerprint new NAME"\n`)
  chmodSync(fake, 0o755)
  write("me", { name: "me", axes: [{ name: "blur", modality: "picture" }, { name: "noise", modality: "sound" }] }, { heads: [{ axis: "blur", state: "gating" }, { axis: "noise", state: "words" }] })
  write("client-ads", { name: "client-ads", about: "Short ads for one brand", extends: "me", axes: [{ name: "blur", modality: "picture" }] })
  writeFileSync(path.join(home, "default"), "me")
})

const { fingerprint, status } = await import("./fingerprint.ts")

describe("fingerprints on the host", () => {
  it("lists them, the default first, each with what it's for and what it knows", async () => {
    const s = await status()
    expect(s.name).toBe("me")
    expect(s.isDefault).toBe(true)
    expect(s.list.map((x) => x.name)).toEqual(["me", "client-ads"])
    expect(s.list[0]).toMatchObject({ default: true, axes: 2, knows: 1 })
    expect(s.list[1]).toMatchObject({ about: "Short ads for one brand", extends: "me", default: false })
  })

  it("shows the one asked for, and the default for a name it doesn't have", async () => {
    const s = await status("client-ads")
    expect(s).toMatchObject({ name: "client-ads", about: "Short ads for one brand", extends: "me", isDefault: false })
    expect((await status("nope")).name).toBe("me")
    expect((await status("../me")).name).toBe("me")
  })

  it("makes one the default", async () => {
    await fingerprint({ op: "use", fp: "client-ads" })
    expect(readFileSync(path.join(home, "default"), "utf8")).toBe("client-ads")
    await fingerprint({ op: "use", fp: "me" })
    await expect(fingerprint({ op: "use", fp: "nope" })).rejects.toThrow("No fingerprint called nope")
  })

  it("makes a new one with raea, saying what it's for and what it builds on", async () => {
    await expect(fingerprint({ op: "new", name: "Bad Name" })).rejects.toThrow("lowercase")
    await expect(fingerprint({ op: "new", name: "me" })).rejects.toThrow("already")
    const job = (await fingerprint({ op: "new", name: "films", about: "Long films: holds and pace", extends: "me" })) as { op: string; fp: string }
    expect(job).toMatchObject({ op: "new", fp: "films" })
    await new Promise((ok) => setTimeout(ok, 300))
    expect(readFileSync(calls, "utf8")).toContain(`fingerprint new films --who ${process.env.USER ?? "me"} --about Long films: holds and pace --extends me`)
  })

  it("says why raea refused, not its usage", async () => {
    const refuser = path.join(home, "raea-refuses")
    writeFileSync(refuser, `#!/bin/sh\ncat >&2 <<'X'\nREFUSED  raea fingerprint doesn't take "b.mp4": it takes 2 arguments besides its flags\nusage: raea fingerprint new NAME\nX\nexit 2\n`)
    chmodSync(refuser, 0o755)
    process.env.RAEA_BIN = refuser
    try {
      const job = (await fingerprint({ op: "new", name: "shorts", about: "Shorts" })) as { running: boolean; ok?: boolean; line: string }
      for (let i = 0; i < 50 && job.running; i++) await new Promise((ok) => setTimeout(ok, 20))
      expect(job.ok).toBe(false)
      expect(job.line).toBe(`raea fingerprint doesn't take "b.mp4": it takes 2 arguments besides its flags`)
    } finally {
      process.env.RAEA_BIN = fake
    }
  })
})
