// raea.app's side of the cloud dashboard (docs/app-v3.md): where the open workspace's API is, how its requests are
// signed in, and the desktop's own places. Read by the dashboard's app.js (globalThis.raeaDesktop) before it runs, and
// by its desktop.js. entry.ts loads the dashboard only once `ready` settles: the sessions come from this computer's
// host (host/cloud.ts, kept in the keychain), and the window's JS can't wait at a module's top level.
import BODY from "virtual:v3-body"
import { openLink } from "../src/lib/native"
import { installBadge } from "./badge"
import { installChrome } from "./chrome"
import { installScheme, pickScheme, type Pick } from "./scheme"
import { mountPlace, mountShown, onboarding, openItem, openShown, updates } from "./places"

type Workspace = { id: string; name: string; where: "cloud" | "local" }
type Desk = {
  /** the app's settings were saved (src/settings/store.tsx): the agent picked there runs this Mac's projects */
  settingsSaved?: (s: { chatOn?: string; scheme?: Pick }) => void
  welcome?: () => void
  updates?: () => void
  api: string
  auth: () => string
  renew: (sealed: string) => void
  mount: (name: string, el: Element) => (() => void) | undefined
  workspaces: () => Workspace[]
  signIn: () => Promise<string | null>
  signOut: (ws: string) => Promise<string | null>
  /** who is signed in to raea on this computer (host/auth.ts), for the avatar's menu on this computer's workspace */
  account?: () => Promise<{ email: string; login: string } | null>
  /** the raea account's plan on this computer (host/billing.ts): Enterprise's (kind "org") is offered cloud workspaces */
  plan?: () => Promise<{ plan: string; kind: string } | null>
  /** the signed-in plan's billing status as the host has it (/host/billing status: included, usage, the checks pool,
   *  the spending limit), for Settings' hero rings; null signed out or unreadable */
  billing?: () => Promise<Record<string, unknown> | null>
  newLocal?: () => Promise<string>
  edit?: (f: { src: string; name: string; kind: string }) => Promise<void>
  /** a picture's or a video's doors (board-simple media.js): how is reveal, export, copy, share or where */
  media?: (b: { how: string; url?: string; name?: string; x?: number; y?: number }) => Promise<{ manager?: string; file?: string; cancelled?: boolean; shown?: boolean }>
  reviewLink?: (f: { link: string; title: string; project?: string }) => Promise<unknown>
  /** a project's review link's comments, as raea-api keeps them (the newest live link made for it here); none without one */
  linkComments?: (f: { project: string }) => Promise<{ comments: unknown[] }>
  /** every review link and post of the raea account signed in here, for the Publish page; `why` says what couldn't be read */
  published?: () => Promise<{ links: Record<string, unknown>[]; posts: Record<string, unknown>[]; why: { links?: string; posts?: string } }>
  /** whether the open workspace is one on this computer */
  onThisComputer?: () => boolean
  /** one of this computer's own answers (HOST_ROUTES): what the Mac keeps that raea cloud doesn't, such as its
   *  fingerprints */
  host?: (route: string, body?: unknown) => Promise<unknown>
  open?: (id: string) => void
  /** the open workspace's API, read (raea.app's own pages) */
  get?: (path: string) => Promise<unknown>
  /** a workspace's file brought under the feed's media folder: its path there */
  local?: (src: string, name: string) => Promise<string>
  /** a project `raea show` made on this Mac: its item as its session posted it, or null */
  shown?: (project: string) => Promise<ShownItem | null>
  /** that item's own view, in the review's stage (its unmount), or over the window */
  showIn?: (item: ShownItem, el: Element) => () => void
  openShown?: (item: ShownItem) => void
}
type ShownItem = Parameters<typeof openShown>[0]

const API = "https://api.raea.cloud"
// a headless check's build bakes a staff key in (v3/check.sh); a shipped build has none
declare const __V3_TEST_KEY__: string
const testKey = (typeof __V3_TEST_KEY__ === "string" && __V3_TEST_KEY__) || ""

/** the host's cloud routes (host/cloud.ts): its /host/* reach the feed's host (RAEA_PAGE_HOST) */
async function host<T>(b: Record<string, unknown>): Promise<T> {
  const r = await fetch("/host/cloud", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })
  if (!r.ok) throw new Error((await r.text().catch(() => "")) || `the host answered ${r.status}`)
  return (await r.json()) as T
}

