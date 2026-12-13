import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { move, prefetcher, readState, saveState, where } from "./onboard.ts"

const dir = mkdtempSync(path.join(tmpdir(), "raea-onboard-"))
process.env.RAEA_NO_OPEN = "1"
process.env.RAEA_APPLICATIONS = path.join(dir, "Applications")
process.env.RAEA_ONBOARDING_FILE = path.join(dir, "onboarding.json")
mkdirSync(process.env.RAEA_APPLICATIONS)

function fakeApp(at: string) {
  mkdirSync(path.join(at, "Contents/MacOS"), { recursive: true })
  writeFileSync(path.join(at, "Contents/MacOS/raea"), "#!/bin/bash\n")
  return at
}

test("where: Downloads and a translocation can move; Applications can't; a dev host has no bundle", () => {
  expect(where(null)).toMatchObject({ bundle: null, canMove: false })
  expect(where(path.join(dir, "Downloads/raea.app"))).toMatchObject({ inApplications: false, translocated: false, canMove: true })
  expect(where("/private/var/folders/x/T/AppTranslocation/ABC/d/raea.app")).toMatchObject({ translocated: true, canMove: true })
  expect(where(path.join(process.env.RAEA_APPLICATIONS!, "raea.app"))).toMatchObject({ inApplications: true, canMove: false })
})

test.skipIf(process.platform !== "darwin")("move copies raea.app into Applications, replacing an older copy there", async () => {
  const from = fakeApp(path.join(dir, "Downloads/raea.app"))
  const old = fakeApp(path.join(process.env.RAEA_APPLICATIONS!, "raea.app"))
  writeFileSync(path.join(old, "old"), "1")
  const r = await move(where(from))
  expect(r).toEqual({ moved: true, to: path.join(process.env.RAEA_APPLICATIONS!, "raea.app") })
  expect(readFileSync(path.join(r.to, "Contents/MacOS/raea"), "utf8")).toBe("#!/bin/bash\n")
  expect(existsSync(path.join(r.to, "old"))).toBe(false)
  await expect(move(where(r.to))).rejects.toThrow("already in Applications")
})

test("prefetch starts each download once and reports each one's state", async () => {
  let calls = 0
  const f = prefetcher({
    tool: async (n) => (calls++, n === "uv" ? Promise.reject(new Error("no network")) : `/bin/${n}`),
    registry: async () => (calls++, []),
  })
  expect(f.status().git.state).toBe("waiting")
  f.start()
  f.start()
  await new Promise((ok) => setTimeout(ok, 10))
  expect(calls).toBe(3)
  expect(f.status()).toEqual({ git: { state: "ready" }, uv: { state: "failed", error: "no network" }, registry: { state: "ready" } })
})

test("state is saved on this Mac and read back", async () => {
  expect(await readState()).toEqual({})
  await saveState({ step: "about", answers: { makes: ["ads"] } })
  expect(await readState()).toEqual({ step: "about", answers: { makes: ["ads"] } })
})
