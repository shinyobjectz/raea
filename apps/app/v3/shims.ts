// What raea's DOM (sdk/ui) lacks that raea cloud's dashboard uses, found running it in the window (docs/app-v3.md).
// Each belongs in sdk/ui's DOM; kept here until it moves there.

const E = (globalThis as { Element?: { prototype: Element } }).Element?.prototype as (Element & { insertAdjacentHTML?: unknown }) | undefined

// a <style> parsed from HTML isn't read by the window's styling (sheets are parsed when a style element's text is set
// on the wire): rebuilt as the dev loader adds them
const restyled = (k: Node): Node => {
  if (k.nodeType === 1 && (k as Element).localName === "style") {
    const st = document.createElement("style")
    st.textContent = k.textContent
    return st
  }
  return k
}

if (E && typeof E.insertAdjacentHTML !== "function") {
  E.insertAdjacentHTML = function (this: Element, pos: string, html: string) {
    const t = document.createElement("div")
    t.innerHTML = html
    const kids = [...t.childNodes].map(restyled)
    const p = String(pos).toLowerCase()
    if (p === "beforebegin") kids.forEach((k) => this.parentNode?.insertBefore(k, this))
    else if (p === "afterbegin") { const f = this.firstChild; kids.forEach((k) => this.insertBefore(k, f)) }
    else if (p === "beforeend") kids.forEach((k) => this.appendChild(k))
    else if (p === "afterend") { const n = this.nextSibling; kids.forEach((k) => this.parentNode?.insertBefore(k, n)) }
  }
}

// document.head isn't on the page's wire: a <style> put there styles nothing, so the head is the body
try { Object.defineProperty(document, "head", { configurable: true, get: () => document.body }) } catch { /* already defined */ }

// Element.animate (Web Animations): the window has getAnimations() but no animate(), and the dashboard animates as a
// review opens, as the grid regroups, as edits are sent. Without it the call throws and what follows never runs (the
// review's files never loaded). Here an animation is over as soon as it starts: the element shows its own style, which
// is what a browser shows once an animation without fill has ended. finished and onfinish still settle, so code waiting
// on them carries on.
type Anim = { finished: Promise<Anim>; onfinish: ((e: unknown) => void) | null; playState: string; currentTime: number | null; cancel(): void; finish(): void; play(): void; pause(): void; reverse(): void; addEventListener(t: string, f: (e: unknown) => void): void; removeEventListener(): void }
const EA = E as (Element & { animate?: unknown }) | undefined
if (EA && typeof EA.animate !== "function") {
  EA.animate = function (this: Element) {
    let done: ((e: unknown) => void) | null = null
    const a: Anim = {
      finished: undefined as unknown as Promise<Anim>,
      playState: "finished",
      currentTime: null,
      cancel() {},
      finish() {},
      play() {},
      pause() {},
      reverse() {},
      addEventListener(t, f) { if (t === "finish") queueMicrotask(() => f({ type: "finish", target: a })) },
      removeEventListener() {},
      get onfinish() { return done },
      set onfinish(f) { done = f; if (f) queueMicrotask(() => f({ type: "finish", target: a })) },
    }
    a.finished = Promise.resolve(a)
    return a
  }
}

// HTMLMediaElement.buffered: the window's media element has none, and the player reads it on every frame. The host
// decodes the file itself, so nothing is buffered here to say: empty ranges.
const M = (globalThis as { HTMLMediaElement?: { prototype: object } }).HTMLMediaElement?.prototype
if (M && !("buffered" in M)) Object.defineProperty(M, "buffered", { configurable: true, get: () => ({ length: 0, start: () => 0, end: () => 0 }) })
