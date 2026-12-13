import { execFile } from "node:child_process"

// Where a project's code stands against the branch it pushes to (docs/review.feature R6h: the Library shows a project's
// cloud copy with its synced code), read from git on this computer with nothing fetched: commits to push and to pull as of
// the last sync, and files changed in the project's own folder that aren't committed yet.

export interface Sync {
  /** the branch it pushes to (origin/main), or null when it has none yet */
  upstream: string | null
  ahead: number
  behind: number
  changed: number
}

// (a status here only reads: --no-optional-locks keeps it from taking the index's lock to refresh it, which made a
// project being made at the same moment fail its `git add`, "Another git process seems to be running", 11-16; the
// storage's statuses, lfs.ts and files.ts, read the same way)
const git = (dir: string, args: string[]) => new Promise<string | null>((ok) => execFile("git", args, { cwd: dir }, (e, out) => ok(e ? null : out.trim())))

export async function syncOf(dir: string): Promise<Sync> {
  const changed = ((await git(dir, ["--no-optional-locks", "status", "--porcelain", "--", "."])) ?? "").split("\n").filter(Boolean).length
  const upstream = await git(dir, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])
  if (!upstream) return { upstream: null, ahead: 0, behind: 0, changed }
  const [behind = 0, ahead = 0] = ((await git(dir, ["rev-list", "--left-right", "--count", "@{u}...HEAD"])) ?? "").split(/\s+/).map(Number)
  return { upstream, ahead, behind, changed }
}
