import type { Label } from "./labels"
import type { BoardPlan } from "../whiteboard/plan"
import type { Script } from "../script/script"

// The feed's data model, from the raea docs walkthrough part J (J1, J10), settled 10-24.

/** Item types, by how the person interacts with the output. */
export const ITEM_TYPES = ["watch", "look", "listen", "play", "scene", "read", "test", "artifact", "ask", "board", "whiteboard", "plugin", "message", "session"] as const
export type ItemType = (typeof ITEM_TYPES)[number]

/** One fixed list, set by void. No custom statuses; a redo is a note answered by a new version. */
export const STATUSES = ["planned", "making", "posted", "seen", "done"] as const
export type Status = (typeof STATUSES)[number]

/** Where a media file is kept. Per file, not per item. */
export type Storage = "local" | "drive" | "backed-up" | "cloud-archive"

export interface Library {
  id: string
  name: string
  storage: Storage
  /** files in the library, by path; projects link the library, never copy these */
  files: { path: string; kind: MediaKind; bytes: number }[]
}

/** How a workspace or channel is drawn beside its name: an emoji or one of raea's icons, on one of the eight hues
 *  agents use (ui/Mark.tsx). Neither set: its name's first letter. */
export interface Mark {
  emoji?: string
  /** a name from ui/marks.ts, or "solar:<name>" from the whole Solar line set (MarkField's All icons) */
  icon?: string
  /** a "solar:" icon's svg body, kept with the mark so drawing it needs no icon list */
  svg?: string
  hue: number
  /** its 3D emoji tinted (the emoji pipeline's "tint" look: the body takes the colour, eyes and whites stay;
   *  ui/Emoji3d.tsx): true to the hue, "#rrggbb" to any colour picked (MarkField), else in its own colours */
  tint?: boolean | string
}

/** A workspace: its own members, agents, libraries and channels; nothing crosses between workspaces. */
export interface Workspace {
  id: string
  name: string
  mark?: Mark
}

/** A project, shown to people as a channel (docs/organize.md): the unit of isolation inside a workspace. One repo, its
 *  About (the .brief), its members. Feeds and boards in it are saved tag filters over its work. */
export interface Project {
  id: string
  name: string
  /** libraries this project links to */
  libraries: string[]
  /** the workspace it belongs to; the default workspace when unset */
  workspace?: string
  mark?: Mark
  /** the project it's inside, by id (model/tree.ts): its feed and Source take this one in. Kept in the workspace's
   *  .raea/workspace as project.<name>.parent */
  parent?: string
}

/** How a feed shows its work: newest outputs first, as cards. */
export type FeedMode = "feed"

/** A feed is a saved query over one project's items. */
export interface Feed {
  id: string
  /** its channel, or "*" (model/rules.ts HOME) for the Inbox and the Board, across the workspace's channels */
  project: string
  name: string
  /** feed (the default) or board: only the workspace's Board is a board */
  mode?: FeedMode
  /** the tags it's about (a task's #tag, an item's tags): only work carrying one of them shows; none means all */
  tags?: string[]
  types?: ItemType[]
  /** the rest of the saved query, in the search language ("agent:grade has:notes warm") */
  query?: string
  /** who authored the feed: the person in the app, or an agent over ACP */
  by?: Author
}

/** An agent belongs to a workspace, not a channel (docs/organize.md): channels call it, by an @mention in the composer or
 *  a task, and each call opens its session in that channel (a Connection). */
export interface Agent {
  id: string
  name: string
  /** the workspace it belongs to; none is the default workspace */
  workspace?: string
  /** index into the eight agent hues */
  hue: number
  role: string
  /** how it's started; none is raea's built-in agent (scripted replies in the mock world) */
  launch?: Launch
  /** its standing instructions, sent ahead of the project's context with its first message in each project (the
   *  agent editor, src/agent/AgentEditor.tsx) */
  instructions?: string
  /** not a template the person made but what a chat runs on with none (raea docs/agents.feature A1): an ACP registry
   *  id (kimi, claude-acp, ...), or "raea" for raea itself (the brief's planner, the critique). Never listed as one of
   *  the workspace's agents. */
  provider?: string
  /** an author in the sample content: its name and colour show on what it made, and it is not one of the workspace's
   *  agents (A2c). The built app's sample world has only these. */
  sample?: boolean
  /** its face (model/looks.ts, src/avatars): a collection's avatar in a tone; one of raea's animals is made from its id
   *  and hue when unset */
  look?: { collection?: string; avatar: string; tone?: string }
}

