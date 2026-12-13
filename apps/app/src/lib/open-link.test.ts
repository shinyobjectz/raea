import { afterEach, describe, expect, it, vi } from "vitest"
import { openLink } from "./native"

// openLink (0.1.4 review B1): a link in the person's browser, true only when it opened. In raea's window it's the
// engine's app.open; in a browser a new tab, which used to answer false even when the tab opened.

type G = { window?: unknown; location?: unknown; __raea_engine?: unknown }
const g = globalThis as G

/** a browser's window.open: "noopener" opens the tab and answers null all the same; a blocked one opens nothing */
function browser(blocked = false) {
  const tabs: { opener: unknown; location: { href: string } }[] = []
  const open = vi.fn((url = "", _target?: string, features = "") => {
    if (blocked) return null
    const tab = { opener: g.window, location: { href: url || "about:blank" } }
    tabs.push(tab)
    return /noopener/.test(features) ? null : tab
  })
  g.window = { open }
  return { tabs, open }
}

afterEach(() => {
  delete g.window
  delete g.location
  delete g.__raea_engine
})

describe("openLink in a browser", () => {
  it("says true when the tab opened, the tab cut off from this page", async () => {
    const { tabs } = browser()
    expect(await openLink("https://discord.gg/ZCfeKDPgXX")).toBe(true)
    expect(tabs).toHaveLength(1)
    expect(tabs[0].location.href).toBe("https://discord.gg/ZCfeKDPgXX")
    expect(tabs[0].opener).toBeNull()
  })
  it("says false when the browser blocked the tab", async () => {
    browser(true)
    expect(await openLink("https://discord.gg/ZCfeKDPgXX")).toBe(false)
  })
})

describe("openLink in raea's window", () => {
  it("is the engine's app.open, never window.open", async () => {
    const { open } = browser()
    const call = vi.fn(async () => true)
    g.__raea_engine = { call }
    expect(await openLink("https://www.kimi.com/code/authorize_device?user_code=ABCD-1234")).toBe(true)
    expect(call).toHaveBeenCalledWith("app.open", { url: "https://www.kimi.com/code/authorize_device?user_code=ABCD-1234" })
    expect(open).not.toHaveBeenCalled()
  })
  it("says false when the engine refused it", async () => {
    g.__raea_engine = { call: vi.fn(async () => Promise.reject(new Error("app.open: \"file:///x\" isn't an http(s) or mailto link"))) }
    expect(await openLink("file:///x")).toBe(false)
  })
})
