// A flow board's round trips (docs/whiteboards.feature CF1, CF2): the graph fetched from the host (host/flows.ts,
// which asks raea gen), laid out and saved into the board's file; a board's edits written into the workflow and the
// board laid out again from it; and Run again, whose outputs land on the board and in the feed.
import type { Item, WhiteboardItem } from "@/model/types"
import { postedItem } from "@/acp/post"
import { workspaceNameOf } from "@/model/workspace"
import { flowEdits, flowLayout } from "./flow"
import type { Changes, Graph } from "./flowTypes"
import { planWrite } from "./patch"
import { fontsIn, readable, save, saved, stableLabels, type Scene } from "./scene"

const call = async <T,>(item: WhiteboardItem, op: string, extra: Record<string, unknown> = {}): Promise<T> => {
  const r = await fetch("/host/flow", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, workspace: workspaceNameOf(item.project), project: item.project, file: item.flow, ...extra }) })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

export const flowGraph = (item: WhiteboardItem) => call<Graph>(item, "graph")
export const openFlow = (item: WhiteboardItem, source: string) => call<{ file: string; nodes: number }>(item, "open", { source })
export const setFlow = (item: WhiteboardItem, changes: Changes) => call<{ said: string }>(item, "set", { changes })

/** The flow laid out as Excalidraw elements, its text measured in the board's font. */
export async function flowScene(item: WhiteboardItem, g?: Graph): Promise<Scene & { graph: Graph }> {
  const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw")
  const graph = g ?? (await flowGraph(item))
  await fontsIn()
  const { skeletons, files } = flowLayout(graph)
  const elements = stableLabels(convertToExcalidrawElements(readable(skeletons), { regenerateIds: false }) as any[])
  return { elements, files: Object.fromEntries(files.map((f) => [f.id, { ...f, created: Date.now() }])), graph }
}

/** The board laid out from its workflow as it is now, over what's on the board (`current`, else its file): what
 *  people drew is kept, `remove` (texts that became notes) goes. Saved into the board's file. */
export async function flowBoard(item: WhiteboardItem, current?: any[], remove: string[] = []): Promise<Scene & { graph: Graph }> {
  const laid = await flowScene(item)
  const under = current ?? (await saved(item))?.elements ?? []
  const write = planWrite(laid.elements, under, remove)
  await save(item, { elements: write, files: laid.files })
  // the scene as it now stands: the written elements over the ones they replace
  const by = new Map(under.map((e: any) => [e.id, e]))
  for (const e of write) by.set(e.id, e)
  return { elements: [...by.values()], files: laid.files, graph: laid.graph }
}

/** A board's edits written into its workflow, and the board laid out again from it; null when nothing changed. */
export async function applyEdits(item: WhiteboardItem, elements: any[], graph: Graph) {
  const { changes, consumed } = flowEdits(elements, graph)
  if (!Object.keys(changes).length) return null
  await setFlow(item, changes)
  return { changes, scene: await flowBoard(item, elements, consumed) }
}

interface Store {
  addItem: (item: Item) => void
  updateItem: (id: string, f: (i: Item) => Item) => void
}

/** Runs the flow as it stands through raea gen. Each output is a look item in the feed, a new version of the one the
 *  same node made last time, and the board shows it under its node. */
export async function runFlow(item: WhiteboardItem, store: Store): Promise<{ outputs: { node: string; item: string }[] }> {
  const { outputs } = await call<{ outputs: { node: string; media: string }[] }>(item, "run")
  const made: { node: string; item: string }[] = []
  for (const [k, o] of outputs.entries()) {
    const before = item.outputs?.find((x) => x.node === o.node)?.item
    const look = postedItem({ type: "look", title: `${item.title}: output${outputs.length > 1 ? ` ${k + 1}` : ""}`, media: o.media, replaces: before }, item.project, item.connection ?? "")
    store.addItem(look)
    made.push({ node: o.node, item: look.id })
  }
  // the item changes, so an open board lays itself out again with the run's images
  store.updateItem(item.id, (i) => ({ ...i, outputs: made }) as Item)
  return { outputs: made }
}
