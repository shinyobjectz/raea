// Comments on the picture (docs/review.feature R1): a dropped pin opens its composer beside it, each pin opens its
// thread in place (read on hover, answered on click), and the edits waiting for the agent are sent from the bar, so a
// review never needs the notes rail. The rail lists the same threads.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import Check from "~icons/solar/check-circle-linear"
import Close from "~icons/solar/close-circle-linear"
import Paperclip from "~icons/solar/paperclip-linear"
import Reply from "~icons/solar/undo-left-round-linear"
import Send from "~icons/solar/plain-linear"
import { cn } from "@/lib/cn"
import { ago } from "@/lib/format"
import { world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { Agent, Attachment, Comment, CommentKind, Item, Note, Pin } from "@/model/types"
import { useStore } from "@/store"
import { AttachedChips, CommentFiles, useAttachments, useSendWhenAttached } from "@/ui/attachments"
import { useGrow } from "@/ui/grow"
import { authorInfo, Avatar, Button, Tip } from "@/ui/primitives"
import { ObjectMenu } from "@/menus/ObjectMenu"
import { EDITS_SENT, kindOf, useCommentActs } from "./Review"
import { CommentDo, EditWords } from "./CommentDo"
import { ReadAs, TaskBadge } from "./TaskBadge"
import { osWords } from "@/lib/machine"

/** A timed pin shows from half a second before its moment to two seconds after (R1c). */
export const PIN_BEFORE = 0.5
export const PIN_AFTER = 2
export const pinShows = (t: number | undefined, time: number) => t === undefined || (time >= t - PIN_BEFORE && time <= t + PIN_AFTER)

/** The edits a person has marked for the item's agent and not yet sent. */
export function waitingEdits(item: Item, agent: Agent | undefined): Comment[] {
  return agent ? (item.comments ?? []).filter((c) => !c.resolved && !c.sent && kindOf(c, agent) === "edit") : []
}

/** A card beside a point on the picture: right of it and below, flipped to stay inside the frame. Pointer presses in
 *  it stay in it, so the frame's Comment and Select tools don't act through it. */
function Beside({ x, y, children, testid }: { x: number; y: number; children: ReactNode; testid: string }) {
  return (
    <div className="absolute size-0" style={{ left: `${x * 100}%`, top: `${y * 100}%` }}>
      <div
        data-testid={testid}
        onPointerDown={(e) => e.stopPropagation()}
        // scrolling in a comment scrolls the comment: it used to reach the picture under it and zoom it (a tester,
        // 11-16: "when I click on the comment and try to scroll up ... it starts zooming into the page")
        onWheel={(e) => e.stopPropagation()}
        className={cn(
          "pointer-events-auto absolute z-10 w-72 cursor-auto rounded-xl border border-line-strong bg-raised/95 p-2.5 text-left shadow-[var(--shadow-pop,0_12px_40px_-12px_rgb(0_0_0/0.6))] backdrop-blur",
          x <= 0.55 ? "left-3" : "right-3",
          y <= 0.6 ? "-top-3" : "-bottom-3",
        )}
      >
        {children}
      </div>
    </div>
  )
}

/** A small text box with a paperclip (the files go into `project`'s attachments/): Enter sends, Shift+Enter breaks the
 *  line, Esc gives up. */
export function Box({ placeholder, label, onSend, onCancel, testid, focusKey, project, initial = "", onText, files: attach = true }: { placeholder: string; label: string; onSend: (text: string, files: Attachment[]) => void; onCancel: () => void; testid: string; focusKey?: unknown; project: string; /** what it opens holding (the words a timeline comment quotes) */ initial?: string; /** what is typed, as it changes */ onText?: (text: string) => void; /** files can go with it (not on a chat's picture, whose words go to the chat as text) */ files?: boolean }) {
  const [text, setTextRaw] = useState(initial)
  const setText = (t: string) => {
    setTextRaw(t)
    onText?.(t)
  }
  const { files, ready, uploading, failed, choose, remove, clear, picker } = useAttachments(project)
  const send = () => {
    const t = text.trim()
    if (uploading) return void ((t || files.length) && hold())
    if (!t && !ready.length) return
    onSend(t, ready)
    setText("")
    clear()
  }
  const { hold } = useSendWhenAttached(uploading, failed, send)
  const ref = useRef<HTMLTextAreaElement>(null)
  useGrow(ref, text, { min: 2, max: 10, cols: 34 })
  // a pin dropped somewhere else moves the box: what's typed stays, and the caret goes back into it
  // (null: not yet, while the picture's Pen, Arrow or Box is drawing and its keys pick the next tool)
  useEffect(() => {
    if (focusKey === null) return
    const el = ref.current
    el?.focus()
    // the caret after what it opened holding
    el?.setSelectionRange?.(el.value.length, el.value.length)
  }, [focusKey])
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      send()
    } else if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    }
  }
  return (
    <div>
      <AttachedChips files={files} onRemove={remove} testid={`${testid}-files`} className="mb-1.5" />
      <div className="relative">
        <textarea
          ref={ref}
          data-testid={testid}
          aria-label={label}
          placeholder={placeholder}
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          className="block w-full resize-none rounded-md border border-line bg-ground/60 py-1.5 pr-8 pl-2 text-sm text-ink placeholder:text-ink-4 focus:border-line-strong focus:outline-none"
        />
        {attach && (
          <button
            type="button"
            aria-label="Attach a file"
            title="Attach a file"
            onMouseDown={(e) => e.preventDefault()}
            onClick={choose}
            className="absolute right-1 bottom-1 grid size-6 place-items-center rounded-md text-ink-4 hover:bg-hover hover:text-ink"
            data-testid={`${testid}-attach`}
          >
            <Paperclip className="size-3.5" />
          </button>
        )}
        {attach && picker(`${testid}-file`)}
      </div>
    </div>
  )
}

