import { useEffect, useState } from "react"
import Close from "~icons/solar/close-circle-linear"
import Clock from "~icons/solar/clock-circle-linear"
import Check from "~icons/solar/check-circle-linear"
import Point from "~icons/solar/map-point-linear"
import Reply from "~icons/solar/undo-left-round-linear"
import Send from "~icons/solar/plain-linear"
import Sent from "~icons/solar/check-read-linear"
import History from "~icons/solar/history-linear"
import { useNav } from "@/nav"
import { cn } from "@/lib/cn"
import { ago } from "@/lib/format"
import { world } from "@/model/data"
import { pinLabel } from "@/model/pin"
import { authorOf } from "@/model/rules"
import type { Agent, Attachment, Comment, CommentKind, Item, Note, Pin } from "@/model/types"
import { useStore } from "@/store"
import { CommentFiles } from "@/ui/attachments"
import { Composer } from "@/ui/Composer"
import { AgentMark, authorInfo, Avatar, Button } from "@/ui/primitives"
import { type Acts, copy, ObjectMenu } from "@/menus/ObjectMenu"
import { useDetail } from "../context"
import { useTime } from "../clock"
import { ReadAs, TaskBadge, TaskTally, workerOf } from "./TaskBadge"
import { canEdit, CommentDo, EditWords } from "./CommentDo"

export { pinLabel }

const TIMED = new Set(["watch", "listen", "play"])

export function PinChip({ pin, item, onClear }: { pin: Pin; item: Item; onClear?: () => void }) {
  const Icon = pin.kind === "time" ? Clock : Point
  return (
    <span className="tabular inline-flex h-5 items-center gap-1 rounded-sm bg-hover px-1.5 font-mono text-2xs text-ink-2">
      <Icon className="size-3 text-ink-3" />
      {pinLabel(pin, item)}
      {onClear && (
        <button type="button" aria-label="Unpin" onClick={onClear} className="text-ink-4 hover:text-ink">
          <Close className="size-3" />
        </button>
      )}
    </span>
  )
}

/** A comment's kind as it reads. On work an agent made, everything the person writes waits for that agent and goes
 *  with the next send (CommentDo.tsx): a comment kept as a note before 11-16 too. Only an Approve brought in from a
 *  review link (share/sync.ts) and an agent's own words stay notes. */
export const kindOf = (c: Comment, agent: Agent | undefined): CommentKind =>
  !agent ? "note" : c.kind === "edit" || (c.author.kind === "person" && !c.review) ? "edit" : "note"

/** A comment's menu (menus/catalog.ts "comment"), in the rail and on its pin: what its buttons do, and its kind,
 *  send and copy, which have no button of their own. */
export function useCommentActs(item: Item, c: Comment, agent: Agent | undefined, on: { reply?: () => void; go?: () => void; resolved?: () => void; edit?: () => void }): Acts {
  const { resolveComment, sendComment } = useStore()
  const kind = kindOf(c, agent)
  // a comment not sent yet can have its words changed, and can go on its own
  const unsent = !!agent && !c.sent && !c.task && !c.resolved
  return {
    go: on.go && c.pin ? { run: on.go } : null,
    reply: on.reply && { run: on.reply },
    "edit-words": on.edit && canEdit(c) ? { run: on.edit } : null,
    send: unsent && kind === "edit" ? { run: () => sendComment(item.id, c.id), label: `Send to ${agent.name} now` } : null,
    "copy-text": c.text ? copy(c.text, "Copied the comment") : null,
    resolve: { run: () => (resolveComment(item.id, c.id, !c.resolved), !c.resolved && on.resolved?.()), label: c.resolved ? "Reopen" : "Resolve" },
    "not-done": c.task?.state === "done" && !c.resolved ? { run: () => resolveComment(item.id, c.id, false) } : null,
  }
}

/** Edit or Note: a two-way switch, on a note and in the composer. */
function Byline({ note, item }: { note: Note; item: Item }) {
  const { name } = authorInfo(note.author)
  const rank = (note as Comment).rank
  return (
    <span className="flex items-center gap-2">
      <Avatar author={note.author} size={18} />
      <span className="text-xs font-medium text-ink">{name}</span>
      <time className="text-2xs text-ink-4">{ago(note.when)}</time>
      {rank && (
        <span data-testid="comment-rank" className={cn("tabular rounded-sm px-1 font-mono text-2xs leading-4", rank === "P0" || rank === "P1" ? "bg-fail-soft text-fail" : "bg-hover text-ink-3")}>
          {rank}
        </span>
      )}
      {note.pin && (
        <span className="ml-auto">
          <PinChip pin={note.pin} item={item} />
        </span>
      )}
    </span>
  )
}

