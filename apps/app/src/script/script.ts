// raea's one Script (NAME.script.ts, `export default script({...})` from "raea/brief"; Shane 10-27: Fountain and .board
// retired for it), as the feed shows an agent's posted plan (Shane 11-09: "i prefer to see actual previz if not a script
// or storyboard", and "fountain or a/v/t scripts"): the same script read two ways, as a screenplay and as an A/V table.
// The host gets it from `raea spec FILE --as script`, checked against core/brief's schema; these types mirror
// sdk/raea/src/brief.gen.ts (generated from that schema).

export interface ScriptLine {
  /** a character, or "narrator" */
  who: string
  says: string
  /** a screenplay's parenthetical ("quietly") */
  how?: string | null
}
export interface Beat {
  /** what's seen (a screenplay's action) */
  onScreen: string
  camera?: string | null
  /** how this beat is cut into ("match on motion", "hard cut") */
  cut?: string | null
  lines?: ScriptLine[] | null
  /** sound and music cues */
  cues?: string[] | null
  seconds?: number | null
  onWord?: string | null
}
export interface ScriptScene {
  /** where and when ("INT. SENATE - NIGHT", or "The brief page") */
  heading?: string | null
  beats: Beat[]
  /** what the scene must land */
  payoff?: string | null
}
export interface Script {
  title: string
  logline?: string | null
  scenes: ScriptScene[]
}

/** Where a line's words are written in the script: its keys and list places ("scenes", 0, "beats", 1, "onScreen"). */
export type At = (string | number)[]

/** Where a line set on the page comes from: the words as the script writes them (the page sets some in capitals or
 *  brackets) and where, so the page can change them there (host/script-edit.ts). */
export interface Source {
  at?: At
  raw?: string
}

/** One line of the screenplay as it's set on the page. */
export type Block = Source &
  (
    | { kind: "scene"; text: string; number: number }
    | { kind: "action"; text: string }
    | { kind: "camera"; text: string }
    | { kind: "character"; text: string }
    | { kind: "parenthetical"; text: string }
    | { kind: "dialogue"; text: string }
    | { kind: "cue"; text: string }
    | { kind: "transition"; text: string }
  )

const upper = (s: string) => s.toUpperCase()
// a cut into a beat reads as a screenplay's transition: "hard cut" is CUT TO:, "match on motion" MATCH ON MOTION:
const transition = (cut: string) => (/^(hard )?cut$/i.test(cut.trim()) ? "CUT TO:" : `${upper(cut.trim()).replace(/[.:]$/, "")}:`)

/** The script as a screenplay's lines: scene headings, action, the camera's move, a character's name and words. */
export function screenplay(s: Script): Block[] {
  const out: Block[] = []
  s.scenes.forEach((scene, n) => {
    // the cut into a scene is set before its heading, as a screenplay sets CUT TO:
    const into = scene.beats[0]?.cut?.trim()
    const sc: At = ["scenes", n]
    if (into && n > 0) out.push({ kind: "transition", text: transition(into), at: [...sc, "beats", 0, "cut"], raw: into })
    out.push({ kind: "scene", text: upper(scene.heading?.trim() || `Scene ${n + 1}`), number: n + 1, at: [...sc, "heading"], raw: scene.heading?.trim() ?? "" })
    scene.beats.forEach((b, i) => {
      const bt: At = [...sc, "beats", i]
      if (b.cut?.trim() && i > 0) out.push({ kind: "transition", text: transition(b.cut), at: [...bt, "cut"], raw: b.cut.trim() })
      if (b.onScreen.trim()) out.push({ kind: "action", text: b.onScreen.trim(), at: [...bt, "onScreen"], raw: b.onScreen.trim() })
      if (b.camera?.trim()) out.push({ kind: "camera", text: b.camera.trim(), at: [...bt, "camera"], raw: b.camera.trim() })
      ;(b.cues ?? []).forEach((c, k) => c.trim() && out.push({ kind: "cue", text: c.trim(), at: [...bt, "cues", k], raw: c.trim() }))
      ;(b.lines ?? []).forEach((l, k) => {
        const ln: At = [...bt, "lines", k]
        out.push({ kind: "character", text: upper(l.who.trim() === "narrator" ? "Narrator (V.O.)" : l.who.trim()), at: [...ln, "who"], raw: l.who.trim() })
        if (l.how?.trim()) out.push({ kind: "parenthetical", text: `(${l.how.trim().replace(/^\(|\)$/g, "")})`, at: [...ln, "how"], raw: l.how.trim() })
        out.push({ kind: "dialogue", text: l.says.trim(), at: [...ln, "says"], raw: l.says.trim() })
      })
    })
  })
  return out
}

/** One row of the A/V table: a beat, when it plays, what's seen and what's heard. */
export interface AvRow {
  scene: number
  /** where its beat is written in the script */
  at: At
  heading?: string
  /** "0:00–0:03", when the beats before it all say their seconds */
  time?: string
  video: string
  camera?: string
  cut?: string
  audio: { who?: string; text: string; how?: string; at: At }[]
}

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`

/** The script as an A/V (audio/visual) table, one row a beat, timed from its seconds. */
export function avTable(s: Script): AvRow[] {
  const rows: AvRow[] = []
  let at: number | null = 0
  s.scenes.forEach((scene, n) =>
    scene.beats.forEach((b, i) => {
      const len = typeof b.seconds === "number" && b.seconds > 0 ? b.seconds : null
      const time = at !== null && len !== null ? `${clock(at)}–${clock(at + len)}` : undefined
      at = at !== null && len !== null ? at + len : null
      const beat: At = ["scenes", n, "beats", i]
      rows.push({
        scene: n + 1,
        at: beat,
        ...(i === 0 && scene.heading?.trim() ? { heading: scene.heading.trim() } : {}),
        ...(time ? { time } : {}),
        video: b.onScreen.trim(),
        ...(b.camera?.trim() ? { camera: b.camera.trim() } : {}),
        ...(b.cut?.trim() ? { cut: b.cut.trim() } : {}),
        audio: [...(b.lines ?? []).map((l, k) => ({ who: l.who, text: l.says, ...(l.how ? { how: l.how } : {}), at: [...beat, "lines", k, "says"] })), ...(b.cues ?? []).map((c, k) => ({ text: c, at: [...beat, "cues", k] }))],
      })
    }),
  )
  return rows
}

/** The script in a line for its card: how many scenes, how long, its first scene. */
export function scriptSummary(s: Script): string {
  const beats = s.scenes.flatMap((x) => x.beats)
  const secs = beats.every((b) => typeof b.seconds === "number") ? beats.reduce((t, b) => t + (b.seconds ?? 0), 0) : null
  const first = s.scenes[0]
  return [
    `${s.scenes.length} scene${s.scenes.length === 1 ? "" : "s"}${secs ? `, ${Math.round(secs)} s` : ""}`,
    s.logline?.trim(),
    first?.heading?.trim(),
    first?.beats[0]?.onScreen.trim(),
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 280)
}

/** Whether a value is a Script as raea spec gives it: a title and scenes of beats. */
export const isScript = (v: unknown): v is Script =>
  !!v && typeof v === "object" && typeof (v as Script).title === "string" && Array.isArray((v as Script).scenes) && (v as Script).scenes.every((s) => s && Array.isArray(s.beats))
