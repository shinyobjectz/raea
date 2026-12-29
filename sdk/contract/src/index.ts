// The one contract raea's UI is served through (plan: "one contract, a transport per base"). The dashboard
// (apps/dashboard) asks only this; each base answers it with its transport: the web's is fetch to raea cloud's Worker
// (apps/dashboard base.js), the desktop's the app's (apps/app v3/desktop.ts: a workspace on this computer goes to its
// local Worker, a cloud one to raea cloud). A capability a base has no route for is hidden (zoo/routes.json).
// Its routes are api.ts's (every route the dashboard calls, grouped by capability); the zoo's capabilities by target
// are generated from zoo/routes.json (gen.ts): bun sdk/contract/gen.ts after a change to either
import { ROUTES } from "./routes.gen.ts"
import { ROWS, type Method, type Row } from "./api.ts"
import { routeOf } from "./match.js"
export type { Call } from "./routes.gen.ts"
export { API, ERRORS, ROWS } from "./api.ts"
export type { Events, Group, Json, List, Method, Query, RequestOf, ResponseOf, RouteKey, Row, Shape, Spec, Upload } from "./api.ts"

/** the contract's route a request is (its method, and its URL's path: origin and query aside), or null: a base sends
 *  nothing the contract doesn't hold (apps/dashboard transport.js, apps/app v3/desktop.ts) */
export const listed = (method: Method | string | undefined, url: string): Row | null => routeOf(ROWS, method, url)

/** where a capability is answered: raea cloud, or the desktop on one system (the zoo's targets) */
export type Target = "cloud" | "mac" | "windows" | "linux"
/** a capability the zoo routes (zoo/capabilities.tsv) */
export type Capability = keyof typeof ROUTES
export type Route = { keys: readonly string[]; calls: readonly string[]; targets: readonly Target[] }
export const routes: Record<Capability, Route> = ROUTES

/** whether a target answers a capability (one of its zoo keys ships there) */
export const answers = (capability: Capability, target: Target): boolean => routes[capability].targets.includes(target)
/** the capabilities a target answers (the web page's has() reads the cloud's from its page: apps/dashboard capabilities.ts) */
export const capabilities = (target: Target): Capability[] => (Object.keys(routes) as Capability[]).filter((c) => answers(c, target))

/** an API call's options: fetch's, and the workspace it's for (else the open one) */
export type ApiInit = RequestInit & { ws?: string }
/** the API, by path ("/v1/projects"): its JSON answer, or an ApiError */
export type Api = (path: string, init?: ApiInit) => Promise<any>

/** the API's refusal: its HTTP status and its error's code, so a caller can tell an expired connection from a failure */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null = null) {
    super(message)
    this.name = "ApiError"
  }
  /** from a response's status and its JSON body ({error: {message, code}}) */
  static from(status: number, body: unknown): ApiError {
    const e = (body as { error?: { message?: string; code?: string } } | null)?.error
    return new ApiError(e?.message || `${status}`, status, e?.code ?? null)
  }
}

export type Workspace = { id: string; name: string; where: "cloud" | "local" }

/** the desktop's side (globalThis.raeaDesktop), set by the app before the dashboard runs: where the open workspace's API
 *  is, how its requests are signed in, and the pages and calls only the desktop has. `Shown` is a project `raea show`
 *  made on this computer (apps/app v3/places.tsx). */
export type Desktop<Shown = unknown> = {
  /** the app's settings were saved (apps/app src/settings/store.tsx): the agent picked there runs this computer's projects,
   *  on the model picked for it (by its provider's id) */
  settingsSaved?: (s: { chatOn?: string; model?: string; scheme?: unknown }) => void
  welcome?: () => void
  updates?: () => void
  api: string
  /** the desktop's transport: fetch, with a request to the API for a workspace on this computer sent to its local Worker */
  fetch?: typeof fetch
  auth: () => string
  renew: (sealed: string) => void
  mount: (name: string, el: Element) => (() => void) | undefined
  workspaces: () => Workspace[]
  signIn: () => Promise<string | null>
  signOut: (ws: string) => Promise<string | null>
  /** whether the open workspace's base answers a capability (zoo/routes.json: cloud's, or this computer's system's) */
  has?: (capability: Capability) => boolean
  /** who is signed in to raea on this computer, for the avatar's menu on this computer's workspace */
  account?: () => Promise<{ email: string; login: string } | null>
  /** the raea account's plan on this computer: Enterprise's (kind "org") is offered cloud workspaces */
  plan?: () => Promise<{ plan: string; kind: string } | null>
  /** the signed-in plan's billing status as the host has it, for Settings' hero rings; null signed out or unreadable */
  billing?: () => Promise<Record<string, unknown> | null>
  newLocal?: () => Promise<string>
  edit?: (f: { src: string; name: string; kind: string }) => Promise<void>
  /** a picture's or a video's doors (apps/dashboard media.js): how is reveal, export, copy, share or where */
  media?: (b: { how: string; url?: string; name?: string; x?: number; y?: number }) => Promise<{ manager?: string; file?: string; cancelled?: boolean; shown?: boolean }>
  reviewLink?: (f: { link: string; title: string; project?: string }) => Promise<unknown>
  /** a project's review link's comments (the newest live link made for it here); none without one */
  linkComments?: (f: { project: string }) => Promise<{ comments: unknown[] }>
  /** every review link and post of the raea account signed in here, for the Publish page; `why` says what couldn't be read */
  published?: () => Promise<{ links: Record<string, unknown>[]; posts: Record<string, unknown>[]; why: { links?: string; posts?: string } }>
  /** whether the open workspace is one on this computer */
  onThisComputer?: () => boolean
  /** one of this computer's own answers (the app's HOST_ROUTES): what it keeps that raea cloud doesn't */
  host?: (route: string, body?: unknown) => Promise<unknown>
  open?: (id: string) => void
  /** the open workspace's API, read (the app's own pages) */
  get?: (path: string) => Promise<unknown>
  /** a workspace's file brought under the feed's media folder: its path there */
  local?: (src: string, name: string) => Promise<string>
  /** a project `raea show` made on this computer: its item as its session posted it, or null */
  shown?: (project: string) => Promise<Shown | null>
  /** that item's own view, in the review's stage (its unmount), or over the window */
  showIn?: (item: Shown, el: Element) => () => void
  openShown?: (item: Shown) => void
}
