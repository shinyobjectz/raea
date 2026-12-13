import { useEffect, useMemo, useState } from "react"
import { Dialog } from "radix-ui"
import Download from "~icons/solar/download-minimalistic-linear"
import Folder from "~icons/solar/folder-open-linear"
import Save from "~icons/solar/diskette-linear"
import Close from "~icons/solar/close-circle-linear"
import { WEB } from "@/host"
import { mediaUrl } from "@/model/data"
import { handDraft } from "@/publish/handoff"
import { Logo } from "@/publish/Logo"
import { networkTitle } from "@/publish/client"
import { SPECS } from "@/publish/specs"
import { Button, IconButton, Segmented } from "@/ui/primitives"
import { osWords } from "@/lib/machine"

// The Export window (Shane 11-16: "make sure export opens a modal that allows us to export to different platforms,
// open in finder, download, or reexport at different settings"). Three parts, the film's own file first: Save as (the
// system's save dialog), Download (straight into Downloads) and Show in Finder; with a range marked on its timeline,
// the first two take only that span. Post to: a network's tile opens Publish on this film with that network's accounts
// picked, and says when the film's shape or length isn't one the network takes. Export again: the film at another
// size, shape or quality (host/reexport.ts): rendered again from its composition, or made smaller when it has none;
// what was made before is listed under it with the same doors.

export interface Film {
  w?: number
  h?: number
  duration: number
  bytes: number
}
export interface Made {
  media: string
  name: string
  w?: number
  h?: number
  bytes: number
  at: number
  said?: string
}

const NETS = ["tiktok", "youtube", "instagram", "x", "linkedin", "facebook", "threads", "bluesky"] as const
const SHAPES = ["9:16", "1:1", "4:5", "16:9"] as const
type Shape = (typeof SHAPES)[number]
const QUALITIES = ["draft", "high", "master"] as const
const SHORTS = [2160, 1080, 720, 480] as const

const host = <T,>(route: string, b: object) =>
  fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(async (r) => {
    if (!r.ok) throw new Error((await r.text()) || "It couldn't be done")
    return r.json() as Promise<T>
  })

const base = (p: string) => p.split(/[\\/]/).pop() ?? p
const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0.1, n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} MB`)
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0").replace(/\.0$/, "")}`

/** A frame's shape by name: the nearest of the networks' shapes within 2%, else its own reduced ratio. */
export function shapeOf(w: number, h: number): string {
  const r = w / h
  for (const s of SHAPES) {
    const [a, b] = s.split(":").map(Number)
    if (Math.abs(r / (a / b) - 1) < 0.02) return s
  }
  const g = (x: number, y: number): number => (y ? g(y, x % y) : x)
  return `${w / g(w, h)}:${h / g(w, h)}`
}

/** Whether a network takes the film as it is, and what it wants when it doesn't. */
export function fitFor(net: string, film: { w?: number; h?: number; duration: number }): { ok: boolean; why?: string; shape?: Shape } {
  const spec = SPECS[net]
  if (!spec) return { ok: true }
  const shape = film.w && film.h ? shapeOf(film.w, film.h) : undefined
  if (shape && spec.aspects.length && !spec.aspects.includes(shape)) {
    const want = spec.aspects[0]
    return { ok: false, why: `wants ${want}`, shape: (SHAPES as readonly string[]).includes(want) ? (want as Shape) : undefined }
  }
  if (spec.maxDuration && film.duration > spec.maxDuration) return { ok: false, why: `takes up to ${clock(spec.maxDuration)}` }
  if (spec.minDuration && film.duration < spec.minDuration) return { ok: false, why: `takes ${spec.minDuration} s or more` }
  return { ok: true }
}

