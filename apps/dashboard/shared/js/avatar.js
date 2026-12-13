// The bot: a sprite-stacked video editor you can make your own. A rounded body with a screen for a face, little
// feet, and something on its head (gear.js: headphones, a cap, a bow, a crown and more), in one of eight finishes. Its
// face is a small canvas (face.js): an eye style, and a mode on top of it: idle (it blinks), happy, work (eyes down at
// a progress bar), look (eyes to one side) and wink.
import * as THREE from "three"
import { Vox, tones, shade, bake, rbox, fill } from "./stack.js"
import { GEAR, wear } from "./gear.js"
import { FACES, faceKey, faceOf, paint } from "./face.js"

const GREY = ["#6b6a73", "#4b4a52", "#323138", "#222127"], ORANGE = ["#ff9469", "#f0612e", "#c64a22", "#8e341a"], CREAMT = ["#fff7ec", "#ecdcc6", "#c8b59a"]

export { GEAR, FACES }
// the first four are the originals; the rest are soft colours that sit on the studio's warm stone
export const FINISHES = {
  graphite: { label: "Graphite", body: ["#77767f", "#5a5962", "#43424a", "#302f36", "#222127"], trim: ["#f6f2ea", "#ddd6c8", "#b8af9f"], gear: ORANGE, swatch: "#4b4a52" },
  cream: { label: "Cream", body: ["#fffbf3", "#f3eadb", "#e0d2bb", "#c2b093", "#968569"], trim: ["#6b6a73", "#4b4a52", "#323138"], gear: ORANGE, swatch: "#efe5d3" },
  vermilion: { label: "Vermilion", body: ["#ff9a70", "#f0612e", "#cc4c23", "#97381b", "#622515"], trim: CREAMT, gear: GREY, swatch: "#f0612e" },
  sage: { label: "Sage", body: ["#d8e6d0", "#b2caa8", "#8bab83", "#678866", "#475f48"], trim: CREAMT, gear: GREY, swatch: "#9dbb94" },
  sky: { label: "Sky", body: ["#dff0fa", "#b9dbf0", "#8fbfe0", "#6898bf", "#476f91"], trim: CREAMT, gear: ORANGE, swatch: "#a3cbe8" },
  butter: { label: "Butter", body: ["#fff8d9", "#fbe9a6", "#f2d175", "#d2ab4d", "#9c7b33"], trim: ["#6b6a73", "#4b4a52", "#323138"], gear: ["#9cc3e4", "#6f9fca", "#4f7eaa", "#365d82"], swatch: "#f5d983" },
  lilac: { label: "Lilac", body: ["#f1e9f8", "#dccdee", "#bfa9db", "#9a83bd", "#6d5a92"], trim: CREAMT, gear: ["#ffe7a0", "#f4c95a", "#d6a538", "#a37a26"], swatch: "#c8b3e2" },
  blush: { label: "Blush", body: ["#ffe9e4", "#fbcdc4", "#efaa9e", "#d18277", "#9e5a53"], trim: CREAMT, gear: GREY, swatch: "#f2b4a8" },
}

/** a look as it's built: every part known (an older look has no face; an unknown part falls back to the first) */
export const lookOf = (l = {}) => ({ finish: FINISHES[l.finish] ? l.finish : "graphite", gear: GEAR[l.gear] ? l.gear : "headphones", face: faceOf(l.face) })

const W = 54, H = 84, D = 48 // tall enough for a party hat
const CX = W / 2, CZ = 22 // the body's middle, where it turns
// the screen: a window in the front of the body
const SX0 = 12, SX1 = 42, SY0 = 24, SY1 = 46, SZ = 34

const cache = new Map()
const SUN = new THREE.Vector3(-0.45, 0.75, 0.5).normalize()

