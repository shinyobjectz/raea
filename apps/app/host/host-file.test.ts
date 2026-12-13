import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it } from "vitest"
import { keepHostFile, removeHostFile, writeHostFile } from "./host-file.ts"

let file = ""
beforeEach(() => {
  file = path.join(mkdtempSync(path.join(tmpdir(), "hostfile-")), "app-host.json")
  process.env.RAEA_HOST_FILE = file
})
afterEach(() => delete process.env.RAEA_HOST_FILE)
const pidIn = () => (JSON.parse(readFileSync(file, "utf8")) as { pid: number }).pid

it("writes the file, and removes only its own", () => {
  expect(writeHostFile("http://127.0.0.1:1")).toBe(true)
  expect(pidIn()).toBe(process.pid)
  removeHostFile()
  expect(existsSync(file)).toBe(false)
})

it("never takes the file a live host holds, so closing can't leave the running app without one", async () => {
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"])
  try {
    writeFileSync(file, JSON.stringify({ url: "http://127.0.0.1:2", pid: other.pid }))
    expect(writeHostFile("http://127.0.0.1:1")).toBe(false)
    removeHostFile()
    expect(pidIn()).toBe(other.pid)
  } finally {
    other.kill()
  }
})

it("takes a file whose holder has died, and writes it again once it's gone", async () => {
  writeFileSync(file, JSON.stringify({ url: "http://127.0.0.1:2", pid: 2 ** 22 + 12345 }))
  expect(writeHostFile("http://127.0.0.1:1")).toBe(true)
  const stop = keepHostFile("http://127.0.0.1:1", 20)
  try {
    writeFileSync(file, "")
    const { rmSync } = await import("node:fs")
    rmSync(file)
    await new Promise((ok) => setTimeout(ok, 80))
    expect(pidIn()).toBe(process.pid)
  } finally {
    stop()
  }
})