/** Save as, Download and Show in Finder for one file. */
function Doors({ path, name, range, say, id }: { path: string; name: string; range?: [number, number]; say: (s: string) => void; id: string }) {
  const act = (how: "export" | "download" | "reveal") =>
    void host<{ file?: string; cancelled?: boolean; manager?: string }>("/host/media-file", { path, how, name, ...(how !== "reveal" && range && { range }) }).then(
      (r) => (r.cancelled ? undefined : say(how === "reveal" ? `Shown in ${r.manager ?? "Finder"}` : `${how === "download" ? "Downloaded" : "Saved"} to ${base(r.file ?? "")}`)),
      (e: Error) => say(e.message),
    )
  const web = () =>
    void fetch(mediaUrl(path))
      .then((r) => r.blob())
      .then((blob) => {
        const a = document.createElement("a")
        a.href = URL.createObjectURL(blob)
        a.download = name + (/\.[a-z0-9]+$/i.exec(path)?.[0] ?? "")
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
        say("Downloaded")
      })
  if (WEB)
    return (
      <Button onClick={web} data-testid={`${id}-download`}>
        <Download /> Download
      </Button>
    )
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <Button onClick={() => act("export")} title="Save a copy where you choose" data-testid={`${id}-save`}>
        <Save /> Save as…
      </Button>
      <Button onClick={() => act("download")} title="Save a copy in Downloads" data-testid={`${id}-download`}>
        <Download /> Download
      </Button>
      <IconButton label="Show in Finder" onClick={() => act("reveal")} data-testid={`${id}-reveal`}>
        <Folder />
      </IconButton>
    </span>
  )
}

const label = "text-2xs font-medium uppercase tracking-wide text-ink-3"

