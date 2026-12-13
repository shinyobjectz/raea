// A text clip's "read aloud" in its row (raea docs/timeline.feature TL7j, CapCut's text to speech): its words made
// into a voice on the host and laid on a sound track from where the text starts. While it is being made the button
// says so; what goes wrong is said beside it.
import { useState } from "react"
import { cn } from "@/lib/cn"
import type { Clip } from "./sdk"

export function ReadAloud({ clip, onRead }: { clip: Clip; onRead: (clip: Clip) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string>()
  // a text clip's words are its name
  const words = (clip.name ?? "").trim()
  const read = async () => {
    setBusy(true)
    setWrong(undefined)
    try {
      await onRead(clip)
    } catch (e) {
      setWrong((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => void read()}
        disabled={busy || !words}
        title={words ? "Read its words aloud: a voice of them on a sound track, from where the text starts" : "It has no words to read"}
        className={cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-40", busy && "animate-pulse")}
        data-testid="read-aloud"
        data-state={busy ? "reading" : undefined}
      >
        {busy ? "reading…" : "read aloud"}
      </button>
      {wrong && (
        <span className="text-2xs text-fail" data-testid="read-aloud-error">
          {wrong}
        </span>
      )}
    </span>
  )
}
