// A sent edit comment as a task (docs/review.feature R3): sent and waiting, an agent (or one of its subagents) on it, or
// done with the version that settled it. The comment list and the pin's thread on the picture show the same badge.
import { type KeyboardEvent, useCallback, useState, useSyncExternalStore } from "react"
import Check from "~icons/solar/check-circle-linear"
import Sent from "~icons/solar/check-read-linear"
import Clock from "~icons/solar/clock-circle-linear"
import { sessionOf } from "@/acp/session"
import { cn } from "@/lib/cn"
import { useNav } from "@/nav"
import type { Agent, AskClip, Comment, Item, NoteStatus } from "@/model/types"
import { useStore } from "@/store"

/** A note's state and each ask's (docs/direction.feature DR6), as the badge says it: whose move it is. "to sign" is the
 *  person's, the rest the agent's; a note is never "done" by its agent (the person retires it). */
const STATUS: Record<NoteStatus, { label: string; tone: string }> = {
  "to restate": { label: "to restate", tone: "text-ink-3" },
  "to check": { label: "to check", tone: "text-ink-3" },
  failing: { label: "failing", tone: "text-fail" },
  "to sign": { label: "yours to sign", tone: "text-accent" },
  passing: { label: "passing", tone: "text-pass" },
  signed: { label: "signed", tone: "text-pass" },
}

/** Who's on it, as the feed says it: the agent, and its subagent when several split the comments. */
export const workerOf = (t: NonNullable<Comment["task"]>) => (t.sub ? `${t.by} · ${t.sub}` : t.by)

/** A sent comment waiting in its session's queue for the running turn to end (acp/session Outbox): what was sent
 *  carries the comment's words. Nothing once it has gone to the agent. */
function useQueued(conn: string | undefined, text: string) {
  const subscribe = useCallback((fn: () => void) => (conn && sessionOf(conn)?.subscribe(fn)) || (() => {}), [conn])
  return useSyncExternalStore(subscribe, () => (conn && text ? sessionOf(conn)?.queued.find((q) => q.text.includes(text)) : undefined))
}

/** `conn`: the session the comment went to (its item's), for whether it's still waiting there. */
export function TaskBadge({ c, agent, answer, conn }: { c: Comment; agent: Agent; answer?: string; conn?: string }) {
  const { byId } = useStore()
  const { open } = useNav()
  const queued = useQueued(conn, c.text)
  const t = c.task
  // sent while the agent was on another turn: it waits for that turn, said so, and can go now (Shane 11-15: "so we
  // always know that its just waiting ... or i can immediately interrupt and send")
  if (queued && !t)
    return (
      <span className="flex min-w-0 items-center gap-1 text-2xs whitespace-nowrap text-ink-4" data-testid="comment-sent" data-state="waiting" title={`Sent: it waits for ${agent.name} to finish what it's on`}>
        <Clock className="size-3 shrink-0" aria-hidden />
        Waiting
        <button type="button" onClick={() => conn && sessionOf(conn)?.sendNow(queued.id)} className="rounded-md px-1 text-ink-2 hover:bg-hover hover:text-ink" title={`Stops what ${agent.name} is doing and sends this`} data-testid="comment-send-now">
          Send now
        </button>
      </span>
    )
  if (t?.state === "working")
    return (
      <span className="flex items-center gap-1.5 text-2xs text-ink-2" data-testid="comment-task" data-state="working" data-status={t.status}>
        <span className={cn("size-1.5 rounded-full bg-[var(--st-making)]", t.status !== "to sign" && "animate-pulse", t.status === "to sign" && "bg-accent")} />
        {t.status ? (
          <>
            {workerOf(t)} ·<span className={STATUS[t.status].tone}>{` ${STATUS[t.status].label}`}</span>
          </>
        ) : (
          `${workerOf(t)} is on it`
        )}
      </span>
    )
  if (t?.state === "done") {
    const v = byId.get(t.version ?? answer ?? "")
    return (
      <span className="flex min-w-0 items-center gap-1 text-2xs text-ink-3" data-testid="comment-task" data-state="done">
        <Check className="size-3 shrink-0 text-[var(--st-done)]" /> Done by {workerOf(t)}
        {v && (
          <button type="button" onClick={() => open(v.id)} className="truncate text-accent hover:underline" data-testid="comment-answered">
            · {v.title}
          </button>
        )}
      </span>
    )
  }
  const v = answer ? byId.get(answer) : undefined
  return (
    <span className="flex min-w-0 items-center gap-1 text-2xs text-ink-4" data-testid="comment-sent" data-state="todo">
      <Sent className="size-3 shrink-0 text-pass" /> Sent to {agent.name}
      {v ? (
        <button type="button" onClick={() => open(v.id)} className="truncate text-accent hover:underline" data-testid="comment-answered">
          · {v.title}
        </button>
      ) : (
        <span>· to do</span>
      )}
    </span>
  )
}

