// Rehearsal's view maker: what the API's maker (voice-views.ts) would stream for a mood board, a rough cut or a 3D
// scene, in the same events and shapes, an item at a time, so the stage can be tried and checked with nothing set up.
// A change ("…dusk", "…shorter", "…warmer") comes back changed, keeping the ids of what stays, as the real maker is told.
const wait = (ms) => new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms))

const SCENE = {
  title: "The castle at dusk", mood: "a gull's-eye view, warm and a little absurd",
  sky: { top: "#2f3f6e", bottom: "#f3a46f" }, fog: 0.3, ground: { kind: "grass", color: "#5e7a4c" }, light: { time: "dusk", color: "#ffb47c" },
  camera: { from: [16, 6, 20], to: [0, 3, 0], move: "orbit", lens: 32 },
}
const THINGS = [
  { id: "keep", kind: "building", label: "the castle keep", at: [0, 0, -6], size: [8, 14, 8], color: "#9a948a", glow: true },
  { id: "tower_l", kind: "cylinder", label: "the west tower", at: [-7, 0, -4], size: [3.4, 18, 3.4], color: "#8f897f" },
  { id: "roof_l", kind: "cone", label: "its roof", at: [-7, 18, -4], size: [4.2, 4.5, 4.2], color: "#5b3b34" },
  { id: "tower_r", kind: "cylinder", label: "the east tower", at: [7, 0, -4], size: [3.4, 16, 3.4], color: "#8f897f" },
  { id: "roof_r", kind: "cone", label: "its roof", at: [7, 16, -4], size: [4.2, 4.5, 4.2], color: "#5b3b34" },
  { id: "wall", kind: "slab", label: "the curtain wall", at: [0, 0, 0], size: [16, 5, 1], color: "#a29b90" },
  { id: "gate", kind: "slab", label: "the gate", at: [0, 0, 0.6], size: [3, 3.6, 0.4], color: "#3b2a22" },
  { id: "flag", kind: "slab", label: "the gull's flag", at: [-7, 22.5, -4], size: [2.2, 1.3, 0.05], color: "#f2f0ea" },
  { id: "gull", kind: "sphere", label: "the gull, on the battlements", at: [2, 5, 0.2], size: [0.6, 0.45, 0.9], color: "#fbfaf7" },
  { id: "keeper", kind: "figure", label: "the keeper, looking up", at: [1.2, 0, 5], size: [0.55, 1.8, 0.4], color: "#3d5a80" },
  { id: "chips", kind: "box", label: "the bag of chips", at: [1.6, 0, 5.4], size: [0.35, 0.5, 0.2], color: "#e8b93c" },
  { id: "lamp", kind: "lamp", label: "the gate lamp", at: [-2, 3.8, 0.8], size: [0.5, 0.5, 0.5], color: "#ffd08a", glow: true },
  { id: "tree1", kind: "tree", label: "a pine", at: [-12, 0, 4], size: [3, 9, 3], color: "#2f4a35" },
  { id: "tree2", kind: "tree", label: "a pine", at: [-15, 0, -2], size: [3.6, 11, 3.6], color: "#2b4431" },
  { id: "tree3", kind: "tree", label: "a pine", at: [13, 0, 6], size: [2.8, 8, 2.8], color: "#30503a" },
  { id: "rock1", kind: "rock", label: "a boulder", at: [9, 0, 8], size: [2.4, 1.6, 2], color: "#7b766e" },
  { id: "rock2", kind: "rock", label: "a stone", at: [-5, 0, 9], size: [1.2, 0.8, 1], color: "#827c73" },
  { id: "path", kind: "slab", label: "the path to the gate", at: [0, 0, 6], size: [2.6, 0.05, 11], color: "#b8a888" },
  { id: "title", kind: "text", label: "the title", text: "CASTLE CRASHERS", at: [0, 27, -6], size: [3, 1, 1], color: "#ffffff" },
]
const SHOTS = [
  { id: "s1", seconds: 2, card: "Black. A gull's cry.", move: "still", cut: "cut" },
  { id: "s2", seconds: 3, frame: 1, says: "Every castle has a keeper.", who: "VO", move: "push", cut: "dissolve" },
  { id: "s3", seconds: 2.5, card: "The gull lands on the battlements.", caption: "*thud*", move: "up", cut: "cut" },
  { id: "s4", seconds: 3, card: "The keeper looks up. Chips in hand.", says: "This one has a gull.", who: "VO", move: "pull", cut: "cut" },
  { id: "s5", seconds: 1.5, card: "Close: the gull's eye.", move: "push", cut: "whip" },
  { id: "s6", seconds: 4, card: "It dives. The chips are gone.", says: "He never stood a chance.", who: "VO", move: "left", cut: "flash" },
  { id: "s7", seconds: 3, card: "The gull on the throne, chewing.", move: "pull", cut: "dissolve" },
  { id: "s8", seconds: 3, card: "Castle Crashers. Free on mobile.", caption: "Play free today", move: "still", cut: "cut" },
]
const BOARD = { title: "Deadpan majesty", feel: "A tiny tyrant with total confidence. Everything is played completely straight, which is what makes it funny.", type: { face: "display", sample: "Long live the gull." } }
const BOARD_ITEMS = [
  { word: "deadpan" }, { word: "regal" }, { word: "salt air" }, { word: "smug" }, { word: "storybook" }, { word: "golden hour" },
  { swatch: { hex: "#2f3f6e", name: "Night stone" } }, { swatch: { hex: "#f3a46f", name: "Dusk" } }, { swatch: { hex: "#fbfaf7", name: "Gull white" } }, { swatch: { hex: "#e8b93c", name: "Chip gold" } }, { swatch: { hex: "#5b3b34", name: "Roof clay" } },
  { note: "Hold every shot a beat too long." }, { note: "Wind and gulls, no music until the dive." },
]

