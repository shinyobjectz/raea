// Where the page's host is (raea-platform docs/nodes.feature): the server the page came from, so /host/* and /media/* are plain paths.
// raea-api (VITE_RAEA_API, https://api.raea.io by default) is asked as the signed-in person, with the session cookie.
const API = ((import.meta.env.VITE_RAEA_API as string | undefined) ?? "https://api.raea.io").replace(/\/$/, "")

/** raea-api, as the signed-in person (who am I). */
export const api = (path: string, init?: RequestInit) => fetch(`${API}${path}`, { ...init, credentials: "include" })

/** A host path as an element's src (an <img>, a <video>): raea's dev window loads the page from file://, so a path
 *  from the root is put on the dev server it names (as model/data.ts mediaUrl does for /media). */
export const hostSrc = (path: string) => {
  const base = (globalThis as { __raea_dev_base?: string }).__raea_dev_base
  return base && path.startsWith("/") ? base + path : path
}
