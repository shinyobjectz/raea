import { describe, expect, it } from "vitest"
import { adjustProps, applyAll, cutoutProps, empty, type Op, type Timeline } from "./sdk"
import { cutoutSaid, editsPrompt, lines } from "./send"
import { retouchProps } from "./retouching"
import type { Edited } from "./state"

const film = (): Timeline => ({
  ...empty(30),
  tracks: [{ id: "main", kind: "main", clips: [{ id: "scene-1", kind: "video", name: "Scene 1", start: 0, length: 90, in: 0 }, { id: "scene-2", kind: "video", name: "Scene 2", start: 90, length: 90, in: 90 }] }],
})
const steps = (ops: Op[][]): Edited[] => {
  let t = film()
  return ops.map((o) => {
    const before = t
    t = applyAll(t, o).timeline
    return { ops: o, before, after: t }
  })
}

describe("a sitting's edits, as the agent is told them", () => {
  const made = steps([[{ op: "split", at: 46, ids: ["scene-1"] }], [{ op: "option", set: { snapping: false } }], [{ op: "remove", ids: ["scene-1+"] }], [{ op: "trim", id: "scene-2", edge: "end", to: 100 }]])

  it("are the operations in order, in words with their timecodes", () => {
    expect(lines(made)).toEqual([
      '1. Split "Scene 1" at 00:01:16',
      '2. Deleted "Scene 1" (00:01:16 to 00:03:00), the gap closed',
      '3. Trimmed the end of "Scene 2": was 00:01:16 to 00:04:16, now 00:01:16 to 00:03:10',
    ])
  })

  it("say the cut is done when it is applied, and give the rest as decisions to make", () => {
    const keyed = [...made, ...steps([[{ op: "key", id: "scene-2", prop: "scale", at: 10, value: 1.2, ease: [0.2, 0, 0, 1] }]])]
    const applied = editsPrompt({ id: "i-reel-2", title: "Reel" }, keyed, { applied: "reel-v3.tsx", segments: [[0, 46], [90, 144]], fps: 30 })
    expect(applied).toContain("Already applied in reel-v3.tsx. These are done: don't redo them, undo them or ask about them.\n1. Split")
    expect(applied).toContain('not yet in the code. They are decisions, not suggestions: make them in reel-v3.tsx exactly as listed')
    expect(applied).toContain('1. Keyed scale of "Scene 2" to 1.2 at frame 10 of the clip, ease [0.2,0,0,1]')
    expect(applied).toContain("then show it: raea show FILE --replaces i-reel-2")
    // only cuts: nothing is left for it to make
    const only = editsPrompt({ id: "i-reel-2", title: "Reel" }, made, { applied: "reel-v3.tsx", fps: 30 })
    expect(only).not.toContain("not yet in the code")
    expect(only).toContain("show a further version (raea show FILE --replaces i-reel-2) only if you change something")
  })

  it("are all decisions to apply when the film has no composition here", () => {
    const asked = editsPrompt({ id: "i-reel-2", title: "Reel" }, made, { segments: [[0, 46], [90, 144]], fps: 30 })
    expect(asked).toContain("They are decisions, not suggestions: apply them exactly as listed.")
    expect(asked).toContain("plays these frames of the render in order (30 fps): 0-46, 90-144.")
  })
})

describe("captions made from what is said (TL7c)", () => {
  it("are told as one edit, every line with its timecodes", () => {
    const style = { kind: "caption", title: "Caption", place: "bottom" as const, style: { color: "white" } }
    const made = steps([[{ op: "captions", lines: [{ text: "Hello there.", start: 15, end: 42 }, { text: "This is raea.", start: 96, end: 126 }], style }]])
    expect(lines(made)).toEqual(['1. Made captions from what is said, 2 lines in the "Caption" style on a caption track of their own: "Hello there." 00:00:15 to 00:01:12; "This is raea." 00:03:06 to 00:04:06'])
  })
})

describe("a clip's own In and Out (TL7d)", () => {
  it("are told as how it comes in and goes out, and as taken off", () => {
    const made = steps([[{ op: "set", id: "scene-1", set: { enter: { kind: "zoom", length: 15 }, exit: { kind: "fade", length: 1 } } }], [{ op: "set", id: "scene-1", set: { enter: null } }]])
    expect(lines(made)).toEqual(['1. Set "Scene 1": comes in by a zoom over its first 15 frames, goes out by a fade over its last 1 frame', '2. Set "Scene 1": no In animation'])
  })

  it("a Combo (TL7e) is told as how it moves throughout, and as taken off", () => {
    const made = steps([[{ op: "set", id: "scene-1", set: { combo: { kind: "pulse", length: 30 } } }], [{ op: "set", id: "scene-1", set: { combo: null } }]])
    expect(lines(made)).toEqual(['1. Set "Scene 1": moves by a pulse Combo over its whole length, one cycle every 30 frames', '2. Set "Scene 1": no Combo animation'])
  })
})

