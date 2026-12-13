// A sitting's timeline edits as what the agent is told (docs/timeline.feature TL9b): each operation in order, in
// words with its timecodes, as edits already made, never as a note asking for them.
import { type Adjust, ADJUST_PROP_LIST, ADJUST_PROPS, ADJUSTS, adjustOf, type Anim, BLENDS, CUTOUT_PROPS, type Cutout, cutoutOf, end, find, KEY_NAMES, type Op, timecode, type Timeline } from "./sdk"
import { strokesOf, strokesSaid } from "./strokes"
import { retouchSaid } from "./retouching"
import type { Edited } from "./state"
import { STEADY_LEVELS } from "./steadyLevels"

// the numbers inside a mask, a key and a crop, as the agent is told them when keyed (TL5a)
const PROP_WORDS: Record<string, string> = {
  maskX: "the mask's centre across (a share of the frame's width)",
  maskY: "the mask's centre down (a share of the frame's height)",
  maskW: "the mask's width (a share of the frame's)",
  maskH: "the mask's height (a share of the frame's)",
  maskRotate: "the mask's turn (degrees)",
  maskFeather: "the mask's feather (0 to 1)",
  maskRound: "the mask's corners (0 square to 1 round)",
  keyStrength: "the chroma key's strength (0 to 1)",
  keyShadow: "the chroma key's shadow (0 to 1)",
  cropLeft: "the crop off the left (a share)",
  cropTop: "the crop off the top (a share)",
  cropRight: "the crop off the right (a share)",
  cropBottom: "the crop off the bottom (a share)",
  ...Object.fromEntries(ADJUSTS.map((a) => [ADJUST_PROPS[a.kind], `the Adjust's ${a.kind} (${a.min} to 1, 0 as shot)`])),
}

/** A clip's own Adjust as the agent is told it (TL7g): each kind not 0, or as shot. */
export function adjustSaid(a: Adjust): string {
  const set = Object.entries(a)
  return set.length ? `adjusted (CapCut's Adjust, its <Nudge adjust>): ${set.map(([k, v]) => `${k} ${v > 0 && ADJUSTS.find((x) => x.kind === k)?.min === -1 ? "+" : ""}${v}`).join(", ")}, the rest as shot` : "no adjustment, as shot"
}

/** A clip held steady as the agent is told it (TL7k): its level, where the moves are kept and what they are, and the
 *  zoom; or as shot. */
export function steadySaid(p: Record<string, unknown> | undefined): string {
  const level = STEADY_LEVELS.find((l) => l.kind === p?.stabilise)
  // a composition's <Video>: a steadied copy of its file, which it now plays
  if (level && typeof p?.steadied === "string" && p.steadied) return `stabilised (CapCut's Stabilize, ${level.title}): its <Video> now plays ${p.steadied}, a copy of ${String(p.file)} with each frame moved against the camera's shake and zoomed to keep the frame's edges out of sight (raea rendered it; its src says so with data-steady-of and data-steady)`
  if (!level || typeof p?.stabilised !== "string" || !p.stabilised) return "not stabilised, its picture as shot"
  const zoom = typeof p.stabiliseZoom === "number" ? p.stabiliseZoom : 1
  return `stabilised (CapCut's Stabilize, ${level.title}): its picture moved against the camera's shake frame by frame, the moves kept in ${p.stabilised} (for each frame of its file from "from", [x, y, turn]: shares of the frame and degrees, applied before its own placement), zoomed ${zoom.toFixed(3)} to keep the frame's edges out of sight`
}

