import { hostUrl } from "@/host"
import demo from "virtual:raea-demo"
import fixtures from "./fixtures.json"
import type { World } from "./types"
import { IDES_IDEAS } from "@/whiteboard/demo"

/** Whether this build has the fixtures (vite.config.ts fixtures()): the dev server, the tests and the e2e builds. A
 *  shipped app has none: no channels, cards, agents or libraries until the person makes them (Shane 11-14). */
export const FIXTURES: boolean = __RAEA_FIXTURES__

/** The mock world: real raea media, invented items, agents and notes; under RAEA_DEMO, a demo folder's world
 *  (vite.config.ts demo()); in a shipped app, nothing. */
export const world = (demo?.world ?? (FIXTURES ? fixtures : { projects: [], feeds: [], agents: [], connections: [], libraries: [], items: [] })) as unknown as World
// the fixtures' own cards below, in a build that has them
const sample = FIXTURES && !demo
// an agent is working only while a turn runs in this page (src/agent/activity.ts): a world file's `working` is stale
for (const c of world.connections) delete c.working
// the fixtures' whiteboard (a demo folder's world has its own items)
if (sample) world.items.unshift({
  id: "i-ideas",
  type: "whiteboard",
  title: "Act one: ideas",
  project: "p-ides",
  status: "posted",
  about: [{ composition: "ides", sequence: "Act one" }],
  when: "2026-10-24T12:05:00Z",
  notes: [],
  media: [],
  component: { template: "whiteboard" },
  connection: "c-plan",
  file: "whiteboards/act-one-ideas.excalidraw",
  plan: IDES_IDEAS,
})
// the fixtures' scene (docs/scene-feed.feature): a set to look around in and two props, the feed's own samples
if (sample) world.items.unshift({
  id: "i-set",
  type: "scene",
  title: "The room, blocked out",
  project: "p-ides",
  status: "posted",
  about: [],
  when: "2026-10-24T12:08:00Z",
  notes: [],
  media: [],
  component: { template: "scene" },
  connection: "c-plan",
  entries: [
    { id: "e1", title: "Room", file: "sample:scene/room.tsx", kind: "scene" },
    { id: "e2", title: "Crate", file: "sample:scene/crate.tsx", kind: "prop" },
    { id: "e3", title: "Lamp", file: "sample:scene/lamp.tsx", kind: "prop" },
  ],
  // an agent's label on a part (raea docs/callouts.feature CO4c): the crate by its place in room.tsx, as its stamp keys it
  labels: [{ text: "Placed by numbers", part: "room.tsx:46:7", detail: "The crate stands where its transform says: drag a handle and the move is written into room.tsx, on its own line." }],
})
// raea ships no agents (raea docs/agents.feature A2): the sample's agents are its items' authors by name and colour
// (A2c), never the workspace's agents, so no list offers them (Settings, New chat, @mentions). The built app drops their
// sessions too, so a note on one goes nowhere; the dev page keeps the recorded sessions for the e2e suite to open
if (sample && !import.meta.env.DEV && !__RAEA_SAMPLE_SESSIONS__) sampleAuthors(world)
else if (!demo) for (const a of world.agents) a.sample = true
// a parity stage's own items (blitz/stages/flow-board.js), after the world's
world.items.push(...(((globalThis as { __raea_items?: unknown[] }).__raea_items ?? []) as World["items"]))

/** The sample world with its agents as authors only: each item posted from an agent's session carries its name and
 *  colour as `by` instead, the sessions go, and the agents stay only so their notes still show who wrote them. */
export function sampleAuthors(w: World) {
  const agents = new Map(w.agents.map((a) => [a.id, a]))
  const sessions = new Map(w.connections.map((c) => [c.id, agents.get(c.agent)]))
  for (const item of w.items) {
    const a = sessions.get(item.connection)
    if (!a || item.by) continue
    item.by = { name: a.name, role: a.role, hue: a.hue }
    item.connection = ""
  }
  w.connections.length = 0
  for (const a of w.agents) a.sample = true
}

/** A media file's URL. raea's dev window (blitz/dev.mjs) loads the page from file://, so a path from the root is put on
 *  the dev server it names; elsewhere it stays as the host gives it. */
export const mediaUrl = (path: string) => pageUrl(hostUrl(`/media/${path}`))

/** A host address as the page loads it: put on the dev server raea's dev window names when it's from the root. */
export const pageUrl = (url: string) => {
  const base = (globalThis as { __raea_dev_base?: string }).__raea_dev_base
  return base && url.startsWith("/") ? base + url : url
}
