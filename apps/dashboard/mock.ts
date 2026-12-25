// The stand-in API (apps/dashboard/docs/home.feature HM0): the dashboard drawn against workspaces made up for it, with no account, key or
// network. server.ts answers /v1/* from here when RAEA_MOCK is set:
//   RAEA_MOCK=team PORT=5191 bun board-simple/server.ts
// Each workspace is a persona, one kind of user the homepage must work for, picked by the workspace the page asks for
// (x-raea-workspace; RAEA_MOCK is the first one shown): new, solo, agency, team, failing, history, agent.
// The homepage's bands come from the API's own code (bands.ts, which the Worker imports), so the stand-in can't drift from it.
// What the page writes (fire, PATCH, decide) is kept and read back at GET /__mock/writes, so a WebKit check can see
// what was sent. Anything not modelled answers an empty list (GET) or {} (other methods), printed once so a gap shows.
import { bands } from "./bands"
import type { Entry } from "./shapes"
import { readdirSync } from "node:fs"

type J = Record<string, any>
const H = 3_600_000, DAY = 24 * H
const now = Date.now()

const PEOPLE = [
  { email: "ana@studio.test", name: "Ana Ruiz", role: "admin" },
  { email: "ben@studio.test", name: "Ben Okafor", role: "member" },
  { email: "chloe@studio.test", name: "Chloe Park", role: "member" },
]
const AGENTS = [
  { id: "ag-main", name: "Raea", primary: true, job: "Makes the workspace's ads", look: null, stages: {} },
  { id: "ag-reviewer", name: "Reviewer", primary: false, job: "Reviews cuts against the brief", look: null, stages: {} },
]
const party = (email: string) => ({ via: "email", id: email, name: PEOPLE.find((p) => p.email === email)?.name ?? "" })
const REVIEWER = { via: "agent", id: "ag-reviewer", name: "Reviewer" }
const form = (id: string, name: string, extra: J = {}) => ({
  id, object: "trigger", kind: "form", name, agent: "ag-main", paused: false, fired: 0, client: null, assignee: null, loop: [],
  input: [
    { key: "What to make", label: "What to make", type: "long", required: true },
    { key: "Format", label: "Format", type: "choice", options: ["9:16", "1:1", "16:9"], required: false },
    { key: "Due", label: "Due", type: "date", required: false },
  ],
  steps: [
    { id: "s1", kind: "agent", name: "Plans it", agent: null, makes: "A plan", checks: [], onFail: "retry" },
    { id: "s2", kind: "person", name: "Plan", stop: "plan", who: "assignee", decides: "approve", questions: [] },
    { id: "s3", kind: "agent", name: "Cuts it", agent: null, makes: "A rough cut", checks: [], onFail: "retry" },
    { id: "s4", kind: "person", name: "Rough cut", stop: "first_cut", who: "agent:ag-reviewer", decides: "approve", questions: [] },
    { id: "s5", kind: "person", name: "Spend", stop: "spend", who: "assignee", decides: "approve", questions: [] },
  ],
  reply: { via: "none" }, created_at: new Date(now - 30 * DAY).toISOString(), ...extra,
})

