// Which computer the page runs on, for the words and keys it names: "this Mac" and ⇧⌘Z on a Mac, "this PC" and
// Ctrl+Shift+Z on Windows, "this computer" and Ctrl+Shift+Z on Linux. raea's window says which system it runs on
// (globalThis.__raea_window.os, std's "macos", "windows" or "linux": raea engine/page/window chrome.rs); a browser says
// by its own navigator (app.raea.io). When neither says, it's a Mac, the words the page is written in: every string
// keeps the Mac's wording in the source and goes through osWords where it's shown.

export type OS = "mac" | "windows" | "linux"

type Nav = { platform?: string; userAgent?: string; userAgentData?: { platform?: string } }

/** The system from raea's window's word for it, else a browser's navigator; a Mac when neither says (a window from
 *  before it said, whose navigator always claims a Mac). */
export function osOf(window?: { os?: string }, nav?: Nav): OS {
  if (window) return window.os === "windows" ? "windows" : window.os === "linux" ? "linux" : "mac"
  const platform = `${nav?.userAgentData?.platform ?? ""} ${nav?.platform ?? ""}`
  const ua = nav?.userAgent ?? ""
  if (/\bWin/i.test(platform) || /Windows NT/.test(ua)) return "windows"
  if (!/Android/.test(ua) && (/Linux|CrOS/i.test(platform) || /X11; (Linux|CrOS)/.test(ua))) return "linux"
  return "mac"
}

const g = globalThis as { __raea_window?: { os?: string }; navigator?: Nav }
// VITE_RAEA_OS=windows (or linux) shows another computer's words on a Mac, to check them (`VITE_RAEA_OS=windows pnpm
// dev:window`). Node (the host, and the tests, which vite.config.ts pins to a Mac's words) reads it from its own
// environment first, where a test can change it (the suite's import.meta.env is fixed when a file is transformed); a
// page from Vite's env
const forced =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_RAEA_OS ??
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_RAEA_OS
export const OS: OS = forced === "windows" || forced === "linux" || forced === "mac" ? forced : osOf(g.__raea_window, g.navigator)

/** What the page calls the computer it's on: "Mac", "PC" or "computer". */
export const MACHINE = OS === "mac" ? "Mac" : OS === "windows" ? "PC" : "computer"

// a Mac's modifier glyphs as the other keyboards name them, in their order (Ctrl+Alt+Shift+key), and the key glyphs a
// shortcut ends with
const MOD: Record<string, string> = { "⌃": "Ctrl", "⌘": "Ctrl", "⌥": "Alt", "⇧": "Shift" }
const ORDER = ["Ctrl", "Alt", "Shift"]
const KEY: Record<string, string> = { "↵": "Enter", "⌫": "Backspace", "⎋": "Esc", "⇥": "Tab" }

/** `s`, written for a Mac, in this computer's words: "this Mac" (and "This Mac", "another Mac", "your Mac") becomes
 *  "this PC" on Windows and "this computer" on Linux, and a shortcut's glyphs its keys' names (⇧⌘Z: Ctrl+Shift+Z, ⌘↵:
 *  Ctrl+Enter, ⌥X: Alt+X, ⌘-scroll: Ctrl-scroll). On a Mac it's `s` as written. */
export function osWords(s: string, os: OS = OS): string {
  if (os === "mac") return s
  const machine = os === "windows" ? "PC" : "computer"
  return s
    .replace(/\b([Tt]his|[Aa]nother|[Yy]our) Mac\b/g, (_, w: string) => `${w} ${machine}`)
    .replace(/([⌃⌘⌥⇧]+)([↵⌫⎋⇥])?/g, (_, mods: string, key: string | undefined, at: number) => {
      const names = ORDER.filter((n) => [...mods].some((m) => MOD[m] === n)).join("+")
      if (key) return `${names}+${KEY[key]}`
      const next = s[at + mods.length]
      return next === undefined || /[\s\-)]/.test(next) ? names : `${names}+`
    })
}
