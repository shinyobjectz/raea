// A script an agent posted (feed_post type read with its NAME.script.ts, raea's one Script), as the person reads it:
// as a screenplay, on a page with a screenplay's margins, or as an A/V table, one row a beat with what's seen beside
// what's heard (Shane 11-09: "fountain or a/v/t scripts"). A Markdown document reads as prose.
//
// With Edit (E) on, a line clicked becomes its words as the script writes them, and Enter writes them into the
// script's file (Shane 11-10: "i'd love to be able to actually edit it"; host/script-edit.ts). Esc leaves it as it was.
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { MessageResponse } from "@/components/ai-elements/message"
import { cn } from "@/lib/cn"
import { type At, avTable, screenplay, type Block, type Script } from "@/script/script"
import { Segmented } from "@/ui/primitives"

type Way = "screenplay" | "av"

/** A line's words written into the script's file; absent while the page only reads. */
export type Edit = (at: At, value: string) => Promise<void>

export function ScriptPage({ script, edit }: { script: Script; edit?: Edit }) {
  const [way, setWay] = useState<Way>(() => {
    try {
      return localStorage.getItem("raea:script-way") === "av" ? "av" : "screenplay"
    } catch {
      return "screenplay"
    }
  })
  const pick = (w: Way) => {
    setWay(w)
    try {
      localStorage.setItem("raea:script-way", w)
    } catch {}
  }
  return (
    <div data-testid="script" data-way={way} data-editing={edit ? "" : undefined}>
      <div className={`mx-auto mb-6 flex justify-end ${way === "av" ? "max-w-[1040px]" : "max-w-[70ch]"}`}>
        <Segmented label="Read as" value={way} onChange={pick} options={[{ value: "screenplay" as const, label: "Screenplay" }, { value: "av" as const, label: "A/V" }]} testid="script-way" />
      </div>
      {way === "screenplay" ? <Screenplay s={script} edit={edit} /> : <AvTable s={script} edit={edit} />}
    </div>
  )
}

/** Words that can be changed where they're set: with `edit`, a click opens them as written (`raw`), Enter or leaving
 *  the box writes them, Esc keeps them. Without it, just the words. */
function Words({ as: Tag = "p", at, raw, words, edit, className, testid, children }: { as?: "p" | "h1" | "h2" | "span"; at?: At; raw: string; /** what a note pinned here names (detail/blocks/PinLayer.tsx): the line's words as written, by default */ words?: string; edit?: Edit; className?: string; testid?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  if (open && edit && at)
    return (
      <Box
        raw={raw}
        className={className}
        onDone={async (v) => {
          setOpen(false)
          if (v === undefined || v.trim() === raw.trim()) return
          setBusy(true)
          await edit(at, v.trim()).finally(() => setBusy(false))
        }}
      />
    )
  const can = !!edit && !!at
  return (
    <Tag
      // only colour on hover: a line's own padding is its place on the page (a character's name sits 22ch in)
      className={cn(className, can && "cursor-text rounded-sm transition-colors duration-100 hover:bg-hover", busy && "opacity-60")}
      data-testid={testid}
      data-words={words ?? (raw || undefined)}
      data-at={can ? at!.join(".") : undefined}
      onClick={can ? () => setOpen(true) : undefined}
    >
      {children}
    </Tag>
  )
}

/** The box a line is changed in, set like the line, as tall as its words. */
function Box({ raw, className, onDone }: { raw: string; className?: string; onDone: (v: string | undefined) => void }) {
  const [v, setV] = useState(raw)
  // a row spare: words wrap at spaces, so a line takes more rows than its length over the width
  const rows = 1 + Math.max(1, v.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 50)), 0))
  const ref = useRef<HTMLTextAreaElement>(null)
  // focused once it's on the page, the caret after its words (autoFocus isn't kept by every renderer)
  useEffect(() => {
    const t = ref.current
    if (!t) return
    t.focus()
    t.setSelectionRange?.(t.value.length, t.value.length)
  }, [])
  // once: Enter, Esc and leaving the box each end it
  const ended = useRef(false)
  const done = (x: string | undefined) => {
    if (ended.current) return
    ended.current = true
    onDone(x)
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      done(undefined)
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      done(v)
    }
  }
  return (
    <textarea
      ref={ref}
      value={v}
      rows={rows}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={onKey}
      onBlur={() => done(v)}
      aria-label="The line's words"
      data-testid="script-line-input"
      className={cn(className, "block w-full resize-none rounded-sm bg-hover text-ink normal-case outline-none ring-1 ring-accent")}
    />
  )
}

function Screenplay({ s, edit }: { s: Script; edit?: Edit }) {
  const blocks = useMemo(() => screenplay(s), [s])
  return (
    <div className="mx-auto max-w-[70ch] rounded-lg border border-line bg-side px-[6ch] py-12 font-mono text-[13px] leading-[1.6] text-ink-2" data-testid="screenplay">
      <header className="mb-14 text-center" data-testid="script-title">
        <Words as="h1" at={["title"]} raw={s.title} edit={edit} className="text-base font-semibold text-ink uppercase">
          {s.title}
        </Words>
        {(s.logline || edit) && (
          <Words at={["logline"]} raw={s.logline ?? ""} edit={edit} className={cn("mt-4 font-sans text-sm text-ink-3", !s.logline && "text-ink-4 italic")}>
            {s.logline || "Add a logline"}
          </Words>
        )}
      </header>
      {blocks.map((b, i) => (
        <Line key={i} b={b} first={i === 0} edit={edit} />
      ))}
    </div>
  )
}

