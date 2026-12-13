// The frame every field in the kit sits in (kit.tsx), and how a field's error is read.
import type { ReactNode } from "react"
import { useFieldContext } from "./context"

export const control =
  "w-full rounded-md border border-line bg-side px-2.5 text-sm text-ink outline-none transition-colors duration-150 placeholder:text-ink-4 hover:border-line-strong focus:border-accent/60 aria-invalid:border-fail/70"

/** What a field's validators said, as words: zod's issues or plain strings. */
export function errorText(errors: unknown[]): string | undefined {
  const e = errors.find(Boolean)
  if (!e) return undefined
  return typeof e === "string" ? e : ((e as { message?: string }).message ?? String(e))
}

/** The current field's error, once the person has been there or tried to submit. */
export function useFieldError(): string | undefined {
  const field = useFieldContext<unknown>()
  const shown = field.state.meta.isTouched || field.form.state.submissionAttempts > 0
  return shown ? errorText(field.state.meta.errors) : undefined
}

/** The frame every field sits in: label (with "optional" when it is), the control, then its error or hint. */
export function Field({ label, hint, optional, id, children, aside }: { label: string; hint?: ReactNode; optional?: boolean; id?: string; children: ReactNode; aside?: ReactNode }) {
  const error = useFieldError()
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline gap-2">
        <label htmlFor={id} className="text-xs text-ink-2">
          {label}
        </label>
        {optional && <span className="text-2xs text-ink-4">optional</span>}
        {aside && <span className="ml-auto">{aside}</span>}
      </div>
      {children}
      {error ? (
        <p role="alert" className="text-2xs text-fail" data-testid="field-error">
          {error}
        </p>
      ) : hint ? (
        <p className="text-2xs leading-4 text-ink-4">{hint}</p>
      ) : null}
    </div>
  )
}

