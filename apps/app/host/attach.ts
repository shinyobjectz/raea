// A file attached in the composer (src/ui/Composer.tsx): written into the project's folder under attachments/, or the
// workspace's own folder for a chat outside every project, so the agent the message goes to can read it by its path.
// A review comment's files go there too, and the page shows them from there (GET /host/attachment).
import { createWriteStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import { existingProjectDir, projectDir } from "./projects.ts"
import { sendFile } from "./send-file.ts"

/** Where a project's folder is: made if need be when a file is written, only looked up when one is read. */
type DirOf = (workspace: string, project: string) => Promise<string | null>

/** A file name kept to safe characters, its extension kept. */
export function safeName(name: string): string {
  const base = path.basename(name || "file").replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "").trim()
  return base.slice(0, 120) || "file"
}

/** A name not taken in the folder: name.ext, then name-2.ext, name-3.ext… */
export function freeName(dir: string, name: string): string {
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem}-${n}${ext}`
    if (!existsSync(path.join(dir, candidate))) return candidate
  }
}

async function text(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = []
  for await (const c of req) parts.push(c as Buffer)
  return Buffer.concat(parts).toString("utf8")
}

/** Where a written file goes in the project: attachments/ (a message's, a comment's), or assets/ (a file dropped on the
 *  project's Source in a browser: src/compositions/AddFiles.tsx). */
const INTO = new Set(["attachments", "assets"])

/** POST /host/attach?workspace=W&project=P&name=N[&into=assets] with the file as the body: where it was written. With
 *  `encoding=base64` the body is the file's bytes in base64, as raea's window reads a picked file (src/lib/native.ts
 *  pickFiles: its page has no File to post). */
export async function attach(req: IncomingMessage, dirOf: DirOf = projectDir): Promise<{ path: string; name: string }> {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  const workspace = q.get("workspace") ?? ""
  const project = q.get("project") ?? ""
  if (!project) throw new Error("which project the file is for")
  const into = q.get("into") ?? "attachments"
  if (!INTO.has(into)) throw new Error(`a file can't be written into ${into}/`)
  const base = await dirOf(workspace, project)
  if (!base) throw new Error(`no folder for ${project}`)
  const dir = path.join(base, into)
  mkdirSync(dir, { recursive: true })
  const name = freeName(dir, safeName(q.get("name") ?? "file"))
  const file = path.join(dir, name)
  if (q.get("encoding") === "base64") writeFileSync(file, Buffer.from(await text(req), "base64"))
  else await pipeline(req, createWriteStream(file))
  return { path: file, name }
}

/** GET /host/attachment?workspace=W&project=P&name=N: a file attached in that project, from its attachments/ folder
 *  and nowhere else (a comment's image shown under it); 404 when this computer hasn't it. */
export async function attachment(req: IncomingMessage, res: ServerResponse, dirOf: DirOf = existingProjectDir): Promise<void> {
  const q = new URL(req.url ?? "/", "http://host").searchParams
  const name = path.basename(q.get("name") ?? "")
  const dir = name && !name.startsWith(".") ? await dirOf(q.get("workspace") ?? "", q.get("project") ?? "").catch(() => null) : null
  const file = dir ? path.join(dir, "attachments", name) : ""
  if (!file || !existsSync(file) || !statSync(file).isFile()) return void ((res.statusCode = 404), res.end("no such attachment"))
  sendFile(req, res, file)
}
