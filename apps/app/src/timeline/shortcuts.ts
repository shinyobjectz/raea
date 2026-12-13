// The timeline's keys, as CapCut's desktop editor has them (docs/timeline.feature TL2b, TL3, TL4): one table, read
// by the key handler and by every button's tooltip, so a key and its hint can't drift apart.
import { osWords } from "@/lib/machine"

export type Action =
  | "play" | "frame-back" | "frame-on" | "frames-back" | "frames-on" | "cut-before" | "cut-after" | "first" | "last"
  | "select" | "blade" | "split" | "split-all" | "delete" | "ripple-delete" | "delete-left" | "delete-right"
  | "pick-left" | "pick-right" | "pick-all" | "pick-none" | "duplicate" | "toggle" | "marker"
  | "mark-in" | "mark-out" | "range-clip" | "range-clear"
  | "freeze" | "reverse" | "extract" | "media" | "speed" | "curve" | "louder" | "quieter" | "mirror" | "rotate" | "text" | "copy" | "cut" | "paste" | "copy-attributes" | "paste-attributes" | "group" | "ungroup" | "compound" | "uncompound" | "undo" | "redo" | "magnet" | "snapping" | "linkage" | "preview-axis" | "fit" | "zoom-in" | "zoom-out"

interface Key {
  /** the key as KeyboardEvent.key has it, lower case for letters */
  key: string
  mod?: boolean
  shift?: boolean
  alt?: boolean
}

