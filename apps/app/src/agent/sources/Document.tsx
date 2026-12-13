// A document in a dialog, Write and Preview (Markdown, as an agent reads it), saved with Save or Cmd/Ctrl+Enter; Escape
// with unsaved words asks first rather than losing them. Read-only, it shows a skill's SKILL.md (Sources.tsx).
import { Dialog } from "radix-ui"
import { useEffect, useState } from "react"
import DocIcon from "~icons/solar/document-text-linear"
import { MessageResponse } from "@/components/ai-elements/message"
import { Button, Segmented } from "@/ui/primitives"
import { osWords } from "@/lib/machine"

/** How long a text is, in words and lines. */
function measure(text: string): { words: number; lines: number } {
  const t = text.trim()
  return { words: t ? t.split(/\s+/).length : 0, lines: t ? t.split(/\r?\n/).length : 0 }
}

const count = (t: string) => {
  const m = measure(t)
  return `${m.words} ${m.words === 1 ? "word" : "words"} · ${m.lines} ${m.lines === 1 ? "line" : "lines"}`
}

export function DocumentDialog({
  open,
  onOpenChange,
  title,
  text,
  onSave,
  placeholder,
  loading,
  testId,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  text: string
  /** without it the document is read only */
  onSave?: (t: string) => void
  placeholder?: string
  /** read only, still on its way (a skill being read) */
  loading?: boolean
  testId: string
}) {
  const [draft, setDraft] = useState(text)
  const [tab, setTab] = useState<"write" | "preview">(onSave ? "write" : "preview")
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (open) (setDraft(text), setTab(onSave ? "write" : "preview"), setAsking(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- from the text each time it opens
  }, [open])
  const dirty = !!onSave && draft !== text
  // read only, it's the text as it comes (a skill arrives after the dialog opens); written, the person's draft
  const body = onSave ? draft : text
  const save = () => (onSave && dirty && onSave(draft), onOpenChange(false))
  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o || !dirty ? onOpenChange(o) : setAsking(true))}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => dirty && (e.preventDefault(), setAsking(true))}
          className="fixed inset-x-0 top-[6vh] z-50 mx-auto flex h-[84vh] w-[min(880px,calc(100vw-32px))] flex-col rounded-xl border border-line-strong bg-overlay shadow-[0_24px_64px_-24px_rgb(0_0_0/0.8)]"
          data-testid={testId}
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3">
            <DocIcon className="size-4 shrink-0 text-ink-3" />
            <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-medium">{title}</Dialog.Title>
            <span className="tabular shrink-0 text-2xs text-ink-4" data-testid={`${testId}-count`}>
              {loading ? "" : count(body)}
            </span>
            {onSave && (
              <Segmented
                label="Write or preview"
                value={tab}
                options={[
                  { value: "write", label: "Write" },
                  { value: "preview", label: "Preview" },
                ]}
                onChange={setTab}
                testid={`${testId}-tab`}
              />
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            {tab === "write" ? (
              <textarea
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && (e.preventDefault(), save())}
                placeholder={placeholder ?? "Write it here. Markdown reads as the agents read it: # headings, - lists, **bold**."}
                aria-label={title}
                spellCheck
                className="size-full resize-none bg-transparent px-6 py-5 text-sm leading-6 text-ink outline-none placeholder:text-ink-4"
                data-testid={`${testId}-text`}
              />
            ) : (
              <div className="size-full overflow-y-auto px-6 py-5 text-sm leading-6 text-ink-2" data-testid={`${testId}-preview`}>
                {loading ? <p className="text-ink-4">Reading it…</p> : body.trim() ? <MessageResponse>{body}</MessageResponse> : <p className="text-ink-4">Nothing written yet.</p>}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
            {asking ? (
              <>
                <span className="mr-auto text-xs text-ink-2" role="alert">
                  Close without saving these changes?
                </span>
                <Button onClick={() => setAsking(false)}>Keep writing</Button>
                <Button onClick={() => onOpenChange(false)} data-testid={`${testId}-discard`}>
                  Discard
                </Button>
                <Button variant="primary" onClick={save}>
                  Save
                </Button>
              </>
            ) : onSave ? (
              <>
                <span className="mr-auto text-2xs text-ink-4">{osWords("⌘Enter")} saves</span>
                <Button onClick={() => (dirty ? setAsking(true) : onOpenChange(false))}>Cancel</Button>
                <Button variant="primary" onClick={save} disabled={!dirty} data-testid={`${testId}-save`}>
                  Save
                </Button>
              </>
            ) : (
              <Button onClick={() => onOpenChange(false)}>Close</Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** The document on the page: its first lines (a click opens it), how long it is, and Edit. */
