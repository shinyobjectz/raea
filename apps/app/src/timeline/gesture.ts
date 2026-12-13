// What a pointer's drag and a key do to a timeline (docs/timeline.feature TL2 to TL4): the operation a gesture makes,
// worked out from frames alone, so the strip only measures pixels and draws. Snapping happens here: an edge within
// reach of a target goes to it, and the target is given back for the line drawn where it snapped.
import { type Clip, clips, end, find, type Frames, type Op, snap, snapMove, speedOf, type Target, targets, type Timeline, valueAt } from "./sdk"

export type Grip = "body" | "start" | "end"

export interface Drag {
  /** the clip pressed, and which part of it */
  id: string
  grip: Grip
  /** the clips that move with it (the picked ones, when it is one of them) */
  ids: string[]
}

/** The operation a drag makes when the pointer is `by` frames from where it pressed, and where it snapped.
 *  `within` is the snap's reach in frames (8 px at the strip's zoom); `free` (Cmd held) turns snapping off. */
export function dragOp(t: Timeline, d: Drag, by: number, o: { within: Frames; playhead?: Frames; beats?: Frames[]; free?: boolean; track?: string; /** Option held on an edge: the speed changes instead of the trim (TL6a) */ speed?: boolean }): { op?: Op; /** made after it, in the same step */ also?: Op; to?: Target } {
  const at = find(t, d.id)
  if (!at) return {}
  const c = at.clip
  const on = t.snapping && !o.free
  const to = on ? targets(t, { not: d.grip === "body" ? d.ids : [d.id], playhead: o.playhead, beats: o.beats }) : []
  if (d.grip === "body") {
    const moved = c.start + Math.round(by)
    const s = snapMove(moved, c.length, to, o.within)
    const delta = moved + s.by - c.start
    if (!delta && !o.track) return {}
    return { op: { op: "move", ids: d.ids, by: delta, ...(o.track && o.track !== at.track.id && { track: o.track }) }, to: s.to }
  }
  const edge = d.grip === "start" ? c.start : end(c)
  const s = snap(edge + by, to, o.within)
  if (s.frame === edge) return {}
  // Option held on an edge (TL6a, CapCut's): footage plays faster or slower so it is as long as where the edge is let
  // go, the same frames of it shown; from its start edge its end stays put (off the magnet's main track, which closes)
  if (o.speed && c.in !== undefined && !c.freeze && !c.curve) {
    const len = d.grip === "end" ? s.frame - c.start : end(c) - s.frame
    if (len < 1) return {}
    const shows = c.length * speedOf(c)
    const speed = Math.round(Math.min(100, Math.max(0.1, shows / len)) * 1000) / 1000
    if (speed === speedOf(c)) return {}
    const took = Math.max(1, Math.round(shows / speed))
    const keep = d.grip === "start" && !(t.magnet && at.track.kind === "main")
    return { op: { op: "set", id: c.id, set: { speed } }, ...(keep && { also: { op: "move", ids: [c.id], by: end(c) - took - c.start } }), to: s.to }
  }
  return { op: { op: "trim", id: c.id, edge: d.grip, to: s.frame }, to: s.to }
}

/** Every cut on the timeline: the frames where a clip starts or ends, in order. */
export const cutsOf = (t: Timeline): Frames[] => [...new Set(clips(t).flatMap((c) => [c.start, end(c)]))].sort((a, b) => a - b)
/** The cut before `frame`, and after it (Up and Down, TL2b). */
export const cutBefore = (t: Timeline, frame: Frames): Frames => [...cutsOf(t)].reverse().find((c) => c < frame) ?? 0
export const cutAfter = (t: Timeline, frame: Frames): Frames => cutsOf(t).find((c) => c > frame) ?? frame

/** The clips under `frame` that can be changed: what a split or a delete-left acts on with nothing picked. */
export const under = (t: Timeline, frame: Frames): string[] => t.tracks.filter((k) => !k.locked).flatMap((k) => k.clips.filter((c) => c.start < frame && frame < end(c) && !c.locked).map((c) => c.id))

/** The operations a key's action makes on the picked clips at the playhead (none: the action isn't an edit, or has
 *  nothing to act on). Q and W act on the picked clips under the playhead, else on the one clip under it. */
