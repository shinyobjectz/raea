import { useCallback, useEffect, useState } from "react"
import CheckIcon from "~icons/solar/check-circle-linear"
import { cn } from "@/lib/cn"
import { Button } from "@/ui/primitives"
import { at, planRequired, share, type FullLink, type Link, type ReviewComment } from "./api"

// What reviewers said on a link's page, in the Share panel: newest thread first, each with its moment and version, so
// the person can answer one (shown on the page as the owner) or mark it done without leaving raea (review.feature R4c).

const SHOWN = 4

export function LinkComments({ link }: { link: Link }) {
  const [full, setFull] = useState<FullLink>()
  const [all, setAll] = useState(false)
  const [replying, setReplying] = useState<string>()
  const [error, setError] = useState<string>()
  const load = useCallback(
    () =>
      void share<FullLink>("link", { id: link.id }).then(
        (r) => !planRequired(r) && setFull(r),
        (e: Error) => setError(e.message),
      ),
    [link.id],
  )
  useEffect(load, [load, link.comments_count])

  if (error) return <p className="text-2xs leading-4 text-ink-4">Couldn't load the comments: {error}</p>
  if (!full) return link.comments_count ? <div className="h-10 rounded-md bg-hover/50" aria-busy="true" aria-label="Loading comments" /> : null
  const threads = full.comments.filter((c) => !c.parent).sort((a, b) => b.created_at - a.created_at)
  if (!threads.length)
    return (
      <p className="text-2xs leading-4 text-ink-4" data-testid="share-no-comments">
        No comments yet. Reviewers click the picture where something should change; their notes show up here.
      </p>
    )
  const replies = (id: string) => full.comments.filter((c) => c.parent === id).sort((a, b) => a.created_at - b.created_at)
  const resolve = (c: ReviewComment) =>
    void share("resolve", { id: link.id, comment: c.id, resolved: !c.resolved }).then(load, (e: Error) => setError(e.message))

  return (
    <section className="flex flex-col gap-1" data-testid="share-comments">
      <h4 className="text-2xs font-medium text-ink-4">Comments</h4>
      <ol className="flex max-h-64 flex-col overflow-y-auto">
        {(all ? threads : threads.slice(0, SHOWN)).map((c) => (
          <li key={c.id} className="border-t border-line py-2 first:border-t-0" data-testid={`share-comment-${c.id}`}>
            <Comment c={c} versions={full.versions_count} onResolve={() => resolve(c)} />
            {replies(c.id).map((r) => (
              <div key={r.id} className="mt-1.5 ml-3 border-l border-line pl-2.5">
                <Comment c={r} versions={full.versions_count} />
              </div>
            ))}
            {replying === c.id ? (
              <Reply link={link} parent={c} onDone={(sent) => (setReplying(undefined), sent && load())} />
            ) : (
              <button type="button" onClick={() => setReplying(c.id)} className="mt-1 text-2xs text-ink-4 hover:text-ink-2" data-testid={`share-reply-${c.id}`}>
                Reply
              </button>
            )}
          </li>
        ))}
      </ol>
      {threads.length > SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="self-start text-2xs text-ink-3 hover:text-ink">
          {all ? "Show fewer" : `Show all ${threads.length}`}
        </button>
      )}
    </section>
  )
}

function Comment({ c, versions, onResolve }: { c: ReviewComment; versions: number; onResolve?: () => void }) {
  return (
    <div className={cn("flex items-start gap-2", c.resolved && "opacity-55")}>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5 text-2xs">
          <span className="truncate font-medium text-ink-2">{c.guest ? c.name : "You"}</span>
          {c.t !== null && <span className="tabular font-mono text-ink-4">{at(c.t)}</span>}
          {versions > 1 && <span className="text-ink-4">v{c.version}</span>}
        </div>
        <p className="mt-0.5 text-2xs leading-4 break-words whitespace-pre-wrap text-ink-2">{c.body}</p>
      </div>
      {onResolve && (
        <button
          type="button"
          onClick={onResolve}
          aria-pressed={c.resolved}
          aria-label={c.resolved ? "Open again" : "Mark done"}
          title={c.resolved ? "Open again" : "Mark done"}
          className={cn("grid size-6 shrink-0 place-items-center rounded-md hover:bg-hover [&_svg]:size-3.5", c.resolved ? "text-pass" : "text-ink-4")}
          data-testid={`share-resolve-${c.id}`}
        >
          <CheckIcon />
        </button>
      )}
    </div>
  )
}

function Reply({ link, parent, onDone }: { link: Link; parent: ReviewComment; onDone: (sent: boolean) => void }) {
  const [body, setBody] = useState("")
  const [error, setError] = useState<string>()
  const [sending, setSending] = useState(false)
  const send = () => {
    if (!body.trim()) return
    setSending(true)
    share("reply", { id: link.id, body: body.trim(), parent: parent.id, version: parent.version })
      .then(() => onDone(true), (e: Error) => setError(e.message))
      .finally(() => setSending(false))
  }
  return (
    <div className="mt-1.5 flex flex-col gap-1.5">
      <textarea
        autoFocus
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), send())
          if (e.key === "Escape") (e.stopPropagation(), onDone(false))
        }}
        rows={2}
        maxLength={4000}
        placeholder={`Answer ${parent.guest ? parent.name : "yourself"}`}
        aria-label="Reply"
        className="resize-none rounded-md border border-line-strong bg-raised px-2 py-1.5 text-2xs leading-4 text-ink outline-none placeholder:text-ink-4 focus:border-accent/60"
        data-testid="share-reply-body"
      />
      {error && <p className="text-2xs text-fail">{error}</p>}
      <div className="flex justify-end gap-1.5">
        <Button className="h-6 px-2 text-2xs" onClick={() => onDone(false)}>
          Cancel
        </Button>
        <Button variant="primary" className="h-6 px-2 text-2xs" onClick={send} disabled={sending || !body.trim()} data-testid="share-reply-send">
          Reply
        </Button>
      </div>
    </div>
  )
}