const sessions: Record<string, string> = {}
/** the Mac's own workspaces (host/local-cloud: raea cloud's Worker run on this Mac): "mac", and "mac-<id>" for more */
const isLocal = (id: string | null | undefined) => id === "mac" || !!id?.startsWith("mac-")
const LOCAL_API = "/host/local"
/** a local project's review link's item on raea-api: one per project and workspace, so the next cut is the link's next
 *  version (R4d) and its comments can be asked for again (linkComments) */
const linkItem = (project: string) => `local:${open()}:${project}`.slice(0, 200)
/** this Mac's workspaces, "This Mac" until the host lists them (ready) */
const locals: Workspace[] = [{ id: "mac", name: "This Mac", where: "local" }]
/** the open workspace: the one last picked while it's still here, else a signed-in cloud one, else the Mac's */
const open = () => {
  const want = localStorage.getItem("board-ws") || ""
  // (a headless check's build has its key, not a session, for the cloud workspace it opens)
  return sessions[want] || isLocal(want) || (testKey && want) ? want : Object.keys(sessions)[0] || "mac"
}

// a local workspace's requests go to this Mac's host, which runs raea cloud's Worker for it (host/local-cloud/serve.ts:
// it adds the key); a cloud workspace's go to raea cloud as they are. Which one, by the request's x-raea-workspace, else
// the open workspace. The dashboard's API base stays raea cloud's: its modules read it once.
const pageFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
  if (u.startsWith(`${API}/`)) {
    const hs = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    const ws = hs.get("x-raea-workspace") ?? open()
    if (isLocal(ws)) {
      hs.set("x-raea-workspace", ws)
      hs.delete("authorization")
      return pageFetch(LOCAL_API + u.slice(API.length), { ...init, method: init?.method ?? (input instanceof Request ? input.method : "GET"), headers: hs, credentials: "omit" })
    }
  }
  return pageFetch(input, init)
}) as typeof fetch

/** sign in with the browser: raea cloud's link page, then wait for the workspace to arrive here */
async function signIn(): Promise<string | null> {
  const before = new Set(Object.keys(sessions))
  const { url } = await host<{ url: string }>({ op: "start" })
  await openLink(url)
  for (let i = 0; i < 300; i++) {
    await new Promise((ok) => setTimeout(ok, 2000))
    const { sessions: now } = await host<{ sessions: Record<string, string> }>({ op: "sessions" }).catch(() => ({ sessions: {} as Record<string, string> }))
    const added = Object.keys(now).find((id) => !before.has(id))
    Object.assign(sessions, now)
    if (added) return added
  }
  return null
}

/** the agent this Mac's projects run on is the one picked in Settings (chatOn): the host registers it on the box
 *  (local-cloud/serve.ts /host/local-agent), told once per change */
