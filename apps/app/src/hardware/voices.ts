// The kit's voices (docs/hardware.feature HW1a): each kind of touch as raea/tone instruments on the `ui` bus, never an
// audio file. Made once, here at the top level, as a composition makes its instruments; a voice only triggers them.
// This module imports nothing of the app's and raea/tone as a composition does, so a composition plays the voices too:
// bench/kit-voices.sh bounces them with raea to audition and measure (HW1b asks for -18 dB or under; the loudest, the
// primary key, peaks at -22 dB). Each voice's line is `name: (t) => ...`: the bench reads the names from it.
import * as Tone from "raea/tone"

export type Voice = "down" | "up" | "primary" | "primaryUp" | "latch" | "unlatch" | "tick" | "blip" | "pop" | "close" | "key" | "space" | "enter" | "done" | "warn" | "error"

// the kit's own level and tone: everything goes through one fader and a gentle top cut, so no click is harsh
const kit = new Tone.Volume(-4).connect(Tone.buses.ui)
const warm = new Tone.Filter(9000, "lowpass").connect(kit)

/** a short burst of noise, coloured by a filter: the click in every key, the tick of a detent */
function click(freq: number, type: "bandpass" | "highpass", decay: number, volume: number, q = 1.2) {
  const f = new Tone.Filter({ frequency: freq, type, Q: q }).connect(warm)
  const n = new Tone.NoiseSynth({ noise: { type: "white" }, envelope: { attack: 0.0005, decay, sustain: 0, release: 0.004 }, volume }).connect(f)
  return Tone.vary(n, { pitch: 0, volume: 1.5 })
}

/** a body that falls in pitch: the thock under a key, a popup's pop */
function body(decay: number, octaves: number, volume: number, pitchDecay = 0.008) {
  const m = new Tone.MembraneSynth({ pitchDecay, octaves, oscillator: { type: "sine" }, envelope: { attack: 0.0005, decay, sustain: 0, release: 0.02 }, volume }).connect(warm)
  return Tone.vary(m, { pitch: 0.35, volume: 1 })
}

/** a tone that rings a little: a screen's blip, an outcome's chime */
function bell(type: "sine" | "square" | "triangle", decay: number, volume: number) {
  const s = new Tone.Synth({ oscillator: { type }, envelope: { attack: 0.002, decay, sustain: 0, release: 0.03 }, volume }).connect(warm)
  return Tone.vary(s, { pitch: 0.08, volume: 1 })
}

const keyClick = click(2600, "bandpass", 0.012, -27)
const keyBody = body(0.045, 2, -21)
const capClick = click(3800, "highpass", 0.007, -31)
const capBody = body(0.02, 1, -33)
const deepClick = click(1700, "bandpass", 0.016, -26)
const deepBody = body(0.07, 2.5, -19)
const catchClick = click(3200, "bandpass", 0.006, -28, 2)
const detent = click(4600, "bandpass", 0.004, -29, 2.5)
const detentBody = body(0.008, 0.5, -35)
const piezo = bell("square", 0.028, -38)
const popBody = body(0.06, 3, -27, 0.02)
const puff = click(1100, "bandpass", 0.03, -33, 0.7)
const typeClick = click(3300, "bandpass", 0.006, -32, 1.6)
const typeBody = body(0.014, 1, -33)
const heavyBody = body(0.03, 1.5, -28)
const chime = bell("sine", 0.28, -30)
const buzz = bell("triangle", 0.12, -31)

/** Each voice, from `t` (seconds). */
export const VOICES: Record<Voice, (t: number) => void> = {
  // a key going down thocks, and comes up with a lighter click
  down: (t) => (keyBody.triggerAttackRelease(185, 0.05, t), keyClick.triggerAttackRelease(0.012, t)),
  up: (t) => (capClick.triggerAttackRelease(0.007, t), capBody.triggerAttackRelease(330, 0.02, t)),
  // the primary key is bigger: deeper, a longer body
  primary: (t) => (deepBody.triggerAttackRelease(118, 0.08, t), deepClick.triggerAttackRelease(0.016, t)),
  primaryUp: (t) => (capClick.triggerAttackRelease(0.007, t), capBody.triggerAttackRelease(240, 0.02, t)),
  // a latch catches going down (a click, then its catch), and springs going up (two light clicks)
  latch: (t) => (keyBody.triggerAttackRelease(170, 0.05, t), keyClick.triggerAttackRelease(0.012, t), catchClick.triggerAttackRelease(0.006, t + 0.018)),
  unlatch: (t) => (capClick.triggerAttackRelease(0.007, t), catchClick.triggerAttackRelease(0.006, t + 0.011, 0.6)),
  // a detent: a knob's step, a switch's position, a fader's notch
  tick: (t) => (detent.triggerAttackRelease(0.004, t), detentBody.triggerAttackRelease(900, 0.008, t)),
  // anything on a screen
  blip: (t) => void piezo.triggerAttackRelease(2400, 0.03, t),
  // a popup opens with a soft pop, and closes with a lower one
  pop: (t) => (popBody.triggerAttackRelease(260, 0.06, t), puff.triggerAttackRelease(0.03, t)),
  close: (t) => void popBody.triggerAttackRelease(190, 0.05, t, 0.7),
  // typing: a click, deeper for space, heavier for Enter and Backspace
  key: (t) => (typeClick.triggerAttackRelease(0.006, t), typeBody.triggerAttackRelease(420, 0.014, t)),
  space: (t) => (typeClick.triggerAttackRelease(0.006, t, 0.8), typeBody.triggerAttackRelease(230, 0.02, t)),
  enter: (t) => (typeClick.triggerAttackRelease(0.006, t), heavyBody.triggerAttackRelease(160, 0.03, t)),
  // outcomes: done rises, a warning repeats, an error falls
  done: (t) => (chime.triggerAttackRelease("E6", 0.2, t), chime.triggerAttackRelease("B6", 0.3, t + 0.07)),
  warn: (t) => (buzz.triggerAttackRelease("A5", 0.08, t), buzz.triggerAttackRelease("A5", 0.08, t + 0.12)),
  error: (t) => (buzz.triggerAttackRelease("B5", 0.1, t), buzz.triggerAttackRelease("F5", 0.16, t + 0.1)),
}

/** Plays a voice now on raea's mixer (raea/tone's fire). False where nothing can play it (a browser: HW5b). */
export const fireVoice = (v: Voice) => Tone.fire((t) => VOICES[v](t))