/** a project and the inbox entries it makes, as inbox.ts would: its state now, its answered rounds, comments since */
interface Made { project: J; entries: Entry[] }
const PIC = (n: number) => ({ url: `/mock-pic/${n}.svg`, type: "image", name: `cut-${n}.png` })
function made(id: string, o: { title: string; state: "waiting" | "working" | "delivered" | "failed"; at: number; on?: J | null; client?: string | null; rounds?: number; comments?: number; pics?: number; choose?: string[] }): Made {
  const on = o.on === undefined ? party("ana@studio.test") : o.on
  const base = { project: id, client: o.client ?? null, agent: "ag-main", title: o.title, on }
  const es: Entry[] = []
  const status = { waiting: "needs_you", working: "working", delivered: "done", failed: "failed" }[o.state]
  if (o.state === "waiting") es.push({ ...base, id: `check:${id}:${o.rounds ?? 0}`, kind: "check", open: true, at: o.at, step: "Rough cut", summary: "Three hooks, 9:16, 15 s each.", version: (o.rounds ?? 0) + 1, report: o.rounds ?? 0, media: Array.from({ length: o.pics ?? 0 }, (_, i) => PIC(i)) as any, comments: { count: 0, open: 0, unsent: 0, latest: [] }, ...(o.choose ? { intent: "choose", options: o.choose.map((label, i) => ({ label, recommended: i === 1, media: [PIC(i)] })) } : {}) } as Entry)
  if (o.state === "working") es.push({ ...base, id: `working:${id}`, kind: "working", open: false, at: o.at, step: "Cuts it" } as Entry)
  if (o.state === "delivered") es.push({ ...base, id: `delivered:${id}`, kind: "delivered", open: false, at: o.at, summary: "Delivered three cuts." } as Entry)
  if (o.state === "failed") es.push({ ...base, id: `failed:${id}`, kind: "failed", open: true, at: o.at, text: "The render ran out of memory." } as Entry)
  for (let i = 0; i < (o.rounds ?? 0); i++) es.push({ ...base, id: `round:${id}:${i}`, kind: "round", open: false, at: o.at - (i + 1) * 6 * H, step: "Rough cut", answer: "changes", note: "Tighter open.", by: ["ben@studio.test"], report: i, version: (o.rounds ?? 0) - i } as Entry)
  if (o.comments) es.push({ ...base, id: `comments:${id}`, kind: "comments", open: true, at: o.at - H, comments: { count: o.comments, open: o.comments, unsent: 0, latest: [] } } as Entry)
  const project = {
    id, object: "project", title: o.title, from: "tr-ads", agent: "ag-main", client: o.client ?? null, status,
    assignee: on, loop: [], waiting: o.state === "waiting" ? { call_id: "c", step: "Rough cut", summary: "Three hooks", links: [], on } : null,
    reports: [], events: [{ at: o.at, kind: "created", text: "Queued" }], created_at: new Date(o.at - DAY).toISOString(), updated_at: new Date(o.at).toISOString(),
  }
  return { project, entries: es }
}

