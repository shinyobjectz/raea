// What a glTF model holds, read from its JSON alone (a .glb's first chunk, or a .gltf): meshes, triangles, materials,
// textures, skins, its clips with their lengths, and its nodes as a tree. For a preview's description
// (raea docs/preview.feature PV2a): no geometry is decoded, so a 200 MB model answers in the time it takes to read
// its header.
import { closeSync, openSync, readFileSync, readSync } from "node:fs"

export interface ModelNode {
  name: string
  /** its mesh's triangles, when it has one */
  triangles?: number
  children: ModelNode[]
}

export interface ModelInfo {
  meshes: number
  triangles: number
  vertices: number
  materials: number
  textures: number
  skins: number
  /** each clip's name and length in seconds */
  clips: { name: string; seconds: number }[]
  nodes: ModelNode[]
  /** the box around every mesh as its nodes place it (from the positions' min and max), when the file says them */
  bounds?: { min: [number, number, number]; max: [number, number, number] }
}

interface Gltf {
  accessors?: { count?: number; min?: number[]; max?: number[] }[]
  meshes?: { name?: string; weights?: number[]; primitives?: { indices?: number; mode?: number; attributes?: Record<string, number>; targets?: Record<string, number>[] }[] }[]
  materials?: unknown[]
  images?: unknown[]
  textures?: unknown[]
  skins?: unknown[]
  animations?: { name?: string; samplers?: { input?: number }[] }[]
  nodes?: { name?: string; mesh?: number; weights?: number[]; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[]
  scenes?: { nodes?: number[] }[]
  scene?: number
}

/** A .glb's JSON chunk, read without the rest of the file; a .gltf whole. */
export function gltfJson(file: string): Gltf {
  if (!/\.(glb|vrm)$/i.test(file)) return JSON.parse(readFileSync(file, "utf8")) as Gltf
  const fd = openSync(file, "r")
  try {
    const head = Buffer.alloc(20)
    if (readSync(fd, head, 0, 20, 0) < 20 || head.readUInt32LE(0) !== 0x46546c67) throw new Error("not a glb")
    const length = head.readUInt32LE(12)
    if (head.readUInt32LE(16) !== 0x4e4f534a) throw new Error("the glb's first chunk isn't its JSON")
    const json = Buffer.alloc(length)
    readSync(fd, json, 0, length, 20)
    return JSON.parse(json.toString("utf8")) as Gltf
  } finally {
    closeSync(fd)
  }
}

/** A primitive's triangles: from its indices, else its positions; strips and fans by their own counts. */
function trianglesOf(g: Gltf, p: NonNullable<NonNullable<Gltf["meshes"]>[number]["primitives"]>[number]): number {
  const n = g.accessors?.[p.indices ?? p.attributes?.POSITION ?? -1]?.count ?? 0
  const mode = p.mode ?? 4
  return mode === 4 ? Math.floor(n / 3) : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0
}

export function modelInfo(g: Gltf): ModelInfo {
  const perMesh = (g.meshes ?? []).map((m) => (m.primitives ?? []).reduce((s, p) => s + trianglesOf(g, p), 0))
  const vertices = (g.meshes ?? []).reduce((s, m) => s + (m.primitives ?? []).reduce((t, p) => t + (g.accessors?.[p.attributes?.POSITION ?? -1]?.count ?? 0), 0), 0)
  const seen = new Set<number>()
  const node = (i: number): ModelNode | null => {
    const n = g.nodes?.[i]
    if (!n || seen.has(i)) return null
    seen.add(i)
    return { name: n.name ?? (n.mesh !== undefined ? (g.meshes?.[n.mesh]?.name ?? `mesh ${n.mesh}`) : `node ${i}`), ...(n.mesh !== undefined ? { triangles: perMesh[n.mesh] ?? 0 } : {}), children: (n.children ?? []).flatMap((c) => node(c) ?? []) }
  }
  const roots = g.scenes?.[g.scene ?? 0]?.nodes ?? (g.nodes ?? []).map((_, i) => i).filter((i) => !(g.nodes ?? []).some((n) => n.children?.includes(i)))
  // a mesh used by several nodes is drawn once each
  const drawn = (n: ModelNode): number => (n.triangles ?? 0) + n.children.reduce((s, c) => s + drawn(c), 0)
  const nodes = roots.flatMap((r) => node(r) ?? [])
  return {
    meshes: g.meshes?.length ?? 0,
    triangles: nodes.reduce((s, n) => s + drawn(n), 0) || perMesh.reduce((s, n) => s + n, 0),
    vertices,
    materials: g.materials?.length ?? 0,
    textures: g.images?.length ?? g.textures?.length ?? 0,
    skins: g.skins?.length ?? 0,
    clips: (g.animations ?? []).map((a, i) => ({ name: a.name ?? `clip ${i}`, seconds: Math.max(0, ...(a.samplers ?? []).map((s) => g.accessors?.[s.input ?? -1]?.max?.[0] ?? 0)) })),
    nodes,
    bounds: boundsOf(g, roots),
  }
}

type M4 = number[]
const I4: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** a * b, column-major as glTF writes a matrix */
const mul = (a: M4, b: M4): M4 => {
  const o = Array.from({ length: 16 }, () => 0)
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return o
}
/** A node's own matrix: its `matrix`, else its translation, rotation (a quaternion) and scale. */
function local(n: NonNullable<Gltf["nodes"]>[number]): M4 {
  if (n.matrix?.length === 16) return n.matrix
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]
  const [sx, sy, sz] = n.scale ?? [1, 1, 1]
  const [tx, ty, tz] = n.translation ?? [0, 0, 0]
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]
}

