// the box's shell on Windows (tools.ts winBash): the bash beside the git found, Git for Windows' or raea's own Git's sh
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "vitest"
import { winBash } from "./tools"

const tree = (files: string[]) => {
  const root = mkdtempSync(path.join(tmpdir(), "raea-wingit-"))
  for (const f of files) {
    mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
    writeFileSync(path.join(root, f), "")
    chmodSync(path.join(root, f), 0o755)
  }
  return root
}

test("Windows: Git for Windows' bash, else raea's own Git's sh; elsewhere none", async () => {
  const gfw = tree(["cmd/git.exe", "bin/bash.exe", "usr/bin/sh.exe"])
  expect(await winBash({ platform: "win32", git: async () => path.join(gfw, "cmd/git.exe") })).toBe(path.join(gfw, "bin/bash.exe"))
  const dugite = tree(["cmd/git.exe", "usr/bin/sh.exe"])
  expect(await winBash({ platform: "win32", git: async () => path.join(dugite, "cmd/git.exe") })).toBe(path.join(dugite, "usr/bin/sh.exe"))
  const bare = tree(["cmd/git.exe"])
  expect(await winBash({ platform: "win32", git: async () => path.join(bare, "cmd/git.exe") })).toBeUndefined()
  expect(await winBash({ platform: "darwin" })).toBeUndefined()
})
