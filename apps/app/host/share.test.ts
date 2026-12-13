import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest"

// host/share.ts against a stand-in raea-api and GitHub: review links are asked for by the file's hash before anything
// is uploaded, a plan without them is data (not an error) so the page can offer the upgrade, a file not yet in storage
// goes up and the link is asked again, a live link goes out by email, and agents share only when the person has let
// them (and never mail anyone).

const root = mkdtempSync(path.join(tmpdir(), "raea-share-"))
process.env.RAEA_FEED_MEDIA = path.join(root, "media")
process.env.RAEA_API = "http://api.test"
process.env.RAEA_GITHUB_API = "http://github.test"
mkdirSync(path.join(root, "media", "renders"), { recursive: true })
writeFileSync(path.join(root, "media", "renders", "cut.mp4"), "not really a video")

const { sharing, typeOf, remoteOf, codeRemote, agentsMayShare } = await import("./share.ts")
const { writePref } = await import("./app-prefs.ts")

type Call = { method: string; url: string; body: Record<string, unknown> | undefined; auth: string | null }
let calls: Call[] = []
let answer: (c: Call) => { status: number; body?: unknown } = () => ({ status: 404 })

beforeEach(() => {
  calls = []
  process.env.RAEA_APP_PREFS = path.join(root, `prefs-${Math.random()}.json`)
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const c: Call = {
      method: init?.method ?? "GET",
      url: String(url),
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined,
      auth: new Headers(init?.headers).get("authorization"),
    }
    calls.push(c)
    const r = answer(c)
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } })
  })
})
afterEach(() => vi.unstubAllGlobals())
afterAll(() => rmSync(root, { recursive: true, force: true }))

const token = async () => "device-token"
const shares = (dir = root) => sharing(token, async () => "github-token", async () => dir)
const LINK = { id: "rl_0123456789abcdef0123", url: "https://raea.io/r/abc/", state: "live" }

test("a plan without review links is told before a byte is uploaded, as data the page shows with an upgrade", async () => {
  answer = (c) => (c.url.endsWith("/v1/review-links") ? { status: 402, body: { error: "plan_required", message: "Review links are part of Pro and Team." } } : { status: 500 })
  const out = await shares().ask({ op: "share", path: "/media/renders/cut.mp4", title: "Cut", item: "i-1", project: "p-1", days: 30 })
  expect(out).toEqual({ plan_required: true, message: "Review links are part of Pro and Team." })
  expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(["POST /v1/review-links"])
  expect(calls[0].body).toMatchObject({ type: "video/mp4", title: "Cut", item: "i-1", project: "p-1", days: 30 })
  expect(calls[0].body?.sha256).toMatch(/^[0-9a-f]{64}$/)
  expect(calls[0].auth).toBe("Bearer device-token")
})

test("a file not in storage yet goes up, then the link is asked for again", async () => {
  let asked = 0
  answer = (c) => {
    const p = new URL(c.url).pathname
    if (p === "/v1/review-links") return ++asked === 1 ? { status: 409, body: { error: "not_stored", message: "upload it first" } } : { status: 201, body: LINK }
    if (p === "/v1/storage/uploads") return { status: 200, body: { exists: true } }
    return { status: 500 }
  }
  const out = await shares().ask({ op: "share", path: "/media/renders/cut.mp4", title: "Cut" })
  expect(out).toEqual(LINK)
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/v1/review-links", "/v1/storage/uploads", "/v1/review-links"])
})

