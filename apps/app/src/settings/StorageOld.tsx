// Settings › Storage › Old and unused (docs/storage.md, raea's SOP for old video): the dry run first (host/storage/
// plan.ts lists what no file it read mentions, and why, and what it read), then the person ticks what may go and
// moves it to the Trash (trash.ts checks each file again first; Put Back returns it). An agent's list (storage_trash)
// waits here, ticked, for the person's yes. Nothing on this page deletes a file.
import { useState } from "react"
import Check from "~icons/solar/check-linear"
import { cn } from "@/lib/cn"
import { Button } from "@/ui/primitives"
import { files, size } from "./size"
import { Group, host, Notice, Row } from "./ui"
import { osWords } from "@/lib/machine"

type Class = "render" | "unowned" | "out" | "frames" | "part"
interface Candidate {
  path: string
  class: Class
  bytes: number
  why: string
  with?: string[]
}
interface Plan {
  id: string
  at: number
  candidates: Candidate[]
  listed: { class: string; label: string; about: string; bytes: number; files: number }[]
  totals: Record<Class, { files: number; bytes: number }>
  bytes: number
  looked: { roots: string[]; folders: number; files: number; mb: number; unread?: string[] }
  partial?: string
}
export interface Ask {
  id: string
  agent: string
  plan: string
  paths: string[]
  bytes: number
  why?: string
}
interface Result {
  moved: { path: string; bytes: number; to: string }[]
  refused: { path: string; why: string }[]
}

const CLASS: Record<Class, { label: string; about: string }> = {
  render: { label: "Feed renders no item names", about: "Posts and versions taken out of every project's feed. The workspace that posted each was read." },
  unowned: { label: "Feed renders from before 0.1.4", about: "No workspace raea read names these, but raea didn't record which project posted them. If you keep workspaces outside raea's folder (an archive, another disk), their items could still name these: tick them only if you don't." },
  out: { label: "Earlier versions in out/", about: "A newer version of each is beside it, and no file read mentions these." },
  frames: { label: "Frame folders", about: "Numbered frames a render left behind." },
  part: { label: "Half-written files", about: "From a render or copy that stopped." },
}

const short = (p: string) => p.replace(/^\/Users\/[^/]+/, "~")
/** rows a class shows before Show all: Tick all ticks only rows on the page */
const SHOWN = 100
const nameOf = (p: string) => p.split("/").pop() ?? p

