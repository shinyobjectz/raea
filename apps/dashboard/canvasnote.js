// What a canvas (canvas.js) says to the agent, with no imports so bun's tests read it as the page does: the tags a
// person typed, and the notes as one message, each on its file, at its region or point, with its tags.

export const pct = (v) => `${Math.round(v * 100)}%`
/** the tags a person typed: words, with or without #, split on spaces or commas */
export const tagsOf = (s) => [...new Set(String(s).split(/[\s,]+/).map((t) => t.replace(/^#+/, "").toLowerCase()).filter((t) => /^[\p{L}\p{N}_-]{1,40}$/u.test(t)))]

/** where a canvas note is, as a person reads it beside the review's comments: its file, then its region or point */
export function noteWhere(n) {
  const name = String(n.name || "a picture").replace(/\.[a-z0-9]{2,4}$/i, "")
  const at = n.t != null ? ` at ${n.t.toFixed(1)} s` : ""
  if (n.box) return `${name}${at}, the region ${pct(n.box.x)}–${pct(n.box.x + n.box.w)} across, ${pct(n.box.y)}–${pct(n.box.y + n.box.h)} down`
  if (n.pin) return `${name}${at}, ${pct(n.pin.x)} across, ${pct(n.pin.y)} down`
  return `${name}${at}`
}

/** the notes as the agent reads them: each on its file, at its region or point (and moment), with its tags */
export function composeCanvas(notes, title) {
  if (!notes.length) return ""
  const where = (n) => {
    const at = n.t != null ? ` at ${n.t.toFixed(1)} s` : ""
    if (n.box) return `${at}, the region from ${pct(n.box.x)} to ${pct(n.box.x + n.box.w)} across and ${pct(n.box.y)} to ${pct(n.box.y + n.box.h)} down`
    if (n.pin) return `${at}, at ${pct(n.pin.x)} across and ${pct(n.pin.y)} down`
    return at
  }
  const lines = notes.map((n) => `- ${n.name} (${n.file})${where(n)}${n.tags?.length ? ` [${n.tags.map((t) => `#${t}`).join(" ")}]` : ""}: ${n.text}`)
  return `Notes on ${title}'s pictures, from its canvas. Each names the file and where on its picture (in percent of its width and height, from the top left); the tags are the person's names for those parts:\n${lines.join("\n")}`
}

/** where a pin on an item's own view is, for the agent (review.js: a pin handed from the stage by the feed's
 *  detail/blocks/handoff.tsx): on the picture (its part, its moment), or the point in a scene and what's wrong there */
export function placeWords(pin) {
  const pc = (v) => Math.round(v * 100)
  const sp = pin.space
  let w = sp?.point ? `In the scene at (${sp.point.map((v) => +Number(v).toFixed(2)).join(", ")})${sp.key ? `, on ${sp.key}` : ""}${sp.issue ? ` (${sp.issue})` : ""}` : `On the picture (${pc(pin.x)}% across, ${pc(pin.y)}% down)`
  if (pin.part) w += `, on ${pin.part}`
  if (pin.t != null) w += ` at ${pin.t.toFixed(1)} s`
  const m = pin.marks?.length ?? 0
  if (m) w += ` [I marked ${m === 1 ? "one thing" : `${m} things`} there]`
  return w
}
