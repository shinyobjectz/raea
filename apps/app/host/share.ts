import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { statSync } from "node:fs"
import path from "node:path"
import { readPrefs, writePref } from "./app-prefs.ts"
import { API } from "./auth.ts"
import { cloneShared, findClone } from "./clone.ts"
import { sha256, store } from "./keep.ts"
import { syncOf } from "./project-sync.ts"
import { projectsInRepo, repoOf } from "./projects.ts"
import { resolve } from "./publish-source.ts"
import { osWords } from "../src/lib/machine.ts"

// Review links and a project's collaborators (raea docs/review.feature R4, R5; raea-api review.ts, collaborators.ts),
// asked with this computer's device token so the page never holds it. Shane 11-11: review links on Pro and Team, inviting
// collaborators on Team, a Share button at the top right of a feed item, links you can manage, and agents that can do
// all of it when the person allows them (Settings → Sharing; off until they turn it on). POST /host/share {op, ...}:
//   links {item?}                       -> {links, max}           newest first
//   link {id}                           -> link + {versions, comments, viewers}
//   share {path, title, item?, project?, days?, download?, password?}
//                                       -> link | {plan_required, message}   the file goes to the person's storage first
//                                          (unless it's there); an item with a live link gets it as the next version
//   share {library, source, path, sha256, title?, ...}   a cloud library's file, as its listing names it (R6f: a
//                                          library on this computer only never shares; library/service.ts shareable)
//   share-set {title, files: [{library, source, path, sha256} | {link}], days?}
//                                       -> set | {plan_required, message}   several of a cloud library's files on one
//                                          link (R6g, frame.io's presentation link): each file gets its own link (a
//                                          file already on a live one passes that link's id instead), then raea-api's
//                                          review-sets lists them on one address
//   sets                                -> {sets, max}
//   stop-set {id}                       -> {ok}             the set's address ends; its links stay
//   change {id, title?, days?, download?, password?} -> link
//   stop {id}                           -> {ok}
//   send {id, to, note?}                -> {sent, suppressed, results: [{to, status}]}  mails a live link to up to 25
//                                          addresses (raea docs/email.feature EM5h; raea-api mail/review-send.ts): the
//                                          person's own to do, never an agent's
//   reply {id, body, parent?, version?} -> {comment}               the person's answer on the link's page
//   resolve {id, comment, resolved}     -> {comment}
//   collaborators {project, workspace}  -> {collaborators, max, team, repo: {github, owner, name} | null, projects}
//                                          projects: every project in that repo, [{id, title}], which an invite gives
//                                          too (a workspace's repo holds all its inline projects: 0.1.4 review B8)
//   invite {project, workspace, login}  -> {invited, collaborators, github}  and on GitHub: the person's own sign-in adds
//                                          them to the project's repo (raea-api holds no GitHub token)
//   uninvite {project, workspace, user} -> {collaborators}          (GitHub access stays the owner's to take back there)
//   invites                             -> {invites}               projects others invited this person into
//   answer {owner, repo, accept}        -> {joined: {..., github}} | {declined}  accepting takes GitHub's invite too
//   shared                              -> {projects}              each with `here`: its workspace on this computer, or null
//   clone {owner, repo, github}         -> {workspace, dir, projects, already?}  open a shared project in raea
//                                          (clone.ts): it's in the sidebar once the clone answers; media follows
//   leave {owner, repo}                 -> {ok}                    stop being a collaborator on someone's project
//   hash {path}                         -> {sha256}                the file's hash, so the page can tell whether a
//                                                                  link already shows this version
//   projects {projects: [{project, workspace}]}
//                                       -> {projects: [{project, dir, repo, sync}]}  each project's folder on this computer,
//                                          its repo (GitHub, and its media's place in raea) and where its code stands
//                                          (project-sync.ts), for the Library's Projects (R6h); null where it has none
//   agents {on?}                        -> {on}                    may the person's agents share and invite
// Agents reach the same ops through the feed's tools (src/acp/protocol.ts share_*), refused unless `agents` is on.

type Token = () => Promise<string | null>
/** the project's folder on this computer, or null when it hasn't one */
type Dir = (project: string, workspace?: string) => Promise<string | null>