/** The composer for a pin just dropped (R1a, R1b): written beside it, posted with its place and moment. */
export function InlineComposer({ item, pin, onPost, onCancel, tools, chatTo, wait }: { /** a drawing tool is on: the caret waits until it's put down (P, A and B stay the bar's) */ wait?: boolean; item: Item; pin: Extract<Pin, { kind: "place" }>; /** (unused since 11-16: every comment goes to the agent) */ kind?: CommentKind; onKind?: (k: CommentKind) => void; onPost: (text: string, files: Attachment[]) => void; onCancel: () => void; /** the picture's mark tools (FP11a), on a frame that takes them */ tools?: ReactNode; /** a chat's picture: the words go to this agent (or the chat's, unnamed) at once */ chatTo?: string }) {
  const agent = chatTo === undefined ? authorOf(item, world) : undefined
  return (
    <Beside x={pin.x} y={pin.y} testid="inline-composer">
      <Box
        testid="inline-input"
        label="Write a comment"
        placeholder={chatTo !== undefined ? (chatTo ? `Tell ${chatTo} what you see here` : "What you see here") : agent ? `What should ${agent.name} change here?` : "Add a note here"}
        onSend={onPost}
        onCancel={onCancel}
        focusKey={wait ? null : `${pin.x},${pin.y}`}
        project={item.project}
        files={chatTo === undefined}
      />
      {tools && <div className="mt-1.5">{tools}</div>}
      <div className="mt-1.5 flex items-center gap-2">
        <span className="ml-auto text-2xs text-ink-4">{chatTo !== undefined ? "Enter to send · Esc" : "Enter to post · Esc"}</span>
      </div>
    </Beside>
  )
}

function Line({ note, project }: { note: Note; project: string }) {
  return (
    <>
      <span className="flex items-center gap-1.5">
        <Avatar author={note.author} size={16} />
        <span className="text-xs font-medium text-ink">{authorInfo(note.author).name}</span>
        <time className="text-2xs text-ink-4">{ago(note.when)}</time>
      </span>
      {note.text && <span className="mt-1 block text-sm whitespace-pre-line text-ink-2">{note.text}</span>}
      <CommentFiles files={note.files} project={project} small />
    </>
  )
}

