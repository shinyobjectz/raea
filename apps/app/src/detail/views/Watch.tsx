import { useCallback, useEffect } from "react"
import OpenIcon from "~icons/solar/arrow-right-up-linear"
import { compositionHash, type Composition } from "@/compositions/data"
import { mediaUrl } from "@/model/data"
import { canPick, versionNumber } from "@/model/rules"
import type { WatchItem } from "@/model/types"
import { useStore } from "@/store"
import { StatusGlyph } from "@/ui/primitives"
import { Wipe } from "../blocks/Compare"
import { Frame, Stage } from "../blocks/Frame"
import { Filmstrip } from "../blocks/Filmstrip"
import { timelineOn, WatchTimeline } from "@/timeline/WatchTimeline"
import { useComposition } from "@/timeline/composition"
import { StageNote, WindowDraft } from "@/compositions/CompositionEditor"
import { MoreItems, MoreMenu } from "../blocks/MediaActions"
import { ON_PICTURE, Toolbar, useCommonTools, type Tool } from "../blocks/Toolbar"
import { useDetail } from "../context"
import { FilmLabels, GUTTER } from "../blocks/Callouts"
import { useTime } from "../clock"
import { usePlayer } from "../player"
import { useLod } from "../lod"
import { useLayersHeader, useMask } from "../layers"
import { pinShows } from "../blocks/Inline"
import { usePoster } from "@/lib/frames"
import { VolumeControl } from "@/ui/Volume"
import { workspaceNameOf } from "@/model/workspace"

/** watch: one clean player. Templates: review (the player and its notes), compare (a wipe against the previous
 *  version, both in sync), point (pick a part in a paused frame). Agents fill slots; they never build the player.
 *  A render with a composition behind it is edited in the composition editor, not here: E (or the bar's tool) opens
 *  it on that composition (docs/editing.feature). */