/** What the agent read a sent edit as, while it works on it (docs/direction.feature DR5): its asks numbered under the
 *  comment's words, each correctable in a word, and the note as a whole. A correction is one line to the poster's
 *  inbox, shown under what it corrects until the agent restates it. `edit` off: read only (a pin's hover). */
export function ReadAs({ item, c, edit = true }: { item: Item; c: Comment; edit?: boolean }) {
  const { correctAsk, signClip } = useStore()
  // the ask being corrected: its number, or 0 for the note as a whole
  const [on, setOn] = useState<number | null>(null)
  const [text, setText] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const t = c.task
  if (t?.state !== "working" || !t.asks?.length) return null
  const open = (n: number) => (setOn(n), setText(""), setError(null))
  const send = () => {
    if (on === null || !text.trim() || sending) return
    setSending(true)
    correctAsk(item.id, c.id, on || undefined, text).then(
      () => (setOn(null), setText(""), setSending(false)),
      (e: Error) => (setError(e.message), setSending(false)),
    )
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") (e.preventDefault(), send())
    if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), setOn(null))
  }
  const box = (n: number) =>
    on === n && (
      <span className="mt-1 flex flex-col gap-1">
        <input
          autoFocus
          value={text}
          disabled={sending}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder={n ? `What ask ${n} should say` : "What the note asks, in a word"}
          aria-label={n ? `Correct ask ${n}` : "Correct the whole note"}
          className="h-7 w-full rounded-md border border-line bg-ground px-2 text-xs text-ink placeholder:text-ink-4 focus:border-accent focus:outline-none"
          data-testid={`comment-ask-input-${n}`}
        />
        {error && <span className="text-2xs text-fail">{error}</span>}
      </span>
    )
  const said = (n: number) =>
    (t.corrections ?? [])
      .filter((x) => (x.ask ?? 0) === n)
      .map((x) => (
        <span key={x.at} className="mt-0.5 block text-2xs text-ink-3" data-testid={`comment-ask-correction-${n}`}>
          You: {x.text}
        </span>
      ))
  const fix = (n: number) =>
    edit &&
    on !== n && (
      <button type="button" onClick={() => open(n)} className="shrink-0 rounded px-1 text-2xs text-ink-4 hover:bg-hover hover:text-ink" data-testid={`comment-ask-correct-${n}`}>
        {n ? "Correct" : "Correct the whole note"}
      </button>
    )
  const clipOf = (n: number) => {
    const x = t.clips?.find((k) => k.ask === n)
    return x && <SignClip x={x} edit={edit} onSign={() => signClip(item.id, c.id, n)} />
  }
  return (
    <div className="mt-2 border-l border-line pl-2.5" data-testid="comment-read-as">
      <span className="text-2xs text-ink-3">{workerOf(t)} read it as:</span>
      <ol className="mt-1 space-y-1.5">
        {t.asks.map((a, i) => (
          <li key={i} className="text-xs text-ink-2" data-testid={`comment-ask-${i + 1}`}>
            <span className="flex items-start gap-1.5">
              <span className="tabular w-3 shrink-0 font-mono text-ink-4">{i + 1}</span>
              <span className="min-w-0 flex-1 whitespace-pre-line">{a}</span>
              {t.states?.[i] && (
                <span className={cn("shrink-0 rounded-sm border border-line px-1 text-2xs", STATUS[t.states[i]].tone)} data-testid={`comment-ask-state-${i + 1}`}>
                  {STATUS[t.states[i]].label}
                </span>
              )}
              {fix(i + 1)}
            </span>
            <span className="block pl-[18px]">
              {said(i + 1)}
              {box(i + 1)}
              {clipOf(i + 1)}
            </span>
          </li>
        ))}
      </ol>
      {said(0)}
      {box(0)}
      {fix(0) && <span className="mt-1 block">{fix(0)}</span>}
    </div>
  )
}

