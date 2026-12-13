// Every thing in raea a person might right-click (Shane 11-10: "inventory of anything a user might think has a right
// click context window ... so we know exactly what, when and where a context window is relevant"). One entry a surface:
// what the thing is, where it's drawn, when its menu applies, and its actions in the order the menu shows them,
// grouped. The menus are drawn from here (ObjectMenu.tsx): a right-click and a thing's "…" button show the same
// actions, in the same order, under the same names. `built` surfaces are wired (catalog.test.ts finds each one's
// ObjectMenu in the source); `planned` ones are the next to wire, with the actions they'll have.
import { OS, osWords } from "@/lib/machine"

/** a menu's sections, in this order, each set off by a line */
export const GROUPS = ["open", "make", "edit", "copy", "organize", "quiet", "remove"] as const
export type Group = (typeof GROUPS)[number]

export interface ActionSpec {
  id: string
  /** the row's words when the caller doesn't say them (a state's own words, Pin or Unpin, come from the caller) */
  label: string
  group: Group
  /** what it does, for this inventory and the row's help */
  does: string
}

export interface Surface {
  id: string
  /** the thing right-clicked */
  what: string
  /** the component(s) that draw it */
  where: string
  /** when it has a menu (some things have one only in some states) */
  when: string
  /** retired: its surface was v2's shell (its sidebar, feed and project folders), gone in raea.app v3 (docs/app-v3.md
   *  phase 4); kept so its actions' words stay one list while v3's places take them up */
  status: "built" | "planned" | "retired"
  actions: ActionSpec[]
}

const a = (id: string, label: string, group: Group, does: string): ActionSpec => ({ id, label, group, does })

// the actions many things share
const copyName = a("copy-name", "Copy name", "copy", "its name onto the clipboard")
const copyPath = a("copy-path", "Copy path", "copy", "its file's path in the project onto the clipboard")
// Shane 11-14: "a copy ref that allows any agent to know exactly what thing i am talking about" (host/ref.ts)
const copyRef = a("copy-ref", "Copy reference", "copy", "one line telling any agent exactly which this is: its kind, name and id, its project and workspace, and where it lives")
const reveal = a("reveal", "Show in Finder", "open", "its file selected in a Finder window")
const openApp = a("open-app", "Open in its app", "open", OS === "mac" ? "its file in the Mac's app for that kind (a code editor, Preview, QuickTime)" : "its file in the app this computer opens that kind in (a code editor, a picture viewer, a video player)")
const pinTop = a("pin", "Pin to top", "organize", "kept first in its list (again: unpinned)")
// every red badge (shell/rows.tsx Unseen) takes this on its row: what it counts is read, the badge clears (Shane 11-12)
const markRead = a("mark-read", "Mark as read", "organize", "everything its badge counts seen, so the badge clears")

