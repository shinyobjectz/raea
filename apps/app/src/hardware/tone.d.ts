// The part of raea/tone (sdk/audio/src/tone.tsx) the kit uses, as the app's type-check sees it. Vite bundles the real
// source (vite.config.ts's alias); tsconfig.app.json points the type-check here because the SDK's source isn't
// written to the app's stricter flags (erasableSyntaxOnly, verbatimModuleSyntax). Keep it to what src/hardware calls.
type Options = Record<string, unknown>
type Note = number | string

export declare class ToneAudioNode {
  connect(to: ToneAudioNode): this
  toDestination(): this
}
export declare class Channel extends ToneAudioNode {}
export declare class Volume extends ToneAudioNode {
  constructor(volume?: number)
}
export declare class Filter extends ToneAudioNode {
  constructor(frequency?: number | Options, type?: "lowpass" | "highpass" | "bandpass")
}
export declare class Instrument extends ToneAudioNode {
  constructor(options?: Options)
  triggerAttackRelease(note: Note, duration: number | string, time?: number, velocity?: number): this
}
export declare class Synth extends Instrument {}
export declare class MembraneSynth extends Instrument {}
/** Tone's NoiseSynth: no note, (duration, time, velocity) */
export declare class NoiseSynth extends ToneAudioNode {
  constructor(options?: Options)
  triggerAttackRelease(duration: number | string, time?: number, velocity?: number): this
}

export declare const buses: { readonly music: Channel; readonly sfx: Channel; readonly voice: Channel; readonly ambience: Channel; readonly ui: Channel }
/** an instrument's seeded variation: pitch jitter in semitones, volume jitter in dB, per event */
export declare function vary<T extends ToneAudioNode>(instrument: T, variation: { pitch?: number; volume?: number }): T
/** a page's one-shot, heard now on raea's mixer; false where no raea engine is under the page */
export declare function fire(play: (time: number) => void): boolean