/** How the feed starts an ACP agent: a process it speaks JSON-RPC to over stdio. Either an agent in the ACP registry,
 *  by id (kimi, claude-acp, ...), which the feed's host resolves to a command on its machine, or a command of its own. */
export interface Launch {
  registry?: string
  command: string
  args: string[]
  /** where the agent works: the project's folder unless set */
  cwd?: string
  /** its MCP servers (the agent editor), beside the feed's own */
  mcp?: { name: string; source: string }[]
  /** its skills (the agent editor), read into its context (src/agent/sources/skills.ts) */
  skills?: { name: string; source: string }[]
  /** a starter's first run: its work inside its own folder, and raea's commands, allowed without asking (host/acp/hub.ts) */
  allowFolder?: boolean
  /** the workspace it works in, by name: the host finds the project's folder in it, and its storage and rules tools
   *  read it (host/acp/hub.ts) */
  workspace?: string
  /** "Always approve" (the agent editor): every permission it asks for is allowed without asking the person
   *  (host/acp/hub.ts answers them), files, commands and the web alike */
  approve?: boolean
  /** the feed tools it may call (FEED_TOOLS names); none set is all of them. The host refuses the rest (host/acp/hub.ts) */
  tools?: string[]
  /** the model it runs on: a value of the agent's model option (New chat's pick: src/chat/NewChat.tsx), set when its
   *  session opens (host/acp/bridge.ts); its own default when unset */
  model?: string
  /** the AI's other session options it runs with, by option id (its thinking, mode, Claude's fast ...: AgentOption),
   *  over the AI's defaults on this computer (ProviderPrefs); set when its session opens (host/acp/bridge.ts) */
  options?: Record<string, string | boolean>
  /** environment it starts with, over the AI's defaults on this computer */
  env?: Record<string, string>
  /** arguments added to the AI's own command (a registry agent's; a command of your own has them in `args`) */
  extraArgs?: string[]
}

/** One of an AI's session options, as it reports them when a session opens (ACP session config options): its model,
 *  how much it thinks, its mode, and anything of its own (Claude's fast, ultracode). The settings pages draw each from
 *  this, so no AI needs code of its own (raea docs/agents.feature A7). */
export interface AgentOption {
  id: string
  name: string
  description?: string
  /** ACP's category: "model", "thought_level", "mode", "model_config", or the AI's own */
  category?: string
  type: "select" | "boolean"
  /** what a new session starts on */
  current: string | boolean
  /** a select's values, in the AI's order */
  choices?: { value: string; name: string; description?: string; group?: string }[]
}

/** An AI's defaults on this computer (Settings → Agents → AIs; ~/.raea/app-prefs.json `providers`): every session on it
 *  starts with these, under what an agent or a chat sets. */
export interface ProviderPrefs {
  options?: Record<string, string | boolean>
  env?: Record<string, string>
  extraArgs?: string[]
}

/** An agent's session in one channel, opened the first time the channel calls it: how the feed knows which agent posted
 *  (agents never declare their own identity) and where it works (the channel's folder and About). */
export interface Connection {
  id: string
  agent: string
  /** the channel that called it */
  project: string
  /** the agent's current run, when it is working */
  working?: { since: string; on: string }
}

export type MediaKind = "video" | "image" | "audio"

export interface Media {
  library: string
  path: string
  kind: MediaKind
  storage: Storage
  poster?: string
  /** width over height, when it isn't 16:9 (a 9:16 ad is 0.5625): the card frames it whole instead of cropping */
  aspect?: number
  /** made by raea (so parts in it can be picked) or brought in from outside */
  raeaMade: boolean
}

/** Named things an item is about: composition > Sequence > time range. A moment is an about, not a field. */
export interface About {
  composition: string
  sequence?: string
  range?: [number, number]
}

