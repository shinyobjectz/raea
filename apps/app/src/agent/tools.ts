// raea's tools as the agent editor lists them: FEED_TOOLS (src/acp/protocol.ts) in groups, each with a few plain words
// on what it lets the agent do. tools.test.ts fails when a tool is added to FEED_TOOLS and not here, so the editor
// never hides one. An agent's own tools (reading files, running commands, the web) are its CLI's, not these: what it
// may touch on disk is the editor's Files choice (Launch.allowFolder).
import { FEED_TOOLS, type FeedTool } from "@/acp/protocol"
import { osWords } from "@/lib/machine"

export interface ToolGroup {
  id: string
  label: string
  /** one line: what the group lets an agent do */
  does: string
  tools: { name: FeedTool; label: string }[]
}

// the groups as written, by name; a name FEED_TOOLS doesn't have (yet, or any more) is left out below
const GROUPS: (Omit<ToolGroup, "tools"> & { tools: { name: string; label: string }[] })[] = [
  {
    id: "feed",
    label: "Feed",
    does: "Post its work to the project's feed and read what's there",
    tools: [
      { name: "feed_post", label: "Post renders, stills, audio and games" },
      { name: "feed_propose", label: "Propose what it would make next, for you to accept" },
      { name: "feed_items", label: "Read the feed and the notes left on it" },
      { name: "comment_task", label: "Mark comments working and done" },
      { name: "item_tags", label: "Tag items" },
      { name: "feed_brief", label: "Read the brief" },
    ],
  },
  {
    id: "plan",
    label: "Plan",
    does: "Keep the project's plan (brief.ts's `plan`), the to-do list you see: plan the work, mark tasks as it goes, close them with what it made",
    tools: [
      { name: "plan_read", label: "Read the plan" },
      { name: "plan_add", label: "Add tasks" },
      { name: "plan_update", label: "Mark, tick and change tasks" },
      { name: "plan_close", label: "Close tasks with what they made" },
    ],
  },
  {
    id: "boards",
    label: "Whiteboards and flows",
    does: "Plan on whiteboards and run ComfyUI flows through raea gen",
    tools: [
      { name: "whiteboard_read", label: "Read whiteboards" },
      { name: "whiteboard_write", label: "Make and change whiteboards" },
      { name: "flow_board", label: "Put a workflow on a board" },
      { name: "flow_write", label: "Change a flow's settings" },
      { name: "flow_run", label: "Run a flow (raea gen; may spend)" },
    ],
  },
  {
    id: "sharing",
    label: "Sharing",
    does: "Share review links and invite people into the project, once you let agents share (Settings → Sharing)",
    tools: [
      { name: "share_link", label: "Share an item for review" },
      { name: "share_links", label: "Read your links, their views and comments" },
      { name: "share_change", label: "Change or stop a link, answer reviewers" },
      { name: "project_collaborators", label: "Invite and remove collaborators (Team)" },
    ],
  },
  {
    id: "storage",
    label: "Storage",
    does: osWords("See what raea keeps on this Mac and in the cloud, list old files for you to move to the Trash, and bring footage in"),
    tools: [
      { name: "storage_status", label: "See storage and what's synced" },
      { name: "storage_plan", label: "List old and unused files (moves nothing)" },
      { name: "storage_trash", label: "Ask you to move files to the Trash" },
      { name: "footage_add", label: "Clone footage into the project" },
    ],
  },
  {
    id: "rules",
    label: "Rules and fingerprint",
    does: "Read the rules its work follows, and add your standing preferences to the project for you to keep",
    tools: [
      { name: "rules_read", label: "Read the rules and the fingerprint's axes" },
      { name: "rule_add", label: "Add a rule to the project, for you to keep" },
    ],
  },
  {
    id: "editor",
    label: "Composition editor",
    does: "See and change what's open in the editor, as you would",
    tools: [
      { name: "editor_selection", label: "See what you have open" },
      { name: "editor_edit", label: "Edit the open composition" },
    ],
  },
  {
    id: "workspace",
    label: "Workspace",
    does: "Read the workspace and make new projects",
    tools: [
      { name: "workspace_read", label: "Read the workspace (in Chat)" },
      { name: "channel_create", label: "Make a project" },
    ],
  },
  {
    id: "raea",
    label: "raea",
    does: "Tell raea about a bug it finds in raea itself (words only)",
    tools: [{ name: "bug_report", label: "Report a bug in raea" }],
  },
]

export const ALL_TOOLS = Object.keys(FEED_TOOLS) as FeedTool[]

const known = new Set<string>(ALL_TOOLS)
/** The groups, each with only the tools FEED_TOOLS has; a tool no group names lands in Other, so none is hidden. */
export const TOOL_GROUPS: ToolGroup[] = (() => {
  const groups = GROUPS.map((g) => ({ ...g, tools: g.tools.filter((t) => known.has(t.name)) as ToolGroup["tools"] })).filter((g) => g.tools.length)
  const named = new Set(groups.flatMap((g) => g.tools.map((t) => t.name)))
  const rest = ALL_TOOLS.filter((t) => !named.has(t))
  return rest.length ? [...groups, { id: "other", label: "Other", does: "raea's other tools", tools: rest.map((name) => ({ name, label: name })) }] : groups
})()

/** What an agent's launch allows: every tool when none is set. */
export const allowed = (tools: string[] | undefined): Set<string> => new Set(tools ?? ALL_TOOLS)

/** What to keep on the launch for a set of ticked tools: nothing when all are ticked, so tools added later reach it. */
export const toolsToKeep = (ticked: Set<string>): string[] | undefined => (ALL_TOOLS.every((t) => ticked.has(t)) ? undefined : ALL_TOOLS.filter((t) => ticked.has(t)))
