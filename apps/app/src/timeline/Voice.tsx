// A sound clip's noise reduction and voice changer in its row (raea docs/timeline.feature TL8d, CapCut's Reduce noise
// and Voice changer): a copy of its own sound made on the host, which the clip then plays. Both off, it plays its own
// sound again. While a copy is being made the row says so; what goes wrong is said beside it.
import { useState } from "react"
import { cn } from "@/lib/cn"
import type { Clip } from "./sdk"
import { VOICES } from "./voices"

export interface VoiceWant {
  denoise: boolean
  /** one of VOICES' kinds, or "" for its own */
  voice: string
}

export function VoiceControls({ clip, onVoice }: { clip: Clip; onVoice: (clip: Clip, want: VoiceWant) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [wrong, setWrong] = useState<string>()
  // the menu is made again after each try: raea's window keeps a picked option shown when the clip's voice didn't
  // change (a try that failed), where a browser puts the clip's back
  const [tries, setTries] = useState(0)
  const denoise = clip.props?.denoise === true
  const voice = typeof clip.props?.voice === "string" ? clip.props.voice : ""
  const change = async (want: VoiceWant) => {
    setBusy(true)
    setWrong(undefined)
    try {
      await onVoice(clip, want)
    } catch (e) {
      setWrong((e as Error).message)
    } finally {
      setBusy(false)
      setTries((n) => n + 1)
    }
  }
  return (
    <span className="flex items-center gap-1" data-testid="voice" data-state={busy ? "working" : undefined}>
      <button
        type="button"
        onClick={() => void change({ denoise: !denoise, voice })}
        disabled={busy}
        aria-pressed={denoise}
        title="Reduce noise: turn a steady hiss or hum down, the voice kept"
        className={cn("rounded-sm px-1 text-2xs text-ink-3 hover:bg-hover hover:text-ink disabled:opacity-40", denoise && "bg-selected text-ink", busy && "animate-pulse")}
        data-testid="voice-denoise"
      >
        reduce noise
      </button>
      <select
        key={tries}
        value={voice}
        disabled={busy}
        onChange={(e) => void change({ denoise, voice: e.target.value })}
        aria-label="voice changer"
        title="Voice changer"
        className={cn("h-5 rounded-sm bg-raised px-1 text-2xs text-ink outline-none focus:ring-1 focus:ring-accent disabled:opacity-40", voice && "ring-1 ring-accent/60")}
        data-testid="voice-kind"
      >
        <option value="">own voice</option>
        {VOICES.map((v) => (
          <option key={v.kind} value={v.kind} title={v.says}>
            {v.title}
          </option>
        ))}
      </select>
      {busy && <span className="text-2xs text-ink-4">working…</span>}
      {wrong && (
        <span className="text-2xs text-fail" data-testid="voice-error">
          {wrong}
        </span>
      )}
    </span>
  )
}
