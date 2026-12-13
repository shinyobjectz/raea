import { cleanLabels } from "../model/labels.ts"
import type { Item } from "../model/types.ts"
import { isScript, scriptSummary, type Script } from "../script/script.ts"

// An item from an agent's feed_post (or feed_propose), as the feed stamps it: the host has already put the file where
// the page serves it (media, under public/media) and measured its duration. The author is the connection, never the
// agent's say.

export interface Posted {
  type: string
  title: string
  media?: string
  duration?: number
  source?: string
  replaces?: string
  /** a new version: one line on what changed, shown on its card beside the picture */
  changed?: string
  controls?: { keys: string; does: string }[]
  /** play: a playable ad's exported page, by its media path (host/playable.ts) */
  page?: string
  /** raea rendered it (a manifest came with the file) */
  raeaMade?: boolean
  /** a deliverable: tagged export (model/table.ts) */
  export?: boolean
  /** ready to share: tagged final, offered first for a review link (share/finals.ts) */
  final?: boolean
  tags?: string[]
  uses?: { library: string; path: string }[]
  /** an artifact: one line on what the agent wants from the person */
  ask?: string
  /** read: a NAME.script.ts as raea spec read it, or a .md's text (hub.ts textPost), and the file it came from */
  script?: Script
  text?: string
  file?: string
  /** a scene (type "scene"): each file it shows, absolute paths in order (hub.ts scenePost), and what each is called */
  entries?: { file: string; title?: string; kind?: string; export?: string }[]
  /** a storyboard of stills (look with files): every frame's media, in order */
  medias?: string[]
  /** with replaces: the ids of the comments on that item this version settles (model/tasks.ts answering) */
  answers?: string[]
  /** the agent's labels on what it made, as it sent them (raea docs/callouts.feature CO2a): cleaned here, and a post
   *  with one that can't be read is refused with why */
  labels?: unknown
  /** a plugin item (the host checked it, hub.ts): the plugin, its item view, and the JSON it reads */
  pluginName?: string
  view?: string
  data?: unknown
}

/** Tags as an agent gave them: trimmed, no empties, each once, `export` added for a deliverable and `final` for a piece
 *  ready to share. */
