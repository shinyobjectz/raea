import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Launch } from "../../src/model/types.ts"
import { saveRegion } from "./kimi.ts"
import { act, closeAll } from "./hub.ts"
import { loginState } from "./login.ts"

// Chats on Kimi while its login waits (B2 and the host stalls, 11-14): the page opens each chat again every few seconds
// until the login is done. Each open used to start Kimi again, to hear that it wasn't signed in, and ran its `login
// --help` on the host's thread; and each chat had a login of its own, so two chats meant two codes. The stand-in Kimi
// Code (fixtures/kimi-code/bin/kimi) counts its starts and its logins in its home, a folder of the test's.

const KIMI = path.join(import.meta.dirname, "fixtures/kimi-code/bin/kimi")
const was: Record<string, string | undefined> = {}
const ENV = ["RAEA_AGENT_CMD_KIMI", "KIMI_CODE_HOME", "RAEA_APP_PREFS", "RAEA_SESSIONS_DIR", "RAEA_KEYS_KEYCHAIN"]
let home = ""

beforeAll(() => {
  home = mkdtempSync(path.join(os.tmpdir(), "raea-hub-kimi-"))
  for (const k of ENV) was[k] = process.env[k]
  Object.assign(process.env, {
    RAEA_AGENT_CMD_KIMI: JSON.stringify([KIMI, "acp"]),
    KIMI_CODE_HOME: home,
    RAEA_APP_PREFS: path.join(home, "app-prefs.json"),
    RAEA_SESSIONS_DIR: path.join(home, "sessions"),
    // a Keychain service nothing is kept in: no key of this Mac's is read
    RAEA_KEYS_KEYCHAIN: "raea-test-no-keys",
  })
  saveRegion("mainland-cn")
})
afterAll(() => {
  closeAll()
  for (const k of ENV) if (was[k] === undefined) delete process.env[k]
  else process.env[k] = was[k]
})

const lines = (f: string) => readFileSync(path.join(home, f), "utf8").trim().split("\n").filter(Boolean)

describe("chats on an AI whose login waits", () => {
  it("share its one login, and are answered from it without starting the agent again until it's done", async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), "raea-hub-cwd-"))
    const launch: Launch = { registry: "kimi", command: "kimi", args: [], cwd }
    const open = (agent: string) => act({ op: "open", agent, project: "p", launch }) as Promise<{ login?: { code?: string; region?: string }; session?: string }>
    const first = await open("chat-a")
    expect(first.login).toMatchObject({ code: "CNCN-1357", region: "mainland-cn" })
    expect(lines("acp.jsonl")).toHaveLength(1)
    // the page asking again, and a second chat on Kimi
    for (const agent of ["chat-a", "chat-a", "chat-b", "chat-a"]) expect((await open(agent)).login).toMatchObject({ code: "CNCN-1357" })
    expect(lines("acp.jsonl")).toHaveLength(1)
    expect(lines("logins.jsonl")).toHaveLength(1)
    expect(loginState("kimi")?.state).toBe("waiting")
    // the code entered: both chats open on the new login
    writeFileSync(path.join(home, "entered"), "")
    await expect.poll(() => loginState("kimi")?.state).toBe("done")
    expect(await open("chat-a")).toMatchObject({ session: "k-1" })
    expect(await open("chat-b")).toMatchObject({ session: "k-1" })
    expect(lines("logins.jsonl")).toHaveLength(1)
  })
})
