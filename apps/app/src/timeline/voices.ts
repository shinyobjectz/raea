// The voices a sound clip can be changed to (raea docs/timeline.feature TL8d): the host's host/dsp.ts VOICES, with
// what each does in words; a test keeps the two the same.
export const VOICES = [
  { kind: "chipmunk", title: "Chipmunk", says: "seven semitones up, as long" },
  { kind: "deep", title: "Deep", says: "five semitones down, as long" },
  { kind: "robot", title: "Robot", says: "a flat buzz at one pitch" },
  { kind: "telephone", title: "Telephone", says: "a phone line's narrow band" },
  { kind: "megaphone", title: "Megaphone", says: "a loudhailer's driven band" },
  { kind: "echo", title: "Echo", says: "again a quarter second on, quieter each time" },
] as const
