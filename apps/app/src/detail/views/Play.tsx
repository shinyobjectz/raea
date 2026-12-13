import { useCallback, useEffect, useRef, useState } from "react"
import Pause from "~icons/solar/pause-bold"
import PlayIcon from "~icons/solar/play-bold"
import Restart from "~icons/solar/restart-linear"
import StepIcon from "~icons/solar/skip-next-bold"
import { timecode } from "@/lib/format"
import type { PlayItem } from "@/model/types"
import { useNav } from "@/nav"
import { useStore } from "@/store"
import { IconButton, Kbd } from "@/ui/primitives"
import { Frame, Stage } from "../blocks/Frame"
import { Toolbar, useCommonTools } from "../blocks/Toolbar"
import { useDetail } from "../context"
import { useTime } from "../clock"

/** the stage's picture size: the game lays itself out at this and scales its own units to fill it */
const W = 1280
const H = 720

/** what raea-page-host's live stage says (engine/page/host/src/stage.rs, stage.status) */
interface StageStatus {
  showing: string | null
  frame: number
  playing: boolean
  fps: number
  painted: number
  size: [number, number]
  error: string | null
}

/** An element of the live game as the engine reads it (stage.pick, stage.inspect; engine/page/host/src/stage.rs) */
interface Picked {
  id: number
  kind: string
  /** the components it was rendered in, nearest first ("Paddle Court Pong") */
  owner: string
  /** its box in the stage's pixels */
  stage?: [number, number, number, number]
  props: Record<string, unknown>
  text: string
}

/** A prop changed in the inspector, written into the composition's next version (stage.tweak) */
interface Change {
  owner: string
  kind: string
  /** `style.KEY` for a style entry */
  prop: string
  value: number | string | boolean
}

/** The engine's host calls, where the app runs in raea (blitz/entry.tsx sets it); absent in Chrome. */
const engine = () => (globalThis as { __raea_engine?: { call: <T>(name: string, args?: unknown) => Promise<T> } }).__raea_engine

/** The item's game played live by the engine: shown with `src`, its keys and pointer sent while it's up, its status
 *  read back. Returns the status, a restart (the composition opened again: its latest version), pause (play on or
 *  off), step (paused: n frames of the game's own clock on, the keys held as they are) and tweak (props written into
 *  the next version, which the stage then plays from the same frame; resolves to its file). */
function useLive(src: string | undefined) {
  const [status, setStatus] = useState<StageStatus | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [opened, setOpened] = useState(0)
  const restart = useCallback(() => setOpened((n) => n + 1), [])
  // the version a tweak wrote of this item's composition, which a restart opens
  const version = useRef<{ of: string; at: string } | null>(null)

  useEffect(() => {
    const e = engine()
    if (!e || !src) return
    let up = true
    const at = version.current?.of === src ? version.current.at : src
    e.call("stage.show", { src: at, w: W, h: H }).then(
      () => setRefused(null),
      (err: Error) => up && setRefused(err.message || String(err)),
    )
    const key = (down: boolean) => (ev: KeyboardEvent) => {
      if (ev.target instanceof HTMLTextAreaElement || ev.target instanceof HTMLInputElement) return
      if (down && ev.key.toLowerCase() === "r" && !ev.repeat) return restart()
      if (down && ev.repeat) return
      ev.preventDefault()
      e.call("stage.key", { key: ev.key, down }).catch(() => {})
    }
    const down = key(true)
    const upKey = key(false)
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", upKey)
    const read = setInterval(() => {
      e.call<StageStatus>("stage.status").then((s) => up && setStatus(s), () => {})
    }, 100)
    return () => {
      up = false
      clearInterval(read)
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", upKey)
      e.call("stage.show", { src: null }).catch(() => {})
    }
  }, [src, opened, restart])
  // paused or playing as the engine says it is (its status), not as asked: frames already due still step
  const pause = useCallback((on: boolean) => void engine()?.call("stage.play", { on: !on }).catch(() => {}), [])
  const step = useCallback((n = 1) => void engine()?.call("stage.step", { n }).catch(() => {}), [])
  const tweak = useCallback(
    async (changes: Change[]) => {
      const e = engine()
      if (!e || !src) throw new Error("The game plays live in the raea app.")
      const r = await e.call<{ written: string }>("stage.tweak", { changes })
      version.current = { of: src, at: r.written }
      return r.written
    },
    [src],
  )
  return { status, refused, restart, opened, pause, step, tweak }
}