/** One note: the comment, its replies, and what can be done with it (reply, resolve, edit its words, send it now). */
function Thread({ c, item, agent, onReply, replying }: { c: Comment; item: Item; agent?: Agent; onReply: () => void; replying: boolean }) {
  const { focus, setFocus, seekRef } = useDetail()
  const { resolveComment } = useStore()
  const [editing, setEditing] = useState(false)
  const kind = kindOf(c, agent)
  const answer = c.sent ? item.notes.find((n) => n.id === c.sent)?.answeredBy : undefined
  const act = "flex h-6 items-center gap-1 rounded-md px-1.5 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:pointer-events-none disabled:opacity-50"
  const go = () => {
    setFocus(c.id)
    const t = c.pin?.t
    if (t !== undefined && seekRef.current) seekRef.current(t)
  }
  const acts = useCommentActs(item, c, agent, { reply: onReply, go, edit: () => setEditing(true) })
  return (
    <ObjectMenu surface="comment" acts={acts} asChild>
    <li
      data-testid={`comment-${c.id}`}
      data-kind={kind}
      className={cn(
        "group relative rounded-lg px-3 py-2.5 transition-colors duration-150 hover:bg-hover/50",
        (focus === c.id || replying) && "bg-selected hover:bg-selected",
        (c.resolved || c.task?.state === "done") && "opacity-60",
        c.task?.state === "working" && "before:absolute before:inset-y-2.5 before:left-0 before:w-0.5 before:animate-pulse before:rounded-full before:bg-[var(--st-making)]",
        kind === "edit" && !c.sent && !c.resolved && "before:absolute before:inset-y-2.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent",
      )}
    >
      <button
        type="button"
        className="block w-full text-left"
        onClick={() => {
          setFocus(focus === c.id ? null : c.id)
          const t = c.pin?.t
          if (t !== undefined && seekRef.current) seekRef.current(t)
        }}
      >
        <Byline note={c} item={item} />
        {c.text && !editing && <span className="mt-1.5 block text-sm whitespace-pre-line text-ink-2">{c.text}</span>}
      </button>
      {editing && <EditWords item={item} c={c} onDone={() => setEditing(false)} testid="comment-words" />}
      <ReadAs item={item} c={c} />
      {c.task?.note && (
        <span className="mt-1.5 block border-l border-line pl-2.5 text-2xs text-ink-3" data-testid="comment-task-note">
          {workerOf(c.task)}: {c.task.note}
        </span>
      )}
      <CommentFiles files={c.files} project={item.project} />
      {(c.replies ?? []).map((r) => (
        <div key={r.id} className="mt-2.5 ml-2 border-l border-line pl-3">
          <Byline note={r} item={item} />
          {r.text && <span className="mt-1 block text-sm text-ink-2">{r.text}</span>}
          <CommentFiles files={r.files} project={item.project} small />
        </div>
      ))}
      <div className="mt-2 flex items-center gap-0.5">
        <button type="button" className={act} onClick={onReply} data-testid="comment-reply">
          <Reply className="size-3" /> Reply
        </button>
        <button type="button" className={act} onClick={() => resolveComment(item.id, c.id, !c.resolved)} data-testid="comment-resolve">
          <Check className="size-3" /> {c.resolved ? "Reopen" : "Resolve"}
        </button>
        {c.task?.state === "done" && !c.resolved && (
          // the person says it isn't: it goes back to being an edit, to send again
          <button type="button" className={act} onClick={() => resolveComment(item.id, c.id, false)} data-testid="comment-redo">
            <Reply className="size-3" /> Not done
          </button>
        )}
        {!editing && <CommentDo item={item} c={c} agent={agent} act={act} onEdit={() => setEditing(true)} testid="comment" />}
        {agent && (c.sent || c.task) && (
          <span className="ml-auto flex items-center gap-1.5">
            <TaskBadge c={c} agent={agent} answer={answer} conn={item.connection} />
          </span>
        )}
      </div>
    </li>
    </ObjectMenu>
  )
}

