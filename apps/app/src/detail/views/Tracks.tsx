import { useEffect, useMemo, useRef, useState } from "react"
import { Fader, PianoRoll, Timeline } from "@audio-ui/react"
import Chevron from "~icons/solar/alt-arrow-right-linear"
import Redo from "~icons/solar/undo-right-linear"
import Undo from "~icons/solar/undo-left-linear"
import type { HandEdit, RollNote } from "@/agent/edit"
import { cn } from "@/lib/cn"
import { timecode } from "@/lib/format"
import { Button, IconButton } from "@/ui/primitives"
import { osWords } from "@/lib/machine"

// what a listen item's render played, from the host's /host/sounds (host/sounds.ts): the shapes it answers with
export interface TrackNote {
  id: string
  pitch: number
  start: number
  length: number
  velocity: number
}
export interface TrackClip {
  id: string
  from: number
  to: number
  label: string
  notes?: TrackNote[]
  src?: string
  prompt?: string
  gainDb?: number
  offset?: number
}
export interface Track {
  id: string
  name: string
  kind: "notes" | "clips" | "lines"
  bus: string
  clips: TrackClip[]
}

/** each bus's hue on the tracks: the music the sound lane's, the voice the words', foley the parts' */
const HUE: Record<string, string> = { music: "var(--lane-sound)", voice: "var(--lane-words)", sfx: "var(--lane-part)", ambience: "var(--lane-picture)" }
const hue = (bus: string) => HUE[bus] ?? "var(--lane-caption)"

/** each part's notes as they stand, by its clip's id */
type Rolls = Record<string, TrackNote[]>
const same = (a: TrackNote, b: TrackNote) => a.pitch === b.pitch && Math.abs(a.start - b.start) < 1e-4 && Math.abs(a.length - b.length) < 1e-4 && Math.abs(a.velocity - b.velocity) < 1e-4

/** The notes changed from what was rendered, in the render's seconds: what the host writes back (host/music.ts). */
function editsOf(parts: TrackClip[], rolls: Rolls): NonNullable<HandEdit["notes"]> {
  const out: NonNullable<HandEdit["notes"]> = []
  const abs = (c: TrackClip, n: TrackNote): RollNote => ({ start: c.from + n.start, length: n.length, pitch: n.pitch, velocity: n.velocity })
  for (const c of parts) {
    const now = rolls[c.id]
    if (!now) continue
    const by = new Map(now.map((n) => [n.id, n]))
    for (const was of c.notes ?? []) {
      const n = by.get(was.id)
      if (!n) out.push({ key: was.id, from: abs(c, was) })
      else if (!same(n, was)) out.push({ key: was.id, from: abs(c, was), to: abs(c, n) })
    }
  }
  return out
}

/** each clip's span and gain as they stand, by its id: start, length and offset in seconds */
interface Span {
  start: number
  length: number
  offset: number
  gainDb: number
  /** a sao() sound's prompt, which the next render makes it from */
  prompt?: string
}
type Clips = Record<string, Span>
/** a .mid file put in place of a part's notes: the file (base64), its name, and its notes on the roll */
interface Imported {
  file: string
  name: string
  notes: TrackNote[]
}
/** what's been changed on the tracks: the parts' notes, the clips, the buses' levels, the lines' words and the parts
 *  replaced by a .mid file */
interface Edits {
  notes: Rolls
  clips: Clips
  buses: Record<string, number>
  lines: Record<string, string>
  midi: Record<string, Imported>
}
const NONE: Edits = { notes: {}, clips: {}, buses: {}, lines: {}, midi: {} }
const partName = (c: TrackClip) => c.id.replace(/^part:/, "")

/** a file's bytes as base64, to send to the host */
async function base64(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer())
  let s = ""
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const spanOf = (c: TrackClip): Span => ({ start: c.from, length: c.to - c.from, offset: c.offset ?? 0, gainDb: c.gainDb ?? 0, ...(c.prompt ? { prompt: c.prompt } : {}) })
const moved = (a: Span, b: Span) =>
  Math.abs(a.start - b.start) > 1e-4 || Math.abs(a.length - b.length) > 1e-4 || Math.abs(a.offset - b.offset) > 1e-4 || Math.abs(a.gainDb - b.gainDb) > 0.05 || (a.prompt ?? "").trim() !== (b.prompt ?? "").trim()

