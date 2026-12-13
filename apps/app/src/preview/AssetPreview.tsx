// An asset's page (raea docs/preview.feature PV4, PV5), opened from Source's Assets tab: the file recognised for
// what it is (host/preview/describe.ts) and shown the way that kind is seen. A model plays on the engine's stage under
// plain light, turned with Orbit, its nodes listed and its parts pointable; a video plays its light copy at once and
// the full file on request; an image shows; a sound draws its peaks and plays. On the right, what it is and the notes
// kept with it; a note written with a part of a model picked is pinned to that point on it.
import { hostUrl } from "@/host"
import { workspaceNameOf } from "@/model/workspace"

interface ModelNode {
  name: string
  triangles?: number
  children: ModelNode[]
}

const EXT = { thumb: "jpg", light: "mp4", peaks: "json", still: "jpg" } as const
const base = (rel: string) => encodeURIComponent(rel.split("/").pop() ?? "file")
// each URL ends in a file name with the right extension: raea's window reads a source's kind from it
export const proxyUrl = (project: string, rel: string, as: "thumb" | "light" | "peaks" | "still") => hostUrl(`/host/proxy/${base(rel).replace(/\.[^.]*$/, "")}.${EXT[as]}?${new URLSearchParams({ workspace: workspaceNameOf(project), project, path: rel, as })}`)
/** A preview's picture before it is live: the store's still of the file, as it is or (edited since) as it was; never
 *  one made for it (a render beside the stage that is opening). */
export const posterUrl = (project: string, rel: string) => `${proxyUrl(project, rel, "thumb")}&have=1&stale=1`

/** The parts a model draws: a node with triangles, or holding some below it. A skeleton's bones and empty groups
 *  fold away (nothing on screen is them, and a rigged body's sixty bones buried its one mesh). */
export function drawnParts(nodes: ModelNode[]): ModelNode[] {
  return nodes.flatMap((n) => {
    const children = drawnParts(n.children)
    return n.triangles || children.length ? [{ ...n, children }] : []
  })
}
const partCount = (nodes: ModelNode[]): number => nodes.reduce((a, n) => a + 1 + partCount(n.children), 0)