/** What has gone to the agent so far, and what it said back: one round per send. */
function Sent_({ item, agent }: { item: Item; agent: Agent }) {
  const { byId } = useStore()
  const { open } = useNav()
  const [show, setShow] = useState(false)
  const notes = [...item.notes].reverse()
  if (!notes.length) return null
  return (
    <li className="pt-2">
      <button type="button" onClick={() => setShow(!show)} className="flex h-7 w-full items-center gap-1.5 px-3 text-2xs text-ink-4 hover:text-ink" data-testid="direct-history" aria-expanded={show}>
        <History className="size-3" />
        {show ? "Hide" : "Show"} what went to {agent.name} ({notes.length})
      </button>
      <ol className={cn("space-y-0.5", !show && "hidden")} data-testid="direct-notes">
        {notes.map((n) => {
          const answer: Item | undefined = n.answeredBy ? byId.get(n.answeredBy) : undefined
          const fromAgent = n.author.kind === "agent"
          return (
            <li key={n.id} className={cn("rounded-md px-3 py-2", fromAgent && "ml-4 border-l border-line pl-3")}>
              <span className="flex items-center gap-2 text-2xs text-ink-4">
                <span className="font-medium text-ink-3">{authorInfo(n.author).name}</span>
                {ago(n.when)}
                {n.pin && (
                  <span className="ml-auto">
                    <PinChip pin={n.pin} item={item} />
                  </span>
                )}
              </span>
              <span className="mt-1 block text-sm whitespace-pre-line text-ink-2">{n.text}</span>
              {answer && (
                <button type="button" onClick={() => open(answer.id)} className="mt-1.5 flex items-center gap-1.5 text-2xs text-accent hover:underline">
                  <Reply className="size-3" /> Answered by {answer.title}
                </button>
              )}
            </li>
          )
        })}
      </ol>
    </li>
  )
}

/** The edits waiting for the agent, sent together: one round, one next version. */
/** sent from the stage's keycap (Inline.tsx SendEdits): the rail says so, as it does for its own send */
export const EDITS_SENT = "raea:edits-sent"

function SendBar({ item, agent, edits }: { item: Item; agent: Agent; edits: Comment[] }) {
  const { sendComments } = useStore()
  const { dock } = useDetail()
  const [flash, setFlash] = useState<number | null>(null)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ item: string; n: number }>).detail
      if (d.item === item.id) setFlash(d.n)
    }
    window.addEventListener(EDITS_SENT, on)
    return () => window.removeEventListener(EDITS_SENT, on)
  }, [item.id])
  // a view with a stage sends from the keycap on it (Shane 11-12): one send, not one here as well
  if (!edits.length || dock)
    return flash ? (
      <p className="flex items-center gap-1.5 px-1 pb-2 text-2xs text-ink-3" data-testid="edits-sent">
        <Sent className="size-3.5 text-pass" /> {`${flash} ${flash === 1 ? "edit" : "edits"} sent to ${agent.name}. The next version answers them.`}
      </p>
    ) : null
  const send = () => {
    sendComments(
      item.id,
      edits.map((c) => c.id),
    )
    setFlash(edits.length)
    window.dispatchEvent(new CustomEvent(EDITS_SENT, { detail: { item: item.id, n: edits.length } }))
  }
  return (
    <div className="relative mb-2 overflow-hidden rounded-xl border border-accent/40 bg-[linear-gradient(135deg,var(--accent-soft),transparent_70%)] p-2.5" data-testid="send-bar">
      <div className="flex items-center gap-2.5">
        <span className="relative grid size-8 shrink-0 place-items-center rounded-lg bg-raised">
          <AgentMark agent={agent} size={16} />
          <span className="tabular absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] leading-none text-accent-ink" data-testid="edits-count">
            {edits.length}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-ink">
            {edits.length} {edits.length === 1 ? "edit" : "edits"} for {agent.name}
          </span>
          <span className="block truncate text-2xs text-ink-3">Sent together, one new version</span>
        </span>
        <Button variant="primary" onClick={send} data-testid="send-edits" className="h-8 shrink-0 gap-1.5 px-3 text-xs">
          <Send className="size-3.5" /> Send
        </Button>
      </div>
    </div>
  )
}

/** Notes on the work, from people and review agents, threaded and resolved here. Each is an edit (a change for the
 *  agent that made the work, waiting until you send the edits together as one round) or a note (kept here). Pinned:
 *  a time, a place on the frame, a part. */