// the spaces persona's cuts: videos from RAEA_MOCK_MEDIA when it's set, else drawn stills
export const MEDIA_DIR = process.env.RAEA_MOCK_MEDIA
const MEDIA = MEDIA_DIR ? readdirSync(MEDIA_DIR).filter((f) => f.endsWith(".mp4")).sort() : []
const cuts = (names: string[], look = (_: string, i: number) => i) => ({
  names: names.map((n) => `${n}.${MEDIA.length ? "mp4" : "png"}`),
  links: names.map((n, i) => `/${MEDIA.length ? `mock-media/${MEDIA[look(n, i) % MEDIA.length]}` : `mock-pic/${look(n, i)}.svg`}/${n}.${MEDIA.length ? "mp4" : "png"}`),
})
/** a project whose newest report shows these cuts */
function showing(m: Made, shown: { names: string[]; links: string[] }, summary: string, input = ""): Made {
  m.project.reports = [{ step: "Rough cut", summary, at: Date.parse(m.project.updated_at), ...shown }]
  if (m.project.waiting) Object.assign(m.project.waiting, { summary, links: shown.links, decides: "approve" })
  m.project.input = input
  for (const e of m.entries) delete (e as J).media
  return m
}
const HOOKS = ["hostlines", "reaction", "textresponse", "hostquestion", "productdemo", "soundbite"], BODIES = ["vetbill", "dogroast", "ownerstory", "sidebyside"], ENDINGS = ["offer", "guarantee"]
const spaceWork = () => [
  showing(made("t-hooks", { title: "Vet bill, every opening", state: "waiting", at: now - H, client: "cl-kibblecrest" }),
    cuts(HOOKS.flatMap((h, a) => BODIES.flatMap((b, c) => ENDINGS.map((e, d) => `kibblecrest_hook${a + 1}_${h}_body${c + 1}_${b}_ending${d + 1}_${e}_v1_9x16`))), (_, i) => Math.floor(i / 8)),
    "Every opening over four stories and two endings.", "Find which opening makes dog owners stop, and whether the offer or the guarantee closes better."),
  showing(made("t-angles", { title: "Fresh food angles", state: "delivered", at: now - 3 * DAY, client: "cl-kibblecrest" }),
    cuts([1, 2, 3].flatMap((a) => ["a", "b", "c", "d"].filter((h) => a < 3 || h !== "d").map((h) => `kibblecrest_angle${a}_hook${h}_v2_9x16`)), (_, i) => 3 + (i % 4)), "Delivered eleven cuts."),
  showing(made("t-street", { title: "Street interviews at the dog park", state: "waiting", at: now - 5 * H, client: "cl-kibblecrest" }),
    cuts(["parkinterview_v1_9x16", "parkinterview_v1_1x1"], () => 6), "One owner's story, cut to 28 seconds. Is the beagle shot too long?"),
  made("t-recipe", { title: "Recipe reel for the autumn menu", state: "working", at: now - 0.2 * H, client: "cl-kibblecrest" }),
  made("t-packshot", { title: "Bag turntable", state: "failed", at: now - 26 * H, client: "cl-kibblecrest" }),
  showing(made("t-founder", { title: "Founder story", state: "delivered", at: now - 9 * DAY, client: "cl-kibblecrest" }), cuts(["founder_v3_16x9"], () => 8), "Delivered one film."),
  showing(made("t-soda", { title: "Spring soda launch", state: "waiting", at: now - 2 * H, client: "cl-spritzwhistle" }), cuts(["soda_v1_9x16"], () => 7), "The first cut."),
]
const spaceOf = (id: string, purpose: string) => ({ id, agent: "ag-main", workflows: ["tr-ads"], include: [], purpose, version: 1, mine: { version: 1 } as J })
const BOARDS = [
  { id: "bd-kibble", name: "Kibblecrest", tags: { workflows: [], clients: ["cl-kibblecrest"], agents: [] }, space: spaceOf("bd-kibble", "Ads that get dog owners to switch to fresh food") },
  { id: "bd-soda", name: "Spritzwhistle", tags: { workflows: [], clients: ["cl-spritzwhistle"], agents: [] }, space: spaceOf("bd-soda", "") },
]

interface Persona { you: string; people: J[]; agents: J[]; triggers: J[]; clients: J[]; made: Made[]; seen: Map<string, number> }
const CLIENTS = ["Kibblecrest", "Spritzwhistle", "Thimblecairn", "Ardenquay", "Inkwhorl", "Wrenmarrow"].map((name, i) => ({ id: `cl-${i}`, name }))
const persona = (you: string, n: number, made: Made[], extra: Partial<Persona> = {}): Persona => ({ you, people: PEOPLE.slice(0, n), agents: AGENTS, triggers: [form("tr-ads", "Ads"), form("tr-hooks", "Hooks")], clients: [], made, seen: new Map(), ...extra })