let toldAgent = ""
function tellAgent(id: string | undefined) {
  if (!id || id === toldAgent) return
  toldAgent = id
  void fetch("/host/local-agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) })
    .then(async (r) => (r.ok ? undefined : console.error(`raea: ${id} can't run this Mac's projects:`, await r.text())))
    .catch(() => (toldAgent = ""))
}

/** the host's routes the dashboard may ask (POST /host/<route>, JSON both ways); any other is refused here */
const HOST_ROUTES = new Set(["fingerprint", "outside"])
async function hostAsk(route: string, body?: unknown): Promise<unknown> {
  if (!HOST_ROUTES.has(route)) throw new Error(`the dashboard can't ask the host for ${route}`)
  const r = await fetch(`/host/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })
  const t = await r.text()
  if (!r.ok) throw new Error((() => { try { return (JSON.parse(t) as { error?: string }).error ?? t } catch { return t } })() || `${route}: ${r.status}`)
  return t ? JSON.parse(t) : null
}

;(globalThis as { raeaDesktop?: Desk }).raeaDesktop = {
  host: hostAsk,
  settingsSaved: (s) => (tellAgent(s.chatOn), pickScheme(s.scheme)),
  // onboarding, v2's (src/onboarding), once the dashboard is up (entry.ts); a check's window (a test key) is left as the
  // dashboard draws it unless it asks for onboarding (#/welcome)
  welcome: () => void ((!testKey || location.hash === "#/welcome") && onboarding()),
  updates: () => void (!testKey && updates()),
  api: API,
  // a local workspace's key is the host's (it adds it): "Bearer" here only tells the dashboard not to look for a session
  auth: () => (isLocal(open()) ? "Bearer local" : testKey ? `Bearer ${testKey}` : sessions[open()] ? `Session ${sessions[open()]}` : ""),
  renew: (sealed) => {
    const ws = open()
    if (!ws || sessions[ws] === sealed) return
    sessions[ws] = sealed
    void host({ op: "renew", workspace: ws, session: sealed }).catch(() => {})
  },
  workspaces: () => [...Object.keys(sessions).map((id) => ({ id, name: id, where: "cloud" as const })), ...locals],
  // a new workspace on this Mac (the dropdown switches to it): named so it can be told apart, renamed in its settings
  newLocal: async () => {
    const taken = new Set(locals.map((w) => w.name))
    let name = "New workspace"
    for (let n = 2; taken.has(name); n++) name = `New workspace ${n}`
    const r = await fetch(`${LOCAL_API}/v1/workspaces`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })
    const w = (await r.json()) as { id?: string; name?: string; error?: { message?: string } }
    if (!r.ok || !w.id) throw new Error(w.error?.message ?? `this Mac couldn't make a workspace (${r.status})`)
    locals.push({ id: w.id, name: w.name ?? name, where: "local" })
    return w.id
  },
  signIn,
  // raea.app's own pages in the rail: Publishing, Connections, the app's Settings (places.tsx)
  mount: mountPlace,
  // a review's file in raea.app's editors: the host puts it where they read (/media/<path>), then the item view opens
  edit: async ({ src, name, kind }) => {
    const { path } = await host<{ path: string }>({ op: "editable", url: src, name })
    openItem({ path, name, kind })
  },
  // a picture's or a video's doors on a right-click or the open file's Export (board-simple media.js; 11-29, Shane: "for
  // all apps theres no share export or right click export for videos when open anymore"): shown in the file manager,
  // exported through the save dialog, or copied, by the link it plays from (host/media-file.ts; a cloud file is
  // downloaded once). Share shows it selected in the file manager, to share from there, and says so (shown): the shell
  // has no share sheet yet (src-tauri native.rs app.share reveals too)
  media: async ({ how, url, name }) => {
    const ask = async (h: string) => {
      const r = await fetch("/host/media-file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, how: h, name }) })
      // the host answers JSON, or why not as plain words (server.ts reply)
      const t = await r.text()
      if (!r.ok) throw new Error(t || `this computer answered ${r.status}`)
      return JSON.parse(t) as { file?: string; manager?: string; cancelled?: boolean }
    }
    if (how !== "share") return ask(how)
    return { ...(await ask("reveal")), shown: true }
  },
  // a review link anyone can open for a file a workspace on this computer delivered (its own links open only here):
  // the host puts the file on one of raea's review links (host/local-cloud/serve.ts, share.ts). Answers the link
  // ({url}), or why not ({plan_required | signed_out, message}), which the dashboard shows as the plan's card
  reviewLink: async ({ link, title, project }: { link: string; title: string; project?: string }) => {
    const r = await fetch(`${LOCAL_API}-review`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ link, title, item: project ? linkItem(project) : undefined }) })
    const j = (await r.json().catch(() => ({}))) as { error?: string }
    if (!r.ok) throw new Error(j.error ?? `this computer answered ${r.status}`)
    return j
  },
  // what clients write on the project's link comes back to its review (docs/review.feature R4c; board-simple linknotes.js)
  linkComments: async ({ project }: { project: string }) => {
    const share = async <T,>(b: Record<string, unknown>) => {
      const r = await fetch("/host/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })
      if (!r.ok) throw new Error(`this computer answered ${r.status}`)
      return (await r.json()) as T
    }
    const { links } = await share<{ links?: { id: string; state?: string }[] }>({ op: "links", item: linkItem(project) })
    const live = (links ?? []).find((l) => l.state === "live")
    if (!live) return { comments: [] }
    const full = await share<{ comments?: unknown[] }>({ op: "link", id: live.id })
    return { comments: full.comments ?? [] }
  },
  // the Publish page (board-simple publish.js; 11-27, Shane): every review link and every post, through the host, which
  // holds the device token. Links someone has looked at or commented on come with who (their names), for faces
  published: async () => {
    const host = async <T,>(path: string, b: Record<string, unknown>) => {
      const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })
      const j = (await r.json().catch(() => ({}))) as T & { error?: string }
      if (!r.ok) throw new Error(j.error ?? `this computer answered ${r.status}`)
      return j
    }
    const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
    const [links, posts] = await Promise.all([
      host<{ links?: Record<string, unknown>[] }>("/host/share", { op: "links" }).then((j) => ({ list: j.links ?? [] }), (e) => ({ list: [], why: why(e) })),
      host<{ posts?: Record<string, unknown>[] }>("/host/publish", { op: "posts" }).then((j) => ({ list: j.posts ?? [] }), (e) => ({ list: [], why: why(e) })),
    ])
    const busy = links.list.filter((l) => l.state === "live" && ((l.views as number) > 0 || (l.comments_count as number) > 0)).slice(0, 12)
    await Promise.all(busy.map(async (l) => {
      const full = await host<{ viewers?: { name: string | null }[]; comments?: { name?: string; guest?: boolean }[] }>("/host/share", { op: "link", id: l.id }).catch(() => null)
      if (!full) return
      const names = [...(full.comments ?? []).filter((c) => c.guest !== false).map((c) => c.name), ...(full.viewers ?? []).map((v) => v.name)]
      l.people = [...new Set(names.filter((n): n is string => !!n && !!n.trim()).map((n) => n.trim()))].slice(0, 6)
    }))
    return { links: links.list, posts: posts.list, why: { links: "why" in links ? links.why : undefined, posts: "why" in posts ? posts.why : undefined } }
  },
  onThisComputer: () => isLocal(open()),
  account: async () => {
    const r = await fetch("/host/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "status" }) })
    const s = (await r.json().catch(() => null)) as { state?: string; account?: { user?: { email: string; login: string } } } | null
    return s?.state === "signed-in" ? (s.account?.user ?? null) : null
  },
  plan: async () => {
    const r = await fetch("/host/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "status" }) }).catch(() => null)
    const s = (await r?.json().catch(() => null)) as { state?: string; account?: { plan: string; kind: string } } | null
    return s?.state === "ok" && s.account ? { plan: s.account.plan, kind: s.account.kind } : null
  },
  billing: async () => {
    const r = await fetch("/host/billing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "status" }) }).catch(() => null)
    const s = (await r?.json().catch(() => null)) as { state?: string } | null
    return s?.state === "ok" ? (s as Record<string, unknown>) : null
  },
  // the open workspace's API, for raea.app's own pages (Publishing's finished projects)
  get: async (path) => {
    const key = testKey ? `Bearer ${testKey}` : sessions[open()] ? `Session ${sessions[open()]}` : ""
    const r = await fetch(API + path, { headers: { "x-raea-workspace": open(), "x-requested-with": "raea-studio", ...(key && !isLocal(open()) ? { authorization: key } : {}) }, credentials: "omit" })
    if (!r.ok) throw new Error(`the workspace answered ${r.status}`)
    return r.json()
  },
  local: async (src, name) => (await host<{ path: string }>({ op: "editable", url: src, name })).path,
  shown: async (project) => {
    if (!isLocal(open())) return null
    const r = await fetch(`/host/local-shown?project=${encodeURIComponent(project)}`)
    return r.ok ? ((await r.json()) as { item: ShownItem | null }).item : null
  },
  showIn: mountShown,
  openShown: (item) => void openShown(item),
  // Sign out (the avatar's menu): this workspace's session forgotten; on to another one, or the first screen again.
  // This computer's own workspace has no session of its own: there, signing out is raea's account on this computer
  // (Settings → Account's Sign out, host/auth.ts), and onboarding shows the way in again (11-26, Shane: "make sure sign
  // in and sign out works": the menu's Sign out did nothing on the Mac's workspace)
  signOut: async (ws) => {
    if (isLocal(ws)) {
      const r = await fetch("/host/auth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "signout" }) })
      if (!r.ok) throw new Error(`couldn't sign out: ${(await r.text()) || r.status}`)
      window.dispatchEvent(new Event("raea:signed-out"))
      return null
    }
    await host({ op: "signout", workspace: ws }).catch(() => {})
    delete sessions[ws]
    return Object.keys(sessions)[0] ?? "mac"
  },
}

// the dashboard's page (its index.html body: the rail, the header, #view, the panel), before its modules run
document.body.innerHTML = BODY
// the Mac's title area: the rail clear of the traffic lights, and the rail and headers moving the window (chrome.ts)
/** the theme kept by Settings (src/settings/store.tsx) */
function savedScheme(): Pick | undefined {
  try {
    return (JSON.parse(localStorage.getItem("raea.settings") ?? "{}") as { scheme?: Pick }).scheme
  } catch {
    return undefined
  }
}
installChrome()
// light or dark: the one picked in Settings, the system's until then (scheme.ts)
installScheme(savedScheme())
installBadge()

// cloud videos in the window: its player opens files on this computer, not https links (runtime/js media_html.rs), so
// a video's https src is handed to the host, which downloads it once (host/cloud-media.ts; a local workspace's file link
// is its file already: local-cloud/serve.ts fileOf), and the element gets the
// file instead; one that was playing plays on. Set through src/setAttribute, or parsed from HTML (the grid's tiles).
// Only there: a browser engine (WebKit in raea.app on the Mac, WebView2 on Windows, WebKitGTK on Linux) plays an http
// link itself, and refuses a file:// src from a page served over http (MEDIA_ERR_SRC_NOT_SUPPORTED), so swapping it
// there broke every video it touched: a review's player said "This file didn't play here" on a file that streamed fine
// (11-26, Shane: "make sure that it actually plays"). raea's own window has no browser user agent.
type Media = HTMLMediaElement & { __cloud?: string }
/** a link the player can't open itself: a cloud file (https), or a local workspace's on this host (its /f/ links) */
const fetched = (v: string) => v.startsWith("https://") || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/f\//.test(v)
/** the page runs in a browser engine, whose player opens links */
const browserPlays = (ua = (globalThis as { navigator?: { userAgent?: string } }).navigator?.userAgent ?? "") => /AppleWebKit|Gecko\/|Firefox\//.test(ua)
const MP = browserPlays() ? undefined : (globalThis as { HTMLMediaElement?: { prototype: Media } }).HTMLMediaElement?.prototype
if (MP) {
  const set = MP.setAttribute
  const swap = (el: Media, url: string) => {
    el.__cloud = url
    void host<{ file: string }>({ op: "media", url })
      .then(({ file }) => {
        if (el.__cloud !== url) return
        const playing = !el.paused
        set.call(el, "src", `file://${file}`)
        // the window's decoder opens a source on load() (a browser runs its load algorithm on every src change): the
        // link it was given first failed, and a tile waits for its frame (review.js poster)
        el.load()
        if (playing) void el.play()
      })
      .catch(() => {})
  }
  // a grid's tiles (a video that neither plays itself nor has controls) get their file only while near the screen: the
  // window keeps a player for every video element it draws, and a review of 78 videos held 8.8 GB (11-23)
  type Tile = Media & { __lazy?: string }
  const tile = (el: Media) => !el.autoplay && !el.hasAttribute("autoplay") && !el.hasAttribute("controls")
  const near = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(
        (es) => {
          for (const e of es) {
            const el = e.target as Tile
            if (!el.__lazy) continue
            if (e.isIntersecting && el.__cloud !== el.__lazy) swap(el, el.__lazy)
            else if (!e.isIntersecting && el.__cloud && el.paused) {
              el.__cloud = undefined
              MP.removeAttribute.call(el, "src")
            }
          }
        },
        { rootMargin: "100% 0px" },
      )
    : undefined
  const lazy = (el: Tile, url: string) => {
    if (!near || !tile(el)) return swap(el, url)
    el.__lazy = url
    near.observe(el)
  }
  MP.setAttribute = function (this: Media, n: string, v: string) {
    if (String(n).toLowerCase() === "src") {
      if (fetched(String(v))) return lazy(this, String(v))
      this.__cloud = undefined
    }
    return set.call(this, n, v)
  }
  const scan = (root: ParentNode) => {
    for (const el of root.querySelectorAll<Media>("video[src^='http'], audio[src^='http']")) {
      const url = el.getAttribute("src")!
      if (el.__cloud === url || !fetched(url)) continue
      el.removeAttribute("src")
      lazy(el, url)
    }
  }
  new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1) scan(n.parentNode ?? (n as ParentNode)) }).observe(document.body, { childList: true, subtree: true })
}

