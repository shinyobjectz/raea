import { describe, expect, test } from "vitest"
import { osOf, osWords } from "./machine"

describe("which computer the page is on", () => {
  test("raea's window says, whatever its navigator claims", () => {
    const mac = { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }
    expect(osOf({ os: "windows" }, mac)).toBe("windows")
    expect(osOf({ os: "linux" }, mac)).toBe("linux")
    expect(osOf({ os: "macos" }, mac)).toBe("mac")
    // a window from before it said: the page's words as they were
    expect(osOf({}, mac)).toBe("mac")
  })

  test("a browser by its navigator, a Mac when it says nothing", () => {
    expect(osOf(undefined, { userAgentData: { platform: "Windows" } })).toBe("windows")
    expect(osOf(undefined, { platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe("windows")
    expect(osOf(undefined, { platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" })).toBe("linux")
    expect(osOf(undefined, { platform: "Linux armv8l", userAgent: "Mozilla/5.0 (Linux; Android 14)" })).toBe("mac")
    expect(osOf(undefined, { platform: "MacIntel" })).toBe("mac")
    expect(osOf()).toBe("mac")
  })
})

describe("words for this computer", () => {
  test("a Mac's are as written", () => {
    expect(osWords("Undo (⌘Z) on this Mac", "mac")).toBe("Undo (⌘Z) on this Mac")
  })

  test("Windows says PC and names the keys", () => {
    expect(osWords("No AI is signed in on this Mac yet.", "windows")).toBe("No AI is signed in on this PC yet.")
    expect(osWords("This Mac is nearly full", "windows")).toBe("This PC is nearly full")
    expect(osWords("Signing out forgets this Mac's tokens.", "windows")).toBe("Signing out forgets this PC's tokens.")
    expect(osWords("Working on another Mac?", "windows")).toBe("Working on another PC?")
    expect(osWords("Works while your Mac sleeps.", "windows")).toBe("Works while your PC sleeps.")
    expect(osWords("Retouch is made by Apple's Vision, so on a Mac", "windows")).toBe("Retouch is made by Apple's Vision, so on a Mac")
    expect(osWords("Undo (⌘Z)", "windows")).toBe("Undo (Ctrl+Z)")
    expect(osWords("⇧⌘Z", "windows")).toBe("Ctrl+Shift+Z")
    expect(osWords("⌘⇧B", "windows")).toBe("Ctrl+Shift+B")
    expect(osWords("⌘↵", "windows")).toBe("Ctrl+Enter")
    expect(osWords("⌘Enter saves", "windows")).toBe("Ctrl+Enter saves")
    expect(osWords("clear the range, ⌥X", "windows")).toBe("clear the range, Alt+X")
    expect(osWords("⌥↑", "windows")).toBe("Alt+↑")
    expect(osWords("Show the chat (⌘\\)", "windows")).toBe("Show the chat (Ctrl+\\)")
    expect(osWords("⌘K finds anything.", "windows")).toBe("Ctrl+K finds anything.")
    expect(osWords("= and − zoom, as ⌘-scroll does", "windows")).toBe("= and − zoom, as Ctrl-scroll does")
  })

  test("Linux says computer", () => {
    expect(osWords("On this Mac", "linux")).toBe("On this computer")
    expect(osWords("⌘Z", "linux")).toBe("Ctrl+Z")
  })

  test("a Mac named otherwise is left alone", () => {
    expect(osWords("Retouch needs a Mac; Macintosh HD", "windows")).toBe("Retouch needs a Mac; Macintosh HD")
  })
})
