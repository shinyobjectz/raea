// Agents' faces (11-23, Shane: DiceBear's animated avatars replace the old ones). The API draws each face, an SVG with
// its own looping animation (paused for anyone who turns motion off), at /avatar/:style/:seed.svg (avatar.ts), and an
// agent's look says which: { style, seed }, clay and its own id until someone picks. An <img> plays it.
import { BASE } from "/base.js"
import { head } from "/heads.js"

/** the animated styles a face can be drawn in, as avatar.ts has them; the first is every agent's until it picks */
export const STYLES = [
  ["clay", "Clay"], ["critters", "Critter"], ["sprouts", "Sprout"], ["thumbs", "Thumb"], ["voxel-bot", "Bot"],
  ["moods", "Mood"], ["pixelbot", "Pixel"], ["voxel-art", "Person"], ["initial-face", "Letter"],
]
// read when a face is drawn, not when this loads: app.js imports boards.js, which imports this, so BASE isn't set yet
const api = () => BASE || "https://api.raea.cloud"

/** which drawing of the faces (avatar.ts GLAD): a face is cached for good at its address, so a new drawing is a new one */
const FACES_V = 2
/** a face's image URL, or null for a look from before faces (an older API) */
export const faceURL = (look) => (look?.style && look?.seed ? `${api()}/avatar/${encodeURIComponent(look.style)}/${encodeURIComponent(look.seed)}.svg?v=${FACES_V}` : null)

/** every agent's face (11-30, Shane: "pick something that looks clear at really small sizes and singular custom
 *  designed: we can go back to our custom bot avatar as the standard since the pixels look good at small sizes"; then
 *  "we want color to help indicate the agent easily so color should be varied"): the one pixel bot (heads.js) for
 *  everyone, each agent in its own colour. The colour is picked from its look's seed (its own, kept by the API), so an
 *  agent keeps it on every page; the hues are saturated and far apart so two agents differ at 13 px on light and dark
 *  alike, with the headphones a shade of the same hue. An agent with no look yet is vermilion. Its 10x12 grid is drawn
 *  at a whole number of half pixels per cell (crisp on a 2x screen), centred in the size x size box left for it. */
export const COLOURS = [
  ["#f0612e", "#b8431b", "#8c3010"], // vermilion
  ["#3b82e0", "#2a5fa8", "#1d4378"], // blue
  ["#3fa66a", "#2c7a4c", "#1d5534"], // green
  ["#8b5cf6", "#6439c4", "#47268f"], // violet
  ["#e8b51f", "#a87f0e", "#7a5c08"], // gold
  ["#e05a9b", "#a83c6f", "#7a2a50"], // pink
  ["#14a3a3", "#0d7676", "#085454"], // teal
]
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0 }
/** an agent's colour: from its look's seed, else its old finish and gear (looks from before faces), else vermilion */
export const colourOf = (look) => {
  const id = look?.seed || (look?.finish ? `${look.finish}.${look.gear ?? ""}` : "")
  return id ? COLOURS[hash(id) % COLOURS.length] : COLOURS[0]
}
export function face(look, size = 18) {
  const u = Math.max(1, Math.round((size / 12) * 2) / 2)
  const w = u * 10, h = u * 12
  const mx = (size - w) / 2, my = (size - h) / 2
  return `<i class="head face" aria-hidden="true" style="width:${w}px;height:${h}px;margin:${my}px ${mx}px;background-image:${head({ gear: "headphones", face: "classic", colour: colourOf(look) })}"></i>`
}
