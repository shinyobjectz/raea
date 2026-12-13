// A sitting (docs/editing.feature, E1): edits are saved as they're made, with no confirm step. The first change
// starts the next version beside the one open (NAME-vN.tsx); every change after re-writes that same file with the
// whole edit so far, so undo and redo are just the next write. Done renders it at full quality and posts it once;
// Discard takes the file back. Leaving with changes is Done.
import { useCallback, useEffect, useRef, useState } from "react"
import type { HandEdit } from "@/agent/edit"

export type SittingStatus = "clean" | "saving" | "saved" | "finishing" | "error"
export interface Sitting {
  /** the version file this sitting writes, once it has started one */
  working: string | null
  status: SittingStatus
  error?: string
  /** renders the version and posts it; resolves true once it's posted (or there was nothing to post) */
  done: () => Promise<boolean>
  /** takes the version back */
  discard: () => Promise<void>
}

const post = async <T>(body: Record<string, unknown>): Promise<T> => {
  const r = await fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error((await r.text()) || `the host answered ${r.status}`)
  return (await r.json()) as T
}

/** `version`: the version file's name as the page shows it, "promo-v4.tsx" → 4. */
export const versionOf = (file: string | null) => (file ? Number(file.match(/-v(\d+)\.tsx$/)?.[1] ?? 1) : null)

export function useSitting(source: string | undefined, pending: HandEdit | null, finish: (e: HandEdit) => Promise<unknown>): Sitting {
  const [working, setWorking] = useState<string | null>(null)
  const [status, setStatus] = useState<SittingStatus>("clean")
  const [error, setError] = useState<string>()
  // the writes go one after another: the second needs the file the first one made
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const file = useRef<string | null>(null)
  const latest = useRef({ pending, finish, source })
  latest.current = { pending, finish, source }
  const key = source ? JSON.stringify(pending) : ""

  useEffect(() => {
    if (!source || (!pending && !file.current)) return
    setStatus("saving")
    let live = true
    const t = setTimeout(() => {
      chain.current = chain.current
        .catch(() => undefined)
        .then(async () => {
          // back to no change: the version holds the base as it was until Done or Discard decides
          const { tsx } = await post<{ tsx: string }>({ op: "write", tsx: source, ...pending, ...(file.current ? { into: file.current } : {}) })
          file.current = tsx
          setWorking(tsx)
          if (live) {
            setStatus("saved")
            setError(undefined)
          }
        })
        .catch((e: Error) => {
          if (!live) return
          setStatus("error")
          setError(e.message)
        })
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const reset = () => {
    file.current = null
    setWorking(null)
    setStatus("clean")
    setError(undefined)
  }

  const discard = useCallback(async () => {
    await chain.current.catch(() => undefined)
    const f = file.current
    const src = latest.current.source
    if (f && src) await post({ op: "discard", tsx: src, into: f }).catch((e: Error) => setError(e.message))
    reset()
  }, [])

  const done = useCallback(async () => {
    await chain.current.catch(() => undefined)
    const { pending, finish } = latest.current
    const f = file.current
    if (!f) return true
    if (!pending) {
      await discard()
      return true
    }
    setStatus("finishing")
    try {
      await finish({ ...pending, into: f })
      reset()
      return true
    } catch (e) {
      setStatus("error")
      setError((e as Error).message)
      return false
    }
  }, [discard])

  // leaving with changes keeps them: the version is finished as Done would; with none, it's taken back
  useEffect(
    () => () => {
      if (!file.current) return
      if (latest.current.pending) void done()
      else void discard()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  return { working, status, error, done, discard }
}
