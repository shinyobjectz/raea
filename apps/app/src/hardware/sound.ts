// Whether the interface sounds (docs/hardware.feature HW4a): Settings › General › Interface sounds, on unless turned
// off. <Hardware> keeps this in step with the setting; every control plays through `sound`, so one switch silences all
// of them at once, and nothing else (a film's, a game's or a sound item's audio never comes through here).
import { fireVoice, type Voice } from "./voices"

export type { Voice }

let on = true

export function setSounds(next: boolean) {
  on = next
}

/** Plays one of the kit's voices now, unless interface sounds are off. */
export function sound(v: Voice) {
  if (on) fireVoice(v)
}

/** A step of a knob, a fader or a selector ticks, but a drag across many steps in one frame ticks once. */
let lastTick = 0
export function tick() {
  const now = performance.now()
  if (now - lastTick < 28) return
  lastTick = now
  sound("tick")
}