test("a cloud library's file goes out from its copy on this Mac, found by the library service (R6f)", async () => {
  writeFileSync(path.join(root, "still.jpg"), "not really a still")
  answer = (c) => (new URL(c.url).pathname === "/v1/review-links" ? { status: 201, body: LINK } : { status: 500 })
  const asked: Record<string, unknown>[] = []
  const s = sharing(token, async () => null, async () => root, async (b) => (asked.push(b), { file: path.join(root, "still.jpg") }))
  const out = await s.ask({ op: "share", library: "lib_cloud", source: "src_1", path: "/Footage/still.jpg", sha256: "a".repeat(64) })
  expect(out).toEqual(LINK)
  expect(asked[0]).toMatchObject({ library: "lib_cloud", source: "src_1", path: "/Footage/still.jpg" })
  // the hash is the file's own, not the one the page sent
  expect(calls[0].body).toMatchObject({ type: "image/jpeg", title: "still.jpg" })
  expect(calls[0].body?.sha256).not.toBe("a".repeat(64))
})

test("a cloud library's file already in raea's storage is linked by its hash, with nothing uploaded", async () => {
  answer = (c) => (new URL(c.url).pathname === "/v1/review-links" ? { status: 201, body: LINK } : { status: 500 })
  const s = sharing(token, async () => null, async () => root, async () => ({ stored: "b".repeat(64), name: "spot.mp4" }))
  expect(await s.ask({ op: "share", library: "lib_cloud", source: "src_c", path: "raea storage/spot.mp4", sha256: "b".repeat(64), title: "Spring spot" })).toEqual(LINK)
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/v1/review-links"])
  expect(calls[0].body).toMatchObject({ sha256: "b".repeat(64), type: "video/mp4", title: "Spring spot" })
})

test("a library's refusal (a library on this Mac only never shares) reaches the person as it was said", async () => {
  const s = sharing(token, async () => null, async () => root, async () => Promise.reject(new Error("only a cloud library's files go out on a review link")))
  await expect(s.ask({ op: "share", library: "loc_1", source: "lsrc_1", path: "/a/b.jpg", sha256: "c".repeat(64) })).rejects.toThrow(/only a cloud library/)
  expect(calls).toEqual([])
})

test("several of a cloud library's files go out on one link: each its own link, one passed as it is, then the set (R6g)", async () => {
  writeFileSync(path.join(root, "a.jpg"), "a still")
  let n = 0
  answer = (c) => {
    const p = new URL(c.url).pathname
    if (p === "/v1/review-links") return { status: 201, body: { ...LINK, id: `rl_${String(++n).padStart(20, "0")}` } }
    if (p === "/v1/review-sets") return { status: 201, body: { id: "rs_1", url: "https://raea.io/r/set/" } }
    return { status: 500 }
  }
  const s = sharing(token, async () => null, async () => root, async (b) => ({ file: path.join(root, path.basename(String(b.path))) }))
  const kept = `rl_${"f".repeat(20)}`
  const out = await s.ask({ op: "share-set", title: "Round 1", files: [{ library: "lib_c", source: "src_1", path: "media/a.jpg", sha256: "a".repeat(64) }, { link: kept }] })
  expect(out).toEqual({ id: "rs_1", url: "https://raea.io/r/set/" })
  expect(calls.map((c) => new URL(c.url).pathname)).toEqual(["/v1/review-links", "/v1/review-sets"])
  expect(calls[1].body).toEqual({ title: "Round 1", links: ["rl_00000000000000000001", kept] })
})

test("a link of several needs two files or more and a name, said before anything is asked", async () => {
  const s = sharing(token, async () => null, async () => root, async () => ({ file: path.join(root, "a.jpg") }))
  await expect(s.ask({ op: "share-set", title: "One", files: [{ link: `rl_${"f".repeat(20)}` }] })).rejects.toThrow(/two or more/)
  await expect(s.ask({ op: "share-set", title: " ", files: [{ link: `rl_${"f".repeat(20)}` }, { link: `rl_${"e".repeat(20)}` }] })).rejects.toThrow(/Name the link/)
  expect(calls).toEqual([])
})

test("a file that isn't a video, still or sound is refused before anything is asked", async () => {
  writeFileSync(path.join(root, "media", "renders", "notes.txt"), "words")
  await expect(shares().ask({ op: "share", path: "/media/renders/notes.txt" })).rejects.toThrow(/video, a still or a sound/)
  expect(calls).toEqual([])
})

