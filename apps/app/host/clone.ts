// Opening a project someone shared with you (raea docs/review.feature R5d; Settings → Sharing → Shared with you →
// Open in raea): its GitHub repo cloned under raea.root and signed in the way raea's own repos are (repo.ts signRepo:
// the GitHub token and raea's device token from the Keychain when Git asks), so its media comes from the owner's raea
// storage (raea-api lfs.ts lets an accepted collaborator in) and what you save goes back to both.
//   A whole workspace (an inline project's repo is its workspace's): a workspace of its own, named "<name> (<owner>)"
//     so it never meets one of yours (everyone has an Internal). That name is this computer's, raea.name in the clone's own
//     .git/config, which listWorkspaces (projects.ts) reads; the committed .raea/workspace keeps the owner's.
//   A project's own repo (a submodule project): a submodule project in your "Shared with you" workspace.
// The sidebar finds it on its next look at raea.root (every few seconds). The clone takes Git's history only; the media
// downloads after it answers (`git lfs pull`, logged to the repo's .git/raea-lfs-pull.log).
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, openSync, readdirSync, renameSync, rmSync } from "node:fs"
import path from "node:path"
import { readAccount } from "./auth.ts"
import { show } from "./projects.ts"
import { git, githubSignIn, githubUrl, signRepo } from "./repo.ts"
import { tool } from "./tools.ts"
import { inTurn, localName, raea, root, slug, workspaceDir } from "./workspace.ts"

/** the workspace a shared project's own repo goes into */
export const SHARED_WORKSPACE = "Shared with you"

export interface Cloned {
  /** the workspace's name in the sidebar */
  workspace: string
  dir: string
  projects: string[]
  /** it was here already */
  already?: boolean
}

const quiet = (dir: string, args: string[]) => git(dir, args).then((s) => s.trim(), () => "")

const sameRepo = (url: string, fullName: string) => url.replace(/\.git$/, "").toLowerCase() === githubUrl(fullName).replace(/\.git$/, "").toLowerCase()

/** Where this computer has a shared project's repo already: a workspace of its own, or a project in Shared with you. */
export async function findClone(fullName: string): Promise<Cloned | null> {
  const base = await root()
  if (!fullName || !existsSync(base)) return null
  for (const w of readdirSync(base)) {
    const ws = path.join(base, w)
    if (!existsSync(path.join(ws, ".raea/workspace"))) continue
    if (sameRepo(await quiet(ws, ["config", "--get", "remote.origin.url"]), fullName)) {
      const s = await show(ws).catch(() => null)
      return { workspace: (await localName(ws)) ?? s?.name ?? w, dir: ws, projects: s?.projects.map((p) => p.name) ?? [], already: true }
    }
  }
  const shared = path.join(base, slug(SHARED_WORKSPACE))
  if (existsSync(path.join(shared, ".raea/workspace")))
    for (const p of (await show(shared).catch(() => null))?.projects ?? []) {
      const dir = path.join(shared, p.path)
      if (existsSync(path.join(dir, ".git")) && sameRepo(await quiet(dir, ["config", "--get", "remote.origin.url"]), fullName))
        return { workspace: SHARED_WORKSPACE, dir, projects: [p.name], already: true }
    }
  return null
}

/** the first free folder for a name under `base`: "Name (owner)", then "Name (owner 2)"… */
function freeName(base: string, name: string, owner: string): string {
  for (let n = 1; ; n++) {
    const tried = `${name} (${owner}${n === 1 ? "" : ` ${n}`})`
    if (!existsSync(path.join(base, slug(tried)))) return tried
  }
}

/** Downloads a repo's media, and its submodules', in the background: the clone answers before it's done. */
async function pullMedia(dir: string) {
  const bin = await tool("git")
  const gitDir = path.resolve(dir, (await quiet(dir, ["rev-parse", "--git-dir"])) || ".git")
  const log = openSync(path.join(gitDir, "raea-lfs-pull.log"), "a")
  const child = spawn(bin, ["-c", "submodule.recurse=false", "lfs", "pull"], { cwd: dir, detached: true, stdio: ["ignore", log, log], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })
  child.on("error", () => {})
  child.unref()
}

