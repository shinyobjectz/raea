// Where the page's host is (docs/nodes.feature). On the desktop it's the server the page came from, so /host/* and
// /media/* are plain paths. The web build (VITE_RAEA_WEB=1, served from app.raea.io) has no host of its own: it reaches
// the node the person picked through raea's relay, API/v1/nodes/ID/host/* and /media/*, signed in by the session
// cookie raea-api set (VITE_RAEA_API, https://api.raea.io by default). Everything the page asks of its host goes
// through hostUrl(), or through fetch, which install() points at the node for those two paths.

// The iPad app (VITE_RAEA_DEVICE=1, raea's own window on iOS: apps/ipad) is the web build with no cookies: it signs in as a
// device (POST /auth/github/token, as the desktop host does) and sends that token as a bearer on every call to raea-api.
export const DEVICE = import.meta.env.VITE_RAEA_DEVICE === "1"
export const WEB = DEVICE || import.meta.env.VITE_RAEA_WEB === "1"
export const API = ((import.meta.env.VITE_RAEA_API as string | undefined) ?? "https://api.raea.io").replace(/\/$/, "")

const KEY = "raea.node"
const TOKEN = "raea.token"
let node: string | null = null
let token: string | null = null
try {
  node = localStorage.getItem(KEY)
  token = DEVICE ? localStorage.getItem(TOKEN) : null
} catch {}

/** The iPad app's device token, kept once signed in (null signs it out). */
export function keepToken(t: string | null) {
  token = t
  try {
    if (t) localStorage.setItem(TOKEN, t)
    else localStorage.removeItem(TOKEN)
  } catch {}
}

/** How a call to raea-api carries who's asking: the device's bearer on the iPad, the session cookie on the web. */
const signed = (init?: RequestInit): RequestInit => {
  if (!DEVICE) return { ...init, credentials: "include" }
  const headers = new Headers(init?.headers)
  if (token) headers.set("authorization", `Bearer ${token}`)
  return { ...init, headers }
}

/** The node this page talks to, on the web; none on the desktop. */
export const currentNode = () => (WEB ? node : null)

export function pickNode(id: string | null) {
  node = id
  try {
    if (id) localStorage.setItem(KEY, id)
    else localStorage.removeItem(KEY)
  } catch {}
}

const relayed = (path: string) => path.startsWith("/host/") || path.startsWith("/media/")

/** A host or media path as this page reaches it. */
export const hostUrl = (path: string) => (WEB && node && relayed(path) ? `${API}/v1/nodes/${node}${path}` : path)

/** On the web, every fetch of /host/* or /media/* goes to the picked node, with the session cookie. */
export function install() {
  if (!WEB) return
  const plain = window.fetch.bind(window)
  window.fetch = (input, init) =>
    typeof input === "string" && relayed(input)
      ? plain(hostUrl(input), signed(init))
      : // the relay's own URLs (hostUrl's, as the polled EventSource asks them) carry the device's token too
        DEVICE && typeof input === "string" && input.startsWith(`${API}/`)
        ? plain(input, signed(init))
        : plain(input, init)
}

/** raea-api, as the signed-in person (the web app's own calls: who am I, which nodes). */
export const api = (path: string, init?: RequestInit) => fetch(`${API}${path}`, signed(init))

/** A host path as an element's src (an <img>, a <video>): raea's dev window loads the page from file://, so a path
 *  from the root is put on the dev server it names (as model/data.ts mediaUrl does for /media); elsewhere hostUrl's. */
export const hostSrc = (path: string) => {
  const url = hostUrl(path)
  const base = (globalThis as { __raea_dev_base?: string }).__raea_dev_base
  return base && url.startsWith("/") ? base + url : url
}
