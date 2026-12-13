// whiteboard_read and whiteboard_write, as the page answers them (docs/whiteboards.feature WB3). The page answers
// because it has Excalidraw to measure text with: a write lays the plan out here and saves the elements into the
// board's file, where they merge with whatever people drew (host/whiteboards.ts).
import type { Item, WhiteboardItem } from "@/model/types"
import { applyPatch, checkPlan, planWrite, summarize, type BoardPatch } from "./patch"
import type { BoardPlan } from "./plan"
import { flowBoard, flowGraph, openFlow, runFlow, setFlow } from "./flowBoard"
import type { Changes } from "./flowTypes"
import { fontsIn, planScene, save, saved } from "./scene"

export interface WhiteboardWrite {
  board?: string
  plan?: BoardPlan
  patch?: BoardPatch
}

interface Ctx {
  project: string
  connection: string
  items: () => Item[]
  addItem: (item: Item) => void
  updateItem: (id: string, f: (i: Item) => Item) => void
}

let seq = 0
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "board"

export function whiteboardTools(ctx: Ctx) {
  const boardOf = (id: string) => {
    const item = ctx.items().find((i) => i.id === id)
    if (!item || item.type !== "whiteboard") throw new Error(`${id} isn't a whiteboard in this project (feed_items lists them)`)
    return item
  }
  // a new board's file, named after its title and kept apart from the project's other boards
  const fileFor = (title: string) => {
    const taken = new Set(ctx.items().flatMap((i) => (i.type === "whiteboard" && i.project === ctx.project ? [i.file] : [])))
    const base = `whiteboards/${slug(title)}`
    let file = `${base}.excalidraw`
    for (let n = 2; taken.has(file); n++) file = `${base}-${n}.excalidraw`
    return file
  }
  const newBoard = (title: string, file: string): WhiteboardItem => ({
    id: `i-wb-${Date.now().toString(36)}-${++seq}`,
    type: "whiteboard",
    title,
    project: ctx.project,
    status: "posted",
    about: [],
    when: new Date().toISOString(),
    notes: [],
    media: [],
    component: { template: "whiteboard" },
    connection: ctx.connection,
    file,
  })
  return {
    async read({ board }: { board: string }) {
      const item = boardOf(board)
      if (item.flow) {
        // a flow board reads as its workflow: nodes with settings by name, links, groups (flow_write changes them)
        const { images: _, ...flow } = await flowGraph(item)
        return { board, title: item.title, file: item.file, workflow: item.flow, flow, outputs: item.outputs ?? [] }
      }
      const kept = await saved(item)
      const elements = kept?.elements ?? (await planScene(item)).elements
      return { board, title: item.title, file: item.file, plan: item.plan ?? null, elements: summarize(elements) }
    },
    async flowBoard({ workflow, title }: { workflow: string; title: string }) {
      const file = fileFor(title)
      const item: WhiteboardItem = { ...newBoard(title, file), flow: file.replace(/\.excalidraw$/, ".comfy.json") }
      await openFlow(item, workflow)
      const b = await flowBoard(item)
      ctx.addItem(item)
      return { board: item.id, file: item.file, workflow: item.flow, nodes: b.graph.nodes.map((n) => ({ id: n.id, class: n.class, title: n.title })) }
    },
    async flowWrite({ board, ...changes }: { board: string } & Changes) {
      const item = boardOf(board)
      if (!item.flow) throw new Error(`${board} is a whiteboard, not a flow: change it with whiteboard_write`)
      const { said } = await setFlow(item, changes)
      await flowBoard(item)
      // the item changes, so an open board and its card lay themselves out again
      ctx.updateItem(item.id, (i) => ({ ...i }))
      return { board, said }
    },
    async flowRun({ board }: { board: string }) {
      const item = boardOf(board)
      if (!item.flow) throw new Error(`${board} is a whiteboard, not a flow`)
      return { board, ...(await runFlow(item, ctx)) }
    },
    async write(input: WhiteboardWrite) {
      if (!!input.plan === !!input.patch) throw new Error("send a plan (the whole board) or a patch (changes by id), not both or neither")
      const had = input.board ? boardOf(input.board) : undefined
      if (!had && !input.plan) throw new Error("a new board needs a plan; a patch changes a board that exists (name it with board)")
      const plan = input.plan ?? applyPatch(had!.plan ?? { title: had!.title, sections: [] }, input.patch!)
      checkPlan(plan)
      const item: WhiteboardItem = had ? { ...had, title: plan.title, plan } : { ...newBoard(plan.title, fileFor(plan.title)), plan }
      // text is measured in the board's font, as the editor will draw it
      await fontsIn()
      const laid = await planScene(item)
      const file = had ? await saved(had) : null
      const elements = planWrite(laid.elements, file?.elements ?? [], input.patch?.remove)
      // the file first, so the card and an open editor read the new board when the item changes
      await save(item, { elements, files: laid.files })
      if (had) ctx.updateItem(item.id, () => item)
      else ctx.addItem(item)
      return { board: item.id, file: item.file, sections: plan.sections.map((s) => s.id), notes: plan.sections.reduce((n, s) => n + s.notes.length, 0) }
    },
  }
}
