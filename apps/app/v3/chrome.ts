// raea.app v3's title area on the Mac (raea-page-host --chrome inset: engine/page/window/src/chrome.rs). The window's
// title bar is transparent with the page under it, and globalThis.__raea_window says where the traffic lights sit
// and how tall the title area is. The dashboard's rail started under the lights (its workspace button sat beneath
// them, 11-23): on the inset chrome the rail starts below the title area, and the rail's empty space and each page's
// header act as a title bar (a press moves the window, a double-click zooms it); their controls stay theirs. Elsewhere
// (Windows and Linux draw their own title bar, the web has none) nothing here does anything. v2's shell/chrome.ts did
// this for v2's views.

type RaeaWindow = { chrome?: "native" | "inset"; lights?: { x: number; y: number; w: number; h: number }; bar?: number }

const INTERACTIVE = "button, a, input, textarea, select, label, [role=button], [role=tab], [role=menuitem], [contenteditable], [data-no-drag]"
/** what acts as the title bar: the rail and every page's top bar */
const REGION = ".rail, header"

function host(name: string) {
  const engine = (globalThis as { __raea_engine?: { call(name: string, args?: unknown): Promise<unknown> } }).__raea_engine
  engine?.call(name, {}).catch(() => {})
}

function inRegion(t: EventTarget | null) {
  const el = t instanceof Element ? t : null
  return !!el?.closest(REGION) && !el.closest(INTERACTIVE)
}

/** The title area's room and its press and double-click, once the dashboard's markup is in; a no-op outside the
 *  inset window. */
export function installChrome() {
  const win = (globalThis as { __raea_window?: RaeaWindow }).__raea_window
  if (win?.chrome !== "inset" || !win.bar) return
  document.documentElement.dataset.chrome = "inset"
  const style = document.createElement("style")
  // the rail's first button starts below the title area, where the lights end; the pages' headers already sit at
  // the lights' height, to their right
  // (installed only here, so no html[data-chrome] in the selector: sdk/ui's <html> isn't an element on the host)
  // Ideate fills the window (its own dialog, over the rail), and so does its deck designer: their top bars' first
  // keys start to the right of the lights, not under them (11-25)
  const past = win.lights ? win.lights.x + win.lights.w + 14 : 0
  style.textContent = `.rail { padding-top: ${win.bar}px !important; }` + (past ? ` .vb-top, .dz-top { padding-left: ${past}px !important; }` : "")
  document.head.append(style)
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0 || e.detail > 1 || !inRegion(e.target)) return
      host("window.drag")
    },
    true,
  )
  document.addEventListener("dblclick", (e) => inRegion(e.target) && host("window.zoom"), true)
}
