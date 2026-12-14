// Ideate's views on the stage (Shane, 12-02: "you might show me a storyboard … let's do a rough cut, then you'd show me
// a video composition … a 3D environment view … it should feel like magic"). Each draws one view of the work, big, and
// takes it again as it changes: a board, a cut or a scene streams in from the maker an item at a time (voice-views.ts),
// so each draws what it has and adds the rest as it comes, never starting over.
//
//   storyboardView(el, { refs })  .set(board)          the storyboard's frames (briefdoc's board block)
//   boardView(el, { refs })       .set(board)          a mood board: the feeling, words, palette, pictures, type
//   cutView(el, { refs, frames }) .set(cut) .play()    a rough cut, played: shots on a clock with their moves and lines
//   sceneView(el)                 .set(scene)          a 3D environment blocked out in shapes, to look around
// Each also has .close(). What the maker sends is checked on the API: here it's only ever drawn as data (text, colours
// as #rrggbb, pictures by a liked reference's id or an https address).
import { esc } from "/app.js"

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches
const ratio = (a) => ({ "9:16": 9 / 16, "16:9": 16 / 9, "1:1": 1, "4:5": 4 / 5 })[a] ?? 16 / 9
/** a picture's address: a liked reference by its id (its thumbnail or its own address), or an https address */
export function pictureOf(p, refs) {
  if (!p) return ""
  if (/^https:\/\//i.test(p)) return p
  const r = (refs?.() ?? []).find((x) => x.id === p)
  return r ? r.thumb || r.image || (r.kind !== "video" ? r.url : "") || "" : ""
}
const img = (src, cls = "") => (src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : "")
const secs = (n) => (n >= 60 ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}` : `${Math.round(n * 10) / 10} s`)

/* ---------- the storyboard: its frames, big, in the work's shape ---------- */
export function storyboardView(el, { refs } = {}) {
  el.classList.add("vv", "vv-sb")
  return {
    set(b) {
      const frames = b?.frames ?? []
      const total = frames.reduce((a, f) => a + (Number(f.seconds) || 0), 0)
      const tall = ratio(b?.aspect) < 1
      el.innerHTML = `<header class="vv-h"><h2>${esc(b?.title || "Storyboard")}</h2><small>${frames.length} frame${frames.length === 1 ? "" : "s"}${total ? ` · ${secs(total)}` : ""}${b?.aspect ? ` · ${esc(b.aspect)}` : ""}</small></header>
        <ol class="vv-frames${tall ? " tall" : ""}">${frames.map((f, i) => {
          const pic = pictureOf(f.ref, refs)
          return `<li class="vv-frame" style="--d:${i * 70}ms"><div class="vv-shot" style="aspect-ratio:${esc(b?.aspect?.replace(":", " / ") ?? "16 / 9")}">${pic ? img(pic) : `<p class="vv-drawn">${esc(f.onScreen)}</p>`}<i class="vv-n">${i + 1}</i>${f.seconds ? `<i class="vv-s">${secs(Number(f.seconds))}</i>` : ""}</div>
            ${pic ? `<p class="vv-what">${esc(f.onScreen)}</p>` : ""}${f.camera ? `<small class="vv-cam">${esc(f.camera)}</small>` : ""}${f.says ? `<q>${esc(f.says)}</q>` : ""}</li>`
        }).join("")}</ol>`
    },
    close() { el.innerHTML = "" },
  }
}

/* ---------- a mood board: the feeling as words, colour, pictures and type ---------- */
const FACE = { serif: "'Iowan Old Style', 'Palatino', Georgia, serif", sans: "var(--sans)", mono: "var(--mono)", display: "'Didot', 'Bodoni 72', 'Playfair Display', Georgia, serif" }
/** the words on a swatch: dark on a light colour, white on a dark one (by its relative luminance) */
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ""))
  if (!m) return "#fff"
  const ch = (i) => { const v = parseInt(m[1].slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const L = 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4)
  // the text that contrasts more: #111 against white
  return (L + 0.05) / (0.0056 + 0.05) > 1.05 / (L + 0.05) ? "#111" : "#fff"
}
export function boardView(el, { refs } = {}) {
  el.classList.add("vv", "vv-mood")
  el.innerHTML = `<div class="vv-mood-l"><h2 class="vv-mood-t"></h2><p class="vv-feel"></p><ul class="vv-words"></ul><p class="vv-type"></p><ul class="vv-notes"></ul></div><div class="vv-pics"></div><ol class="vv-pal"></ol>`
  const $ = (s) => el.querySelector(s)
  let shown = { words: 0, palette: 0, refs: 0, notes: 0 }
  return {
    set(b) {
      if (!b) return
      $(".vv-mood-t").textContent = b.title || "Mood board"
      $(".vv-feel").textContent = b.feel || ""
      const t = $(".vv-type")
      t.textContent = b.type?.sample || ""
      t.style.fontFamily = FACE[b.type?.face] ?? FACE.sans
      // what's new comes in; what was there stays (a board streams in a line at a time)
      const add = (sel, list, key, draw) => {
        const box = $(sel)
        if (list.length < shown[key]) { box.innerHTML = ""; shown[key] = 0 }
        box.insertAdjacentHTML("beforeend", list.slice(shown[key]).map(draw).join(""))
        shown[key] = list.length
      }
      add(".vv-words", b.words ?? [], "words", (w, i) => `<li style="--d:${(i % 4) * 60}ms">${esc(w)}</li>`)
      add(".vv-notes", b.notes ?? [], "notes", (n) => `<li>${esc(n)}</li>`)
      add(".vv-pal", b.palette ?? [], "palette", (c) => `<li style="--c:${esc(c.hex)};--on:${inkOn(c.hex)}"><span>${esc(c.name || c.hex)}</span><small>${esc(c.hex)}</small></li>`)
      add(".vv-pics", (b.refs ?? []).map((r) => pictureOf(r, refs)).filter(Boolean), "refs", (src) => `<figure>${img(src)}</figure>`)
      el.dataset.pics = String(shown.refs)
    },
    close() { el.innerHTML = "" },
  }
}

/* ---------- a rough cut, played: each shot its picture (or its frame, or a card of words) for its seconds, moving as it
   says, its line under it as it would be heard, with the cut it asks for between shots ---------- */
const MOVES = { push: ["scale(1)", "scale(1.12)"], pull: ["scale(1.12)", "scale(1)"], left: ["scale(1.1) translateX(3%)", "scale(1.1) translateX(-3%)"], right: ["scale(1.1) translateX(-3%)", "scale(1.1) translateX(3%)"], up: ["scale(1.1) translateY(3%)", "scale(1.1) translateY(-3%)"], down: ["scale(1.1) translateY(-3%)", "scale(1.1) translateY(3%)"], still: ["scale(1.02)", "scale(1.02)"] }
export function cutView(el, { refs, frames } = {}) {
  el.classList.add("vv", "vv-cut")
  el.innerHTML = `<div class="vv-screen"><div class="vv-frame-box"><div class="vv-layers"></div><p class="vv-sub" aria-live="off"></p><div class="vv-flash"></div><div class="vv-endcard" hidden></div></div></div>
    <div class="vv-bar"><button type="button" class="vv-play" aria-label="Play">${PLAY}</button><span class="vv-time">0:00</span><ol class="vv-track"></ol><span class="vv-len"></span></div>
    <header class="vv-h vv-cut-h"><h2></h2><small></small></header>`
  const $ = (s) => el.querySelector(s)
  let cut = null, t = 0, playing = false, raf = 0, last = 0, at = -1
  const total = () => (cut?.shots ?? []).reduce((a, s) => a + s.seconds, 0)
  const startOf = (i) => cut.shots.slice(0, i).reduce((a, s) => a + s.seconds, 0)
  const fit = () => {
    // inside the screen's padding
    const sc = $(".vv-screen"), cs = getComputedStyle(sc), r = ratio(cut?.aspect)
    const bw = sc.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), bh = sc.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
    const w = Math.max(0, Math.min(bw, bh * r))
    $(".vv-frame-box").style.width = `${w}px`
    $(".vv-frame-box").style.height = `${w / r}px`
  }
  const ro = new ResizeObserver(fit)
  ro.observe($(".vv-screen"))
  /** what a shot shows: its picture, its storyboard frame's, or its words on a card */
  function layerOf(s) {
    const f = s.frame ? frames?.()?.[s.frame - 1] : null
    const pic = pictureOf(s.picture, refs) || pictureOf(f?.ref, refs)
    const words = s.card || f?.onScreen || ""
    const d = document.createElement("div")
    d.className = `vv-layer${pic ? "" : " card"}`
    d.innerHTML = pic ? img(pic) : `<p>${esc(words)}</p>`
    return d
  }
  function show(i, into) {
    const s = cut.shots[i], box = $(".vv-layers")
    const L = layerOf(s)
    const [from, to] = MOVES[s.move] ?? MOVES.push
    const target = L.firstElementChild
    target.style.transform = from
    box.append(L)
    const old = [...box.children].slice(0, -1)
    if (s.cut === "dissolve" && old.length) { L.style.opacity = "0"; L.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, fill: "forwards" }) }
    if (s.cut === "flash") $(".vv-flash").animate([{ opacity: 0.9 }, { opacity: 0 }], { duration: 220 })
    if (s.cut === "whip" && old.length) L.animate([{ transform: "translateX(40%)", filter: "blur(14px)" }, { transform: "none", filter: "blur(0)" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" })
    setTimeout(() => old.forEach((o) => o.remove()), s.cut === "dissolve" ? 470 : 280)
    // its move runs the length of the shot, from wherever in it play started
    if (!still()) { const a = target.animate([{ transform: from }, { transform: to }], { duration: s.seconds * 1000, fill: "forwards", easing: "linear" }); a.currentTime = into * 1000; if (!playing) a.pause() }
    const sub = $(".vv-sub")
    const line = s.caption || s.says || ""
    sub.innerHTML = line ? `${s.who && s.says && !s.caption ? `<small>${esc(s.who)}</small>` : ""}${esc(line)}` : ""
    sub.classList.toggle("on", !!line)
    el.querySelectorAll(".vv-track li").forEach((li, j) => li.classList.toggle("on", j === i))
  }
  function seek(to) {
    if (!cut?.shots.length) return
    t = Math.max(0, Math.min(total(), to))
    let i = 0
    while (i < cut.shots.length - 1 && startOf(i + 1) <= t) i++
    const end = t >= total() - 0.01 && !!cut.end
    $(".vv-endcard").hidden = !end
    if (!end && i !== at) { at = i; show(i, t - startOf(i)) }
    $(".vv-time").textContent = secs(t)
    el.style.setProperty("--p", String(total() ? t / total() : 0))
  }
  function tick(now) {
    if (!playing) return
    seek(t + (now - last) / 1000)
    last = now
    if (t >= total()) { pause(); return }
    raf = requestAnimationFrame(tick)
  }
  function play() {
    if (!cut?.shots.length) return
    if (t >= total() - 0.01) { t = 0; at = -1; seek(0) }
    playing = true
    last = performance.now()
    el.classList.add("playing")
    $(".vv-play").innerHTML = PAUSE
    $(".vv-play").setAttribute("aria-label", "Pause")
    raf = requestAnimationFrame(tick)
  }
  function pause() {
    playing = false
    cancelAnimationFrame(raf)
    el.classList.remove("playing")
    $(".vv-play").innerHTML = PLAY
    $(".vv-play").setAttribute("aria-label", "Play")
    el.querySelectorAll(".vv-layer img").forEach((i) => i.getAnimations().forEach((a) => a.pause()))
  }
  $(".vv-play").onclick = () => (playing ? pause() : (el.querySelectorAll(".vv-layer img").forEach((i) => i.getAnimations().forEach((a) => a.play())), play()))
  $(".vv-track").onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    at = -1
    seek(((e.clientX - r.left) / r.width) * total())
  }
  el.tabIndex = -1
  el.addEventListener("keydown", (e) => { if (e.key === " " && e.target === el) { e.preventDefault(); $(".vv-play").click() } })
  return {
    set(c) {
      const first = !cut
      cut = c
      $(".vv-cut-h h2").textContent = c?.title || "Rough cut"
      $(".vv-cut-h small").textContent = [c?.shots?.length ? `${c.shots.length} shot${c.shots.length === 1 ? "" : "s"}` : "", c?.music ? `music: ${c.music}` : ""].filter(Boolean).join(" · ")
      $(".vv-len").textContent = secs(total())
      $(".vv-track").innerHTML = (c?.shots ?? []).map((s, i) => `<li style="flex:${s.seconds}" class="${i === at ? "on" : ""}" title="${esc(s.card || s.says || s.caption || "")}"></li>`).join("")
      $(".vv-endcard").innerHTML = c?.end ? `<p>${esc(c.end)}</p>` : ""
      fit()
      // the first shot shows as soon as there is one; a playing cut goes on as more arrive
      if ((first || at < 0) && c?.shots?.length) { at = -1; seek(Math.min(t, total())) }
    },
    play, pause,
    close() { pause(); ro.disconnect(); el.innerHTML = "" },
  }
}
const PLAY = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>`
const PAUSE = `<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z" fill="currentColor"/></svg>`

/* ---------- a 3D environment: the place blocked out in shapes, lit for its time of day, under its sky; the camera
   moves as it asks (orbit, push, drift) until it's dragged, and an object new in the scene grows into place ---------- */
const SUN = { dawn: [0.35, 0.12, 0.8, 1.1], day: [0.2, 0.9, 0.4, 2.4], dusk: [-0.6, 0.12, 0.4, 1.2], night: [0.3, 0.6, -0.5, 0.25], studio: [0.4, 0.8, 0.6, 2] }
/** raea's engine on the web (raea-web: raea-runtime-render on wasm32 and WebGPU), served from raea's media bucket: too large
 *  for the dashboard's own files. Its build is pinned: a new one goes up beside it under its own commit. */
export const RAEA_WEB = "https://media.raea.io/web/ad67361/raea_web.js"

/** The scene drawn by raea's own engine, live in the page (raea3d/scene.tsx: the scene as raea's components, played by
 *  @raea/web), where the browser has WebGPU; three.js draws it where it hasn't, or when raea's engine won't start. */
export function sceneView(el) {
  if (!("gpu" in navigator) || localStorage.getItem("vb-three") === "1") return threeSceneView(el)
  el.classList.add("vv", "vv-scene")
  el.innerHTML = `<div class="vv-gl vv-raea"></div><header class="vv-h vv-scene-h"><h2></h2><small></small></header><p class="vv-load">Starting raea…</p>`
  const stage = el.querySelector(".vv-raea")
  let played = null, spec = null, fell = null, closed = false, starting = null
  const fall = () => {
    if (fell || closed) return fell
    played?.stop()
    played = null
    el.innerHTML = ""
    fell = threeSceneView(el)
    if (spec) void fell.set(spec)
    return fell
  }
  const ready = import("/vendor/raea3d/scene.js").then((m) => m, () => null)
  return {
    async set(s) {
      if (!s) return
      spec = s
      if (fell) return fell.set(s)
      el.querySelector(".vv-scene-h h2").textContent = s.title || "Scene"
      el.querySelector(".vv-scene-h small").textContent = [s.mood, s.objects?.length ? `${s.objects.length} things` : "", "drawn live by raea"].filter(Boolean).join(" · ")
      if (played) return played.set(s)
      // one engine however many parts of the scene arrive while it starts: it takes the latest once it's up
      starting ??= (async () => {
        const m = await ready
        if (closed) return
        if (!m) return void fall()
        try {
          played = await m.playScene(stage, spec, { engine: RAEA_WEB, onFirstFrame: () => el.querySelector(".vv-load")?.remove(), onError: () => fall() })
          if (closed) { played.stop(); played = null } else played.set(spec)
        } catch { fall() }
      })()
      return starting
    },
    /** raea draws on WebGPU, whose canvas isn't read back for a thumbnail */
    still() { return fell ? fell.still() : "" },
    close() { closed = true; played?.stop(); fell?.close(); el.innerHTML = "" },
  }
}

function threeSceneView(el) {
  el.classList.add("vv", "vv-scene")
  el.innerHTML = `<canvas class="vv-gl"></canvas><p class="vv-tip" hidden></p><header class="vv-h vv-scene-h"><h2></h2><small></small></header><p class="vv-load">Building the scene…</p>`
  const canvas = el.querySelector("canvas"), tip = el.querySelector(".vv-tip")
  let T = null, R, S, C, env = null, hemi, sun, ground, skyMesh, raf = 0, spec = null, dragged = 0, theta = 0, phi = 0, radius = 10, reach = 0, target = null, t0 = performance.now()
  const things = new Map()
  const lights = []
  const ready = import("/vendor/three.module.min.js").then((three) => {
    T = three
    R = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true })
    R.setPixelRatio(Math.min(2, devicePixelRatio))
    R.shadowMap.enabled = true
    R.shadowMap.type = T.PCFSoftShadowMap
    R.toneMapping = T.ACESFilmicToneMapping
    R.toneMappingExposure = 1.05
    S = new T.Scene()
    C = new T.PerspectiveCamera(40, 1, 0.1, 2000)
    hemi = new T.HemisphereLight(0xffffff, 0x444444, 0.9)
    sun = new T.DirectionalLight(0xffffff, 2)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 300 })
    sun.shadow.bias = -0.0004
    S.add(hemi, sun, sun.target)
    target = new T.Vector3()
    el.querySelector(".vv-load").remove()
    const ro = new ResizeObserver(size)
    ro.observe(el)
    el._ro = ro
    size()
    loop()
  }, () => { el.querySelector(".vv-load").textContent = "3D didn't load here." })
  function size() {
    const w = el.clientWidth || 1, h = el.clientHeight || 1
    R.setSize(w, h, false)
    C.aspect = w / h
    C.updateProjectionMatrix()
  }
  const col = (h) => new T.Color(h)
  function skyOf(top, bottom) {
    const g = new T.SphereGeometry(900, 32, 16)
    const m = new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: lifted(top, 0.06) }, bottom: { value: lifted(bottom, 0.2) } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: "uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = smoothstep(-.15, .85, vP.y); gl_FragColor = vec4(mix(bottom, top, h), 1.); }" })
    return new T.Mesh(g, m)
  }
  /** the sky, the ground and the light: drawn again only when they change */
  function setEnv(s) {
    const key = JSON.stringify([s.sky, s.fog, s.ground, s.light])
    if (key === env) return
    env = key
    if (skyMesh) { S.remove(skyMesh); skyMesh.geometry.dispose(); skyMesh.material.dispose() }
    skyMesh = skyOf(s.sky.top, s.sky.bottom)
    S.add(skyMesh)
    // the fog is the horizon's colour, so the place fades into the sky rather than into black
    S.fog = s.fog > 0 ? new T.FogExp2(lifted(s.sky.bottom, 0.2), 0.002 + s.fog * 0.03) : null
    if (ground) { S.remove(ground); ground.geometry.dispose(); ground.material.dispose(); ground = null }
    if (s.ground.kind !== "none") {
      const water = s.ground.kind === "water"
      const mat = new T.MeshStandardMaterial({ color: lifted(s.ground.color, 0.12), roughness: water ? 0.18 : s.ground.kind === "snow" ? 0.95 : 0.88, metalness: water ? 0.25 : 0 })
      ground = new T.Mesh(new T.CircleGeometry(600, 64), mat)
      ground.rotation.x = -Math.PI / 2
      ground.receiveShadow = true
      S.add(ground)
    }
    const [x, y, z, k] = SUN[s.light.time] ?? SUN.day
    sun.position.set(x * 60, y * 60, z * 60)
    sun.color = col(s.light.color)
    sun.intensity = k
    // the sky's colour lights the place, lifted toward white: a night sky is near black, and a fill of its own colour
    // left the shapes as silhouettes (12-02, a storm at night came out almost all black)
    const night = s.light.time === "night"
    if (night) { sun.intensity = 0.8; sun.color = col(s.light.color).lerp(new T.Color(0xffffff), 0.35) }
    hemi.color = col(s.sky.top).lerp(new T.Color(0xffffff), night ? 0.5 : 0.25)
    hemi.groundColor = col(s.ground.color).lerp(new T.Color(0xffffff), night ? 0.15 : 0)
    hemi.intensity = night ? 0.95 : 0.8
    R.toneMappingExposure = night ? 1.35 : 1.05
  }
  /** a blockout is for seeing the shapes: nothing is darker than a dark grey, whatever colour it was given */
  function lifted(hex, least = 0.16) {
    const c = col(hex), hsl = {}
    c.getHSL(hsl)
    return hsl.l < least ? c.setHSL(hsl.h, hsl.s, least) : c
  }
  function mat(o, extra = {}) {
    return new T.MeshStandardMaterial({ color: o.glow ? col(o.color) : lifted(o.color), roughness: 0.78, metalness: 0.02, ...(o.glow ? { emissive: col(o.color), emissiveIntensity: 1.6 } : {}), ...extra })
  }
  /** one object as shapes: its base at `at`, its size its width, height and depth */
  function build(o) {
    const [w, h, d] = o.size, g = new T.Group()
    const add = (geo, m, y = 0, x = 0, z = 0) => { const me = new T.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = true; me.receiveShadow = true; g.add(me); return me }
    const k = o.kind
    if (k === "box" || k === "slab") add(new T.BoxGeometry(w, h, d), mat(o), h / 2)
    else if (k === "sphere") { const me = add(new T.SphereGeometry(0.5, 32, 20), mat(o), h / 2); me.scale.set(w, h, d) }
    else if (k === "cylinder") { const me = add(new T.CylinderGeometry(0.5, 0.5, 1, 32), mat(o), h / 2); me.scale.set(w, h, d) }
    // a glowing cone is a beam of light (a lighthouse's, a spotlight's): a see-through shaft, not a solid
    else if (k === "cone" && o.glow) { const me = add(new T.ConeGeometry(0.5, 1, 32, 1, true), new T.MeshBasicMaterial({ color: col(o.color), transparent: true, opacity: 0.09, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }), h / 2); me.scale.set(w, h, d); me.castShadow = false; me.receiveShadow = false }
    else if (k === "cone") { const me = add(new T.ConeGeometry(0.5, 1, 32), mat(o), h / 2); me.scale.set(w, h, d) }
    else if (k === "torus") { const me = add(new T.TorusGeometry(0.36, 0.14, 16, 48), mat(o), h / 2); me.scale.set(w, h, d) }
    else if (k === "rock") { const me = add(new T.DodecahedronGeometry(0.5, 0), mat(o, { flatShading: true, roughness: 0.95 }), h * 0.4); me.scale.set(w, h, d); me.rotation.set(0.4, o.turn, 0.2) }
    else if (k === "tree") {
      add(new T.CylinderGeometry(w * 0.06, w * 0.09, h * 0.4, 10), new T.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.9 }), h * 0.2)
      const crown = add(new T.ConeGeometry(0.5, 1, 12), mat(o, { flatShading: true }), h * 0.4 + h * 0.3)
      crown.scale.set(w, h * 0.62, d || w)
    } else if (k === "figure") {
      const m = mat(o)
      const body = add(new T.CapsuleGeometry(0.5, 1, 6, 16), m, h * 0.42)
      body.scale.set(w * 0.8, h * 0.32, Math.max(0.2, d) * 0.9)
      const head = add(new T.SphereGeometry(0.5, 20, 14), m, h * 0.9)
      head.scale.setScalar(Math.min(w, h * 0.14) * 0.9)
    } else if (k === "building") {
      add(new T.BoxGeometry(w, h, d), mat({ ...o, glow: false }), h / 2)
      // its windows: lit when it glows (a city at night), dark glass otherwise
      const rows = Math.max(1, Math.floor(h / 3.2)), cols = Math.max(1, Math.floor(w / 2.4))
      const win = new T.MeshStandardMaterial({ color: o.glow ? 0xffd9a0 : 0x2a3340, emissive: o.glow ? 0xffc477 : 0x000000, emissiveIntensity: o.glow ? 1.4 : 0, roughness: 0.3, metalness: 0.4 })
      const pane = new T.PlaneGeometry(Math.min(1.4, w / cols * 0.55), 1.6)
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (o.glow && (r * 7 + c * 3) % 5 === 0) continue
        const p = new T.Mesh(pane, win)
        p.position.set(-w / 2 + (c + 0.5) * (w / cols), 1.8 + r * 3.2, d / 2 + 0.02)
        g.add(p)
      }
    } else if (k === "lamp") {
      add(new T.SphereGeometry(0.5, 20, 14), mat({ ...o, glow: true }), h / 2).scale.set(w, h, d)
    } else if (k === "text") {
      const c = document.createElement("canvas"), x = c.getContext("2d")
      c.width = 1024; c.height = 256
      x.font = "600 150px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = o.color
      x.fillText(o.text ?? o.label, 512, 128)
      const sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false }))
      sp.scale.set(Math.max(2, w * 4), Math.max(0.5, w), 1)
      sp.position.y = h / 2
      g.add(sp)
    }
    // what glows lights what's around it (a few lights at most: they're costly)
    if ((o.glow || k === "lamp") && lights.length < 8) {
      const L = new T.PointLight(col(o.color), 14, Math.max(8, h * 6), 1.6)
      L.position.set(0, k === "lamp" ? h / 2 : h * 0.8, 0)
      g.add(L)
      lights.push(L)
    }
    g.position.set(o.at[0], o.at[1], o.at[2])
    g.rotation.y = ((o.turn ?? 0) * Math.PI) / 180
    g.userData = { o, born: performance.now() }
    return g
  }
  function drop(g) {
    S.remove(g)
    g.traverse((m) => { if (m.isLight) lights.splice(lights.indexOf(m), 1); m.geometry?.dispose(); m.material?.map?.dispose(); m.material?.dispose?.() })
  }
  function aim(s, jump) {
    const [fx, fy, fz] = s.camera.from, [tx, ty, tz] = s.camera.to
    target.set(tx, ty, tz)
    const v = new T.Vector3(fx - tx, fy - ty, fz - tz)
    radius = Math.max(1.5, v.length())
    theta = Math.atan2(v.x, v.z)
    phi = Math.acos(Math.min(0.999, Math.max(-0.2, v.y / radius)))
    C.fov = (2 * Math.atan(12 / s.camera.lens) * 180) / Math.PI
    C.updateProjectionMatrix()
    if (jump) t0 = performance.now()
  }
  /** how far back the camera has to be for most of the place to be in the frame (a scene the model framed too
   *  tight still shows the place; one framed wide is left as it is) */
  function frame() {
    const b = new T.Box3()
    // from what the scene says (the meshes are still growing in): each thing stands on its point, its size up
    for (const o of spec?.objects ?? []) if (o.kind !== "text") { const [x, y, z] = o.at, [w, h, d] = o.size; b.expandByPoint(new T.Vector3(x - w / 2, y, z - d / 2)).expandByPoint(new T.Vector3(x + w / 2, y + h, z + d / 2)) }
    if (b.isEmpty()) return
    const sp = b.getBoundingSphere(new T.Sphere())
    const half = (C.fov * Math.PI) / 360
    reach = Math.min(300, (sp.radius * 0.8) / Math.sin(Math.min(half, half * C.aspect)) + target.distanceTo(sp.center) * 0.5)
  }
  function loop() {
    raf = requestAnimationFrame(loop)
    // off the stage (another view is up), it draws nothing
    if (document.hidden || !spec || el.hidden || !el.isConnected) return
    const now = performance.now(), t = (now - t0) / 1000, free = now - dragged > 4000
    if (free && radius < reach - 0.05) radius += (reach - radius) * 0.04
    let th = theta, r = radius, ph = phi
    // the camera's own move, until they take it
    if (free && !still()) {
      const m = spec.camera.move
      if (m === "orbit") th = theta + t * 0.05
      else if (m === "push") r = radius * (1 - 0.18 * (0.5 - 0.5 * Math.cos(t * 0.25)))
      else if (m === "drift") { th = theta + Math.sin(t * 0.18) * 0.12; ph = phi + Math.sin(t * 0.13) * 0.03 }
    }
    C.position.set(target.x + r * Math.sin(ph) * Math.sin(th), target.y + r * Math.cos(ph), target.z + r * Math.sin(ph) * Math.cos(th))
    C.lookAt(target)
    // what just arrived grows into place
    for (const g of things.values()) {
      const a = Math.min(1, (now - g.userData.born) / 650)
      if (a < 1) { const e = 1 - Math.pow(1 - a, 3); g.scale.setScalar(Math.max(0.001, e)) } else if (g.scale.x !== 1) g.scale.setScalar(1)
    }
    if (ground && spec.ground.kind === "water") ground.material.roughness = 0.16 + 0.04 * Math.sin(t * 0.8)
    R.render(S, C)
  }
  // drag to look around, the wheel to come closer; the camera's own move waits 4 s after
  let down = null
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, th: theta, ph: phi }; canvas.setPointerCapture(e.pointerId); dragged = performance.now() })
  canvas.addEventListener("pointermove", (e) => {
    if (down) {
      theta = down.th - (e.clientX - down.x) * 0.006
      phi = Math.min(1.5, Math.max(0.12, down.ph - (e.clientY - down.y) * 0.004))
      dragged = performance.now()
      t0 = performance.now()
      return
    }
    hover(e)
  })
  canvas.addEventListener("pointerup", () => { down = null })
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); radius = Math.min(400, Math.max(1.5, radius * (1 + e.deltaY * 0.001))); dragged = performance.now() }, { passive: false })
  /** what's under the pointer: its name */
  function hover(e) {
    if (!T || !spec) return
    const r = canvas.getBoundingClientRect()
    const ray = new T.Raycaster()
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), C)
    const hit = ray.intersectObjects([...things.values()], true)[0]
    let g = hit?.object
    while (g && !g.userData?.o) g = g.parent
    const label = g?.userData?.o?.label
    tip.hidden = !label
    if (label) { tip.textContent = label; tip.style.left = `${e.clientX - r.left + 14}px`; tip.style.top = `${e.clientY - r.top + 10}px` }
  }
  return {
    async set(s) {
      if (!s) return
      await ready
      if (!T) return
      const first = !spec
      const moved = !spec || JSON.stringify(spec.camera) !== JSON.stringify(s.camera)
      spec = s
      el.querySelector(".vv-scene-h h2").textContent = s.title || "Scene"
      el.querySelector(".vv-scene-h small").textContent = [s.mood, s.objects?.length ? `${s.objects.length} things` : ""].filter(Boolean).join(" · ")
      setEnv(s)
      if (moved) aim(s, first)
      // by id: what stays stays, what changed is built again, what's gone goes
      const ids = new Set((s.objects ?? []).map((o) => o.id))
      for (const [id, g] of things) if (!ids.has(id)) { drop(g); things.delete(id) }
      for (const o of s.objects ?? []) {
        const had = things.get(o.id)
        if (had && JSON.stringify(had.userData.o) === JSON.stringify(o)) continue
        if (had) drop(had)
        const g = build(o)
        if (had) g.userData.born = 0
        things.set(o.id, g)
        S.add(g)
      }
      frame()
    },
    /** the scene as a picture, for the list's thumbnail */
    still() { try { return R ? canvas.toDataURL("image/jpeg", 0.6) : "" } catch { return "" } },
    close() {
      cancelAnimationFrame(raf)
      el._ro?.disconnect()
      for (const g of things.values()) drop(g)
      things.clear()
      R?.dispose()
      el.innerHTML = ""
    },
  }
}

