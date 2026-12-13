// Which project posted each feed render. renders/ is one folder for every workspace, and the items naming its files
// live in the projects that posted them (their .raea/feed). The dry run (plan.ts) may call a render dead only after
// it read the workspace that posted it, so each post records where it came from here, as it is copied in (acp/hub.ts
// copyIn, show.ts) or rendered (make.ts): a line in renders/.owners.jsonl with the render's name, the file it was
// posted from, and the folder its item is written in. A render posted before this file existed has no line: the dry
// run says so, and lists it apart.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { RENDERS } from "../paths.ts"

export interface Owner {
  /** the render's file name in renders/ */
  name: string
  /** the file it was posted or rendered from */
  from?: string
  /** the folder the item naming it is written in (the session's project, the inbox's) */
  dir?: string
  at: number
}

export const OWNERS = () => path.join(RENDERS, ".owners.jsonl")

/** Records who posted `name` (a file in renders/). Never fails a post: an unrecorded render is only listed apart. */
export function recordOwner(name: string, o: { from?: string; dir?: string }) {
  try {
    mkdirSync(RENDERS, { recursive: true })
    appendFileSync(OWNERS(), JSON.stringify({ name, ...(o.from ? { from: o.from } : {}), ...(o.dir ? { dir: o.dir } : {}), at: Date.now() }) + "\n")
  } catch {
    // the post goes on; the dry run treats this render as one whose poster it doesn't know
  }
}

/** Every render's owner, the newest line for a name winning (a name reused after its file went). */
export function readOwners(): Map<string, Owner> {
  const got = new Map<string, Owner>()
  let text = ""
  try {
    text = readFileSync(OWNERS(), "utf8")
  } catch {
    return got
  }
  for (const l of text.split("\n")) {
    if (!l) continue
    try {
      const o = JSON.parse(l) as Owner
      if (typeof o.name === "string") got.set(o.name, o)
    } catch {
      // a torn line from a crash mid-write: the others stand
    }
  }
  return got
}

/** The workspace (the nearest folder up with a .raea/workspace) holding `p`, or null when none does. */
export function workspaceOf(p: string): string | null {
  for (let d = path.resolve(p); ; d = path.dirname(d)) {
    try {
      if (statSync(path.join(d, ".raea", "workspace")).isFile()) return d
    } catch {
      // not this one
    }
    if (path.dirname(d) === d) return null
  }
}

/** Where an owner's items are: the workspace of its item folder or its source, when either is still on this computer. */
export function ownerRoot(o: Owner): string | null {
  for (const p of [o.dir, o.from]) if (p && existsSync(p)) {
    const ws = workspaceOf(p)
    if (ws) return ws
  }
  return null
}