/** A pin's thread on the picture (R1c): its words and replies; open, its Reply, Resolve, Edit and Send. */
export function PinThread({ item, c, at, open, onClose }: { item: Item; c: Comment; at?: { x: number; y: number }; open: boolean; onClose: () => void }) {
  const { addComment, resolveComment } = useStore()
  const agent = authorOf(item, world)
  const [replying, setReplying] = useState(false)
  const [editing, setEditing] = useState(false)
  const pin = at ?? (c.pin as Extract<Pin, { kind: "place" }>)
  const act = "flex h-6 items-center gap-1 rounded-md px-1.5 text-2xs text-ink-3 hover:bg-hover hover:text-ink"
  // open, its menu has what its buttons do; on a hover's glimpse, only what needs no thread open
  const acts = useCommentActs(item, c, agent, { reply: open ? () => setReplying(true) : undefined, resolved: onClose, edit: open ? () => setEditing(true) : undefined })
  // Esc closes an open thread first: it used to end Comment and leave the thread up, and the next Esc left the item
  // (a tester, 11-16: "can't exit out of a note"). Caught before the view's own keys; a box's Esc stays its own.
  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      e.preventDefault()
      onClose()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [open, onClose])
  return (
    <Beside x={pin.x} y={pin.y} testid="pin-thread">
      <div data-comment={c.id}>
        {open && (
          <button type="button" aria-label="Close" onClick={onClose} className="absolute top-2 right-2 text-ink-4 hover:text-ink" data-testid="pin-close">
            <Close className="size-3.5" />
          </button>
        )}
        <ObjectMenu surface="comment" acts={acts}>
          <Line note={editing ? { ...c, text: "" } : c} project={item.project} />
        </ObjectMenu>
        {editing && <EditWords item={item} c={c} onDone={() => setEditing(false)} testid="pin-words" />}
        <ReadAs item={item} c={c} edit={open} />
        {(c.replies ?? []).map((r) => (
          <div key={r.id} className="mt-2 ml-1.5 border-l border-line pl-2.5">
            <Line note={r} project={item.project} />
          </div>
        ))}
        {open && (
          <>
            {replying && (
              <div className="mt-2">
                <Box
                  testid="pin-reply-input"
                  label="Write a reply"
                  placeholder={`Reply to ${authorInfo(c.author).name}`}
                  project={item.project}
                  onSend={(t, files) => {
                    addComment(item.id, t, undefined, c.id, undefined, files)
                    setReplying(false)
                  }}
                  onCancel={() => setReplying(false)}
                />
              </div>
            )}
            <div className="mt-2 flex items-center gap-0.5">
              {!replying && (
                <button type="button" className={act} onClick={() => setReplying(true)} data-testid="pin-reply">
                  <Reply className="size-3" /> Reply
                </button>
              )}
              <button
                type="button"
                className={act}
                onClick={() => {
                  resolveComment(item.id, c.id, !c.resolved)
                  if (!c.resolved) onClose()
                }}
                data-testid="pin-resolve"
              >
                <Check className="size-3" /> {c.resolved ? "Reopen" : "Resolve"}
              </button>
              {!editing && <CommentDo item={item} c={c} agent={agent} act={act} onEdit={() => setEditing(true)} testid="pin" />}
              {agent && (c.sent || c.task) && (
                <span className="ml-auto">
                  <TaskBadge c={c} agent={agent} answer={c.sent ? item.notes.find((n) => n.id === c.sent)?.answeredBy : undefined} conn={item.connection} />
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </Beside>
  )
}

/** The send (R1e): the edits waiting for the item's agent, sent together as one round. Nothing when none wait. It
 *  stands on the stage, bottom right, as the view's one keycap (Shane 11-12: "the buttons shouldn't be primary blue ...
 *  keycaps white for primary ... we don't need a whole 'Send to Claude Code', maybe it's on the stage as a big can't
 *  miss button"): "Send" and how many wait as a badge (11-13), the agent named in its tooltip, Cmd/Ctrl+Enter from anywhere but a text box. */
export function SendEdits({ item }: { item: Item }) {
  const { byId, sendComments } = useStore()
  const live = byId.get(item.id) ?? item
  const agent = authorOf(live, world)
  const edits = waitingEdits(live, agent)
  const send = () => {
    sendComments(item.id, edits.map((c) => c.id))
    window.dispatchEvent(new CustomEvent(EDITS_SENT, { detail: { item: item.id, n: edits.length } }))
  }
  const latest = useRef(send)
  latest.current = send
  const ready = !!agent && edits.length > 0
  useEffect(() => {
    if (!ready) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [ready])
  if (!ready) return null
  const n = edits.length
  return (
    <div className="pointer-events-none absolute right-5 bottom-5 z-20 animate-in fade-in slide-in-from-bottom-2 duration-200">
      <Tip label={`Send ${n} ${n === 1 ? "edit" : "edits"} to ${agent.name}: one round, one new version`} side="top">
        <Button variant="primary" onClick={send} data-testid="bar-send-edits" aria-label={`Send ${n} ${n === 1 ? "edit" : "edits"} to ${agent.name}`} className="pointer-events-auto h-9 gap-2 px-3.5 text-sm">
          <Send className="size-4" />
          <span>Send</span>
          {/* how many edits wait, as a badge: the words "N edits" ran together in raea's window and read as broken
              (Shane 11-13: "can it just be Send with a number badge") */}
          <span className="tabular grid h-5 min-w-5 place-items-center rounded-full bg-ground/15 px-1.5 font-mono text-2xs leading-none" data-testid="bar-send-count" data-value={n}>
            {n}
          </span>
          <kbd className="font-mono text-2xs opacity-55">{osWords("⌘↵")}</kbd>
        </Button>
      </Tip>
    </div>
  )
}
