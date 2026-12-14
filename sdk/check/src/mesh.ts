// raea check on a model (`raea check MODEL.glb`): the mesh source (`raea check-source mesh`, raea-io-gen fit.rs)
// measures it before a scene uses it (size, pivot, facing, triangles, loose pieces, holes, parts, a skeleton, textures)
// and, with --fit, writes the copy fitted to its real size.
import path from "node:path"
import type { Finding } from "raea/check"
import { checkSource, onlyFor, sourced } from "./source.ts"
import { say } from "../../../zoo/prompts.ts"

/** a target the mesh source checks: a model, in a format raea loads or one it says how to convert */
export const MESH = /\.(glb|gltf|fbx|obj|blend|usdz?|stl|ply)$/i

/** the mesh source's flags, and which take a value */
export const MESH_FLAGS: [string, boolean][] = [["--h", true], ["--dims", true], ["--turn", true], ["--faces", true], ["--seen", true], ["--parts", true], ["--fit", true], ["--rig", false], ["--solid", false]]

/** what the mesh source found on the models named: its findings (`mesh.RULE`) and the models */
export type Meshes = { findings: Finding[]; files: string[] }

/** the mesh source on each model named (`flags`: MESH_FLAGS as given, --fit made whole), its --only from raea check's
 *  (`mesh`, or `mesh.RULE` for some of its findings). An --only that names it with no model breaks the check */
export function meshOf(targets: string[], root: string, flags: string[], only: string[] | undefined, run = checkSource): Meshes {
  const m: Meshes = { findings: [], files: [] }
  const ids = onlyFor("mesh", only, new Set())
  const models = targets.filter((t) => MESH.test(t))
  if (ids === null) return m
  if (only && !models.length) throw new Error(say("err.check.mesh.only_needs_model", { only: String(only.join(",")) }))
  for (const t of models) {
    const a = run("mesh", [path.join(root, t), ...flags], root)
    if ("refused" in a) throw new Error(a.refused)
    m.findings.push(...sourced("mesh", a.report.findings as unknown[], root, t).filter((x) => !ids || ids.includes(x.source.slice("mesh.".length))))
    m.files.push(t)
  }
  return m
}
