// What the Mac app does that a page can't (raea docs/onboarding.feature OB-N): the clipboard, links in the browser,
// notifications, the dock badge, raea:// links coming back. In raea's window these are the engine's host calls
// (engine/page/host/src/native.rs); in a browser (app.raea.io, Chrome in tests) they're the browser's own, where it
// has them. Every call resolves: a failure comes back as false or an empty answer, never a throw, so a copy button or a
// notification never breaks the screen it's on.

type Engine = { call(name: string, args?: unknown): Promise<unknown> }
const engine = () => (globalThis as { __raea_engine?: Engine }).__raea_engine

/** Whether this page runs in raea's window (its host calls exist). */
export const inWindow = () => !!engine()

/** Whether the window is a webview (the Tauri app, docs/app-tauri.md): a page there has a browser's own files, drops
 *  and inputs, which raea's own window stood in for with host calls. */
const inWebview = () => !!(globalThis as { __TAURI__?: unknown }).__TAURI__

async function host<T>(name: string, args: unknown, otherwise: T): Promise<T> {
  const e = engine()
  if (!e) return otherwise
  try {
    return (await e.call(name, args ?? {})) as T
  } catch {
    return otherwise
  }
}

/** Puts text on the clipboard; true when it got there. */
export async function copyText(text: string): Promise<boolean> {
  if (engine()) return host("clipboard.write", { text }, false)
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** The clipboard's text, or "" when it can't be read. */
export async function pasteText(): Promise<string> {
  if (engine()) return host("clipboard.read", {}, "")
  try {
    return await navigator.clipboard.readText()
  } catch {
    return ""
  }
}

/** Opens an http(s) or mailto link in the person's browser; true when it opened. In raea's window that's the engine's
 *  app.open, the only way a link opens there: an <a target="_blank"> and window.open do nothing in it. In a browser
 *  it's a new tab, opened blank, cut off from this page, then sent to the link: window.open with "noopener" answers
 *  null even when the tab opened, so it could never say whether one did (a blocked tab is null too). */
export async function openLink(url: string): Promise<boolean> {
  if (engine()) return host("app.open", { url }, false)
  const tab = window.open("", "_blank")
  if (!tab) return false
  tab.opener = null
  tab.location.href = url
  return true
}

/** macOS's share sheet (AirDrop, Messages, Mail, Notes...) for files on this Mac, by their absolute paths, opened
 *  beside the point (x, y) in the window; true when it opened. raea's window before 0.1.5 has no app.share: false. */
export const shareFiles = (paths: string[], x: number, y: number) => host("app.share", { paths, x, y }, false)

/** The browser's share sheet for a file it has (app.raea.io on a phone or a Mac); false where it has none. */
export async function shareBlob(file: File): Promise<boolean> {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean }
  if (!nav.share || !nav.canShare?.({ files: [file] })) return false
  return nav.share({ files: [file] }).then(
    () => true,
    // the person closed it: it did open
    (e: Error) => e.name === "AbortError",
  )
}

/** Asks macOS (or the browser) whether raea may show notifications; true when it may. Asked once by the system. */
export async function askToNotify(): Promise<boolean> {
  if (engine()) return host("notify.permission", {}, false)
  if (typeof Notification === "undefined") return false
  if (Notification.permission === "granted") return true
  return (await Notification.requestPermission().catch(() => "denied")) === "granted"
}

/** A notification, if allowed. */
export async function notify(title: string, body: string): Promise<boolean> {
  if (engine()) return host("notify", { title, body }, false)
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false
  new Notification(title, { body })
  return true
}

/** The dock icon's badge: a count, or nothing. The browser has no dock; its tab title is left alone. */
export async function badge(count: number): Promise<void> {
  await host("dock.badge", { text: count > 0 ? String(count) : "" }, false)
}

/** raea:// links opened since the last ask (the app came to the front for each). The browser gets none. */
export const appLinks = () => host<string[]>("app.urls", {}, [])

/** Calls `on` with each raea:// link as it arrives, asking every second; returns the stop. */
export function onAppLink(on: (url: string) => void, everyMs = 1000): () => void {
  if (!engine()) return () => {}
  const t = setInterval(() => void appLinks().then((urls) => urls.forEach(on)), everyMs)
  return () => clearInterval(t)
}

/** A file picked in raea's window: its name and bytes in base64 (raea's page has no File to post, so it posts these:
 *  host/attach.ts takes `encoding=base64`). */
export interface Picked {
  name: string
  base64: string
}

/** Files picked in the system's open dialog, read whole: in raea's window, through its host calls (fs.pick, then
 *  fs.read; io/os, 64 MB a file at most). Null in a browser, where the page's own <input type="file"> picks; [] when
 *  the person cancels or nothing could be read. Every call resolves. */
export async function pickFiles(multiple = true): Promise<Picked[] | null> {
  const e = engine()
  // (a webview's own <input type="file"> picks, as a browser's does)
  if (!e || inWebview()) return null
  const picked = await host<{ id: string; name: string }[]>("fs.pick", { multiple }, [])
  const out: Picked[] = []
  for (const f of picked) {
    const base64 = await host<string | null>("fs.read", { id: f.id, binary: true }, null)
    if (typeof base64 === "string") out.push({ name: f.name, base64 })
  }
  return out
}

/** Files dragged onto raea's window from the Finder: whether some are over it now, and the paths dropped since the
 *  last ask (the engine's app.drops). Null in a browser, where the page's own drop events carry the files, and in a
 *  window whose engine doesn't take drops. */
export async function windowDrops(): Promise<{ over: boolean; dropped: string[] } | null> {
  // (a webview's own drop events carry the files)
  if (!engine() || inWebview()) return null
  const d = await host<{ over?: boolean; dropped?: unknown } | null>("app.drops", {}, null)
  if (!d || typeof d !== "object") return null
  return { over: !!d.over, dropped: Array.isArray(d.dropped) ? d.dropped.filter((p): p is string => typeof p === "string") : [] }
}