/** rehearsal's events for one view: a head, items a moment apart, then the whole view */
export async function* rehearseView(kind, { ask = "", was = null } = {}) {
  await wait(500)
  const change = !!was
  if (kind === "scene") {
    const night = /night|dark|moon/i.test(ask), dawn = /dawn|morning|sunrise/i.test(ask)
    const head = { ...SCENE, ...(night ? { sky: { top: "#0b1430", bottom: "#27375e" }, light: { time: "night", color: "#9fb4ff" } } : dawn ? { sky: { top: "#7fa5d8", bottom: "#ffd3b0" }, light: { time: "dawn", color: "#ffe0c0" } } : {}) }
    yield { type: "head", head }
    // a first build comes out with a crate in the air, and the check catches it (voice-check.ts): the second go puts
    // it down; a change comes out right
    const crate = { id: "crate", kind: "box", label: "a crate", at: [1.6, 2.4, 2.2], size: [0.6, 0.6, 0.6], color: "#8a6a48", turn: 15, glow: false }
    const objects = []
    for (const o of change ? THINGS : [...THINGS, crate]) { await wait(change ? 30 : 140); objects.push(o); yield { type: "item", item: o } }
    yield { type: "check", state: "checking" }
    await wait(400)
    const checked = ["every thing seen from the camera as it moves", "nothing floating, sunk or inside another", "people and buildings at their size", "light for the hour"]
    if (change) {
      yield { type: "done", view: { kind, scene: { ...head, objects } }, check: { checked, found: [], fixed: [], left: [] }, note: `Checked: ${checked.join(", ")}. Nothing was off.` }
      return
    }
    const found = [{ id: "crate", what: "a crate (crate) floats 2.4 m off the ground with nothing under it" }]
    yield { type: "check", state: "fixing", found }
    yield { type: "revise" }
    yield { type: "head", head }
    const fixed = [...THINGS, { ...crate, at: [1.6, 0, 2.2] }]
    for (const o of fixed) { await wait(30); yield { type: "item", item: o } }
    yield { type: "check", state: "rechecking" }
    await wait(300)
    yield { type: "done", view: { kind, scene: { ...head, objects: fixed } }, check: { checked, found, fixed: found, left: [] }, note: `Checked: ${checked.join(", ")}. Found and fixed: ${found[0].what.replace(" (crate)", "")}.` }
    return
  }
  if (kind === "cut") {
    const short = /short|tight|15/i.test(ask)
    const head = { title: "The gull takes the castle: 30 s", aspect: /vertical|9:16|tiktok/i.test(ask) ? "9:16" : "16:9", music: "wind, gulls, a lute that gives up", end: "Castle Crashers" }
    yield { type: "head", head }
    const shots = []
    for (const s of short ? SHOTS.filter((_, i) => i % 2 === 1) : SHOTS) { await wait(change ? 40 : 220); shots.push(s); yield { type: "item", item: s } }
    yield { type: "check", state: "checking" }
    await wait(300)
    yield { type: "done", view: { kind, cut: { ...head, shots } }, check: { checked: ["its length against the one asked for", "every line said in its shot's time", "its shape for where it runs"], found: [], fixed: [], left: [] }, note: "Checked: its length, every line's time, its shape. Nothing was off." }
    return
  }
  yield { type: "head", head: BOARD }
  const items = /warm/i.test(ask) ? BOARD_ITEMS.map((x) => (x.swatch?.name === "Night stone" ? { swatch: { hex: "#8a4b2e", name: "Hearth" } } : x)) : BOARD_ITEMS
  for (const x of items) { await wait(change ? 30 : 120); yield { type: "item", item: x } }
  const of = (k) => items.flatMap((x) => (x[k] !== undefined ? [x[k]] : []))
  yield { type: "check", state: "checking" }
  await wait(300)
  yield { type: "done", view: { kind, board: { ...BOARD, words: of("word"), palette: of("swatch"), refs: [], notes: of("note") } }, check: { checked: ["the palette", "the words", "the liked references"], found: [], fixed: [], left: [] }, note: "Checked: the palette, the words, the liked references. Nothing was off." }
}