/** the host's list of this Mac's workspaces, asked again while the host isn't answering yet (the window can open before
 *  the host listens: raea.app starts both at once) or its local cloud is still starting (a 502-504 from the window's
 *  relay); 60 tries, half a second apart */
async function listLocal(tries = 60): Promise<Response> {
  for (let i = 1; ; i++) {
    const r = await fetch(`${LOCAL_API}/v1/workspaces`).catch((e: unknown) => (i >= tries ? Promise.reject(e) : null))
    if (r && (r.status < 502 || r.status > 504 || i >= tries)) return r
    await new Promise((ok) => setTimeout(ok, 500))
  }
}

/** settles when the dashboard can start: the cloud workspaces this Mac is signed in to are known (host/cloud.ts), and the
 *  open one is picked (with none signed in, the Mac's own: a cloud one is added from the workspace dropdown) */
export const ready: Promise<void> = Promise.all([
  (testKey ? Promise.resolve() : host<{ sessions: Record<string, string> }>({ op: "sessions" }).then((r) => void Object.assign(sessions, r.sessions))).catch(() => {}),
  // this Mac's workspaces (the host's local cloud, with v2's moved in on its first start: local-cloud/migrate.ts)
  listLocal()
    .then((r) => (r.ok ? (r.json() as Promise<{ data?: { id: string; name: string }[] }>) : null))
    .then((j) => {
      if (j?.data?.length) locals.splice(0, locals.length, ...j.data.map((w) => ({ id: w.id, name: w.name, where: "local" as const })))
    })
    .catch(() => {}),
])
  .then(() => {
    if (!testKey || isLocal(localStorage.getItem("board-ws"))) localStorage.setItem("board-ws", open())
    // the agent picked before this start (Settings keeps it in the page's storage)
    try {
      tellAgent((JSON.parse(localStorage.getItem("raea.settings") ?? "{}") as { chatOn?: string }).chatOn)
    } catch {
      // no settings saved yet: Claude Code, the host's default
    }
  })

