import { execFile, execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { which } from "./acp/command.ts"

// The tools the host runs that a clean Mac doesn't have (docs/app.feature AP6): git with git-lfs for a project's repo
// (repo.ts), parakeet-mlx for a take's words (take.ts), uv for the ACP registry's uvx agents (acp/registry.ts). raea's tools/ensure.sh finds a working one, or installs it
// once, pinned, into ~/.cache/raea-tools, and prints its path. RAEA_ENSURE names the script (raea.app's, beside its
// raea); in the repo it's the tree's. Without one, the name on PATH, as before.

const ENSURE = () => process.env.RAEA_ENSURE ?? [path.resolve(import.meta.dirname, "../../../tools/ensure.sh")].find(existsSync)

const found = new Map<string, Promise<string>>()

/** the tool's path, asked once a run (a failed ask is asked again next time) */
export function tool(name: "git" | "parakeet-mlx" | "uv"): Promise<string> {
  let p = found.get(name)
  if (!p) {
    const script = ENSURE()
    // Windows has no ensure.sh (it's bash): git is Git for Windows on PATH, else raea's own put there (gitOnPath)
    p = process.platform === "win32" && name === "git"
      ? gitOnPath().then(() => "git")
      : !script
      ? Promise.resolve(name)
      : new Promise<string>((ok, fail) =>
          execFile("bash", [script, name], { maxBuffer: 1 << 20, timeout: 20 * 60_000 }, (e, out, err) =>
            e ? fail(new Error(`${name}: ${err.trim().split("\n").pop() || e.message}`)) : ok(out.trim())))
    found.set(name, p)
    p.catch(() => found.delete(name))
  }
  return p
}

// git-lfs where every git the host starts finds it, raea's own included (11-13, v0.1.2's app check). A workspace's
// .gitattributes keeps assets/, out/ and media/ in LFS, and since 0.1.2 a new project has assets/.gitkeep and
// out/.gitkeep, so `raea project new` runs LFS's filter. On a Mac whose git config requires it (`git lfs install`), a
// git that can't find git-lfs then refuses the commit ("git-lfs: command not found"), and raea.app's PATH has no
// Homebrew. The folder that has git-lfs goes at the end of PATH, so it adds git-lfs and changes no other tool: raea's
// own git (ensure.sh's), else Homebrew's or another usual place. Only when git requires the filter and there's no
// git-lfs anywhere is raea's git installed for it; without that config git skips the filter and nothing is needed.
let lfs: Promise<void> | undefined

/** git-lfs on process.env.PATH for the commands the host starts (asked once a run; a failed ask is asked again) */
export function lfsOnPath(): Promise<void> {
  // Windows: Git for Windows has its git-lfs in its own libexec, as raea's own does (gitOnPath)
  if (process.platform === "win32") return gitOnPath()
  lfs ??= (async () => {
    const parts = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)
    const has = (d: string) => existsSync(path.join(d, "git-lfs"))
    if (parts.some(has)) return
    const home = os.homedir()
    const cache = process.env.RAEA_TOOLS_CACHE ?? path.join(home, ".cache/raea-tools")
    let dir = [path.join(cache, "git/libexec/git-core"), "/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin")].find(has)
    if (!dir && required()) {
      const bin = await tool("git")
      if (path.basename(bin) === "raea-git") dir = path.join(path.dirname(bin), "libexec/git-core")
    }
    if (dir) process.env.PATH = [...parts, dir].join(path.delimiter)
  })()
  lfs.catch(() => (lfs = undefined))
  return lfs
}

/** whether this computer's git config requires LFS's filter (`git lfs install` sets filter.lfs.required) */
function required(): boolean {
  try {
    return execFileSync("git", ["config", "--get", "filter.lfs.required"], { encoding: "utf8" }).trim() === "true"
  } catch {
    return false
  }
}

