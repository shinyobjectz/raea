// raea cloud's use of the library indexer (docs/cloud-ingest.feature IG5, IG8): the desktop's own indexFile (apps/app
// host/library/index-file.ts) on a synced file, run on Modal (sdk/cloud/deploy/modal/ingest.py) instead of handing
// its fragment to the API worker; a stand-in client keeps what it would upload, and the fragment comes back with its
// posters, for raea cloud to write to turbopuffer in raea-api's layout (apps/site/api src/library/tpuf.ts).
//
// Documents are new here (indexFile takes video, pictures and sound): a PDF's text (pdftotext) or a plain text file
// (a Google Doc exported as text by Drive), in windows of about 1,200 characters, each a words row of its own.
import { execFile } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import { sha256 } from "../../../../../apps/app/host/library/api.ts"
import { asDocument, asQuery, f16, MODEL, texts } from "../../../../../apps/app/host/library/embed.ts"
import { type Fragment, indexFile, type Kind } from "../../../../../apps/app/host/library/index-file.ts"

export { MODEL }
export type CloudKind = Kind | "doc"

const WINDOW = 1200
const MAX_WINDOWS = 24

/** a document's text: a PDF's through pdftotext, anything else read as UTF-8 */
async function textOf(file: string): Promise<string> {
  const head = readFileSync(file).subarray(0, 5).toString("latin1")
  if (head === "%PDF-") {
    return await new Promise<string>((ok, fail) => execFile("pdftotext", ["-layout", "-q", file, "-"], { maxBuffer: 64 << 20 }, (e, o) => (e ? fail(e) : ok(o))))
  }
  return readFileSync(file, "utf8")
}

/** the text in windows that end at a paragraph or sentence where one is near */
export function windowsOf(text: string, size = WINDOW, max = MAX_WINDOWS): string[] {
  const t = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
  const out: string[] = []
  for (let i = 0; i < t.length && out.length < max; ) {
    let end = Math.min(t.length, i + size)
    if (end < t.length) {
      const para = t.lastIndexOf("\n\n", end)
      const stop = t.lastIndexOf(". ", end)
      const cut = para > i + size / 2 ? para : stop > i + size / 2 ? stop + 1 : end
      end = cut
    }
    const w = t.slice(i, end).trim()
    if (w) out.push(w)
    i = end
  }
  return out
}

/** a file's fragment and the posters it names (id to base64 WebP) */
export async function fragmentOf(file: string, name: string, kind: CloudKind, onStep?: (s: string) => void): Promise<{ fragment: Fragment; posters: Record<string, string> }> {
  const sha = await sha256(file)
  if (kind === "doc") {
    const words = windowsOf(await textOf(file).catch(() => ""))
    const title = path.basename(name)
    const docs = (words.length ? words : [title]).map((w) => asDocument(w, title))
    const vecs: number[][] = []
    for (let i = 0; i < docs.length; i += 16) vecs.push(...(await texts(docs.slice(i, i + 16))))
    const segments = vecs.map((v, i) => ({ i, t0: 0, t1: 0, text: words[i] ?? title, t: f16(v) }))
    return { fragment: { v: 1, model: MODEL, sha256: sha, kind: "doc" as Kind, labels: [], segments }, posters: {} }
  }
  const blobs = new Map<string, Buffer>()
  let n = 0
  let made: string | undefined
  const client = {
    put: async (p: string) => {
      const id = `p${++n}`
      blobs.set(id, readFileSync(p))
      return id
    },
    call: async (_method: string, _path: string, body?: { fragment?: string }) => {
      made = body?.fragment
      return {}
    },
  }
  await indexFile(client as never, file, name, sha, kind, onStep)
  const fragment = JSON.parse(blobs.get(made!)!.toString("utf8")) as Fragment
  const named = new Set([fragment.thumb, ...fragment.segments.map((s) => s.thumb)].filter(Boolean) as string[])
  const posters = Object.fromEntries([...named].map((id) => [id, blobs.get(id)!.toString("base64")]))
  return { fragment, posters }
}

/** search words as EmbeddingGemma 2 query vectors, f16 base64 like a fragment's */
export async function queryVectors(words: string[]): Promise<string[]> {
  return (await texts(words.map(asQuery))).map(f16)
}
