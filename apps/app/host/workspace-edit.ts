// A workspace renamed or deleted from the app (Shane 11-15: "make sure to add the management of workspaces, right now
// there's no way to delete or edit them"). A workspace is its folder under raea.root, named by the slug of its name
// (workspace.ts workspaceDir), so a new name is a new folder name as well: the name goes into its .raea/workspace (or,
// for a shared workspace cloned here, raea.name in its own .git/config: the owner's name stays theirs, clone.ts) and
// the folder moves to match. Deleting puts the folder in the Trash, where it can be put back. Either way the agents
// working in it are stopped first, as their folder is about to go.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, rename } from "node:fs/promises"
import { homedir } from "node:os"
import path from "node:path"
import { closeIn } from "./acp/hub.ts"
import { forgetWorkspace } from "./projects.ts"
import { inTurn, localName, root, slug } from "./workspace.ts"

const gitConfig = (file: string, key: string, value: string): Promise<void> =>
  new Promise((ok, fail) => execFile("git", ["config", "--file", file, key, value], (e) => (e ? fail(e) : ok())))

/** The workspace's folder, when it has one yet (one made here with nothing in it has none): never a folder that isn't a
 *  workspace's, and never outside raea.root (a slug has no slashes or dots to climb with). */
async function folderOf(name: string): Promise<string | null> {
  if (!slug(name ?? "")) throw new Error("which workspace: its name")
  const dir = path.join(await root(), slug(name))
  return existsSync(path.join(dir, ".raea/workspace")) ? dir : null
}

/** A workspace given a new name: the name it goes by and where its folder is now. */
export async function renameWorkspace(from: string, to: string): Promise<{ name: string; folder: string | null }> {
  const name = to?.trim()
  if (!slug(name ?? "")) throw new Error("a workspace's name has a letter or a number in it")
  const dir = await folderOf(from)
  if (!dir) return { name, folder: null }
  const next = path.join(path.dirname(dir), slug(name))
  if (next !== dir && existsSync(next)) throw new Error(`there's a workspace called ${name} already (${path.basename(next)} in ${path.dirname(next)})`)
  return inTurn(dir, async () => {
    await closeIn(dir)
    if (await localName(dir)) await gitConfig(path.join(dir, ".git/config"), "raea.name", name)
    else await gitConfig(path.join(dir, ".raea/workspace"), "workspace.name", name)
    if (next !== dir) await rename(dir, next)
    forgetWorkspace(from)
    return { name, folder: next }
  })
}

/** A workspace's folder put in the Trash (as "<folder> <time>" when the Trash has one of that name): where it went, or
 *  null when it had no folder. On another drive it can't be moved into this computer's Trash, and says so. */
export async function deleteWorkspace(name: string, bin = path.join(homedir(), ".Trash")): Promise<{ trashed: string | null }> {
  const dir = await folderOf(name)
  if (!dir) return { trashed: null }
  return inTurn(dir, async () => {
    await closeIn(dir)
    await mkdir(bin, { recursive: true })
    const base = path.basename(dir)
    const to = existsSync(path.join(bin, base)) ? path.join(bin, `${base} ${Date.now()}`) : path.join(bin, base)
    try {
      await rename(dir, to)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EXDEV") throw new Error(`${dir} is on another drive: move it to the Trash in Finder`)
      throw e
    }
    forgetWorkspace(name)
    return { trashed: to }
  })
}