const PERSONAS: Record<string, () => Persona> = {
  // a new person: nothing yet
  new: () => persona("ana@studio.test", 1, [], { agents: AGENTS.slice(0, 1), triggers: [form("tr-ads", "Ads")] }),
  // one person, one project waiting on them
  solo: () => persona("ana@studio.test", 1, [made("p1", { title: "Spring teaser", state: "waiting", at: now - 2 * H, rounds: 1 })]),
  // an agency: forty projects for six clients
  agency: () => persona("ana@studio.test", 3, Array.from({ length: 40 }, (_, i) => made(`p${i}`, {
    title: `${CLIENTS[i % 6].name} ${["hooks", "launch cut", "UGC set", "teaser"][i % 4]} ${Math.floor(i / 6) + 1}`,
    state: i % 5 === 0 ? "waiting" : i % 7 === 1 ? "working" : "delivered",
    at: now - i * 11 * H, client: CLIENTS[i % 6].id, rounds: i % 3, comments: i % 4 === 0 ? 2 : 0,
    on: i % 10 === 5 ? party("ben@studio.test") : party("ana@studio.test"),
  })), { clients: CLIENTS }),
  // a team of three, stops waiting on each other
  team: () => persona("ana@studio.test", 3, [
    made("p1", { title: "Hooks for the spring drop", state: "waiting", at: now - 1 * H, on: party("ana@studio.test"), rounds: 3, comments: 2 }),
    made("p2", { title: "Launch cut", state: "waiting", at: now - 2 * H, on: party("ben@studio.test") }),
    made("p3", { title: "UGC set", state: "waiting", at: now - 3 * H, on: party("chloe@studio.test") }),
    made("p4", { title: "Teaser", state: "waiting", at: now - 4 * H, on: party("ana@studio.test") }),
    made("p5", { title: "Recipe reels", state: "working", at: now - 5 * H }),
    made("p6", { title: "Holiday set", state: "delivered", at: now - 30 * H, rounds: 2, comments: 1 }),
    made("p7", { title: "Owners' call", state: "waiting", at: now - 6 * H, on: null }),
    made("p8", { title: "Pick a hook", state: "waiting", at: now - 0.5 * H, on: party("ana@studio.test"), choose: ["Cold open", "Price first", "Founder story"] }),
    made("p9", { title: "Thumbnail", state: "waiting", at: now - 0.7 * H, on: party("ana@studio.test"), pics: 1 }),
  ], {
    triggers: [form("tr-ads", "Ads", { assignee: party("ben@studio.test"), loop: [REVIEWER] }), form("tr-hooks", "Hooks")],
    clients: [{ id: "cl-kibblecrest", name: "Kibblecrest" }],
  }),
  // runs that keep failing
  failing: () => persona("ana@studio.test", 2, Array.from({ length: 12 }, (_, i) => made(`p${i}`, { title: `Retry ${i + 1}: launch cut`, state: "failed", at: now - i * 2 * H }))),
  // five hundred things in its history
  history: () => persona("ana@studio.test", 3, Array.from({ length: 500 }, (_, i) => made(`p${i}`, { title: `Delivery ${i + 1}`, state: "delivered", at: now - i * 2 * H, rounds: i % 3 }))),
  // two spaces, one with tests to look through
  spaces: () => persona("ana@studio.test", 3, spaceWork(), { clients: [{ id: "cl-kibblecrest", name: "Kibblecrest" }, { id: "cl-spritzwhistle", name: "Spritzwhistle" }] }),
  // a workspace agent assigned a stop
  agent: () => persona("ana@studio.test", 2, [
    made("p1", { title: "Rough cut for the Reviewer", state: "waiting", at: now - 1 * H, on: REVIEWER }),
    made("p2", { title: "Plan for Ana", state: "waiting", at: now - 2 * H, on: party("ana@studio.test") }),
  ]),
}
const NAMES = Object.keys(PERSONAS)
const FIRST = NAMES.includes(process.env.RAEA_MOCK ?? "") ? process.env.RAEA_MOCK! : "team"
const live = new Map<string, Persona>()
const of = (ws: string | null): Persona => {
  const k = ws && NAMES.includes(ws) ? ws : FIRST
  if (!live.has(k)) live.set(k, PERSONAS[k]())
  return live.get(k)!
}