export function Watch({ item, template }: { item: WatchItem; template: string }) {
  const { versions, setFocus, clock, tool } = useDetail()
  const { byId } = useStore()
  const m = item.media[0]
  // under the timeline the film stops at its end, as an editor's does; the old strip's player goes round
  const { video, other, aspect, seek, pause, element, playing, toggle, volume, buffering } = usePlayer(item.duration, m?.aspect, { loop: !timelineOn() })
  const comments = (byId.get(item.id) ?? item).comments ?? []
  // a tick on the scrubber: to its moment, held there, its comment open on the picture (R1d)
  const openComment = (id: string) => {
    const t = comments.find((c) => c.id === id)?.pin?.t
    if (t !== undefined) seek(t)
    pause()
    setFocus(id)
  }
  const prev = versions.length > 1 ? (versions[versions.length - 2] as WatchItem) : undefined
  const isVideo = m?.kind === "video"
  const made = usePoster(isVideo && !m.poster ? m.path : undefined)
  // the full render, never a light copy (lod.ts)
  const lod = useLod(isVideo ? m.path : undefined)
  // a raea render's layers (docs/review.feature R2d): every layer in the picture selectable, the same for 3D and page
  const header = useLayersHeader(isVideo && m.raeaMade ? m.path : undefined)
  const fixtureParts = (item.parts?.length ?? 0) > 0
  const pickable = canPick(item) && (fixtureParts || !!header)
  // R2f: a raea render without its layers says how to get them, rather than a Select that picks nothing
  const pickWhy = canPick(item) && isVideo && !fixtureParts && header === null ? "Rendered without layers: export again with Selectable layers on" : undefined
  const common = useCommonTools({ pick: pickable, pickWhy, draw: true })
  // the film holds still while you draw on it, as raea cloud's review does
  const drawingOn = tool === "pen" || tool === "arrow" || tool === "box"
  useEffect(() => {
    if (drawingOn) pause()
  }, [drawingOn]) // eslint-disable-line react-hooks/exhaustive-deps
  const source = isVideo && template !== "compare" ? item.source : undefined
  const openEditor = useCallback(() => {
    if (source) void editorFor(item.project, source).then((hash) => (location.hash = hash))
  }, [item.project, source])
  const tools: Tool[] = source ? [{ id: "edit", label: "Edit in the composition editor", icon: <OpenIcon />, kbd: "E", onClick: openEditor }] : []

  // E is the Edit tool's key: the toolbar answers it (src/tools/Dock.tsx)

  // an agent's proposal (feed_propose): planned, with nothing made yet to show or play (0.1.4 review: this read the
  // missing file's path and the detail view failed)
  if (!m)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <Stage className="dot-grid">
          <div className="max-w-sm text-center text-sm text-ink-3" data-testid="watch-planned">
            Planned: nothing made yet. Notes left here go to the agent before it starts.
          </div>
        </Stage>
        <Toolbar common={common.filter((t) => !ON_PICTURE.has(t.id))} />
      </div>
    )

  if (!isVideo)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <Stage>
          <Frame pickable={false} overlay={false}>
            <img src={mediaUrl(m.path)} alt="" className="size-full object-contain opacity-40" />
            <span className="absolute inset-0 grid place-items-center">
              <span className="flex items-center gap-2 rounded-md bg-stage/80 px-3 py-2 text-sm text-ink-2">
                <StatusGlyph status={item.status} />
                Still being made. This is the poster frame; the player opens when the render is posted.
              </span>
            </span>
          </Frame>
        </Stage>
        <Toolbar common={common.filter((t) => !ON_PICTURE.has(t.id))} />
      </div>
    )

  // a film often opens on black: until it plays, a frame with something in it (the host's poster), as an <img> since
  // raea's window reads a video's poster only from a file path
  const shown = m.poster ? mediaUrl(m.poster) : made
  // the film's composition on the timeline (the switch on): its edits' draft plays over the picture as it comes, from
  // where the playhead is when an edit is made. The view never reads the clock itself, the switch on or off: a playing
  // video's ticks render the leaves that show the time (the strip, the timeline, the poster), never the view (#13)
  const timed = timelineOn()
  const comp = useComposition(timed ? item : undefined, clock.get)
  const draft = comp.draft
  const player = (
    <>
      {element(lod.src, m.poster && mediaUrl(m.poster))}
      {draft?.window && !draft.media && <WindowDraft window={draft.window} fps={comp.fps} playing={playing} />}
      {draft?.media && <WindowDraft window={{ media: draft.media, a: 0, b: Math.max(1, comp.frames) }} fps={comp.fps} playing={playing} />}
      {comp.ranges?.drawn.map((w) => <WindowDraft key={`${w.a}-${w.b}`} window={w} fps={comp.fps} playing={playing} />)}
      {comp.ranges && comp.ranges.left.length > 0 && (
        <span className="absolute top-3 left-3 flex items-center gap-1.5 rounded-md border border-line bg-overlay/90 px-2 py-0.5 text-2xs text-ink-2" data-testid="stage-note" data-state={comp.ranges.error ? "error" : "ranges"} title={comp.ranges.error ?? "Only what your edit changed is drawn again; the rest plays from the render"}>
          {!comp.ranges.error && <span className="size-1.5 animate-pulse rounded-full bg-accent" aria-hidden />}
          {comp.ranges.error ? "Draft failed" : "Drawing what changed…"}
        </span>
      )}
      {/* a draft says what it is; with none, a film that ran out of data while playing says it is buffering (TL10d) */}
      {draft ? <StageNote draft={draft} buffering={false} /> : buffering && playing && <StageNote draft={null} buffering />}
      {shown && !playing && <Poster src={shown} />}
    </>
  )
  const comparing = template === "compare" && prev
  // the film's labels (raea docs/callouts.feature CO3b), beside it in a gutter kept for them, not while comparing
  const labels = comparing ? [] : (item.labels ?? []).filter((l) => !l.part && !l.space)

  return (
    <div className="@container/watch flex min-h-0 flex-1 flex-col">
      <Stage>
        {/* the frame in a box the stage's size, so a gutter for the labels narrows what the frame is fitted to (its
            container units are this box's) */}
        <div className="grid size-full place-items-center [container-type:size]" style={labels.length ? { paddingLeft: GUTTER, paddingRight: GUTTER } : undefined}>
          <MaskedFrame parts={item.parts} pickable={pickable && !comparing} aspect={aspect} header={header && !comparing ? header : undefined} path={isVideo ? m.path : undefined} comments={comments}>
            {comparing ? (
              <Wipe
                beforeLabel={`v${versionNumber(prev, byId)}`}
                afterLabel={`v${versionNumber(item, byId)}`}
                before={<video ref={other} src={mediaUrl(prev.media[0].path)} muted playsInline loop preload="auto" className="size-full object-contain" />}
                after={player}
              />
            ) : (
              player
            )}
          </MaskedFrame>
        </div>
        {labels.length > 0 && <FilmLabels labels={labels} aspect={aspect} find="[data-testid=frame-picture]" />}
        {template === "compare" && !prev && (
          <p className="absolute bottom-3 rounded-md bg-overlay px-3 py-1.5 text-xs text-ink-3">This is the first version: nothing earlier to compare against.</p>
        )}
      </Stage>
      {/* the one timeline, under the picture in every template: play and the time on its row, its lanes, the
          comments' pins and the scenes; nothing else sits under the picture (Shane 11-12) */}
      {/* (the timeline is the transport too: play first in its bar, the loudness and the film's menu last) */}
      {timed ? (
        <WatchTimeline
          item={item}
          comp={comp}
          video={video}
          notes={comments}
          onOpen={openComment}
          media={m.path}
          duration={item.duration}
          onSeek={seek}
          playing={playing}
          onToggle={toggle}
          tail={<VolumeControl v={volume} />}
          more={<MoreItems path={m.path} name={item.title} source={item.source} />}
        />
      ) : (
        <TimedStrip media={m.path} duration={item.duration} onSeek={seek} notes={comments} onOpen={openComment} transport={{ playing, toggle, volume, more: <MoreMenu path={m.path} name={item.title} source={item.source} /> }} />
      )}
      <Toolbar tools={tools} common={common} />
    </div>
  )
}

