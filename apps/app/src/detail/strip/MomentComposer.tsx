// A comment written on the timeline itself (Shane 11-12: "when I comment on something specifically, like a scene or a
// point, make sure I can leave comments in a comment window popup, not only in the comment panel"). A right-click's
// Comment at…, Comment on scene…, Comment on "words", the scene button, the Comment tool on the strip and a box dragged on its
// Spectrogram lane (FP11c: the card then names the sound's span and pitch band) all open
// this card over the strip at their moment: what it's on as its title (the time, the scene's span, the words quoted
// into the box), the box that grows as it's written, and Edit or Note when an agent made the item. Enter posts it with
// its moment (a scene's carries its span), Esc or a press outside an empty card closes it.
import { useEffect, useRef } from "react"
import Clock from "~icons/solar/clock-circle-linear"
import Close from "~icons/solar/close-circle-linear"
import ScenesIcon from "~icons/solar/clapperboard-linear"
import SoundIcon from "~icons/solar/soundwave-square-linear"
import { timecode } from "@/lib/format"
import { world } from "@/model/data"
import { authorOf } from "@/model/rules"
import type { Attachment, CommentKind, Item } from "@/model/types"
import { bandLabel, type SoundBox } from "../marks"
import { Box } from "../blocks/Inline"

/** what a timeline comment is on: a moment, a scene's span, and the words under the pointer */
export interface Moment {
  t: number
  scene?: { n: number; from: number; to: number }
  quote?: string
  /** a box drawn on the sound's spectrogram (FP11c): its span and pitch band */
  sound?: SoundBox
}

/** the card's width, for keeping it over the strip */
export const CARD = 288

export function MomentComposer({ item, at, left, onPost, onClose }: { item: Item; at: Moment; left: number; onPost: (text: string, files: Attachment[], kind: CommentKind) => void; onClose: () => void }) {
  const agent = authorOf(item, world)
  const card = useRef<HTMLDivElement>(null)
  const typed = useRef(!!at.quote)
  // a press outside closes the card while nothing is written in it; what's written is never lost to a stray click
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!typed.current && card.current && !card.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener("pointerdown", away, true)
    return () => document.removeEventListener("pointerdown", away, true)
  }, [onClose])
  // opened from the strip's menu, the menu gives the focus back to the strip as it closes, which can come after the
  // card's box took it (it does since a seek renders only what shows the time): the caret goes back into the box once
  // the menu has gone, unless the person has put it somewhere themselves
  useEffect(() => {
    let frames = 0
    let id = requestAnimationFrame(function again() {
      const box = card.current?.querySelector<HTMLTextAreaElement>("textarea")
      const held = document.activeElement
      if (box && held !== box && (!held || held === document.body || held.getAttribute("role") === "slider")) box.focus()
      if (++frames < 4) id = requestAnimationFrame(again)
    })
    return () => cancelAnimationFrame(id)
  }, [])
  const s = at.scene
  const sound = at.sound
  return (
    <div
      ref={card}
      role="dialog"
      aria-label={sound ? `Comment on the sound from ${timecode(sound.from, true)} to ${timecode(sound.to, true)}` : s ? `Comment on scene ${s.n}` : `Comment at ${timecode(at.t, true)}`}
      data-testid="moment-composer"
      data-t={at.t}
      // the strip under it seeks on a press and steps on the arrow keys: neither reaches it from here
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      className="absolute z-30 animate-in fade-in slide-in-from-bottom-1 duration-150 rounded-xl border border-line-strong bg-raised/95 p-2.5 shadow-[var(--shadow-pop,0_16px_48px_-12px_rgb(0_0_0/0.7))] backdrop-blur"
      // over the transport row too, so play and the time stay in sight while it is written
      style={{ left, width: CARD, bottom: "calc(100% + 2.75rem)" }}
    >
      <div className={`mb-2 flex gap-1.5 text-xs ${sound ? "items-start" : "items-center"}`}>
        {sound ? <SoundIcon className="size-3.5 text-ink-3" /> : s ? <ScenesIcon className="size-3.5 text-ink-3" /> : <Clock className="size-3.5 text-ink-3" />}
        <span className="font-medium text-ink">{sound ? "Sound" : s ? `Scene ${s.n}` : "At"}</span>
        <span className="tabular truncate font-mono text-2xs text-ink-3" data-testid="moment-where">
          {sound ? `${timecode(sound.from, true)} to ${timecode(sound.to, true)}` : s ? `${timecode(s.from, true)} to ${timecode(s.to, true)}` : timecode(at.t, true)}
          {sound && <span className="block text-ink-4">{bandLabel(sound.band)}</span>}
        </span>
        <button type="button" aria-label="Close" onClick={onClose} className="ml-auto grid size-5 place-items-center rounded-sm text-ink-4 hover:bg-hover hover:text-ink" data-testid="moment-close">
          <Close className="size-3.5" />
        </button>
      </div>
      <Box
        testid="moment-input"
        label="Write a comment"
        placeholder={agent ? `What should ${agent.name} change ${sound ? "in this sound" : s ? "in this scene" : "here"}?` : sound ? "A note on this sound" : s ? "A note on this scene" : "A note at this moment"}
        initial={at.quote ? `“${at.quote}” ` : ""}
        onText={(t) => (typed.current = !!t.trim())}
        onSend={(text, files) => onPost(text, files, agent ? "edit" : "note")}
        onCancel={onClose}
        focusKey={`${at.t}:${s?.n ?? ""}:${sound?.band.join() ?? ""}`}
        project={item.project}
      />
      <div className="mt-1.5 flex items-center gap-2">
        <span className="ml-auto text-2xs text-ink-4">Enter to post · Esc</span>
      </div>
    </div>
  )
}
