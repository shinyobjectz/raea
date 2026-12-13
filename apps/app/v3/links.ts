// raea:// links (src/lib/native.ts onAppLink): `raea show --open`, and a plain `raea show` that had to start the app, open
// raea://item/<project>/<id> for the item they wrote (or raea://composition/<project>/<id>). Here that item is a project waiting in this Mac's own workspace
// (host/local-cloud/shown.ts), so the link opens its review, in its workspace. v2's App.tsx did this for v2's feed.
import { onAppLink } from "../src/lib/native"

/** the item (or the composition, by its id) a link names; null for a link that names none */
export function itemIn(url: string): { project: string; item: string } | null {
  const m = /^raea:\/\/(?:item|composition)\/([^/]+)\/([^/?#]+)/.exec(url)
  try {
    return m ? { project: decodeURIComponent(m[1]), item: decodeURIComponent(m[2]) } : null
  } catch {
    return null
  }
}

export async function follow(url: string, go: { switchTo: (ws: string) => void; open: (hash: string) => void }) {
  const link = itemIn(url)
  if (!link) return
  // (a composition's id, its path in its project, can be another project's too)
  const r = await fetch(`/host/local-shown?item=${encodeURIComponent(link.item)}&in=${encodeURIComponent(link.project)}`)
  const at = r.ok ? ((await r.json()) as { project: string; workspace: string } | null) : null
  if (!at) return
  go.switchTo(at.workspace)
  go.open(`#/projects/${encodeURIComponent(at.project)}?from=inbox`)
}

/** from here on; `switchTo` is the dashboard's (app.js), which does nothing for the workspace that's open */
export function installLinks(switchTo: (ws: string) => void) {
  onAppLink((u) => void follow(u, { switchTo, open: (h) => (location.hash = h) }).catch((e: Error) => console.error("raea: that link couldn't be opened:", e.message)))
}
