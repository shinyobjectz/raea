// The slice of the Agent Client Protocol (agentclientprotocol.com) the feed speaks as the client. An agent is a process
// the feed launches and talks JSON-RPC to over stdio: the feed sends session/new and session/prompt; the agent streams
// session/update notifications back. These are those updates, spelled as the protocol spells them.
import { type Prompt, say } from "../../../../zoo/prompts.ts"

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
 *  answers it, then PERSON when a click finishes it. Every description, a tool's and each input's, is a key of
 *  zoo/prompts/tool.feed.md (a Prompt: a literal here doesn't compile); tools/skills.sh gen writes the skill's feed
 *  reference from these. */
type Schema = { readonly type?: string; readonly description?: Prompt; readonly enum?: readonly string[]; readonly properties?: { readonly [name: string]: Schema }; readonly items?: Schema; readonly required?: readonly string[] }
interface FeedToolRecord {
  readonly access: string
  readonly description: Prompt
  readonly inputSchema: Schema
}
const str = (description: Prompt) => ({ type: "string", description }) as const
const TYPES = { type: "string", enum: ["watch", "look", "listen", "play", "scene", "read", "artifact"] } as const
/** feed_post's: a plugin item too, drawn by a plugin the person installed */
const POST_TYPES = { type: "string", enum: [...TYPES.enum, "plugin"] } as const
const NOTE = {
  type: "object",
  properties: {
    id: str(say("tool.feed.board.note.id")),
    text: str(say("tool.feed.board.note.text")),
    hue: { type: "string", enum: ["yellow", "blue", "green", "pink", "violet", "gray"] },
    item: str(say("tool.feed.board.note.item")),
    image: str(say("tool.feed.board.note.image")),
  },
  required: ["id", "text"],
} as const
const SECTION = {
  type: "object",
  properties: { id: str(say("tool.feed.board.section.id")), title: str(say("tool.feed.board.section.title")), kind: { type: "string", enum: ["notes", "flow", "refs"] }, notes: { type: "array", items: NOTE } },
  required: ["id", "title", "notes"],
} as const
const LINK = { type: "object", properties: { from: str(say("tool.feed.board.link.from")), to: str(say("tool.feed.board.link.to")), label: str(say("tool.feed.board.link.label")) }, required: ["from", "to"] } as const
const PLAN = { type: "object", properties: { title: str(say("tool.feed.board.title")), sections: { type: "array", items: SECTION }, links: { type: "array", items: LINK } }, required: ["title", "sections"] } as const
// the computer the host runs on, by its navigator as src/lib/machine.ts reads it: this file imports only the registry
// (raea's tools/skills.sh evaluates it to write the skill's feed.md)
const PLATFORM = (globalThis as { navigator?: { platform?: string } }).navigator?.platform ?? ""
const THIS = /^Win/.test(PLATFORM) ? "this PC" : /Linux/.test(PLATFORM) ? "this computer" : "this Mac"
const THE = /^Win/.test(PLATFORM) ? "the PC" : /Linux/.test(PLATFORM) ? "the computer" : "the Mac"

export const FEED_TOOLS = {
  feed_post: {
    access: "PAGE",
    description: say("tool.feed.feed_post"),
    inputSchema: {
      type: "object",
      properties: {
        type: { ...POST_TYPES, description: say("tool.feed.feed_post.type") },
        files: { type: "array", items: { type: "string" }, description: say("tool.feed.feed_post.files") },
        names: { type: "array", items: { type: "string" }, description: say("tool.feed.feed_post.names") },
        plugin: str(say("tool.feed.feed_post.plugin")),
        ask: str(say("tool.feed.feed_post.ask")),
        title: str(say("tool.feed.feed_post.title")),
        file: str(say("tool.feed.feed_post.file")),
        replaces: str(say("tool.feed.feed_post.replaces")),
        changed: str(say("tool.feed.feed_post.changed")),
        answers: { type: "array", items: { type: "string" }, description: say("tool.feed.feed_post.answers") },
        export: { type: "boolean", description: say("tool.feed.feed_post.export") },
        final: { type: "boolean", description: say("tool.feed.feed_post.final") },
        tags: { type: "array", items: { type: "string" }, description: say("tool.feed.feed_post.tags") },
        uses: { type: "array", description: say("tool.feed.feed_post.uses"), items: { type: "object", properties: { library: str(say("tool.feed.feed_post.uses.library")), path: str(say("tool.feed.feed_post.uses.path")) }, required: ["library", "path"] } },
        controls: { type: "array", description: say("tool.feed.feed_post.controls"), items: { type: "object", properties: { keys: { type: "string" }, does: { type: "string" } }, required: ["keys", "does"] } },
        labels: {
          type: "array",
          description: say("tool.feed.feed_post.labels"),
          items: {
            type: "object",
            properties: {
              text: str(say("tool.feed.feed_post.labels.text")),
              detail: str(say("tool.feed.feed_post.labels.detail")),
              box: { type: "array", items: { type: "number" }, description: say("tool.feed.feed_post.labels.box") },
              point: { type: "array", items: { type: "number" }, description: say("tool.feed.feed_post.labels.point") },
              frame: { type: "number", description: say("tool.feed.feed_post.labels.frame") },
              t: { type: "number", description: say("tool.feed.feed_post.labels.t") },
              to: { type: "number", description: say("tool.feed.feed_post.labels.to") },
              part: str(say("tool.feed.feed_post.labels.part")),
              space: { type: "array", items: { type: "number" }, description: say("tool.feed.feed_post.labels.space") },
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
    description: say("tool.feed.feed_propose"),
    inputSchema: { type: "object", properties: { type: TYPES, title: str(say("tool.feed.feed_propose.title")), why: str(say("tool.feed.feed_propose.why")) }, required: ["type", "title"] },
  },
  comment_task: {
    access: "PAGE",
    description: say("tool.feed.comment_task"),
    inputSchema: {
      type: "object",
      properties: {
        item: str(say("tool.feed.comment_task.item")),
        comments: { type: "array", items: { type: "string" }, description: say("tool.feed.comment_task.comments") },
        state: { type: "string", enum: ["working", "done"], description: say("tool.feed.comment_task.state") },
        sub: str(say("tool.feed.comment_task.sub")),
        note: str(say("tool.feed.comment_task.note")),
      },
      required: ["item", "comments", "state"],
    },
  },
  item_tags: {
    access: "PAGE",
    description: say("tool.feed.item_tags"),
    inputSchema: { type: "object", properties: { item: str(say("tool.feed.item_tags.item")), tags: { type: "array", items: { type: "string" }, description: say("tool.feed.item_tags.tags") } }, required: ["item", "tags"] },
  },
  feed_brief: {
    access: "PAGE",
    description: say("tool.feed.feed_brief"),
    inputSchema: { type: "object", properties: {} },
  },
  // the project's plan (raea docs/plan.feature PL5; sdk/task src/tools.ts answers them): brief.ts's `plan`,
  // the one list of its work that the person's to-do list shows. Every task is named by its id
  plan_read: {
    access: "PAGE",
    description: say("tool.feed.plan_read"),
    inputSchema: { type: "object", properties: { full: { type: "boolean", description: say("tool.feed.plan_read.full") } } },
  },
  plan_add: {
    access: "PAGE",
    description: say("tool.feed.plan_add"),
    inputSchema: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          description: say("tool.feed.plan_add.tasks"),
          items: {
            type: "object",
            properties: {
              title: str(say("tool.feed.plan_add.tasks.title")),
              under: str(say("tool.feed.plan_add.tasks.under")),
              before: str(say("tool.feed.plan_add.tasks.before")),
              after: str(say("tool.feed.plan_add.tasks.after")),
              state: str(say("tool.feed.plan_add.tasks.state")),
              priority: str(say("tool.feed.plan_add.tasks.priority")),
              tags: { type: "array", items: { type: "string" }, description: say("tool.feed.plan_add.tasks.tags") },
              deadline: str(say("tool.feed.plan_add.tasks.deadline")),
              scheduled: str(say("tool.feed.plan_add.tasks.scheduled")),
              item: str(say("tool.feed.plan_add.tasks.item")),
              agents: { type: "array", items: { type: "string" }, description: say("tool.feed.plan_add.tasks.agents") },
              from: str(say("tool.feed.plan_add.tasks.from")),
              checks: { type: "array", items: { type: "string" }, description: say("tool.feed.plan_add.tasks.checks") },
              note: str(say("tool.feed.plan_add.tasks.note")),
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
    description: say("tool.feed.plan_update"),
    inputSchema: {
      type: "object",
      properties: {
        changes: {
          type: "array",
          description: say("tool.feed.plan_update.changes"),
          items: {
            type: "object",
            properties: {
              id: str(say("tool.feed.plan_update.changes.id")),
              state: str(say("tool.feed.plan_update.changes.state")),
              title: str(say("tool.feed.plan_update.changes.title")),
              priority: str(say("tool.feed.plan_update.changes.priority")),
              tags: { type: "array", items: { type: "string" }, description: say("tool.feed.plan_update.changes.tags") },
              deadline: str(say("tool.feed.plan_update.changes.deadline")),
              scheduled: str(say("tool.feed.plan_update.changes.scheduled")),
              item: str(say("tool.feed.plan_update.changes.item")),
              agents: { type: "array", items: { type: "string" }, description: say("tool.feed.plan_update.changes.agents") },
              note: str(say("tool.feed.plan_update.changes.note")),
              check: { type: "number", description: say("tool.feed.plan_update.changes.check") },
              done: { type: "boolean", description: say("tool.feed.plan_update.changes.done") },
              add_check: str(say("tool.feed.plan_update.changes.add_check")),
              move: { type: "object", description: say("tool.feed.plan_update.changes.move"), properties: { before: str(say("tool.feed.plan_update.changes.move.before")), after: str(say("tool.feed.plan_update.changes.move.after")), under: str(say("tool.feed.plan_update.changes.move.under")) } },
              remove: { type: "boolean", description: say("tool.feed.plan_update.changes.remove") },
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
    description: say("tool.feed.plan_close"),
    inputSchema: {
      type: "object",
      properties: {
        id: str(say("tool.feed.plan_close.id")),
        state: str(say("tool.feed.plan_close.state")),
        item: str(say("tool.feed.plan_close.item")),
        note: str(say("tool.feed.plan_close.note")),
        all: { type: "boolean", description: say("tool.feed.plan_close.all") },
      },
      required: ["id"],
    },
  },
  workspace_read: {
    access: "PAGE (Chat only)",
    description: say("tool.feed.workspace_read"),
    inputSchema: { type: "object", properties: {} },
  },
  channel_create: {
    access: "PAGE",
    description: say("tool.feed.channel_create"),
    inputSchema: { type: "object", properties: { about: str(say("tool.feed.channel_create.about")) }, required: ["about"] },
  },
  editor_selection: {
    access: "PAGE",
    description: say("tool.feed.editor_selection"),
    inputSchema: { type: "object", properties: {} },
  },
  editor_edit: {
    access: "PAGE",
    description: say("tool.feed.editor_edit"),
    inputSchema: {
      type: "object",
      properties: {
        part: str(say("tool.feed.editor_edit.part")),
        dx: { type: "number", description: say("tool.feed.editor_edit.dx") },
        dy: { type: "number", description: say("tool.feed.editor_edit.dy") },
        scale: { type: "number", description: say("tool.feed.editor_edit.scale") },
        opacity: { type: "number", description: say("tool.feed.editor_edit.opacity") },
        clip: { type: "number", description: say("tool.feed.editor_edit.clip") },
        from: { type: "number", description: say("tool.feed.editor_edit.from") },
        to: { type: "number", description: say("tool.feed.editor_edit.to") },
        split: { type: "number", description: say("tool.feed.editor_edit.split") },
        delete: { type: "boolean", description: say("tool.feed.editor_edit.delete") },
        ops: { type: "array", items: { type: "object" }, description: say("tool.feed.editor_edit.ops") },
      },
    },
  },
  feed_items: {
    access: "PAGE",
    description: say("tool.feed.feed_items"),
    inputSchema: { type: "object", properties: {} },
  },
  whiteboard_read: {
    access: "PAGE",
    description: say("tool.feed.whiteboard_read"),
    inputSchema: { type: "object", properties: { board: str(say("tool.feed.whiteboard_read.board")) }, required: ["board"] },
  },
  whiteboard_write: {
    access: "PAGE",
    description: say("tool.feed.whiteboard_write"),
    inputSchema: {
      type: "object",
      properties: {
        board: str(say("tool.feed.whiteboard_write.board")),
        plan: { ...PLAN, description: say("tool.feed.whiteboard_write.plan") },
        patch: {
          type: "object",
          description: say("tool.feed.whiteboard_write.patch"),
          properties: {
            title: str(say("tool.feed.whiteboard_write.patch.title")),
            sections: { type: "array", description: say("tool.feed.whiteboard_write.patch.sections"), items: SECTION },
            notes: { type: "array", description: say("tool.feed.whiteboard_write.patch.notes"), items: { ...NOTE, required: ["id"], properties: { ...NOTE.properties, section: str(say("tool.feed.whiteboard_write.patch.notes.section")) } } },
            links: { type: "array", description: say("tool.feed.whiteboard_write.patch.links"), items: LINK },
            remove: { type: "array", description: say("tool.feed.whiteboard_write.patch.remove"), items: { type: "string" } },
          },
        },
      },
    },
  },
  // review links and collaborators (docs/review.feature R4, R5; host/share.ts): only when the person has let agents
  // share (Settings → Sharing); otherwise each answers that it isn't allowed, and says where the person turns it on
  share_link: {
    access: "PAGE, when the person allows agents to share",
    description: say("tool.feed.share_link"),
    inputSchema: {
      type: "object",
      properties: {
        item: str(say("tool.feed.share_link.item")),
        title: str(say("tool.feed.share_link.title")),
        days: { type: "number", description: say("tool.feed.share_link.days") },
        download: { type: "boolean", description: say("tool.feed.share_link.download") },
        password: str(say("tool.feed.share_link.password")),
      },
      required: ["item"],
    },
  },
  share_links: {
    access: "PAGE, when the person allows agents to share",
    description: say("tool.feed.share_links"),
    inputSchema: { type: "object", properties: { item: str(say("tool.feed.share_links.item")), link: str(say("tool.feed.share_links.link")) } },
  },
  share_change: {
    access: "PAGE, when the person allows agents to share",
    description: say("tool.feed.share_change"),
    inputSchema: {
      type: "object",
      properties: {
        link: str(say("tool.feed.share_change.link")),
        title: str(say("tool.feed.share_change.title")),
        days: { type: "number", description: say("tool.feed.share_change.days") },
        download: { type: "boolean", description: say("tool.feed.share_change.download") },
        password: str(say("tool.feed.share_change.password")),
        stop: { type: "boolean", description: say("tool.feed.share_change.stop") },
        reply: str(say("tool.feed.share_change.reply")),
        parent: str(say("tool.feed.share_change.parent")),
        resolve: str(say("tool.feed.share_change.resolve")),
      },
      required: ["link"],
    },
  },
  // a bug in raea itself, sent as `raea bug` sends it (host/bug.ts): answered by the host, page or no page
  bug_report: {
    access: "HOST",
    description: say("tool.feed.bug_report"),
    inputSchema: {
      type: "object",
      properties: {
        title: str(say("tool.feed.bug_report.title")),
        text: str(say("tool.feed.bug_report.text")),
        command: str(say("tool.feed.bug_report.command")),
        error: str(say("tool.feed.bug_report.error")),
        dry_run: { type: "boolean", description: say("tool.feed.bug_report.dry_run") },
      },
      required: ["title", "text"],
    },
  },
  // storage (docs/storage.md, raea's SOP for old video; host/storage/agent.ts): answered by the app's helper on this
  // computer, page or no page. An agent looks and lists; the person confirms anything that moves
  storage_status: {
    access: "HOST",
    description: say("tool.feed.storage_status", { this_computer: THIS }),
    inputSchema: { type: "object", properties: { max: { type: "number", description: say("tool.feed.storage_status.max") } } },
  },
  storage_plan: {
    access: "HOST",
    description: say("tool.feed.storage_plan"),
    inputSchema: { type: "object", properties: { max: { type: "number", description: say("tool.feed.storage_plan.max") } } },
  },
  storage_trash: {
    access: "HOST, then PERSON (they confirm in Settings › Storage)",
    description: say("tool.feed.storage_trash"),
    inputSchema: {
      type: "object",
      properties: {
        plan: str(say("tool.feed.storage_trash.plan")),
        paths: { type: "array", items: { type: "string" }, description: say("tool.feed.storage_trash.paths") },
        why: str(say("tool.feed.storage_trash.why")),
      },
      required: ["plan", "paths"],
    },
  },
  footage_add: {
    access: "HOST",
    description: say("tool.feed.footage_add", { the_computer: THE }),
    inputSchema: {
      type: "object",
      properties: {
        files: { type: "array", items: { type: "string" }, description: say("tool.feed.footage_add.files") },
        go: { type: "boolean", description: say("tool.feed.footage_add.go") },
      },
      required: ["files"],
    },
  },
  // the person's rules (host/rules-tools.ts): their taste, the workspace's house rules and
  // the project's own, as one tree; answered by the app's helper, page or no page
  rules_read: {
    access: "HOST",
    description: say("tool.feed.rules_read"),
    inputSchema: { type: "object", properties: {} },
  },
  rule_add: {
    access: "HOST",
    description: say("tool.feed.rule_add"),
    inputSchema: {
      type: "object",
      properties: {
        text: str(say("tool.feed.rule_add.text")),
        when: str(say("tool.feed.rule_add.when")),
        why: str(say("tool.feed.rule_add.why")),
        section: str(say("tool.feed.rule_add.section")),
        check: str(say("tool.feed.rule_add.check")),
        run: str(say("tool.feed.rule_add.run")),
        level: { type: "string", enum: ["project", "workspace"], description: say("tool.feed.rule_add.level") },
      },
      required: ["text", "why"],
    },
  },
  project_collaborators: {
    access: "PAGE, when the person allows agents to share",
    description: say("tool.feed.project_collaborators"),
    inputSchema: {
      type: "object",
      properties: {
        invite: str(say("tool.feed.project_collaborators.invite")),
        remove: str(say("tool.feed.project_collaborators.remove")),
      },
    },
  },
} as const satisfies Record<string, FeedToolRecord>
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
