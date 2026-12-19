// A review's comments: each one is pinned to a file and a time (or is about the whole thing: file and t null), may have
// a place on the picture (pin, as fractions) and what was drawn for it (marks, markup.js), and the link of a snapshot of
// that frame with the drawing (img). They stay in this browser (per project and per stop) until they're sent. Sending
// turns them into the one note the agent reads: "At 0:04.2 ...: ..." lines with each drawing's link, then the rest.
import { fmt } from "/player.js"

/** a file's lasting name: its URL without the signature, which changes every time the API signs it */
export const fileKey = (u) => String(u).replace(/[?#].*$/, "")

export function noteStore(key) {
  const k = `rv-notes:${key}`
  let aliases, data = { notes: [], general: "" }
  try { data = { ...data, ...JSON.parse(localStorage.getItem(k) || "{}") } } catch {}
  const save = () => { try { localStorage.setItem(k, JSON.stringify(data)) } catch {} }
  return {
    // Resolve older renderer-path notes for display without rewriting saved comments.
    setAliases(map) { aliases = map },
    get notes() { return aliases?.size ? data.notes.map(n => aliases.has(n.file) ? { ...n, file: aliases.get(n.file) } : n) : data.notes },
    get general() { return data.general },
    set general(v) { data.general = v; save() },
    add(file, t, text, extra = {}) { const n = { id: Math.random().toString(36).slice(2, 9), file, t, text, ...extra }; data.notes.push(n); save(); return n },
    set(id, patch) { const n = data.notes.find((x) => x.id === id); if (n) { Object.assign(n, patch); save() } },
    edit(id, text) { const n = data.notes.find((x) => x.id === id); if (n) { n.text = text; save() } },
    remove(id) { data.notes = data.notes.filter((x) => x.id !== id); save() },
    clear() { data = { notes: [], general: "" }; try { localStorage.removeItem(k) } catch {} },
  }
}

/** the notes in watching order: by file, then by time; the ones about the whole thing last */
export function ordered(notes, files) {
  const at = (n) => (n.file == null ? 1e6 : files.findIndex((f) => f.key === n.file))
  return notes.filter((n) => at(n) >= 0).sort((a, b) => at(a) - at(b) || (a.t ?? 0) - (b.t ?? 0))
}
const DREW = { pen: "a line", arrow: "an arrow", box: "a box" }
const where = (pin) => ` (${Math.round(pin[0] * 100)}% across, ${Math.round(pin[1] * 100)}% down)`

/** what the agent gets: the notes for every file, then the edits (each with its file and time), then the notes that
 *  ask for nothing (11-23: a comment is an edit unless it's marked a note) */
export function compose(notes, files, general) {
  const line = (n) => {
    // a comment on a passage of a document (review.js): its quote, so the agent knows which part
    if (n.quote) return `On “${n.quote}”: ${n.text.trim()}`
    // a pin on an item's own view (a picture, a scene: review.js placeWords)
    if (n.place) return `${n.place}: ${n.text.trim()}`
    if (n.file == null) return `On the whole thing: ${n.text.trim()}`
    const i = files.findIndex((f) => f.key === n.file)
    const drew = (n.marks || []).map((m) => DREW[m.k]).filter(Boolean)
    // the file by its name too (the audit 11-28: the agent spent minutes matching "File 1" to a file by its frames)
    const nm = files[i]?.name && !/^File \d+$/.test(files[i].name) ? ` (${files[i].name})` : ""
    const head = `${files.length > 1 ? `File ${i + 1}${nm} at` : `${nm ? `${nm.slice(2, -1)}, at` : "At"}`} ${fmt(n.t)}${n.pin ? where(n.pin) : ""}`
    const pic = n.img ? `\n  What I marked on the frame${drew.length ? ` (${[...new Set(drew)].join(", ")})` : ""}: ${n.img}` : drew.length ? ` [I drew ${[...new Set(drew)].join(", ")} on the frame]` : ""
    return `${head}: ${n.text.trim()}${pic}`
  }
  const all = ordered(notes, files)
  const edits = all.filter((n) => n.kind !== "note").map(line), said = all.filter((n) => n.kind === "note").map(line)
  const g = String(general || "").trim()
  return [
    // about the delivery as a whole, not something to do to each file (the audit 11-28: "For every one of the 10 files: I
    // only see 10 videos" read as a change to each)
    g ? `About the whole delivery:\n${g}` : "",
    edits.length ? `${g || said.length ? "To change:\n" : ""}${edits.join("\n")}` : "",
    said.length ? `Notes (nothing to change for these):\n${said.join("\n")}` : "",
  ].filter(Boolean).join("\n\n")
}

/* ---------- comments shown or hidden over the picture (Shane 11-28: "make sure comments can be hidden"): one choice
   for the review and the canvas, kept in this browser; hidden, the pins, drawings and markers go, never the notes ---------- */
const SHOWN = "raea.review.comments"
export const commentsShown = () => { try { return localStorage.getItem(SHOWN) !== "hidden" } catch { return true } }
export function showComments(on) { try { localStorage.setItem(SHOWN, on ? "shown" : "hidden") } catch {} }
/** the toggle's button: the eye says what a click does */
export const commentsButton = (glyph, cls, on = commentsShown()) => `<button type="button" class="${cls}" data-comments aria-pressed="${!on}" title="${on ? "Hide comments on the picture (H)" : "Show comments on the picture (H)"}" aria-label="${on ? "Hide comments" : "Show comments"}">${glyph(on ? "eye" : "eyeOff", 16)}</button>`
