// Computers in your account (11-26, Shane: "i also have too many computers despite only ever using it from one"): the
// computers signed in as you, this one first and marked, the others removable, and older sign-ins of this one merged
// into it. Through this computer's host (host/computers.ts), which asks raea-api with its own token. Plans count
// computers: Free 1, Pro 2, Studio 10 (raea-api billing/plans.ts).
import { useCallback, useEffect, useState } from "react"
import LaptopIcon from "~icons/solar/laptop-minimalistic-linear"
import { Button } from "@/ui/primitives"
import { osWords } from "@/lib/machine"
import { Group, host, InlineConfirm, InlineEdit, Meter, Notice, PlanChip, Row, since, Skeleton, Status } from "./ui"

export interface Computer {
  id: string
  name: string
  online: boolean
  last_seen: number | null
  current: boolean
  /** signed in on the same machine as this one, before raea knew machines (the same name, no machine id) */
  same_as_this?: boolean
  /** in the plan's count: shown on raea.io (raea-api counts computers it can reach, one machine once) */
  counted?: boolean
}
export type Computers =
  | { state: "ok"; computers: Computer[]; count: number; cap: number; plan: string }
  | { state: "signed-out" }

const ask = <T,>(op: string, b: Record<string, unknown> = {}) => host<T>("/host/computers", { op, ...b })

export function useComputers() {
  const [c, setC] = useState<Computers | null>(null)
  const [error, setError] = useState<string>()
  const load = useCallback(() => ask<Computers>("list").then((v) => (setC(v), setError(undefined)), (e: Error) => setError(e.message)), [])
  useEffect(() => void load(), [load])
  return { c, error, load }
}

const thisOne = osWords("this Mac")
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** the count's colour, the same on the row and the page: all in use is amber (no room for another), past the plan's
 *  number red (after a move to a smaller plan) */
const countTone = (c: { count: number; cap: number }) => (c.count > c.cap ? "fail" : c.count >= c.cap ? "warn" : undefined)
/** "1 of 2", in the count's colour: the same on Account and plan, the Plan page and Computers */
export const CountOf = ({ count, cap }: { count: number; cap: number }) => {
  const tone = countTone({ count, cap })
  return <span className={tone && `tone-${tone}`}>{`${count} of ${cap}`}</span>
}
/** the plan with more computers, after this one: Free's next is Pro (two), Pro's Studio (ten) */
const NEXT: Record<string, { plan: string; words: string }> = { Free: { plan: "Pro", words: "move to Pro for two" }, Pro: { plan: "Studio", words: "move to Studio for ten" } }

/** The first view's row: how many of the plan's computers are in use, and the older sign-ins to merge when there are */
export function ComputersRow() {
  const { c } = useComputers()
  if (!c || c.state !== "ok") return null
  const dupes = c.computers.filter((x) => x.same_as_this).length
  return (
    <Row
      icon={<LaptopIcon />}
      label="Computers"
      hint={dupes ? `${plural(dupes, `older sign-in of ${thisOne}`, `older sign-ins of ${thisOne}`)} to merge` : undefined}
      tone={dupes ? "warn" : undefined}
      value={<CountOf count={c.count} cap={c.cap} />}
      go="#/settings/computers"
      q="computers devices machines remove rename merge"
      testid="settings-computers"
      text={`${c.count} of ${c.cap}`}
    />
  )
}

