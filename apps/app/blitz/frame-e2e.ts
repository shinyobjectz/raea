// The e2e build's probe in the artifact frame (blitz/frame.tsx, BLITZ_E2E=1; docs/app.feature AP5): the frame is its own
// document and JS context, so the page (blitz/e2e.ts, e2e.frame) asks it over postMessage for an element by its
// data-testid, and it answers with the boxes in its own coordinates. Clicks still go through the window.
addEventListener("message", (e: MessageEvent) => {
  const q = e.data as { type?: string; id?: number; testid?: string }
  if (q?.type !== "raea:e2e-query") return
  const els = [...document.querySelectorAll("[data-testid]")].filter((el) => el.getAttribute("data-testid") === q.testid)
  const found = els.map((el) => {
    const r = el.getBoundingClientRect()
    // its attributes too, as the page's own elements say them (e2e.ts info): toBeEnabled and toHaveAttribute read them
    const attrs: Record<string, string> = {}
    for (const a of el.getAttributeNames()) attrs[a] = el.getAttribute(a) ?? ""
    return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, visible: r.width > 0 && r.height > 0, text: el.textContent ?? "", attrs }
  })
  parent.postMessage({ type: "raea:e2e-found", id: q.id, found }, "*")
})