/** A clip's auto cutout as the agent is told it (TL7l): what is kept, and the mattes; or whole. */
export function matteSaid(p: Record<string, unknown> | undefined): string {
  if (typeof p?.matted !== "string" || !p.matted) return "not cut out, its whole picture"
  // a composition's <Video> (its own file in its props) wears them as its matte prop, made of what it plays
  const plays = [p.retouched, p.steadied, p.file].find((x) => typeof x === "string" && x)
  const worn = typeof p.file === "string" ? `; its <Video> wears them as its matte prop (raea's Video matte), made of the whole of ${String(plays)}, which it plays` : ", over its own mask"
  if (p.matte === "brushed" && typeof p.brushAt === "number")
    return `cut out (CapCut's Custom cutout): what was brushed over at ${p.brushAt.toFixed(2)} s of its file kept (${strokesSaid(strokesOf(p))}, kept in its props' brushStrokes as JSON: shares of the frame from its top left), followed through the clip by Apple's Vision's subject masks, kept as PNGs whose alpha is what is kept (${p.matted} says which frame of its file each is)${worn}`
  if (p.matte !== "person" && p.matte !== "subject") return "not cut out, its whole picture"
  return `cut out (CapCut's Auto cutout): the ${p.matte === "person" ? "people in it" : "picture's subject"} kept and nothing behind, by Apple's Vision's matte of each frame, kept as PNGs whose alpha is what is kept (${p.matted} says which frame of its file each is)${worn}`
}

/** A sound's noise reduction and voice changer as the agent is told them (TL8d): what was done and the file of the
 *  project's it now plays, made from its own sound and as long; or its own sound again. */
export function voiceSaid(p: Record<string, unknown> | undefined): string {
  const done = [p?.denoise === true && "its steady noise reduced", typeof p?.voice === "string" && p.voice && `its voice changed to ${p.voice}`].filter(Boolean)
  return done.length && typeof p?.voiced === "string" && p.voiced ? `${done.join(" and ")}; it now plays ${p.voiced}, made from its own sound (mono, as long)` : "its own sound again, no noise reduction or voice change"
}

/** A keyed property in words: the placement's by its name, a mask's, a key's or a crop's number by what it is and its
 *  <Nudge keys> name. */
export const propSaid = (prop: string) => (PROP_WORDS[prop] ? `${PROP_WORDS[prop]}, <Nudge keys> "${KEY_NAMES[prop]}"` : prop)

const SHAPE = { line: "line", mirror: "mirror band", circle: "circle", rect: "rectangle", heart: "heart", star: "star" } as const
const share = (v: number) => `${Math.round(v * 100)}%`
/** A clip's mask, blend and key as they now stand, in words (TL7f): what the agent is to make in its code. */
export function cutoutSaid(c: Cutout): string {
  const m = c.mask, k = c.chroma
  const mask = m
    ? [
        `masked by a ${SHAPE[m.kind]} centred ${share(m.x ?? 0.5)} across and ${share(m.y ?? 0.5)} down the frame`,
        m.kind !== "line" && m.w !== undefined && `${share(m.w)} of the frame wide${m.kind === "mirror" ? "" : ` and ${share(m.h ?? 0.5)} tall`}`,
        m.rotate && `turned ${m.rotate} degrees`,
        m.feather && `its edge feathered ${share(m.feather)}`,
        m.round && `its corners ${share(m.round)} round`,
        m.invert && "inverted (what is outside it is kept)",
      ].filter(Boolean).join(", ")
    : "no mask"
  const blend = c.blend ? `drawn onto what is under it by the ${BLENDS.find((b) => b.kind === c.blend)?.title ?? c.blend} blend (${c.blend})` : "no blend"
  const key = k ? `the colour ${k.color} keyed out (strength ${share(k.strength ?? 0.5)}, shadow ${share(k.shadow ?? 0.2)})` : "no chroma key"
  return [mask, blend, key].join("; ")
}

const named = (t: Timeline, id: string) => `"${find(t, id)?.clip.name ?? id}"`
const names = (t: Timeline, ids: string[]) => ids.map((id) => named(t, id)).join(", ")
const frames = (n: number) => `${Math.abs(n)} frame${Math.abs(n) === 1 ? "" : "s"}`
/** a clip's own In or Out animation (TL7d) or its Combo (TL7e), as set or taken off */
const anim = (k: "enter" | "exit" | "combo", a: Anim | null) =>
  k === "combo"
    ? a
      ? `moves by a ${a.kind} Combo over its whole length, one cycle every ${frames(a.length)}`
      : "no Combo animation"
    : a
      ? `${k === "enter" ? "comes in" : "goes out"} by a ${a.kind} over its ${k === "enter" ? "first" : "last"} ${frames(a.length)}`
      : `no ${k === "enter" ? "In" : "Out"} animation`