export type Pin =
  | {
      kind: "time"
      t: number
      /** a span from `t`: a comment on a whole scene (detail/strip/MomentComposer.tsx) */
      to?: number
      /** a box drawn on the sound's spectrogram (docs/fingerprint.feature FP11c): marks `on: "sound"` */
      marks?: NoteMark[]
    }
  | {
      kind: "place"
      x: number
      y: number
      part?: string
      t?: number
      /** the render's layer under the pin (docs/review.feature R2d): its key, and the pin's offset from the layer's
       *  middle, so the pin follows the layer as it moves */
      layer?: { key: string; ox: number; oy: number }
      /** a pin in a 3D scene (a scene item, docs/scene-feed.feature SF3): the point in the scene's space it is on,
       *  which x and y only remember as where it was on the picture when dropped */
      space?: SpacePin
      /** what the note means "this thing" by (docs/fingerprint.feature FP11a): marks drawn on the frame. The pin itself
       *  is never read as a mark (FP0f) */
      marks?: NoteMark[]
    }

/** A mark on a note (FP11a), in the frame's 0-1 coordinates: `mark` a click on the thing, `box` two corners, `lasso` a
 *  closed outline, `arrow` from a thing to a place, `strike` a stroke through a thing, `pen` a free line drawn on the
 *  frame (the picture toolbar's Pen, as raea cloud's review has it). `color` is the one it was drawn in, one of the
 *  toolbar's three (#rrggbb); with none it is the app's accent. Each keeps the frame it was drawn
 *  on (`t`, a video's) and the render's layer keys under it when the render has a layer pass. A box `on: "sound"` is drawn
 *  on the spectrogram (FP11c): its points are [time, pitch], time in 0-1 of the whole piece and pitch in 0-1 of the
 *  mel scale, 0 the lowest. */
export type NoteMark = { kind: "mark" | "box" | "lasso" | "arrow" | "strike" | "pen"; points: [number, number][]; t?: number; layers?: string[]; on?: "sound"; color?: string }

/** Where a comment is in a 3D scene: a point on a part's surface, in the scene's own space (metres), so the pin stays
 *  on that spot from any camera and at any moment. */
export interface SpacePin {
  point: [number, number, number]
  /** the entry of the scene item it is on (its id), when the item has several */
  entry?: string
  /** the part's source stamp (file:line:col…), when it has one: the agent opens its code there */
  key?: string
  /** a region, not a point: its radius about the point, metres (a patch of bad shading, a seam) */
  radius?: number
  /** what kind of problem it marks, when it marks one */
  issue?: SceneIssue
  /** the view it was written from (an orbit about `target`), so opening the comment looks at it the same way */
  view?: { yaw: number; pitch: number; distance: number; target: [number, number, number] }
  /** a path drawn through the scene (points in its space, in order): where something should go or move along */
  path?: [number, number, number][]
}

/** What a comment in a scene marks as wrong: the mesh itself (its shape, a hole, bad normals), how it is shaded (its
 *  material, its light), two things passing through each other, or an artifact in the picture (flicker, noise,
 *  banding). */
export type SceneIssue = "mesh" | "shader" | "clipping" | "artifact"

export type Author = { kind: "person"; name: string } | { kind: "agent"; agent: string }

export interface Note {
  id: string
  text: string
  author: Author
  when: string
  pin?: Pin
  /** the item version that answered this note */
  answeredBy?: string
  /** the craft verb the feed mapped the words to, for the agent (never shown to the person) */
  verb?: string
  /** files attached to it (a comment's or a reply's: Shane 11-09), kept in the project's attachments/ folder */
  files?: Attachment[]
  /** a sent note's comments (their ids on the item): the tasks it hands the agent (docs/review.feature R3) */
  comments?: string[]
}

/** An edit comment as a task once it's sent (docs/review.feature R3, Shane 11-09: "edit comments become tasks... the
 *  agent should mark complete too... see what comment the agent or an agent is working, if multiple subagents, and
 *  which are done"): who's on it, and what settled it. */