const TYPES: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac",
}
export const typeOf = (file: string) => TYPES[path.extname(file).slice(1).toLowerCase()]

const GITHUB_API = () => process.env.RAEA_GITHUB_API ?? "https://api.github.com"
/** files one link of several holds at most (raea-api review-sets.ts SET_MAX) */
export const SET_MAX = 50

/** may the person's agents make, change and stop review links and invite collaborators (Settings → Sharing) */
export const agentsMayShare = () => readPrefs().agentsShare === true

class Refused extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const git = (dir: string, args: string[]) =>
  new Promise<string>((ok) => execFile("git", args, { cwd: dir }, (e, out) => ok(e ? "" : out.trim())))

/** The project's GitHub repo (owner/name, from origin) and its media's place in raea (the .lfsconfig URL's owner and
 *  repo), or null when it has neither yet: it hasn't been saved to GitHub (Settings → Projects). */
/** Where a repo's code goes: its origin's host, said by name for the ones people know ("GitHub"), and its path there,
 *  with a page to open when it's on the web. Any git host works: raea keeps only the media (Git LFS), so the history
 *  can be on GitHub, GitLab, a server of the person's own, or nowhere yet (11-12, Shane: "our own git sync or github
 *  or elsewhere for the code and ours for lfs"). */
export interface CodeRemote { host: string; path: string; url: string | null }

const KNOWN_HOSTS: Record<string, string> = { "github.com": "GitHub", "gitlab.com": "GitLab", "bitbucket.org": "Bitbucket", "codeberg.org": "Codeberg" }