describe("a clip's mask, blend and chroma key (TL7f)", () => {
  it("are told as all three now stand, in words the agent can make in its code", () => {
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: cutoutProps({ mask: { kind: "circle", x: 0.3, y: 0.5, w: 0.28, h: 0.5, feather: 0.2, invert: true } }) } }],
      [{ op: "set", id: "scene-1", set: { props: { blend: "screen", keyColor: "#00b140", keyStrength: 0.6 } } }],
      [{ op: "set", id: "scene-1", set: { props: cutoutProps({}) } }],
    ])
    expect(lines(made)).toEqual([
      '1. Set "Scene 1": masked by a circle centred 30% across and 50% down the frame, 28% of the frame wide and 50% tall, its edge feathered 20%, inverted (what is outside it is kept); no blend; no chroma key',
      '2. Set "Scene 1": masked by a circle centred 30% across and 50% down the frame, 28% of the frame wide and 50% tall, its edge feathered 20%, inverted (what is outside it is kept); drawn onto what is under it by the Screen blend (screen); the colour #00b140 keyed out (strength 60%, shadow 20%)',
      '3. Set "Scene 1": no mask; no blend; no chroma key',
    ])
  })

  it("a mask's number keyed is told by what it is and its <Nudge keys> name (TL5a)", () => {
    const made = steps([[{ op: "set", id: "scene-1", set: { props: cutoutProps({ mask: { kind: "circle" } }) } }], [{ op: "key", id: "scene-1", prop: "maskFeather", at: 10, value: 0.4 }], [{ op: "unkey", id: "scene-1", prop: "maskFeather", at: 10 }]])
    expect(lines(made).slice(1)).toEqual([
      '2. Keyed the mask\'s feather (0 to 1), <Nudge keys> "mask.feather" of "Scene 1" to 0.4 at frame 10 of the clip',
      '3. Removed the key of the mask\'s feather (0 to 1), <Nudge keys> "mask.feather" at frame 10 of "Scene 1"',
    ])
  })

  it("its own Adjust (TL7g) is told as it now stands, a slider at a time or reset; keyed, by its <Nudge keys> name", () => {
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: { adjustContrast: 0.3 } } }],
      [{ op: "set", id: "scene-1", set: { props: { adjustVignette: 0.5 } } }],
      [{ op: "set", id: "scene-1", set: { props: adjustProps({}) } }],
      [{ op: "key", id: "scene-1", prop: "adjustSaturation", at: 5, value: -0.5 }],
    ])
    expect(lines(made)).toEqual([
      "1. Set \"Scene 1\": adjusted (CapCut's Adjust, its <Nudge adjust>): contrast +0.3, the rest as shot",
      "2. Set \"Scene 1\": adjusted (CapCut's Adjust, its <Nudge adjust>): contrast +0.3, vignette 0.5, the rest as shot",
      '3. Set "Scene 1": no adjustment, as shot',
      '4. Keyed the Adjust\'s saturation (-1 to 1, 0 as shot), <Nudge keys> "adjust.saturation" of "Scene 1" to -0.5 at frame 5 of the clip',
    ])
  })

  it("a sound's noise reduction and voice change (TL8d) are told as they now stand, with the file it plays", () => {
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: { denoise: true, voice: "", voiced: "media/voice/take-clean-0a1b2c3d4e.wav" } } }],
      [{ op: "set", id: "scene-1", set: { props: { denoise: true, voice: "robot", voiced: "media/voice/take-clean-robot-9f8e7d6c5b.wav" } } }],
      [{ op: "set", id: "scene-1", set: { props: { denoise: false, voice: "", voiced: "" } } }],
    ])
    expect(lines(made)).toEqual([
      '1. Set the sound "Scene 1": its steady noise reduced; it now plays media/voice/take-clean-0a1b2c3d4e.wav, made from its own sound (mono, as long)',
      '2. Set the sound "Scene 1": its steady noise reduced and its voice changed to robot; it now plays media/voice/take-clean-robot-9f8e7d6c5b.wav, made from its own sound (mono, as long)',
      '3. Set the sound "Scene 1": its own sound again, no noise reduction or voice change',
    ])
  })

  it("a clip held steady (TL7k) is told with its level, its kept moves and its zoom; off, as shot", () => {
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: { stabilise: "recommended", stabilised: "media/stabilise/reel-recommended-0a1b2c3d4e.json", stabiliseZoom: 1.0576 } } }],
      [{ op: "set", id: "scene-1", set: { props: { stabilise: "", stabilised: "", stabiliseZoom: 1 } } }],
    ])
    expect(lines(made)).toEqual([
      '1. Set "Scene 1": stabilised (CapCut\'s Stabilize, Recommended): its picture moved against the camera\'s shake frame by frame, the moves kept in media/stabilise/reel-recommended-0a1b2c3d4e.json (for each frame of its file from "from", [x, y, turn]: shares of the frame and degrees, applied before its own placement), zoomed 1.058 to keep the frame\'s edges out of sight',
      '2. Set "Scene 1": not stabilised, its picture as shot',
    ])
  })

  it("a clip cut out (TL7l) is told with what is kept and where its mattes are; off, whole", () => {
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: { matte: "person", matted: "media/matte/reel-person-0a1b2c3d4e/index.json" } } }],
      [{ op: "set", id: "scene-1", set: { props: { matte: "", matted: "" } } }],
    ])
    expect(lines(made)).toEqual([
      '1. Set "Scene 1": cut out (CapCut\'s Auto cutout): the people in it kept and nothing behind, by Apple\'s Vision\'s matte of each frame, kept as PNGs whose alpha is what is kept (media/matte/reel-person-0a1b2c3d4e/index.json says which frame of its file each is), over its own mask',
      '2. Set "Scene 1": not cut out, its whole picture',
    ])
  })

  it("a composition's <Video> cut out is told as the matte prop it wears, made of what it plays", () => {
    // (a composition's media clip carries its own file, and here a steadied copy it plays)
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: { file: "clips/take.mp4", stabilise: "most", steadied: "steady/take-most-0a1b2c3d4e.mp4" } } }],
      [{ op: "set", id: "scene-1", set: { props: { matte: "person", matted: "matte/take-person-0a1b2c3d4e/index.json", matteFps: 30, matteEvery: 1, matteCount: 90 } } }],
    ])
    expect(lines(made).slice(1)).toEqual([
      '2. Set "Scene 1": cut out (CapCut\'s Auto cutout): the people in it kept and nothing behind, by Apple\'s Vision\'s matte of each frame, kept as PNGs whose alpha is what is kept (matte/take-person-0a1b2c3d4e/index.json says which frame of its file each is); its <Video> wears them as its matte prop (raea\'s Video matte), made of the whole of steady/take-most-0a1b2c3d4e.mp4, which it plays',
    ])
  })

  it("a clip cut out by what was brushed over it (TL7m) is told with when, its strokes and where its mattes are", () => {
    const strokes = [{ size: 0.03, points: [[0.4, 0.5], [0.45, 0.55]] }, { erase: true, size: 0.05, points: [[0.7, 0.2]] }]
    const made = steps([[{ op: "set", id: "scene-1", set: { props: { matte: "brushed", matted: "media/matte/reel-brushed-0a1b2c3d4e/index.json", brushAt: 3.5, brushStrokes: JSON.stringify(strokes) } } }]])
    expect(lines(made)).toEqual([
      '1. Set "Scene 1": cut out (CapCut\'s Custom cutout): what was brushed over at 3.50 s of its file kept (1 stroke over what to keep, 1 stroke over what to take out, kept in its props\' brushStrokes as JSON: shares of the frame from its top left), followed through the clip by Apple\'s Vision\'s subject masks, kept as PNGs whose alpha is what is kept (media/matte/reel-brushed-0a1b2c3d4e/index.json says which frame of its file each is), over its own mask',
    ])
  })

  it("a clip retouched (TL7n) is told with its amounts and the copy it shows; off, as shot", () => {
    const made = steps([
      [{ op: "set", id: "scene-1", set: { props: retouchProps({ smooth: 0.4, brighten: 0, slim: 0.25, eyes: 0.6 }, { path: "media/retouch/reel-0a1b2c3d4e.mp4", from: 2, to: 4.5 }) } }],
      [{ op: "set", id: "scene-1", set: { props: retouchProps(undefined) } }],
    ])
    expect(lines(made)).toEqual([
      '1. Set "Scene 1": retouched (CapCut\'s Retouch): smooth 40, slim face 25, bigger eyes 60 (of 100); each frame\'s faces found by Apple\'s Vision and retouched by Core Image, the clip\'s picture shown from media/retouch/reel-0a1b2c3d4e.mp4, the part of its file from 2.00 s to 4.50 s with its own sound',
      '2. Set "Scene 1": not retouched, its faces as shot',
    ])
  })

  it("a line and a mirror band say only what they have", () => {
    expect(cutoutSaid({ mask: { kind: "line", y: 0.4, rotate: 15 } })).toBe("masked by a line centred 50% across and 40% down the frame, turned 15 degrees; no blend; no chroma key")
    expect(cutoutSaid({ mask: { kind: "mirror", w: 1, h: 0.2 } })).toBe("masked by a mirror band centred 50% across and 50% down the frame, 100% of the frame wide; no blend; no chroma key")
  })
})
