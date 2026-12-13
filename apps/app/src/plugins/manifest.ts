// A raea plugin's manifest (docs/ecosystem.feature EC1): the "raea" key of an npm package's package.json, read by the
// host when the person installs it (host/packages.ts) and shown to them before it runs. One format for the engine and
// the app: what a composition imports is the package itself (raea resolves the person's plugins after the project's
// own packages, engine/bundle edit.rs), and what the app runs is each contribution's .tsx in a sandboxed frame that
// talks to the app only through @raea/app, with the permissions and network domains the person approved.
//
//   "raea": {
//     "title": "Film grain",
//     "raea": ">=0.1.0",
//     "engine": { "imports": ["@you/raea-grain"] },
//     "app": {
//       "contributes": [
//         { "point": "tool", "id": "measure", "title": "Measure", "entry": "./app/Measure.tsx", "on": ["look", "watch", "model"],
//           "runs": "stage", "icon": "ruler", "key": "m", "hint": "Click two points: the distance between them" },
//         { "point": "panel", "id": "palette", "title": "Palette", "entry": "./app/Palette.tsx" },
//         { "point": "item", "id": "moodboard", "title": "Moodboard", "entry": "./app/Moodboard.tsx" },
//         { "point": "lane", "id": "beats", "title": "Beats", "entry": "./app/Beats.tsx", "icon": "target",
//           "hint": "the loud hits in the sound", "track": "sound" }
//       ],
//       "avatars": ["./avatars/robots.json"],
//       "permissions": ["items:read", "comments:write", "composer:write", "notify"],
//       "network": ["api.example.com"]
//     }
//   }
// (No imports here: the host imports this file by its path.)

/** Where an app contribution shows: a button on an item's detail view, a panel beside the feed, a kind of feed item
 *  an agent posts (feed_post type "plugin"), or a lane of the timeline under a render (a new way to see the piece over
 *  time, picked from either lane's icon like the built-in ones: src/detail/strip/PluginLane.tsx). */
export const POINTS = ["tool", "panel", "item", "lane"] as const
export type Point = (typeof POINTS)[number]

/** What a plugin may ask of the app beyond reading what it's shown on. Each is asked for in the manifest and approved
 *  by the person at install; a call without its permission is refused, naming it. */
export const PERMISSIONS = {
  "items:read": "read the project's feed items and their notes",
  "comments:write": "leave notes on items",
  "composer:write": "write into the box you send notes and asks from, for you to read and send",
  notify: "show you a short notice",
} as const

/** The icons a plugin's tool can name for its button (src/tools/icons.tsx draws them). */
export const TOOL_ICONS = ["ruler", "pen", "pipette", "magic", "crop", "text", "target", "camera", "palette", "scissors", "sun", "eye", "pin", "widget"] as const

/** Keys the app's own tools and views use (src/tools/model.ts RESERVED_KEYS): a plugin's tool can't take them. */
const TAKEN_KEYS = new Set(["v", "h", "c", "o", "f", "p", "n"])
export type Permission = keyof typeof PERMISSIONS

export interface Contribution {
  point: Point
  /** unique in the plugin: [a-z0-9-] */
  id: string
  title: string
  /** the .tsx the frame mounts, relative to the package's folder */
  entry: string
  /** tool: what it shows on, an item's type (watch, look, listen, play, artifact, plugin) or a preview's (composition,
   *  component, model); everywhere when absent */
  on?: string[]
  /** tool: where it runs. "panel" (the default) opens its .tsx beside the picture; "stage" makes it a tool of the
   *  picture's own: while it is on, the pointer's presses and moves on the picture go to it (with the part under them),
   *  and it can draw marks over the picture and write into the composer (src/tools/PluginTool.tsx) */
  runs?: "stage" | "panel"
  /** tool or lane: its icon (a tool's button, a lane's gutter), one of TOOL_ICONS */
  icon?: string
  /** tool: its key, one letter the app doesn't use */
  key?: string
  /** tool or lane: what it does or shows, in its tooltip */
  hint?: string
  /** lane: the timeline track it is offered in, the picture's (the default) or the sound's under it */
  track?: "picture" | "sound"
}

export interface Manifest {
  /** the package's name, as npm and `import` name it */
  name: string
  version: string
  title: string
  description: string
  /** the raea versions it works with, as an npm range */
  raea?: string
  /** what compositions import from it (informational: the package's own exports are what resolve) */
  imports: string[]
  contributes: Contribution[]
  /** avatar collection files it ships (docs/avatars.md), each a .json inside the package; data, never run */
  avatars?: string[]
  permissions: Permission[]
  /** the hosts its app code may reach (exact, or *.example.com); none when empty */
  network: string[]
  /** what it adds to the timeline, as data (raea docs/timeline.feature TL11a): easings, speed curves, transitions.
   *  Written as raea.app.timeline: { eases: { name: [x1, y1, x2, y2] }, curves: { name: [{ at, speed }] },
   *  transitions: [{ kind, title }] }. Kept as written: the page checks each entry (raea sdk/timeline readAdds) and
   *  offers what is well formed; the host reads this file too and doesn't load the SDK. */
  timeline?: Record<string, unknown>
}

const ID = /^[a-z0-9][a-z0-9-]{0,40}$/
const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/

