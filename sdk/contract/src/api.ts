// The workspace API the UI is served through: every route apps/dashboard calls, grouped by capability, each with its
// method and path, what it answers (its shape and its request and response types) and the error codes a caller acts
// on. The one list: the dashboard's transport refuses a route it doesn't hold (transport.js, by contract.js, which
// gen.ts writes from this), its gate refuses a path it doesn't hold (apps/dashboard/test/contract.test.ts), the desktop
// sends nothing else (apps/app v3/desktop.ts), and a base answers each (suite.ts; the cloud's Worker runs it).
// A group named for a zoo capability (zoo/routes.json: footage, narrate, search, check, swipe, revise, voice) holds only
// routes under that capability's calls, so has() hides them where the zoo has no model for it.
// One route a line, as semver.ts reads them: removing or changing one needs a major version in package.json (the
// contract-semver gate fails without it); adding one is a minor, by hand. A :name is one path segment.

/** a JSON object, as the API answers one (its fields are the route's to say; a route with a type of its own names it) */
export type Json = { [key: string]: unknown }
/** a list: its rows in data */
export type List<T = Json> = { object?: "list"; data: T[]; has_more?: boolean; next?: string | null }
/** a GET's query */
export type Query = Record<string, string | number | boolean | undefined> | void
/** what an upload sends: the file itself */
export type Upload = Blob | ArrayBuffer | FormData
/** a server-sent event stream (text/event-stream) */
export type Events = ReadableStream<Uint8Array>

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
/** what a route answers: JSON, a JSON list ({data: [...]}), server-sent events, or bytes (a picture, a file) */
export type Shape = "json" | "list" | "stream" | "bytes"
/** a route: what it answers and the error codes it names; its request and response are types only */
export type Spec<Req = unknown, Res = unknown> = { readonly shape: Shape; readonly errors: readonly string[]; readonly types?: { req: Req; res: Res } }

const spec = <Req, Res>(shape: Shape, errors: string[]) => ({ shape, errors }) as Spec<Req, Res>
const json = <Res = Json, Req = Json>(...errors: string[]) => spec<Req, Res>("json", errors)
const get = <Res = Json>(...errors: string[]) => spec<Query, Res>("json", errors)
const list = <T = Json>(...errors: string[]) => spec<Query, List<T>>("list", errors)
const stream = <Req = Json>(...errors: string[]) => spec<Req, Events>("stream", errors)
const bytes = <Req = Query>(...errors: string[]) => spec<Req, Blob>("bytes", errors)
const upload = <Res = Json>(...errors: string[]) => spec<Upload, Res>("json", errors)

/** codes any route may answer that the UI acts on: a plan that doesn't include it, a month's amount used up
 *  (…_spent, storage_full), a sign-in that ran out; and no_route, a base's answer to a route it doesn't serve */
export const ERRORS = ["plan_required", "voice_spent", "storage_full", "session_expired", "no_route"] as const

