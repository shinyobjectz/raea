// A ComfyUI flow on a whiteboard (docs/whiteboards.feature CF1, CF2): the workflow JSON is a file in the project,
// whiteboards/NAME.comfy.json, beside the board's NAME.excalidraw, and stays the source of truth; the board is a view
// of it. raea gen reads and writes it (`raea gen comfy view|set|run`, io/gen-comfy), so the page never parses a
// workflow itself and ComfyUI's own frontend (GPL) is never used.
//
// Its input files (what its Load nodes name) are copied beside it (NAME.inputs/), so the flow runs from the project;
// each run's outputs go in NAME.runs/STAMP/, the newest named by NAME.runs/latest.json, and are copied where the page
// serves media, so a run's images can be feed items too.

import { execFile } from "node:child_process"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { cloneFileAsync } from "./clonefile.ts"
import { existsSync, statSync } from "node:fs"
import path from "node:path"
import { RENDERS } from "./paths.ts"
import type { Changes, Graph } from "../src/whiteboard/flowTypes.ts"

const RAEA = () => process.env.RAEA_BIN ?? "raea"
const raea = (args: string[]) =>
  new Promise<string>((ok, fail) => execFile(RAEA(), args, { maxBuffer: 64 << 20 }, (err, out, errOut) => (err ? fail(new Error(String(errOut || err).trim().split("\n").pop())) : ok(out))))

export type { Changes, Graph } from "../src/whiteboard/flowTypes.ts"

const FILE_KEYS = ["image", "file", "video", "audio"]
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" }

/** A flow's workflow path inside its project, refused if it leaves whiteboards/ or isn't a .comfy.json. */
export function flowPath(dir: string, file: string): string {
  const rel = path.normalize(file)
  if (!rel.startsWith("whiteboards" + path.sep) || !rel.endsWith(".comfy.json") || rel.includes("..")) throw new Error(`not a flow file: ${file}`)
  return path.join(dir, rel)
}

const base = (at: string) => at.slice(0, -".comfy.json".length)

/** Load nodes' file settings that name a file beside the workflow (or an absolute one). */
const inputsOf = (g: Omit<Graph, "images">, from: string) =>
  g.nodes.flatMap((n) =>
    n.class.startsWith("Load")
      ? n.widgets.filter((w) => FILE_KEYS.includes(w.name) && typeof w.value === "string").map((w) => ({ node: n.id, name: w.name, file: path.resolve(path.dirname(from), w.value as string) }))
      : [],
  ).filter((x) => existsSync(x.file) && statSync(x.file).isFile())

const view = async (at: string) => JSON.parse(await raea(["gen", "comfy", "view", at])) as Omit<Graph, "images">

/** Makes the flow's workflow in the project from one on this machine, its input files copied beside it. */
export async function open(dir: string, file: string, source: string): Promise<{ file: string; nodes: number }> {
  if (!path.isAbsolute(source) || !existsSync(source)) throw new Error(`${source || "the workflow"} isn't an absolute path to a file on this machine`)
  const at = flowPath(dir, file)
  await mkdir(path.dirname(at), { recursive: true })
  await cloneFileAsync(source, at)
  const g = await view(at)
  const ins = inputsOf(g, source)
  if (ins.length) {
    const folder = `${path.basename(base(at))}.inputs`
    await mkdir(path.join(path.dirname(at), folder), { recursive: true })
    for (const i of ins) await cloneFileAsync(i.file, path.join(path.dirname(at), folder, path.basename(i.file)))
    await set(dir, file, { widgets: ins.map((i) => ({ node: i.node, name: i.name, value: `${folder}/${path.basename(i.file)}` })) })
  }
  return { file, nodes: g.nodes.length }
}

const dataUrl = async (f: string) => `data:${MIME[path.extname(f).toLowerCase()] ?? "application/octet-stream"};base64,${(await readFile(f)).toString("base64")}`

/** The flow as a board shows it: nodes with their settings by name, links, groups, and each node's images. */
export async function graph(dir: string, file: string): Promise<Graph> {
  const at = flowPath(dir, file)
  const g = await view(at)
  const images: Graph["images"] = {}
  const add = async (node: string, role: "input" | "output", f: string) => {
    if (!MIME[path.extname(f).toLowerCase()]) return
    ;(images[node] ??= []).push({ role, dataURL: await dataUrl(f) })
  }
  for (const i of inputsOf(g, at)) await add(i.node, "input", i.file)
  const latest = await readFile(`${base(at)}.runs/latest.json`, "utf8").then((t) => JSON.parse(t) as { outputs: Record<string, string[]> }).catch(() => null)
  for (const [node, files] of Object.entries(latest?.outputs ?? {})) for (const f of files) await add(node, "output", path.join(path.dirname(at), f))
  return { ...g, images }
}

/** A board's edits written into the workflow (raea gen comfy set). */
export async function set(dir: string, file: string, changes: Changes): Promise<string> {
  const at = flowPath(dir, file)
  const tmp = `${at}.${process.pid}.changes.json`
  await writeFile(tmp, JSON.stringify(changes))
  try {
    return (await raea(["gen", "comfy", "set", at, tmp])).trim()
  } finally {
    await rm(tmp, { force: true })
  }
}

/** Runs the workflow as it is now on the ComfyUI server, through raea gen; its outputs by the node that made them,
 *  each also copied where the page serves media (renders/), for the feed. */
export async function run(dir: string, file: string): Promise<{ outputs: { node: string; media: string }[] }> {
  const at = flowPath(dir, file)
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const out = `${base(at)}.runs/${stamp}`
  const r = JSON.parse(await raea(["gen", "comfy", "run", at, "-o", out])) as { files: string[]; outputs?: Record<string, string[]> }
  const byNode = r.outputs ?? { "": r.files }
  const rel = Object.fromEntries(Object.entries(byNode).map(([n, fs]) => [n, fs.map((f) => path.relative(path.dirname(at), path.resolve(f)))]))
  await writeFile(`${base(at)}.runs/latest.json`, JSON.stringify({ stamp, outputs: rel }, null, 2) + "\n")
  await mkdir(RENDERS, { recursive: true })
  const outputs: { node: string; media: string }[] = []
  for (const [node, fs] of Object.entries(byNode)) {
    for (const f of fs) {
      const name = `flow-${path.basename(base(at))}-${stamp}-${path.basename(f)}`
      await cloneFileAsync(path.resolve(f), path.join(RENDERS, name))
      outputs.push({ node, media: `renders/${name}` })
    }
  }
  return { outputs }
}