test("signed out, nothing is asked and the person is told where to sign in", async () => {
  const out = sharing(async () => null, async () => null, async () => root)
  await expect(out.ask({ op: "links" })).rejects.toThrow(/Sign in to raea first/)
  expect(calls).toEqual([])
})

test("agents are refused until the person lets them share, and never answer invites or leave projects for them", async () => {
  answer = () => ({ status: 200, body: { links: [] } })
  const s = shares()
  expect(agentsMayShare()).toBe(false)
  await expect(s.agent({ op: "links" })).rejects.toThrow(/Let agents share/)
  expect(calls).toEqual([])
  await s.ask({ op: "agents", on: true })
  expect(agentsMayShare()).toBe(true)
  await expect(s.agent({ op: "links" })).resolves.toEqual({ links: [] })
  for (const op of ["answer", "invites", "leave", "shared", "agents", "send"]) await expect(s.agent({ op })).rejects.toThrow(/the person's own/)
  writePref("agentsShare", false)
  await expect(s.agent({ op: "links" })).rejects.toThrow(/Let agents share/)
})

test("a live link goes out by email to the addresses given, trimmed, with the note; none given asks nothing (EM5h)", async () => {
  answer = (c) =>
    new URL(c.url).pathname === `/v1/review-links/${LINK.id}/send`
      ? { status: 200, body: { sent: 1, suppressed: 1, results: [{ to: "ana@example.com", status: "sent" }, { to: "bo@example.com", status: "suppressed" }] } }
      : { status: 500 }
  const out = await shares().ask({ op: "send", id: LINK.id, to: [" ana@example.com ", "", "bo@example.com"], note: "  v2 has the new ending  " })
  expect(out).toMatchObject({ sent: 1, suppressed: 1 })
  expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([`POST /v1/review-links/${LINK.id}/send`])
  expect(calls[0].body).toEqual({ to: ["ana@example.com", "bo@example.com"], note: "v2 has the new ending" })
  calls = []
  await expect(shares().ask({ op: "send", id: LINK.id, to: [" "] })).rejects.toThrow(/Add an email address/)
  expect(calls).toEqual([])
  // raea-api's refusals (a stopped link, the day's limit) reach the person as said
  answer = () => ({ status: 429, body: { error: "review_limit", message: "You've sent review links to 100 people today. Try again tomorrow." } })
  await expect(shares().ask({ op: "send", id: LINK.id, to: ["ana@example.com"] })).rejects.toThrow(/100 people today/)
})

test("a file's type by its extension: video, still and sound only", () => {
  expect(typeOf("a.MP4")).toBe("video/mp4")
  expect(typeOf("a.mov")).toBe("video/quicktime")
  expect(typeOf("a.png")).toBe("image/png")
  expect(typeOf("a.wav")).toBe("audio/wav")
  expect(typeOf("a.glb")).toBeUndefined()
})

function repo(origin?: string, lfs?: string) {
  const dir = mkdtempSync(path.join(root, "repo-"))
  execFileSync("git", ["init", "-q"], { cwd: dir })
  if (origin) execFileSync("git", ["remote", "add", "origin", origin], { cwd: dir })
  if (lfs) writeFileSync(path.join(dir, ".lfsconfig"), `[lfs]\n\turl = ${lfs}\n`)
  mkdirSync(path.join(dir, "projects", "p-1"), { recursive: true })
  return dir
}
const OWNER = "4f1c2b8e-1a2b-4c3d-8e9f-0123456789ab"

test("a project's repo: its GitHub name from origin and its place in raea from .lfsconfig, from any folder inside it", async () => {
  const dir = repo("https://github.com/someone/films.git", `http://api.test/lfs/${OWNER}/films`)
  expect(await remoteOf(path.join(dir, "projects", "p-1"))).toEqual({ github: "someone/films", owner: OWNER, name: "films", code: { host: "GitHub", path: "someone/films", url: "https://github.com/someone/films" } })
  expect(await remoteOf(repo("git@github.com:someone/films.git", `http://api.test/lfs/${OWNER}/films`))).toMatchObject({ github: "someone/films" })
  expect(await remoteOf(repo("https://github.com/someone/films.git"))).toBeNull()
  expect(await remoteOf(root)).toBeNull()
})

test("a repo's code can be on any git host, or none yet: raea keeps only its media", () => {
  expect(codeRemote("git@gitlab.com:team/films.git")).toEqual({ host: "GitLab", path: "team/films", url: "https://gitlab.com/team/films" })
  expect(codeRemote("ssh://git@git.example.org:2222/me/films.git")).toEqual({ host: "git.example.org", path: "me/films", url: "https://git.example.org/me/films" })
  expect(codeRemote("https://git.studio.lan/films")).toEqual({ host: "git.studio.lan", path: "films", url: "https://git.studio.lan/films" })
  expect(codeRemote("/Volumes/Backup/films.git")).toEqual({ host: "This Mac", path: "/Volumes/Backup/films.git", url: null })
  expect(codeRemote("")).toBeNull()
})

test("a project saved to raea shows where its code stands: commits to push, and changes in its own folder only (R6h)", async () => {
  const dir = repo("https://github.com/someone/films.git", `http://api.test/lfs/${OWNER}/films`)
  const p1 = path.join(dir, "projects", "p-1")
  const g = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { cwd: dir, stdio: "pipe" })
  writeFileSync(path.join(p1, "main.tsx"), "1")
  g("add", "-A")
  g("commit", "-qm", "one")
  // where it pushes to: any remote's branch, here a bare repo beside it, never GitHub
  const bare = mkdtempSync(path.join(root, "bare-"))
  execFileSync("git", ["init", "-q", "--bare"], { cwd: bare })
  g("remote", "add", "up", bare)
  g("push", "-q", "-u", "up", "HEAD")
  const projects = async (d: string) => ((await shares(d).ask({ op: "projects", projects: [{ project: "p-1" }, { nope: 1 }] })) as { projects: unknown[] }).projects
  const pushed = { upstream: expect.stringMatching(/^up\//), ahead: 0, behind: 0, changed: 0 }
  expect(await projects(p1)).toEqual([{ project: "p-1", dir: p1, repo: { github: "someone/films", owner: OWNER, name: "films", code: { host: "GitHub", path: "someone/films", url: "https://github.com/someone/films" } }, sync: pushed }])
  writeFileSync(path.join(p1, "main.tsx"), "2")
  g("commit", "-qam", "two")
  writeFileSync(path.join(p1, "main.tsx"), "3")
  writeFileSync(path.join(dir, "elsewhere.txt"), "another project's change")
  expect((await projects(p1))[0]).toMatchObject({ sync: { ahead: 1, behind: 0, changed: 1 } })
  // a folder not saved to raea has no repo, so nothing about its code is read
  expect(await projects(root)).toEqual([{ project: "p-1", dir: root, repo: null, sync: null }])
})

test("inviting someone adds them to the project in raea, then to its GitHub repo with the owner's own sign-in", async () => {
  const dir = repo("https://github.com/someone/films.git", `http://api.test/lfs/${OWNER}/films`)
  answer = (c) => {
    if (c.url === "http://api.test/v1/projects/films/collaborators") return { status: 200, body: { invited: { user_id: "u2", login: "pal", github_login: "pal-gh" }, collaborators: [] } }
    if (c.url === "http://github.test/repos/someone/films/collaborators/pal-gh") return { status: 201, body: {} }
    return { status: 500 }
  }
  const out = (await shares(dir).ask({ op: "invite", project: "p-1", login: "pal" })) as { github: string }
  expect(out.github).toBe("invited")
  expect(calls[0].body).toEqual({ login: "pal", github: "someone/films" })
  expect(calls[1]).toMatchObject({ method: "PUT", auth: "Bearer github-token", body: { permission: "push" } })
})

test("a project's people come with every project its repo holds: an invite gives the whole workspace's repo (0.1.4 review B8)", async () => {
  const dir = repo("https://github.com/someone/internal.git", `http://api.test/lfs/${OWNER}/internal`)
  // a monorepo workspace: two projects in its repo, and one that is a repo of its own (a submodule)
  const ws = path.join(dir, ".raea", "workspace")
  mkdirSync(path.dirname(ws), { recursive: true })
  writeFileSync(ws, "[workspace]\n\tname = Internal\n")
  const project = (name: string, title: string, storage: string) => {
    mkdirSync(path.join(dir, "projects", name), { recursive: true })
    writeFileSync(path.join(dir, "projects", name, "brief.ts"), `export default brief({\n  title: ${JSON.stringify(title)},\n})\n`)
    for (const [k, v] of [["path", `projects/${name}`], ["storage", storage]]) execFileSync("git", ["config", "-f", ws, `project.${name}.${k}`, v])
  }
  project("p-1", "Launch film", "inline")
  project("p-ides", "The Ides of March", "inline")
  project("p-own", "Its own repo", "submodule")
  answer = (c) => (c.url === "http://api.test/v1/projects/internal/collaborators" ? { status: 200, body: { collaborators: [], max: 5, team: true } } : { status: 500 })
  const out = (await shares(path.join(dir, "projects", "p-1")).ask({ op: "collaborators", project: "p-1" })) as { projects: unknown }
  expect(out).toMatchObject({ team: true, repo: { github: "someone/internal", name: "internal" } })
  expect(out.projects).toEqual([
    { id: "p-1", title: "Launch film" },
    { id: "p-ides", title: "The Ides of March" },
  ])
  // a project in a repo of its own: only itself
  const own = mkdtempSync(path.join(root, "own-"))
  execFileSync("git", ["init", "-q"], { cwd: own })
  execFileSync("git", ["remote", "add", "origin", "https://github.com/someone/cut.git"], { cwd: own })
  writeFileSync(path.join(own, ".lfsconfig"), `[lfs]\n\turl = http://api.test/lfs/${OWNER}/cut\n`)
  mkdirSync(path.join(own, ".raea"))
  writeFileSync(path.join(own, ".raea", "project"), "[project]\n\tid = pj_0000cut1\n\tname = cut\n")
  writeFileSync(path.join(own, "brief.ts"), `export default brief({\n  title: "The cut",\n})\n`)
  answer = (c) => (c.url === "http://api.test/v1/projects/cut/collaborators" ? { status: 200, body: { collaborators: [], max: 5, team: true } } : { status: 500 })
  expect(((await shares(own).ask({ op: "collaborators", project: "cut" })) as { projects: unknown }).projects).toEqual([{ id: "cut", title: "The cut" }])
})

test("a project not saved to GitHub with raea's storage has no one to invite yet", async () => {
  const dir = repo()
  await expect(shares(dir).ask({ op: "invite", project: "p-1", login: "pal" })).rejects.toThrow(/Save this project to GitHub first/)
  expect(await shares(dir).ask({ op: "collaborators", project: "p-1" })).toEqual({ collaborators: [], max: 0, team: false, repo: null, projects: [] })
  expect(calls).toEqual([])
})

test("ids go into the API's paths only when they look like ids", async () => {
  await expect(shares().ask({ op: "stop", id: "../../v1/admin" })).rejects.toThrow(/Which link/)
  await expect(shares().ask({ op: "leave", owner: OWNER, repo: "a/b" })).rejects.toThrow(/Which project/)
  expect(calls).toEqual([])
})