/** The clips changed from what was rendered: what the host writes back (host/clips.ts). */
function clipEditsOf(clips: TrackClip[], now: Clips): NonNullable<HandEdit["clips"]> {
  const at = (s: Span) => ({ start: s.start, end: s.start + s.length, offset: s.offset, gainDb: s.gainDb })
  return clips.flatMap((c) => {
    const s = now[c.id]
    if (!s || !c.src || !moved(s, spanOf(c))) return []
    const prompt2 = s.prompt !== undefined && s.prompt.trim() !== c.prompt ? { prompt2: s.prompt.trim() } : {}
    return [{ src: c.src, ...(c.prompt ? { prompt: c.prompt } : {}), ...prompt2, from: at(spanOf(c)), to: at(s) }]
  })
}

const FIELD = "h-7 flex-1 rounded-md border border-line bg-side px-2 text-2xs text-ink outline-none placeholder:text-ink-4 focus:border-accent"
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`

/** The tracks under a listen item's wave: a lane per Music part, per bus and for the lines said, on the item's time,
 *  and the piano roll of the part picked. With a composition behind the item (`onRender`), they edit: a note moved,
 *  lengthened, re-pitched or deleted is written back into its Part, and a clip moved, trimmed or re-gained into its
 *  <Audio>, a bus's fader into its level, and rendered as the next version. Nothing shows when the render listed no sounds (made before the manifest
 *  did, or not by raea). */
export function Tracks({ media, source, duration, time, onSeek, onRender, folded = false }: { media: string; source?: string; duration: number; time: number; onSeek: (t: number) => void; onRender?: (e: HandEdit) => Promise<void>; /** start folded to one row: the timeline under the sound already shows its tracks (11-15: they showed twice) */ folded?: boolean }) {
  const [tracks, setTracks] = useState<Track[]>([])
  // opened or folded by the person, else folded while the timeline shows the tracks
  const [opened, setOpened] = useState<boolean>()
  const open = opened ?? !folded
  // the buses' levels the composition sets (a bus it doesn't set is at 0 dB)
  const [levels, setLevels] = useState<Record<string, number>>({})
  const [error, setError] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const [now, setNow] = useState<Edits>(NONE)
  const [past, setPast] = useState<Edits[]>([])
  const [future, setFuture] = useState<Edits[]>([])
  const [busy, setBusy] = useState(false)
  // the edits as of the last finished gesture: what an undo goes back past
  const committed = useRef<Edits>(NONE)
  useEffect(() => {
    let live = true
    fetch("/host/sounds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ media, source }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ tracks: Track[]; buses?: Record<string, number>; error?: string }>) : { tracks: [] }))
      .then((got) => {
        if (!live) return
        setTracks(got.tracks)
        setLevels(got.buses ?? {})
        setError(got.error)
      })
      .catch(() => live && setTracks([]))
    return () => {
      live = false
    }
  }, [media, source])
  const parts = useMemo(() => tracks.flatMap((t) => t.clips).filter((c) => c.notes), [tracks])
  const sounds = useMemo(() => tracks.filter((t) => t.kind === "clips").flatMap((t) => t.clips), [tracks])
  const part = parts.find((c) => c.id === picked)
  const sound = sounds.find((c) => c.id === picked)
  const said = useMemo(() => tracks.filter((t) => t.kind === "lines").flatMap((t) => t.clips), [tracks])
  const line = said.find((c) => c.id === picked)
  const lines = useMemo(() => said.flatMap((c) => (now.lines[c.id] !== undefined && now.lines[c.id].trim() && now.lines[c.id].trim() !== c.label ? [{ from: c.label, to: now.lines[c.id].trim() }] : [])), [said, now.lines])
  // a part replaced by a .mid file has no note edits of its own
  const notes = useMemo(() => editsOf(parts.filter((c) => !now.midi[c.id]), now.notes), [parts, now.notes, now.midi])
  const midi = useMemo(() => Object.entries(now.midi).map(([id, m]) => ({ part: id.replace(/^part:/, ""), file: m.file, name: m.name, count: m.notes.length })), [now.midi])
  const clips = useMemo(() => clipEditsOf(sounds, now.clips), [sounds, now.clips])
  const busNames = useMemo(() => [...new Set(tracks.map((t) => t.bus))].filter((b) => b !== "media"), [tracks])
  const level = (bus: string) => now.buses[bus] ?? levels[bus] ?? 0
  const buses = useMemo(() => Object.fromEntries(Object.entries(now.buses).filter(([b, db]) => Math.abs(db - (levels[b] ?? 0)) > 0.05)), [now.buses, levels])
  const changed = notes.length + clips.length + Object.keys(buses).length + lines.length + midi.length
  // the grid the roll snaps to: the closest two notes of any part start, or its shortest note (a sixteenth, in most
  // music); the roll keeps no note shorter than its grid, so a shorter note would be lengthened without being touched
  const grid = useMemo(() => {
    const steps = parts.flatMap((c) => {
      const s = [...new Set((c.notes ?? []).map((n) => n.start))].sort((a, b) => a - b)
      return [...s.slice(1).map((v, i) => v - s[i]), ...(c.notes ?? []).map((n) => n.length)]
    })
    return Math.max(1 / 32, Math.min(0.5, ...steps.map((g) => Math.round(g * 1000) / 1000).filter((g) => g > 0)))
  }, [parts])

  // each step reads the ref before moving it: the state updaters run later, after the ref has moved
  const commit = (next: Edits) => {
    const was = committed.current
    // a gesture that changed nothing (a note picked, not moved) is no step to undo
    if (JSON.stringify(next) === JSON.stringify(was)) return
    setPast((p) => [...p, was])
    setFuture([])
    committed.current = next
  }
  const undo = () => {
    const prev = past[past.length - 1]
    if (!prev) return
    const was = committed.current
    setFuture((f) => [was, ...f])
    setPast((p) => p.slice(0, -1))
    committed.current = prev
    setNow(prev)
  }
  const redo = () => {
    const next = future[0]
    if (!next) return
    const was = committed.current
    setPast((p) => [...p, was])
    setFuture((f) => f.slice(1))
    committed.current = next
    setNow(next)
  }
  const change = (f: (e: Edits) => Edits, done = false) => {
    if (done) {
      const next = f(committed.current)
      setNow(next)
      commit(next)
    } else setNow(f)
  }
  const setClip = (id: string, s: Span, done = false) => change((e) => ({ ...e, clips: { ...e.clips, [id]: s } }), done)
  const importMidi = async (c: TrackClip, f: File) => {
    setError(undefined)
    try {
      const file = await base64(f)
      const r = await fetch("/host/midi", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "read", file, part: partName(c) }) })
      if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
      const got = (await r.json()) as { notes: { midi: number; time: number; duration: number; velocity: number }[] }
      const notes = got.notes.map((n, i) => ({ id: `midi:${i}`, pitch: n.midi, start: n.time, length: n.duration, velocity: n.velocity }))
      change((e) => ({ ...e, midi: { ...e.midi, [c.id]: { file, name: f.name, notes } } }), true)
    } catch (e) {
      setError(`${f.name}: ${(e as Error).message}`)
    }
  }
  const exportMidi = async () => {
    setError(undefined)
    const r = await fetch("/host/midi", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "out", media, source }) })
    if (!r.ok) return setError((await r.text()) || `the host answered ${r.status}`)
    const a = document.createElement("a")
    a.href = URL.createObjectURL(await r.blob())
    a.download = `${media.split("/").pop()!.replace(/\.[^.]+$/, "")}.mid`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const render = async () => {
    if (!onRender || !changed) return
    setBusy(true)
    setError(undefined)
    try {
      await onRender({ ...(notes.length ? { notes } : {}), ...(clips.length ? { clips } : {}), ...(Object.keys(buses).length ? { buses } : {}), ...(lines.length ? { lines } : {}), ...(midi.length ? { midi: midi.map(({ part, file }) => ({ part, file })) } : {}) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (!tracks.length) return error ? <p className="mt-6 text-xs text-fail" data-testid="tracks-error">{error}</p> : null
  const hint = part
    ? "Drag a note to move it, its edge to lengthen it; Delete removes it."
    : sound
      ? `Drag the clip to move it, its edges to trim it${sound.prompt ? "; a new prompt makes it anew" : ""}.`
      : line
        ? "Change the line's words: it's said anew."
        : "Pick a part to edit its notes, a sound to move it, or a line to reword it."
  // folded: one quiet row that opens the notes, sounds and lines to edit (the piano roll, a sound moved, a line reworded)
  if (!open)
    return (
      <button type="button" onClick={() => setOpened(true)} className="mt-6 flex items-center gap-1.5 text-2xs text-ink-3 hover:text-ink" aria-expanded={false} data-testid="tracks-open">
        <Chevron className="size-3" />
        Edit the notes, sounds and lines
      </button>
    )
  return (
    <div className="mt-8" data-testid="tracks">
      {folded && (
        <button type="button" onClick={() => setOpened(false)} className="mb-2 flex items-center gap-1.5 text-2xs text-ink-3 hover:text-ink" aria-expanded data-testid="tracks-open">
          <Chevron className="size-3 rotate-90" />
          Notes, sounds and lines
        </button>
      )}
      <Timeline.Root duration={duration} position={time} onPositionChange={(t) => onSeek(t)} snapStep={1 / 30} className="flex flex-col gap-1">
        <Timeline.Viewport className="flex flex-col gap-1">
          <div className="flex">
            <span className="w-28 shrink-0">
              {tracks.some((t) => t.kind === "notes") && (
                <button className="text-2xs text-ink-3 hover:text-ink" onClick={() => void exportMidi()} data-testid="tracks-export">
                  Export MIDI
                </button>
              )}
            </span>
            <Timeline.Ruler className="relative h-5 flex-1 cursor-pointer" aria-label="Position">
              <Timeline.Playhead className="absolute inset-y-0 w-px bg-accent" />
            </Timeline.Ruler>
          </div>
          {tracks.map((t) => (
            <Timeline.Track key={t.id} className="flex h-9" data-testid={`track-${t.id}`}>
              <Timeline.TrackHeader className="flex w-28 shrink-0 items-center gap-2 pr-3 text-2xs text-ink-3">
                <span className="size-2 shrink-0 rounded-full" style={{ background: hue(t.bus) }} />
                <span className="truncate">{t.name}</span>
              </Timeline.TrackHeader>
              <Timeline.Lane className="relative flex-1 rounded-md bg-ink/[0.03]">
                {t.clips.map((c) => {
                  // a bus's clips move and trim when there's a composition to write them into
                  const edits = !!onRender && t.kind === "clips" && !!c.src
                  const v = now.clips[c.id] ?? spanOf(c)
                  const dirty = (now.notes[c.id] && editsOf([c], now.notes).length) || (now.clips[c.id] && moved(now.clips[c.id], spanOf(c)))
                  return (
                    <Timeline.Clip
                      key={c.id}
                      value={{ start: v.start, length: Math.max(0.01, v.length), offset: v.offset, fadeIn: 0, fadeOut: 0 }}
                      movable={edits}
                      disabled={!edits && t.kind === "clips"}
                      minLength={1 / 30}
                      selected={picked === c.id}
                      onSelectedChange={() => setPicked(c.id)}
                      onValueChange={(x) => edits && setClip(c.id, { ...v, start: x.start, length: x.length, offset: x.offset })}
                      onValueCommitted={(x) => edits && setClip(c.id, { ...v, start: x.start, length: x.length, offset: x.offset }, true)}
                      aria-label={c.label}
                      data-testid={`clip-${c.id}`}
                      className={cn("absolute inset-y-0.5 overflow-hidden rounded-sm border border-transparent text-2xs leading-8 text-lane-ink", picked === c.id && "border-ink")}
                      style={{ background: `color-mix(in oklch, ${hue(t.bus)} 70%, transparent)` }}
                      title={c.prompt ?? c.label}
                    >
                      {edits ? (
                        <>
                          <Timeline.ClipHeader className="absolute inset-0 cursor-grab truncate px-1.5" data-testid="clip-body">
                            {c.label}
                            {dirty ? " •" : ""}
                          </Timeline.ClipHeader>
                          <Timeline.ClipHandle edge="start" className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" data-testid="clip-start" />
                          <Timeline.ClipHandle edge="end" className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" data-testid="clip-end" />
                        </>
                      ) : (
                        <span className="block truncate px-1.5">
                          {c.label}
                          {dirty ? " •" : ""}
                        </span>
                      )}
                    </Timeline.Clip>
                  )
                })}
                <Timeline.Playhead className="pointer-events-none absolute inset-y-0 w-px bg-accent" />
              </Timeline.Lane>
            </Timeline.Track>
          ))}
        </Timeline.Viewport>
      </Timeline.Root>
      {part?.notes && (
        <Roll
          part={part}
          notes={now.midi[part.id]?.notes ?? now.notes[part.id] ?? part.notes}
          grid={grid}
          editable={!!onRender && !now.midi[part.id]}
          imported={now.midi[part.id]?.name}
          onImport={onRender && ((f) => void importMidi(part, f))}
          onChange={(n) => change((e) => ({ ...e, notes: { ...e.notes, [part.id]: n } }))}
          onCommit={(n) => change((e) => ({ ...e, notes: { ...e.notes, [part.id]: n } }), true)}
        />
      )}
      {sound && onRender && sound.src && (
        <div className="mt-4 rounded-md border border-line p-3">
          <Level
            label={sound.label}
            title={sound.prompt}
            id="clip-gain"
            value={(now.clips[sound.id] ?? spanOf(sound)).gainDb}
            onChange={(db, done) => setClip(sound.id, { ...(now.clips[sound.id] ?? spanOf(sound)), gainDb: db }, done)}
          />
          {sound.prompt && (
            <label className="mt-2 flex items-center gap-3 text-2xs text-ink-3">
              <span className="w-40">Made from</span>
              <input
                className={FIELD}
                value={(now.clips[sound.id] ?? spanOf(sound)).prompt ?? ""}
                onChange={(e) => setClip(sound.id, { ...(now.clips[sound.id] ?? spanOf(sound)), prompt: e.target.value })}
                onBlur={(e) => setClip(sound.id, { ...(now.clips[sound.id] ?? spanOf(sound)), prompt: e.target.value }, true)}
                data-testid="clip-prompt"
              />
            </label>
          )}
        </div>
      )}
      {line && onRender && (
        <label className="mt-4 flex items-center gap-3 rounded-md border border-line p-3 text-2xs text-ink-3">
          <span className="w-40">Says</span>
          <input
            className={FIELD}
            value={now.lines[line.id] ?? line.label}
            onChange={(e) => change((x) => ({ ...x, lines: { ...x.lines, [line.id]: e.target.value } }))}
            onBlur={(e) => change((x) => ({ ...x, lines: { ...x.lines, [line.id]: e.target.value } }), true)}
            data-testid="line-text"
          />
        </label>
      )}
      {onRender && source && (
        <div className="mt-4 flex flex-col gap-1.5 rounded-md border border-line p-3" data-testid="buses">
          {busNames.map((b) => (
            <Level key={b} label={`${b} bus`} id={`bus-${b}`} value={level(b)} onChange={(db, done) => change((e) => ({ ...e, buses: { ...e.buses, [b]: db } }), done)} />
          ))}
        </div>
      )}
      {onRender && (
        <div className="mt-3 flex items-center gap-2">
          <IconButton label="Undo" kbd={osWords("⌘Z")} onClick={undo} disabled={!past.length} data-testid="roll-undo">
            <Undo />
          </IconButton>
          <IconButton label="Redo" kbd={osWords("⇧⌘Z")} onClick={redo} disabled={!future.length} data-testid="roll-redo">
            <Redo />
          </IconButton>
          <span className="flex-1 text-2xs text-ink-3" data-testid="roll-summary">
            {changed ? [...midi.map((m) => `${m.part} from ${m.name} (${plural(m.count, "note")})`), notes.length && `${plural(notes.length, "note")} changed`, clips.length && `${plural(clips.length, "clip")} changed`, lines.length && `${plural(lines.length, "line")} reworded`, Object.keys(buses).length && `${plural(Object.keys(buses).length, "bus", "buses")} set`].filter(Boolean).join(", ") : hint}
          </span>
          {error && <span className="text-2xs text-fail" data-testid="roll-error">{error}</span>}
          <Button variant="primary" disabled={!changed || busy} onClick={() => void render()} data-testid="listen-render">
            {busy ? "Rendering…" : "Render edit"}
          </Button>
        </div>
      )}
    </div>
  )
}

/** A gain in dB on a fader, -30 to +6: a sound's or a bus's. */
function Level({ label, title, id, value, onChange }: { label: string; title?: string; id: string; value: number; onChange: (db: number, done: boolean) => void }) {
  const r = (v: number) => Math.round(v * 10) / 10
  return (
    <Fader.Root
      orientation="horizontal"
      min={-30}
      max={6}
      step={0.5}
      value={value}
      onValueChange={(v) => onChange(r(v), false)}
      onValueCommitted={(v) => onChange(r(v), true)}
      className="flex items-center gap-3 text-2xs text-ink-3"
      data-testid={id}
    >
      <span className="w-40 truncate" title={title ?? label}>
        {label}
      </span>
      <Fader.Control className="relative h-4 flex-1 cursor-pointer">
        <Fader.Track className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-ink/10">
          <Fader.Indicator className="absolute inset-y-0 rounded-full bg-lane-part" />
        </Fader.Track>
        <Fader.Thumb aria-label={`${label} gain`} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" data-testid={`${id}-thumb`} />
      </Fader.Control>
      <span className="tabular w-14 text-right font-mono" data-testid={`${id}-value`}>
        {value.toFixed(1)} dB
      </span>
    </Fader.Root>
  )
}

/** A Music part's notes on a piano roll, two semitones either side of its range so a note can be moved up or down. */
function Roll({
  part,
  notes,
  grid,
  editable,
  imported,
  onImport,
  onChange,
  onCommit,
}: {
  part: TrackClip
  notes: TrackNote[]
  grid: number
  editable: boolean
  /** the .mid file the part's notes are to come from */
  imported?: string
  onImport?: (f: File) => void
  onChange: (n: TrackNote[]) => void
  onCommit: (n: TrackNote[]) => void
}) {
  const pitches = [...(part.notes ?? []), ...notes].map((n) => n.pitch)
  const length = Math.max(part.to - part.from, ...notes.map((n) => n.start + n.length))
  const [lo, hi] = [Math.min(...pitches) - 2, Math.max(...pitches) + 2]
  return (
    <div className="mt-4 rounded-md border border-line p-3" data-testid="piano-roll">
      <div className="tabular mb-2 flex justify-between font-mono text-2xs text-ink-4">
        <span>
          {part.label}
          {imported && <span className="text-ink-3"> · from {imported}</span>}
        </span>
        <span className="flex items-center gap-3">
          {onImport && (
            <label className="cursor-pointer text-ink-3 hover:text-ink" data-testid="roll-import">
              Import MIDI…
              <input
                type="file"
                accept=".mid,.midi,audio/midi"
                className="hidden"
                data-testid="roll-import-file"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) onImport(f)
                  e.target.value = ""
                }}
              />
            </label>
          )}
          <span>
            {timecode(part.from, true)} – {timecode(part.to, true)}
          </span>
        </span>
      </div>
      <Timeline.Root duration={length} snapStep={grid}>
        <PianoRoll.Root
          value={notes}
          minPitch={lo}
          maxPitch={hi}
          disabled={!editable}
          className="flex"
          style={{ height: `${(hi - lo + 1) * 10}px` }}
          onValueChange={(v, d) => {
            // a note is changed or removed here, never added: the host writes back the notes the render played
            if (d.edit === "add" || d.edit === "duplicate" || d.edit === "paste") return d.cancel()
            onChange(v as TrackNote[])
          }}
          onValueCommitted={(v) => onCommit(v as TrackNote[])}
        >
          <PianoRoll.Keys className="flex w-10 shrink-0 flex-col">
            <PianoRoll.Rows>
              {(pitch) => (
                <PianoRoll.Key key={pitch} pitch={pitch} className="flex flex-1 items-center text-[9px] text-ink-4">
                  <PianoRoll.KeyLabel />
                </PianoRoll.Key>
              )}
            </PianoRoll.Rows>
          </PianoRoll.Keys>
          <PianoRoll.Grid aria-label="Notes" className="relative flex-1 bg-ink/[0.03]">
            <PianoRoll.Notes>
              {(note) => (
                <PianoRoll.Note key={note.id} note={note} className="absolute rounded-[2px] bg-lane-sound data-[selected]:outline data-[selected]:outline-1 data-[selected]:outline-ink" data-testid="roll-note">
                  <PianoRoll.NoteHandle edge="start" className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize" />
                  <PianoRoll.NoteHandle edge="end" className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize" data-testid="roll-note-end" />
                </PianoRoll.Note>
              )}
            </PianoRoll.Notes>
          </PianoRoll.Grid>
        </PianoRoll.Root>
      </Timeline.Root>
    </div>
  )
}
