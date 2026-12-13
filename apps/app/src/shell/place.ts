// Where the main area of v2's shell was (its Sidebar, retired in v3 phase 4: docs/app-v3.md), kept for the places
// v3 still mounts (Publish, Channels), which read it
/** Where the main area is: New chat, a session, the Inbox or a project's feed, a project's Source (everything it's made
 *  of on one page, narrowed to one group by `tab`), an agent, a library, Settings, Publish. */
export type SourceTab = "all" | "compositions" | "components" | "assets" | "artifacts"
/** a part of Publish shown alone, in its address (#/publish/<part>): what needs the person, what's scheduled, what went
 *  out, the review links out ("links", where the rail's dot and a tile out for review land) or ended; none is the whole page */
export const PUBLISH_PARTS = ["needs", "scheduled", "posted", "links", "ended"] as const
export type PublishPart = (typeof PUBLISH_PARTS)[number]


export type Place =
  | { view: "feed"; feed: string }
  | { view: "new"; project?: string; /** an agent's page (#/talk/<agent>, the sidebar's Agents): its first message */ on?: string }
  | { view: "session"; conn: string; /** a message from a feed to open the chat at (feed/messages.ts) */ at?: string }
  | { view: "compositions"; project: string; tab?: SourceTab; open?: { kind: "composition" | "component" | "asset"; id: string; root?: string; version?: number } }
  /** a project's tasks (its brief's plan), or the workspace's across every project: a tab of the shell's panel (Shane 11-15:
   *  "move tasks to a tab ... feed, source, tasks and controllers") */
  | { view: "tasks"; project?: string }
  /** a project's review links and its work to share, finals first: a tab of the shell's panel (Shane 11-16: "add review
   *  links visible per project and a way to somehow select videos for that") */
  | { view: "shares"; project: string }
  | { view: "library"; library: string }
  | { view: "settings" }
  | { view: "publish"; item?: string; tab?: PublishPart }
  | { view: "agent"; agent: string; channel?: string }
  | { view: "plugins" }
  | { view: "fingerprint"; fp?: string; tab?: "rules" }
  /** the kit's sheet (src/hardware/Sheet.tsx): every control and voice, linked from nowhere */
  | { view: "kit" }
