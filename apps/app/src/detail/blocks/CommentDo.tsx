import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import Send from "~icons/solar/plain-linear"
import EditIcon from "~icons/solar/pen-2-linear"
import type { Agent, Comment, Item } from "@/model/types"
import { useStore } from "@/store"

/** Every comment the person writes reaches the item's agent: with the next send, or now with its own Send (Shane
 *  11-16: "anytime i make a comment in any view that allows comments being able to send that to the agent ... anything
 *  i comment should at least be read when i batch changes over to the agent"). The Edit/Note switch that stood here
 *  read as "edit this comment" to a tester and did nothing she could see, so it went; Edit now edits the words. */
export const canEdit = (c: Comment) => c.author.kind === "person" && !c.review && !c.sent && !c.task && !c.resolved

/** A comment's own buttons beside Reply and Resolve: Edit its words, and Send it to the agent now. */
export function CommentDo({ item, c, agent, act, onEdit, testid }: { item: Item; c: Comment; agent?: Agent; act: string; onEdit: () => void; testid: string }) {
  const { sendComment } = useStore()
  const unsent = !!agent && !c.sent && !c.task && !c.resolved
  return (
    <>
      {canEdit(c) && (
        <button type="button" className={act} onClick={onEdit} data-testid={`${testid}-edit`}>
          <EditIcon className="size-3" /> Edit
        </button>
      )}
      {unsent && (
        <button type="button" className={act} onClick={() => sendComment(item.id, c.id)} title={`Send to ${agent.name} now, not waiting for the batch`} data-testid={`${testid}-send`}>
          <Send className="size-3" /> Send
        </button>
      )}
    </>
  )
}

/** The words, open to change: Enter keeps them, Esc leaves them as they were. */
export function EditWords({ item, c, onDone, testid }: { item: Item; c: Comment; onDone: () => void; testid: string }) {
  const { editComment } = useStore()
  const [text, setText] = useState(c.text)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    el?.focus()
    el?.setSelectionRange?.(el.value.length, el.value.length)
  }, [])
  const keep = () => {
    const t = text.trim()
    if (t && t !== c.text) editComment(item.id, c.id, t)
    onDone()
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      keep()
    } else if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      onDone()
    }
  }
  return (
    <div className="mt-1.5" data-testid={testid}>
      <textarea
        ref={ref}
        aria-label="Edit the comment"
        value={text}
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        className="block w-full resize-none rounded-md border border-line bg-ground/60 px-2 py-1.5 text-sm text-ink focus:border-line-strong focus:outline-none"
        data-testid={`${testid}-input`}
      />
      <span className="mt-1 block text-right text-2xs text-ink-4">Enter to keep · Esc</span>
    </div>
  )
}