const LOOK: Record<Exclude<Block["kind"], "scene">, string> = {
  action: "mt-4 whitespace-pre-line",
  camera: "mt-1 text-ink-4 uppercase",
  cue: "mt-1 text-ink-4",
  character: "mt-4 pl-[22ch] text-ink",
  parenthetical: "pr-[18ch] pl-[16ch] text-ink-3",
  dialogue: "pr-[12ch] pl-[10ch] text-ink",
  transition: "mt-4 text-right text-ink-3",
}

function Line({ b, first, edit }: { b: Block; first: boolean; edit?: Edit }) {
  const raw = b.raw ?? b.text
  if (b.kind === "scene")
    return (
      <Words as="h2" at={b.at} raw={raw} words={`Scene ${b.number}: ${b.text}`} edit={edit} className={`flex gap-3 font-bold text-ink ${first ? "" : "mt-8"}`} testid="script-scene">
        <span className="tabular text-ink-4">{b.number}</span>
        <span>{b.text}</span>
      </Words>
    )
  return (
    <Words at={b.at} raw={raw} edit={edit} className={LOOK[b.kind]} testid={b.kind === "character" ? "script-character" : undefined}>
      {b.kind === "cue" ? `SOUND: ${b.text}` : b.text}
    </Words>
  )
}

function AvTable({ s, edit }: { s: Script; edit?: Edit }) {
  const rows = useMemo(() => avTable(s), [s])
  const timed = rows.some((r) => r.time)
  // rows on a grid, not a <table>: raea's window (Blitz) sized a table's columns by their words, so Video took most of
  // the width and Audio wrapped a word a line (Shane 11-10). The grid holds Video to Audio at 3:2 in both renderers.
  const cols = timed ? "grid-cols-[2rem_7rem_minmax(0,3fr)_minmax(0,2fr)]" : "grid-cols-[2rem_minmax(0,3fr)_minmax(0,2fr)]"
  return (
    <div className="mx-auto max-w-[1040px]" data-testid="av">
      <Words as="h2" at={["title"]} raw={s.title} edit={edit} className="text-lg font-semibold tracking-tight text-ink">
        {s.title}
      </Words>
      {(s.logline || edit) && (
        <Words at={["logline"]} raw={s.logline ?? ""} edit={edit} className={cn("mt-1 max-w-[72ch] text-sm text-ink-3", !s.logline && "text-ink-4 italic")}>
          {s.logline || "Add a logline"}
        </Words>
      )}
      <div role="table" aria-label={`${s.title} as an A/V table`} className="mt-6 text-sm">
        <div role="row" className={cn("grid gap-x-4 border-b border-line py-2 text-2xs text-ink-4", cols)}>
          <span role="columnheader">#</span>
          {timed && <span role="columnheader">Time</span>}
          <span role="columnheader">Video</span>
          <span role="columnheader">Audio</span>
        </div>
        {rows.map((r, i) => (
          <Fragment key={i}>
            {r.heading && (
              <div role="row" className="border-b border-line pt-5 pb-2 font-mono text-2xs font-semibold tracking-wide text-ink-3 uppercase">
                <span role="cell">
                  <Words as="span" at={["scenes", r.scene - 1, "heading"]} raw={r.heading} edit={edit}>
                    {r.scene}. {r.heading}
                  </Words>
                </span>
              </div>
            )}
            <div role="row" className={cn("grid gap-x-4 border-b border-line py-3", cols)} data-testid={`av-row-${i}`}>
              <span role="cell" className="tabular font-mono text-xs text-ink-4">{i + 1}</span>
              {timed && <span role="cell" className="tabular font-mono text-xs text-ink-3">{r.time}</span>}
              <div role="cell" className="min-w-0 text-ink-2">
                <Words as="span" at={[...r.at, "onScreen"]} raw={r.video} edit={edit} className="block">
                  {r.video}
                </Words>
                {(r.camera || r.cut) && <span className="mt-1 block text-2xs text-ink-4">{[r.cut && `${r.cut}`, r.camera].filter(Boolean).join(" · ")}</span>}
              </div>
              <div role="cell" className="min-w-0 text-ink-2">
                {r.audio.map((a, j) => (
                  <span key={j} className="block">
                    {a.who ? (
                      <>
                        <span className="text-2xs font-medium text-ink-3 uppercase">{a.who === "narrator" ? "VO" : a.who}</span>
                        {a.how && <span className="text-2xs text-ink-4"> ({a.how})</span>}{" "}
                        <Words as="span" at={a.at} raw={a.text} edit={edit} className="text-ink">
                          “{a.text}”
                        </Words>
                      </>
                    ) : (
                      <Words as="span" at={a.at} raw={a.text} edit={edit} className="text-ink-3 italic">
                        {a.text}
                      </Words>
                    )}
                  </span>
                ))}
              </div>
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  )
}

/** A Markdown document (a plan, a treatment, notes) as prose; with `edit`, its text in a box, written into its file
 *  when the box is left. */
export function ProsePage({ text, edit }: { text: string; edit?: (text: string) => Promise<void> }) {
  const [v, setV] = useState(text)
  if (edit)
    return (
      <div className="mx-auto max-w-[68ch]" data-testid="prose" data-editing="">
        <textarea
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={() => v !== text && void edit(v)}
          rows={Math.max(12, v.split("\n").length + 2)}
          aria-label="The document's text"
          data-testid="prose-input"
          className="block w-full resize-none rounded-md bg-side p-4 font-mono text-sm leading-relaxed text-ink outline-none ring-1 ring-line focus:ring-accent"
        />
      </div>
    )
  return (
    <div className="mx-auto max-w-[68ch] text-base leading-relaxed text-ink-2 [&_h1]:mb-6 [&_h1]:text-xl [&_h1]:font-semibold [&_h1]:text-ink [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-ink [&_p]:my-4" data-testid="prose">
      <MessageResponse>{text}</MessageResponse>
    </div>
  )
}
