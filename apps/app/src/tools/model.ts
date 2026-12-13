// The preview's tools (Shane 11-10: one clear toolbar at the bottom centre of every preview, its state kept in one
// place, and plugins able to add tools of their own). What a tool is, which ones a picture offers and why one can't
// act, which is on, and the keys that reach them. The toolbar (Dock.tsx) draws what this decides; each preview (the
// feed's detail views, the composition and component editors, an asset) says what its picture is (Surface).
//
// Three kinds: a mode is how the pointer acts on the picture (Select, Move the view, Comment, a plugin's own tool) and
// one is on at a time; a toggle changes what is drawn (Outlines) or opens a plugin's panel; an action does one thing
// (Back to its camera).

export type Group = "point" | "mark" | "view" | "plugin"
export type Kind = "mode" | "toggle" | "action"
/** What a tool needs of the picture. Unmet: three and notes hide it (it means nothing there); live, parts and moved
 *  show it disabled, saying why. */
export type Need = "live" | "three" | "parts" | "notes" | "moved"

export interface ToolSpec {
  id: string
  title: string
  /** what it does, said under its title in the tooltip */
  hint: string
  kind: Kind
  group: Group
  /** one key, lower case; "shift+o" with Shift */
  key?: string
  /** a built-in icon by name (icons.tsx ICONS); a plugin names one of TOOL_ICONS */
  icon: string
  needs?: Need[]
  /** a plugin's tool: whose, and where it runs (on the picture, or in a panel beside it) */
  plugin?: { name: string; title: string; contribution: string; runs: "stage" | "panel" }
}

/** What a preview's picture is, for which tools it offers. */
export interface Surface {
  /** it is drawn and answers (the stage has painted; a render is loaded) */
  live: boolean
  three: boolean
  /** it has parts to pick */
  parts: boolean
  /** notes can be pinned on it */
  notes: boolean
  /** the view was moved off the scene's own camera */
  moved: boolean
  /** what is shown: an item's type (watch, look, ...) or composition, component, model */
  shows: string
}

export interface Offered extends ToolSpec {
  disabled?: boolean
  why?: string
}

/** The built-in tools: point, mark, view. Keys follow the design tools' (V select, H move, C comment, F frame). */
export const BUILT_IN: ToolSpec[] = [
  { id: "pick", title: "Select", hint: "Point at a part to see it; click to pick it", kind: "mode", group: "point", key: "v", icon: "cursor", needs: ["parts"] },
  { id: "orbit", title: "Move the view", hint: "Drag to turn about the scene, scroll to move in and out (Alt-drag does it from any tool)", kind: "mode", group: "point", key: "h", icon: "orbit", needs: ["three", "live"] },
  { id: "comment", title: "Comment", hint: "Click a place to pin a note there", kind: "mode", group: "mark", key: "c", icon: "comment", needs: ["notes"] },
  { id: "outlines", title: "Outlines", hint: "Every part drawn as a faint outline", kind: "toggle", group: "view", key: "o", icon: "outlines", needs: ["parts"] },
  { id: "home", title: "Back to its camera", hint: "The view the scene was written with", kind: "action", group: "view", key: "f", icon: "home", needs: ["three", "moved"] },
]

/** Keys the app keeps for itself: a plugin's tool can't take them. */
export const RESERVED_KEYS = new Set(["v", "h", "c", "o", "f", "p", "n", " ", "escape"])

const WHY: Record<Need, string> = {
  live: "Works once the picture is live",
  three: "Only in 3D",
  parts: "Nothing here to pick",
  notes: "Notes aren't kept here",
  moved: "It's on its own camera",
}
const HIDES: Need[] = ["three", "notes"]
const ORDER: Group[] = ["point", "mark", "view", "plugin"]

/** The tools this picture offers, in the bar's order: those whose needs make no sense here left out, the rest
 *  disabled with why when they can't act yet. `why` overrides a tool's own reason (a render with no layers: Select
 *  says it was exported without them). */
export function offer(specs: ToolSpec[], s: Surface, why: Record<string, string> = {}): Offered[] {
  const has: Record<Need, boolean> = { live: s.live, three: s.three, parts: s.parts, notes: s.notes, moved: s.moved }
  return specs
    .filter((t) => !(t.needs ?? []).some((n) => HIDES.includes(n) && !has[n]))
    .map((t) => {
      const unmet = (t.needs ?? []).find((n) => !has[n])
      const reason = why[t.id] ?? (unmet ? WHY[unmet] : undefined)
      return reason ? { ...t, disabled: true, why: reason } : t
    })
    .sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group))
}

/** Which tools are on: one mode (null: none), and each toggle. */
export interface ToolState {
  mode: string | null
  toggles: Record<string, boolean>
}

/** A press of a tool: a mode goes on (pressed again, back to `rest`), a toggle flips, an action changes nothing (the
 *  preview runs it). A disabled tool does nothing. */
export function press(s: ToolState, t: Offered, rest: string | null): ToolState {
  if (t.disabled) return s
  if (t.kind === "mode") return { ...s, mode: s.mode === t.id ? rest : t.id }
  if (t.kind === "toggle") return { ...s, toggles: { ...s.toggles, [t.id]: !s.toggles[t.id] } }
  return s
}

/** Escape: a mode other than `rest` goes back to it. The same state when there's nothing to undo, so the page's own
 *  Escape (let go of the pick, go back) can have the key. */
export function escape(s: ToolState, rest: string | null): ToolState {
  return s.mode !== rest ? { ...s, mode: rest } : s
}

/** Whether a tool is on. */
export const isOn = (s: ToolState, t: ToolSpec) => (t.kind === "mode" ? s.mode === t.id : t.kind === "toggle" ? !!s.toggles[t.id] : false)

/** What a key press names, written as a tool's key is ("o", "shift+o"); null for one the tools never take: with Cmd/Ctrl,
 *  Ctrl or Alt, or typed into a field. */
export function keyOf(e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean }, typing: boolean): string | null {
  if (typing || e.metaKey || e.ctrlKey || e.altKey || !e.key || e.key.length !== 1) return null
  const k = e.key.toLowerCase()
  return e.shiftKey ? `shift+${k}` : k
}

/** The tool a key reaches, among those offered; none for a disabled one. */
export const toolFor = <T extends Offered>(offered: T[], key: string | null): T | undefined => (key ? offered.find((t) => t.key === key && !t.disabled) : undefined)

/** A plugin's tool contribution as a tool: a stage tool is a mode, a panel tool a toggle (its panel open or shut).
 *  Its key, when it names one the app keeps or another tool has, is left off. */
export function pluginTool(c: { plugin: string; pluginTitle: string; id: string; title: string; hint?: string; icon?: string; key?: string; runs?: "stage" | "panel" }, taken: Set<string>): ToolSpec {
  const runs = c.runs ?? "panel"
  const key = c.key && !RESERVED_KEYS.has(c.key) && !taken.has(c.key) ? c.key : undefined
  if (key) taken.add(key)
  return {
    id: `plugin:${c.plugin}#${c.id}`,
    title: c.title,
    hint: c.hint ?? (runs === "stage" ? `From ${c.pluginTitle}: works on the picture` : `From ${c.pluginTitle}: opens beside the picture`),
    kind: runs === "stage" ? "mode" : "toggle",
    group: "plugin",
    ...(key && { key }),
    icon: c.icon ?? "widget",
    plugin: { name: c.plugin, title: c.pluginTitle, contribution: c.id, runs },
  }
}
