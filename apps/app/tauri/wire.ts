// The window's host calls (src/lib/native.ts, v3/chrome.ts, v3/scheme.ts ask globalThis.__raea_engine) in the Tauri
// app: the shell's `native` command (src-tauri/src/native.rs) takes the ones a webview can't do itself. A call the
// shell doesn't know rejects, which native.ts turns into its "couldn't" answer.
//
// What the window says about itself (globalThis.__raea_window: v3/chrome.ts, src/lib/machine.ts,
// src/onboarding/Frame.tsx) is written into the page by the shell before any script runs (src-tauri/src/main.rs); a
// browser tab on the host's port has none.
type Tauri = { core: { invoke(cmd: string, args?: unknown): Promise<unknown> } }
const tauri = () => (globalThis as { __TAURI__?: Tauri }).__TAURI__

/** Whether this page runs in the Tauri shell (and not a browser tab on the host's port). */
export const inShell = () => !!tauri()

// The live stage (host/stage/run.ts): the engine draws it in a program of its own beside the host, so its calls go to
// the host and its picture comes back as a stream the <img data-raea-stage> shows. raea's window drew that element
// itself; here each one found on the page (now or later) is given the stream as its src, and loses it when it leaves.
async function stage(name: string, args: unknown): Promise<unknown> {
  const r = await fetch("/host/stage/call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, args }) })
  const j = (await r.json()) as { value?: unknown; error?: string }
  if (!r.ok || j.error) throw new Error(j.error ?? `${name}: ${r.status}`)
  return j.value ?? null
}
let streams = 0
function feed(img: HTMLImageElement) {
  if (img.dataset.raeaStream) return
  img.dataset.raeaStream = "1"
  img.src = `/host/stage/frames?n=${++streams}`
}
function watchStage() {
  const all = (root: ParentNode) => root.querySelectorAll<HTMLImageElement>("img[data-raea-stage]").forEach(feed)
  all(document)
  new MutationObserver((ms) => {
    for (const m of ms) {
      for (const n of m.addedNodes) if (n instanceof HTMLImageElement && n.matches("img[data-raea-stage]")) feed(n); else if (n instanceof Element) all(n)
      // an <img> taken off the page keeps its request open until it's collected: letting go of the src ends it now
      for (const n of m.removedNodes) if (n instanceof Element) for (const i of n instanceof HTMLImageElement ? [n] : [...n.querySelectorAll<HTMLImageElement>("img[data-raea-stream]")]) if (i.dataset.raeaStream) { delete i.dataset.raeaStream; i.removeAttribute("src") }
    }
  }).observe(document.documentElement, { childList: true, subtree: true })
}
if (typeof document !== "undefined") watchStage()

export function call(name: string, args: unknown = {}): Promise<unknown> {
  if (name.startsWith("stage.")) return stage(name, args)
  const t = tauri()
  if (!t) return Promise.reject(new Error(`no shell for ${name}`))
  return t.core.invoke("native", { name, args })
}