/** One operation in words: what was done, to which clip, and the timecodes before and after. */
export function said(op: Op, before: Timeline, after: Timeline): string {
  const tc = (f: number) => timecode(f, before.fps)
  const span = (t: Timeline, id: string) => {
    const c = find(t, id)?.clip
    return c ? `${tc(c.start)} to ${tc(end(c))}` : "gone"
  }
  switch (op.op) {
    case "move":
      return `Moved ${names(before, op.ids)} ${frames(op.by)} ${op.by < 0 ? "earlier" : "later"}${op.track ? ` onto track ${op.track}` : ""}: ${op.ids.map((id) => `${named(before, id)} was ${span(before, id)}, now ${span(after, id)}`).join("; ")}`
    case "trim":
      return `Trimmed the ${op.edge} of ${named(before, op.id)}: was ${span(before, op.id)}, now ${span(after, op.id)}`
    case "split": {
      const ids = op.ids ?? before.tracks.flatMap((k) => k.clips.filter((c) => c.start < op.at && op.at < end(c)).map((c) => c.id))
      return `Split ${names(before, ids)} at ${tc(op.at)}`
    }
    case "remove":
      return `Deleted ${op.ids.map((id) => `${named(before, id)} (${span(before, id)})`).join(", ")}${op.ripple || before.magnet ? ", the gap closed" : ""}`
    case "cut":
      return `Deleted what was ${op.side} of ${tc(op.at)} on ${named(before, op.id)}: was ${span(before, op.id)}, now ${span(after, op.id)}`
    case "duplicate":
      return `Duplicated ${names(before, op.ids)}`
    case "freeze":
      return `Froze the frame at ${tc(op.at)} for ${frames(op.length)}${op.id ? ` on ${named(before, op.id)}` : ""}: a still put in there, what follows moved later`
    case "extract": {
      const sound = op.sound ?? after.tracks.flatMap((k) => k.clips).find((c) => c.props?.of === op.id && !find(before, c.id))?.id
      return `Took the sound of ${named(before, op.id)} (${span(before, op.id)}) out onto a sound track as a clip of its own${sound ? ` (${sound})` : ""}: the picture plays silent, its sound moves on its own`
    }
    case "compound":
      return `Made ${names(before, op.ids)} one compound clip${op.name ? ` "${op.name}"` : ""}`
    case "uncompound":
      return `Put the compound clip ${named(before, op.id)} back as the clips it held`
    case "add": {
      // a file of the project's (TL3j): which, and where it went (the magnet may have put it in at a cut)
      if (typeof op.clip.props?.path === "string") {
        const now = find(after, op.clip.id)
        const on = now?.track.kind === "main" ? "on the main track" : now?.track.kind === "sound" ? "on a sound track" : "over the picture"
        return `Added ${op.clip.kind === "image" ? "the still" : op.clip.kind === "audio" ? "the sound" : "the footage"} ${op.clip.props.path} from the project ${on} at ${tc(now?.clip.start ?? op.clip.start)} for ${frames(op.clip.length)}`
      }
      if (typeof op.clip.props?.file === "string") return `Recorded a voice-over${typeof op.clip.props.said === "string" ? ` ("${op.clip.props.said}")` : ""}, kept at ${op.clip.props.file}, placed at ${tc(op.clip.start)} for ${frames(op.clip.length)}`
      if (op.clip.kind === "effect") return `Added the effect "${op.clip.name ?? String(op.clip.props?.effect)}"${typeof op.clip.props?.amount === "number" && op.clip.props.amount !== 1 ? ` at ${Math.round(op.clip.props.amount * 100)}%` : ""} over the picture at ${tc(op.clip.start)} for ${frames(op.clip.length)}`
      if (op.clip.kind === "text") return `Added the words "${op.clip.name ?? "Text"}" on the picture at ${tc(op.clip.start)} for ${frames(op.clip.length)}`
      return `Added "${op.clip.name ?? op.clip.id}" (${op.clip.kind}) at ${tc(op.clip.start)} for ${frames(op.clip.length)}`
    }
    case "set": {
      // an effect retuned: its kind, or how much of it
      if (find(before, op.id)?.clip.kind === "effect" && op.set.props) {
        const { effect, amount } = op.set.props
        return `Set the effect ${named(before, op.id)}: ${[effect !== undefined && `now "${op.set.name ?? String(effect)}"`, typeof amount === "number" && `at ${Math.round(amount * 100)}%`].filter(Boolean).join(", ")}`
      }
      // a clip's words changed: said as that
      if (op.set.name !== undefined && Object.keys(op.set).length === 1) return `Changed the words of ${named(before, op.id)} to "${op.set.name}"`
      // its mask, blend or key (TL7f): all three as they now stand
      if (op.set.props && Object.keys(op.set.props).some((k) => CUTOUT_PROPS.includes(k))) return `Set ${named(before, op.id)}: ${cutoutSaid(cutoutOf(find(after, op.id)?.clip.props))}`
      // its Adjust (TL7g): all of it as it now stands
      if (op.set.props && Object.keys(op.set.props).every((k) => ADJUST_PROP_LIST.includes(k))) return `Set ${named(before, op.id)}: ${adjustSaid(adjustOf(find(after, op.id)?.clip.props))}`
      // its noise reduced and its voice changed (TL8d): as they now stand, and the file it plays
      if (op.set.props && "voiced" in op.set.props) return `Set the sound ${named(before, op.id)}: ${voiceSaid(find(after, op.id)?.clip.props)}`
      // held steady (TL7k): its level, the moves kept and the zoom
      if (op.set.props && ("stabilised" in op.set.props || "steadied" in op.set.props)) return `Set ${named(before, op.id)}: ${steadySaid(find(after, op.id)?.clip.props)}`
      // cut out (TL7l): what is kept, and where its mattes are
      if (op.set.props && "matted" in op.set.props) return `Set ${named(before, op.id)}: ${matteSaid(find(after, op.id)?.clip.props)}`
      // its faces retouched (TL7n)
      if (op.set.props && "retouched" in op.set.props) return `Set ${named(before, op.id)}: ${retouchSaid(find(after, op.id)?.clip.props)}`
      const what = Object.entries({ ...op.set, ...op.set.props }).filter(([k]) => k !== "props").map(([k, v]) => (k === "enter" || k === "exit" || k === "combo" ? anim(k, v as Anim | null) : k === "off" ? (v ? "turned off" : "turned on") : k === "reverse" ? (v ? "played backward" : "played forward") : k === "mirror" ? (v ? "mirrored left to right" : "not mirrored") : /^crop(Left|Top|Right|Bottom)$/.test(k) ? `${Math.round(Number(v) * 100)}% cropped off the ${k.slice(4).toLowerCase()}` : k === "rotate" ? `turned to ${String(v)} degrees` : k === "curve" ? (v ? "a speed curve" : "no speed curve") : `${k} ${JSON.stringify(v)}`))
      return `Set ${named(before, op.id)}: ${what.join(", ")}${find(after, op.id)?.clip.length !== find(before, op.id)?.clip.length ? ` (now ${span(after, op.id)})` : ""}`
    }
    case "key":
      return `Keyed ${propSaid(op.prop)} of ${named(before, op.id)} to ${JSON.stringify(op.value)} at frame ${op.at} of the clip${op.ease ? `, ease ${JSON.stringify(op.ease)}` : ""}`
    case "unkey":
      return `Removed the key of ${propSaid(op.prop)} at frame ${op.at} of ${named(before, op.id)}`
    case "moveKey":
      return `Moved the key of ${propSaid(op.prop)} on ${named(before, op.id)} from frame ${op.at} to ${op.to} of the clip`
    case "ease":
      return `Set the ease of ${propSaid(op.prop)} after frame ${op.at} of ${named(before, op.id)} to ${JSON.stringify(op.ease)}`
    case "mark":
      return `Marker${op.marker.name ? ` "${op.marker.name}"` : ""} at ${tc(op.marker.at)}${op.clip ? ` on ${named(before, op.clip)}` : ""}`
    case "unmark":
      return `Removed marker ${op.id}`
    case "track":
      return `Track ${op.id}: ${Object.entries(op.set).map(([k, v]) => (typeof v === "boolean" ? (v ? k : `not ${k}`) : `${k} ${v}`)).join(", ")}`
    case "transition":
      return `Transition "${op.transition.kind}" on the cut after ${named(before, op.transition.after)}, ${frames(op.transition.length)} long`
    case "untransition":
      return `Removed transition ${op.id}`
    case "captions": {
      // captions made from what is said (TL7c): every line, so the agent can put each in where it is
      const made = after.tracks.find((k) => !before.tracks.some((o) => o.id === k.id))?.clips ?? []
      return `Made captions from what is said, ${made.length} line${made.length === 1 ? "" : "s"} in the "${op.style.title}" style on a caption track of their own: ${made.map((c) => `"${c.name}" ${tc(c.start)} to ${tc(end(c))}`).join("; ")}`
    }
    case "option":
      return `Timeline: ${Object.entries(op.set).map(([k, v]) => `${k} ${v ? "on" : "off"}`).join(", ")}`
    case "restore":
      return "Restored an earlier state"
  }
}