export const SURFACES: Surface[] = [
  // ── the sidebar ──
  {
    id: "project",
    what: "a project: its mark in the rail, its name over the panel",
    where: "shell/Channels.tsx projectActs",
    when: "always",
    status: "retired",
    actions: [
      a("open", "Open feed", "open", "the project's feed"),
      a("source", "Open source", "open", "the project's compositions, components and assets"),
      a("new-chat", "New chat here", "make", "a chat working in this project"),
      a("new-sub", "New project inside", "make", "a project nested in this one"),
      a("edit", "Edit project", "edit", "its name, mark, what it runs on, whether it opens on its feed or its chat, and its fingerprint"),
      a("first", "Open feed first", "organize", "the project opens on its work with the chat in the panel beside it; on a feed-first project, Open chat first"),
      copyName,
      copyRef,
      markRead,
      a("star", "Pin to top", "organize", "kept first in the rail"),
      a("move", "Move into", "organize", "nested in another project, or back to the top level"),
      a("archive", "Archive project", "remove", "out of the rail, its agents disconnected; nothing deleted"),
    ],
  },
  {
    id: "chat",
    what: "a chat: a row in the chat header's list of sessions, or the open one's pill in the header",
    where: "shell/Channels.tsx SessionLine, shell2/Shell.tsx ChatBar",
    when: "a chat that can be archived (not the project's feed)",
    status: "retired",
    actions: [
      a("open", "Open chat", "open", "the conversation"),
      a("rename", "Rename", "edit", "its name in the sidebar"),
      copyRef,
      // Shane 11-16: "drag a session from the session drop down or the top header to a project and be able to move it
      // to another project" (dragged onto a project's mark in the rail, shell2/sessionDrag.tsx, or picked here)
      a("move", "Move to", "organize", "another project: the chat and its agent carry on there"),
      // Shane 11-16: "if the session's currently active and i archive it a pop up saying would you like to also stop
      // the session?" (shell/StopOnArchive.tsx)
      a("archive", "Archive", "remove", "out of the sidebar; the conversation is kept; a chat whose agent is still at work asks whether to stop it too"),
    ],
  },
  {
    id: "workspace",
    what: "the workspace switcher's button (the workspace you're in)",
    where: "shell/Workspace.tsx WorkspaceSwitcher",
    when: "always; the hide rows when there are others to hide or hidden ones to show",
    status: "retired",
    actions: [
      a("new", "New workspace", "make", "another workspace, its own channels, agents and libraries"),
      a("edit", "Edit workspace", "edit", "the workspace's name, its emoji and colour, and deleting it (its folder to the Trash)"),
      copyName,
      copyRef,
      a("hide-others", "Hide the others", "quiet", "every other workspace out of the switcher; their folders stay"),
      a("show-hidden", "Show hidden", "quiet", "the hidden workspaces back in the switcher"),
    ],
  },

  {
    id: "inbox-row",
    what: "Everything in the rail (the Inbox until 11-15); a project's Feed and Source tabs",
    where: "shell2/Shell.tsx",
    when: "always; Mark all as read while it has a count",
    status: "retired",
    actions: [a("open", "Open everything", "open", "the workspace's own chats beside every project's feed"), markRead],
  },
  {
    id: "publish-row",
    what: "Publish in the rail (its dot: reviewers' notes not yet read on its Review links; Libraries' until 11-15)",
    where: "shell2/Shell.tsx",
    when: "always; Mark as read while reviewers' comments are unread",
    status: "retired",
    actions: [a("open", "Open", "open", "Publish, on its Review links while reviewers' notes are unread"), a("mark-read", "Mark as read", "organize", "the reviewers' open comments counted as read: the badge clears, the comments stay open to answer")],
  },

  // ── the feed ──
  {
    id: "feed-item",
    what: "a card in a feed",
    where: "feed/cards.tsx, feed/Feed.tsx (its … button shows the same)",
    when: "always",
    status: "retired",
    actions: [
      a("open", "Open", "open", "the item"),
      a("publish", "Publish", "make", "a video to the person's accounts"),
      a("export", "Export to", "make", "a render's composition to another app, ready on its timeline: CapCut, as a draft with its footage, sounds and raea's drawing as clips"),
      a("copy-title", "Copy title", "copy", "the item's title"),
      a("copy-id", "Copy ID", "copy", "the item's id, as agents and `raea show --on` name it"),
      copyRef,
      pinTop,
      a("hide", "Hide this and its versions", "quiet", "out of this feed"),
      a("mute-agent", "Mute this agent here", "quiet", "the agent's items out of this feed"),
      a("mute-about", "Mute items about this", "quiet", "items about the same thing out of this feed"),
      a("explain", "Why is this here?", "quiet", "the rules that put it in the feed"),
    ],
  },
  {
    id: "feed",
    what: "a feed or the Inbox itself, anywhere past its cards",
    where: "feed/Feed.tsx",
    when: "always; Consolidate while something here isn't in a summary yet",
    status: "retired",
    actions: [a("consolidate", "Consolidate into a summary", "organize", "everything here but the pins, as one summary node on the timeline (Settings in the feed's header does the same)")],
  },
  {
    id: "summary",
    what: "a summary node on a feed's timeline: what the feed held when it was consolidated",
    where: "feed/SummaryNode.tsx, feed/Feed.tsx (its … button shows the same)",
    when: "always",
    status: "retired",
    actions: [
      a("open", "Show what's in it", "open", "its cards, in place under it (again: closed)"),
      a("ungroup", "Ungroup", "remove", "the summary gone and its cards back on the timeline where they were"),
    ],
  },

  // ── an item's page ──
  {
    id: "comment",
    what: "a comment, in the notes rail or pinned on the picture",
    where: "detail/blocks/Review.tsx Thread, detail/blocks/Inline.tsx PinThread",
    when: "always",
    status: "built",
    actions: [
      a("go", "Go to its moment", "open", "the picture at the moment and place it's pinned to"),
      a("reply", "Reply", "make", "a reply under it"),
      a("edit-words", "Edit", "edit", "its words, while it hasn't gone to the agent"),
      a("send", "Send to the agent now", "make", "this comment on its own, not waiting for the batch"),
      a("copy-text", "Copy text", "copy", "its words"),
      a("resolve", "Resolve", "organize", "settled (again: reopened)"),
      a("not-done", "Not done", "organize", "a task marked done goes back to an edit to send again"),
    ],
  },
  {
    id: "timeline",
    what: "a moment on a render's timeline",
    where: "detail/blocks/Filmstrip.tsx",
    when: "a video item open",
    status: "built",
    actions: [
      a("moment", "This moment", "open", "the menu's head: the moment under the pointer and its scene (a click already seeks, so there's no Go to)"),
      a("comment", "Comment at this moment", "make", "a card over the strip at this time (strip/MomentComposer.tsx): the comment pinned there"),
      a("comment-scene", "Comment on this scene", "make", "a card over the clip under the pointer: the comment pinned to its span, from its start to its end"),
      a("comment-words", "Comment on these words", "make", "a card at this moment with the caption or transcript words under the pointer quoted in its box"),
      a("copy-time", "Copy timecode", "copy", "the moment as m:ss.f"),
    ],
  },
  {
    id: "version",
    what: "the versions button in an item's header",
    where: "detail/Versions.tsx",
    when: "an item with more than one version; each row when there's a version that way",
    status: "built",
    actions: [
      a("newest", "Open the newest", "open", "the latest version"),
      a("previous", "Open the one before", "open", "the version before the one showing"),
      a("next", "Open the one after", "open", "the version after the one showing"),
      a("copy-id", "Copy ID", "copy", "the showing version's item id, as agents and `raea show --on` name it"), copyRef,
    ],
  },
  {
    id: "place",
    what: "a place on an item's page: a picture, a script's or document's words, a sound, a test's page, a card on an ask's canvas",
    where: "detail/blocks/PinLayer.tsx (the Read, Ask, Listen and Test pages, and each ask canvas card)",
    when: "always; Pick and Copy name on an ask's card, Copy selected words with words selected",
    status: "built",
    actions: [
      a("pick", "Pick this", "make", "the card's option answered (an ask not sent yet)"),
      a("comment", "Comment here", "make", "a comment pinned to the place right-clicked: the words, the card or the point"),
      a("copy-words", "Copy selected words", "copy", "the words selected on the page"),
      a("copy-name", "Copy name", "copy", "the card's name: its option, or its file"),
    ],
  },

  // ── a project's source ──
  {
    id: "composition",
    what: "a composition's card in a project's Source",
    where: "compositions/EntryCard.tsx",
    when: "always",
    status: "retired",
    actions: [
      a("open", "Open in the editor", "open", "the composition editor on its newest version"),
      openApp,
      reveal,
      copyName,
      copyPath,
      copyRef,
      pinTop,
    ],
  },
  {
    id: "composition-version",
    what: "one version of a composition",
    where: "compositions/Inspector.tsx",
    when: "a composition picked in Source: its versions in the inspector",
    status: "retired",
    actions: [a("open", "Open in the editor", "open", "the editor on this version"), openApp, reveal, copyPath],
  },
  {
    id: "component",
    what: "a component's card in a project's Source",
    where: "compositions/EntryCard.tsx",
    when: "always",
    status: "retired",
    actions: [a("open", "Open", "open", "the component's page: alone, with its props"), openApp, reveal, copyName, copyPath, copyRef, pinTop],
  },
  {
    id: "asset",
    what: "a file's card in a project's Source (a model, an image, a video, a sound, a font, a document)",
    where: "compositions/EntryCard.tsx",
    when: "always",
    status: "retired",
    actions: [a("open", "Open", "open", "the asset's page"), openApp, reveal, copyName, copyPath, copyRef],
  },
  {
    id: "stage-part",
    what: "a part on a live stage (a 3D mesh, a page element)",
    where: "preview/PreviewStage.tsx",
    when: "Select or Comment on, over a part",
    status: "built",
    actions: [
      a("select", "Select", "open", "the part, its props on the card"),
      a("comment", "Comment here", "make", "a note pinned to the point clicked"),
      a("copy-name", "Copy name", "copy", "the part's name"),
      a("copy-place", "Copy file and line", "copy", "file.tsx:line:col of the JSX that draws it"),
      a("reset-view", "Back to its own camera", "organize", "the stage's camera as the composition places it"),
    ],
  },
  {
    id: "artifact",
    what: "an artifact in a project's Source (a small app an agent built)",
    where: "compositions/EntryCard.tsx",
    when: "always",
    status: "retired",
    actions: [a("open", "Open", "open", "the artifact running in its card"), a("copy-title", "Copy title", "copy", "its title"), a("copy-id", "Copy ID", "copy", "its item id"), copyRef],
  },

  // ── agents, plugins ──
  {
    id: "plugin",
    what: "a plugin in Plugins (a tile, or a connected one's row)",
    where: "plugins/PluginsView.tsx Tile, ConnectedRow",
    when: "always; Connect only for one not connected that can be",
    status: "retired",
    actions: [a("open", "Open", "open", "the plugin's sheet: its accounts, what it can do, disconnecting"), a("connect", "Connect", "make", "the plugin connected to this workspace"), copyName],
  },
  {
    id: "post",
    what: "a post on the publish timeline",
    where: "publish/Timeline.tsx PostRow",
    when: "Publish open; Copy link once it's out, Hide the alert when a destination failed",
    // v2's Publish timeline went with its view (publish/Board.tsx, PostPanel.tsx, deleted 11-29): v3's Publish page is the dashboard's
    status: "retired",
    actions: [
      a("open", "Open", "open", "the post's panel: its time, caption, cancel and remove"),
      a("copy-caption", "Copy caption", "copy", "what the post says"),
      a("copy-link", "Copy link", "copy", "the post's page on the first network it went out on"),
      a("hide-alert", "Hide the alert", "quiet", osWords("a failed destination kept quiet on this Mac; nothing is sent")),
    ],
  },
  // Shane 11-14: "context menus on any video or image to copy, open in finder or share"
  {
    id: "media",
    what: "a picture or a video anywhere in the app: a card's, a player's, a chat's, a board's",
    where: "ui/MediaMenu.tsx on its own; inside a thing's own menu (a feed card), ObjectMenu puts these rows first (menus/media.tsx)",
    when: osWords(`a picture or video at least 40 px across whose file is on this Mac (a project's, the feed's, a recording); one from the web: its address only. On the web: copy, download, and share where the browser can`),
    status: "retired",
    actions: [
      reveal,
      a("share", "Share…", "make", "macOS's share menu beside it: AirDrop, Messages, Mail, Notes (a raea before 0.1.5: the file in the Finder)"),
      a("save", "Export…", "make", "a copy saved where the person picks, in the system's save dialog"),
      a("copy-media", "Copy", "copy", "the file onto the clipboard as the Finder's Copy puts it, a picture's pixels with it: it pastes into Messages, Slack, Mail or a folder"),
      a("copy-address", "Copy address", "copy", "a picture from the web: its address"),
    ],
  },
  {
    id: "message",
    what: "a message in a chat or an agent's session",
    where: "agent/AgentView.tsx AgentSession",
    when: "a message with words",
    status: "retired",
    actions: [a("quote", "Reply quoting this", "make", "the composer with the message quoted"), a("copy-text", "Copy text", "copy", "the message's words")],
  },
]

export const surfaceOf = (id: string) => SURFACES.find((s) => s.id === id)