// headless checks (v3/check.sh): open at a route, and mark the page once what it waits for has drawn (the window's ui
// tool lists data-testid elements). Empty in a shipped build.
declare const __V3_TEST_HASH__: string
declare const __V3_TEST_READY__: string
if (typeof __V3_TEST_HASH__ === "string" && __V3_TEST_HASH__) location.hash = __V3_TEST_HASH__
// V3_TEST_OPEN={"path","name","kind"}: a file of the feed's media opened in the editor, as a review's Open in raea does
declare const __V3_TEST_OPEN__: string
if (typeof __V3_TEST_OPEN__ === "string" && __V3_TEST_OPEN__) setTimeout(() => openItem(JSON.parse(__V3_TEST_OPEN__)), 1500)
if (typeof __V3_TEST_READY__ === "string" && __V3_TEST_READY__) {
  // the page's errors, readable through the window's ui tool (it lists data-testid values): v3-error:<message>
  const note = (m: unknown) => {
    const e = document.createElement("i")
    e.setAttribute("data-testid", `v3-error:${String(m).replace(/\s+/g, " ").slice(0, 240)}`)
    e.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px"
    document.body.appendChild(e)
  }
  addEventListener("error", (e) => note((e as ErrorEvent).error?.stack ?? (e as ErrorEvent).message))
  addEventListener("unhandledrejection", (e) => note((e as PromiseRejectionEvent).reason?.stack ?? (e as PromiseRejectionEvent).reason))
  const ce = console.error.bind(console)
  console.error = (...a: unknown[]) => { note(a.map((x) => (x instanceof Error ? x.stack : x)).join(" ")); ce(...a) }
  // fetches still waiting, as v3-fetch:<method> <host+path> (gone once answered)
  const realFetch = globalThis.fetch.bind(globalThis)
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input instanceof Request ? input.url : input)
    const e = document.createElement("i")
    e.setAttribute("data-testid", `v3-fetch:${init?.method ?? "GET"} ${u.replace(/^https?:\/\//, "").split("?")[0].slice(0, 160)}`)
    e.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px"
    document.body.appendChild(e)
    return realFetch(input, init).finally(() => e.remove())
  }) as typeof fetch
  // V3_CLICK="sel": the first element it matches clicked once, when it draws (a button a check can't reach by name).
  // Steps in order, split by " >> ", each done once its element draws: "sel" clicks it, "drag sel x1,y1 x2,y2" drags
  // across it (fractions of its box, as pointer events), "fill sel=text" types into a field, "press sel" clicks as a mouse
  declare const __V3_CLICK__: string
  if (typeof __V3_CLICK__ === "string" && __V3_CLICK__) {
    const steps = __V3_CLICK__.split(" >> ")
    const pointer = (el: Element, type: string, x: number, y: number) =>
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y }))
    const run = (step: string): boolean => {
      const drag = /^drag (.+) ([\d.]+),([\d.]+) ([\d.]+),([\d.]+)$/.exec(step)
      if (drag) {
        const el = document.querySelector(drag[1])
        if (!el) return false
        const r = el.getBoundingClientRect()
        const at = (fx: string, fy: string) => [r.left + r.width * Number(fx), r.top + r.height * Number(fy)] as const
        const [x1, y1] = at(drag[2], drag[3]), [x2, y2] = at(drag[4], drag[5])
        // pointer capture needs a pointer the browser knows; a synthetic one may be refused, which a drag survives
        const cap = (el as HTMLElement).setPointerCapture
        ;(el as HTMLElement).setPointerCapture = function (id: number) { try { cap.call(this, id) } catch {} }
        pointer(el, "pointerdown", x1, y1)
        for (let i = 1; i <= 4; i++) pointer(el, "pointermove", x1 + ((x2 - x1) * i) / 4, y1 + ((y2 - y1) * i) / 4)
        pointer(el, "pointerup", x2, y2)
        return true
      }
      const fill = /^fill ([^=]+)=(.*)$/.exec(step)
      if (fill) {
        const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(fill[1])
        if (!el) return false
        el.value = fill[2]
        el.dispatchEvent(new Event("input", { bubbles: true }))
        return true
      }
      // "wait sel": nothing done, the next step waits until it draws (a page's data in, its handlers wired)
      if (step.startsWith("wait ")) return !!document.querySelector(step.slice(5))
      // "scroll sel": its scrolling box moved so it's at the top (raea's window has no scrollIntoView)
      if (step.startsWith("scroll ")) {
        const el = document.querySelector(step.slice(7))
        if (!el) return false
        for (let p = el.parentElement; p; p = p.parentElement) {
          if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) {
            p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 16
            return true
          }
        }
        // the document scrolls
        window.scrollBy(0, el.getBoundingClientRect().top - 16)
        return true
      }
      // "submit sel": the form the element is in, submitted as its submit button would (a synthetic click on one doesn't
      // submit in raea's window)
      if (step.startsWith("submit ")) {
        const f = document.querySelector(step.slice(7))?.closest("form")
        if (!f) return false
        f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
        return true
      }
      // "press sel": a mouse's click (detail 1), for what opens on a pointer's click and not a keyboard's (ui.js dropdown)
      const press = /^press (.+)$/.exec(step)
      const el = document.querySelector<HTMLElement>(press ? press[1] : step)
      if (!el) return false
      if (press) el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, detail: 1, view: window }))
      else el.click()
      return true
    }
    let n = 0
    const tick = setInterval(() => {
      if (n < steps.length && run(steps[n])) n++
      if (n >= steps.length) clearInterval(tick)
    }, 250)
  }
  // V3_PROBE="sel1|sel2": how many of each, as v3-probe:<sel>=<n> (kept current)
  declare const __V3_PROBE__: string
  const probes = typeof __V3_PROBE__ === "string" && __V3_PROBE__ ? __V3_PROBE__.split("|") : []
  if (probes.length) setInterval(() => {
    document.querySelectorAll("[data-v3-probe]").forEach((e) => e.remove())
    for (const sel of probes) {
      const e = document.createElement("i")
      e.setAttribute("data-v3-probe", "")
      let n = -1
      try { n = document.querySelectorAll(sel).length } catch {}
      e.setAttribute("data-testid", `v3-probe:${sel}=${n}`)
      e.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px"
      document.body.appendChild(e)
    }
  }, 1000)
  const tick = setInterval(() => {
    if (!document.querySelector(__V3_TEST_READY__)) return
    clearInterval(tick)
    const m = document.createElement("i")
    m.setAttribute("data-testid", "v3-ready")
    m.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px"
    document.body.appendChild(m)
  }, 250)
}
