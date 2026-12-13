// A workspace is a plain Git repo of projects (raea docs/projects.feature PJ3): raea makes it and adds each project
// inline or as a submodule (projects.ts); its history is on GitHub in the person's own repo, its media LFS pointers whose
// bytes are in raea's storage (~/raea apps/site/api src/lfs.ts). create() gives the repo holding a project a private
// GitHub repo with the person's GitHub sign-in (host/auth.ts) the first time, points .lfsconfig at raea and pushes;
// commit() commits one project's folder, deciding what's media by type and size (MEDIA, LARGE), so nobody edits
// .gitattributes and no big file ever goes into Git itself, then pushes.
//
// Git signs in through credential helpers in the repo's own config that read the Keychain when Git asks (the GitHub
// token for github.com, raea's device token for the API), so no token is written to a file. Plain git and git-lfs do
// the moving; RAEA_GITHUB_API and RAEA_GITHUB_GIT point them at stand-ins for tests.

import { execFile } from "node:child_process"
import { readFile, realpath, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { API, readAccount } from "./auth.ts"
import { printCommand } from "./secret-store.ts"
import { tool } from "./tools.ts"

/** media by type: always LFS, whatever the size */
export const MEDIA = new Set([
  "mp4", "mov", "m4v", "webm", "mkv", "avi", "mxf", "braw", "r3d",
  "wav", "aif", "aiff", "flac", "mp3", "m4a", "ogg", "opus", "caf", "mid",
  "png", "jpg", "jpeg", "tif", "tiff", "exr", "hdr", "psd", "heic", "webp", "gif", "dng", "raw",
  "glb", "gltf", "fbx", "obj", "usd", "usdz", "usdc", "blend", "abc", "ply", "splat", "ktx2", "bin",
  "zip", "tar", "zst", "gz", "pdf", "ttf", "otf", "woff2",
])
/** anything at or over this goes to LFS too: Git stays text-sized */
export const LARGE = 4 * 1024 * 1024

const GITHUB_API = () => process.env.RAEA_GITHUB_API ?? "https://api.github.com"
const GITHUB_GIT = () => process.env.RAEA_GITHUB_GIT ?? "https://github.com"
const KEYCHAIN = () => process.env.RAEA_KEYCHAIN ?? "raea"

export interface Repo {
  dir: string
  github: string // owner/name
  lfs: string
}

/** A git command in `dir`; `input` goes to its stdin (git credential fill). */
export async function git(dir: string, args: string[], env: Record<string, string> = {}, input?: string): Promise<string> {
  const bin = await tool("git")
  return new Promise((ok, fail) => {
    const child = execFile(bin, args, { cwd: dir, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env }, maxBuffer: 64 << 20 }, (e, out, err) =>
      e ? fail(new Error(`git ${args[0]}: ${err.trim() || e.message}`)) : ok(out))
    if (input !== undefined) child.stdin?.end(input)
  })
}

/** a kept secret as a credential helper: the store is read when Git asks, and only then (secret-store.ts) */
const helper = (user: string, item: string) =>
  `!f() { test "$1" = get && echo username=${user} && echo password=$(${printCommand(KEYCHAIN(), item)}); }; f`

/** A repo's GitHub URL, from its owner/name. */
export const githubUrl = (fullName: string) => `${GITHUB_GIT()}/${fullName}.git`

/** The GitHub sign-in for one git command that runs before a repo has its own (a clone): `git ...this clone ...`. */
export const githubSignIn = () => ["-c", `credential.${GITHUB_GIT()}.helper=`, "-c", `credential.${GITHUB_GIT()}.helper=${helper("x-access-token", "github-token")}`]

/** Git's sign-in in a repo raea keeps: the GitHub token for github.com and raea's device token for the API (its LFS),
 *  each read from the Keychain when Git asks, and LFS on with its locks. */
export async function signRepo(top: string) {
  await git(top, ["lfs", "install", "--local"])
  const host = GITHUB_GIT()
  await git(top, ["config", `credential.${host}.helper`, ""])
  await git(top, ["config", "--add", `credential.${host}.helper`, helper("x-access-token", "github-token")])
  await git(top, ["config", `credential.${API()}.helper`, ""])
  await git(top, ["config", "--add", `credential.${API()}.helper`, helper("raea", "device-token")])
  await git(top, ["config", "lfs.locksverify", "true"])
}

/** A path that's media: by its type, or by its size. */
export async function isMedia(dir: string, file: string): Promise<boolean> {
  const ext = path.extname(file).slice(1).toLowerCase()
  if (MEDIA.has(ext)) return true
  const s = await stat(path.join(dir, file)).catch(() => null)
  return !!s && s.size >= LARGE
}

/** What a commit never takes, wherever it is: a render's frame dump (NAME.frames/, thousands of PNGs a film) and
 *  half-written files (.part), which would otherwise go to LFS and raea's cloud with the next Sync. */
export const NEVER_COMMITTED = [":(exclude,glob)**/*.frames/**", ":(exclude,glob)**/*.part", ":(exclude,glob)**/.*.part.*"]

// .gitattributes patterns: a path's spaces are [[:space:]], and the other glob characters escaped
const pattern = (file: string) => "/" + file.replace(/[[\]*?\\]/g, "\\$&").replace(/ /g, "[[:space:]]")