export const API = {
  auth: {
    "GET /auth/session": get<{ email?: string; workspace?: { id: string; name: string } }>(),
    "POST /auth/logout": json(),
    "POST /auth/app/hand": json<{ session?: string }>(),
  },
  admin: {
    "GET /v1/admin/overview": get(),
    "GET /v1/admin/evals": get(),
    "POST /v1/admin/clients": json(),
  },
  workspaces: {
    "GET /v1/workspaces": list(),
    "POST /v1/workspaces": json(),
    "PATCH /v1/workspaces/:workspace": json(),
    "DELETE /v1/workspaces/:workspace": json(),
    "POST /v1/workspaces/:workspace/key": json(),
    "GET /v1/workspaces/:workspace/logo": bytes(),
    "PUT /v1/workspaces/:workspace/logo": upload(),
    "DELETE /v1/workspaces/:workspace/logo": json(),
    "POST /v1/workspaces/:workspace/logo/find": json(),
  },
  me: {
    "GET /v1/me": get(),
    "PATCH /v1/me": json(),
    "GET /v1/me/picture": bytes(),
    "PUT /v1/me/picture": upload(),
    "DELETE /v1/me/picture": json(),
  },
  settings: {
    "GET /v1/settings": get(),
    "PATCH /v1/settings": json(),
    "POST /v1/settings/pause": json(),
    "POST /v1/settings/resume": json(),
    "GET /v1/settings/method": get(),
    "GET /v1/settings/method/versions": list(),
    "GET /v1/settings/usage": get(),
    "GET /v1/settings/people": list(),
    "POST /v1/settings/people": json(),
    "PATCH /v1/settings/people/:person": json(),
    "DELETE /v1/settings/people/:person": json(),
    "POST /v1/settings/people/:person/resend": json(),
    "GET /v1/settings/models": get(),
    "POST /v1/settings/models": json(),
    "PATCH /v1/settings/models/:model": json(),
    "DELETE /v1/settings/models/:model": json(),
    "POST /v1/settings/models/:model/check": json(),
    "POST /v1/settings/models/claude/links": json(),
    "POST /v1/settings/models/:vendor/sign-in": json(),
    "POST /v1/settings/models/:vendor/sign-in/:attempt": json(),
  },
  agents: {
    "GET /v1/agents": list(),
    "POST /v1/agents": json(),
    "GET /v1/agents/:agent": get(),
    "PATCH /v1/agents/:agent": json(),
    "DELETE /v1/agents/:agent": json(),
    "POST /v1/agents/:agent/duplicate": json(),
    "POST /v1/agents/:agent/triggers": json(),
    "GET /v1/bots/:bot/responses/:response": get(),
    "POST /v1/bots/:bot/responses/:response/cancel": json(),
  },
  triggers: {
    "GET /v1/triggers": list(),
    "GET /v1/triggers/:trigger": get(),
    "PATCH /v1/triggers/:trigger": json(),
    "DELETE /v1/triggers/:trigger": json(),
    "POST /v1/triggers/:trigger/fire": json(),
    "GET /v1/triggers/:trigger/versions": list(),
    "GET /v1/triggers/:trigger/versions/:version": get(),
    "POST /v1/triggers/:trigger/versions/:version/restore": json(),
  },
  revise: {
    "POST /v1/triggers/:trigger/revise": json(),
  },
  notes: {
    "GET /v1/notes": list(),
    "POST /v1/notes": json(),
    "GET /v1/notes/drafts": list(),
    "GET /v1/notes/:note": get(),
    "POST /v1/notes/:note/promote": json(),
    "POST /v1/notes/:note/route": json(),
    "POST /v1/notes/:note/replay": json(),
    "POST /v1/notes/:note/live": json(),
  },
  projects: {
    "GET /v1/projects": list(),
    "POST /v1/projects": json(),
    "POST /v1/projects/clear": json(),
    "GET /v1/projects/:project": get(),
    "PATCH /v1/projects/:project": json(),
    "DELETE /v1/projects/:project": json(),
    "POST /v1/projects/:project/again": json(),
    "POST /v1/projects/:project/decide": json(),
    "POST /v1/projects/:project/fork": json(),
    "GET /v1/projects/:project/live": get(),
    "POST /v1/projects/:project/mentions": json(),
    "GET /v1/projects/:project/names": get(),
    "POST /v1/projects/:project/note": json(),
    "GET /v1/projects/:project/publish": get(),
    "POST /v1/projects/:project/publish": json(),
    "POST /v1/projects/:project/reopen": json(),
    "GET /v1/projects/:project/review": get(),
    "POST /v1/projects/:project/review": json(),
    "PATCH /v1/projects/:project/review": json(),
    "POST /v1/projects/:project/stop": json(),
    "GET /v1/projects/:project/trace": list(),
    "GET /v1/projects/:project/watch": stream<Query>(),
  },
  narrate: {
    "POST /v1/projects/:project/narrate": json(),
  },
  chats: {
    "GET /v1/chats": list(),
    "POST /v1/chats": stream(),
    "POST /v1/chats/files": upload(),
    "GET /v1/chats/:bot/:chat": get(),
    "PATCH /v1/chats/:bot/:chat": json(),
    "POST /v1/chats/:bot/:chat/send": stream(),
    "GET /v1/chats/:bot/:chat/file": bytes(),
    "GET /v1/chats/:bot/:chat/goal": get(),
    "GET /v1/chats/:bot/:chat/link": get(),
    "GET /v1/chats/:bot/:chat/source": get(),
    "GET /v1/chats/:bot/watch/:response": stream<Query>(),
  },
  inbox: {
    "GET /v1/inbox": list(),
    "POST /v1/inbox/clear": json(),
    "POST /v1/inbox/hide": json(),
    "POST /v1/inbox/seen": json(),
  },
  boards: {
    "GET /v1/boards": list(),
    "POST /v1/boards": json(),
    "GET /v1/boards/spaces": get(),
    "PUT /v1/boards/spaces": json("conflict"),
    "GET /v1/boards/spaces/:project": get("not_found"),
    "PUT /v1/boards/spaces/:project": json("conflict"),
    "PATCH /v1/boards/:board": json(),
    "DELETE /v1/boards/:board": json(),
  },
  clients: {
    "GET /v1/clients": list(),
    "POST /v1/clients": json(),
    "GET /v1/clients/:client": get(),
    "PATCH /v1/clients/:client": json(),
    "DELETE /v1/clients/:client": json(),
    "POST /v1/clients/:client/fill": json(),
  },
  library: {
    "GET /v1/library": list(),
    "POST /v1/library": json(),
    "POST /v1/library/upload": upload(),
    "GET /v1/library/:item": get(),
    "PATCH /v1/library/:item": json(),
    "DELETE /v1/library/:item": json(),
    "GET /v1/library/:item/play": get<{ url: string }>(),
    "POST /v1/files": upload(),
    "GET /v1/folders": list(),
    "POST /v1/folders": json(),
    "PATCH /v1/folders/:folder": json(),
    "DELETE /v1/folders/:folder": json(),
    "POST /v1/folders/:folder/arrangement/accept": json(),
    "POST /v1/folders/:folder/arrangement/dismiss": json(),
  },
  libraries: {
    "GET /v1/apps/campaigns": get(),
    "POST /v1/apps/campaigns": json(),
    "GET /v1/libraries": list(),
    "POST /v1/libraries": json(),
    "GET /v1/libraries/:library": get(),
    "PATCH /v1/libraries/:library": json(),
    "DELETE /v1/libraries/:library": json(),
    "GET /v1/libraries/:library/arrangements": list(),
    "DELETE /v1/libraries/:library/related/:kind/:id": json(),
    "POST /v1/libraries/:library/sources": json(),
    "DELETE /v1/libraries/:library/sources/:source": json(),
    "POST /v1/libraries/:library/syncs/:sync/run": json(),
    "POST /v1/libraries/:library/syncs/:sync/send": json(),
  },
  footage: {
    "GET /v1/libraries/footage": list(),
    "POST /v1/libraries/footage": json(),
  },
  search: {
    "GET /v1/search": list(),
  },
  check: {
    "POST /v1/steps/try": json(),
  },
  swipe: {
    "GET /v1/swipe": list(),
    "GET /v1/swipe/brands": list(),
    "GET /v1/swipe/:graph": get(),
    "DELETE /v1/swipe/:graph": json(),
    "PUT /v1/swipe/:graph/watch": json<{ watch: Json }>(),
    "POST /v1/swipe/:graph/watch/run": json(),
    "POST /v1/swipe/:graph/posts": json(),
    "DELETE /v1/swipe/:graph/posts/:post": json(),
  },
  voice: {
    "GET /v1/voicebox": get(),
    "POST /v1/voicebox/agui": stream(),
    "GET /v1/voicebox/minutes": get(),
    "GET /v1/voicebox/picture": bytes(),
    "GET /v1/voicebox/sessions": list(),
    "POST /v1/voicebox/sessions": json("unavailable"),
    "GET /v1/voicebox/sessions/:session": get(),
    "PUT /v1/voicebox/sessions/:session": json(),
    "DELETE /v1/voicebox/sessions/:session": json(),
    "POST /v1/voicebox/sessions/:session/asks/:ask": json(),
    "POST /v1/voicebox/sessions/:session/end": json(),
    "POST /v1/voicebox/sessions/:session/heard": json(),
    "POST /v1/voicebox/sessions/:session/resume": json("unavailable"),
    "GET /v1/voicebox/sessions/:session/tasks": get(),
    "POST /v1/voicebox/sessions/:session/token": json("plan_required", "voice_spent"),
    "POST /v1/voicebox/sessions/:session/views": json(),
  },
  skills: {
    "GET /v1/skills": list(),
    "POST /v1/skills": json(),
    "PATCH /v1/skills/:skill": json(),
    "DELETE /v1/skills/:skill": json(),
    "POST /v1/skills/import": json<Json, Json | Upload>(),
  },
  connections: {
    "GET /v1/integrations": list(),
    "GET /v1/tools": get(),
    "GET /v1/mcp/parties": list(),
    "GET /v1/market": list(),
    "GET /v1/composio/accounts": list(),
    "DELETE /v1/composio/accounts/:account": json(),
    "POST /v1/composio/connect": json(),
    "GET /v1/composio/list": get("connection_expired", "connection_scopes", "not_connected"),
    "POST /v1/composio/list": json("connection_expired"),
    "GET /v1/composio/options/:toolkit": get(),
    "GET /v1/composio/toolkits": list(),
    "GET /v1/zernio/accounts": list(),
    "DELETE /v1/zernio/accounts/:account": json(),
    "POST /v1/zernio/connect": json(),
    "POST /v1/zernio/link": json(),
    "DELETE /v1/zernio/link": json(),
  },
  publish: {
    "GET /v1/publish/accounts": get(),
    "GET /v1/published": get(),
    "POST /v1/raea-account/code": json(),
    "POST /v1/raea-account/token": json(),
  },
} as const satisfies Record<string, Record<`${Method} /${string}`, Spec>>

/** a group of routes: a capability */
export type Group = keyof typeof API
/** a route's key, "METHOD /path" */
export type RouteKey = { [G in Group]: keyof (typeof API)[G] & string }[Group]
type SpecOf<K extends RouteKey> = { [G in Group]: K extends keyof (typeof API)[G] ? (typeof API)[G][K] : never }[Group]
/** what a route takes: its query (a GET's) or its body */
export type RequestOf<K extends RouteKey> = SpecOf<K> extends Spec<infer Req, unknown> ? Req : never
/** what a route answers */
export type ResponseOf<K extends RouteKey> = SpecOf<K> extends Spec<unknown, infer Res> ? Res : never

/** a route as a row: method, path, group, shape, errors (match.js routeOf reads the first two) */
export type Row = readonly [method: Method, path: string, group: Group, shape: Shape, errors: readonly string[]]
export const ROWS: readonly Row[] = (Object.entries(API) as [Group, Record<string, Spec>][]).flatMap(([group, routes]) =>
  Object.entries(routes).map(([key, s]) => {
    const [method, path] = key.split(" ") as [Method, string]
    return [method, path, group, s.shape, s.errors] as const
  }),
)