export interface CommentTask {
  state: "working" | "done"
  /** the agent working it, as the feed names it */
  by: string
  /** a subagent of that agent, when several split the comments */
  sub?: string
  at: string
  /** done: the version that settles it */
  version?: string
  /** done: one line on what was changed, or why not */
  note?: string
  /** what the agent read the comment as, restated as asks before it starts (docs/direction.feature DR5): shown under
   *  the comment's words, numbered, each correctable in a word */
  asks?: string[]
  /** the person's corrections sent since these asks: on ask N (1-based), or on the note as a whole */
  corrections?: AskCorrection[]
  /** the note's state on its badge (DR6): whose move it is. A note is never "done" by its agent */
  status?: NoteStatus
  /** each ask's state, in the asks' order (DR6) */
  states?: NoteStatus[]
  /** the clips the person is asked to sign, one an ask at most (DR6): an ask with no check passes once signed */
  clips?: AskClip[]
}

/** A note's state, or one of its asks' (docs/direction.feature DR6) */
export type NoteStatus = "to restate" | "to check" | "failing" | "to sign" | "passing" | "signed"

/** A clip for the person to sign under ask N (1-based): cut from the render whose sha256 is `render`. A later clip for
 *  the same ask from another render takes its place, unsigned. */
export interface AskClip {
  ask: number
  clip: string
  render: string
  frames?: [number, number]
  /** the person signed it: their name when they're signed in, and when */
  signed?: { name?: string; at: string }
}

export interface AskCorrection {
  ask?: number
  text: string
  at: string
}

/** A file attached in the composer, where the host wrote it (host/attach.ts): the project's attachments/ folder. */
export interface Attachment {
  name: string
  path: string
}

/** A review comment: a thread on the work from a person or a review agent, pinned like a note. */
export interface Comment extends Note {
  replies?: Note[]
  resolved?: boolean
  /** a review agent's ranking of what it found (`raea guide critique`) */
  rank?: "P0" | "P1" | "P2" | "P3"
  /** the note it became, when someone sent it on to the item's agent (with others, as one batch) */
  sent?: string
  /** "edit": a change for the item's agent, queued until the person sends the batch; "note": kept here, never sent.
   *  Unset (older comments, a review agent's findings) reads as "note": nothing reaches the agent until someone marks it
   *  an edit. The composer writes new ones as edits when an agent made the item. */
  kind?: CommentKind
  /** a sent edit as a task: who's working it, or that it's done (it stays in view until the person resolves it) */
  task?: CommentTask
  /** a reviewer's comment from a review link (src/share/sync.ts, docs/review.feature R4c) */
  review?: ReviewOrigin
  /** the picture it was written on, with its marks drawn, as its agent was sent it (agent/noteFrames.ts): removed
   *  from this computer when the comment is settled */
  frame?: string
}

/** Where a reviewer's comment came from, and what's been said back: the link and the comment's id there, the link's
 *  version it was left on, the resolved state both sides last agreed on, and whether "Done in vN" has gone back. */
export interface ReviewOrigin {
  link: string
  comment: string
  version: number
  synced: boolean
  echoed?: boolean
}

export type CommentKind = "edit" | "note"

/** An open session started outside raea, as the host reads it from what its harness keeps (host/outside.ts). */
export interface OutsideSession {
  /** the harness's own id for the session */
  id: string
  harness: string
  /** the name the person or the session gave it, else the harness's */
  name: string
  /** the inbox `raea show` gives it: what its posts carry in `by.inbox` */
  inbox: string
  cwd: string
  /** the projects whose folder it is working in */
  projects: string[]
  state: "working" | "idle"
  started: string
  updated: string
  /** its last words, and the tool call at hand (the newest, when it came after those words) */
  said?: string
  doing?: string
  /** its plan as it last wrote it */
  todos?: { content: string; status: "pending" | "in_progress" | "completed" }[]
  /** what it is on: the title it was renamed to, else the one Claude Code keeps for it as it goes */
  topic?: string
  /** its subagents: every one still running (with the call it is on), then the last few done */
  subagents?: OutsideSubagent[]
  /** how many of its subagents have finished in all */
  subagentsDone?: number
}

/** A subagent an outside session started (host/outside.ts subagentsOf). */
export interface OutsideSubagent {
  id: string
  /** what it was asked to do, in its own few words */
  what: string
  /** its kind: general-purpose, a fork, a named agent */
  type: string
  running: boolean
  /** the call it is on, while it runs */
  doing?: string
}

/** A value range for a control. */
export interface Range {
  min: number
  max: number
  step: number
  /** where double-click returns to, and where a bipolar fill starts (0 for ranges that cross it) */
  default: number
  unit?: string
}

