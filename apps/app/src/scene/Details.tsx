// What is picked in a scene, as one small card over the stage (raea docs/scene-feed.feature SF5): its name and
// where its code is; where it stands, as numbers when it is placed by numbers and as its code when it is not; its
// own props; and, for a part that a component draws (a procedural one: a row, a scattering, a rig), each component it
// was drawn in with the props that component was given there, as controls. A change is written into the scene's own
// code and the stage shows it; Undo puts the file back.
import { useEffect, useRef, useState } from "react"
import Close from "~icons/solar/close-circle-linear"
import { AttrControl } from "@/preview/Selected"
import { placeOf, type Picked } from "@/preview/stage"
import { Tip } from "@/ui/primitives"
import type { Attr, Channel, Code, PropDef, Value } from "./host"
import type { Vec3 } from "./math"
import { osWords } from "@/lib/machine"

const PLACED = new Set(["transform", "position", "rotation", "quaternion", "scale", "animate", "name", "key"])
const field = "h-6 w-0 min-w-0 flex-1 rounded-md border border-line bg-raised px-1.5 font-mono text-2xs text-ink outline-none focus:border-line-strong"
const deg = (r: number) => Math.round((r * 180) / Math.PI * 10) / 10
const shown = (n: number) => String(Math.round(n * 1000) / 1000)

/** One channel of a placement: three numbers to type over, or its code when it is computed. */
function Row({ label, tip, ch, rest, to, from, onSet, rev, id }: { label: string; /** what its numbers are, said on its name */ tip: string; ch: Channel; rest: Vec3; to: (n: number) => number; from: (n: number) => number; onSet: (v: Vec3) => void; rev: string; id: string }) {
  if (ch.code)
    return (
      <div className="flex items-center gap-2 py-0.5" data-testid={`place-${id}`} data-computed="">
        <span className="w-14 shrink-0 text-ink-3">{label}</span>
        <Tip label="Computed: placed by the scene's code. Change it through the props below, or in the code." side="left">
          <code className="min-w-0 flex-1 truncate font-mono text-2xs text-ink-4">{ch.code}</code>
        </Tip>
      </div>
    )
  const v = ch.value ?? rest
  return (
    <div className="flex items-center gap-2 py-0.5" data-testid={`place-${id}`}>
      <Tip label={tip} side="left">
        <span className="w-14 shrink-0 text-ink-3">{label}</span>
      </Tip>
      <span className="flex min-w-0 flex-1 gap-1">
        {v.map((n, i) => (
          <input
            key={`${i}:${rev}:${shown(to(n))}`}
            defaultValue={shown(to(n))}
            aria-label={`${label} ${"xyz"[i]}`}
            spellCheck={false}
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.blur()
              if (e.key !== "Enter") return
              const x = Number(e.currentTarget.value)
              if (e.currentTarget.value.trim() === "" || !Number.isFinite(x)) return
              const next = [...v] as Vec3
              next[i] = from(x)
              onSet(next)
            }}
            className={field}
            data-testid={`place-${id}-${"xyz"[i]}`}
          />
        ))}
      </span>
    </div>
  )
}

