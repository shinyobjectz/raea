// A voice note sent in a chat (Shane 11-12's voice note, carried from the feed's old composer into the chat's box):
// its words go to the agent with one line saying they were heard, not typed, and where the recording is. The chat
// draws that turn as the note (ui/VoiceNote.tsx), played back over the waveform kept on the chat's thread.
import type { Thread } from "@/settings/store"
import type { VoiceNote } from "@/ui/voice"

const MARK = "(Said as a voice note and transcribed, so allow for a misheard word. Its recording: "

/** What the agent is sent for a note. */
export const voicePrompt = (n: VoiceNote) => `${n.text}\n\n${MARK}${n.path ?? `attachments/${n.name}`})`

/** A sent turn's words and its recording's file name, when it was a voice note. */
export function voiceOf(text: string): { words: string; name: string } | null {
  const i = text.lastIndexOf(`\n\n${MARK}`)
  if (i < 0) return null
  const path = text.slice(i + 2 + MARK.length).replace(/\)\s*$/, "")
  return { words: text.slice(0, i).trim(), name: path.split(/[\\/]/).pop() || path }
}

/** The thread with the note's length and waveform kept, for the chat to draw it again. */
export const keepVoice = (t: Thread, n: VoiceNote): Thread => ({
  ...t,
  voices: { ...t.voices, [n.name]: { duration: n.duration, peaks: n.peaks.map((p) => Math.round(p * 100) / 100) } },
})