/** The operations that change which frames play and in what order: what a film's cut can carry into its next
 *  version today. The rest (keys, values, speed, markers, tracks) wait for each to be a code edit of its own. */
const CUT = new Set<Op["op"]>(["move", "trim", "split", "remove", "cut", "duplicate"])
export const isCut = (op: Op): boolean => CUT.has(op.op)

/** What changes how the timeline looks or behaves and not the film: its switches (magnet, snapping, linkage) and a
 *  track's height. Never sent, never counted as an edit. */
export const isView = (op: Op): boolean => op.op === "option" || (op.op === "track" && Object.keys(op.set).every((k) => k === "height"))

/** The steps' operations as numbered lines, those `keep` passes, the view's own left out; an agent's own (TL9c) say so. */
export function lines(steps: Edited[], keep: (op: Op) => boolean = () => true): string[] {
  return steps.flatMap((s) => s.ops.filter((o) => !isView(o) && keep(o)).map((o) => (s.by === "agent" ? "(yours, made through editor_edit) " : "") + said(o, s.before, s.after))).map((l, i) => `${i + 1}. ${l}`)
}

/** What the agent is sent for a sitting's edits. With `applied` (the version the cut was written into), the cut's
 *  operations are told as done and any others as decisions for it to make in that version; with none, the film has
 *  no composition here and every edit is a decision to make, the cut given as the frames to play. */
