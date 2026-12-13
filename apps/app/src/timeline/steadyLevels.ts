// How steady a clip's picture is held (raea docs/timeline.feature TL7k), as CapCut names its levels: host/shake.ts
// LEVELS, with what each does in words; a test keeps the two the same.
export const STEADY_LEVELS = [
  { kind: "minimal", title: "Minimal cut", says: "keeps the most of the frame; a slow sway stays" },
  { kind: "recommended", title: "Recommended", says: "the shake out, the camera's own moves kept" },
  { kind: "most", title: "Most stable", says: "held as still as it can be, zoomed the most" },
] as const