/** Adds every new or changed media file to .gitattributes as LFS, by its exact path. Returns the ones added. */
export async function track(dir: string): Promise<string[]> {
  const out = await git(dir, ["ls-files", "-z", "--others", "--modified", "--exclude-standard", "--", ".", ...NEVER_COMMITTED])
  const files = [...new Set(out.split("\0").filter(Boolean))]
  const attrs = path.join(dir, ".gitattributes")
  const have = await readFile(attrs, "utf8").catch(() => "")
  const lines = new Set(have.split("\n"))
  const added: string[] = []
  for (const f of files) {
    if (f === ".gitattributes" || !(await isMedia(dir, f))) continue
    const line = `${pattern(f)} filter=lfs diff=lfs merge=lfs -text`
    if (lines.has(line)) continue
    lines.add(line)
    added.push(f)
  }
  if (added.length) await writeFile(attrs, (have && !have.endsWith("\n") ? have + "\n" : have) + added.map((f) => `${pattern(f)} filter=lfs diff=lfs merge=lfs -text`).join("\n") + "\n")
  return added
}

const slug = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "project"

/** A private repo on the person's GitHub, named after the project (with -2, -3… when the name is taken). */
async function createGitHub(token: string, name: string, description: string): Promise<{ full_name: string }> {
  for (let n = 1; n <= 20; n++) {
    const res = await fetch(`${GITHUB_API()}/user/repos`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "raea-feed" },
      body: JSON.stringify({ name: n === 1 ? name : `${name}-${n}`, description, private: true, auto_init: false }),
    })
    if (res.ok) return (await res.json()) as { full_name: string }
    const body = await res.text()
    if (res.status === 422 && /already exists/i.test(body)) continue
    throw new Error(`github: ${res.status} ${body.slice(0, 200)}`)
  }
  throw new Error(`github: no free name for ${name}`)
}

export interface Signed {
  github(): Promise<string | null>
}

/** The repo holding a folder (projects.ts repoOf), and the workspace's when that one is a project's own (a submodule). */
async function repos(dir: string): Promise<{ top: string; parent?: string }> {
  const top = (await git(dir, ["rev-parse", "--show-toplevel"])).trim()
  const parent = (await git(dir, ["rev-parse", "--show-superproject-working-tree"])).trim()
  return { top, parent: parent || undefined }
}

const hasOrigin = async (dir: string) => (await git(dir, ["remote"])).split("\n").includes("origin")

/** Gives the repo holding a project (raea made it: projects.ts) a private GitHub repo of the person's, once, and
 * commits the project's start. Signed out, the project stays a local commit, and the next create after sign-in links it. */
export async function create(auth: Signed, dir: string, p: { name: string }): Promise<Repo | { dir: string; local: true }> {
  const account = await readAccount()
  const token = await auth.github().catch(() => null)
  const { top } = await repos(dir)
  if (!account || !token) return (await commit(auth, dir, `Start ${p.name}`), { dir, local: true })
  let github = ""
  if (!(await hasOrigin(top))) {
    const remote = await createGitHub(token, slug(path.basename(top)), "")
    github = remote.full_name
    const lfs = `${API()}/lfs/${account.user.id}/${remote.full_name.split("/")[1]}`
    await signRepo(top)
    await writeFile(path.join(top, ".lfsconfig"), `[lfs]\n\turl = ${lfs}\n`)
    await git(top, ["add", "--", ".lfsconfig"])
    await git(top, ["-c", `user.name=${account.user.login}`, "-c", `user.email=${account.user.email}`, "commit", "-q", "-m", "raea storage for media", "--", ".lfsconfig"])
    await git(top, ["remote", "add", "origin", githubUrl(remote.full_name)])
  }
  await commit(auth, dir, `Start ${p.name}`)
  return { dir, github, lfs: (await readFile(path.join(top, ".lfsconfig"), "utf8").catch(() => "")).match(/url = (\S+)/)?.[1] ?? "" }
}

/** Commits what changed in the project's folder only (media as LFS by type and size), in the repo that holds it, and the
 * workspace's pointer when that's a submodule; pushes each repo that has a GitHub remote, when the person's signed in. */
export async function commit(auth: Signed, dir: string, message: string): Promise<{ sha: string; media: string[] }> {
  const account = await readAccount()
  // asking for the token refreshes the one the credential helper reads
  const signed = !!account && !!(await auth.github().catch(() => null))
  const who = account ? ["-c", `user.name=${account.user.login}`, "-c", `user.email=${account.user.email}`] : []
  const media = await track(dir)
  const { top, parent } = await repos(dir)
  // git answers with real paths (/private/var for /var on a Mac)
  const real = await realpath(dir)
  const only = async (repo: string, rel: string) => {
    await git(repo, ["add", "-A", "--", rel, ...NEVER_COMMITTED])
    // only this folder's changes: another project's, or the workspace's own, stay for their own commits
    if ((await git(repo, ["diff", "--cached", "--name-only", "--", rel])).trim()) await git(repo, [...who, "commit", "-q", "-m", message, "--", rel])
    if (signed && (await hasOrigin(repo))) await git(repo, ["push", "-q", "-u", "origin", "HEAD"])
  }
  await only(top, path.relative(top, real) || ".")
  if (parent) await only(parent, path.relative(parent, top))
  return { sha: (await git(top, ["rev-parse", "HEAD"])).trim(), media }
}
