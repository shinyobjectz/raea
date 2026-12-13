import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { kimiEndpoints } from "./model.ts"

// Kimi's hosts (B2's check before ship, 11-14): the host's model calls the API and refreshes the token where the person's
// Kimi signed in, as its config.toml under KIMI_CODE_HOME names them; kimi.com's when it names none. Fixture homes only.
describe("the feed host's Kimi hosts", () => {
  const home = (config?: string, creds: string[] = []) => {
    const h = mkdtempSync(path.join(os.tmpdir(), "raea-model-kimi-"))
    if (config) writeFileSync(path.join(h, "config.toml"), config)
    if (creds.length) mkdirSync(path.join(h, "credentials"))
    for (const c of creds) writeFileSync(path.join(h, "credentials", c), "{}")
    return h
  }
  const pinned = (host: string, key: string) => `default_model = "kimi-code/kimi-for-coding"\n\n[providers."managed:kimi-code"]\ntype = "kimi"\napi_key = ""\nbase_url = "https://api.${host}/coding/v1"\n\n[providers."managed:kimi-code".oauth]\nstorage = "file"\nkey = "${key}"\noauth_host = "https://auth.${host}"\n\n[services.moonshot_search]\nbase_url = "https://api.${host}/coding/v1/search"\n`

  it("calls kimi.ai for a kimi.ai login, with the token file its config names", () => {
    const h = home(pinned("kimi.ai", "oauth/kimi-code-env-0e4f99c69cc27850"), ["kimi-code.json", "kimi-code-env-0e4f99c69cc27850.json"])
    expect(kimiEndpoints(h)).toEqual({ messages: "https://api.kimi.ai/coding/v1/messages", token: "https://auth.kimi.ai/api/oauth/token", credentials: path.join(h, "credentials/kimi-code-env-0e4f99c69cc27850.json") })
  })

  it("calls kimi.com for a kimi.com login", () => {
    const h = home(pinned("kimi.com", "oauth/kimi-code"), ["kimi-code.json"])
    expect(kimiEndpoints(h)).toMatchObject({ messages: "https://api.kimi.com/coding/v1/messages", token: "https://auth.kimi.com/api/oauth/token", credentials: path.join(h, "credentials/kimi-code.json") })
  })

  it("falls back to kimi.com's hosts and the first token file when the config names none", () => {
    const h = home(undefined, ["kimi-code.json"])
    expect(kimiEndpoints(h)).toEqual({ messages: "https://api.kimi.com/coding/v1/messages", token: "https://auth.kimi.com/api/oauth/token", credentials: path.join(h, "credentials/kimi-code.json") })
    expect(kimiEndpoints(home()).credentials).toBe("")
  })

  it("reads KIMI_CODE_HOME", () => {
    const h = home(pinned("kimi.ai", "oauth/kimi-code"), ["kimi-code.json"])
    const was = process.env.KIMI_CODE_HOME
    process.env.KIMI_CODE_HOME = h
    try {
      expect(kimiEndpoints().messages).toBe("https://api.kimi.ai/coding/v1/messages")
    } finally {
      if (was === undefined) delete process.env.KIMI_CODE_HOME
      else process.env.KIMI_CODE_HOME = was
    }
  })
})