// Windows: git for raea's commands. A workspace is a git repo, so on a PC without Git "Make workspace" failed with "git:
// program not found" and nothing after it worked (until 0.1.7 Windows took git from PATH only: docs/app.feature AP6w).
// Git for Windows on PATH is used as it is. Else raea's own: dugite-native's portable Git for Windows with git-lfs
// (GitHub Desktop's git, the build tools/ensure.sh pins for the Mac), fetched once into the tools cache with its
// sha256 checked, and put first on PATH for everything the host starts, raea.exe's workspace init and commits too.
export const WIN_GIT = {
  url: "https://github.com/desktop/dugite-native/releases/download/v2.56.0-2/dugite-native-v2.56.0-a44aeca-windows-x64.tar.gz",
  dir: "git-v2.56.0-2-windows-x64",
  sha256: "f1e17876337d7be143e5d51976da36643d65528125cfbc14d57f171de0fd5f14",
}
let winGit: Promise<void> | undefined

/** On Windows, a git on process.env.PATH for the commands the host starts: Git for Windows if it's there, else raea's
 *  own, fetched the first time (47 MB). Elsewhere nothing. Asked once a run; a failed ask is asked again. */
export function gitOnPath(o: { platform?: NodeJS.Platform; fetch?: typeof fetch; cache?: string; PATH?: () => string | undefined } = {}): Promise<void> {
  if ((o.platform ?? process.platform) !== "win32") return Promise.resolve()
  winGit ??= (async () => {
    if (which("git.exe", { env: { PATH: o.PATH?.() ?? process.env.PATH, PATHEXT: process.env.PATHEXT } })) return
    const cache = o.cache ?? process.env.RAEA_TOOLS_CACHE ?? path.join(os.homedir(), ".cache", "raea-tools")
    const dir = path.join(cache, WIN_GIT.dir)
    const bin = path.join(dir, "cmd")
    if (!existsSync(path.join(bin, "git.exe"))) await installWinGit(dir, o.fetch ?? fetch)
    process.env.PATH = [bin, process.env.PATH].filter(Boolean).join(";")
  })()
  winGit.catch(() => (winGit = undefined))
  return winGit
}

/** On Windows, the bash beside the git commands run with (gitOnPath: Git for Windows' bin\bash.exe, or raea's own
 *  Git's usr\bin\sh.exe, which is MSYS bash in POSIX mode): what raea cloud's box runs a shell command or an agent's
 *  command line with (local-cloud/box.ts RAEA_CLOUD_BASH), as Windows has no /bin/sh. Elsewhere, and with none, undefined. */
export async function winBash(o: { platform?: NodeJS.Platform; git?: () => Promise<string | undefined> } = {}): Promise<string | undefined> {
  if ((o.platform ?? process.platform) !== "win32") return undefined
  const git = await (o.git ?? (() => gitOnPath().then(() => which("git.exe", { env: { PATH: process.env.PATH, PATHEXT: process.env.PATHEXT } }))))().catch(() => undefined)
  if (!git) return undefined
  // git.exe is in <root>\cmd (or <root>\bin, or <root>\mingw64\bin)
  const roots = [path.dirname(path.dirname(git)), path.dirname(path.dirname(path.dirname(git)))]
  for (const r of roots) for (const b of ["bin/bash.exe", "usr/bin/bash.exe", "usr/bin/sh.exe"]) if (existsSync(path.join(r, b))) return path.join(r, b)
  return undefined
}

/** dugite-native's Windows git unpacked into `dir` (a .part folder first, so a half-made one is never taken), its
 *  sha256 checked, and run once: `git --version` and `git lfs version` must answer. */
async function installWinGit(dir: string, go: typeof fetch) {
  const part = `${dir}.part`
  rmSync(part, { recursive: true, force: true })
  mkdirSync(part, { recursive: true })
  const res = await go(WIN_GIT.url)
  if (!res.ok) throw new Error(`git for Windows: ${res.status} from ${WIN_GIT.url}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  const sum = createHash("sha256").update(bytes).digest("hex")
  if (sum !== WIN_GIT.sha256) throw new Error(`git for Windows: its sha256 is ${sum}, not ${WIN_GIT.sha256}`)
  const tgz = path.join(part, "git.tar.gz")
  writeFileSync(tgz, bytes)
  const tar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
  execFileSync(tar, ["-xzf", tgz, "-C", part], { windowsHide: true })
  rmSync(tgz, { force: true })
  const git = path.join(part, "cmd", "git.exe")
  execFileSync(git, ["--version"], { windowsHide: true })
  execFileSync(git, ["lfs", "version"], { windowsHide: true })
  rmSync(dir, { recursive: true, force: true })
  renameSync(part, dir)
}
