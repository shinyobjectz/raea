// The slice of the Agent Client Protocol (agentclientprotocol.com) the feed speaks as the client. An agent is a process
// the feed launches and talks JSON-RPC to over stdio: the feed sends session/new and session/prompt; the agent streams
// session/update notifications back. These are those updates, spelled as the protocol spells them.

/** Text, or a resource embedded whole (how the client hands an agent context it should read, such as `raea context`). */
export type ContentBlock = { type: "text"; text: string; _meta?: { raea?: { note?: StructuredNote; /** the feed message (a MessageItem's id) this prompt carries */ message?: string; /** steered into a turn already running */ steered?: boolean } } } | { type: "resource"; resource: { uri: string; text: string; mimeType?: string } }

/** A person's note as the feed hands it to the agent: the move it asks for (one of the craft verbs, mapped from their
 *  words, which come along unchanged), what it's on, and where. Carried in a text block's `_meta`. */
export interface StructuredNote {
  verb: string
  item: string
  part?: string
  moment?: number
  words: string
}

export type ToolKind = "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "other"
export type ToolStatus = "pending" | "in_progress" | "completed" | "failed"
export interface PlanEntry {
  content: string
  priority: "high" | "medium" | "low"
  status: "pending" | "in_progress" | "completed"
}

/** What a tool call carries as it runs (ACP): text (Kimi streams its arguments as JSON here, then its answer), a diff
 *  or a terminal. Only the text is read. */
export type ToolCallContent = { type: "content"; content: { type: string; text?: string } } | { type: "diff"; path: string; oldText?: string | null; newText: string } | { type: "terminal"; terminalId: string }

export type SessionUpdate =
  | { sessionUpdate: "user_message_chunk"; content: ContentBlock }
  | { sessionUpdate: "agent_message_chunk"; content: ContentBlock }
  | { sessionUpdate: "agent_thought_chunk"; content: ContentBlock }
  | { sessionUpdate: "tool_call"; toolCallId: string; title: string; kind?: ToolKind; status?: ToolStatus; rawInput?: unknown; rawOutput?: unknown; content?: ToolCallContent[]; locations?: { path: string; line?: number }[] }
  | { sessionUpdate: "tool_call_update"; toolCallId: string; title?: string | null; kind?: ToolKind | null; status?: ToolStatus | null; rawInput?: unknown; rawOutput?: unknown; content?: ToolCallContent[] | null; locations?: { path: string; line?: number }[] | null }
  | { sessionUpdate: "plan"; entries: PlanEntry[] }
  /** the slash commands the agent offers (ACP): what the composer's / suggests */
  | { sessionUpdate: "available_commands_update"; availableCommands: AgentCommand[] }
  /** raea's own, never from an agent: the items a turn posted to the feed, added as the turn ends (src/acp/session.ts),
   *  shown as cards at the end of the turn */
  | { sessionUpdate: "raea_posted"; items: string[] }
  /** raea's own, never kept on disk: the agent's process started (its connection's ready, src/acp/session.ts), or what
   *  comes before is from one that's gone (it exited; the history read back after a reload). Background work stops
   *  with its process, so nothing from before the last of these is running (src/agent/running.ts). */
  | { sessionUpdate: "raea_process"; state: "started" | "ended" }
  /** Claude's adapter's background work (the AIR extension's asyncTasks, which host/acp/probe.ts INIT declares; the host
   *  takes these off the wire, host/acp/background.ts): a shell or monitor left running, how it goes, and how it ended */
  | { sessionUpdate: "async_task_spawned"; asyncTaskId: string; name?: string; taskType?: string; description?: string; toolCallId?: string }
  | { sessionUpdate: "async_task_progress"; asyncTaskId: string; description?: string; summary?: string; outputFilePath?: string }
  | { sessionUpdate: "async_task_state_update"; asyncTaskId: string; state: string; summary?: string }
  /** a subagent the agent started, in a session of its own (nativeSubagentSessions), and how it ended */
  | { sessionUpdate: "subagent_spawned"; subagentSessionId: string; name?: string; task?: string }
  | { sessionUpdate: "subagent_state_update"; subagentSessionId: string; state: string }

/** What a chat says when a turn fails (the agent's error, or its process gone: src/acp/session.ts), as a line of the
 *  agent's: the turn stopped there, so it's no answer to the person (src/feed/messages.ts: the message offers Send
 *  again). Kept sessions hold it as said, so it's read back by its words. */