export const writes: { at: number; ws: string; method: string; path: string; body: unknown }[] = []
/** every persona as it began, and nothing written: a run of checks starts here (POST /__mock/reset) */
export function reset() { live.clear(); writes.length = 0 }
/** something new arrives in a persona: n projects delivered just now (POST /__mock/arrive {ws, n}) */
export function arrive(ws: string, n = 1) {
  const P = of(ws)
  for (let i = 0; i < n; i++) P.made.push(made(`new-${P.made.length}-${i}`, { title: `Just in ${i + 1}`, state: "delivered", at: Date.now() + i }))
}
// how agents work (methodedit.js): a stand-in for raea's method, a few parts in its shape (the real one is the API's), the
// workspace's own parts and their versions, and a workflow's parts kept on it as PATCH sends them
const METHOD = {
  text: "How you work: one loop, held by raea.\n- Time: {minutes.run} minutes from the brief to the first delivery.",
  minutes: { run: 20, due: 18, calm: 15 },
  steps: { fetch: 4, render: 8, check: 5, deliver: 5, other: 3 },
  strategy: { work: "Work like a careful, fast colleague.", answer: "Be brief. Lead with the result.", hand_over: "When it's done, answer with the deliverable's link first.", checkpoint: "Stop for sign-off at one of the project's checks." },
}
/** a method's parts as PATCH sends them, over what was kept: null or raea's own value drops a part; null for the whole is none */
function overMethod(was: J | null, sent: J | null): J | null {
  if (sent === null) return null
  const out: J = JSON.parse(JSON.stringify(was ?? {}))
  const put = (g: string, k: string | null, v: unknown) => {
    const def = k ? (METHOD as J)[g][k] : (METHOD as J)[g]
    if (k) { out[g] ??= {}; if (v === null || v === def) delete out[g][k]; else out[g][k] = v; if (!Object.keys(out[g]).length) delete out[g] }
    else if (v === null || v === def) delete out[g]; else out[g] = v
  }
  if (sent.text !== undefined) put("text", null, sent.text)
  for (const g of ["minutes", "steps", "strategy"]) for (const [k, v] of Object.entries(sent[g] ?? {})) put(g, k, v)
  return Object.keys(out).length ? out : null
}
const methods = new Map<string, { method: J | null; versions: { n: number; at: number; by: string; method: J | null }[] }>()
const methodOf = (ws: string) => methods.get(ws) ?? (methods.set(ws, { method: null, versions: [] }), methods.get(ws)!)

const seen = new Set<string>()
const ok = (data: unknown) => Response.json(data)
const list = (data: unknown[]) => ok({ object: "list", data })

