import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"

// Where the host reads the built page and keeps what it makes. In the repo, both are the app's own folders; raea.app
// (docs/app.feature AP6) is signed and read-only, so it names a data folder for media (RAEA_FEED_MEDIA: ~/.raea/feed/media)
// and the bundle's folder for the page (RAEA_FEED_APP: its dist/ and public/).

/** the app's folder: dist/ (the built page) and public/ (its static files) */
export const APP = process.env.RAEA_FEED_APP ?? path.join(import.meta.dirname, "..")
/** the page's media, served at /media: renders are written here (renders/) and played from here */
export const MEDIA = process.env.RAEA_FEED_MEDIA ?? path.join(APP, "public", "media")
/** where compositions render to */
export const RENDERS = path.join(MEDIA, "renders")

/** a project's id as raea writes it in .raea/project (`raea project new`: pj_ and eight hex digits; a clone's the same) */
const PROJECT_ID = /^pj_[\w-]{1,64}$/

/** The id in the nearest raea project's .raea/project (git config: `[project]` `id = pj_…`) at or above `from`, or
 *  null outside every project. */
export function projectIdOf(from: string): string | null {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    const file = path.join(d, ".raea", "project")
    if (existsSync(file)) {
      let section = ""
      for (const line of readFileSync(file, "utf8").split("\n")) {
        const head = /^\s*\[\s*([\w.-]+)[^\]]*\]/.exec(line)
        if (head) section = head[1].toLowerCase()
        const id = section === "project" ? /^\s*id\s*=\s*"?([^"\s;#]+)"?\s*(?:[;#].*)?$/i.exec(line) : null
        if (id) return PROJECT_ID.test(id[1]) ? id[1] : null
      }
      return null
    }
    if (path.dirname(d) === d) return null
  }
}

/** The folder a composition's renders go to, as a media path: renders/<project id> for a composition in a raea project,
 *  so a render of one project's NAME.tsx never replaces another's (0.1.4 review: B's render took A's place, and A's
 *  Compositions page called it A's); renders for one outside every project, as every render went before. */
export function rendersOf(tsx: string): string {
  const id = projectIdOf(path.dirname(path.resolve(tsx)))
  return id ? `renders/${id}` : "renders"
}

/** A composition's render file (NAME + `ext`: .mp4, .render.json, .make.json) as this host made it, or undefined: in
 *  its project's folder, else where renders went before they were kept by project (renders/NAME…). */
export function renderFile(tsx: string, ext: string): string | undefined {
  const name = path.basename(tsx, ".tsx")
  return [path.join(MEDIA, rendersOf(tsx), `${name}${ext}`), path.join(RENDERS, `${name}${ext}`)].find(existsSync)
}

/** renders/ and each project's folder in it: every folder a composition's render can be in. */
export function renderFolders(): string[] {
  if (!existsSync(RENDERS)) return []
  return [RENDERS, ...readdirSync(RENDERS, { withFileTypes: true }).flatMap((e) => (e.isDirectory() && PROJECT_ID.test(e.name) ? [path.join(RENDERS, e.name)] : []))]
}