function build(finish, gear) {
  const key = finish + gear
  // each bot gets its own mesh (a mesh is in one scene at a time); the geometry is built once and shared
  if (cache.has(key)) return cache.get(key).clone()
  const f = FINISHES[finish]
  const mats = [tones(...f.body), tones(...f.trim), tones(...f.gear), tones("#3a3940", "#2a2930", "#1c1b20"), tones("#ffe9a3", "#f6cf5e", "#d9a93a", "#a57c25"), tones("#c4e3a4", "#92c86e", "#62a04b", "#417237")]
  const [BODY, TRIM, GEARM, DARK, GOLD, LEAF] = [1, 2, 3, 4, 5, 6]
  const v = new Vox(W, H, D)
  // feet
  for (const x0 of [14, 30]) fill(v, [x0, 0, 14, x0 + 10, 6, 30], DARK, (x, y, z) => rbox(x, y, z, x0, 0, 14, x0 + 10, 7, 30, 2.5) <= 0)
  // the body, with a band of trim round its middle
  fill(v, [6, 5, 4, 48, 54, 38], BODY, (x, y, z) => rbox(x, y, z, 6, 5, 4, 48, 54, 38, 9) <= 0)
  for (let y = 14; y < 17; y++) for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) if (v.has(x, y, z)) v.put(x, y, z, TRIM)
  // a speaker grille on the belly
  for (let x = 20; x < 35; x += 2) for (const y of [9, 11]) v.paint(x, y, 37, "#2a2930"), v.paint(x, y, 36, "#2a2930")
  // the screen: a recess two deep, its glass dark (the face is drawn on a canvas in front of it)
  for (let y = SY0 - 1; y < SY1 + 1; y++)
    for (let x = SX0 - 1; x < SX1 + 1; x++) {
      const edge = x < SX0 || x >= SX1 || y < SY0 || y >= SY1
      for (let z = SZ; z < D; z++) if (!edge) v.clear(x, y, z)
      if (!edge) v.paint(x, y, SZ - 1, "#17181c")
      else if (v.has(x, y, SZ + 2)) v.put(x, y, SZ + 2, TRIM)
    }
  wear(v, gear, { TRIM, GEARM, DARK, GOLD, LEAF })
  shade(v, mats, { r: 2, ambient: 0.6, sun: 0.48, dir: SUN })
  const mesh = bake(v, { sub: 3, unit: 1, pivot: [CX, 0, CZ] })
  cache.set(key, mesh)
  return mesh
}

/** the face: a 60 x 44 canvas, two pixels a voxel of the screen, drawn by face.js */
function face(style) {
  const c = document.createElement("canvas")
  c.width = 60
  c.height = 44
  const g = c.getContext("2d")
  const tex = new THREE.CanvasTexture(c)
  tex.magFilter = tex.minFilter = THREE.NearestFilter
  tex.generateMipmaps = false
  tex.colorSpace = THREE.SRGBColorSpace
  let mode = "idle", lx = 0, last = ""
  return {
    tex,
    set: (m) => (mode = m),
    style: (s) => (style = faceOf(s)),
    look: (x) => (lx = Math.max(-1, Math.min(1, x))),
    draw(t) {
      const key = faceKey({ style, mode, lx, t })
      if (key === last) return
      last = key
      paint(g, { style, mode, lx, t })
      tex.needsUpdate = true
    },
  }
}

/** the bot. update(t, dt, { look: -1 to 1, hop: 0 to 1 }); set({ finish, gear, face }) rebuilds what changed */
export function avatar(look = {}) {
  let { finish, gear, face: style } = lookOf(look)
  const object = new THREE.Group()
  const rig = new THREE.Group()
  object.add(rig)
  let body = build(finish, gear)
  rig.add(body)
  const f = face(style)
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SX1 - SX0, SY1 - SY0), new THREE.MeshBasicMaterial({ map: f.tex }))
  screen.position.set((SX0 + SX1) / 2 - CX, (SY0 + SY1) / 2, SZ - CZ + 0.02)
  rig.add(screen)
  let hopAt = -9, gulpAt = -9, ry = 0
  return {
    object,
    face: f.set,
    hop: (t) => (hopAt = t),
    /** a little squash and stretch, as something it takes in lands */
    gulp: (t) => (gulpAt = t),
    set(next) {
      const l = lookOf({ finish, gear, face: style, ...next })
      f.style((style = l.face))
      if (l.finish === finish && l.gear === gear) return
      ;({ finish, gear } = l)
      rig.remove(body)
      body = build(finish, gear)
      rig.add(body)
    },
    /** look: -1 (its right) to 1; bob: how fast it floats, amp: how far; turn: an extra spin about its own axis */
    update(t, dt, { look = 0, calm = false, bob = 2, amp = 1, turn = 0 } = {}) {
      const h = t - hopAt
      const hop = h >= 0 && h < 0.7 ? Math.sin((h / 0.7) * Math.PI) : 0
      const g = t - gulpAt
      const squash = h >= 0 && h < 0.12 ? 1 - h / 0.12 : g >= 0 && g < 0.22 ? Math.sin((g / 0.22) * Math.PI) * 0.8 : 0
      rig.position.y = calm ? 0 : Math.sin(t * bob) * 0.6 * amp + hop * 9
      rig.scale.set(1 + squash * 0.08, 1 - squash * 0.1, 1 + squash * 0.08)
      ry += ((calm ? 0 : look * 0.35 + Math.sin(t * 0.6) * 0.05) - ry) * Math.min(1, dt * 4)
      rig.rotation.y = ry + (calm ? 0 : turn)
      rig.rotation.z = calm ? 0 : Math.sin(t * 1.1) * 0.025
      f.look(look)
      f.draw(t)
    },
  }
}