/** Clones a project shared with this person (its GitHub repo, owner/name), or answers where it is already. */
export async function cloneShared(p: { owner: string; repo: string; github: string | null | undefined }, github: () => Promise<string | null>): Promise<Cloned> {
  if (!p.github) throw new Error(`${p.owner} hasn't saved this project to GitHub yet. It happens the first time they save it while signed in.`)
  const had = await findClone(p.github)
  if (had) return had
  if (!(await github().catch(() => null))) throw new Error("Sign in with GitHub first (Settings → Account): a shared project's history is on GitHub.")
  const account = await readAccount()
  const base = await root()
  const work = path.join(base, ".raea-cloning")
  mkdirSync(work, { recursive: true })
  const tmp = path.join(work, `${slug(p.repo) || "project"}-${Date.now()}`)
  try {
    // history only: the media comes after, once the repo can sign in to raea's storage
    await git(base, [...githubSignIn(), "clone", "-q", githubUrl(p.github), tmp], { GIT_LFS_SKIP_SMUDGE: "1" }).catch((e: Error) => {
      throw new Error(
        /not found|403|denied|could not read|authentication/i.test(e.message)
          ? `GitHub didn't let your account clone ${p.github}. Accept ${p.owner}'s invite on github.com, or ask them to invite you again.`
          : `Couldn't clone ${p.github}: ${e.message}`,
      )
    })
    const owner = p.owner || "shared"
    if (existsSync(path.join(tmp, ".raea/workspace"))) {
      const theirs = (await quiet(tmp, ["config", "-f", ".raea/workspace", "--get", "workspace.name"])) || p.repo
      const name = freeName(base, theirs, owner)
      const dir = path.join(base, slug(name))
      renameSync(tmp, dir)
      await signRepo(dir)
      await git(dir, ["config", "raea.name", name])
      // its own submodule projects, where this person can reach them (a project shared on its own is a repo of its own)
      await git(dir, [...githubSignIn(), "submodule", "update", "--init", "-q"], { GIT_LFS_SKIP_SMUDGE: "1" }).catch(() => "")
      await quiet(dir, ["submodule", "foreach", "-q", "git lfs install --local"])
      await raea(["workspace", "init"], dir)
      void pullMedia(dir).catch(() => {})
      return { workspace: name, dir, projects: (await show(dir)).projects.map((x) => x.name) }
    }
    if (!existsSync(path.join(tmp, ".raea/project"))) throw new Error(`${p.github} isn't a raea project: it has no .raea/project or .raea/workspace.`)
    // a project's own repo: a submodule project in Shared with you
    const ws = await workspaceDir(SHARED_WORKSPACE)
    return await inTurn(ws, async () => {
      const own = (await quiet(tmp, ["config", "-f", ".raea/project", "--get", "project.name"])) || p.repo
      let name = slug(own) || "project"
      for (let n = 2; existsSync(path.join(ws, "projects", name)); n++) name = `${slug(own) || "project"}-${n}`
      const rel = `projects/${name}`
      renameSync(tmp, path.join(ws, rel))
      const dir = path.join(ws, rel)
      await signRepo(dir)
      // the folder is a repo already, so Git takes it as the submodule without cloning again
      await git(ws, ["submodule", "add", "-q", githubUrl(p.github!), rel])
      const id = (await quiet(dir, ["config", "-f", ".raea/project", "--get", "project.id"])) || `pj_${Date.now().toString(16)}`
      const wsf = ".raea/workspace"
      await git(ws, ["config", "-f", wsf, `project.${name}.path`, rel])
      await git(ws, ["config", "-f", wsf, `project.${name}.id`, id])
      await git(ws, ["config", "-f", wsf, `project.${name}.storage`, "submodule"])
      await raea(["workspace", "init"], ws)
      const who = account ? ["-c", `user.name=${account.user.login}`, "-c", `user.email=${account.user.email}`] : []
      await git(ws, ["add", "--", wsf, ".gitmodules", rel])
      await git(ws, [...who, "commit", "-q", "-m", `project ${name}, shared by ${owner}`, "--", wsf, ".gitmodules", rel])
      void pullMedia(dir).catch(() => {})
      return { workspace: SHARED_WORKSPACE, dir, projects: [name] }
    })
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