/** Settings › Computers: the list, this one first; rename, remove, and merge with undo */
export function ComputersDetail() {
  const { c, error, load } = useComputers()
  const [edit, setEdit] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [merged, setMerged] = useState<string[] | null>(null)
  const [said, setSaid] = useState<string>()
  const run = async (op: string, b: Record<string, unknown>) => {
    setBusy(true)
    try {
      const r = await ask<{ ids?: string[] }>(op, b)
      setSaid(undefined)
      await load()
      return r
    } catch (e) {
      setSaid((e as Error).message)
    } finally {
      setBusy(false)
      setEdit(null)
      setConfirm(null)
    }
  }
  if (error && !c) return <Notice tone="fail" title="Couldn't read your computers" action={<Button onClick={() => void load()}>Try again</Button>} testid="computers-error">{error}</Notice>
  if (!c) return <Skeleton rows={2} testid="computers-loading" />
  if (c.state !== "ok")
    return (
      <Group>
        <Row label="Not signed in" hint="Sign in to see the computers in your account" />
      </Group>
    )
  const list = [...c.computers].sort((a, b) => Number(b.current) - Number(a.current))
  const dupes = list.filter((x) => x.same_as_this)
  const shown = list.filter((x) => !x.same_as_this)
  const full = c.count >= c.cap
  const tone = countTone(c)
  const next = NEXT[c.plan]
  return (
    <>
      <div className="set-lead" data-testid="computers-count" data-text={`${c.count} of ${c.cap}`}>
        Computers in your account: <b className={tone && `tone-${tone}`}>{c.count} of {c.cap}</b> on {c.plan}
        <Meter value={c.count / Math.max(1, c.cap)} tone={tone ?? null} label="Computers in your account" />
      </div>
      {(dupes.length > 0 || merged) && (
        <div className="set-group">
          <div className="set">
            {merged ? (
              <Row label={`Merged ${merged.length} into ${thisOne}`} hint="They no longer count as computers" testid="computers-merged">
                <Button disabled={busy} onClick={() => void run("unmerge", { ids: merged }).then(() => setMerged(null))} data-testid="computers-undo">
                  Undo
                </Button>
              </Row>
            ) : (
              <Row
                label={`${plural(dupes.length, `older sign-in of ${thisOne} counts`, `older sign-ins of ${thisOne} count`)} as ${dupes.length === 1 ? "a separate computer" : "separate computers"}`}
                hint="Merging keeps their files and history with this one"
                tone="warn"
                testid="computers-merge-row"
              >
                <Button variant="primary" disabled={busy} onClick={() => void run("merge", { ids: dupes.map((d) => d.id) }).then((r) => r && setMerged(r.ids ?? dupes.map((d) => d.id)))} data-testid="computers-merge">
                  {osWords("Merge into this Mac")}
                </Button>
              </Row>
            )}
          </div>
        </div>
      )}
      <Group testid="computers-list">
        {shown.map((x) => (
          <Row
            key={x.id}
            icon={<LaptopIcon />}
            label={
              <>
                {x.name}
                {x.current && <span className="set-chip have">{osWords("This Mac")}</span>}
              </>
            }
            hint={
              confirm === x.id ? (
                `Remove ${x.name}? It's signed out there, and its place is free now.`
              ) : x.online ? (
                <Status dot="on">Online now</Status>
              ) : (
                <Status dot="off">{x.last_seen ? `Last used ${since(new Date(x.last_seen).toISOString())}` : "Not used yet"}</Status>
              )
            }
            value={x.counted === false && confirm !== x.id && edit !== x.id ? <span title="Only computers shown on raea.io count against your plan">Not counted</span> : undefined}
            q={x.name}
            testid={`computer-${x.current ? "this" : x.id}`}
            text={x.name}
          >
            {edit === x.id ? (
              <InlineEdit value={x.name} label="Computer's name" onSave={(v) => (v ? run("rename", { id: x.id, name: v }) : setEdit(null))} onCancel={() => setEdit(null)} testid="computer-rename" />
            ) : confirm === x.id ? (
              <InlineConfirm ok="Remove" busy={busy} onOk={() => void run("remove", { id: x.id })} onCancel={() => setConfirm(null)} testid="computer-remove-confirm" />
            ) : x.current ? (
              <Button onClick={() => setEdit(x.id)} data-testid="computer-rename-open">Rename</Button>
            ) : (
              <Button onClick={() => setConfirm(x.id)} data-testid="computer-remove">Remove</Button>
            )}
          </Row>
        ))}
      </Group>
      {full && (
        <p className="set-note" data-testid="computers-full">
          {next ? (
            <>
              To add another computer, remove one here or {next.words}. <PlanChip plan={next.plan} kind="computers" />
            </>
          ) : (
            "To add another computer, remove one here."
          )}
        </p>
      )}
      {said && <p className="set-note tone-fail" role="alert">{said}</p>}
    </>
  )
}
