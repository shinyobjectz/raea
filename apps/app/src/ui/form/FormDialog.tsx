// The one shell every form dialog uses: a title, one line saying what the thing is, the form, and a footer with
// Cancel and the form's single primary action. Enter submits (Shift+Enter is a new line in a text area), Esc
// cancels. A submit that throws shows its words above the footer instead of closing.
import { Dialog } from "radix-ui"
import type { FormEvent, ReactNode } from "react"
import { Button } from "@/ui/primitives"

export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  error,
  footer,
  children,
  testId,
}: {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  /** one line: what this makes */
  description: string
  onSubmit: () => void
  /** what went wrong on the last submit */
  error?: string
  /** the primary action (the form's <form.Submit>) */
  footer: ReactNode
  children: ReactNode
  testId?: string
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onSubmit()
  }
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-[12vh] z-50 mx-auto flex max-h-[calc(88vh-16px)] w-[min(500px,calc(100vw-32px))] flex-col rounded-xl border border-line-strong bg-overlay shadow-[0_24px_64px_-24px_rgb(0_0_0/0.8)]"
          data-testid={testId}
          // centred by margins, not a transform: a transform would move where its fixed popovers (a mark's picker) land.
          // No taller than the window: the fields scroll and the footer stays on screen (an open emoji picker in Edit
          // project put Save below a short window's edge, where it couldn't be clicked)
        >
          <form
            className="flex min-h-0 flex-1 flex-col"
            onSubmit={submit}
            onKeyDown={(e) => {
              // Enter sends from a single-line field; a text area keeps Enter for itself only with Shift
              const t = e.target as HTMLElement
              if (e.key !== "Enter" || e.shiftKey || e.defaultPrevented) return
              // a part that uses Enter itself (the emoji search picks the highlighted emoji) says so
              if (t.tagName === "BUTTON" || t.closest("[data-enter-own]")) return
              if (t.tagName === "TEXTAREA" || t.tagName === "INPUT") submit(e)
            }}
          >
            <div className="px-5 pt-5">
              <Dialog.Title className="text-sm font-medium">{title}</Dialog.Title>
              <p className="mt-1 text-xs text-ink-3">{description}</p>
            </div>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">{children}</div>
            {error && (
              <p role="alert" className="mx-5 mb-4 rounded-md border border-fail/40 bg-fail-soft px-3 py-2 text-xs text-fail" data-testid="form-error">
                {error}
              </p>
            )}
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
              <Button onClick={() => onOpenChange(false)}>Cancel</Button>
              {footer}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