/** play: the build running live on the engine's stage, only here (never in the feed), with its controls, a restart,
 *  and notes dropped at the moment something happens on the game clock. A game is never shown as a video: outside
 *  raea (Chrome) the stage says where it plays. */
export function Play({ item }: { item: PlayItem }) {
  const { setTime, tool } = useDetail()
  const time = useTime()
  const common = useCommonTools({ pick: false })
  const { recordPlay } = useStore()
  const { open } = useNav()
  const openRef = useRef(open)
  openRef.current = open
  const [recording, setRecording] = useState<"idle" | "busy" | string>("idle")
  // a play of the game's composition recorded offscreen and posted as a watch item, to scrub, pause and retune
  const record = () => {
    setRecording("busy")
    recordPlay(item.id).then(
      (p) => {
        setRecording("idle")
        openRef.current(p.id)
      },
      (e: Error) => setRecording(e.message || "The play didn't record"),
    )
  }
  const live = !!engine()
  const { status, refused, restart, opened, pause, step, tweak } = useLive(item.source)
  const paused = !!status?.showing && !status.playing
  const frame = status?.showing ? status.frame : 0
  const fps = status?.fps || 60
  useEffect(() => setTime(frame / fps), [frame, fps, setTime])
  const error = refused ?? status?.error ?? (item.source ? null : "This game has no composition to play.")
  // paused, a press on the stage picks the element under it; playing, the pointer is the game's
  const [picked, setPicked] = useState<Picked | null>(null)
  const stage = (pointer: "down" | "up" | "move") => (ev: React.PointerEvent<HTMLElement>) => {
    const e = engine()
    if (!e) return
    const r = ev.currentTarget.getBoundingClientRect()
    if (!r.width || !r.height) return
    const x = ((ev.clientX - r.left) / r.width) * W
    const y = ((ev.clientY - r.top) / r.height) * H
    if (paused) {
      if (pointer === "down") e.call<Picked | null>("stage.pick", { x, y }).then(setPicked, () => setPicked(null))
      return
    }
    e.call("stage.pointer", { x, y, down: pointer === "down" || (pointer === "move" && ev.buttons > 0) }).catch(() => {})
  }
  // a tweak's version plays from the same frame: the picked element is read again from it
  const [wrote, setWrote] = useState(0)
  const change = useCallback(
    async (c: Change[]) => {
      const at = await tweak(c)
      setWrote((n) => n + 1)
      return at
    },
    [tweak],
  )
  // the picked element read again as the game moves on (a step, or play) or a new version plays
  const pickedId = picked?.id
  useEffect(() => {
    if (pickedId === undefined) return
    engine()?.call<Picked | null>("stage.inspect", { id: pickedId }).then(setPicked, () => {})
  }, [pickedId, frame, wrote])
  useEffect(() => setPicked(null), [opened])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Stage>
        <Frame pickable={false} overlay={tool === "comment"}>
          {live && !error ? (
            <img
              data-raea-stage=""
              data-testid="game"
              alt=""
              className="size-full rounded-sm bg-black"
              onPointerDown={stage("down")}
              onPointerUp={stage("up")}
              onPointerMove={stage("move")}
            />
          ) : (
            // what went wrong in a line, its file by name; the whole of it (the path, the stack) on hover (11-15: the
            // stage showed a full path and a bundle line)
            <div data-testid="game" className="grid size-full place-items-center rounded-sm bg-black px-8 text-center" title={error ?? undefined}>
              {error ? (
                // (a width of its own, not only a cap: raea's window measured a capped box's height at its words'
                // unwrapped width, one line, and the error's second line was cut off)
                <span className="flex w-full max-w-md flex-col gap-1">
                  <span className="text-sm text-ink-2">This game couldn't start</span>
                  <span className="line-clamp-2 text-2xs text-ink-4">{shortError(error)}</span>
                </span>
              ) : (
                <span className="text-sm text-ink-2">The game plays live in the raea app.</span>
              )}
            </div>
          )}
          {picked?.stage && (
            <span
              data-testid="picked-box"
              className="pointer-events-none absolute rounded-xs outline-2 outline-accent"
              style={{ left: `${(picked.stage[0] / W) * 100}%`, top: `${(picked.stage[1] / H) * 100}%`, width: `${(picked.stage[2] / W) * 100}%`, height: `${(picked.stage[3] / H) * 100}%` }}
            />
          )}
          {live && !error && (
            <span className="absolute top-3 left-3 flex items-center gap-1.5 rounded-sm bg-stage/75 px-1.5 text-2xs leading-5 text-ink-2">
              <span className="size-1.5 rounded-full bg-fail" /> Live · run {opened + 1}
            </span>
          )}
        </Frame>
        {picked && <Inspector picked={picked} onChange={change} onClose={() => setPicked(null)} />}
      </Stage>
      <Toolbar
        keys={false}
        left={
          <>
            <IconButton label="Restart" kbd="R" data-testid="restart" disabled={!live} onClick={restart}>
              <Restart />
            </IconButton>
            <IconButton label={paused ? "Play" : "Pause"} data-testid="stage-pause" data-state={paused ? "paused" : "playing"} disabled={!live || !!error} onClick={() => pause(!paused)}>
              {paused ? <PlayIcon /> : <Pause />}
            </IconButton>
            <IconButton label="Step one frame" data-testid="stage-step" disabled={!paused} onClick={() => step(1)}>
              <StepIcon />
            </IconButton>
            <span className="tabular mx-2 font-mono text-xs text-ink-2" data-testid="game-clock" data-text={String(frame)} data-value={frame}>
              {timecode(time, true)}
              {paused && <span className="ml-1.5 text-ink-3">frame {frame}</span>}
            </span>
            <span className="mx-2 h-4 w-px bg-line" />
            <span className="flex items-center gap-4 text-xs text-ink-3" data-testid="controls">
              {item.controls.map((c) => (
                <span key={c.keys} className="flex items-center gap-1.5">
                  <Kbd>{c.keys}</Kbd>
                  {c.does}
                </span>
              ))}
            </span>
          </>
        }
        common={common}
        right={
          item.source && (
            <span className="flex items-center gap-2 text-xs">
              {recording !== "idle" && recording !== "busy" && (
                <span className="max-w-72 truncate text-fail" title={recording}>
                  {recording}
                </span>
              )}
              <button
                type="button"
                data-testid="record-play"
                disabled={recording === "busy"}
                onClick={record}
                className="rounded-md border border-line-strong px-3 py-1 font-medium whitespace-nowrap text-ink-2 hover:bg-hover hover:text-ink disabled:animate-pulse"
              >
                {recording === "busy" ? "Recording a play…" : "Record a play to edit"}
              </button>
            </span>
          )
        }
      />
    </div>
  )
}

