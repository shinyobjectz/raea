// The dashboard palette stays the same for the existing pixel heads.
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

const original = "#f52e46"
const hex = value => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value)
export function spaceColor(space) {
  if (hex(space?.color)) return space.color
  return space?.id ? colourOf({ seed: space.id })[0] : original
}

// A project event can be new while the conversation itself is quiet. Only a
// current chat turn owns motion. Tool steps don't each trigger a new reaction.
export const pending = turn => turn?.status === "queued" || turn?.status === "in_progress"
export function replyActivity(turn) {
  if (!pending(turn)) return ""
  return turn.output?.at(-1)?.type === "message" ? "replying" : "thinking"
}
const activities = new Set(["listening", "thinking", "speaking", "replying"])
export const assistantTag = "raea-assistant"
export function assistant(color, size = 36, activity = "") {
  const live = activities.has(activity) ? ` activity="${activity}"` : ""
  return `<${assistantTag} aria-hidden="true" color="${hex(color) ? color : original}" size="${Number(size)}"${live}></${assistantTag}>`
}

// One drawing at every size, including the two notches in the taller ear.
const outline = "M242 338 Q244 333 244 314 C244 302 255 306 255 300 C255 295 245 295 245 287 C245 280 260 280 260 274 C260 268 246 266 247 258 L249 216 C250 199 268 194 279 206 L361 305 Q369 314 383 313 L404 313 Q411 313 419 307 L493 253 C505 244 522 256 519 270 L500 365 Q499 371 501 378 C526 452 476 517 405 517 H311 C226 517 178 418 231 353 Q240 343 242 338Z"
const motion = (type, seconds, values, times) =>
  `<animateTransform attributeName="transform" type="${type}" dur="${seconds}s" values="${values}" keyTimes="${times}" repeatCount="indefinite"/>`

function drawing(color, activity) {
  const c = color.slice(1).match(/../g).map(s => parseInt(s, 16))
  const tint = f => "#" + c.map(v => Math.min(255, Math.max(0, Math.round(f(v)))).toString(16).padStart(2,"0")).join("")
  const dark = tint(v => 1.02*v-20), soft = tint(v => .83*v+48)
  const eyes = c[0]*.21+c[1]*.72+c[2]*.07 > 200 ? "#242431" : "#fff"
  const listening = activity === "listening", thinking = activity === "thinking"
  const glance = thinking ? "0 -13;7 -16;7 -16;0 -13" : listening ? "5 -4;8 -8;8 -8;5 -4" : "0 0;-8 2;-8 2;0 0"
  const blink = activity ? motion("scale",4.4,"1 1;1 1;1 .065;1 1;1 1","0;.68;.702;.735;1") : ""
  const eye = (x,y,s) => `<g transform="translate(${x} ${y})"><g>${blink}
    <ellipse rx="53" ry="61" transform="rotate(${7*s})" fill="${eyes}"/>
    <g>${activity ? motion("translate",3.8,glance,"0;.32;.69;1") : ""}
      <ellipse cx="${s*(activity?12:16)}" cy="1" rx="21" ry="33" transform="rotate(${6*s})" fill="url(#iris)"/>
    </g></g></g>`
  const tilt = listening ? "-8;-4;-8" : thinking ? "3;6;3" : "0;1.8;0"
  const pose = activity ? motion("rotate",3.8,tilt.split(";").map(v=>v+" 355 409").join(";"),"0;.5;1") : ""
  const nod = activity ? motion("translate",2.6,"0 0;0 -8;0 0","0;.5;1") : ""
  const voice = activity === "speaking" ? `<g transform="translate(359 471)"><ellipse rx="17" ry="17" fill="${eyes}">
    ${motion("scale",1.15,"1 .22;1 1;.88 .52;1 1.16;1 .22;1 .22","0;.19;.32;.53;.76;1")}</ellipse></g>` : ""
  const dots = thinking ? [0,1,2].map(i=>`<circle cx="${359+i*48}" cy="223" r="17" fill="${color}">
    <animate attributeName="cy" values="223;223;190;223;223" keyTimes="0;${.04+.16*i};${.23+.16*i};${.45+.16*i};1" dur="1.65s" repeatCount="indefinite"/></circle>`).join("") : ""
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="125 125 460 460" width="100%" height="100%">
    <defs><linearGradient id="fur" x2="0" y2="1"><stop offset=".28" stop-color="${dark}"/><stop offset=".62" stop-color="${color}"/><stop offset="1" stop-color="${soft}"/></linearGradient>
    <linearGradient id="iris" x2="0" y2="1"><stop offset=".4" stop-color="${dark}"/><stop offset="1" stop-color="${soft}"/></linearGradient></defs>
    <g>${nod}<g>${pose}<path d="${outline}" fill="url(#fur)"/>
    <path d="M198 456l-11 3 M205 481l-27 16 M518 451l11 5 M507 478l25 18" stroke="url(#fur)" stroke-linecap="round" stroke-width="14"/>
    ${eye(287,417,1)}${eye(431,418,-1)}${voice}</g></g>${dots}</svg>`
}

// History shares a rasterizable, script-free still per color. Only the foreground
// reply has a live SVG. A voice dialog takes precedence over the chat beneath it.
const stills = new Map()
function portrait(color) {
  if (!stills.has(color)) stills.set(color, `url("data:image/svg+xml,${encodeURIComponent(drawing(color,""))}") center/contain no-repeat`)
  return stills.get(color)
}

function register() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  const visible = new Set()
  let playing = null
  function sync() {
    const candidates = [...visible]
    const next = document.hidden || reduced.matches ? null :
      candidates.find(el => el.closest("dialog[open]")) || candidates.at(-1) || null
    if (next === playing) return
    playing?.paint(false)
    playing = next
    playing?.paint(true)
  }
  const observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting && target.isConnected && target.active) visible.add(target)
      else visible.delete(target)
    }
    sync()
  })
  reduced.addEventListener("change", sync)
  document.addEventListener("visibilitychange", sync)

  customElements.define(assistantTag, class extends HTMLElement {
    static observedAttributes = ["activity","color","size"]
    get active() { return activities.has(this.getAttribute("activity")) }
    connectedCallback() {
      this.setAttribute("aria-hidden","true")
      const size = Number(this.getAttribute("size")) || 36
      this.style.cssText = `display:inline-block;flex:none;width:${size}px;height:${size}px;vertical-align:middle;pointer-events:none`
      this.paint(false)
      if (this.active) observer.observe(this)
    }
    disconnectedCallback() {
      observer.unobserve(this)
      if (visible.delete(this)) sync()
    }
    attributeChangedCallback(name, oldValue, value) {
      if (!this.isConnected || oldValue === value) return
      this.disconnectedCallback()
      this.connectedCallback()
    }
    paint(live) {
      const value = this.getAttribute("color")
      const color = hex(value) ? value : original
      if (!live) {
        this.shadowRoot?.replaceChildren()
        this.style.background = portrait(color)
        return
      }
      this.style.background = "none"
      const root = this.shadowRoot || this.attachShadow({mode:"open"})
      root.innerHTML = drawing(color, this.getAttribute("activity"))
      // A streamed text chunk can replace the row. Keep its motion in phase.
      root.firstChild.setCurrentTime(performance.now()/1000)
    }
  })
}
if (typeof customElements !== "undefined" && !customElements.get(assistantTag)) register()