/** A package.json's manifest, checked: every problem named, or the manifest. */
export function readManifest(pkg: unknown): { ok: true; manifest: Manifest } | { ok: false; errors: string[] } {
  const p = (pkg ?? {}) as Record<string, unknown>
  const errors: string[] = []
  const name = typeof p.name === "string" ? p.name : ""
  if (!name) errors.push("package.json has no name")
  const r = p.raea
  if (!r || typeof r !== "object" || Array.isArray(r)) return { ok: false, errors: [...errors, `${name || "this package"} isn't a raea plugin: its package.json has no "raea" key`] }
  const raw = r as Record<string, unknown>
  const app = (raw.app ?? {}) as Record<string, unknown>
  const engine = (raw.engine ?? {}) as Record<string, unknown>
  const list = (v: unknown, what: string): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : (errors.push(`${what} is a list`), []))

  const contributes: Contribution[] = []
  const seen = new Set<string>()
  for (const [i, c] of list(app.contributes, "raea.app.contributes").entries()) {
    const x = (c ?? {}) as Record<string, unknown>
    const at = `raea.app.contributes[${i}]`
    if (!POINTS.includes(x.point as Point)) errors.push(`${at}.point is one of ${POINTS.join(", ")}`)
    if (typeof x.id !== "string" || !ID.test(x.id)) errors.push(`${at}.id is lowercase letters, digits and dashes`)
    else if (seen.has(x.id)) errors.push(`${at}.id ${x.id} is used twice`)
    else seen.add(x.id)
    if (typeof x.title !== "string" || !x.title.trim()) errors.push(`${at}.title is what the person sees`)
    if (typeof x.entry !== "string" || !/\.(tsx|jsx)$/.test(x.entry) || x.entry.startsWith("/") || x.entry.split(/[/\\]/).includes("..")) errors.push(`${at}.entry is a .tsx inside the package`)
    if (x.on !== undefined && (!Array.isArray(x.on) || x.on.some((t) => typeof t !== "string"))) errors.push(`${at}.on is a list of item types`)
    if (x.runs !== undefined && x.runs !== "stage" && x.runs !== "panel") errors.push(`${at}.runs is "stage" or "panel"`)
    if (x.icon !== undefined && !TOOL_ICONS.includes(x.icon as (typeof TOOL_ICONS)[number])) errors.push(`${at}.icon is one of ${TOOL_ICONS.join(", ")}`)
    if (x.key !== undefined && (typeof x.key !== "string" || !/^[a-z0-9]$/.test(x.key) || TAKEN_KEYS.has(x.key))) errors.push(`${at}.key is one lowercase letter or digit the app doesn't use (not ${[...TAKEN_KEYS].join(", ")})`)
    if (x.hint !== undefined && (typeof x.hint !== "string" || x.hint.length > 160)) errors.push(`${at}.hint is a short line (160 characters at most)`)
    if (x.track !== undefined && (x.point !== "lane" || (x.track !== "picture" && x.track !== "sound"))) errors.push(`${at}.track is a lane's, "picture" or "sound"`)
    if (x.point === "lane" && (x.runs !== undefined || x.key !== undefined || x.on !== undefined)) errors.push(`${at}: a lane takes an icon and a hint, not runs, key or on`)
    else if (x.point !== "tool" && x.point !== "lane" && (x.runs !== undefined || x.icon !== undefined || x.key !== undefined)) errors.push(`${at}: runs, icon and key are a tool's`)
    contributes.push({
      point: x.point as Point,
      id: String(x.id),
      title: String(x.title ?? ""),
      entry: String(x.entry ?? ""),
      ...(Array.isArray(x.on) && { on: x.on as string[] }),
      ...((x.runs === "stage" || x.runs === "panel") && { runs: x.runs }),
      ...(typeof x.icon === "string" && { icon: x.icon }),
      ...(typeof x.key === "string" && { key: x.key }),
      ...(typeof x.hint === "string" && { hint: x.hint }),
      ...((x.track === "picture" || x.track === "sound") && { track: x.track }),
    })
  }
  const avatars = list(app.avatars, "raea.app.avatars")
  for (const [i, f] of avatars.entries())
    if (typeof f !== "string" || !f.endsWith(".json") || f.startsWith("/") || f.split(/[/\\]/).includes("..")) errors.push(`raea.app.avatars[${i}] is a .json inside the package (an avatar collection)`)
  const permissions = list(app.permissions, "raea.app.permissions") as Permission[]
  for (const pm of permissions) if (!(pm in PERMISSIONS)) errors.push(`raea.app.permissions: ${String(pm)} isn't one (${Object.keys(PERMISSIONS).join(", ")})`)
  const network = list(app.network, "raea.app.network") as string[]
  for (const h of network) if (typeof h !== "string" || !HOST.test(h)) errors.push(`raea.app.network: ${String(h)} isn't a host name (api.example.com, *.example.com)`)
  const imports = list(engine.imports, "raea.engine.imports").filter((s): s is string => typeof s === "string")
  if (app.timeline !== undefined && (!app.timeline || typeof app.timeline !== "object" || Array.isArray(app.timeline))) errors.push("raea.app.timeline is an object: { eases, curves, transitions }")
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    manifest: {
      name,
      version: typeof p.version === "string" ? p.version : "0.0.0",
      title: typeof raw.title === "string" && raw.title.trim() ? raw.title : name,
      description: typeof p.description === "string" ? p.description : "",
      ...(typeof raw.raea === "string" && { raea: raw.raea }),
      imports,
      contributes,
      ...(avatars.length ? { avatars: avatars as string[] } : {}),
      permissions: [...new Set(permissions)],
      network: [...new Set(network)],
      ...(app.timeline !== undefined && { timeline: app.timeline as Record<string, unknown> }),
    },
  }
}

/** Whether a URL's host is one the manifest names. */
export function allowedHost(host: string, network: string[]): boolean {
  const h = host.toLowerCase()
  return network.some((n) => (n.startsWith("*.") ? h.endsWith(n.slice(1)) || h === n.slice(2) : h === n))
}
