// A whiteboard item's scene, for the card's preview and the editor alike: its file in the project (WB2: the host reads
// and writes whiteboards/NAME.excalidraw, host/whiteboards.ts), else the agent's plan laid out.
import { mediaUrl, world } from "@/model/data"
import type { WhiteboardItem } from "@/model/types"
import { workspaceNameOf } from "@/model/workspace"
import { layout } from "./plan"

export type Scene = { elements: any[]; files: Record<string, any> }

const board = async (item: WhiteboardItem, op: string, scene?: Scene) => {
  const r = await fetch("/host/whiteboard", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, workspace: workspaceNameOf(item.project), project: item.project, file: item.file, scene }) })
  if (!r.ok) throw new Error(await r.text())
  return r.json()
}

/** The board's text face (Shane 11-09: Excalidraw kept, but a readable font, not the hand-drawn one): Nunito, one of
 *  the fonts Excalidraw ships (public/excalidraw-assets/fonts). Excalidraw's FONT_FAMILY ids. */
export const BOARD_FONT = 6
const HAND_DRAWN = new Set([1, 5]) // Virgil, Excalifont

/** Skeletons with the board's font on every text and label that doesn't name one. */
export function readable<T extends Record<string, any>>(skeletons: T[]): T[] {
  return skeletons.map((s) => ({
    ...s,
    ...(s.type === "text" && s.fontFamily === undefined ? { fontFamily: BOARD_FONT } : {}),
    ...(s.label && s.label.fontFamily === undefined ? { label: { ...s.label, fontFamily: BOARD_FONT } } : {}),
  }))
}

/** A board saved in the hand-drawn fonts, in the board's font, its text measured again so labels still fit. */
async function inBoardFont(scene: Scene): Promise<Scene> {
  if (!scene.elements.some((e) => e.type === "text" && HAND_DRAWN.has(e.fontFamily))) return scene
  const { restoreElements } = await import("@excalidraw/excalidraw")
  await fontsIn()
  const swapped = scene.elements.map((e) => (e.type === "text" && HAND_DRAWN.has(e.fontFamily) ? { ...e, fontFamily: BOARD_FONT } : e))
  return { ...scene, elements: restoreElements(swapped, null, { refreshDimensions: true, repairBindings: true }) as any[] }
}

/** The board's file as the project has it, or null when there's none yet (or no host to ask). */
export async function saved(item: WhiteboardItem): Promise<Scene | null> {
  try {
    const { scene } = (await board(item, "read")) as { scene: Scene | null }
    return scene?.elements?.length ? await inBoardFont(scene) : null
  } catch {
    return null
  }
}

/** Saves the board into its file (merged there with any other save); the card draws it again. */
export async function save(item: WhiteboardItem, scene: Scene) {
  await board(item, "write", scene)
  window.dispatchEvent(new CustomEvent("raea:whiteboard", { detail: item.id }))
}

/** The board as a version of the project (a commit); quiet when the project isn't a repo yet. */
export const commit = (item: WhiteboardItem) => board(item, "commit").catch(() => undefined)

const posterOf = (id: string) => {
  const m = world.items.find((i) => i.id === id)?.media?.[0]
  return m && mediaUrl(m.poster ?? m.path)
}

export async function dataUrl(src: string) {
  const blob = await (await fetch(src)).blob()
  return new Promise<string>((ok) => {
    const r = new FileReader()
    r.onload = () => ok(r.result as string)
    r.readAsDataURL(blob)
  })
}

/** The scene from the item's plan, its text measured in whatever fonts are loaded now. */
export async function planScene(item: WhiteboardItem): Promise<Scene> {
  if (item.flow) return (await import("./flowBoard")).flowScene(item)
  const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw")
  if (!item.plan) return { elements: [], files: {} }
  const { skeletons, images } = layout(item.plan, posterOf)
  const files: Record<string, any> = {}
  for (const im of images) {
    const url = await dataUrl(im.src).catch(() => undefined)
    if (url) files[im.fileId] = { id: im.fileId, dataURL: url, mimeType: url.slice(5, url.indexOf(";")), created: Date.now() }
  }
  return { elements: stableLabels(convertToExcalidrawElements(readable(skeletons), { regenerateIds: false }) as any[]), files }
}

/** The converter gives each label a random id; named after its container instead, a plan laid out again replaces
 *  the label rather than adding a second one (patch.ts planWrite). */
export function stableLabels(elements: any[]) {
  const renamed = new Map<string, string>()
  for (const e of elements) if (e.containerId) renamed.set(e.id, `${e.containerId}-label`)
  return elements.map((e) => ({
    ...e,
    ...(renamed.has(e.id) ? { id: renamed.get(e.id) } : {}),
    ...(e.boundElements ? { boundElements: e.boundElements.map((b: any) => ({ ...b, id: renamed.get(b.id) ?? b.id })) } : {}),
  }))
}

/** Excalidraw loads a font once something uses it, so text converted before then is measured in the fallback and
 *  overflows its card: wait for the board's font (Nunito) before laying a plan out for good. */
export async function fontsIn() {
  const loaded = () => [...document.fonts].some((f) => /nunito/i.test(f.family) && f.status === "loaded")
  for (let i = 0; i < 120 && !loaded(); i++) {
    // load() starts a face that's there but not loaded; check() alone never does, and Chrome's said false until the
    // wait ran out, so its cards were measured in the fallback and their text ran past the notes
    await document.fonts.load("20px Nunito", "Ab").catch(() => [])
    if (!loaded()) await new Promise((r) => setTimeout(r, 50))
  }
  await document.fonts.ready
}