/** An error in a line: its first, each absolute path cut to its file's name. */
export const shortError = (e: string) => (e.split("\n")[0] ?? e).replace(/(?:~|\/)[^\s:]*\/([^/\s:]+)/g, "$1")

const shown = (v: unknown) => (typeof v === "number" ? String(Math.round(v * 100) / 100) : typeof v === "string" ? v : JSON.stringify(v))

/** What's typed over a value, as that value's kind: a number stays a number (refused when it isn't one) */
const typed = (text: string, was: unknown): number | string | boolean | null => {
  if (typeof was === "number") return text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : null
  if (typeof was === "boolean") return text === "true" ? true : text === "false" ? false : null
  return text
}

/** The picked element: what it is (its component, its kind), where it is on the stage, and its props as the frame has
 *  them (style's entries one by one), read again at each frame. A value typed over (Enter) is written into the
 *  composition's next version, which then plays on from this frame; the card says which file, or why it couldn't. */
function Inspector({ picked, onChange, onClose }: { picked: Picked; onChange: (c: Change[]) => Promise<string>; onClose: () => void }) {
  const [name, ...outer] = picked.owner ? picked.owner.split(" ") : [picked.kind]
  const style = picked.props.style && typeof picked.props.style === "object" ? (picked.props.style as Record<string, unknown>) : {}
  const rest = Object.entries(picked.props).filter(([k]) => k !== "style")
  const rect = picked.stage?.map((n) => Math.round(n))
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null)
  const change = (prop: string, text: string, was: unknown) => {
    const value = typed(text, was)
    if (value === null) return setSaid({ ok: false, text: `${prop} takes a ${typeof was}` })
    if (value === was) return
    onChange([{ owner: name, kind: picked.kind, prop, value }]).then(
      (at) => setSaid({ ok: true, text: `Wrote ${at.split("/").pop()}` }),
      (e: Error) => setSaid({ ok: false, text: e.message || String(e) }),
    )
  }
  const row = (k: string, v: unknown, id: string, value?: number, prop?: string) => (
    <div key={id} className="flex items-center gap-3 py-0.5" data-testid={`inspect-${id}`} data-text={shown(v)} data-value={value}>
      <span className="w-28 shrink-0 truncate text-ink-3">{k}</span>
      {prop && ["number", "string", "boolean"].includes(typeof v) ? (
        <input
          // made again when the frame gives it a new value
          key={shown(v)}
          data-testid={`edit-${id}`}
          aria-label={`${name}'s ${k}`}
          defaultValue={shown(v)}
          spellCheck={false}
          onKeyDown={(ev) => {
            if (ev.key === "Enter") change(prop, ev.currentTarget.value, v)
            if (ev.key === "Escape") ev.currentTarget.value = shown(v)
          }}
          className="min-w-0 flex-1 rounded-xs bg-transparent px-1 font-mono text-ink-2 outline-none hover:bg-hover focus:bg-hover focus:text-ink"
        />
      ) : (
        <span className="min-w-0 truncate font-mono text-ink-2">{shown(v)}</span>
      )}
    </div>
  )
  return (
    <section data-testid="inspector" aria-label="Inspector" className="absolute top-4 right-4 flex max-h-[calc(100%-2rem)] w-72 flex-col overflow-hidden rounded-md border border-line bg-ground/95 text-xs">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="font-medium text-ink" data-testid="inspect-name" data-text={name}>
          {name}
        </span>
        <span className="font-mono text-ink-3">{picked.kind}</span>
        <button type="button" aria-label="Close the inspector" data-testid="inspect-close" onClick={onClose} className="ml-auto text-ink-3 hover:text-ink">
          ×
        </button>
      </header>
      <div className="min-h-0 overflow-auto px-3 py-2">
        {outer.length > 0 && <div className="pb-1.5 text-ink-4">in {outer.join(" in ")}</div>}
        {/* the box's top as its value, for the conformance case's read of a move */}
        {rect && row("box", rect.join(", "), "box", rect[1])}
        {picked.text && row("text", picked.text, "text")}
        {Object.entries(style).map(([k, v]) => row(k, v, `style-${k}`, typeof v === "number" ? v : undefined, `style.${k}`))}
        {rest.map(([k, v]) => row(k, v, `prop-${k}`, typeof v === "number" ? v : undefined, k))}
      </div>
      {said && (
        <footer data-testid="inspect-said" data-text={said.text} className={`border-t border-line px-3 py-2 ${said.ok ? "text-ink-3" : "text-fail"}`}>
          {said.text}
        </footer>
      )}
    </section>
  )
}
