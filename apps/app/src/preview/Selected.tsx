// What's picked in a preview (raea docs/preview.feature PV4d): its name and kind, where its JSX is written, the
// components it was drawn in, and its props as they are on the frame shown. A 3D part also says where the pointer
// met it.
import { useEffect, useRef, useState } from "react"
import Close from "~icons/solar/close-circle-linear"
import { Toggle } from "@/ui/controls"
import { placeOf, type Picked } from "./stage"

const short = (v: unknown): string => {
  if (typeof v === "number") return String(Math.round(v * 1000) / 1000)
  if (typeof v === "string") return v
  if (typeof v === "boolean") return v ? "true" : "false"
  if (Array.isArray(v) && v.length <= 4 && v.every((x) => typeof x === "number")) return v.map((x) => Math.round((x as number) * 100) / 100).join(", ")
  const t = JSON.stringify(v)
  return t && t.length > 60 ? `${t.slice(0, 57)}…` : (t ?? "")
}

type Value = number | string | boolean | number[]
interface Attr {
  name: string
  kind: "number" | "string" | "color" | "boolean" | "vector" | "expression"
  value?: Value
  text: string
}
interface Jsx {
  element: { tag: string; attrs: Attr[] } | null
  file: string
  undoable: boolean
  forked?: string
}

/** How a picked thing's code is changed from its card: the file the stage shows (the key's file is beside it), whether
 *  the first change starts a composition's next version, and what to do once the file is written. */
export interface Editing {
  shown: string
  fork?: boolean
  onWrote: (r: { file: string; forked?: string }) => void
}

