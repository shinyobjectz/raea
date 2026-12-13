// Agents' portraits: each look drawn once as the sprite-stacked bot (the site's js/avatar.js), seen from a three-quarter
// front view by one shared offscreen WebGL renderer, and kept as an image for every card, panel and tile that shows it.
// Until a look's image is ready, and wherever WebGL isn't, the pixel head (heads.js) stands in. three.js loads only
// when the first portrait is asked for.
import { head } from "/heads.js"
import { face } from "/faces.js"

const PW = 240, PH = 276 // the image, twice the biggest size it's shown at
const done = new Map() // a look's key -> its CSS url()
const waiting = new Map() // a look's key -> { look, resolve[] }
let engine = null // a promise of render(look) -> data URL, or of null where WebGL isn't
let busy = false

/** a look's key: the same three parts the API keeps */
export const lookKey = (l) => `${l?.finish || "graphite"}.${l?.gear || "headphones"}.${l?.face || "classic"}`

/** the portrait as HTML, `size` px wide: the pixel head now, the stacked bot as soon as it's drawn */
export function portrait(look, size = 18) {
  // an agent with no look yet (an API's null) is drawn as the first look
  look = look ?? {}
  // its animated face (faces.js), once the API draws them; the stacked bot below is for a look from before
  const f = face(look, size)
  if (f) return f
  const key = lookKey(look)
  const url = done.get(key)
  if (!url) want(look)
  return `<i class="head bot" data-look="${key}" style="width:${size}px;height:${Math.round(size * 1.15)}px;background-image:${url ?? head(look)}${url ? ";image-rendering:auto" : ""}"></i>`
}

/** a look's image once it's drawn (a CSS url()), or null where WebGL isn't */
export function portraitURL(look) {
  const key = lookKey(look)
  if (done.has(key)) return Promise.resolve(done.get(key))
  return new Promise((resolve) => want(look, resolve))
}

function want(look, resolve) {
  const key = lookKey(look)
  const w = waiting.get(key) ?? { look, resolve: [] }
  if (resolve) w.resolve.push(resolve)
  waiting.set(key, w)
  if (!busy) drain()
}

async function drain() {
  busy = true
  engine ??= start()
  const render = await engine
  while (waiting.size) {
    // newest first, so the tiles just put up come before ones asked for earlier
    const [key, w] = [...waiting].at(-1)
    waiting.delete(key)
    const shown = document.querySelector(`.bot[data-look="${key}"]`)
    // a look nobody shows or waits for any more (a tile from a colour since changed) is left for when it's asked again
    if (!shown && !w.resolve.length) continue
    const url = render ? `url(${render(w.look)})` : null
    if (url) {
      done.set(key, url)
      for (const el of document.querySelectorAll(`.bot[data-look="${key}"]`)) el.style.backgroundImage = url, el.style.imageRendering = "auto"
    }
    w.resolve.forEach((r) => r(url))
    // a breath between portraits, so a page full of them never holds up a click
    await new Promise((r) => setTimeout(r, 0))
  }
  busy = false
}

async function start() {
  try {
    const [THREE, A] = await Promise.all([import("three"), import("/js/avatar.js")])
    const canvas = document.createElement("canvas")
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    renderer.setSize(PW, PH, false)
    renderer.setClearColor(0x000000, 0)
    const scene = new THREE.Scene()
    scene.add(shadow(THREE))
    const cam = stageCamera(THREE, PW / PH)
    return (look) => {
      const bot = A.avatar(look)
      bot.update(1, 1, { calm: true })
      bot.object.rotation.y = 0.42
      scene.add(bot.object)
      renderer.render(scene, cam)
      scene.remove(bot.object)
      // the face's canvas and its plane are this bot's own; the body is shared with every bot of its look
      bot.object.traverse((o) => o.material?.map?.isCanvasTexture && o.geometry.type === "PlaneGeometry" && (o.material.map.dispose(), o.material.dispose(), o.geometry.dispose()))
      return canvas.toDataURL("image/png")
    }
  } catch (e) {
    console.warn("portraits: no WebGL, pixel heads instead", e)
    return null
  }
}

/** the camera both the portraits and the creator's stage use: a little above, the whole bot and its tallest hat in frame */
export function stageCamera(THREE, aspect, room = 1, y = 39) {
  const cam = new THREE.PerspectiveCamera(20, aspect, 10, 2000)
  const at = new THREE.Vector3(0, y, 0), d = 246 * room, up = 0.2
  cam.position.set(0, at.y + Math.sin(up) * d, Math.cos(up) * d)
  cam.lookAt(at)
  return cam
}

/** a soft round shadow on the floor under the bot */
export function shadow(THREE, alpha = 0.16) {
  const c = document.createElement("canvas")
  c.width = c.height = 64
  const g = c.getContext("2d")
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32)
  grad.addColorStop(0, `rgba(40,32,24,${alpha})`)
  grad.addColorStop(1, "rgba(40,32,24,0)")
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(c)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }))
  m.rotation.x = -Math.PI / 2
  m.position.y = 0.05
  return m
}
