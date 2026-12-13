// @raea/ui/react's mount, for a webview: v3/places.tsx mounts each of raea.app's own pages under an element it names
// by the window's id for it (`__wid`). Here the id is one this file hands out, and the tree is React DOM's.
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"

const byId = new Map<number, WeakRef<Element>>()
let next = 1
Object.defineProperty(Element.prototype, "__wid", {
  configurable: true,
  get(this: Element & { __widOwn?: number }) {
    if (this.__widOwn === undefined) {
      this.__widOwn = next++
      byId.set(this.__widOwn, new WeakRef(this))
    }
    return this.__widOwn
  },
})

/** Mounts a tree under the element with that id, committed at once as the window's is; returns the unmount. */
export function mount(element: ReactNode, at?: number, _opts: { dom?: boolean } = {}): () => void {
  const el = at === undefined ? document.body : byId.get(at)?.deref()
  if (!el) throw new Error("the element to draw in is gone")
  const root = createRoot(el)
  flushSync(() => root.render(element))
  return () => {
    root.unmount()
    if (at !== undefined) byId.delete(at)
  }
}
