import { describe, expect, it } from "vitest"
import type { Thread } from "@/settings/store"
import { keepVoice, voiceOf, voicePrompt } from "./voiceNote"

const note = { text: "Share the A/B test with the team", name: "voice-2026-11-15T09-00-00.wav", duration: 3.4, peaks: [0.123, 0.5, 0.987], path: "/Users/me/raea/p/attachments/voice-2026-11-15T09-00-00.wav" }

describe("a voice note in a chat", () => {
  it("is sent as its words, with a line for the agent, and read back as words and its file", () => {
    const sent = voicePrompt(note)
    expect(sent.startsWith(note.text)).toBe(true)
    expect(sent).toContain("allow for a misheard word")
    expect(voiceOf(sent)).toEqual({ words: note.text, name: note.name })
  })
  it("names its file under attachments/ when the page recorded it", () => {
    const { path: _, ...paged } = note
    expect(voicePrompt(paged)).toContain(`attachments/${note.name})`)
    expect(voiceOf(voicePrompt(paged))?.name).toBe(note.name)
  })
  it("leaves a typed turn alone, even one that mentions a voice note", () => {
    expect(voiceOf("Said as a voice note? no, typed")).toBeNull()
  })
  it("keeps its length and waveform on the thread, rounded", () => {
    const t: Thread = { workspace: "w", agent: "a", project: "p", created: "2026-11-15" }
    expect(keepVoice(t, note).voices?.[note.name]).toEqual({ duration: 3.4, peaks: [0.12, 0.5, 0.99] })
  })
})