/** A clip the person is asked to sign under an ask (DR6): the clip, and Sign; signed, who signed it. A newer render's clip
 *  comes unsigned in its place. The clip is a file on this computer, which raea's window plays from its path. */
function SignClip({ x, edit, onSign }: { x: AskClip; edit: boolean; onSign: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const n = x.ask
  return (
    <span className="mt-1.5 block" data-testid={`comment-ask-clip-${n}`} data-render={x.render.slice(0, 12)}>
      <video
        src={x.clip}
        muted
        loop
        playsInline
        preload="metadata"
        onClick={(e) => {
          const v = e.currentTarget
          if (v.paused) void v.play().then(() => setPlaying(true), () => {})
          else (v.pause(), setPlaying(false))
        }}
        title={playing ? "Pause" : "Play the clip"}
        className="block aspect-video w-full max-w-64 cursor-pointer rounded-md border border-line bg-stage object-contain"
      />
      <span className="mt-1 flex items-center gap-2 text-2xs">
        {x.signed ? (
          <span className="flex items-center gap-1 text-pass" data-testid={`comment-ask-signed-${n}`}>
            <Check className="size-3" /> Signed{x.signed.name ? ` by ${x.signed.name}` : ""}
          </span>
        ) : edit ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => (setBusy(true), setError(null), onSign().then(() => setBusy(false), (e: Error) => (setError(e.message), setBusy(false))))}
            className="rounded-md border border-line px-2 py-0.5 text-ink-2 hover:bg-hover hover:text-ink disabled:opacity-50"
            data-testid={`comment-ask-sign-${n}`}
          >
            {busy ? "Signing…" : "Sign: this is what I asked for"}
          </button>
        ) : (
          <span className="text-ink-4">To sign</span>
        )}
        {error && <span className="text-fail">{error}</span>}
      </span>
    </span>
  )
}

/** The edits' tasks on an item at a glance: how many are being worked, done and waiting. Nothing when none were sent. */
export function TaskTally({ comments }: { comments: Comment[] }) {
  const sent = comments.filter((c) => c.sent || c.task)
  if (!sent.length) return null
  const working = sent.filter((c) => c.task?.state === "working")
  const done = sent.filter((c) => c.task?.state === "done").length
  const todo = sent.length - working.length - done
  const who = [...new Set(working.map((c) => workerOf(c.task!)))]
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-1 text-2xs text-ink-3" data-testid="task-tally">
      {working.length > 0 && (
        <span className="flex items-center gap-1.5" title={who.join(", ")}>
          <span className="size-1.5 animate-pulse rounded-full bg-[var(--st-making)]" />
          {working.length} being worked{who.length ? `: ${who.join(", ")}` : ""}
        </span>
      )}
      {done > 0 && (
        <span className="flex items-center gap-1">
          <Check className="size-3 text-[var(--st-done)]" /> {done} done
        </span>
      )}
      {todo > 0 && <span>{todo} to do</span>}
    </div>
  )
}