/** A control an agent declares for its output: the levers the person gets in the Controls tab. The id names what
 *  the item's renderer exposes (a look's exposure, a game's ball speed); the kind is one of the standard components,
 *  so agents choose levers, never draw them. */
export type ControlDef =
  | { id: string; label: string; kind: "slider" | "knob"; range: Range; group?: string }
  | { id: string; label: string; kind: "toggle"; default: boolean; group?: string }

/** How an item is shown: the template the agent picked, what it put in the template's slots, and its controls. */
export interface Component {
  template: string
  slots?: Record<string, string>
  controls?: ControlDef[]
  /** the control values the agent rendered this version with: baked into its picture, and what the person's own
   *  adjustments start from */
  values?: Record<string, number | boolean>
}

export interface Check {
  id: string
  name: string
  pass: boolean
  /** where a failure opens for debugging */
  debug?: { frame?: number; log?: string; part?: string }
  /** a critique's finding (`raea guide critique`): its rank, the moment in seconds, the fix and its move */
  rank?: "P0" | "P1" | "P2" | "P3"
  at?: number
  fix?: string
  verb?: string
  /** what's wrong in words only, for a model to fix (a game's critique): no threshold or score it could aim at */
  cause?: string
  /** measured by `raea check`, or judged by the decision model */
  source?: "measured" | "judged"
}

/** A test result's data, by type: the detail view picks its chart from this. */
export type TestData =
  | { kind: "series"; unit: string; budget?: number; series: { name: string; points: number[] }[] }
  | { kind: "boxes"; frame: string; boxes: { label: string; x: number; y: number; w: number; h: number; ok: boolean }[] }
  | { kind: "counts"; unit: string; bars: { label: string; value: number }[] }

/** A pickable part of a raea-made frame (mocked: real picks come from raea/3d's pick and Blitz's hit test).
 *  Parts form two trees, one per side of the frame: Bevy's world (entities, meshes) and Blitz's page (elements). */
export interface Part {
  id: string
  name: string
  kind: "group" | "entity" | "mesh" | "element"
  source: "bevy" | "blitz"
  parent?: string
  /** x, y, w, h as fractions of the frame */
  box: [number, number, number, number]
}

/** A session outside raea that posted an item (raea docs/agents.feature A3b): it names itself, states its role, and
 *  follows its inbox file for what the person sends on its items. */
export interface Poster {
  name: string
  role?: string
  /** its inbox, ~/.raea/inbox/<inbox>.jsonl: a name of letters, digits, dot, dash or underscore */
  inbox?: string
  /** its colour's hue index, as an agent's */
  hue?: number
  /** its session had ended when a round was sent on the item, so the workspace's own agent took the item: what is
   *  sent on it since goes to that agent's session (the item's connection), no longer to this inbox */
  gone?: boolean
}

interface Base {
  id: string
  title: string
  project: string
  status: Status
  /** the version relation: the item this one replaces. The version number is counted, never stored. */
  replaces?: string
  about: About[]
  /** tags of its own; it also carries the tags of every brief task linked to it (model/tags.ts). `export` marks a
   *  deliverable, and `key:value` tags (platform:tiktok) describe it */
  tags?: string[]
  /** the library files it was made from (footage, stills, sound), as the agent said when it posted */
  uses?: { library: string; path: string }[]
  /** stamped by the feed on posting */
  when: string
  /** directions to the agent that made it: each one is routed to that agent, which answers with the next version */
  notes: Note[]
  /** the review: comments from people and review agents, threaded and resolved here; never sent to the agent unless
   *  someone sends one on, which makes it a note */
  comments?: Comment[]
  media: Media[]
  /** the agent's labels on what it made (raea docs/callouts.feature): a tag and a paragraph each, pointing at a place
   *  in its picture, film or scene, drawn beside it (detail/blocks/Callouts.tsx). Cleaned as they come in (model/labels) */
  labels?: Label[]
  component: Component
  /** a timeline of the item's own data, for the person to edit where they read it (raea docs/timeline.feature TL0d:
   *  a schedule, a set list, a shot plan): the timeline SDK's model as JSON, { fps, tracks: [{ id, kind, name, clips:
   *  [{ id, name, start, length, ... }] }], markers }. The feed checks it (sdk/timeline readTimeline), draws it under
   *  the item, keeps the person's edits here, and tells the agent each one. A film, a sound and a scene have their
   *  own timelines and don't need one. */
  timeline?: unknown
  /** the ACP connection that posted it; the author comes from here */
  connection: string
  /** who posted it from outside raea (raea docs/agents.feature A3b, A4b): its name and role as it states them, and the
   *  inbox it follows for what's sent on the item (~/.raea/inbox/<inbox>.jsonl). Named, it is the author, over a
   *  connection */
  by?: Poster
  /** a version made by an edit (the composition editor, a hand edit), in a few words ("cut to 12.4 s · 2 moved"): the
   *  feed shows a person's as a one-line update, and an agent's with its picture, as a preview (docs/organize.md) */
  edited?: { by: "person" | "agent"; said: string }
  /** the workspace whose project folder keeps it (its name, as the host finds folders by): stamped when it's read from
   *  that folder or first posted, and the only place it is saved back to. A project's id is its folder's name, which two
   *  workspaces can share */
  workspace?: string
}

