import { API } from "./auth.ts"
import { store } from "./keep.ts"
import { dropPick, keepPicks, picks, resolve, type Source } from "./publish-source.ts"
import { markReady, readies, unready } from "./publish-ready.ts"
import { osWords } from "../src/lib/machine.ts"
import { milestone, track } from "./telemetry.ts"

// Publishing (raea docs/publish.md): the Publish page's and Settings → Connections' side of raea-api, asked with this
// machine's device token so the page never holds it. POST /host/publish {op, ...}:
//   connections               -> {connections, providers}   the accounts connected, and every network raea knows
//   connect {provider, handle?} -> {url}   open it in the browser to connect (Bluesky names its handle first)
//   remove {id}               -> {}        revoked at the network, and removed
//   channels {id}             -> {channels}  a Slack connection's channels, for its channel field
//   creator {id}              -> {creator}   the account a post goes to and what it allows now (TikTok's creator_info)
//   networks                  -> {networks}  each network's limits: duration, size, caption, aspects, fields
//   post {source | media, item?, caption, at?, targets} -> {post}  the video (a feed render, a library file or a Drive
//                             file: publish-source.ts) kept in storage, then posted now or at `at`
//   posts                     -> {posts}   newest first, with their targets
//   range {from, to}          -> {posts}   the ones going out in that range
//   move {id, at?, caption?}  -> {post}    moved or reworded before it goes
//   pick {id}                 -> {url, state}  a Drive connection's picker, to open in the browser
//   picked {id, state}        -> {files: null | [...]}  what was picked there, kept on this machine
//   drives                    -> {files}   the Drive picks kept here;  forget {file} drops one
//   readies                   -> {ready}   content marked ready to publish (publish-ready.ts); never posts
//   ready {ready}             -> {ready}   mark it (video, targets, captions, checks);  unready {key} unmarks
//   get {id}                  -> {post}
//   stats {ids}               -> {stats: {target: {views?, likes?, comments?, shares?} | null}}  how each published
//                             destination of those posts is doing (raea-api reads the networks, cached ten minutes)
//   media {sha}               -> {url, size}  a presigned URL for a post's video in storage, to watch it here
//   cancel {id} / retry {id, target} -> {post}
// A refusal comes back as raea-api's message. Nothing here posts on its own: `post` runs only when a person presses
// Publish on the page (agents draft with post_draft; a draft is only ever a prefilled page).

type Token = () => Promise<string | null>

export function publishing(token: Token) {
  async function call<T = Record<string, unknown>>(method: string, route: string, body?: unknown): Promise<T> {
    const t = await token()
    if (!t) throw new Error("Sign in to raea first (Settings → Account).")
    const host = new URL(API()).host
    const r = await fetch(`${API()}${route}`, {
      method,
      headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null)
    if (!r) throw new Error(osWords(`Can't reach ${host}. Check this Mac's connection and try again.`))
    const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string }
    if (r.status === 404 && j.error === undefined) throw new Error("Publishing isn't available on raea's service yet.")
    if (!r.ok) throw new Error(j.message ?? j.error ?? `${host} refused the request (${r.status}).`)
    return j as T
  }
  const id = (v: unknown) => {
    if (typeof v !== "string" || !/^[\w-]+$/.test(v)) throw new Error("Which one? An id is needed.")
    return encodeURIComponent(v)
  }

  return {
    async ask(b: Record<string, unknown>) {
      switch (b.op) {
        case "connections":
          return call("GET", "/v1/connections")
        case "connect":
          return call("POST", `/v1/connections/${id(b.provider)}/start`, typeof b.handle === "string" ? { handle: b.handle } : {})
        case "remove":
          return call("DELETE", `/v1/connections/${id(b.id)}`)
        case "channels":
          return call("GET", `/v1/connections/${id(b.id)}/channels`)
        case "creator":
          return call("GET", `/v1/connections/${id(b.id)}/creator`)
        case "networks":
          return call("GET", "/v1/publish/networks")
        case "posts":
          return call("GET", "/v1/posts")
        case "range":
          return call("GET", `/v1/posts?from=${Number(b.from)}&to=${Number(b.to)}`)
        case "move":
          return call("PATCH", `/v1/posts/${id(b.id)}`, { at: b.at, caption: b.caption })
        case "pick":
          return call("POST", `/v1/connections/${id(b.id)}/pick`)
        case "picked": {
          const r = await call<{ files: { id: string; name: string; mimeType: string; size: number | null }[] | null }>("GET", `/v1/connections/${id(b.id)}/picks/${id(b.state)}`)
          if (r.files) keepPicks(String(b.id), r.files)
          return r
        }
        case "drives":
          return { files: picks() }
        case "forget":
          return { files: dropPick(String(b.file)) }
        case "readies":
          return { ready: readies() }
        case "ready":
          return { ready: markReady(b.ready) }
        case "unready":
          return { ready: unready(String(b.key)) }
        case "get":
          return call("GET", `/v1/posts/${id(b.id)}`)
        case "stats": {
          const ids = (Array.isArray(b.ids) ? b.ids : []).map(id).slice(0, 50)
          return ids.length ? call("GET", `/v1/posts/stats?ids=${ids.join(",")}`) : { stats: {} }
        }
        case "media":
          // a presigned URL for a post's video in the user's storage, to watch it on the Publish page
          if (typeof b.sha !== "string" || !/^[0-9a-f]{64}$/.test(b.sha)) throw new Error("Which video? A sha256 is needed.")
          return call("GET", `/v1/storage/blobs/${b.sha}`)
        case "cancel":
          await call("DELETE", `/v1/posts/${id(b.id)}`)
          return call("GET", `/v1/posts/${id(b.id)}`)
        case "retry":
          await call("POST", `/v1/posts/${id(b.id)}/targets/${id(b.target)}/retry`)
          return call("GET", `/v1/posts/${id(b.id)}`)
        case "post": {
          const t = await token()
          if (!t) throw new Error("Sign in to raea first (Settings → Account).")
          const source = (b.source ?? (typeof b.media === "string" ? { path: b.media } : {})) as Source
          const { file, done } = await resolve(source, token)
          const sha = await store(API(), t, file, "publish")
            .catch((e: Error) => {
              throw new Error(`Couldn't keep the video in your storage: ${e.message}`)
            })
            .finally(done)
          const posted = await call("POST", "/v1/posts", { media: sha, type: "video/mp4", item: b.item, caption: b.caption ?? "", at: b.at, targets: b.targets })
          // usage statistics (docs/telemetry.feature TM4): how many places, scheduled or not; the milestone once
          track("publish", { targets: Array.isArray(b.targets) ? b.targets.length : 0, scheduled: !!b.at })
          milestone("first_publish")
          return posted
        }
        default:
          throw new Error(`no publish op ${String(b.op)}`)
      }
    },
  }
}