const jsx = (body: Record<string, unknown>) =>
  fetch("/host/jsx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => (r.ok ? (r.json() as Promise<Jsx>) : r.text().then((t) => Promise.reject(new Error(t || `the host answered ${r.status}`)))))

const field = "h-6 min-w-0 rounded-md border border-line bg-raised px-1.5 font-mono text-2xs text-ink outline-none focus:border-line-strong"

/** One attribute as its control. A number steps by a tenth of its size; a list of numbers is a field each. */
export function AttrControl({ a, onSet, rev }: { a: Attr; onSet: (v: Value) => void; /** changes when the code was put back, so a field shows it */ rev: number }) {
  const step = (v: number) => (Number.isInteger(v) && Math.abs(v) >= 10 ? 1 : Math.max(0.01, Math.round(Math.abs(v) * 10) / 100 || 0.1))
  switch (a.kind) {
    case "number":
      return <input type="number" step={step(a.value as number)} defaultValue={a.value as number} key={rev} onChange={(e) => e.target.value !== "" && Number.isFinite(Number(e.target.value)) && onSet(Number(e.target.value))} className={`${field} w-24`} aria-label={a.name} data-testid={`jsx-${a.name}`} />
    case "vector": {
      const v = a.value as number[]
      return (
        <span className="flex min-w-0 gap-1">
          {v.map((n, i) => (
            <input key={`${i}:${rev}`} type="number" step={step(n)} defaultValue={n} onChange={(e) => e.target.value !== "" && Number.isFinite(Number(e.target.value)) && onSet(v.map((x, k) => (k === i ? Number(e.target.value) : x)))} className={`${field} w-14 flex-1`} aria-label={`${a.name} ${i + 1}`} data-testid={`jsx-${a.name}-${i}`} />
          ))}
        </span>
      )
    }
    case "boolean":
      return <Toggle label={a.name} checked={a.value === true} onChange={onSet} />
    case "color":
      return (
        <span className="flex min-w-0 items-center gap-1.5">
          <label className="relative size-6 shrink-0 overflow-hidden rounded-md ring-1 ring-line-strong" style={{ background: a.value as string }}>
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(a.value as string) ? (a.value as string) : "#000000"} onChange={(e) => onSet(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={`${a.name} colour`} />
          </label>
          <input defaultValue={a.value as string} key={rev} onChange={(e) => /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(e.target.value) && onSet(e.target.value)} className={`${field} flex-1`} aria-label={a.name} data-testid={`jsx-${a.name}`} />
        </span>
      )
    case "string":
      return <input defaultValue={a.value as string} key={rev} onChange={(e) => onSet(e.target.value)} className={`${field} w-full`} aria-label={a.name} data-testid={`jsx-${a.name}`} />
    default:
      return (
        <code className="block truncate font-mono text-2xs text-ink-4" title={`${a.text}\nComputed: change it in the code`}>
          {a.text}
        </code>
      )
  }
}

export function Selected({ picked, onClose, float, edit }: { picked: Picked; onClose: () => void; /** a card of its own over the picture, not a section of a panel */ float?: boolean; /** its code can be changed from here */ edit?: Editing }) {
  // its own JSX, as it is written: what the card changes
  const [code, setCode] = useState<Jsx | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const shownFile = edit?.shown
  useEffect(() => {
    setCode(null)
    setError(null)
    if (!shownFile || !picked.key) return
    let up = true
    jsx({ op: "read", shown: shownFile, key: picked.key }).then((r) => up && setCode(r), () => {})
    return () => void (up = false)
  }, [shownFile, picked.key])
  const set = (name: string, value: Value) => {
    if (!edit) return
    clearTimeout(timer.current)
    // a beat after the last keystroke: each write reopens the piece
    timer.current = setTimeout(() => {
      jsx({ op: "set", shown: edit.shown, key: picked.key, name, value, fork: edit.fork }).then(
        (r) => (setCode(r), setError(null), edit.onWrote(r)),
        (e: Error) => setError(e.message),
      )
    }, 250)
  }
  const [rev, setRev] = useState(0)
  const back = () => edit && jsx({ op: "undo", shown: edit.shown, key: picked.key }).then((r) => (setCode(r), setRev((n) => n + 1), edit.onWrote(r)), (e: Error) => setError(e.message))
  const written = code?.element?.attrs ?? []

  const place = placeOf(picked.key)
  const name = picked.name || (typeof picked.props?.name === "string" ? picked.props.name : "") || picked.text?.slice(0, 40) || picked.kind
  const props = Object.entries(picked.props ?? {}).filter(([k]) => k !== "name" && !k.startsWith("data-"))
  return (
    <section className={float ? "max-h-80 overflow-y-auto p-3" : "max-h-[45%] shrink-0 overflow-y-auto border-t border-line p-4"} data-testid="preview-picked" data-key={picked.key ?? ""} data-part={!!picked.part}>
      <header className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">{name}</span>
        <span className="shrink-0 rounded-sm border border-line px-1 text-2xs text-ink-3">{picked.part ? "3D part" : picked.kind}</span>
        <button type="button" onClick={onClose} aria-label="Clear the selection" className="shrink-0 text-ink-4 hover:text-ink">
          <Close className="size-3.5" />
        </button>
      </header>
      {place && (
        <p className="mt-1 truncate font-mono text-2xs text-ink-3" title={picked.key ?? ""} data-testid="preview-picked-place">
          {place.file}:{place.line}
          {place.index !== undefined && <span className="text-ink-4"> · item {place.index}</span>}
        </p>
      )}
      {picked.owner && <p className="mt-0.5 truncate text-2xs text-ink-4">in {picked.owner.split(" ").slice(0, 4).join(" › ")}</p>}
      {picked.point && (
        <p className="tabular mt-0.5 font-mono text-2xs text-ink-4">
          at {picked.point.map((n) => n.toFixed(2)).join(", ")} · {picked.distance?.toFixed(2)} m away
        </p>
      )}
      {written.length > 0 && (
        <div className="mt-2 space-y-1.5" data-testid="preview-picked-code">
          <p className="flex items-center text-2xs text-ink-4">
            As written
            {code?.undoable && (
              <button type="button" onClick={back} className="ml-auto hover:text-ink" data-testid="jsx-undo">
                Undo
              </button>
            )}
          </p>
          {written.map((a) => (
            <label key={a.name} className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
              <span className="truncate font-mono text-2xs text-ink-3">{a.name}</span>
              <AttrControl a={a} onSet={(v) => set(a.name, v)} rev={rev} />
            </label>
          ))}
        </div>
      )}
      {error && <p className="mt-1.5 text-2xs text-fail" data-testid="jsx-error">{error}</p>}
      {props.length > 0 && written.length > 0 && <p className="mt-3 text-2xs text-ink-4">On this frame</p>}
      {props.length > 0 && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {props.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-2xs text-ink-3">{k}</dt>
              <dd className="truncate font-mono text-2xs text-ink-2" title={typeof v === "string" ? v : JSON.stringify(v)}>
                {short(v)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