// Type fields below are provisional: the doc hasn't settled them (J10, OPEN.md). Each is the least its view needs.
export interface WatchItem extends Base {
  type: "watch"
  duration: number
  /** the composition it was rendered from (a path on the feed's host), when an agent made it: polish revises this */
  source?: string
  /** a game's recorded play (an input log on the feed's host) this render replays: a hand edit replays it again */
  input?: string
  parts?: Part[]
}
export interface LookItem extends Base {
  type: "look"
  parts?: Part[]
}
export interface ListenItem extends Base {
  type: "listen"
  duration: number
  /** the composition it was rendered from (a path on the feed's host), when raea made it: its notes are edited here */
  source?: string
}
export interface PlayItem extends Base {
  type: "play"
  /** the game's name */
  game: string
  controls: { keys: string; does: string }[]
  /** the game's composition on the feed's host, when there is one: a play of it can be recorded and edited */
  source?: string
  /** a playable ad's exported page (`raea playable`), by its media path: played in a phone, sandboxed, instead of
   *  live on the engine (detail/views/Playable.tsx, host/playable.ts) */
  page?: string
}
/** One thing a scene item shows: a 3D scene (a composition's .tsx), a prop or a character (a component's .tsx, a
 *  model's file), by its path on the feed's host. */
export interface SceneEntry {
  id: string
  title: string
  file: string
  /** a component's export, when the file has several */
  export?: string
  /** what the poster called it ("prop", "character", "set", "shot"): a word on its card, nothing more */
  kind?: string
}
/** scene: raea 3D looked at from inside (docs/scene-feed.feature): one scene, or a board of them (a storyboard's
 *  shots, a grid of props or characters). Each opens live on the stage with a free camera, its timeline when time is
 *  part of it, comments pinned in its space, and its parts moved, drawn and re-timed in its own code. */
export interface SceneItem extends Base {
  type: "scene"
  entries: SceneEntry[]
  /** what the person changed in its code by hand since the last round went to its agent (a part moved, drawn, a key
   *  dragged, a prop set): already in the files, so never counted as edits to send; told to the agent with the next
   *  round so it keeps them, then cleared. One line a thing changed (`id`: the part and what of it), the newest state */
  byHand?: { id: string; line: string }[]
}
export interface ReadItem extends Base {
  type: "read"
  doc: string
  summary: string
  /** a script an agent posted (feed_post type read with its NAME.script.ts): raea's Script, as raea spec read it */
  script?: Script
  /** a Markdown document an agent posted (feed_post type read with a .md): its text, as written */
  text?: string
  /** the file it came from, which a next version usually writes over */
  file?: string
}
export interface TestItem extends Base {
  type: "test"
  /** runs of the same suite fold into one feed row */
  suite: string
  checks: Check[]
  data?: TestData
  /** a critique: the item it judged, and the moment polish should keep */
  of?: string
  strongest?: string
}
export interface ArtifactItem extends Base {
  type: "artifact"
  /** the agent's React file (.tsx): absolute, or a sample's path in the app (src/artifacts/samples); the host bundles it */
  source: string
  ask: string
}

/** A kind of item a plugin adds (docs/ecosystem.feature EC7): an agent posts it with feed_post (type "plugin", plugin
 *  "name#id"), and the plugin's contribution draws it, reading the JSON file posted with it as its data. */
