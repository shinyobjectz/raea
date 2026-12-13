import { afterAll, beforeAll, describe, expect, test, vi } from "vitest"

// The host's words as a Windows PC shows them: src/lib/machine.ts reads VITE_RAEA_OS when it loads (vite.config.ts
// pins the suite to a Mac's), so each module here is loaded afresh under "windows". The page's: src/lib/windows.test.ts
const MAC = /\b(this|This|another|Another|your|Your) Mac\b|[⌘⌥⇧⌃]/

describe("the host on a Windows PC", () => {
  beforeAll(() => {
    vi.stubEnv("VITE_RAEA_OS", "windows")
    vi.resetModules()
  })
  afterAll(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  test("a push refused for the cloud's newer changes says this PC and another computer", async () => {
    const { pushError } = await import("./storage/files.ts")
    const { message } = pushError("! [rejected] main -> main (fetch first)")
    expect(message).toContain("raea's cloud has changes this PC doesn't (another computer or a collaborator sent them)")
    expect(message).not.toMatch(MAC)
  })

  test("a sign-in that couldn't be kept is told as Windows', and no other error as the Mac keychain's", async () => {
    const { keepTrouble } = await import("./auth.ts")
    expect(keepTrouble(new Error("Windows wouldn't keep the secret (DPAPI): access denied"))).toMatch(/^You signed in, but Windows wouldn't keep the sign-in/)
    expect(keepTrouble(new Error("security descriptor refused the write"))).toBe("security descriptor refused the write")
  })

  test("a project not on this computer is said so as a PC's", async () => {
    const { osWords, OS } = await import("../src/lib/machine.ts")
    expect(OS).toBe("windows")
    expect(osWords("That project isn't on this Mac.")).toBe("That project isn't on this PC.")
  })
})
