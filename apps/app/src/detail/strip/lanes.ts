// What the timeline under a render shows (Shane 11-12: "change the type of timeline I'm looking at ... the energy of the
// video, the clips, the captions, whatever measurements we have of the content post render"; then "audio is always
// below video; we can only make it tall or short, a simple icon toggle in the window; the point is mostly to change
// what information is shown, or, if options exist that we can run, to say I do want to see energy mapped if we don't
// have it yet"). Two tracks in a fixed order: the picture on top, the sound under it. Each shows one kind of its own,
// is tall or short, and offers the kinds this render has and those that can be worked out for it. The picks are a
// viewer's convenience, kept in their browser, never state anyone else reads.

export type Track = "picture" | "sound"
export const TRACKS: Track[] = ["picture", "sound"]

export type Kind = "frames" | "motion" | "scenes" | "captions" | "checks" | "sound" | "spectrum" | "beats" | "words"
/** a plugin's lane (plugins/manifest.ts, point "lane"): plugin:PACKAGE#ID */
export type PluginKind = `plugin:${string}`
/** what a lane can show: a built-in kind or a plugin's */
export type LaneKind = Kind | PluginKind
export const isPluginKind = (k: string): k is PluginKind => k.startsWith("plugin:")

/** each track's kinds, in the order its menu lists them */
export const TRACK_KINDS: Record<Track, Kind[]> = {
  picture: ["frames", "motion", "scenes", "captions", "checks"],
  sound: ["sound", "spectrum", "beats", "words"],
}
export const KINDS: Kind[] = [...TRACK_KINDS.picture, ...TRACK_KINDS.sound]
export const trackOfKind = (k: Kind): Track => (TRACK_KINDS.sound.includes(k) ? "sound" : "picture")

export const TRACK_LABEL: Record<Track, string> = { picture: "Picture", sound: "Sound" }

export const KIND_LABEL: Record<Kind, string> = {
  frames: "Frames",
  motion: "Energy",
  scenes: "Scenes",
  captions: "Captions",
  checks: "Checks",
  sound: "Waveform",
  spectrum: "Spectrogram",
  beats: "Beats",
  words: "Words",
}

/** what each kind reads, for its tooltip */
export const KIND_HINT: Record<Kind, string> = {
  frames: "what's on screen, a frame a second",
  motion: "how much the picture moves from moment to moment",
  scenes: "the cuts, one clip a scene",
  captions: "the words on screen and how long they stay",
  checks: "where the critique's findings fall",
  sound: "how loud the sound is",
  spectrum: "the sound's pitches over time, low at the bottom; with the Comment tool, drag a box on it to comment on that sound",
  beats: "the music's beat, the bar's first beat stronger",
  words: "what's said, word by word",
}

/** a kind this render doesn't have yet but can: what working it out is called, and what it's called while it runs */
export const MAKE: Partial<Record<Kind, { verb: string; doing: string }>> = {
  words: { verb: "Transcribe", doing: "Transcribing" },
  beats: { verb: "Detect", doing: "Detecting" },
  checks: { verb: "Critique", doing: "Critiquing" },
}

export interface Lanes {
  picture: LaneKind
  sound: LaneKind
  tall: Record<Track, boolean>
  /** the lanes put away: the timeline is its scrubber alone */
  collapsed?: boolean
}

/** How much room the timeline takes, as its top edge's handle steps through it: 0 its scrubber alone, 1 both lanes
 *  short, 2 the picture tall, 3 both tall. */
export const sizeOf = (l: Lanes): number => (l.collapsed ? 0 : 1 + (l.tall.picture ? 1 : 0) + (l.tall.sound ? 1 : 0))
export const atSize = (l: Lanes, n: number): Lanes => {
  const s = Math.min(3, Math.max(0, Math.round(n)))
  // collapsed keeps the lanes' own heights, so opening it again gives them back
  return s === 0 ? { ...l, collapsed: true } : { ...l, collapsed: false, tall: { picture: s >= 2, sound: s >= 3 } }
}

export const DEFAULT_LANES: Lanes = { picture: "frames", sound: "sound", tall: { picture: true, sound: false } }

/** The lanes as they can be drawn from what's there: a kind this render lacks gives way to its track's first one it
 *  has (frames, then waveform), then to a plugin's lane in that track. A render with nothing to hear and no plugin
 *  for the sound has no sound lane. `trackOf` names a plugin's track. */
export function resolve(want: Lanes, have: LaneKind[], trackOf: (k: LaneKind) => Track): { picture: LaneKind; sound?: LaneKind } {
  const first = (t: Track, prefer: LaneKind) => [prefer, ...TRACK_KINDS[t], ...have.filter(isPluginKind)].find((k) => have.includes(k) && trackOf(k) === t)
  const picture = first("picture", want.picture) ?? "frames"
  const sound = first("sound", want.sound)
  return sound ? { picture, sound } : { picture }
}

const KEY = "raea.timeline.tracks"
const isKind = (k: unknown): k is LaneKind => typeof k === "string" && ((KINDS as string[]).includes(k) || isPluginKind(k))

export function loadLanes(): Lanes {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Partial<Lanes>
      return {
        picture: isKind(s.picture) ? s.picture : DEFAULT_LANES.picture,
        sound: isKind(s.sound) ? s.sound : DEFAULT_LANES.sound,
        tall: { picture: s.tall?.picture ?? DEFAULT_LANES.tall.picture, sound: s.tall?.sound ?? DEFAULT_LANES.tall.sound },
        collapsed: s.collapsed === true,
      }
    }
  } catch {
    // a window without storage starts from the default
  }
  return DEFAULT_LANES
}

export function saveLanes(s: Lanes) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // kept for the session only
  }
}