export const turnFailed = (error: string): SessionUpdate => ({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: `\n\n(The turn failed: ${error})` } })
/** Whether a chunk of the agent's words is that failure line. */
export const isTurnFailed = (text: string) => /^\s*\(The turn failed: /.test(text)

/** A slash command the person wrote for the agent (a skill, /compact): its name and the words after it, or null. Words
 *  that start with a path (/Users/…) aren't one. */
export function commandOf(text: string): { name: string; args: string } | null {
  const m = /^\/([A-Za-z][\w.:-]*)(?:\s+([\s\S]*))?$/.exec(text.trim())
  return m ? { name: m[1], args: (m[2] ?? "").trim() } : null
}

/** A slash command an agent offers: sent as `/name input` in a prompt. */
export interface AgentCommand {
  name: string
  description?: string
  input?: { hint?: string } | null
}

/** The feed's own tools, offered to every agent it launches (as an MCP server passed in session/new: host/acp/feed-mcp.ts).
 *  An agent posts and proposes items, authors feeds and reads the brief through these; it never writes the feed's state
 *  any other way. Each has its MCP input schema, and its access (raea docs/agent-surfaces.md): PAGE when the feed's page
 *  answers it, then PERSON when a click finishes it. tools/skills.sh gen writes the skill's feed reference from these. */
const str = (description: string) => ({ type: "string", description }) as const
const TYPES = { type: "string", enum: ["watch", "look", "listen", "play", "scene", "read", "artifact"] } as const
/** feed_post's: a plugin item too, drawn by a plugin the person installed */
const POST_TYPES = { type: "string", enum: [...TYPES.enum, "plugin"] } as const
const NOTE = {
  type: "object",
  properties: {
    id: str("a short id, unique on the board, to change it by later"),
    text: str("what the card says"),
    hue: { type: "string", enum: ["yellow", "blue", "green", "pink", "violet", "gray"] },
    item: str("a feed item's id: its poster on the card, linked to the item"),
    image: str("an image's library path"),
  },
  required: ["id", "text"],
} as const
const SECTION = {
  type: "object",
  properties: { id: str("a short id, unique on the board"), title: str("the frame's name"), kind: { type: "string", enum: ["notes", "flow", "refs"] }, notes: { type: "array", items: NOTE } },
  required: ["id", "title", "notes"],
} as const
const LINK = { type: "object", properties: { from: str("a note's id"), to: str("a note's id"), label: str("words on the arrow") }, required: ["from", "to"] } as const
const PLAN = { type: "object", properties: { title: str("the board's title"), sections: { type: "array", items: SECTION }, links: { type: "array", items: LINK } }, required: ["title", "sections"] } as const
// the computer the host runs on, by its navigator as src/lib/machine.ts reads it: this file imports nothing (raea's
// tools/skills.sh evaluates it alone to write the skill's feed.md)
const PLATFORM = (globalThis as { navigator?: { platform?: string } }).navigator?.platform ?? ""
const THIS = /^Win/.test(PLATFORM) ? "this PC" : /Linux/.test(PLATFORM) ? "this computer" : "this Mac"
const THE = /^Win/.test(PLATFORM) ? "the PC" : /Linux/.test(PLATFORM) ? "the computer" : "the Mac"

export const FEED_TOOLS = {
  feed_post: {
    access: "PAGE",
    description:
      "Post an item to the project's feed: a render to watch (.mp4), a still to look at (.png/.jpg) or a storyboard of stills (look with files, in order), audio to listen to (.wav/.mp3/.m4a), a game to play (its .tsx), a 3D scene to look around in (scene: a 3D composition's or component's .tsx, or a model; with files, a board of them: a storyboard's shots, a grid of props or characters. The person moves through each one live, pins comments to points in its space, and moves, draws and re-times parts in its code), a script to read (read: its NAME.script.ts, raea's Script, which the feed shows as a screenplay and as an A/V table; or a .md for prose), or an artifact (a React .tsx of your own that the person uses in the feed: a picker, a form, a tool. Its default export is the component; it imports react, @raea/app (its item, its result back to you, comments) and its own files, nothing else; Tailwind classes use the feed's tokens; saving the file updates it in place), or an item a plugin the person installed draws (type plugin, its JSON as the file). The person sees it in the feed and leaves notes on it; a new version of an item names the one it replaces.",
    inputSchema: {
      type: "object",
      properties: {
        type: { ...POST_TYPES, description: "watch, look, listen, play, scene, read, artifact or plugin" },
        files: { type: "array", items: { type: "string" }, description: "look: a storyboard's frames after the first (file), absolute paths, in order; the person sees them side by side. scene: the other scenes, props or characters after the first, in order" },
        names: { type: "array", items: { type: "string" }, description: "scene: what each entry is called on the board, in the files' order (file first); left out, each takes its file's name" },
        plugin: str("plugin: the installed plugin and its item view, as \"@you/raea-moodboard#moodboard\"; the file is the JSON that view reads"),
        ask: str("artifact: one line on what you want from the person, shown on its card"),
        title: str("what the person sees on the card"),
        file: str("absolute path of the file to post"),
        replaces: str("the id of the item this is a new version of"),
        changed: str("with replaces: one short line on what this version changed (\"title bigger, cut the second shot\"); the card shows it beside the new picture"),
        answers: { type: "array", items: { type: "string" }, description: "with replaces: the ids of the person's comments on that item this version settles; each shows done, linked to this version" },
        export: { type: "boolean", description: "true when this is a deliverable (an export for the client or a platform): it shows under Exports in the project's Table" },
        final: { type: "boolean", description: "true when this version is ready to share with reviewers, as you'd send it: it's tagged final and offered first when the person makes a review link. Say so only when it is, after the person's notes on it are settled" },
        tags: { type: "array", items: { type: "string" }, description: "tags; key:value tags (platform:tiktok, aspect:9x16, cut:15s, market:uk) become the Table's columns, so use the same keys across a project's exports" },
        uses: { type: "array", description: "the library files it was made from (footage, stills, music)", items: { type: "object", properties: { library: str("the library's id"), path: str("the file's path in the library") }, required: ["library", "path"] } },
        controls: { type: "array", description: "play: the game's controls", items: { type: "object", properties: { keys: { type: "string" }, does: { type: "string" } }, required: ["keys", "does"] } },
        labels: {
          type: "array",
          description:
            "what each part of it is, shown as tags beside the picture that point at their place on hover: when one still holds several things (a contact sheet, a side by side, before and after, a grid of props), label each instead of naming them by position in the title. A few words each, a detail paragraph only when a tag isn't enough. Places are fractions of the picture, 0-1 from its top left",
          items: {
            type: "object",
            properties: {
              text: str("the tag, a few words (up to 60 characters)"),
              detail: str("a paragraph more, opened from the tag"),
              box: { type: "array", items: { type: "number" }, description: "x0, y0, x1, y1: the part of the picture it names" },
              point: { type: "array", items: { type: "number" }, description: "x, y: a point it names" },
              frame: { type: "number", description: "look with files: which still, from 0" },
              t: { type: "number", description: "watch: the moment it's about, seconds (with to, the span)" },
              to: { type: "number", description: "watch: the span's end, seconds" },
              part: str("scene: the part it names, by its source key or name"),
              space: { type: "array", items: { type: "number" }, description: "scene: a point in the scene's space, x, y, z metres" },
            },
            required: ["text"],
          },
        },
      },
      required: ["type", "title", "file"],
    },
  },
  feed_propose: {
    access: "PAGE, then PERSON (accept)",
    description: "Propose a planned item for the person to accept: what you would make next, before making it.",
    inputSchema: { type: "object", properties: { type: TYPES, title: str("the item you would make"), why: str("one line on why") }, required: ["type", "title"] },
  },
  comment_task: {
    access: "PAGE",
    description:
      "Mark the person's comments on an item as you work them: each edit comment they send is a task they watch in the feed. Call it with state \"working\" as you start one (sub: a subagent's name when several of you split them), and \"done\" with a one-line note when it's settled without a new version or can't be; a version that settles comments says so with feed_post's answers instead. The note that sends them lists their ids.",
    inputSchema: {
      type: "object",
      properties: {
        item: str("the item the comments are on"),
        comments: { type: "array", items: { type: "string" }, description: "the comments' ids" },
        state: { type: "string", enum: ["working", "done"], description: "working: you've started them; done: they're settled" },
        sub: str("the subagent working them, when several split the comments"),
        note: str("done: one line on what changed, or why it can't be done"),
      },
      required: ["item", "comments", "state"],
    },
  },
  item_tags: {
    access: "PAGE",
    description: "Set the tags of an item already in the project's feed (feed_items lists them with their tags), to give the project's Table its structure: key:value tags (platform:tiktok, aspect:9x16) are its columns, the tag export makes the item a deliverable, and the tag final says this version is ready to share (it's offered first for a review link; put it on the newest version only, once it is). Replaces the item's own tags.",
    inputSchema: { type: "object", properties: { item: str("the item's id"), tags: { type: "array", items: { type: "string" }, description: "its tags, whole" } }, required: ["item", "tags"] },
  },
  feed_brief: {
    access: "PAGE",
    description: "Read the project's brief as it stands now, as brief.ts (`export default brief({...})` from \"raea/brief\"): what to make, for whom, the one thing to believe and its deliverables. Its tasks are the plan's: plan_read.",
    inputSchema: { type: "object", properties: {} },
  },
  // the project's plan (raea docs/plan.feature PL5; sdk/task src/tools.ts answers them): brief.ts's `plan`,
  // the one list of its work that the person's to-do list shows. Every task is named by its id
  plan_read: {
    access: "PAGE",
    description:
      "Read the project's plan, brief.ts's `plan`: its open tasks under their stage headings, each with its id, keyword (one of the plan's keywords), priority, tags, dates, progress, the feed item it stands on and who has it, and how many are closed. full: the whole plan as well. Read it before you plan or change a task; the ids are how the other plan tools name tasks.",
    inputSchema: { type: "object", properties: { full: { type: "boolean", description: "the whole plan as well: closed tasks, notes, checkboxes" } } },
  },
  plan_add: {
    access: "PAGE",
    description:
      "Add tasks to the project's plan, in order: before work of more than one step, its steps; whatever you find left to do. Each goes under a stage heading (under: its words, made when there's none) or a task (under: its id, a subtask), or before or after a task; with none of them, at the end. A task is yours unless agents names others. Answers with the new ids and the open tasks.",
    inputSchema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          description: "the tasks, in order, each { title, under?, before?, after?, state?, priority?, tags?, deadline?, scheduled?, item?, agents?, from?, checks?, note? }: under a stage heading's words or a task's id; deadline and scheduled as YYYY-MM-DD; agents by id (you when left out); checks its checkboxes",
          items: {
            type: "object",
            properties: {
              title: str("what's to be done, in a few words"),
              under: str("a stage heading's words, or a task's id to make this its subtask"),
              before: str("a task's id: just before it"),
              after: str("a task's id: just after it"),
              state: str("todo (the default), making or review"),
              priority: str("A, B or C"),
              tags: { type: "array", items: { type: "string" }, description: "tags (a dash becomes _)" },
              deadline: str("the day it's due: YYYY-MM-DD"),
              scheduled: str("the day to start it: YYYY-MM-DD"),
              item: str("the feed item it stands on"),
              agents: { type: "array", items: { type: "string" }, description: "who has it, by agent id; you when left out, nobody with []" },
              from: str("what asked for it: a message id, or ITEM#COMMENT"),
              checks: { type: "array", items: { type: "string" }, description: "checkboxes under it: its small steps" },
              note: str("a line of text under it"),
            },
            required: ["title"],
          },
        },
      },
      required: ["tasks"],
    },
  },
  plan_update: {
    access: "PAGE",
    description:
      "Change tasks in the project's plan by id: set its keyword (one of the plan's keywords; where an open task stands is read from its item and the work on it, so it needn't be marked as you go), tick a checkbox (check: its place, 0 first) or add one, change its words, priority, tags, dates, item or who has it, add a note, move it, or remove it (a mistake only: drop work that no longer applies with plan_close). Answers with the open tasks.",
    inputSchema: {
      type: "object",
      properties: {
        changes: {
          type: "array",
          description: "the changes, in order, each { id, state?, title?, priority?, tags?, deadline?, scheduled?, item?, agents?, note?, check?, done?, add_check?, move?, remove? }: state todo, making, review, done or dropped; check a checkbox's place (0 first) to tick; move { before, after or under }",
          items: {
            type: "object",
            properties: {
              id: str("the task's id, from plan_read"),
              state: str("todo, making, review, done or dropped (or one of the plan's own keywords)"),
              title: str("new words"),
              priority: str("A, B or C; empty takes it off"),
              tags: { type: "array", items: { type: "string" }, description: "its tags, whole" },
              deadline: str("YYYY-MM-DD; empty takes it off"),
              scheduled: str("YYYY-MM-DD; empty takes it off"),
              item: str("the feed item it stands on"),
              agents: { type: "array", items: { type: "string" }, description: "who has it, by agent id, whole" },
              note: str("a line of text added under it"),
              check: { type: "number", description: "a checkbox under it by its place (0 is the first): ticked, or as done says" },
              done: { type: "boolean", description: "with check: ticked (true) or not (false)" },
              add_check: str("a checkbox added under it"),
              move: { type: "object", description: "where it goes, with its subtasks", properties: { before: str("a task's id"), after: str("a task's id"), under: str("a stage heading's words or a task's id") } },
              remove: { type: "boolean", description: "take it and its subtasks out of the plan" },
            },
            required: ["id"],
          },
        },
      },
      required: ["changes"],
    },
  },
  plan_close: {
    access: "PAGE",
    description:
      "Close a task in the project's plan when its work is done: DONE with the time (CLOSED) and the feed item it made, or dropped when it no longer applies. Close each task you finish in the turn you finish it, with the item you posted. Done with checkboxes unticked or subtasks open is refused, naming them, unless all is true. Answers with the open tasks.",
    inputSchema: {
      type: "object",
      properties: {
        id: str("the task's id, from plan_read"),
        state: str("done (the default) or dropped"),
        item: str("the feed item that did it: feed_post's answer"),
        note: str("one line on what was done, or why it was dropped"),
        all: { type: "boolean", description: "every checkbox and subtask under it is done too: they are ticked and closed with it" },
      },
      required: ["id"],
    },
  },
  workspace_read: {
    access: "PAGE (Chat only)",
    description: "Read the workspace: its channels (id, name, logline), its agents, and its repo as raea keeps it (repo: its folder, layout, and each project's path, storage and id, from .raea/workspace). Workspace sessions (Chat) only.",
    inputSchema: { type: "object", properties: {} },
  },
  channel_create: {
    access: "PAGE",
    description: "Make a channel (a client, a game, a show) from one sentence on what it is. Returns its id.",
    inputSchema: { type: "object", properties: { about: str("one sentence on what the channel is") }, required: ["about"] },
  },
  editor_selection: {
    access: "PAGE",
    description:
      "What the person has open in the composition editor right now: the composition, its version file, the playhead (seconds), the part they picked in the frame (id, name, box as fractions of the frame, any unsaved move/scale), and how many unsaved changes there are. Read it when they say \"this\", \"here\" or \"the selected one\". With a timeline open under a film, a scene or a sound, it also gives `timeline`: the item, fps, the playhead and length in frames, each track and its clips by id (start and length in frames, their speed and keyed properties), the picked clips, and how many edits stand unsent.",
    inputSchema: { type: "object", properties: {} },
  },
  editor_edit: {
    access: "PAGE",
    description:
      "Change the composition open in the editor, the way the person does, in the version they're editing: it shows on their picture and their undo takes it back, and it's saved with their changes. Move, scale or fade a part on the picture (`part`: an id from editor_selection's parts; dx/dy in pixels, scale/opacity as multipliers), or move, trim, split or delete a <Sequence> on the timeline (`clip`: an i from editor_selection's clips; from/to/split in seconds, delete: true). Or, on the open timeline, make any of its edits as one step with `ops`: a list of raea/editor operations on the clip ids and frames editor_selection's `timeline` gives (`{ op: \"split\", at: 90, ids: [\"seq-2\"] }`, `{ op: \"move\", ids, by }`, `{ op: \"trim\", id, edge: \"start\"|\"end\", to }`, `{ op: \"remove\", ids }`, `{ op: \"set\", id, set: { speed, volume, props } }`, `{ op: \"key\", id, prop, at, value, ease }`, `{ op: \"transition\", ... }`); they land in the person's undo history, the clips they touch light up, and Send carries them with the person's. One change a call (one `ops` list is one change). Read editor_selection first.",
    inputSchema: {
      type: "object",
      properties: {
        part: str("a part id from editor_selection's parts"),
        dx: { type: "number", description: "pixels right" },
        dy: { type: "number", description: "pixels down" },
        scale: { type: "number", description: "times its size now (1.2 = 20% bigger)" },
        opacity: { type: "number", description: "times its opacity now" },
        clip: { type: "number", description: "a clip's i from editor_selection's clips" },
        from: { type: "number", description: "the clip's new start, seconds" },
        to: { type: "number", description: "the clip's new end, seconds" },
        split: { type: "number", description: "split the clip here, seconds" },
        delete: { type: "boolean", description: "delete the clip" },
        ops: { type: "array", items: { type: "object" }, description: "raea/editor operations on the open timeline's clip ids (editor_selection's timeline), made as one step" },
      },
    },
  },
  feed_items: {
    access: "PAGE",
    description: "List the project's items, newest first: id, type, title, status, what each replaces, and the notes people left on it.",
    inputSchema: { type: "object", properties: {} },
  },
  whiteboard_read: {
    access: "PAGE",
    description:
      "Read a whiteboard item: its plan (what you or another agent wrote) and every element on the board by id, with its text, the frame it's in, what an arrow joins, and by: plan or person (what people drew by hand).",
    inputSchema: { type: "object", properties: { board: str("the whiteboard item's id") }, required: ["board"] },
  },
  whiteboard_write: {
    access: "PAGE",
    description:
      "For mapping, not for showing the plan: how ideas, options and references connect, a structure to rearrange. A plan the person should judge is better shown as what it will be: previz (a rough raea render, feed_post watch), a storyboard (key frames as one look item with files), or a script (read: its NAME.script.ts, shown as a screenplay or an A/V table); use those first. Make a whiteboard (a plan, with no board) or change one (board plus a plan to replace its plan, or a patch). Say what is on it and how it's grouped; the feed lays it out, so never give positions. Sections become frames side by side: notes stacks cards, flow stacks them with arrows between, refs shows feed items' posters. People's own drawing on the board is kept.",
    inputSchema: {
      type: "object",
      properties: {
        board: str("the whiteboard to change; leave out to make a new one"),
        plan: { ...PLAN, description: "the whole board" },
        patch: {
          type: "object",
          description: "changes by id to the board's plan",
          properties: {
            title: str("a new title"),
            sections: { type: "array", description: "sections added, or replaced whole by id", items: SECTION },
            notes: { type: "array", description: "notes changed by id (fields given replace the note's), added (with section and text), or moved (a new section)", items: { ...NOTE, required: ["id"], properties: { ...NOTE.properties, section: str("the section's id") } } },
            links: { type: "array", description: "links added, or relabelled", items: LINK },
            remove: { type: "array", description: "ids of sections, notes, links (FROM->TO) or any element on the board", items: { type: "string" } },
          },
        },
      },
    },
  },
  flow_board: {
    access: "PAGE",
    description:
      "Put a ComfyUI workflow (UI or API format JSON, for example one a raea gen flow ran) on a whiteboard in the feed: each node a card with its settings, links as arrows, groups as frames, input and output images beside their nodes. The workflow is copied into the project and stays the source of truth.",
    inputSchema: { type: "object", properties: { workflow: str("absolute path of the workflow's .json on this machine"), title: str("the board's title") }, required: ["workflow", "title"] },
  },
  flow_write: {
    access: "PAGE",
    description: "Change a flow board's workflow (whiteboard_read shows its nodes and settings by name): settings' values, a node's mode (on, bypass, mute), and notes. The board is laid out again from it.",
    inputSchema: {
      type: "object",
      properties: {
        board: str("the flow board's item id"),
        widgets: { type: "array", description: "settings to change", items: { type: "object", properties: { node: str("the node's id"), name: str("the setting's name"), value: { description: "its new value" } }, required: ["node", "name", "value"] } },
        modes: { type: "array", items: { type: "object", properties: { node: str("the node's id"), mode: { type: "string", enum: ["on", "bypass", "mute"] } }, required: ["node", "mode"] } },
        notes: { type: "array", description: "a Note node's new text, or a new note (no node)", items: { type: "object", properties: { node: str("a Note node's id"), text: str("the note") }, required: ["text"] } },
      },
      required: ["board"],
    },
  },
  flow_run: {
    access: "PAGE",
    description: "Run a flow board's workflow as it stands through raea gen (ComfyUI). Its outputs go on the board and into the feed as look items, each a new version of the last run's.",
    inputSchema: { type: "object", properties: { board: str("the flow board's item id") }, required: ["board"] },
  },
  // review links and collaborators (docs/review.feature R4, R5; host/share.ts): only when the person has let agents
  // share (Settings → Sharing); otherwise each answers that it isn't allowed, and says where the person turns it on
  share_link: {
    access: "PAGE, when the person allows agents to share",
    description:
      "Share an item for review: its file goes up to the person's raea storage (Pro or Team) and a link anyone can open is made, raea.io/r/<token>, where reviewers watch it and comment on the picture without an account. Hand the link on as you're asked. Sharing an item that already has a live link adds this file to it as the next version, on the same URL. Good for 30 days unless days says otherwise; downloads off unless download is true; an optional password.",
    inputSchema: {
      type: "object",
      properties: {
        item: str("the feed item to share (feed_items lists them); its media is the file"),
        title: str("what the reviewer sees as its name; the item's title when left out"),
        days: { type: "number", description: "how long the link works, 1 to 365 (30 when left out)" },
        download: { type: "boolean", description: "let reviewers download the file" },
        password: str("a password reviewers must give"),
      },
      required: ["item"],
    },
  },
  share_links: {
    access: "PAGE, when the person allows agents to share",
    description: "List the person's review links, newest first: each one's url, item, state (live, expired, stopped), views, comments from reviewers, approval and expiry. With item, that item's alone. With link, one link in full: its versions, every comment (guest is a reviewer's) and who viewed it.",
    inputSchema: { type: "object", properties: { item: str("only this item's links"), link: str("one link's id, in full") } },
  },
  share_change: {
    access: "PAGE, when the person allows agents to share",
    description: "Change a live review link: its title, how many more days it works (from now), downloads on or off, its password (an empty string takes it off). Or stop it (stop: true): the link stops working for everyone at once. Or answer a reviewer's comment on it (reply, with parent: the comment's id), or mark one resolved.",
    inputSchema: {
      type: "object",
      properties: {
        link: str("the link's id (share_links lists them)"),
        title: str("its new title"),
        days: { type: "number", description: "it works this many days from now, 1 to 365" },
        download: { type: "boolean", description: "let reviewers download the file" },
        password: str("a new password; empty to take it off"),
        stop: { type: "boolean", description: "stop sharing: the link stops working" },
        reply: str("an answer to show on the link's page"),
        parent: str("the comment it answers"),
        resolve: str("a comment's id to mark resolved"),
      },
      required: ["link"],
    },
  },
  // a bug in raea itself, sent as `raea bug` sends it (host/bug.ts): answered by the host, page or no page
  bug_report: {
    access: "HOST",
    description:
      "Tell raea about a bug you found in raea itself: a raea command that fails or hangs, a wrong result, help or a guide that says one thing while raea does another. Not for a bug in your own composition. Words only: paths, emails and keys are taken out before it's sent, and the same bug again is counted on the first report. Then carry on with a workaround.",
    inputSchema: {
      type: "object",
      properties: {
        title: str("what's wrong, in a line"),
        text: str("what you did, what you expected, what happened"),
        command: str("the raea command that went wrong, when there was one"),
        error: str("what it printed"),
        dry_run: { type: "boolean", description: "show what would be sent, and send nothing" },
      },
      required: ["title", "text"],
    },
  },
  // storage (docs/storage.md, raea's SOP for old video; host/storage/agent.ts): answered by the app's helper on this
  // computer, page or no page. An agent looks and lists; the person confirms anything that moves
  storage_status: {
    access: "HOST",
    description:
      `What raea keeps on ${THIS} and in its cloud: every byte by place (projects' files, Git LFS's second copies, the feed's renders, drafts, light copies, playback copies), the cloud's room on the person's plan, and this project's media files each with its state: synced (here and in raea's cloud), upload (committed, not sent yet), uncommitted (new or changed), cloud (only in raea's cloud: a pointer here, back when opened), local (${THIS} only: Free, or not saved to raea), unchecked (raea's cloud couldn't be asked). Read it before rendering big or when the person asks where space went.`,
    inputSchema: { type: "object", properties: { max: { type: "number", description: "how many of the project's files to list, biggest first (50 when left out)" } } },
  },
  storage_plan: {
    access: "HOST",
    description:
      "A dry run of old and unused files: feed renders no item mentions (class render; unowned for ones posted before raea recorded who posted them, which a workspace outside raea's folder could still name), earlier versions (NAME-v1 beside a newer NAME-v2) in a project's out/ that nothing mentions, frame folders and half-written .part files a render left. Each with its path, size, class and why, how many files in which workspaces raea read for their names (written out, URL-encoded, or fitting a template like out/shot-${i}.mp4), and the list's id. Never listed: anything mentioned, final work (final, master, export, deliver, approved anywhere in its name), a file without an explicit -vN in out/ (shot-1, spot-30 are different files), the newest of a name's versions, anything opened or changed in the last week, a project's sources. Moves nothing.",
    inputSchema: { type: "object", properties: { max: { type: "number", description: "how many candidates to list, biggest first (300 when left out)" } } },
  },
  storage_trash: {
    access: "HOST, then PERSON (they confirm in Settings › Storage)",
    description:
      "Ask the person to move files from a storage_plan list to the Trash. Moves nothing itself: the list shows in Settings › Storage › Old and unused, ticked, and the person moves it (each file checked again, then to the Trash, where Put Back returns it) or keeps it. Show the person the list in your reply first, and call this only with the paths they agreed to. Never rm or overwrite a render or a project's file yourself.",
    inputSchema: {
      type: "object",
      properties: {
        plan: str("the list's id, from storage_plan"),
        paths: { type: "array", items: { type: "string" }, description: "the paths from that list the person agreed to" },
        why: str("one line the person sees with the list"),
      },
      required: ["plan", "paths"],
    },
  },
  footage_add: {
    access: "HOST",
    description:
      `Bring footage, sounds or stills into this project's assets/footage/ by their paths (files, or folders of them). Without go, a dry run: each clip, where it lands, and whether it's a clone (same APFS disk: takes no space) or a copy (another disk: its full size), refused if a copy would leave ${THE} under its reserve. With go: true, the clips are cloned in. For a drive or an archive that should stay where it is, ask the person to link it as a library instead (Library → New library).`,
    inputSchema: {
      type: "object",
      properties: {
        files: { type: "array", items: { type: "string" }, description: "absolute paths of the clips or folders" },
        go: { type: "boolean", description: "true: add them (after a dry run you've read); left out: the dry run only" },
      },
      required: ["files"],
    },
  },
  // the person's rules (host/rules-tools.ts): their taste, the workspace's house rules and
  // the project's own, as one tree that Fingerprint › Rules shows them; answered by the app's helper, page or no page
  rules_read: {
    access: "HOST",
    description:
      "Read every rule this project's work follows, nearest first: the project's own (its taste.ts), the workspace's house rules, then the person's taste (taste.ts for everything, then motion, games, sound and ui). Each rule has its words, its section, and when known: when it applies, what checks it (a check raea measures, a script in the project, a fingerprint axis), and who wrote it (an agent's rule the person hasn't kept yet says waiting). With the fingerprint that judges the project and its axes. Read it before you start, and again before you post: the person changes rules in Fingerprint › Rules while you work.",
    inputSchema: { type: "object", properties: {} },
  },
  rule_add: {
    access: "HOST",
    description:
      "Add a standing rule to the project's rules (or the workspace's house rules, level workspace), when the person states a preference that should hold for all of this work from now (\"make this a rule\", \"always…\", \"never again…\", \"note that for later\"), not a fix for one item. One plain sentence that holds for future work, with when it applies. It holds at once, written to the project's taste.ts and committed; the person sees it under Waiting for you in Fingerprint › Rules, where they keep, change or drop it, or move it into their own taste. Never for the person's own taste: they move a rule up themselves. check only when raea can measure the rule; axis when one of the fingerprint's axes (rules_read lists them) names what it guards against; run for a script in the project that exits 0 while the rule holds.",
    inputSchema: {
      type: "object",
      properties: {
        text: str("the rule, one plain sentence in the person's terms (\"Words never cover the action.\")"),
        when: str("when it applies, the \"if this\" (\"a line is on screen in a 9:16 ad\"); left out, always"),
        why: str("one line: what the person said or did that makes it a rule"),
        section: str("its section: a topic (Sound, Captions, Camera) or Always or Never; Always when left out"),
        check: str("a check raea measures, as FORM VALUE: text-hold S, text-above P%, text-below P%, text-margin N, loudness L, still-max S"),
        run: str("a script in the project's (or workspace's) folder, by its path there, that takes the file and exits 0 while the rule holds"),
        axis: str("the fingerprint axis that holds it (clip, dark…), from rules_read"),
        level: { type: "string", enum: ["project", "workspace"], description: "project (the default) or workspace" },
      },
      required: ["text", "why"],
    },
  },
  project_collaborators: {
    access: "PAGE, when the person allows agents to share",
    description: "The people invited into this project (Team): list them, invite someone who has a raea account by their GitHub username or email (they reach the project's media once they accept, and the person's GitHub adds them to its repo), or remove someone.",
    inputSchema: {
      type: "object",
      properties: {
        invite: str("a GitHub username or email to invite"),
        remove: str("a collaborator's user id to remove (the list gives it)"),
      },
    },
  },
} as const
export type FeedTool = keyof typeof FEED_TOOLS

/** Agents offered when one is added, by their id in the ACP registry (agentclientprotocol.com/registry); the feed's
 *  host resolves each to a launch command on this machine. Anything else is a custom command. */
export const LAUNCH_PRESETS = [
  { id: "kimi", label: "Kimi" },
  { id: "claude-acp", label: "Claude" },
  { id: "codex-acp", label: "Codex" },
  // Google's AI: Antigravity, which replaced Gemini CLI for personal Google accounts (host/acp/registry.ts SUCCESSORS)
  { id: "gemini", label: "Google Antigravity" },
] as const