export function codeRemote(origin: string): CodeRemote | null {
  const o = origin.trim()
  if (!o) return null
  // https://host/a/b(.git), ssh://git@host:22/a/b, git@host:a/b; anything else (a path on disk) by itself
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/](.+?)(?:\.git)?\/?$/i.exec(o)
  if (!m || o.startsWith("/") || o.startsWith("file:")) return { host: osWords("This Mac"), path: o.replace(/^file:\/\//, ""), url: null }
  const [, host, where] = m
  const web = /^https?:\/\//.test(o) || o.includes("@") || o.startsWith("ssh:")
  return { host: KNOWN_HOSTS[host.toLowerCase()] ?? host, path: where, url: web ? `https://${host}/${where}` : null }
}

export async function remoteOf(dir: string): Promise<{ github: string; owner: string; name: string; code: CodeRemote | null } | null> {
  const top = await git(dir, ["rev-parse", "--show-toplevel"])
  if (!top) return null
  const origin = await git(top, ["config", "--get", "remote.origin.url"])
  const github = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(origin)?.[1] ?? ""
  const lfs = (await readFile(path.join(top, ".lfsconfig"), "utf8").catch(() => "")).match(/\/lfs\/([0-9a-f-]{36})\/([\w.-]+)/)
  if (!lfs) return null
  return { github, owner: lfs[1], name: lfs[2], code: codeRemote(origin) }
}

/** a cloud library's file to share: its copy on this computer, or its hash when it's in raea's storage already */
type LibraryFile = (b: Record<string, unknown>) => Promise<{ file: string } | { stored: string; name: string }>

export function sharing(token: Token, github: () => Promise<string | null>, dir: Dir, fromLibrary?: LibraryFile) {
  async function call<T = Record<string, unknown>>(method: string, route: string, body?: unknown): Promise<T> {
    const t = await token()
    if (!t) throw new Refused(401, "signed_out", "Sign in to raea first (Settings → Account).")
    const host = new URL(API()).host
    const r = await fetch(`${API()}${route}`, {
      method,
      headers: { authorization: `Bearer ${t}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null)
    if (!r) throw new Refused(0, "offline", osWords(`Can't reach ${host}. Check this Mac's connection and try again.`))
    const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string }
    if (r.status === 404 && j.error === undefined) throw new Refused(404, "unavailable", "Review links aren't available on raea's service yet.")
    if (!r.ok) throw new Refused(r.status, j.error ?? String(r.status), j.message ?? j.error ?? `${host} refused the request (${r.status}).`)
    return j as T
  }
  const id = (v: unknown, what = "link") => {
    if (typeof v !== "string" || !/^[\w-]+$/.test(v)) throw new Error(`Which ${what}? An id is needed.`)
    return encodeURIComponent(v)
  }
  const repoName = (v: unknown) => {
    if (typeof v !== "string" || !/^[\w.-]{1,100}$/.test(v)) throw new Error("Which project? Its repo's name is needed.")
    return v
  }

  /** the file's link: asked first by its hash, so a plan without links is told before a byte is uploaded */
  async function share(b: Record<string, unknown>) {
    const t = await token()
    if (!t) throw new Error("Sign in to raea first (Settings → Account).")
    const titled = (name: string) => (typeof b.title === "string" && b.title.trim() ? b.title.trim() : name)
    // a cloud library's file (the Library's Share for review)
    if (typeof b.library === "string") {
      if (!fromLibrary) throw new Error("Libraries aren't reachable from here.")
      const got = await fromLibrary(b)
      if ("file" in got) return link(got.file, titled(path.basename(got.file)), t, b)
      const type = typeOf(got.name)
      if (!type) throw new Error("A review link plays a video, a still or a sound; this file is none of those.")
      return make({ sha256: got.stored, type, title: titled(got.name) }, b).then((r) => r ?? Promise.reject(new Error(`${got.name} isn't in your raea storage any more.`)))
    }
    if (typeof b.path !== "string" || !b.path) throw new Error("Which file? The item's media path is needed.")
    const { file, done } = await resolve({ path: b.path }, token)
    try {
      return await link(file, titled(path.basename(b.path)), t, b)
    } finally {
      await done()
    }
  }

  /** several library files on one link: each one's own link first (made or passed), in the order given, then the set */
  async function shareSet(b: Record<string, unknown>) {
    const files = Array.isArray(b.files) ? (b.files.filter((f) => f && typeof f === "object") as Record<string, unknown>[]) : []
    if (files.length < 2) throw new Error("Pick two or more files to share them on one link.")
    if (files.length > SET_MAX) throw new Error(`One link holds up to ${SET_MAX} files.`)
    const title = typeof b.title === "string" ? b.title.trim() : ""
    if (!title) throw new Error("Name the link: reviewers see the name at the top of its page.")
    const links: string[] = []
    for (const f of files) {
      if (typeof f.link === "string") {
        links.push(id(f.link))
        continue
      }
      const r = (await share({ library: f.library, source: f.source, path: f.path, sha256: f.sha256, days: b.days })) as { id?: string; plan_required?: boolean }
      if (r.plan_required) return r
      if (typeof r.id !== "string") throw new Error("raea didn't make a link for one of the files; try again.")
      links.push(r.id)
    }
    return call("POST", "/v1/review-sets", { title, links, days: b.days })
  }

  /** the link, made when its file is in storage; null when it isn't yet */
  async function make(ask: { sha256: string; type: string; title: string }, b: Record<string, unknown>) {
    try {
      return await call("POST", "/v1/review-links", { ...ask, item: b.item, project: b.project, days: b.days, download: b.download, password: b.password || undefined })
    } catch (e) {
      if (e instanceof Refused && e.code === "plan_required") return { plan_required: true, message: e.message }
      if (e instanceof Refused && e.code === "not_stored") return null
      throw e
    }
  }

  /** a file on this computer on a link: asked for by its hash first, so a plan without links is told before a byte moves */
  async function link(file: string, title: string, t: string, b: Record<string, unknown>) {
    const type = typeOf(file)
    if (!type) throw new Error("A review link plays a video, a still or a sound; this file is none of those.")
    const ask = { sha256: await sha256(file), type, title }
    const first = await make(ask, b)
    if (first) return first
    // not in storage yet: up it goes (counted toward the plan's storage, like any kept file), then the link
    await store(API(), t, file).catch((e: Error) => {
      throw new Error(`Couldn't put the file in your raea storage (${(statSync(file).size / 1e6).toFixed(0)} MB): ${e.message}`)
    })
    return (await make(ask, b)) ?? Promise.reject(new Error("The file went up but raea's storage doesn't have it yet; try again."))
  }

  /** the project's folder on this computer, if it has one */
  async function folderOf(b: Record<string, unknown>) {
    if (typeof b.project !== "string") throw new Error("Which project?")
    return dir(b.project, typeof b.workspace === "string" ? b.workspace : undefined)
  }

  /** the project's repo as raea-api and GitHub name it; refused when it isn't the person's own yet */
  async function project(b: Record<string, unknown>) {
    const d = await folderOf(b)
    return d ? remoteOf(d) : null
  }

  async function invite(b: Record<string, unknown>) {
    const r = await project(b)
    if (!r) throw new Error("Save this project to GitHub first (it happens the first time it's saved while you're signed in), then invite people to it.")
    const out = await call<{ invited: { user_id: string; login: string; github_login: string | null } }>("POST", `/v1/projects/${repoName(r.name)}/collaborators`, { login: b.login, github: r.github || undefined })
    // their access to its history: a GitHub invite from the person's own account, when both have GitHub
    let gh = "skipped"
    if (r.github && out.invited.github_login) {
      const t = await github().catch(() => null)
      if (t) {
        const res = await fetch(`${GITHUB_API()}/repos/${r.github}/collaborators/${encodeURIComponent(out.invited.github_login)}`, {
          method: "PUT",
          headers: { authorization: `Bearer ${t}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "raea-feed" },
          body: JSON.stringify({ permission: "push" }),
        }).catch(() => null)
        gh = res?.status === 201 ? "invited" : res?.status === 204 ? "already" : `failed (${res?.status ?? "offline"})`
      }
    }
    return { ...out, github: gh }
  }

  async function answer(b: Record<string, unknown>) {
    const out = await call<{ joined?: { github: string | null } }>("POST", `/v1/project-invites/${id(b.owner, "owner")}/${repoName(b.repo)}`, { accept: b.accept === true })
    const repo = out.joined?.github
    if (!repo) return out
    // GitHub's own invite to the same repo, accepted with the person's sign-in, so they can pull its history
    const t = await github().catch(() => null)
    if (!t) return { ...out, github: "sign in with GitHub to get its history" }
    const h = { authorization: `Bearer ${t}`, accept: "application/vnd.github+json", "user-agent": "raea-feed" }
    const list = (await fetch(`${GITHUB_API()}/user/repository_invitations`, { headers: h }).then((r) => (r.ok ? r.json() : [])).catch(() => [])) as { id: number; repository: { full_name: string } }[]
    const inv = list.find((i) => i.repository.full_name.toLowerCase() === repo.toLowerCase())
    if (!inv) return { ...out, github: "no invite on GitHub (ask the owner to invite you again)" }
    const ok = await fetch(`${GITHUB_API()}/user/repository_invitations/${inv.id}`, { method: "PATCH", headers: h }).then((r) => r.status === 204).catch(() => false)
    return { ...out, github: ok ? "joined" : "accept it on github.com" }
  }

  async function ask(b: Record<string, unknown>): Promise<unknown> {
    switch (b.op) {
      case "links":
        return call("GET", `/v1/review-links${typeof b.item === "string" ? `?item=${encodeURIComponent(b.item)}` : ""}`)
      case "link":
        return call("GET", `/v1/review-links/${id(b.id)}`)
      case "share":
        return share(b)
      case "share-set":
        return shareSet(b)
      case "sets":
        return call("GET", "/v1/review-sets")
      case "stop-set":
        return call("DELETE", `/v1/review-sets/${id(b.id)}`)
      case "change":
        return call("PATCH", `/v1/review-links/${id(b.id)}`, { title: b.title, days: b.days, download: b.download, password: b.password })
      case "stop":
        return call("DELETE", `/v1/review-links/${id(b.id)}`)
      case "send": {
        const to = Array.isArray(b.to) ? b.to.filter((t): t is string => typeof t === "string" && t.trim() !== "").map((t) => t.trim()) : []
        if (!to.length) throw new Error("Who should get it? Add an email address.")
        return call("POST", `/v1/review-links/${id(b.id)}/send`, { to, note: typeof b.note === "string" && b.note.trim() ? b.note.trim() : undefined })
      }
      case "reply":
        return call("POST", `/v1/review-links/${id(b.id)}/comments`, { body: b.body, parent: b.parent, version: b.version })
      case "resolve":
        return call("PATCH", `/v1/review-links/${id(b.id)}/comments/${id(b.comment, "comment")}`, { resolved: b.resolved !== false })
      case "collaborators": {
        const d = await folderOf(b)
        const r = d ? await remoteOf(d) : null
        if (!d || !r) return { collaborators: [], max: 0, team: false, repo: null, projects: [] }
        const out = await call<Record<string, unknown>>("GET", `/v1/projects/${repoName(r.name)}/collaborators`)
        // what an invite gives: the whole repo, so every project in it, said before anyone is invited
        const projects = await projectsInRepo(await repoOf(d)).catch(() => [])
        return { ...out, repo: { github: r.github, owner: r.owner, name: r.name }, projects }
      }
      case "invite":
        return invite(b)
      case "uninvite": {
        const r = await project(b)
        if (!r) throw new Error("This project isn't in raea's storage yet.")
        return call("DELETE", `/v1/projects/${repoName(r.name)}/collaborators/${id(b.user, "person")}`)
      }
      case "invites":
        return call("GET", "/v1/project-invites")
      case "answer":
        return answer(b)
      case "shared": {
        // each with where this computer has it, when it does (clone.ts)
        const out = await call<{ projects: { github: string | null }[] }>("GET", "/v1/projects/shared")
        return { projects: await Promise.all(out.projects.map(async (p) => ({ ...p, here: p.github ? ((await findClone(p.github).catch(() => null))?.workspace ?? null) : null }))) }
      }
      case "clone":
        if (typeof b.repo !== "string" || typeof b.owner !== "string") throw new Error("Which project? Its owner and repo are needed.")
        return cloneShared({ owner: b.owner, repo: repoName(b.repo), github: typeof b.github === "string" ? b.github : null }, github)
      case "leave":
        return call("DELETE", `/v1/projects/shared/${id(b.owner, "owner")}/${repoName(b.repo)}`)
      case "hash": {
        if (typeof b.path !== "string" || !b.path) throw new Error("Which file?")
        const { file, done } = await resolve({ path: b.path }, token)
        try {
          return { sha256: await sha256(file) }
        } finally {
          await done()
        }
      }
      case "projects": {
        const asked = (Array.isArray(b.projects) ? b.projects : []).filter((p): p is { project: string; workspace?: string } => typeof p?.project === "string").slice(0, 200)
        return {
          projects: await Promise.all(
            asked.map(async ({ project, workspace }) => {
              const d = await dir(project, typeof workspace === "string" ? workspace : undefined).catch(() => null)
              const repo = d ? await remoteOf(d) : null
              return { project, dir: d, repo, sync: d && repo ? await syncOf(d) : null }
            }),
          ),
        }
      }
      case "agents":
        if (typeof b.on === "boolean") writePref("agentsShare", b.on)
        return { on: agentsMayShare() }
      default:
        throw new Error(`no share op ${String(b.op)}`)
    }
  }

  return {
    /** a file on this computer on a review link, for the host's own callers that found it themselves (a local
     *  workspace's delivered file: local-cloud/serve.ts). The same answers as `share`: the link, or a plan's refusal */
    async file(file: string, title: string, item?: string) {
      try {
        const t = await token()
        if (!t) throw new Refused(401, "signed_out", "Sign in to raea first (Settings → Account).")
        return await link(file, title, t, item ? { item } : {})
      } catch (e) {
        if (e instanceof Refused && e.code === "plan_required") return { plan_required: true, message: e.message }
        if (e instanceof Refused && e.code === "signed_out") return { signed_out: true, message: e.message }
        throw e
      }
    },
    async ask(b: Record<string, unknown>) {
      try {
        return await ask(b)
      } catch (e) {
        // the page shows a plan's limit with an upgrade, not as a failure
        if (e instanceof Refused && e.code === "plan_required") return { plan_required: true, message: e.message }
        throw e
      }
    },
    /** an agent's call (the feed's share_* tools): only when the person allows it, never answering invites for them,
     *  and never mailing anyone in their name */
    async agent(b: Record<string, unknown>) {
      if (!agentsMayShare()) throw new Error("The person hasn't allowed agents to share links or invite people. They can turn it on in raea: Settings → Sharing → Let agents share.")
      if (b.op === "answer" || b.op === "invites" || b.op === "agents" || b.op === "leave" || b.op === "shared" || b.op === "clone" || b.op === "send") throw new Error(`${String(b.op)} is the person's own to do`)
      return this.ask(b)
    },
  }
}