export const VIEWS_CSS = `
.vv { position: absolute; inset: 0; overflow: auto; scrollbar-width: thin; color: var(--ink); }
.vv-h { display: flex; align-items: baseline; gap: 14px; padding: 28px 36px 0; }
.vv-h h2 { margin: 0; font: 600 22px/1.2 var(--sans); letter-spacing: -.02em; }
.vv-h small { color: var(--ink-3); font-size: 13px; }
/* the storyboard */
.vv-frames { list-style: none; margin: 0; padding: 22px 36px 48px; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 30px 22px; }
.vv-frames.tall { grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); }
.vv-frame { animation: vv-in .6s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d); display: grid; gap: 6px; align-content: start; }
.vv-shot { position: relative; border-radius: 10px; overflow: hidden; background: var(--col, #f1efea); box-shadow: 0 0 0 1px var(--line, #e6e5e1); }
.vv-shot img { width: 100%; height: 100%; object-fit: cover; display: block; }
.vv-drawn { position: absolute; inset: 0; margin: 0; display: grid; place-items: center; padding: 10%; text-align: center; font: 400 14px/1.45 var(--sans); color: var(--ink-3, #6e6d74); background: var(--col, #f1efea); }
.vv-n, .vv-s { position: absolute; bottom: 8px; font: 500 11px var(--mono); font-style: normal; padding: 1px 7px; border-radius: 6px; background: rgba(0,0,0,.55); color: #eee; }
.vv-n { left: 8px; } .vv-s { right: 8px; }
.vv-what { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--ink-2); }
.vv-cam { font-size: 11.5px; letter-spacing: .04em; text-transform: uppercase; color: var(--ink-4); }
.vv-frame q { font-size: 13.5px; color: var(--ink); quotes: "“" "”"; }
@keyframes vv-in { from { opacity: 0; transform: translateY(14px) scale(.98); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }
/* the mood board */
.vv-mood { display: grid; grid-template-columns: minmax(280px, 5fr) 7fr; grid-template-rows: 1fr auto; gap: 28px 40px; padding: 40px 40px 32px; box-sizing: border-box; overflow: hidden; }
.vv-mood-l { display: flex; flex-direction: column; gap: 18px; min-height: 0; overflow: auto; }
.vv-mood-t { margin: 0; font: 650 38px/1.05 var(--sans); letter-spacing: -.035em; }
.vv-feel { margin: 0; font-size: 16px; line-height: 1.6; color: var(--ink-2); max-width: 34em; }
.vv-words { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 18px; }
.vv-words li { font: 500 26px/1.2 var(--sans); letter-spacing: -.02em; color: var(--ink); animation: vv-in .7s cubic-bezier(.2,.8,.2,1) both; animation-delay: var(--d); }
.vv-words li:nth-child(3n+2) { color: var(--ink-3); font-style: italic; }
.vv-type { margin: 6px 0 0; font-size: 30px; line-height: 1.2; color: var(--ink); }
.vv-type:empty { display: none; }
.vv-notes { margin: 0; padding: 0 0 0 1.1em; color: var(--ink-3); font-size: 13.5px; line-height: 1.55; }
.vv-pics { min-height: 0; overflow: hidden; columns: 3 160px; column-gap: 12px; }
.vv-mood[data-pics="0"] .vv-pics { display: none; } .vv-mood[data-pics="0"] { grid-template-columns: 1fr; }
.vv-pics figure { margin: 0 0 12px; break-inside: avoid; border-radius: 10px; overflow: hidden; animation: vv-in .7s cubic-bezier(.2,.8,.2,1) both; }
.vv-pics img { width: 100%; display: block; }
.vv-pal { grid-column: 1 / -1; list-style: none; margin: 0; padding: 0; display: flex; gap: 0; height: 92px; border-radius: 12px; overflow: hidden; }
.vv-pal:empty { display: none; }
.vv-pal li { flex: 1; background: var(--c); display: flex; flex-direction: column; justify-content: flex-end; padding: 8px 10px; animation: vv-grow .8s cubic-bezier(.2,.8,.2,1) both; transform-origin: bottom; }
.vv-pal span { font: 600 12px var(--sans); color: var(--on); }
.vv-pal small { font: 11px var(--mono); color: var(--on); opacity: .7; }
@keyframes vv-grow { from { transform: scaleY(0); } to { transform: none; } }
/* the rough cut */
.vv-cut { display: flex; flex-direction: column; overflow: hidden; outline: none; }
.vv-cut-h { order: -1; padding-bottom: 6px; }
.vv-screen { flex: 1; min-height: 0; display: grid; place-items: center; padding: 10px 36px; }
.vv-frame-box { position: relative; overflow: hidden; border-radius: 8px; background: #000; box-shadow: 0 30px 80px -30px rgba(0,0,0,.8); }
.vv-layers, .vv-layer { position: absolute; inset: 0; }
.vv-layer img { width: 100%; height: 100%; object-fit: cover; display: block; will-change: transform; }
.vv-layer.card { display: grid; place-items: center; background: radial-gradient(110% 80% at 50% 45%, #26262c, #0c0c0e); }
.vv-layer.card p { margin: 0; max-width: 78%; text-align: center; font: 600 clamp(16px, 2.6vw, 30px)/1.3 var(--sans); letter-spacing: -.02em; color: #f4f3f0; will-change: transform; }
.vv-sub { position: absolute; left: 8%; right: 8%; bottom: 7%; margin: 0; text-align: center; font: 500 clamp(13px, 1.5vw, 19px)/1.35 var(--sans); color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.9), 0 0 18px rgba(0,0,0,.6); opacity: 0; transition: opacity .2s; }
.vv-sub.on { opacity: 1; }
.vv-sub small { display: block; font-size: .65em; letter-spacing: .08em; text-transform: uppercase; opacity: .75; }
.vv-flash { position: absolute; inset: 0; background: #fff; opacity: 0; pointer-events: none; }
.vv-endcard[hidden] { display: none; }
.vv-endcard { position: absolute; inset: 0; display: grid; place-items: center; background: #0b0b0d; animation: vv-in .5s both; }
.vv-endcard p { margin: 0; font: 650 clamp(18px, 2.4vw, 30px)/1.2 var(--sans); color: #fff; letter-spacing: -.02em; }
.vv-bar { display: flex; align-items: center; gap: 12px; padding: 8px 36px 22px; }
.vv-play { width: 38px; height: 38px; flex: none; border: 0; border-radius: 99px; background: var(--ink); color: var(--page); display: grid; place-items: center; cursor: pointer; }
.vv-time, .vv-len { font: 12px var(--mono); color: var(--ink-3); min-width: 44px; }
.vv-len { text-align: right; }
.vv-track { flex: 1; list-style: none; margin: 0; padding: 0; display: flex; gap: 3px; height: 26px; position: relative; cursor: pointer; }
.vv-track li { min-width: 3px; border-radius: 4px; background: color-mix(in srgb, var(--ink) 14%, transparent); transition: background .2s; }
.vv-track li.on { background: color-mix(in srgb, var(--ink) 42%, transparent); }
.vv-track::after { content: ""; position: absolute; top: -4px; bottom: -4px; width: 2px; border-radius: 2px; left: calc(var(--p, 0) * 100%); background: var(--accent, #f0612e); }
/* the scene */
.vv-scene { overflow: hidden; background: #0b0b0d; }
.vv-gl { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: grab; touch-action: none; }
.vv-gl:active { cursor: grabbing; }
.vv-raea { overflow: hidden; }
.vv-scene-h { position: absolute; left: 0; top: 0; right: 0; padding-bottom: 40px; pointer-events: none; text-shadow: 0 1px 12px rgba(0,0,0,.45); color: #fff; background: linear-gradient(rgba(6,6,10,.55), transparent); }
.vv-scene-h small { color: rgba(255,255,255,.75); }
.vv-tip { position: absolute; margin: 0; padding: 4px 9px; border-radius: 7px; background: rgba(10,10,12,.78); color: #fff; font-size: 12.5px; pointer-events: none; backdrop-filter: blur(8px); }
.vv-tip[hidden] { display: none; }
.vv-load { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: var(--ink-3); }
@media (prefers-reduced-motion: reduce) { .vv-frame, .vv-words li, .vv-pics figure, .vv-pal li { animation: none; } }
`