export function editsPrompt(item: { id: string; title: string }, steps: Edited[], o: { applied?: string; segments?: [number, number][]; fps: number; /** every edit is in the code, not only the cut */ all?: boolean }): string {
  const head = `Edits made by hand on the timeline of "${item.title}" (item ${item.id}).`
  const cut = o.segments?.length ? `The film now plays these frames of the render in order (${o.fps} fps): ${o.segments.map(([a, b]) => `${a}-${b}`).join(", ")}.` : ""
  if (!o.applied) {
    return [head, "They are decisions, not suggestions: apply them exactly as listed.", lines(steps).join("\n"), cut, "What is yours to do: make them in the composition, check the result, and post it with feed_post as the version that replaces this item."].filter(Boolean).join("\n\n")
  }
  const done = lines(steps, o.all ? undefined : isCut), rest = o.all ? [] : lines(steps, (op) => !isCut(op))
  return [
    head,
    done.length ? `Already applied in ${o.applied}. These are done: don't redo them, undo them or ask about them.\n${done.join("\n")}` : "",
    cut,
    rest.length ? `Also decided on the timeline and not yet in the code. They are decisions, not suggestions: make them in ${o.applied} exactly as listed (a key is a property's value at a frame of its clip; an ease is a cubic bezier's two handles).\n${rest.join("\n")}` : "",
    rest.length
      ? "What is yours to do: make the edits that aren't in the code yet, check the result, carry the change to what depends on it (captions, sound or beats timed to the old cut), and post it with feed_post as the version that replaces this item."
      : "What is yours to do: check the result, carry the change to what depends on it (captions, sound or beats timed to the old cut), and post a further version with feed_post only if you change something.",
  ].filter(Boolean).join("\n\n")
}