export function Review() {
  const { item, draft, setDraft, selected, setSelected } = useDetail()
  const time = useTime()
  const { addComment, byId } = useStore()
  const [pinTime, setPinTime] = useState(true)
  const [replyTo, setReplyTo] = useState<string>()
  const [showResolved, setShowResolved] = useState(false)
  const live = byId.get(item.id) ?? item
  const agent = authorOf(live, world)
  const timed = TIMED.has(item.type)
  const part = selected ? ("parts" in item ? item.parts : undefined)?.find((p) => p.id === selected) : undefined
  const partPin: Pin | undefined = part && { kind: "place", x: part.box[0] + part.box[2] / 2, y: part.box[1] + part.box[3] / 2, part: part.name, t: item.type === "watch" ? Math.round(time * 10) / 10 : undefined }
  const pin: Pin | undefined = replyTo ? undefined : (draft ?? partPin ?? (timed && pinTime ? { kind: "time", t: time } : undefined))
  const all = [...(live.comments ?? [])].sort((a, b) => (a.pin?.t ?? 1e9) - (b.pin?.t ?? 1e9) || a.when.localeCompare(b.when))
  const open = all.filter((c) => !c.resolved)
  const resolved = all.filter((c) => c.resolved)
  const edits = agent ? open.filter((c) => !c.sent && kindOf(c, agent) === "edit") : []
  const replying = replyTo ? all.find((c) => c.id === replyTo) : undefined

  const post = (text: string, files: Attachment[]) => {
    addComment(item.id, text, pin, replyTo, agent ? "edit" : "note", files)
    setDraft(undefined)
    setReplyTo(undefined)
  }
  const thread = (c: Comment) => <Thread key={c.id} c={c} item={live} agent={agent} replying={replyTo === c.id} onReply={() => setReplyTo(replyTo === c.id ? undefined : c.id)} />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {agent && <TaskTally comments={all} />}
      <ol className="flex-1 space-y-0.5 overflow-y-auto p-1.5" data-testid="comments">
        {/* (none yet: nothing here; the box under it is where one is written. "No notes yet" went in the reduction pass,
            as the paragraph before it did) */}
        {open.map(thread)}
        {resolved.length > 0 && (
          <li>
            <button type="button" onClick={() => setShowResolved(!showResolved)} className="flex h-7 w-full items-center px-3 text-2xs text-ink-4 hover:text-ink" data-testid="show-resolved">
              {showResolved ? "Hide" : "Show"} {resolved.length} resolved
            </button>
          </li>
        )}
        {showResolved && resolved.map(thread)}
        {agent && <Sent_ item={live} agent={agent} />}
      </ol>
      <div className="border-t border-line p-3">
        {agent && <SendBar item={live} agent={agent} edits={edits} />}
        {/* what the note is anchored to, as a badge over the composer, so the composer's own row keeps its width */}
        <div className="mb-1.5 flex min-w-0 items-center" data-testid="composer-anchor">
          {replying ? (
            <button type="button" onClick={() => setReplyTo(undefined)} className="flex h-5 items-center gap-1 rounded-sm bg-hover px-1.5 text-2xs text-ink-2">
              <Reply className="size-3 text-ink-3" /> Reply <Close className="size-3 text-ink-4" />
            </button>
          ) : pin ? (
            <PinChip pin={pin} item={item} onClear={() => (draft ? setDraft(undefined) : part ? setSelected(null) : setPinTime(false))} />
          ) : timed ? (
            <button type="button" onClick={() => setPinTime(true)} className="flex h-5 items-center gap-1 rounded-sm px-1.5 text-2xs text-ink-3 hover:bg-hover hover:text-ink">
              <Clock className="size-3" /> Pin to time
            </button>
          ) : (
            <span className="px-1.5 text-2xs text-ink-4">Whole item</span>
          )}
        </div>
        <Composer
          key={replyTo ?? "new"}
          placeholder={replying ? `Reply to ${authorInfo(replying.author).name}` : agent ? `What should ${agent.name} change?` : "Add a note"}
          label={replying ? "Write a reply" : "Write a comment"}
          onSend={post}
          rows={2}
          project={item.project}
          filesInWords={false}
          testids={{ root: "notes-composer", input: "composer", send: "composer-post" }}
        />
      </div>
    </div>
  )
}