export const KEYS: Record<Action, { keys: Key[]; label: string; hint: string }> = {
  play: { keys: [{ key: " " }], label: "Play or pause", hint: "Space" },
  "frame-back": { keys: [{ key: "ArrowLeft" }], label: "Back a frame", hint: "←" },
  "frame-on": { keys: [{ key: "ArrowRight" }], label: "On a frame", hint: "→" },
  "frames-back": { keys: [{ key: "ArrowLeft", shift: true }], label: "Back ten frames", hint: osWords("⇧←") },
  "frames-on": { keys: [{ key: "ArrowRight", shift: true }], label: "On ten frames", hint: osWords("⇧→") },
  "cut-before": { keys: [{ key: "ArrowUp" }], label: "To the cut before", hint: "↑" },
  "cut-after": { keys: [{ key: "ArrowDown" }], label: "To the cut after", hint: "↓" },
  first: { keys: [{ key: "Home" }], label: "To the first frame", hint: "Home" },
  last: { keys: [{ key: "End" }], label: "To the last frame", hint: "End" },
  select: { keys: [{ key: "a" }], label: "Select", hint: "A" },
  blade: { keys: [{ key: "b" }], label: "Split where you click", hint: "B" },
  split: { keys: [{ key: "b", mod: true }], label: "Split at the playhead", hint: osWords("⌘B") },
  "split-all": { keys: [{ key: "b", mod: true, shift: true }], label: "Split every track at the playhead", hint: osWords("⌘⇧B") },
  delete: { keys: [{ key: "Backspace" }, { key: "Delete" }], label: "Delete", hint: "⌫" },
  "ripple-delete": { keys: [{ key: "Backspace", shift: true }, { key: "Delete", shift: true }], label: "Delete and close the gap", hint: osWords("⇧⌫") },
  "delete-left": { keys: [{ key: "q" }], label: "Delete left of the playhead", hint: "Q" },
  "delete-right": { keys: [{ key: "w" }], label: "Delete right of the playhead", hint: "W" },
  "pick-left": { keys: [{ key: "[" }], label: "Select everything to the left", hint: "[" },
  "pick-right": { keys: [{ key: "]" }], label: "Select everything to the right", hint: "]" },
  "pick-all": { keys: [{ key: "a", mod: true }], label: "Select all", hint: osWords("⌘A") },
  "pick-none": { keys: [{ key: "Escape" }], label: "Select nothing", hint: "Esc" },
  duplicate: { keys: [{ key: "d", mod: true }], label: "Duplicate", hint: osWords("⌘D") },
  toggle: { keys: [{ key: "v" }], label: "Turn the clip off or on", hint: "V" },
  marker: { keys: [{ key: "m" }], label: "Add a marker", hint: "M" },
  // the range an export renders (TL2f, CapCut's In and Out)
  "mark-in": { keys: [{ key: "i" }], label: "Export from the playhead (mark In)", hint: "I" },
  "mark-out": { keys: [{ key: "o" }], label: "Export up to the playhead (mark Out)", hint: "O" },
  "range-clip": { keys: [{ key: "x", shift: true }], label: "Export the picked clips' span", hint: osWords("⇧X") },
  "range-clear": { keys: [{ key: "x", alt: true }], label: "Export the whole timeline again (clear the range)", hint: osWords("⌥X") },
  freeze: { keys: [{ key: "f" }], label: "Freeze the frame at the playhead", hint: "F" },
  reverse: { keys: [{ key: "r", mod: true, shift: true }], label: "Play the clip backward", hint: osWords("⌘⇧R") },
  extract: { keys: [{ key: "s", mod: true, shift: true }], label: "Take the sound out onto a sound track", hint: osWords("⌘⇧S") },
  media: { keys: [{ key: "i", mod: true }], label: "The project's media: add a file at the playhead", hint: osWords("⌘I") },
  speed: { keys: [{ key: "r", mod: true }], label: "Set the picked clip's speed", hint: osWords("⌘R") },
  curve: { keys: [{ key: "b", shift: true }], label: "Give the picked clip a speed curve", hint: osWords("⇧B") },
  louder: { keys: [{ key: ".", mod: true }], label: "The picked clips 0.1 dB louder", hint: osWords("⌘.") },
  quieter: { keys: [{ key: ",", mod: true }], label: "The picked clips 0.1 dB quieter", hint: osWords("⌘,") },
  text: { keys: [{ key: "t" }], label: "Add text at the playhead", hint: "T" },
  mirror: { keys: [{ key: "m", shift: true }], label: "Mirror the picture left to right", hint: osWords("⇧M") },
  rotate: { keys: [{ key: "r", shift: true }], label: "Rotate the picture a quarter turn", hint: osWords("⇧R") },
  copy: { keys: [{ key: "c", mod: true }], label: "Copy", hint: osWords("⌘C") },
  cut: { keys: [{ key: "x", mod: true }], label: "Cut", hint: osWords("⌘X") },
  paste: { keys: [{ key: "v", mod: true }], label: "Paste at the playhead", hint: osWords("⌘V") },
  "copy-attributes": { keys: [{ key: "c", mod: true, shift: true }], label: "Copy the clip's attributes", hint: osWords("⌘⇧C") },
  "paste-attributes": { keys: [{ key: "v", mod: true, shift: true }], label: "Paste attributes onto the picked clips", hint: osWords("⌘⇧V") },
  group: { keys: [{ key: "g", mod: true }], label: "Group", hint: osWords("⌘G") },
  ungroup: { keys: [{ key: "g", mod: true, shift: true }], label: "Ungroup", hint: osWords("⌘⇧G") },
  compound: { keys: [{ key: "g", alt: true }], label: "Make a compound clip", hint: osWords("⌥G") },
  uncompound: { keys: [{ key: "g", alt: true, shift: true }], label: "Undo the compound clip", hint: osWords("⌥⇧G") },
  undo: { keys: [{ key: "z", mod: true }], label: "Undo", hint: osWords("⌘Z") },
  redo: { keys: [{ key: "z", mod: true, shift: true }], label: "Redo", hint: osWords("⌘⇧Z") },
  magnet: { keys: [{ key: "p" }], label: "Main track magnet", hint: "P" },
  snapping: { keys: [{ key: "n" }], label: "Snapping", hint: "N" },
  linkage: { keys: [{ key: "`" }, { key: "~", shift: true }], label: "Linkage", hint: "~" },
  "preview-axis": { keys: [{ key: "s" }], label: "Preview under the pointer", hint: "S" },
  fit: { keys: [{ key: "z", shift: true }], label: "Fit the timeline, again to go back", hint: osWords("⇧Z") },
  "zoom-in": { keys: [{ key: "=", mod: true }, { key: "+", mod: true, shift: true }], label: "Zoom in", hint: osWords("⌘+") },
  "zoom-out": { keys: [{ key: "-", mod: true }], label: "Zoom out", hint: osWords("⌘−") },
}

/** The action a key press asks for, if any: the most specific match (its modifiers all as pressed). */
export function actionOf(e: { key: string; code?: string; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }): Action | undefined {
  // with Option held a Mac's key is another character (Option+G is ©): the letter is read from the key's own code
  const letter = e.altKey && e.code && /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : undefined
  const key = letter ?? (e.key.length === 1 ? e.key.toLowerCase() : e.key)
  const mod = !!(e.metaKey || e.ctrlKey), shift = !!e.shiftKey, alt = !!e.altKey
  for (const [action, k] of Object.entries(KEYS) as [Action, (typeof KEYS)[Action]][])
    if (k.keys.some((x) => x.key === key && !!x.mod === mod && !!x.shift === shift && !!x.alt === alt)) return action
}

/** A button's tooltip: what it does and its key. */
export const tip = (a: Action) => `${KEYS[a].label} (${KEYS[a].hint})`
