import { afterEach, describe, expect, test } from "vitest"
import { mkdtempSync, readFileSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { keptFile, printCommand, sealedFile, store } from "./secret-store.ts"

// The Windows half runs for real only on Windows (checked there by hand on a Windows 11 PC: sealed, read back by a fresh
// process, and by `git credential fill` through printCommand); here, what it would run.
const real = process.platform
const as = (p: NodeJS.Platform) => Object.defineProperty(process, "platform", { value: p })
afterEach(() => as(real))

describe("secrets on this computer", () => {
  test("a Mac's Git helper asks the Keychain", () => {
    as("darwin")
    expect(printCommand("raea", "device-token")).toBe("/usr/bin/security find-generic-password -s raea -a device-token -w")
  })

  test("Windows keeps a file per secret under LOCALAPPDATA, and its Git helper reads it through PowerShell", () => {
    as("win32")
    const was = process.env.LOCALAPPDATA
    process.env.LOCALAPPDATA = "C:\\Users\\O'Neil\\AppData\\Local"
    try {
      expect(sealedFile("raea", "device-token")).toMatch(/raea[\\/]secrets[\\/]raea[\\/]device-token\.dpapi$/)
      const cmd = printCommand("raea", "github-token")
      // a quote in the profile's name can't end sh's quoting; the path is the file's, with / for sh
      expect(cmd).toContain(`RAEA_SECRET_FILE='C:/Users/O'\\''Neil/AppData/Local/raea/secrets/raea/github-token.dpapi'`)
      expect(cmd).toContain("powershell.exe -NoProfile -NonInteractive -Command '$s = Get-Content -LiteralPath $env:RAEA_SECRET_FILE")
    } finally {
      process.env.LOCALAPPDATA = was
    }
  })

  test("Linux with no keyring keeps a file only this user reads, and its Git helper falls back to it (raea #216, #222)", async () => {
    as("linux")
    const [data, bin] = [process.env.XDG_DATA_HOME, process.env.PATH]
    const dir = mkdtempSync(path.join(tmpdir(), "raea-secrets-"))
    // no secret-tool on the PATH: a server, a container, a desktop without libsecret's tools
    Object.assign(process.env, { XDG_DATA_HOME: dir, PATH: dir })
    try {
      const s = store("raea")
      expect(await s.get("device-token")).toBe(null)
      await s.set("device-token", "tok_abc123")
      const file = keptFile("raea", "device-token")
      expect(file).toBe(path.join(dir, "raea", "secrets", "raea", "device-token"))
      expect(readFileSync(file, "utf8")).toBe("tok_abc123")
      if (real !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600)
      expect(await s.get("device-token")).toBe("tok_abc123")
      expect(printCommand("raea", "device-token")).toBe(`secret-tool lookup service raea account device-token 2>/dev/null || cat '${file}'`)
      await s.delete("device-token")
      expect(await s.get("device-token")).toBe(null)
    } finally {
      Object.assign(process.env, { XDG_DATA_HOME: data, PATH: bin })
      if (data === undefined) delete process.env.XDG_DATA_HOME
    }
  })

  test("a name that isn't a file's name is refused", () => {
    expect(() => sealedFile("raea", "../evil")).toThrow(/not a secret's name/)
    expect(() => sealedFile("raea/x", "token")).toThrow(/not a secret's name/)
  })
})
