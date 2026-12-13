// Every thing in raea a person might right-click (Shane 11-10: "inventory of anything a user might think has a right
// click context window ... so we know exactly what, when and where a context window is relevant"). One entry a surface:
// what the thing is, where it's drawn, when its menu applies, and its actions in the order the menu shows them,
// grouped. The menus are drawn from here (ObjectMenu.tsx): a right-click shows a thing's actions in this order, under
// these names. `built` surfaces are wired (catalog.test.ts finds each one's ObjectMenu in the source); `planned` ones
// are the next to wire, with the actions they'll have.
import { osWords } from "@/lib/machine"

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
  status: "built" | "planned"
  actions: ActionSpec[]
}

const a = (id: string, label: string, group: Group, does: string): ActionSpec => ({ id, label, group, does })

// the actions many things share
const copyName = a("copy-name", "Copy name", "copy", "its name onto the clipboard")
// Shane 11-14: "a copy ref that allows any agent to know exactly what thing i am talking about" (host/ref.ts)
const copyRef = a("copy-ref", "Copy reference", "copy", "one line telling any agent exactly which this is: its kind, name and id, its project and workspace, and where it lives")
const reveal = a("reveal", "Show in Finder", "open", "its file selected in a Finder window")

export const SURFACES: Surface[] = [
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

  // ── a live stage ──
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

  // ── plugins ──
  {
    id: "plugin",
    what: "a plugin in Plugins (a tile, or a connected one's row)",
    where: "plugins/PluginsView.tsx Tile, ConnectedRow",
    when: "always; Connect only for one not connected that can be",
    status: "built",
    actions: [a("open", "Open", "open", "the plugin's sheet: its accounts, what it can do, disconnecting"), a("connect", "Connect", "make", "the plugin connected to this workspace"), copyName],
  },
  // Shane 11-14: "context menus on any video or image to copy, open in finder or share"
  {
    id: "media",
    what: "a picture or a video anywhere in the app: a card's, a player's, a chat's, a board's",
    where: "inside a thing's own menu, ObjectMenu puts these rows first (menus/media.tsx)",
    when: osWords(`a picture or video at least 40 px across whose file is on this Mac (a project's, the feed's, a recording); one from the web: its address only. On the web: copy, download, and share where the browser can`),
    status: "built",
    actions: [
      reveal,
      a("share", "Share…", "make", "macOS's share menu beside it: AirDrop, Messages, Mail, Notes (a raea before 0.1.5: the file in the Finder)"),
      a("save", "Export…", "make", "a copy saved where the person picks, in the system's save dialog"),
      a("copy-media", "Copy", "copy", "the file onto the clipboard as the Finder's Copy puts it, a picture's pixels with it: it pastes into Messages, Slack, Mail or a folder"),
      a("copy-address", "Copy address", "copy", "a picture from the web: its address"),
    ],
  },
]

export const surfaceOf = (id: string) => SURFACES.find((s) => s.id === id)
