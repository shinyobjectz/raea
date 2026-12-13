import { afterEach, describe, expect, it, vi } from "vitest"
import { openPage } from "./ui"

// openPage (0.1.4 review B1): Settings', Plugins' and Publish's pages in the person's browser. In raea's window it used
// to ask the host (/host/desk open), which refused every page off its short list (Kimi's sign-in, Discord, fal, a
// GitHub repo) and opens on the host's own Mac besides; now it's the window's app.open, and a page that didn't open
// says so.

type G = { window?: unknown; fetch?: unknown; __raea_engine?: unknown }
const g = globalThis as G
const plainFetch = globalThis.fetch

afterEach(() => {
  delete g.window
  delete g.__raea_engine
  g.fetch = plainFetch
})

describe("openPage in raea's window", () => {
  it("opens with the window's app.open, without asking the host", async () => {
    const call = vi.fn(async () => true)
    g.__raea_engine = { call }
    const fetch = vi.fn(async () => new Response("not a page raea opens: https://www.kimi.com/x", { status: 502 }))
    g.fetch = fetch
    await openPage("https://www.kimi.com/code/authorize_device?user_code=ABCD-1234")
    expect(call).toHaveBeenCalledWith("app.open", { url: "https://www.kimi.com/code/authorize_device?user_code=ABCD-1234" })
    expect(fetch).not.toHaveBeenCalled()
  })
  it("says, in words, when it didn't open", async () => {
    g.__raea_engine = { call: vi.fn(async () => Promise.reject(new Error("app.open failed"))) }
    g.fetch = vi.fn(async () => new Response("{}"))
    await expect(openPage("https://discord.gg/ZCfeKDPgXX")).rejects.toThrow("raea couldn't open your browser.")
  })
})

describe("openPage in a browser", () => {
  it("is a new tab, and a blocked one says so", async () => {
    const open = vi.fn(() => ({ opener: {}, location: { href: "about:blank" } }))
    g.window = { open }
    await openPage("https://fal.ai/dashboard/keys")
    expect(open).toHaveBeenCalledTimes(1)
    g.window = { open: vi.fn(() => null) }
    await expect(openPage("https://fal.ai/dashboard/keys")).rejects.toThrow("The browser blocked the new tab.")
  })
})