export function actionOps(t: Timeline, action: string, picked: string[], playhead: Frames): Op[] {
  const here = under(t, playhead)
  const pickedHere = picked.filter((id) => here.includes(id))
  const one = pickedHere.length ? pickedHere : here.length === 1 ? here : here.filter((id) => find(t, id)?.track.kind === "main")
  switch (action) {
    case "split":
      return pickedHere.length ? [{ op: "split", at: playhead, ids: pickedHere }] : here.length ? [{ op: "split", at: playhead }] : []
    case "split-all":
      return here.length ? [{ op: "split", at: playhead }] : []
    case "delete":
      return picked.length ? [{ op: "remove", ids: picked }] : []
    case "ripple-delete":
      return picked.length ? [{ op: "remove", ids: picked, ripple: true }] : []
    case "delete-left":
      return one.map((id) => ({ op: "cut", id, side: "left", at: playhead }))
    case "delete-right":
      return one.map((id) => ({ op: "cut", id, side: "right", at: playhead }))
    case "duplicate":
      return picked.length ? [{ op: "duplicate", ids: picked }] : []
    case "toggle":
      return picked.map((id) => ({ op: "set", id, set: { off: !find(t, id)?.clip.off } }))
    case "group":
      return picked.length > 1 ? picked.map((id) => ({ op: "set", id, set: { group: `g-${picked[0]}` } })) : []
    case "ungroup":
      return picked.filter((id) => find(t, id)?.clip.group).map((id) => ({ op: "set", id, set: { group: undefined } }))
    case "freeze": {
      // a still of three seconds, as CapCut's: on the picked clip under the playhead, else the main track's
      const id = pickedHere.find((x) => find(t, x)?.clip.in !== undefined)
      return [{ op: "freeze", at: playhead, length: Math.round(3 * t.fps), ...(id && { id }) }]
    }
    case "louder":
    case "quieter": {
      // a sound's level a tenth of a decibel up or down (TL8a, CapCut's Cmd+. and Cmd+,): each picked clip that is
      // heard (a sound, or footage whose sound is its own), keyed where its level is keyed
      const by = 10 ** ((action === "louder" ? 0.1 : -0.1) / 20)
      return picked.flatMap((id): Op[] => {
        const at = find(t, id)
        if (!at || at.track.locked || at.clip.locked) return []
        const c = at.clip
        if (!(at.track.kind === "sound" || c.kind === "audio" || (c.in !== undefined && !c.freeze && !c.muted))) return []
        const level = (v: number) => Math.round(Math.min(10, Math.max(0, v * by)) * 10000) / 10000
        const keys = c.keys?.volume
        if (keys?.length) {
          const into = playhead - c.start
          return into >= 0 && into <= c.length ? [{ op: "key", id, prop: "volume", at: into, value: level(valueAt(keys, into) as number) }] : []
        }
        return [{ op: "set", id, set: { volume: level(c.volume ?? 1) } }]
      })
    }
    case "reverse":
      return picked.filter((id) => find(t, id)?.clip.in !== undefined && !find(t, id)?.clip.freeze).map((id) => ({ op: "set", id, set: { reverse: !find(t, id)?.clip.reverse } }))
    case "extract":
      // footage whose sound is still its own (TL4c): not sound, words or a still, and not taken out already
      return picked.filter((id) => {
        const at = find(t, id)
        return !!at && at.track.kind !== "sound" && at.clip.kind !== "audio" && at.clip.in !== undefined && !at.clip.freeze && !at.clip.muted
      }).map((id) => ({ op: "extract", id }))
    case "text": {
      // three seconds of words at the playhead, on a text track (CapCut's default text)
      const taken = new Set(clips(t).map((x) => x.id))
      let n = 1
      while (taken.has(`text-${n}`)) n++
      return [{ op: "add", kind: "text", clip: { id: `text-${n}`, kind: "text", name: "Text", start: Math.max(0, Math.round(playhead)), length: Math.round(3 * t.fps) } }]
    }
    case "mirror":
    case "rotate": {
      // the picture's own: clips that show one (footage, a still, a sequence), not sound or words
      const pictures = picked.filter((id) => ["video", "image", "sequence"].includes(find(t, id)?.clip.kind ?? ""))
      return pictures.map((id) => {
        const p = find(t, id)!.clip.props ?? {}
        const props: Record<string, number | boolean> = action === "mirror" ? { mirror: p.mirror !== true } : { rotate: ((typeof p.rotate === "number" ? p.rotate : 0) + 90) % 360 }
        return { op: "set", id, set: { props } }
      })
    }
    case "compound":
      return picked.length > 1 ? [{ op: "compound", ids: picked }] : []
    case "uncompound":
      return picked.filter((id) => find(t, id)?.clip.inside?.length).map((id) => ({ op: "uncompound", id }))
    case "marker":
      return [{ op: "mark", marker: { id: `m${playhead}`, at: playhead } }]
    case "magnet":
      return [{ op: "option", set: { magnet: !t.magnet } }]
    case "snapping":
      return [{ op: "option", set: { snapping: !t.snapping } }]
    case "linkage":
      return [{ op: "option", set: { linkage: !t.linkage } }]
    default:
      return []
  }
}