export function cleanTags(tags: unknown, exported?: boolean, final?: boolean): string[] {
  const list = Array.isArray(tags) ? tags.map((t) => String(t).trim().replace(/^#/, "")).filter(Boolean) : []
  return [...new Set([...list, ...(exported ? ["export"] : []), ...(final ? ["final"] : [])])]
}

/** A scene entry's name from its file: "props/coffee-mug.glb" reads "Coffee mug". */
export const sceneTitle = (file: string) =>
  (file.split(/[\\/]/).pop() ?? file)
    .replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase())

let seq = 0
const KIND = { watch: "video", look: "image", listen: "audio" } as const

export function postedItem(p: Posted, project: string, connection: string, when = new Date().toISOString()): Item {
  const tags = cleanTags(p.tags, p.export, p.final === true)
  const { labels, refused } = cleanLabels(p.labels)
  if (refused.length) throw new Error(`labels: ${refused.join("; ")}`)
  const uses = Array.isArray(p.uses) ? p.uses.filter((u) => u && typeof u.library === "string" && typeof u.path === "string") : []
  const base = {
    id: `i-acp-${Date.now().toString(36)}-${++seq}`,
    title: p.title,
    project,
    status: "posted" as const,
    about: [],
    when,
    notes: [],
    connection,
    ...(p.replaces ? { replaces: p.replaces } : {}),
    // an agent's next version says what it changed; the card keeps the picture as its preview
    ...(p.replaces && typeof p.changed === "string" && p.changed.trim() ? { edited: { by: "agent" as const, said: p.changed.trim().slice(0, 200) } } : {}),
    ...(tags.length ? { tags } : {}),
    ...(uses.length ? { uses } : {}),
    ...(labels.length ? { labels } : {}),
  }
  const media = (kind: "video" | "image" | "audio") => (p.media ? [{ library: "l-renders", path: p.media, kind, storage: "local" as const, raeaMade: !!p.raeaMade }] : [])
  switch (p.type) {
    case "watch":
      return { ...base, type: "watch", duration: p.duration ?? 0, media: media(KIND.watch), component: { template: "review" } }
    case "listen":
      return { ...base, type: "listen", duration: p.duration ?? 0, media: media(KIND.listen), component: { template: "review" } }
    case "look": {
      // several stills are a storyboard: the detail view opens on them side by side
      const frames = Array.isArray(p.medias) && p.medias.length > 1 ? p.medias.map((path) => ({ library: "l-renders", path, kind: "image" as const, storage: "local" as const, raeaMade: !!p.raeaMade })) : media(KIND.look)
      return { ...base, type: "look", media: frames, component: { template: frames.length > 1 ? "storyboard" : "canvas" } }
    }
    case "read": {
      const file = p.file ? { file: p.file } : {}
      // a script: raea's one Script (NAME.script.ts), shown as a screenplay or an A/V table
      if (p.script !== undefined) {
        if (!isScript(p.script)) throw new Error("a script is a NAME.script.ts whose default export is script({ title, scenes: [{ heading, beats: [{ onScreen, … }] }] }) from \"raea/brief\"")
        return { ...base, type: "read", doc: "", summary: scriptSummary(p.script), script: p.script, ...file, media: [], component: { template: "read" } }
      }
      if (typeof p.text !== "string" || !p.text.trim()) throw new Error("read is posted with its file: a NAME.script.ts (a script), or a .md (prose): feed_post { type: \"read\", file: \"/abs/path/spot.script.ts\" }")
      const summary = p.text.replace(/^#.*$/gm, "").replace(/\s+/g, " ").trim().slice(0, 280)
      return { ...base, type: "read", doc: "", summary, text: p.text, ...file, media: [], component: { template: "read" } }
    }
    case "play":
      return { ...base, type: "play", game: p.title, controls: p.controls ?? [], source: p.source, ...(p.page ? { page: p.page } : {}), media: [], component: { template: "play" } }
    case "scene": {
      const entries = (Array.isArray(p.entries) ? p.entries : []).filter((e) => e && typeof e.file === "string" && e.file)
      if (!entries.length) throw new Error("a scene is posted with its file: a 3D composition's or component's .tsx, or a model (feed_post { type: \"scene\", file: \"/abs/path/kitchen.tsx\" }); files adds more, as a board")
      return {
        ...base,
        type: "scene",
        entries: entries.map((e, i) => ({ id: `e${i + 1}`, file: e.file, title: (e.title ?? "").trim() || sceneTitle(e.file), ...(e.kind ? { kind: e.kind } : {}), ...(e.export ? { export: e.export } : {}) })),
        media: [],
        component: { template: "scene" },
      }
    }
    case "artifact": {
      if (!p.source || !/\.tsx$/.test(p.source)) throw new Error("an artifact is posted with its .tsx file: feed_post { type: \"artifact\", file: \"/abs/path/picker.tsx\" }")
      return { ...base, type: "artifact", source: p.source, ask: typeof p.ask === "string" && p.ask.trim() ? p.ask.trim().slice(0, 300) : p.title, media: [], component: { template: "artifact" } }
    }
    case "plugin": {
      if (!p.pluginName || !p.view) throw new Error("a plugin item names its plugin and view: feed_post { type: \"plugin\", plugin: \"@you/raea-moodboard#moodboard\", file: \"/abs/board.json\" }")
      return { ...base, type: "plugin", plugin: p.pluginName, view: p.view, data: p.data, media: [], component: { template: "plugin" } }
    }
  }
  throw new Error(`feed_post can't post a ${p.type} item: watch, look, listen, play, scene, read, artifact or plugin`)
}