export async function mockApi(req: Request, url: URL): Promise<Response> {
  const path = url.pathname, m = req.method
  const ws = req.headers.get("x-raea-workspace")
  const P = of(ws)
  const body = m === "GET" || m === "HEAD" ? null : await req.json().catch(() => null)
  if (m !== "GET") writes.push({ at: Date.now(), ws: ws ?? FIRST, method: m, path, body })
  const me = P.people.find((p) => p.email === P.you)!
  const entries = () => P.made.flatMap((x) => x.entries)
  let x: RegExpMatchArray | null
  if (path === "/v1/workspaces") return ok({ data: NAMES.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) })), current: FIRST })
  const wm = methodOf(ws ?? FIRST)
  if (path === "/v1/settings" && m === "PATCH" && (body as J)?.method !== undefined) {
    const next = overMethod(wm.method, (body as J).method)
    if (JSON.stringify(next) !== JSON.stringify(wm.method)) { wm.method = next; wm.versions.unshift({ n: wm.versions.length + 1, at: Date.now(), by: me.email, method: next }) }
  }
  if (path === "/v1/settings") return ok({ you: { email: me.email, name: me.name, role: me.role }, workspace: { id: ws ?? FIRST, name: ws ?? FIRST }, method: wm.method, method_version: wm.versions[0]?.n ?? null })
  if (path === "/v1/settings/method") return ok({ object: "method", default: METHOD, method: wm.method, method_version: wm.versions[0]?.n ?? null })
  if (path === "/v1/settings/method/versions") return list(wm.versions)
  if (path === "/v1/me") return ok({ email: me.email, name: me.name })
  if (path === "/v1/settings/people") return list(P.people)
  if (path === "/v1/agents") return list(P.agents)
  // the agents seen over the workspace's MCP server (apps/dashboard/docs/home.feature HM8): the agent persona has Claude Code connected
  if (path === "/v1/mcp/parties") return list(ws === "agent" ? [{ id: `claude-code:${P.you}`, name: `Claude Code (${P.you})` }] : [])
  if ((ws ?? FIRST) === "spaces" && path === "/v1/boards") return list(BOARDS)
  if ((ws ?? FIRST) === "spaces" && path === "/v1/boards/spaces") {
    if (m === "GET") return ok({ enabled: true, spaces: BOARDS.map((b) => b.space) })
    const s = BOARDS.find((b) => b.id === (body as J)?.id)!.space
    if ((body as J).mine) s.mine = { ...(body as J).mine, version: s.mine.version + 1 }
    return ok((body as J).mine ? s.mine : s)
  }
  if (path === "/v1/clients") return list(P.clients)
  if (path === "/v1/inbox" && m === "GET") {
    const es = entries()
    if (url.searchParams.get("for") === "me") {
      const h = bands(es, { email: me.email, role: me.role as "admin", kind: "session" }, { cursor: url.searchParams.get("cursor"), limit: Number(url.searchParams.get("limit")) || undefined })
      const mark = (cs: typeof h.waiting) => cs.map((c) => (P.seen.get(c.id) === c.at ? { ...c, seen: true } : c))
      return ok({ ...h, waiting: mark(h.waiting), working: mark(h.working), feed: mark(h.feed), counts: { ...h.counts, unseen: h.waiting.filter((c) => P.seen.get(c.id) !== c.at).length }, hidden: 0 })
    }
    return ok({ object: "list", data: es, counts: { hidden: 0, open: es.filter((e) => e.open).length, working: 0, done: 0 }, has_more: false })
  }
  if (path === "/v1/triggers" && m === "GET") return list(P.triggers)
  if ((x = path.match(/^\/v1\/triggers\/([\w-]+)$/))) {
    const t = P.triggers.find((y) => y.id === x![1])
    if (!t) return ok({ error: { message: "No such workflow" } })
    if (m === "PATCH") { const { method, version_note: _, ...rest } = (body ?? {}) as J; Object.assign(t, rest); if (method !== undefined) t.method = overMethod(t.method ?? null, method) }
    return ok(t)
  }
  if ((x = path.match(/^\/v1\/triggers\/([\w-]+)\/fire$/)) && m === "POST") {
    const t = P.triggers.find((y) => y.id === x![1])!
    const b = body as J
    const id = `pr-${P.made.length + 1}`
    const mk = made(id, { title: String(b?.values?.["What to make"] ?? "New project").slice(0, 80), state: "working", at: Date.now(), on: b?.assignee ? { via: String(b.assignee).split(":")[0], id: String(b.assignee).split(":").slice(1).join(":"), name: "" } : t.assignee ?? party(me.email) })
    mk.project.loop = [...(t.loop ?? []), ...(b?.loop ?? [])]
    P.made.unshift(mk)
    t.fired++
    return ok(mk.project)
  }
  if (path === "/v1/inbox/seen" && m === "POST") { for (const [id, at] of ((body as any)?.ids ?? [])) P.seen.set(id, at); return ok({ seen: true }) }
  if (path === "/v1/projects" && m === "GET") return list(P.made.map((y) => y.project))
  if ((x = path.match(/^\/v1\/projects\/([\w-]+)\/decide$/)) && m === "POST") {
    // answered: the stop leaves, the project carries on
    const mk = P.made.find((y) => y.project.id === x![1])
    if (!mk) return ok({ error: { message: "No such project" } })
    mk.entries = mk.entries.filter((e) => e.kind !== "check")
    mk.entries.push({ project: mk.project.id, client: mk.project.client, agent: "ag-main", title: mk.project.title, on: mk.project.assignee, id: `working:${mk.project.id}`, kind: "working", open: false, at: Date.now(), step: "Carries on" } as Entry)
    Object.assign(mk.project, { status: "working", waiting: null })
    return ok(mk.project)
  }
  if ((x = path.match(/^\/v1\/projects\/([\w-]+)$/))) {
    const p = P.made.find((y) => y.project.id === x![1])?.project
    if (p && m === "PATCH") Object.assign(p, body)
    return ok(p ?? { error: { message: "No such project" } })
  }
  if (!seen.has(`${m} ${path}`)) { seen.add(`${m} ${path}`); console.log(`mock: not modelled ${m} ${path}`) }
  return m === "GET" ? list([]) : ok({})
}