/** What is copied: clips with the kind of track each came from, their starts from the earliest one's (TL3f). */
export interface Copied {
  clips: { kind: string; track: string; clip: Clip }[]
}
export function copyOf(t: Timeline, ids: string[]): Copied | undefined {
  const got = ids.flatMap((id) => {
    const at = find(t, id)
    return at ? [{ kind: at.track.kind, track: at.track.id, clip: at.clip }] : []
  })
  if (!got.length) return undefined
  const from = Math.min(...got.map((g) => g.clip.start))
  return { clips: got.map((g) => ({ ...g, clip: { ...g.clip, start: g.clip.start - from } })) }
}
/** The copied clips put down at the playhead, each on its own track (or one with room), under new ids. */
export function pasteOps(t: Timeline, c: Copied, playhead: Frames): Op[] {
  const taken = new Set(clips(t).map((x) => x.id))
  return c.clips.map(({ kind, track, clip }) => {
    let id = `${clip.id}+`
    while (taken.has(id)) id += "+"
    taken.add(id)
    return { op: "add", kind, track: t.tracks.some((k) => k.id === track && !k.locked) ? track : undefined, clip: { ...clip, id, group: undefined, start: playhead + clip.start } }
  })
}
/** A drag with Option held (TL3b): what it would have moved is copied and put down there instead, under new ids,
 *  the clips themselves left where they were; carried to another track, the copy goes on that one. */
export function dropCopies(t: Timeline, move: Op): Op[] {
  if (move.op !== "move") return [move]
  const c = copyOf(t, move.ids)
  if (!c) return []
  const from = Math.min(...c.clips.map((x) => find(t, x.clip.id)!.clip.start))
  const onto = move.track ? t.tracks.find((k) => k.id === move.track) : undefined
  return pasteOps(t, onto ? { clips: c.clips.map((x) => ({ ...x, track: onto.id, kind: onto.kind })) } : c, Math.max(0, from + move.by))
}
/** A clip's attributes onto others (Cmd+Shift+C, Cmd+Shift+V): its props, its level and fades, its speed and its
 *  keys, each key at the same frame of the clip it lands on when that clip is long enough. */
export function attributeOps(t: Timeline, from: Clip, onto: string[]): Op[] {
  const out: Op[] = []
  for (const id of onto) {
    const to = find(t, id)?.clip
    if (!to || to.id === from.id) continue
    out.push({ op: "set", id, set: { ...(from.props && { props: from.props as Record<string, number | number[] | string | boolean> }), ...(from.volume !== undefined && { volume: from.volume }), ...(from.fadeIn !== undefined && { fadeIn: from.fadeIn }), ...(from.fadeOut !== undefined && { fadeOut: from.fadeOut }), ...(from.curve ? { curve: from.curve } : from.speed !== undefined ? { speed: from.speed } : {}) } })
    for (const [prop, ks] of Object.entries(to.keys ?? {})) for (const k of ks) out.push({ op: "unkey", id, prop, at: k.at })
    for (const [prop, ks] of Object.entries(from.keys ?? {})) for (const k of ks) if (k.at <= to.length) out.push({ op: "key", id, prop, at: k.at, value: k.value, ...(k.ease !== undefined && { ease: k.ease }) })
  }
  return out
}

/** A clip and everything grouped with it: what a click on it picks (TL3g). */
export function withGroup(t: Timeline, id: string): string[] {
  const g = find(t, id)?.clip.group
  return g ? clips(t).filter((c) => c.group === g).map((c) => c.id) : [id]
}

/** What a pick key selects (TL3a). */
export function pickOf(t: Timeline, action: string, playhead: Frames): string[] | undefined {
  if (action === "pick-all") return clips(t).map((c) => c.id)
  if (action === "pick-none") return []
  if (action === "pick-left") return clips(t).filter((c) => end(c) <= playhead).map((c) => c.id)
  if (action === "pick-right") return clips(t).filter((c) => c.start >= playhead).map((c) => c.id)
}