export interface PluginItem extends Base {
  type: "plugin"
  /** the installed plugin's package name */
  plugin: string
  /** its contribution (point "item") that draws this item */
  view: string
  /** the JSON the agent posted with it (the file's contents), handed to the plugin as context().data */
  data?: unknown
}

/** One question on an ask card: what it asks, a few answers to pick from, and the asker's own guess (asserted, so the
 *  person can just correct it). `fact` is the brief fact the answer becomes. */
export interface Question {
  key: string
  fact?: string
  ask: string
  options: string[]
  guess: string
  /** a frame for an option, by option (a media path): a pick card shows its options as these frames */
  images?: Record<string, string>
  /** what each option is, to see, hear or read while answering, by option (`raea show --choice A --preview FILE`) */
  previews?: Record<string, Preview>
  /** what the whole question is about (`raea show --question Q --preview FILE`): a script to approve, a cut to judge */
  preview?: Preview
}
/** Something beside a question or one of its options, to play or read while answering (host/show.ts previewOf). */
export interface Preview {
  kind: "still" | "video" | "sound" | "read"
  /** a still's, a video's or a sound's media path */
  media?: string
  /** a video's or a sound's length, in seconds */
  duration?: number
  /** a read: a script as raea spec read it, or a Markdown document's text */
  script?: Script
  text?: string
  /** the file's name */
  name: string
}
/** ask: the Director shaping a brief, two or three questions a round. Answers go back to it; with none, it assumes. */
export interface AskItem extends Base {
  type: "ask"
  round: number
  questions: Question[]
  /** the person's answers, by question key, once sent */
  answers?: Record<string, string>
  /** a taste proposal (docs/craft-system.md, J): the answer goes to the person's taste, not the brief */
  taste?: TasteProposal
  /** a pick between directions (docs/craft-system.md, F): the answer is written to the brief's ## Direction */
  direction?: DirectionDeal
}
/** A direction the Director derived: an idea of how the piece looks and moves, with a real frame when dealt. */
export interface Direction {
  name: string
  idea: string
  palette: { ground: string; ink: string; accent: string }
  type: { display: string; text: string }
  layout: string
  camera: string
  headline: string
  kicker: string
}
/** The directions derived for a deliverable, and the three dealt by the seed. */
export interface DirectionDeal {
  deliverable: string
  directions: Direction[]
  seed: string
  dealt: number[]
  /** each dealt direction's frame (a media path), by its index */
  frames: Record<number, string>
}
/** The Director's proposed standing rule, from corrections the person made more than once. */
export interface TasteProposal {
  line: string
  /** the taste brief it goes in: taste, motion, games, sound or ui */
  file: string
  /** the taste brief's `## Section` it goes under */
  section: string
  /** a check `raea check` measures, when the rule is mechanical: `text-above 62%` */
  check?: string
  /** the fingerprint axis that could hold it (dark, clip…), when one fits: the rule is linked to it once kept */
  axis?: string
  ask: string
  /** the corrections (ids in the host's ledger) it comes from */
  of: string[]
  /** the item whose correction prompted it */
  item: string
}
/** board: a deliverable's storyboard, a `.board` file in the project (scene · on screen · narration · payoff). Its
 *  approval is the stage's #gate: nothing renders before it. */
export interface BoardItem extends Base {
  type: "board"
  file: string
  deliverable: string
  /** the .board file's text, as written */
  text: string
}
/** whiteboard: an Excalidraw scene an agent or person posts while working something out (docs/whiteboards.feature):
 *  ideas, options, references, a plan. Usually short-lived, so it's an item in the feed, not a page of its own. */
