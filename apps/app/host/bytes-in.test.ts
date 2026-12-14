import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, it } from "vitest"
import { bytesIn } from "./bytes-in.ts"

it("counts the files under a folder, deep, never through a link, and a missing folder as 0", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "bytes-in-"))
  try {
    writeFileSync(path.join(dir, "a"), "12345")
    mkdirSync(path.join(dir, "sub/deeper"), { recursive: true })
    writeFileSync(path.join(dir, "sub/deeper/b"), "123")
    symlinkSync(path.join(dir, "sub"), path.join(dir, "link"))
    expect(bytesIn(dir)).toBe(8)
    expect(bytesIn(path.join(dir, "gone"))).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