/** The poster over a film that hasn't moved from its start. A leaf of its own with the two below: each reads the
 *  clock itself, so a playing video's ticks render them and not the whole view (its player, toolbar and slots). */
function Poster({ src }: { src: string }) {
  return useTime() === 0 ? <img src={src} alt="" aria-hidden className="pointer-events-none absolute inset-0 size-full object-contain" data-testid="player-poster" /> : null
}

/** The picture's frame with the shown frame's mask, while something reads it: Select, Comment (a pin holds on to its
 *  layer), a following pin. */
function MaskedFrame({ header, path, comments, children, ...frame }: Omit<React.ComponentProps<typeof Frame>, "layers"> & { header: ReturnType<typeof useLayersHeader> | undefined; path: string | undefined; comments: NonNullable<WatchItem["comments"]> }) {
  const { tool } = useDetail()
  const time = useTime()
  const following = comments.some((c) => c.pin?.kind === "place" && c.pin.layer && !c.resolved && pinShows(c.pin.t, time))
  const mask = useMask(path, header ?? null, time, !!header && (tool === "pick" || tool === "comment" || tool === "pen" || tool === "arrow" || tool === "box" || following))
  return (
    <Frame {...frame} layers={header ? { header, mask } : undefined}>
      {children}
    </Frame>
  )
}

/** The timeline at the clock's time. */
function TimedStrip(props: Omit<React.ComponentProps<typeof Filmstrip>, "time">) {
  return <Filmstrip {...props} time={useTime()} />
}

/** The composition editor's route for the composition whose version `source` is: in the project's folder, else in
 *  the raea project folder the file itself is in; else the project's compositions. */
async function editorFor(project: string, source: string): Promise<string> {
  const read = async (q: object) => {
    const r = await fetch("/host/compositions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: workspaceNameOf(project), project, ...q }) })
    return r.ok ? ((await r.json()) as { dir: string | null; compositions?: Composition[] }) : { dir: null, compositions: [] }
  }
  const isIt = (path: string) => source === path || source.endsWith(`/${path}`)
  // the composition and the version this render is of: the editor opens on that one, not the newest
  const find = (cs: Composition[] = []) => {
    for (const c of cs) for (const v of c.versions) if (isIt(v.path)) return { c, v }
  }
  try {
    const own = find((await read({})).compositions)
    if (own) return compositionHash(project, own.c.id, undefined, own.v.version)
    const there = await read({ source })
    const at = find(there.compositions)
    if (at && there.dir) return compositionHash(project, at.c.id, there.dir, at.v.version)
  } catch {
    // the host isn't there: the list says what it can
  }
  return `#/compositions/${project}`
}