export interface WhiteboardItem extends Base {
  type: "whiteboard"
  /** its .excalidraw file in the channel's folder */
  file: string
  /** what the agent wrote: the page lays it out (whiteboard/plan.ts); none once the scene is only the file's */
  plan?: BoardPlan
  /** a ComfyUI flow's board (CF1): its workflow JSON in the project (whiteboards/NAME.comfy.json), the source of
   *  truth; the board is laid out from it (whiteboard/flow.ts) */
  flow?: string
  /** the feed items its latest run made, by the node that made each (Run again replaces them with new versions) */
  outputs?: { node: string; item: string }[]
}
/** message: what the person wrote (or said) to an agent from a feed's composer, and the agent's reply (Shane 11-12: "as
 *  if we just all of a sudden put iMessage between the cards"). Its `connection` is the chat it went to, which opens at
 *  this message. Where it is goes sent, delivered (the agent has it: its turn on it started), read (the agent is
 *  answering), then replied; the page reads that from the session as it happens (src/feed/messages.ts) and keeps it here
 *  so it's there after a reload. What the agent posts in its reply is part of the reply, not a card of its own. */
export interface MessageItem extends Base {
  type: "message"
  /** the words sent: what was typed, or what the voice note said */
  text: string
  /** when it was sent (`when` moves to the reply's time, so an answered message comes back up the feed) */
  sent: string
  /** a voice note: its file in the project's attachments/, how long it runs, and its loudness for the waveform */
  voice?: { name: string; duration: number; peaks: number[] }
  /** when its turn started: the agent has it (a message waits while the agent finishes a turn before it) */
  delivered?: string
  /** when the agent first answered anything on it: it read it and is working */
  read?: string
  /** the agent it went to (a workspace member's id): its chat can be put back from this when the page lost it */
  agent?: string
  /** a session open in a terminal it went to, by its name and inbox (feed/Composer.tsx toOutside): its receipt reads the
   *  inbox (Sent, then Read once raea's hook has handed it over), and its answer shows in that session's bubble */
  to?: { name: string; inbox?: string }
  /** the agent's reply once its turn ended: what it said, and the items it posted that turn */
  reply?: { text: string; first?: string; items: string[]; when: string }
}
/** An agent at work in a chat, in the feed (Shane 11-12: "if an agent is running currently beyond just responding to us
 *  ... we see the tool call animation ... with a way to link to that chat. and once the thread or session is done it
 *  has a done state. and if the session reopens, then we see a new bubble. if its last run is still the newest item on
 *  the feed it just continues"). One bubble for a stretch of a session's turns that nothing else in the feed came
 *  between; a turn a feed message started is that message's reply instead (MessageThread). Live from the session while
 *  it runs (feed/sessionRuns.ts), kept here when each turn ends, so its done state is there after a reload. */
export interface SessionItem extends Base {
  type: "session"
  /** a session started outside raea (a terminal, another app) that the feed shows while it's open (host/outside.ts,
   *  docs/feed-tasks.feature FT3): which one, and whether it's working or waiting at its prompt. Such a bubble has
   *  no chat in raea (`connection` is empty) and can't be stopped from here */
  outside?: { id: string; harness: string; name: string; cwd: string; inbox: string; state: "working" | "idle"; /** what it is on */ topic?: string; /** its subagents, as the host last read them */ subagents?: OutsideSubagent[]; subagentsDone?: number }
  /** the person's words that started its first turn */
  asked: string
  /** its first turn started */
  started: string
  /** the turn running now (or last) started: what the session posts from then on is drawn in the bubble */
  since: string
  /** its last turn ended; unset while one runs */
  ended?: string
  /** how the last turn ended: done, or stopped (the agent's connection closed on an error) */
  outcome?: "done" | "stopped"
  error?: string
  /** turns in this bubble */
  turns: number
  /** tool calls in its finished turns, and how many failed */
  steps: number
  failed: number
  /** what its finished turns did, as the chat's tool runs say it ("Read 4 files · Edited Feed.tsx"), and the kinds of
   *  thing they did, for the tiles */
  did?: string
  families?: string[]
  /** the agent's plan (ACP), as it last stood */
  todos?: { content: string; status: "pending" | "in_progress" | "completed" }[]
  /** the agent's last words */
  said?: string
  /** what its finished turns posted to the feed */
  posted?: string[]
  /** the agent (a workspace member's id) */
  agent?: string
}
export type Item = WatchItem | LookItem | ListenItem | PlayItem | SceneItem | ReadItem | TestItem | ArtifactItem | AskItem | BoardItem | WhiteboardItem | PluginItem | MessageItem | SessionItem

export interface World {
  projects: Project[]
  feeds: Feed[]
  agents: Agent[]
  connections: Connection[]
  libraries: Library[]
  items: Item[]
}