export function StorageOld({ asks, changed }: { asks: Ask[]; changed: () => void }) {
  const [plan, setPlan] = useState<Plan>()
  const [ask, setAsk] = useState<Ask>()
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  // classes showing every row (Show all, or an agent's list under review: every path it asks for is on the page)
  const [all, setAll] = useState<Set<Class>>(new Set())
  const [busy, setBusy] = useState<"look" | "move" | "back" | null>(null)
  const [error, setError] = useState<string>()
  const [done, setDone] = useState<Result>()

  const look = async (b: Record<string, unknown>, from?: Ask) => {
    setBusy("look")
    setDone(undefined)
    try {
      const p = await host<Plan>("/host/storage", { op: "plan", ...b })
      setPlan(p)
      setAsk(from)
      setAll(new Set(from ? p.candidates.filter((c) => from.paths.includes(c.path)).map((c) => c.class) : []))
      // an agent's list comes ticked as it asked; a new look, nothing ticked
      setTicked(new Set(from ? from.paths.filter((x) => p.candidates.some((c) => c.path === x)) : []))
      setError(undefined)
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(null)
  }
  const tick = (p: string) => setTicked((t) => (t.has(p) ? new Set([...t].filter((x) => x !== p)) : new Set([...t, p])))
  const chosen = plan?.candidates.filter((c) => ticked.has(c.path)) ?? []
  const chosenBytes = chosen.reduce((n, c) => n + c.bytes, 0)

  const move = async () => {
    if (!plan) return
    setBusy("move")
    try {
      const r = await host<Result>("/host/storage", { op: "trash", plan: plan.id, paths: chosen.map((c) => c.path), ...(ask ? { ask: ask.id } : {}) })
      setDone(r)
      const gone = new Set(r.moved.map((m) => m.path))
      setPlan({ ...plan, candidates: plan.candidates.filter((c) => !gone.has(c.path)) })
      setTicked(new Set())
      setAsk(undefined)
      setError(undefined)
      changed()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(null)
  }
  const putBack = async () => {
    if (!done) return
    setBusy("back")
    try {
      const r = await host<{ restored: string[]; refused: { path: string; why: string }[] }>("/host/storage", { op: "restore", paths: done.moved.map((m) => m.path) })
      setDone({ moved: [], refused: r.refused })
      setError(r.restored.length ? undefined : r.refused[0]?.why)
      changed()
      if (plan) await look({})
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(null)
  }
  const keep = async (a: Ask) => {
    await host("/host/storage", { op: "drop", ask: a.id }).catch((e: Error) => setError(e.message))
    if (ask?.id === a.id) setAsk(undefined)
    changed()
  }

  const classes = (Object.keys(CLASS) as Class[]).filter((k) => plan?.candidates.some((c) => c.class === k))
  const toTrash = done?.moved.some((m) => m.to === "Trash")

  return (
    <Group label="Old files" testid="storage-old">
      {asks.map((a) => (
        <Row key={a.id} label={`${a.agent} asks to move ${files(a.paths.length)} (${size(a.bytes)}) to the Trash`} hint={a.why ?? "From its list of old and unused files. Nothing moves until you say."} testid={`storage-ask-${a.id}`}>
          <Button disabled={busy !== null} onClick={() => void look({ id: a.plan }, a)} data-testid="storage-ask-review">
            Review
          </Button>
          <Button disabled={busy !== null} onClick={() => void keep(a)} data-testid="storage-ask-keep">
            Keep them
          </Button>
        </Row>
      ))}
      <Row
        label="Look for old files"
        hint={plan ? osWords(`Read ${plan.looked.files.toLocaleString("en")} files. Final work, sources and anything recent are never listed.`) : "Lists them first. Nothing moves until you tick it."}
        testid="storage-old-look-row"
      >
        <Button disabled={busy !== null} onClick={() => void look({})} data-testid="storage-old-look">
          {busy === "look" ? "Looking…" : plan ? "Look again" : "Look"}
        </Button>
      </Row>
      {error && (
        <div className="px-4 py-3">
          <Notice tone="fail" title="Couldn't look for old files" testid="storage-old-error">{error}</Notice>
        </div>
      )}
      {done && (done.moved.length > 0 || done.refused.length > 0) && (
        <Row
          label={done.moved.length ? `Moved ${files(done.moved.length)} (up to ${size(done.moved.reduce((n, m) => n + m.bytes, 0))}) ${toTrash ? "to the Trash" : "out of the way"}` : "Nothing moved"}
          hint={[toTrash ? "Finder's Put Back returns them; emptying the Trash frees the space, less what clones of them elsewhere still share." : done.moved.length ? "They're in raea's holding folder until you put them back." : "", ...done.refused.slice(0, 5).map((r) => `${nameOf(r.path)}: ${r.why}`)].filter(Boolean).join(" ")}
          testid="storage-old-result"
        >
          {done.moved.length > 0 && !toTrash && (
            <Button disabled={busy !== null} onClick={() => void putBack()} data-testid="storage-old-putback">
              {busy === "back" ? "Putting back…" : "Put back"}
            </Button>
          )}
        </Row>
      )}
      {plan?.partial && <Row label="Nothing listed" hint={plan.partial} tone="fail" testid="storage-old-partial" />}
      {plan && !plan.partial && plan.candidates.length === 0 && <Row label="Nothing old and unused" hint="Every render and version here is mentioned by a file raea read, is the newest of its name, or is recent." testid="storage-old-none" />}
      {classes.map((k) => {
        const of = plan!.candidates.filter((c) => c.class === k)
        // only the rows on the page are ticked by Tick all: nothing goes that the person hasn't seen listed
        const rows = all.has(k) ? of : of.slice(0, SHOWN)
        const every = rows.every((c) => ticked.has(c.path))
        return (
          <div key={k} data-testid={`storage-old-class-${k}`}>
            <Row label={`${CLASS[k].label} · ${files(of.length)}, up to ${size(of.reduce((n, c) => n + c.bytes, 0))}`} hint={CLASS[k].about}>
              <Button onClick={() => setTicked((t) => (every ? new Set([...t].filter((p) => !rows.some((c) => c.path === p))) : new Set([...t, ...rows.map((c) => c.path)])))} data-testid={`storage-old-all-${k}`}>
                {every ? "Untick these" : rows.length < of.length ? `Tick these ${rows.length}` : "Tick all"}
              </Button>
            </Row>
            {rows.map((c) => {
              const on = ticked.has(c.path)
              return (
                <div key={c.path} className="flex items-center gap-3 px-4 py-2" data-testid="storage-old-item" data-path={c.path}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={`Move ${nameOf(c.path)} to the Trash`}
                    onClick={() => tick(c.path)}
                    className={cn("grid size-4 shrink-0 place-items-center rounded border", on ? "border-accent bg-accent text-ground" : "border-line-strong text-transparent")}
                    data-testid={`storage-old-tick-${nameOf(c.path)}`}
                  >
                    <Check className="size-3" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-2xs text-ink-2">{nameOf(c.path)}</div>
                    <div className="truncate text-2xs text-ink-4">
                      {short(c.path.slice(0, c.path.length - nameOf(c.path).length))} · {c.why}
                      {c.with?.length ? ` With its ${c.with.map((w) => nameOf(w).replace(/^.*?(\.[a-z0-9]+(\.json)?)$/i, "$1")).join(", ")}.` : ""}
                    </div>
                  </div>
                  <span className="tabular shrink-0 font-mono text-2xs text-ink-3">{size(c.bytes)}</span>
                </div>
              )
            })}
            {rows.length < of.length && (
              <div className="flex items-center gap-3 px-4 py-2 text-2xs text-ink-4" data-testid={`storage-old-more-${k}`}>
                and {(of.length - rows.length).toLocaleString("en")} more, not ticked
                <Button onClick={() => setAll((a) => new Set([...a, k]))} data-testid={`storage-old-show-${k}`}>
                  Show all {of.length.toLocaleString("en")}
                </Button>
              </div>
            )}
          </div>
        )
      })}
      {plan?.listed.map((l) => (
        <Row key={l.class} label={`${l.label} · ${files(l.files)}, ${size(l.bytes)}`} hint={l.about} testid={`storage-old-listed-${l.class}`} />
      ))}
      {plan && plan.candidates.length > 0 && (
        <Row label={ask ? `${ask.agent}'s list` : "Ticked"} hint={chosen.length ? `${files(chosen.length)}, ${size(chosenBytes)}. Each is checked again before it moves.` : "Tick what may go."} testid="storage-old-move-row">
          <Button variant="primary" disabled={!chosen.length || busy !== null} onClick={() => void move()} data-testid="storage-old-move">
            {busy === "move" ? "Moving…" : chosen.length ? `Move ${files(chosen.length)} to the Trash` : "Move to the Trash"}
          </Button>
        </Row>
      )}
    </Group>
  )
}
