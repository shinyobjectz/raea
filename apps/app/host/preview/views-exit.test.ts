// A host stopped with a view still written (a still asked for and not drawn yet) leaves none in the project.
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"

const VIEWS = path.join(import.meta.dirname, "views.ts")

describe("a host that stops", () => {
  for (const sig of ["SIGTERM", "SIGINT"] as const)
    it(`removes the views it wrote (${sig})`, async () => {
      const dir = mkdtempSync(path.join(os.tmpdir(), "raea-views-"))
      writeFileSync(path.join(dir, "part.tsx"), "export default function Part() { return null }\n")
      try {
        const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", `const { componentView } = await import(${JSON.stringify(VIEWS)}); console.log(componentView(${JSON.stringify(dir)}, "part.tsx", "default", {}, { width: 1280, height: 720, tag: "still" }).file); setInterval(() => {}, 1000)`], { stdio: ["ignore", "pipe", "inherit"] })
        const file = await new Promise<string>((ok) => child.stdout.once("data", (b) => ok(String(b).trim())))
        expect(existsSync(file)).toBe(true)
        const code = new Promise<number | null>((ok) => child.once("exit", (c) => ok(c)))
        child.kill(sig)
        expect(await code).toBe(sig === "SIGTERM" ? 143 : 130)
        expect(readdirSync(dir).filter((f) => f.startsWith(".raea-view-"))).toEqual([])
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }, 15_000)
})