export function ExportDialog({
  open,
  onOpenChange,
  item,
  path,
  name,
  source,
  range,
  onClearRange,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  item: string
  path: string
  name: string
  /** the composition it was rendered from: another shape or quality needs it */
  source?: string
  /** the span marked on its timeline, which Save as and Download take */
  range?: [number, number]
  onClearRange?: () => void
}) {
  const [film, setFilm] = useState<Film>()
  const [made, setMade] = useState<Made[]>([])
  const [said, setSaid] = useState<string>()
  const [size, setSize] = useState("same")
  const [shape, setShape] = useState("same")
  const [quality, setQuality] = useState("same")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || WEB) return
    let live = true
    void host<{ film: Film; exports: Made[] }>("/host/make", { op: "exports", media: path }).then(
      (r) => live && (setFilm(r.film), setMade(r.exports)),
      () => undefined,
    )
    return () => void (live = false)
  }, [open, path])
  useEffect(() => {
    if (!said) return
    const t = setTimeout(() => setSaid(undefined), 8000)
    return () => clearTimeout(t)
  }, [said])

  const short = film?.w && film.h ? Math.min(film.w, film.h) : undefined
  const own = film?.w && film.h ? shapeOf(film.w, film.h) : undefined
  const sizes = [{ value: "same", label: "Same" }, ...SHORTS.filter((s) => !short || s < short).map((s) => ({ value: String(s), label: s === 2160 ? "4K" : `${s}p` }))]
  const shapes = [{ value: "same", label: "Same" }, ...SHAPES.filter((s) => s !== own).map((s) => ({ value: s, label: s }))]
  const qualities = [{ value: "same", label: "Same" }, ...QUALITIES.map((q) => ({ value: q, label: q[0].toUpperCase() + q.slice(1) }))]
  const changed = size !== "same" || shape !== "same" || quality !== "same"

  const again = () => {
    setBusy(true)
    setSaid(undefined)
    void host<Made>("/host/make", { op: "reexport", media: path, tsx: source, ...(size !== "same" && { short: Number(size) }), ...(shape !== "same" && { shape }), ...(quality !== "same" && { quality }) })
      .then(
        (m) => (setMade((all) => [m, ...all.filter((x) => x.media !== m.media)]), setSaid(m.said ?? `Made ${m.name}`), setSize("same"), setShape("same"), setQuality("same")),
        (e: Error) => setSaid(e.message),
      )
      .finally(() => setBusy(false))
  }

  // a network that wants another shape posts a copy made in it, when there is one
  const fileFor = (net: string) => {
    const f = film && fitFor(net, film)
    if (!f || f.ok || !f.shape) return undefined
    return made.find((m) => m.w && m.h && shapeOf(m.w, m.h) === f.shape)
  }
  const post = (net: string) => {
    const m = fileFor(net)
    handDraft({ networks: [net], ...(m && { file: { path: m.media, aspect: m.w && m.h ? m.w / m.h : undefined } }) })
    onOpenChange(false)
    location.hash = `#/publish/${item}`
  }
  const nets = useMemo(() => NETS.map((n) => ({ n, fit: film ? fitFor(n, film) : { ok: true } })), [film])

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-[10vh] z-50 mx-auto flex max-h-[calc(90vh-16px)] w-[min(560px,calc(100vw-32px))] flex-col rounded-xl border border-line-strong bg-overlay shadow-[var(--shadow-pop,0_24px_64px_-24px_rgb(0_0_0/0.8))]"
          data-testid="export-dialog"
        >
          <div className="flex items-start gap-3 px-5 pt-5">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-sm font-medium">Export</Dialog.Title>
              <p className="mt-1 truncate text-xs text-ink-3" data-testid="export-film">
                {[name, film?.w && film.h ? `${film.w}×${film.h}` : undefined, film ? clock(film.duration) : undefined, film ? mb(film.bytes) : undefined].filter(Boolean).join(" · ")}
              </p>
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close" data-testid="export-close">
                <Close />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
            <section className="space-y-2">
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm" data-testid="export-what">
                  {range ? `${clock(range[0])}–${clock(range[1])}, the range on its timeline` : "The whole film"}
                </span>
                {range && onClearRange && (
                  <IconButton label={osWords("Export the whole film (clear the range, ⌥X)")} onClick={onClearRange} data-testid="export-range-clear" className="size-6 [&_svg]:size-3.5">
                    <Close />
                  </IconButton>
                )}
                <Doors path={path} name={name} range={range} say={setSaid} id="export" />
              </div>
            </section>

            <section className="space-y-2">
              <div className={label}>Post to</div>
              <div className="grid grid-cols-4 gap-1.5" data-testid="export-nets">
                {nets.map(({ n, fit }) => {
                  const copy = fileFor(n)
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => post(n)}
                      className="flex min-w-0 flex-col items-center gap-1 rounded-lg border border-line px-2 py-2.5 text-xs hover:border-line-strong hover:bg-hover"
                      data-testid={`export-net-${n}`}
                      data-fits={fit.ok || !!copy}
                      title={copy ? `Posts ${copy.name}` : fit.ok ? `Post this film to ${networkTitle(n)}` : `${networkTitle(n)} ${fit.why}: post it anyway${fit.shape && source ? `, or export it again at ${fit.shape} below` : fit.shape ? `, or ask its agent for a ${fit.shape} cut` : ""}`}
                    >
                      <Logo network={n} className="size-5" />
                      <span className="truncate">{networkTitle(n)}</span>
                      <span className={`truncate text-2xs ${fit.ok || copy ? "text-ink-3" : "text-warn"}`}>{copy ? copy.name.match(/\d+x\d+/)?.[0] : fit.ok ? "fits" : fit.why}</span>
                    </button>
                  )
                })}
              </div>
            </section>

            {!WEB && (
              <section className="space-y-3" data-testid="export-again">
                <div className={label}>Export again</div>
                <div className="grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2 text-xs">
                  <span className="text-ink-3">Size</span>
                  <Segmented label="Size" value={size} options={sizes} onChange={setSize} testid="export-size" />
                  {source && (
                    <>
                      <span className="text-ink-3">Shape</span>
                      <Segmented label="Shape" value={shape} options={shapes} onChange={setShape} testid="export-shape" />
                      <span className="text-ink-3">Quality</span>
                      <Segmented label="Quality" value={quality} options={qualities} onChange={setQuality} testid="export-quality" />
                    </>
                  )}
                </div>
                {!source && <p className="text-2xs text-ink-3">This film wasn't made from a composition here, so it can only be made smaller.</p>}
                <div className="flex justify-end">
                  <Button variant="primary" disabled={!changed || busy} onClick={again} data-testid="export-again-go">
                    {busy ? (shape !== "same" || quality !== "same" ? "Rendering…" : "Making…") : "Export again"}
                  </Button>
                </div>
                {made.length > 0 && (
                  <ul className="divide-y divide-line rounded-lg border border-line" data-testid="export-made">
                    {made.map((m, i) => (
                      <li key={m.media} className="flex items-center gap-3 px-3 py-2" data-testid={`export-made-${i}`}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs">{m.name}</span>
                          <span className="block text-2xs text-ink-3">{[m.w && m.h ? `${m.w}×${m.h}` : undefined, mb(m.bytes)].filter(Boolean).join(" · ")}</span>
                        </span>
                        <Doors path={m.media} name={m.name.replace(/\.mp4$/, "")} say={setSaid} id={`export-made-${i}`} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
          <div className="flex min-h-11 shrink-0 items-center border-t border-line px-5 py-2.5">
            <span className="min-w-0 flex-1 truncate text-xs text-ink-3" role="status" data-testid="export-said">
              {said}
            </span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