/** The box around every mesh, each mesh's own box (its positions' min and max) placed by its nodes. A skinned mesh
 *  is boxed in its bind pose. */
function boundsOf(g: Gltf, roots: number[]): ModelInfo["bounds"] {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  const seen = new Set<number>()
  const walk = (i: number, parent: M4) => {
    const n = g.nodes?.[i]
    if (!n || seen.has(i)) return
    seen.add(i)
    const m = mul(parent, local(n))
    const mesh = n.mesh !== undefined ? g.meshes?.[n.mesh] : undefined
    for (const p of mesh?.primitives ?? []) {
      const a = g.accessors?.[p.attributes?.POSITION ?? -1]
      if (a?.min?.length !== 3 || a.max?.length !== 3) continue
      // its morph targets at the weights it rests on move its points: the box grows by each target's furthest move
      // either way (a shape made wholly of targets is a speck in its base mesh: a strand of cheese was 2 cm)
      const [min, max] = [[...a.min], [...a.max]]
      const weights = n.weights ?? mesh?.weights ?? []
      ;(p.targets ?? []).forEach((t, ti) => {
        const d = g.accessors?.[t.POSITION ?? -1]
        const w = weights[ti] ?? 0
        if (!w || d?.min?.length !== 3 || d.max?.length !== 3) return
        for (let r = 0; r < 3; r++) {
          min[r] += Math.min(0, w * d.min[r], w * d.max[r])
          max[r] += Math.max(0, w * d.min[r], w * d.max[r])
        }
      })
      for (let k = 0; k < 8; k++) {
        const c = [k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]]
        for (let r = 0; r < 3; r++) {
          const v = m[r] * c[0] + m[4 + r] * c[1] + m[8 + r] * c[2] + m[12 + r]
          lo[r] = Math.min(lo[r], v)
          hi[r] = Math.max(hi[r], v)
        }
      }
    }
    for (const c of n.children ?? []) walk(c, m)
  }
  for (const r of roots) walk(r, I4)
  return Number.isFinite(lo[0]) ? { min: lo as [number, number, number], max: hi as [number, number, number] } : undefined
}

export const readModel = (file: string): ModelInfo => modelInfo(gltfJson(file))