export function Details({
  picked,
  code,
  error,
  note,
  onPlace,
  onProp,
  onUndo,
  onRemove,
  onClose,
  onAddKey,
  frame,
  component,
  onDefault,
}: {
  picked: Picked
  code: Code | null
  error: string | null
  /** why it has no handles, when it could have had */
  note?: string
  onPlace: (to: { position?: Vec3; rotation?: Vec3; scale?: Vec3 }) => void
  /** a prop set on the element a key names: the part's own, or a component's where it is used */
  onProp: (key: string, name: string, value: Value) => void
  onUndo: () => void
  onRemove: () => void
  onClose: () => void
  /** a key added to its motion at the frame shown, where it is now */
  onAddKey?: () => void
  frame: number
  /** a prop looked at alone: the component it is, with its props */
  component?: { export: string; props: PropDef[] }
  onDefault?: (name: string, value: Value) => void
}) {
  const name = picked.name || (typeof picked.props?.name === "string" ? picked.props.name : "") || code?.element?.tag || picked.kind
  const at = placeOf(picked.key)
  const place = code?.place ?? null
  const rev = JSON.stringify(place)
  const [propRev, setPropRev] = useState(0)
  useEffect(() => setPropRev((n) => n + 1), [code])
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const later = (key: string, a: Attr) => (v: Value) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onProp(key, a.name, v), 250)
  }
  const own = (code?.element?.attrs ?? []).filter((a) => !PLACED.has(a.name) && !a.name.startsWith("data-") && !a.name.startsWith("on"))
  const uses = (code?.uses ?? []).filter((u) => u.element)
  const tracks = code?.motion ? (Object.keys(code.motion.tracks) as ("x" | "y" | "z")[]) : []
  const keyCount = tracks.length ? new Set(tracks.flatMap((a) => code!.motion!.tracks[a]!.keys.map(([f]) => f))).size : 0
  return (
    <section aria-label="Details" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} className="absolute top-4 right-4 z-10 flex max-h-[calc(100%-2rem)] w-72 flex-col overflow-hidden rounded-xl border border-line-strong bg-raised/95 text-xs shadow-[0_12px_40px_-12px_rgb(0_0_0/0.6)] backdrop-blur" data-testid="scene-details" data-key={picked.key ?? ""}>
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-medium text-ink" data-testid="details-name">
          {name}
        </span>
        <button type="button" onClick={onClose} aria-label="Clear the selection" className="shrink-0 text-ink-4 hover:text-ink" data-testid="details-close">
          <Close className="size-3.5" />
        </button>
      </header>
      <div className="min-h-0 overflow-y-auto px-3 py-2">
        {at && (
          <p className="truncate pb-1.5 font-mono text-2xs text-ink-4" title={picked.key ?? ""} data-testid="details-place">
            {code?.element?.tag ? `<${code.element.tag}> · ` : ""}
            {at.file.split("/").pop()}:{at.line}
          </p>
        )}
        {!picked.key && <p className="pb-1 text-ink-3">A part of a loaded model: it moves with the model that holds it.</p>}
        {place && (
          <div data-testid="details-placement">
            <Row id="position" tip="Where it stands, metres (x, y up, z). Type a number and press Enter." label="Position" ch={place.position} rest={[0, 0, 0]} to={(n) => n} from={(n) => n} onSet={(position) => onPlace({ position })} rev={rev} />
            <Row id="rotation" tip="Its turn about x, y and z, degrees. Type a number and press Enter." label="Rotation" ch={place.rotation} rest={[0, 0, 0]} to={deg} from={(n) => (n * Math.PI) / 180} onSet={(rotation) => onPlace({ rotation })} rev={rev} />
            <Row id="scale" tip="Its size along x, y and z, as a multiple of its own. Type a number and press Enter." label="Scale" ch={place.scale} rest={[1, 1, 1]} to={(n) => n} from={(n) => n} onSet={(scale) => onPlace({ scale })} rev={rev} />
          </div>
        )}
        {note && <p className="pt-1 text-ink-4" data-testid="details-note">{note}</p>}
        {code?.motion && keyCount > 0 && (
          <div className="mt-2 flex items-center gap-2 border-t border-line pt-2" data-testid="details-motion">
            <span className="w-14 shrink-0 text-ink-3">Motion</span>
            <span className="min-w-0 flex-1 truncate text-ink-2">
              {keyCount} keys on {tracks.join(", ")}
            </span>
            {onAddKey && (
              <Tip label="Adds a key at the frame shown, where the part is now, to drag from there" side="bottom">
                <button type="button" onClick={onAddKey} className="shrink-0 rounded-md px-1.5 py-0.5 text-2xs text-ink-3 hover:bg-hover hover:text-ink" data-testid="details-add-key">
                  Key at {frame}
                </button>
              </Tip>
            )}
          </div>
        )}
        {own.length > 0 && (
          <div className="mt-2 border-t border-line pt-2" data-testid="details-props">
            {own.map((a) => (
              <div key={a.name} className="flex items-center gap-2 py-0.5">
                <span className="w-20 shrink-0 truncate text-ink-3" title={a.name}>{a.name}</span>
                <span className="min-w-0 flex-1">
                  <AttrControl a={a} onSet={later(picked.key!, a)} rev={propRev} />
                </span>
              </div>
            ))}
          </div>
        )}
        {uses.map((u) => (
          <div key={u.key} className="mt-2 border-t border-line pt-2" data-testid="details-use" data-component={u.element!.tag}>
            <p className="flex items-baseline gap-1.5 pb-1">
              <Tip label="A component draws this part: these are the props it was given where it is used. A change is written there." side="left">
                <span className="text-ink-4">Drawn by</span>
              </Tip>
              <span className="font-medium text-ink">{u.element!.tag}</span>
              <span className="ml-auto truncate font-mono text-2xs text-ink-4">
                {u.file.split("/").pop()}:{u.element!.line}
              </span>
            </p>
            {u.element!.attrs.length === 0 && <p className="text-ink-4">No props given where it is used.</p>}
            {u.element!.attrs
              .filter((a) => a.name !== "key")
              .map((a) => (
                <div key={a.name} className="flex items-center gap-2 py-0.5">
                  <span className="w-20 shrink-0 truncate text-ink-3" title={a.name}>{a.name}</span>
                  <span className="min-w-0 flex-1">
                    <AttrControl a={a} onSet={later(u.key, a)} rev={propRev} />
                  </span>
                </div>
              ))}
          </div>
        ))}
        {component && onDefault && (
          <div className="mt-2 border-t border-line pt-2" data-testid="details-component" data-component={component.export}>
            <p className="flex items-baseline gap-1.5 pb-1">
              <span className="text-ink-4">Drawn by</span>
              <span className="font-medium text-ink">{component.export}</span>
            </p>
            {component.props.length === 0 && <p className="text-ink-4">It takes no props.</p>}
            {component.props.map((p) => {
              const kind = p.kind === "choice" ? "string" : p.kind
              const set = (kind === "number" || kind === "boolean" || kind === "color" || kind === "string") && typeof p.default !== "object" && p.default !== undefined
              const a: Attr = set ? { name: p.name, kind, value: p.default as Value, text: String(p.default) } : { name: p.name, kind: "expression", text: p.default === undefined ? p.type : JSON.stringify(p.default) }
              return (
                <div key={p.name} className="flex items-center gap-2 py-0.5" title={p.doc}>
                  <span className="w-20 shrink-0 truncate text-ink-3">{p.name}</span>
                  <span className="min-w-0 flex-1">
                    <AttrControl
                      a={a}
                      onSet={(v) => {
                        clearTimeout(timer.current)
                        timer.current = setTimeout(() => onDefault(p.name, v), 250)
                      }}
                      rev={propRev}
                    />
                  </span>
                </div>
              )
            })}
          </div>
        )}
        {!code && picked.key && !error && <p className="py-1 text-ink-4">Reading its code…</p>}
      </div>
      {(error || code?.undoable || (picked.key && place)) && (
        <footer className="flex items-center gap-2 border-t border-line px-3 py-1.5">
          {error ? (
            <span className="min-w-0 flex-1 truncate text-fail" title={error} data-testid="details-error">
              {error}
            </span>
          ) : (
            <span className="flex-1" />
          )}
          {code?.undoable && (
            <Tip label={osWords("The scene's file as it was before the last change here (⌘Z)")} side="bottom">
              <button type="button" onClick={onUndo} className="shrink-0 rounded-md px-1.5 py-0.5 text-2xs text-ink-3 hover:bg-hover hover:text-ink" data-testid="details-undo">
                Undo
              </button>
            </Tip>
          )}
          {picked.key && place && uses.length === 0 && !component && (
            <Tip label="Takes this part out of the scene's file (Undo puts it back)" side="bottom">
              <button type="button" onClick={onRemove} className="shrink-0 rounded-md px-1.5 py-0.5 text-2xs text-ink-3 hover:bg-hover hover:text-fail" data-testid="details-remove">
                Remove
              </button>
            </Tip>
          )}
        </footer>
      )}
    </section>
  )
}
