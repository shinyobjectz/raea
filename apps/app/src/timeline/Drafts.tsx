// What the kept drafts of compositions take, beside a composition's timeline, and clearing them by hand (raea
// docs/timeline.feature TL10e). The host keeps them under a size by itself (the least recently played go first);
// this is for seeing it and for starting clean.
import { useCallback, useEffect, useState } from "react"
import { osWords } from "@/lib/machine"

const ask = async <T,>(op: string): Promise<T | null> => {
  try {
    const r = await fetch("/host/make", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op }) })
    return r.ok ? ((await r.json()) as T) : null
  } catch {
    return null
  }
}

/** `rev` changes when a draft may have been drawn: the size is asked again. */
export function DraftsKept({ rev }: { rev: unknown }) {
  const [kept, setKept] = useState<{ bytes: number; count: number }>()
  useEffect(() => {
    let live = true
    void ask<{ bytes: number; count: number }>("drafts").then((k) => live && k && typeof k.bytes === "number" && setKept(k))
    return () => void (live = false)
  }, [rev])
  const clear = useCallback(() => void ask("drafts-clear").then(() => setKept({ bytes: 0, count: 0 })), [])
  if (!kept?.bytes) return null
  const size = kept.bytes >= 1 << 20 ? `${(kept.bytes / (1 << 20)).toFixed(kept.bytes >= 10 << 20 ? 0 : 1)} MB` : `${Math.max(1, Math.round(kept.bytes / 1024))} KB`
  return (
    <div className="flex justify-end pb-0.5">
      <button type="button" onClick={clear} title={osWords(`${kept.count} draft${kept.count === 1 ? "" : "s"} of edits kept to play again at once, ${size} on this Mac. raea clears the ones played longest ago by itself; click to clear them all now`)} className="h-5 rounded-sm px-1.5 text-2xs text-ink-4 hover:bg-hover hover:text-ink" data-testid="drafts-kept" data-bytes={kept.bytes} data-count={kept.count}>
        Drafts {size} · clear
      </button>
    </div>
  )
}
